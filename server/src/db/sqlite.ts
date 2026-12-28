/**
 * SQLite database driver for development/tests using node:sqlite.
 * Mirrors the production Supabase schema so code paths are identical.
 */

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from './sqlite-native.js';
import type { DatabaseSyncType } from './sqlite-native.js';
import {
  Database,
  ConnectionRow,
  DeploymentRow,
  InsertConnection,
  MessageRow,
  ProjectRow,
  RevisionRow,
  SubscriptionRow,
  UsageRow,
  User,
  WebhookEventRow,
} from './types.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT,
  name TEXT,
  avatar_url TEXT,
  auth_provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL DEFAULT 'free',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(auth_provider, provider_user_id)
);
CREATE TABLE IF NOT EXISTS connections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  status TEXT NOT NULL,
  label TEXT,
  detail TEXT,
  encrypted_token TEXT,
  config_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, type)
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  stack TEXT NOT NULL DEFAULT 'vite-react-supabase',
  repo_owner TEXT,
  repo_name TEXT,
  status TEXT NOT NULL DEFAULT 'created',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  tokens INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS revisions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  commit_sha TEXT,
  operations_json TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS deployments (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  external_id TEXT,
  status TEXT NOT NULL,
  url TEXT,
  logs_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS usage (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  credits_used REAL NOT NULL DEFAULT 0,
  platform_tokens INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, month)
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  membership_id TEXT,
  plan_id TEXT NOT NULL,
  status TEXT NOT NULL,
  current_period_end TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id)
);
CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  handled INTEGER NOT NULL DEFAULT 0,
  raw_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(provider, event_id)
);
CREATE INDEX IF NOT EXISTS idx_connections_user ON connections(user_id);
CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
CREATE INDEX IF NOT EXISTS idx_messages_project ON messages(project_id);
CREATE INDEX IF NOT EXISTS idx_usage_user_month ON usage(user_id, month);
CREATE INDEX IF NOT EXISTS idx_deployments_project ON deployments(project_id);
`;

const now = () => new Date().toISOString();

function row<T>(obj: unknown): T {
  return obj as T;
}
function toBool(v: unknown): boolean {
  return !!v;
}

export class SqliteDatabase implements Database {
  readonly kind = 'sqlite' as const;
  private db: DatabaseSyncType;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec(SCHEMA);
  }

  // ----- users -----
  async findUserByProvider(provider: string, providerUserId: string): Promise<User | null> {
    const r = this.db
      .prepare('SELECT * FROM users WHERE auth_provider=? AND provider_user_id=?')
      .get(provider, providerUserId);
    return r ? mapUser(r) : null;
  }

  async findUserById(id: string): Promise<User | null> {
    const r = this.db.prepare('SELECT * FROM users WHERE id=?').get(id);
    return r ? mapUser(r) : null;
  }

  async createUser(data: {
    id: string;
    email: string | null;
    name: string | null;
    avatarUrl: string | null;
    authProvider: string;
    providerUserId: string;
  }): Promise<User> {
    const ts = now();
    this.db
      .prepare(
        `INSERT INTO users (id,email,name,avatar_url,auth_provider,provider_user_id,plan_id,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        data.id,
        data.email,
        data.name,
        data.avatarUrl,
        data.authProvider,
        data.providerUserId,
        'free',
        ts,
        ts,
      );
    return (await this.findUserById(data.id))!;
  }

  async updateUserPlan(userId: string, planId: string): Promise<void> {
    this.db
      .prepare('UPDATE users SET plan_id=?, updated_at=? WHERE id=?')
      .run(planId, now(), userId);
  }

  // ----- connections -----
  async findConnection(userId: string, type: string): Promise<ConnectionRow | null> {
    const r = this.db
      .prepare('SELECT * FROM connections WHERE user_id=? AND type=?')
      .get(userId, type);
    return r ? mapConnection(r) : null;
  }

  async upsertConnection(input: InsertConnection): Promise<void> {
    const ctx = this.db.prepare(
      `INSERT INTO connections (id,user_id,type,status,label,detail,encrypted_token,config_json,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(user_id,type) DO UPDATE SET
         status=excluded.status,label=excluded.label,detail=excluded.detail,
         encrypted_token=COALESCE(excluded.encrypted_token,connections.encrypted_token),
         config_json=COALESCE(excluded.config_json,connections.config_json),
         updated_at=excluded.updated_at`,
    );
    const ts = now();
    ctx.run(
      randomUUID(),
      input.userId,
      input.type,
      input.status,
      input.label ?? null,
      input.detail ?? null,
      input.encryptedToken ?? null,
      input.config !== undefined ? JSON.stringify(input.config) : null,
      ts,
      ts,
    );
  }

  async setConnectionStatus(
    userId: string,
    type: string,
    status: string,
    detail?: string | null,
  ): Promise<void> {
    this.db
      .prepare('UPDATE connections SET status=?, detail=?, updated_at=? WHERE user_id=? AND type=?')
      .run(status, detail ?? null, now(), userId, type);
  }

  async clearConnection(userId: string, type: string): Promise<void> {
    this.db.prepare('DELETE FROM connections WHERE user_id=? AND type=?').run(userId, type);
  }

  async listConnections(userId: string): Promise<ConnectionRow[]> {
    const rows = this.db
      .prepare('SELECT * FROM connections WHERE user_id=? ORDER BY type')
      .all(userId) as unknown[];
    return rows.map(mapConnection);
  }

  // ----- projects -----
  async listProjects(userId: string): Promise<ProjectRow[]> {
    const rows = this.db
      .prepare('SELECT * FROM projects WHERE user_id=? ORDER BY updated_at DESC')
      .all(userId) as unknown[];
    return rows.map(mapProject);
  }

  async createProject(data: {
    id: string;
    userId: string;
    name: string;
    description: string | null;
    stack: string;
  }): Promise<ProjectRow> {
    const ts = now();
    this.db
      .prepare(
        `INSERT INTO projects (id,user_id,name,description,stack,status,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?)`,
      )
      .run(data.id, data.userId, data.name, data.description, data.stack, 'created', ts, ts);
    return (await this.findProjectById(data.id))!;
  }

  async findProjectById(id: string): Promise<ProjectRow | null> {
    const r = this.db.prepare('SELECT * FROM projects WHERE id=?').get(id);
    return r ? mapProject(r) : null;
  }

  async updateProject(
    id: string,
    patch: Partial<Pick<ProjectRow, 'name' | 'description' | 'status' | 'repoOwner' | 'repoName'>>,
  ): Promise<void> {
    const sets: string[] = [];
    const vals: Array<string | number | null> = [];
    if (patch.name !== undefined) { sets.push('name=?'); vals.push(patch.name); }
    if (patch.description !== undefined) { sets.push('description=?'); vals.push(patch.description); }
    if (patch.status !== undefined) { sets.push('status=?'); vals.push(patch.status); }
    if (patch.repoOwner !== undefined) { sets.push('repo_owner=?'); vals.push(patch.repoOwner); }
    if (patch.repoName !== undefined) { sets.push('repo_name=?'); vals.push(patch.repoName); }
    if (sets.length === 0) return;
    sets.push('updated_at=?');
    vals.push(now(), id);
    this.db.prepare(`UPDATE projects SET ${sets.join(', ')} WHERE id=?`).run(...vals);
  }

  async countProjects(userId: string): Promise<number> {
    const r = this.db.prepare('SELECT COUNT(*) AS c FROM projects WHERE user_id=?').get(userId) as {
      c: number;
    };
    return Number(r.c);
  }

  // ----- messages -----
  async addMessage(data: { id: string; projectId: string; role: string; content: string; tokens: number }): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO messages (id,project_id,role,content,tokens,created_at) VALUES (?,?,?,?,?,?)`,
      )
      .run(data.id, data.projectId, data.role, data.content, data.tokens, now());
  }
  async listMessages(projectId: string): Promise<MessageRow[]> {
    const rows = this.db
      .prepare('SELECT * FROM messages WHERE project_id=? ORDER BY created_at ASC')
      .all(projectId) as unknown[];
    return rows.map(mapMessage);
  }

  // ----- revisions -----
  async addRevision(data: {
    id: string;
    projectId: string;
    messageId: string | null;
    commitSha: string | null;
    operations: unknown;
  }): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO revisions (id,project_id,message_id,commit_sha,operations_json,created_at) VALUES (?,?,?,?,?,?)`,
      )
      .run(
        data.id,
        data.projectId,
        data.messageId,
        data.commitSha,
        data.operations !== undefined ? JSON.stringify(data.operations) : null,
        now(),
      );
  }
  async listRevisions(projectId: string): Promise<RevisionRow[]> {
    const rows = this.db
      .prepare('SELECT * FROM revisions WHERE project_id=? ORDER BY created_at DESC')
      .all(projectId) as unknown[];
    return rows.map((r) => row<RevisionRow>(r));
  }

  // ----- deployments -----
  async addDeployment(data: {
    id: string;
    projectId: string;
    provider: string;
    externalId: string | null;
    status: string;
    url: string | null;
    logsUrl: string | null;
  }): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO deployments (id,project_id,provider,external_id,status,url,logs_url,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
      )
      .run(data.id, data.projectId, data.provider, data.externalId, data.status, data.url, data.logsUrl, now(), now());
  }
  async listDeployments(projectId: string): Promise<DeploymentRow[]> {
    const rows = this.db
      .prepare('SELECT * FROM deployments WHERE project_id=? ORDER BY created_at DESC')
      .all(projectId) as unknown[];
    return rows.map((r) => row<DeploymentRow>(r));
  }

  // ----- usage -----
  async getUsage(userId: string, month: string): Promise<UsageRow> {
    const r = this.db.prepare('SELECT * FROM usage WHERE user_id=? AND month=?').get(userId, month);
    if (r) return mapUsage(r);
    const ts = now();
    this.db
      .prepare('INSERT INTO usage (id,user_id,month,credits_used,platform_tokens,updated_at) VALUES (?,?,?,?,?,?)')
      .run(randomUUID(), userId, month, 0, 0, ts);
    return (await this.getUsage(userId, month))!;
  }

  async addCreditsUsed(userId: string, month: string, credits: number, tokens: number): Promise<UsageRow> {
    const cur = await this.getUsage(userId, month);
    this.db
      .prepare('UPDATE usage SET credits_used=?, platform_tokens=?, updated_at=? WHERE id=?')
      .run(cur.creditsUsed + credits, cur.platformTokens + tokens, now(), cur.id);
    return (await this.getUsage(userId, month))!;
  }

  // ----- subscriptions -----
  async upsertSubscription(data: {
    userId: string;
    membershipId: string | null;
    planId: string;
    status: string;
    currentPeriodEnd: string | null;
  }): Promise<void> {
    const ctx = this.db.prepare(
      `INSERT INTO subscriptions (id,user_id,membership_id,plan_id,status,current_period_end,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(user_id) DO UPDATE SET
         membership_id=excluded.membership_id, plan_id=excluded.plan_id, status=excluded.status,
         current_period_end=excluded.current_period_end, updated_at=excluded.updated_at`,
    );
    const ts = now();
    ctx.run(randomUUID(), data.userId, data.membershipId, data.planId, data.status, data.currentPeriodEnd, ts, ts);
  }

  async getSubscription(userId: string): Promise<SubscriptionRow | null> {
    const r = this.db.prepare('SELECT * FROM subscriptions WHERE user_id=?').get(userId);
    return r ? mapSubscription(r) : null;
  }

  // ----- webhook events -----
  async findWebhookEvent(provider: string, eventId: string): Promise<WebhookEventRow | null> {
    const r = this.db.prepare('SELECT * FROM webhook_events WHERE provider=? AND event_id=?').get(provider, eventId);
    return r ? mapWebhookEvent(r) : null;
  }
  async insertWebhookEvent(data: {
    provider: string;
    eventId: string;
    eventType: string;
    handled: boolean;
    raw: string;
  }): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO webhook_events (id,provider,event_id,event_type,handled,raw_json,created_at) VALUES (?,?,?,?,?,?,?)`,
      )
      .run(randomUUID(), data.provider, data.eventId, data.eventType, data.handled ? 1 : 0, data.raw, now());
  }

  async deleteUserData(userId: string): Promise<void> {
    this.db.prepare('DELETE FROM usage WHERE user_id=?').run(userId);
    this.db.prepare('DELETE FROM subscriptions WHERE user_id=?').run(userId);
    this.db.prepare('DELETE FROM projects WHERE user_id=?').run(userId);
    this.db.prepare('DELETE FROM connections WHERE user_id=?').run(userId);
    this.db.prepare('DELETE FROM users WHERE id=?').run(userId);
  }

  async close(): Promise<void> {
    this.db.close();
  }
}

function mapUser(r: unknown): User {
  const x = r as Record<string, unknown>;
  return {
    id: String(x.id),
    email: (x.email as string) ?? null,
    name: (x.name as string) ?? null,
    avatarUrl: (x.avatar_url as string) ?? null,
    authProvider: String(x.auth_provider),
    providerUserId: String(x.provider_user_id),
    planId: String(x.plan_id ?? 'free'),
    createdAt: String(x.created_at),
    updatedAt: String(x.updated_at),
  };
}

function mapConnection(r: unknown): ConnectionRow {
  const x = r as Record<string, unknown>;
  return {
    id: String(x.id),
    userId: String(x.user_id),
    type: String(x.type),
    status: String(x.status),
    label: (x.label as string) ?? null,
    detail: (x.detail as string) ?? null,
    encryptedToken: (x.encrypted_token as string) ?? null,
    configJson: (x.config_json as string) ?? null,
    createdAt: String(x.created_at),
    updatedAt: String(x.updated_at),
  };
}

function mapProject(r: unknown): ProjectRow {
  const x = r as Record<string, unknown>;
  return {
    id: String(x.id),
    userId: String(x.user_id),
    name: String(x.name),
    description: (x.description as string) ?? null,
    stack: String(x.stack),
    repoOwner: (x.repo_owner as string) ?? null,
    repoName: (x.repo_name as string) ?? null,
    status: String(x.status),
    createdAt: String(x.created_at),
    updatedAt: String(x.updated_at),
  };
}

function mapMessage(r: unknown): MessageRow {
  const x = r as Record<string, unknown>;
  return {
    id: String(x.id),
    projectId: String(x.project_id),
    role: String(x.role),
    content: String(x.content),
    tokens: Number(x.tokens),
    createdAt: String(x.created_at),
  };
}

function mapSubscription(r: unknown): SubscriptionRow {
  const x = r as Record<string, unknown>;
  return { id:String(x.id), userId:String(x.user_id), membershipId:(x.membership_id as string) ?? null, planId:String(x.plan_id), status:String(x.status), currentPeriodEnd:(x.current_period_end as string) ?? null, createdAt:String(x.created_at), updatedAt:String(x.updated_at) };
}

function mapWebhookEvent(r: unknown): WebhookEventRow {
  const x = r as Record<string, unknown>;
  return { id:String(x.id), provider:String(x.provider), eventId:String(x.event_id), eventType:String(x.event_type), handled:!!x.handled, rawJson:String(x.raw_json), createdAt:String(x.created_at) };
}

function mapUsage(r: unknown): UsageRow {
  const x = r as Record<string, unknown>;
  return {
    id: String(x.id),
    userId: String(x.user_id),
    month: String(x.month),
    creditsUsed: Number(x.credits_used),
    platformTokens: Number(x.platform_tokens),
    updatedAt: String(x.updated_at),
  };
}
