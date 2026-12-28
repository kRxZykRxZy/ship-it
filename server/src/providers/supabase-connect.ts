/**
 * Provider for connecting a *user's own* Supabase project (used when a
 * generated app first needs a database). The generated app is deployed
 * against the user's Supabase, not ours.
 */

import { ConnectMode } from '../config.js';

export interface SupabaseProjectRef {
  id: string; // e.g. 'abcdefghijklmnopqrst'
  name: string;
  databaseHost: string | null;
  region: string | null;
}

export interface TableInfo {
  name: string;
  schema: string;
}

export interface PolicyInfo {
  table: string;
  name: string;
  rlsEnabled: boolean;
  command: string;
  roles: string[];
  definition: string | null;
}

export interface SqlResult {
  columns: string[];
  rows: unknown[][];
  error?: string | null;
}

export interface MigrationRunResult {
  applied: string[];
  failure?: { file: string; message: string };
  rlsCheck: Record<string, boolean>;
}

export interface SupabaseConnectProvider {
  readonly mode: ConnectMode;
  /** List projects the connected token can see. */
  listProjects(accessToken: string): Promise<SupabaseProjectRef[]>;
  projectUrl(id: string): string;
  listTables(accessToken: string, projectRef: string): Promise<TableInfo[]>;
  inspectPolicies(accessToken: string, projectRef: string): Promise<PolicyInfo[]>;
  /** Read-only query run with a role that cannot write. */
  runReadQuery(accessToken: string, projectRef: string, sql: string): Promise<SqlResult>;
  /** Run a migration (writes) — must be user-approved by the caller. */
  runMigration(accessToken: string, projectRef: string, files: { name: string; sql: string }[]): Promise<MigrationRunResult>;
  setDbKeys(projectRef: string, publishableKey: string): Promise<void>;
}

const refs: SupabaseProjectRef[] = [
  { id: 'mockprojectabcd', name: 'mock-project', databaseHost: null, region: 'us-east-1' },
  { id: 'mockprojectefgh', name: 'second-mock', databaseHost: null, region: 'eu-central-1' },
];

class MockSupabaseConnect implements SupabaseConnectProvider {
  readonly mode: ConnectMode = 'mock';
  async listProjects() {
    return refs;
  }
  projectUrl(id: string) {
    void id;
    return 'https://supabase.com/dashboard/project/mockprojectabcd';
  }
  async listTables(_accessToken: string, projectRef: string) {
    void projectRef;
    return [
      { name: 'profiles', schema: 'public' },
      { name: 'notes', schema: 'public' },
    ];
  }
  async inspectPolicies() {
    const rlsEnabled = true;
    return [
      { table: 'profiles', name: 'profiles_select_own', rlsEnabled, command: 'SELECT', roles: ['authenticated'], definition: 'auth.uid() = id' },
      { table: 'notes', name: 'notes_insert_own', rlsEnabled, command: 'INSERT', roles: ['authenticated'], definition: 'auth.uid() = user_id' },
    ];
  }
  async runReadQuery() {
    return { columns: ['id', 'name'], rows: [[1, 'mock'], [2, 'row']] };
  }
  async runMigration() {
    return { applied: ['0001_init.sql'], rlsCheck: { profiles: true, notes: true } };
  }
  async setDbKeys() {
    /* no-op */
  }
}

export function createSupabaseConnectProvider(mode: ConnectMode): SupabaseConnectProvider {
  if (mode === 'mock') return new MockSupabaseConnect();
  // Supabase OAuth integration implemented in the Supabase phase.
  throw new Error(
    `SUPABASE_CONNECT_PROVIDER=${mode} is not wired up yet in this phase. Use mock, or wait for the Supabase phase.`,
  );
}