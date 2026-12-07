import { SPFI } from '@pnp/sp';

/**
 * Test-only, in-memory stand-in for the part of PnPjs the services use. The REAL services run against it,
 * so the queries they build (select / expand / filter / paging) are actually interpreted, and a filter this
 * reader cannot parse throws instead of silently passing. It is deliberately strict, but it is not SharePoint:
 * it cannot prove how a real tenant treats indexes, thresholds or permissions.
 */
export interface IFakeUser { Id: number; Title: string; EMail: string; PrincipalType: number; }
export type Row = { Id: number } & { [field: string]: unknown };

/** Lookup columns and the list they point at (for `expand`). */
const LOOKUP_TARGET: { [field: string]: string } = {
  Department: 'Expense Departments', Category: 'Expense Categories', CostCenter: 'Cost Centers', DefaultCostCenter: 'Cost Centers'
};

/* ------------------------------------------------------------------ OData filter reader */
type Lit = string | number;
type Pred = (row: Row) => boolean;

const TOKEN = /\s*(datetime'[^']*'|'(?:[^']|'')*'|\(|\)|,|-?\d+(?:\.\d+)?|[A-Za-z_][A-Za-z0-9_]*)/g;

function tokenize(src: string): string[] {
  const out: string[] = [];
  let pos = 0;
  for (;;) {
    TOKEN.lastIndex = pos;
    const m = TOKEN.exec(src);
    if (!m || m.index !== pos) { break; }
    out.push(m[1]);
    pos = TOKEN.lastIndex;
  }
  if (src.slice(pos).trim().length > 0) { throw new Error('Unreadable filter near: ' + src.slice(pos)); }
  return out;
}

function literal(tok: string): Lit {
  if (tok.indexOf("datetime'") === 0) { return tok.slice(9, -1); }
  if (tok[0] === "'") { return tok.slice(1, -1).replace(/''/g, "'"); }
  if (/^-?\d/.test(tok)) { return parseFloat(tok); }
  throw new Error('Expected a value, got ' + tok);
}

function compare(a: unknown, op: string, b: Lit): boolean {
  let left: unknown = a;
  if (typeof left === 'boolean' && typeof b === 'number') { left = Number(left); }
  if (left === null || left === undefined) { return op === 'ne'; }
  const l = left as Lit;
  switch (op) {
    case 'eq': return l === b;
    case 'ne': return l !== b;
    case 'gt': return l > b;
    case 'ge': return l >= b;
    case 'lt': return l < b;
    case 'le': return l <= b;
    default: throw new Error('Unsupported operator ' + op);
  }
}

export function parseFilter(src: string): Pred {
  const t = tokenize(src);
  let i = 0;
  const peek = (): string | undefined => t[i];
  const next = (): string => { const x = t[i]; i += 1; return x; };
  const expect = (s: string): void => { const x = next(); if (x !== s) { throw new Error('Expected ' + s + ' but got ' + x + ' in: ' + src); } };

  function primary(): Pred {
    const tok = next();
    if (tok === undefined) { throw new Error('Unexpected end of filter: ' + src); }
    if (tok === '(') { const e = or(); expect(')'); return e; }
    if (tok === 'substringof') {
      expect('('); const needle = String(literal(next())).toLowerCase(); expect(','); const field = next(); expect(')');
      return (r) => String(r[field] === undefined || r[field] === null ? '' : r[field]).toLowerCase().indexOf(needle) >= 0;
    }
    const field = tok; const op = next(); const value = literal(next());
    if (['eq', 'ne', 'gt', 'ge', 'lt', 'le'].indexOf(op) < 0) { throw new Error('Unsupported operator "' + op + '" in: ' + src); }
    return (r) => compare(r[field], op, value);
  }
  function and(): Pred {
    let left = primary();
    while (peek() === 'and') { next(); const l = left; const r = primary(); left = (row) => l(row) && r(row); }
    return left;
  }
  function or(): Pred {
    let left = and();
    while (peek() === 'or') { next(); const l = left; const r = and(); left = (row) => l(row) || r(row); }
    return left;
  }
  const result = or();
  if (i < t.length) { throw new Error('Unexpected "' + t[i] + '" in filter: ' + src); }
  return result;
}

/* ------------------------------------------------------------------ the fake site */
export class FakeSharePoint {
  public users: IFakeUser[] = [];
  public lists: { [title: string]: Row[] } = {};
  public currentUserId = 0;
  /** People in the organisation directory who are NOT on the site yet (found by the people picker, added by ensureUser). */
  public directory: Array<{ Title: string; EMail: string }> = [];
  public uploads: string[] = [];
  /** Every request made, "LIST: filter" style, so tests can assert on what the services asked for. */
  public log: string[] = [];
  /** Columns a list does NOT have; saving a payload that includes one fails the way SharePoint does. */
  public missingColumns: { [title: string]: string[] } = {};
  private nextId: { [title: string]: number } = {};

  public assertColumns(title: string, data: { [field: string]: unknown }): void {
    (this.missingColumns[title] || []).forEach((c) => {
      if (c in data) { throw new Error("The field or property '" + c + "' does not exist on list " + title + '.'); }
    });
  }

  public addUser(id: number, title: string): void {
    this.users.push({ Id: id, Title: title, EMail: title.toLowerCase().replace(/\s+/g, '.') + '@example.test', PrincipalType: 1 });
  }

  public seed(title: string, rows: Array<{ [field: string]: unknown }>): void {
    this.lists[title] = this.lists[title] || [];
    rows.forEach((r) => this.insert(title, r));
  }

  private list(title: string): Row[] {
    const l = this.lists[title];
    if (!l) { throw new Error('List not found: ' + title); }
    return l;
  }

  private insert(title: string, data: { [field: string]: unknown }): Row {
    this.assertColumns(title, data);
    const rows = this.lists[title] || (this.lists[title] = []);
    const wanted = typeof data.Id === 'number' ? data.Id : undefined;
    const current = this.nextId[title] !== undefined ? this.nextId[title] : rows.reduce((m, r) => Math.max(m, r.Id), 0);
    const id = wanted !== undefined ? wanted : current + 1;
    this.nextId[title] = Math.max(current, id);
    const row: Row = { ...data, Id: id, Created: data.Created || new Date().toISOString() };
    rows.push(row);
    return row;
  }

  public find(title: string, id: number): Row | undefined { return this.list(title).filter((r) => r.Id === id)[0]; }

  private personOf(id: unknown): IFakeUser | undefined { return typeof id === 'number' ? this.users.filter((u) => u.Id === id)[0] : undefined; }

  private project(title: string, row: Row, select: string[], expand: string[]): { [k: string]: unknown } {
    const out: { [k: string]: unknown } = { Id: row.Id };
    select.forEach((s) => {
      const slash = s.indexOf('/');
      if (slash < 0) { out[s] = row[s] === undefined ? null : row[s]; return; }
      const nav = s.slice(0, slash); const prop = s.slice(slash + 1);
      if (expand.indexOf(nav) < 0) { throw new Error('"' + s + '" was selected but "' + nav + '" is not expanded (list ' + title + ')'); }
      const idValue = row[nav + 'Id'];
      let target: { [k: string]: unknown } | undefined;
      if (LOOKUP_TARGET[nav]) {
        const hit = typeof idValue === 'number' ? this.lists[LOOKUP_TARGET[nav]].filter((r) => r.Id === idValue)[0] : undefined;
        target = hit ? { Id: hit.Id, Title: hit.Title } : undefined;
      } else {
        const u = this.personOf(idValue);
        target = u ? { Id: u.Id, Title: u.Title, EMail: u.EMail } : undefined;
      }
      if (!target) { out[nav] = null; return; }
      const holder = (out[nav] && typeof out[nav] === 'object' ? out[nav] : {}) as { [k: string]: unknown };
      holder[prop] = target[prop];
      out[nav] = holder;
    });
    return out;
  }

  private collection(title: string, rowsOf: () => Row[]): unknown {
    const state: { select: string[]; expand: string[]; filter?: string; top?: number } = { select: [], expand: [] };
    const run = (): Promise<unknown[]> => {
      let rows = rowsOf();
      if (state.filter) { const p = parseFilter(state.filter); rows = rows.filter(p); }
      rows = rows.slice().sort((a, b) => a.Id - b.Id);
      if (state.top !== undefined) { rows = rows.slice(0, state.top); }
      this.log.push(title + (state.filter ? ': ' + state.filter : ''));
      return Promise.resolve(rows.map((r) => this.project(title, r, state.select, state.expand)));
    };
    const api: { [k: string]: unknown } = {};
    const q = Object.assign(run, api);
    q.select = (...f: string[]) => { state.select = f; return q; };
    q.expand = (...f: string[]) => { state.expand = f; return q; };
    q.filter = (f: string) => { state.filter = f; return q; };
    q.orderBy = () => q;
    q.top = (n: number) => { state.top = n; return q; };
    return q;
  }

  private item(title: string, id: number): unknown {
    const state: { select: string[]; expand: string[] } = { select: [], expand: [] };
    const read = (): Promise<unknown> => {
      const row = this.find(title, id);
      if (!row) { return Promise.reject(new Error('404: item ' + id + ' not found in ' + title)); }
      return Promise.resolve(this.project(title, row, state.select, state.expand));
    };
    const q = Object.assign(read, {} as { [k: string]: unknown });
    q.select = (...f: string[]) => { state.select = f; return q; };
    q.expand = (...f: string[]) => { state.expand = f; return q; };
    q.update = (payload: { [k: string]: unknown }) => {
      const row = this.find(title, id);
      if (!row) { return Promise.reject(new Error('404: item ' + id + ' not found in ' + title)); }
      try { this.assertColumns(title, payload); } catch (e) { return Promise.reject(e); }
      Object.keys(payload).forEach((k) => { row[k] = payload[k]; });
      return Promise.resolve();
    };
    const remove = (): Promise<void> => {
      const rows = this.list(title); const at = rows.map((r) => r.Id).indexOf(id);
      if (at >= 0) { rows.splice(at, 1); }
      return Promise.resolve();
    };
    q.delete = remove;
    q.recycle = remove;
    return q;
  }

  private libraryFor(title: string): unknown {
    return {
      files: {
        addUsingPath: (name: string, content: unknown): Promise<{ ServerRelativeUrl: string; Name: string }> => {
          this.uploads.push(name);
          const url = '/sites/test/' + title + '/' + name;
          const dup = this.list(title).some((r) => r.FileLeafRef === name);
          if (dup) { return Promise.reject(new Error('A file with this name already exists.')); }
          this.insert(title, { FileLeafRef: name, FileRef: url, DocumentType: null, ExpenseId: null, size: content ? 1 : 0 });
          return Promise.resolve({ ServerRelativeUrl: url, Name: name });
        }
      }
    };
  }

  /** The object the services receive as `SPFI`. */
  public asSpfi(): SPFI {
    const site = this;
    const web = {
      lists: {
        getByTitle: (title: string) => {
          site.list(title); // throws for an unknown list
          return {
            items: Object.assign(
              site.collection(title, () => site.list(title)) as object,
              {
                getById: (id: number) => site.item(title, id),
                add: (payload: { [k: string]: unknown }) => { const r = site.insert(title, payload); return Promise.resolve({ ...r }); }
              }
            ),
            rootFolder: site.libraryFor(title)
          };
        }
      },
      currentUser: {
        select: () => () => {
          const u = site.personOf(site.currentUserId);
          return u ? Promise.resolve({ Id: u.Id, Title: u.Title, Email: u.EMail }) : Promise.reject(new Error('No current user'));
        }
      },
      siteUsers: {
        select: () => {
          const state: { filter?: string; top?: number } = {};
          const q = Object.assign((): Promise<unknown[]> => {
            let users = site.users.map((u) => ({ ...u })) as unknown as Row[];
            if (state.filter) { users = users.filter(parseFilter(state.filter)); }
            if (state.top !== undefined) { users = users.slice(0, state.top); }
            return Promise.resolve(users.map((u) => ({ Id: u.Id, Title: u.Title, Email: (u as unknown as IFakeUser).EMail })));
          }, {} as { [k: string]: unknown });
          q.filter = (f: string) => { state.filter = f; return q; };
          q.top = (n: number) => { state.top = n; return q; };
          return q;
        }
      },
      getFileByServerRelativePath: (url: string) => ({
        getItem: (): Promise<unknown> => {
          const row = site.list('Expense Receipts').filter((r) => r.FileRef === url)[0];
          if (!row) { return Promise.reject(new Error('File not found')); }
          return Promise.resolve({ Id: row.Id, update: (p: { [k: string]: unknown }) => { try { site.assertColumns('Expense Receipts', p); } catch (e) { return Promise.reject(e); } Object.keys(p).forEach((k) => { row[k] = p[k]; }); return Promise.resolve(); } });
        },
        delete: (): Promise<void> => {
          const rows = site.list('Expense Receipts'); const at = rows.map((r) => r.FileRef).indexOf(url);
          if (at >= 0) { rows.splice(at, 1); }
          return Promise.resolve();
        }
      })
    };
    const profiles = {
      clientPeoplePickerSearchUser: (p: { QueryString: string; MaximumEntitySuggestions: number }): Promise<unknown[]> => {
        site.log.push('PeoplePicker: ' + p.QueryString);
        const q = p.QueryString.toLowerCase();
        const onSite = site.users.map((u) => ({ Title: u.Title, EMail: u.EMail, Id: u.Id }));
        const others = site.directory.filter((d) => !site.users.some((u) => u.EMail === d.EMail)).map((d) => ({ Title: d.Title, EMail: d.EMail, Id: 0 }));
        return Promise.resolve(onSite.concat(others)
          .filter((x) => x.Title.toLowerCase().indexOf(q) >= 0 || x.EMail.toLowerCase().indexOf(q) >= 0).slice(0, p.MaximumEntitySuggestions)
          .map((x) => ({
            Key: 'i:0#.f|membership|' + x.EMail, DisplayText: x.Title, EntityType: 'User', IsResolved: true,
            EntityData: { Email: x.EMail, PrincipalType: 'User', SPUserID: x.Id ? String(x.Id) : undefined }
          })));
      }
    };
    const withEnsure = {
      ...web,
      ensureUser: (login: string): Promise<{ Id: number }> => {
        const email = login.split('|').pop() as string;
        const known = site.users.filter((u) => u.EMail === email)[0];
        if (known) { return Promise.resolve({ Id: known.Id }); }
        const person = site.directory.filter((d) => d.EMail === email)[0];
        if (!person) { return Promise.reject(new Error('User cannot be found.')); }
        const id = site.users.reduce((m, u) => Math.max(m, u.Id), 0) + 1;
        site.users.push({ Id: id, Title: person.Title, EMail: person.EMail, PrincipalType: 1 });
        return Promise.resolve({ Id: id });
      }
    };
    return { web: withEnsure, profiles } as unknown as SPFI;
  }
}
