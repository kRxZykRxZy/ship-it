/** Row types and the Database interface. */

export interface User {
  id: string;
  email: string | null;
  name: string | null;
  avatarUrl: string | null;
  authProvider: string; // 'mock' | 'supabase'
  providerUserId: string;
  planId: string; // derived / stored plan
  createdAt: string;
  updatedAt: string;
}

export interface ConnectionRow {
  id: string;
  userId: string;
  type: string; // CONN_TYPES
  status: string;
  label: string | null;
  detail: string | null;
  encryptedToken: string | null; // AES-256-GCM ciphertext of secret
  /** Non-secret config, e.g. account id, repo selection. */
  configJson: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InsertConnection {
  userId: string;
  type: string;
  status: string;
  label?: string | null;
  detail?: string | null;
  encryptedToken?: string | null;
  config?: unknown;
}

export interface ProjectRow {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  stack: string; // 'vite-react-supabase'
  repoOwner: string | null;
  repoName: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface MessageRow {
  id: string;
  projectId: string;
  role: string; // 'user' | 'assistant' | 'system'
  content: string;
  tokens: number;
  createdAt: string;
}

export interface RevisionRow {
  id: string;
  projectId: string;
  messageId: string | null;
  commitSha: string | null;
  operationsJson: string | null;
  createdAt: string;
}

export interface DeploymentRow {
  id: string;
  projectId: string;
  provider: string;
  externalId: string | null;
  status: string;
  url: string | null;
  logsUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UsageRow {
  id: string;
  userId: string;
  month: string; // 'YYYY-MM'
  creditsUsed: number;
  platformTokens: number;
  updatedAt: string;
}

export interface SubscriptionRow {
  id: string;
  userId: string;
  membershipId: string | null;
  planId: string;
  status: string;
  currentPeriodEnd: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookEventRow {
  id: string;
  provider: string;
  eventId: string;
  eventType: string;
  handled: boolean;
  rawJson: string;
  createdAt: string;
}

/** Methods the data layer must expose. Grows across phases. */
export interface Database {
  readonly kind: 'sqlite' | 'supabase';

  // users
  findUserByProvider(provider: string, providerUserId: string): Promise<User | null>;
  findUserById(id: string): Promise<User | null>;
  createUser(data: {
    id: string;
    email: string | null;
    name: string | null;
    avatarUrl: string | null;
    authProvider: string;
    providerUserId: string;
  }): Promise<User>;
  updateUserPlan(userId: string, planId: string): Promise<void>;

  // connections
  findConnection(userId: string, type: string): Promise<ConnectionRow | null>;
  upsertConnection(input: InsertConnection): Promise<void>;
  setConnectionStatus(
    userId: string,
    type: string,
    status: string,
    detail?: string | null,
  ): Promise<void>;
  clearConnection(userId: string, type: string): Promise<void>;
  listConnections(userId: string): Promise<ConnectionRow[]>;

  // projects
  listProjects(userId: string): Promise<ProjectRow[]>;
  createProject(data: {
    id: string;
    userId: string;
    name: string;
    description: string | null;
    stack: string;
  }): Promise<ProjectRow>;
  findProjectById(id: string): Promise<ProjectRow | null>;
  updateProject(
    id: string,
    patch: Partial<Pick<ProjectRow, 'name' | 'description' | 'status' | 'repoOwner' | 'repoName'>>,
  ): Promise<void>;
  countProjects(userId: string): Promise<number>;

  // messages
  addMessage(data: {
    id: string;
    projectId: string;
    role: string;
    content: string;
    tokens: number;
  }): Promise<void>;
  listMessages(projectId: string): Promise<MessageRow[]>;

  // revisions
  addRevision(data: {
    id: string;
    projectId: string;
    messageId: string | null;
    commitSha: string | null;
    operations: unknown;
  }): Promise<void>;
  listRevisions(projectId: string): Promise<RevisionRow[]>;
  setRevisionCommit(revisionId: string, commitSha: string): Promise<void>;

  // usage
  getUsage(userId: string, month: string): Promise<UsageRow>;
  addCreditsUsed(userId: string, month: string, credits: number, tokens: number): Promise<UsageRow>;

  // subscriptions
  upsertSubscription(data: {
    userId: string;
    membershipId: string | null;
    planId: string;
    status: string;
    currentPeriodEnd: string | null;
  }): Promise<void>;
  getSubscription(userId: string): Promise<SubscriptionRow | null>;

  // webhook events (dedupe)
  findWebhookEvent(provider: string, eventId: string): Promise<WebhookEventRow | null>;
  insertWebhookEvent(data: {
    provider: string;
    eventId: string;
    eventType: string;
    handled: boolean;
    raw: string;
  }): Promise<void>;

  /** Remove all of our data for a user (their repos/sites/DBs are untouched). */
  deleteUserData(userId: string): Promise<void>;

  close(): Promise<void>;
}
