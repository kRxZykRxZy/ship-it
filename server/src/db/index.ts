/** Database driver factory. Dev uses SQLite; production uses Supabase. */

import { Config } from '../config.js';
import { Database } from './types.js';
import { SqliteDatabase } from './sqlite.js';

export function createDatabase(config: Config): Database {
  if (config.dbDriver === 'supabase') {
    // Implemented in the Supabase integration phase.
    throw new Error(
      'DB_DRIVER=supabase is not wired up yet in this phase. Use sqlite (mock) or wait for the Supabase phase.',
    );
  }
  return new SqliteDatabase(config.sqlitePath);
}