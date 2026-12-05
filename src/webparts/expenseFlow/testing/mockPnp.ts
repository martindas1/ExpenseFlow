/**
 * Test-only. PnPjs v4 is published as ES modules, which this project's Jest (CommonJS) cannot load. The services
 * import PnPjs only for its side effects (adding methods to the `sp` object) and for types, and in tests the
 * `sp` object is the in-memory fake, so those imports are replaced with empty modules.
 * Import this file FIRST in every test that touches the services.
 */
const EMPTY = (): object => ({});
['webs', 'lists', 'items', 'fields', 'folders', 'files', 'site-users/web', 'profiles'].forEach((name) => {
  jest.mock('@pnp/sp/' + name, EMPTY, { virtual: true });
});
jest.mock('@pnp/sp', EMPTY, { virtual: true });
export {};
