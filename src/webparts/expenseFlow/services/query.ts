/* eslint-disable @rushstack/no-new-null -- raw SharePoint REST payloads use null for empty fields */
import { SPFI } from '@pnp/sp';
import '@pnp/sp/webs';
import '@pnp/sp/lists';
import '@pnp/sp/items';
import '@pnp/sp/fields';
import { IListSpec } from './listSpecs';
import { ILookup, IPerson } from '../models/types';

/** SharePoint rejects queries that join more than 12 lookup/person columns (Created By / Modified By count). */
export const MAX_JOINS = 12;
const PAGE_SIZE = 500;

export interface IRawPerson { Id: number; Title: string; EMail?: string | null; }
export interface IRawLookup { Id: number; Title: string; }

export function toPerson(r: IRawPerson | null | undefined): IPerson | undefined {
  return r && typeof r.Id === 'number' ? { id: r.Id, title: r.Title || '', email: r.EMail || '' } : undefined;
}
export function toLookup(r: IRawLookup | null | undefined): ILookup | undefined {
  return r && typeof r.Id === 'number' ? { id: r.Id, title: r.Title || '' } : undefined;
}
export function num(v: number | string | null | undefined, fallback: number = 0): number {
  if (v === null || v === undefined || v === '') { return fallback; }
  const n = typeof v === 'number' ? v : parseFloat(v);
  return isNaN(n) ? fallback : n;
}
export function optNum(v: number | string | null | undefined): number | undefined {
  if (v === null || v === undefined || v === '') { return undefined; }
  const n = typeof v === 'number' ? v : parseFloat(v);
  return isNaN(n) ? undefined : n;
}
export function str(v: string | null | undefined): string { return v === null || v === undefined ? '' : String(v); }
export function bool(v: boolean | number | string | null | undefined): boolean {
  return v === true || v === 1 || v === '1' || v === 'true' || v === 'Yes';
}
export function optStr(v: string | null | undefined): string | undefined { return v ? String(v) : undefined; }

export interface IBuiltSelect { select: string[]; expand: string[]; }

/** Builds select/expand from a spec. `omit` drops columns a screen does not need. */
export function buildSelect(spec: IListSpec, omit: ReadonlyArray<string> = []): IBuiltSelect {
  const keep = (f: string): boolean => omit.indexOf(f) < 0;
  const select: string[] = ['Id'];
  const expand: string[] = [];
  spec.plain.filter(keep).forEach((f) => select.push(f));
  spec.idLookups.filter(keep).forEach((f) => select.push(f + 'Id'));
  spec.persons.filter(keep).forEach((f) => { select.push(f + '/Id', f + '/Title', f + '/EMail'); expand.push(f); });
  spec.lookups.filter(keep).forEach((f) => { select.push(f + '/Id', f + '/Title'); expand.push(f); });
  if (expand.length > MAX_JOINS) {
    throw new Error('Query for "' + spec.title + '" joins ' + expand.length + ' columns; SharePoint allows ' + MAX_JOINS + '.');
  }
  return { select, expand };
}

export interface IReadOptions {
  filter?: string;
  orderBy?: string;
  ascending?: boolean;
  omit?: ReadonlyArray<string>;
}

/**
 * Reads every row of a list. Pages by Id (top 500 per request, Id gt last) which is stable and
 * index-friendly; the requested orderBy is applied client-side after all pages are in.
 */
export async function readAll<TRaw extends { Id: number }>(sp: SPFI, spec: IListSpec, opts: IReadOptions = {}): Promise<TRaw[]> {
  const built = buildSelect(spec, opts.omit);
  const out: TRaw[] = [];
  let lastId = 0;
  for (;;) {
    const filter = (opts.filter ? '(' + opts.filter + ') and ' : '') + 'Id gt ' + lastId;
    let q = sp.web.lists.getByTitle(spec.title).items.select(...built.select);
    if (built.expand.length > 0) { q = q.expand(...built.expand); }
    const rows: TRaw[] = await q.filter(filter).orderBy('Id', true).top(PAGE_SIZE)();
    out.push(...rows);
    if (rows.length < PAGE_SIZE) { break; }
    lastId = rows[rows.length - 1].Id;
  }
  if (opts.orderBy) {
    const key = opts.orderBy;
    const dir = opts.ascending === false ? -1 : 1;
    out.sort((x, y) => {
      const a = (x as unknown as { [k: string]: string | number | null | undefined })[key];
      const b = (y as unknown as { [k: string]: string | number | null | undefined })[key];
      if (a === b) { return 0; }
      if (a === null || a === undefined) { return 1; }
      if (b === null || b === undefined) { return -1; }
      return (a < b ? -1 : 1) * dir;
    });
  }
  return out;
}

export async function readOne<TRaw>(sp: SPFI, spec: IListSpec, id: number, omit: ReadonlyArray<string> = []): Promise<TRaw | undefined> {
  const built = buildSelect(spec, omit);
  let q = sp.web.lists.getByTitle(spec.title).items.getById(id).select(...built.select);
  if (built.expand.length > 0) { q = q.expand(...built.expand); }
  try {
    const row: TRaw = await q();
    return row;
  } catch {
    return undefined; // deleted, or not permitted by item-level security
  }
}

export function clauseOr(field: string, ids: ReadonlyArray<number>): string {
  return '(' + ids.map((i) => field + ' eq ' + i).join(' or ') + ')';
}

export function chunk<T>(items: ReadonlyArray<T>, size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) { out.push(items.slice(i, i + size)); }
  return out;
}

/** OData string literal. */
export function odataString(value: string): string { return "'" + value.replace(/'/g, "''") + "'"; }
