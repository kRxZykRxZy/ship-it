/** Database driver factory. Dev uses SQLite; production uses Supabase. */

import { Config } from '../config.js';
import { Database } from './types.js';
import { SqliteDatabase } from './sqlite.js';
import { SupabaseDatabase } from './supabase.js';

export function createDatabase(config: Config): Database {
  if (config.dbDriver === 'supabase') return new SupabaseDatabase(config);
  return new SqliteDatabase(config.sqlitePath);
}