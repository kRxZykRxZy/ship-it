/**
 * Indirection for the built-in `node:sqlite` module.
 *
 * Vitest's module transformer does not externalize `node:sqlite` (a newer
 * built-in), so a direct import breaks under test. Loading it through
 * `createRequire` lets the runtime resolve it as a normal Node built-in,
 * while TypeScript still gets real types.
 */

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// eslint-disable-next-line @typescript-eslint/no-var-requires
const native: typeof import('node:sqlite') = require('node:sqlite');

export const { DatabaseSync } = native;
export type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';