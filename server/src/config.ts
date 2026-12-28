import { randomBytes } from 'node:crypto';
import { z } from 'zod';
/**
 * Startup environment validation with Zod.
 *
 * Only variables for the *chosen* providers are required, so mock mode works
 * with no accounts and no keys. Values prefixed VITE_ are the only ones that
 * ever reach the browser.
 */

export const AUTH_MODES = ['mock', 'supabase'] as const;
export type AuthMode = (typeof AUTH_MODES)[number];

export const DB_DRIVERS = ['sqlite', 'supabase'] as const;
export type DbDriver = (typeof DB_DRIVERS)[number];

export const GITHUB_MODES = ['mock', 'github'] as const;
export type GithubMode = (typeof GITHUB_MODES)[number];

export const HOSTING_MODES = ['mock', 'live'] as const;
export type HostingMode = (typeof HOSTING_MODES)[number];

export const CONNECT_MODES = ['mock', 'supabase'] as const;
export type ConnectMode = (typeof CONNECT_MODES)[number];

export const AI_MODES = ['mock', 'openai_compatible'] as const;
export type AiMode = (typeof AI_MODES)[number];

export const BILLING_MODES = ['mock', 'whop'] as const;
export type BillingMode = (typeof BILLING_MODES)[number];

const boolStr = z
  .union([z.literal('true'), z.literal('false'), z.literal('1'), z.literal('0'), z.literal('')])
  .transform((v) => v === 'true' || v === '1');
const optBool = (env: Record<string, string | undefined>, key: string): { enabled: boolean; set: boolean } => {
  const v = env[key];
  return { enabled: v === 'true' || v === '1', set: v !== undefined && v !== '' };
};

export interface Config {
  nodeEnv: 'development' | 'production' | 'test';
  port: number;
  appName: string;
  appUrl: string;
  previewOrigin: string;
  sessionSecret: string;
  encryptionKey: Uint8Array;

  authProvider: AuthMode;
  dbDriver: DbDriver;
  sqlitePath: string;
  githubProvider: GithubMode;
  hostingProvider: HostingMode;
  supabaseConnectProvider: ConnectMode;
  aiProvider: AiMode;
  billingProvider: BillingMode;

  // Our Supabase project (auth + our own data in production).
  supabaseUrl?: string;
  supabasePublishableKey?: string;
  supabaseSecretKey?: string;

  // GitHub App (repo access).
  githubAppId?: string;
  githubAppSlug?: string;
  githubAppClientId?: string;
  githubAppClientSecret?: string;
  githubAppPrivateKey?: string;

  // Connecting users' Supabase accounts.
  supabaseOAuthClientId?: string;
  supabaseOAuthClientSecret?: string;

  // Platform AI (credits).
  platformAiEnabled: boolean;
  platformAiBaseUrl?: string;
  platformAiApiKey?: string;
  platformAiModel?: string;

  // Whop billing.
  whopApiBase: string;
  whopApiVersionDate: string;
  whopApiKey?: string;
  whopAccountId?: string;
  whopWebhookSecret?: string;
  whopVariantPro?: string;
  whopVariantStudio?: string;

  // VITE_ values exposed to the browser.
  vite: {
    supabaseUrl: string;
    supabasePublishableKey: string;
    appName: string;
    previewOrigin: string;
    authProvider: AuthMode;
    platformAiEnabled: boolean;
  };
}


const str = (v: string | undefined, fallback: string = ''): string =>
  v === undefined || v === '' ? fallback : v;

function randomBytes32(): Uint8Array {
  return randomBytes(32);
}

function randomDevSecret(): string {
  return randomBytes(48).toString('base64url');
}

function validateEncryptionKey(b64: string, missing: string[]): Uint8Array {
  try {
    const key = Buffer.from(b64, 'base64');
    if (key.length !== 32) {
      missing.push('ENCRYPTION_KEY (must be 32 random bytes, base64)');
      return randomBytes(32);
    }
    return key;
  } catch {
    missing.push('ENCRYPTION_KEY (invalid base64)');
    return randomBytes(32);
  }
}

export class ConfigError extends Error {
  missing: string[];
  constructor(missing: string[]) {
    super(`Environment configuration error. Missing or invalid: ${missing.join(', ')}`);
    this.name = 'ConfigError';
    this.missing = missing;
  }
}

/** Parse and validate config. Throws ConfigError with a clear list of issues. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const missing: string[] = [];

  const nodeEnv = str(env.NODE_ENV, 'development');
  if (!['development', 'production', 'test'].includes(nodeEnv)) {
    missing.push('NODE_ENV');
  }

  const authProvider = (str(env.AUTH_PROVIDER, 'mock') ?? 'mock') as AuthMode;
  const dbDriver = (str(env.DB_DRIVER, 'sqlite') ?? 'sqlite') as DbDriver;
  const githubProvider = (str(env.GITHUB_PROVIDER, 'mock') ?? 'mock') as GithubMode;
  const hostingProvider = (str(env.HOSTING_PROVIDER, 'mock') ?? 'mock') as HostingMode;
  const supabaseConnectProvider = (str(env.SUPABASE_CONNECT_PROVIDER, 'mock') ?? 'mock') as ConnectMode;
  const aiProvider = (str(env.AI_PROVIDER, 'mock') ?? 'mock') as AiMode;
  const billingProvider = (str(env.BILLING_PROVIDER, 'mock') ?? 'mock') as BillingMode;

  if (!AUTH_MODES.includes(authProvider as never)) missing.push('AUTH_PROVIDER');
  if (!DB_DRIVERS.includes(dbDriver as never)) missing.push('DB_DRIVER');
  if (!GITHUB_MODES.includes(githubProvider as never)) missing.push('GITHUB_PROVIDER');
  if (!HOSTING_MODES.includes(hostingProvider as never)) missing.push('HOSTING_PROVIDER');
  if (!CONNECT_MODES.includes(supabaseConnectProvider as never)) missing.push('SUPABASE_CONNECT_PROVIDER');
  if (!AI_MODES.includes(aiProvider as never)) missing.push('AI_PROVIDER');
  if (!BILLING_MODES.includes(billingProvider as never)) missing.push('BILLING_PROVIDER');

  // Session/encryption secrets are required in production but generated in
  // memory for development/test so mock mode boots with no `.env` at all.
  const isProd = nodeEnv === 'production';
  let sessionSecret = str(env.SESSION_SECRET);
  let encryptionKey: Uint8Array = new Uint8Array(0);
  const encryptionB64 = str(env.ENCRYPTION_KEY);
  if (isProd) {
    if (!sessionSecret) missing.push('SESSION_SECRET');
    if (!encryptionB64) {
      missing.push('ENCRYPTION_KEY');
    } else {
      encryptionKey = validateEncryptionKey(encryptionB64, missing);
    }
  } else {
    if (!sessionSecret) sessionSecret = randomDevSecret();
    encryptionKey = encryptionB64 ? validateEncryptionKey(encryptionB64, missing) : randomBytes32();
  }

  // Conditional requirements based on chosen providers.
  const supabaseUrl = str(env.SUPABASE_URL);
  const supabasePublishableKey = str(env.SUPABASE_PUBLISHABLE_KEY);
  const supabaseSecretKey = str(env.SUPABASE_SECRET_KEY);
  if (authProvider === 'supabase' || dbDriver === 'supabase' || supabaseConnectProvider === 'supabase') {
    if (!supabaseUrl) missing.push('SUPABASE_URL');
    if (!supabasePublishableKey) missing.push('SUPABASE_PUBLISHABLE_KEY');
    if (!supabaseSecretKey) missing.push('SUPABASE_SECRET_KEY');
  }

  if (githubProvider === 'github') {
    for (const k of ['GITHUB_APP_ID', 'GITHUB_APP_CLIENT_ID', 'GITHUB_APP_CLIENT_SECRET', 'GITHUB_APP_PRIVATE_KEY']) {
      if (!str(env[k])) missing.push(k);
    }
  }
  if (supabaseConnectProvider === 'supabase') {
    for (const k of ['SUPABASE_OAUTH_CLIENT_ID', 'SUPABASE_OAUTH_CLIENT_SECRET']) {
      if (!str(env[k])) missing.push(k);
    }
  }

  const platformAiEnabled = optBool(env, 'PLATFORM_AI_ENABLED').enabled;
  if (platformAiEnabled && aiProvider !== 'mock') {
    for (const k of ['PLATFORM_AI_BASE_URL', 'PLATFORM_AI_API_KEY', 'PLATFORM_AI_MODEL']) {
      if (!str(env[k])) missing.push(k);
    }
  }

  if (billingProvider === 'whop') {
    for (const k of ['WHOP_API_KEY', 'WHOP_ACCOUNT_ID', 'WHOP_WEBHOOK_SECRET']) {
      if (!str(env[k])) missing.push(k);
    }
  }

  if (missing.length > 0) {
    throw new ConfigError(missing);
  }

  const whopApiBase = str(env.WHOP_API_BASE, 'https://sandbox-api.whop.com/api/v1')!;
  const whopApiVersionDate = str(env.WHOP_API_VERSION_DATE, '2026-10-27-2')!;

  // Production guard: no mock providers may be on in production.
  if (nodeEnv === 'production') {
    const mocks = [
      authProvider === 'mock' && 'AUTH_PROVIDER',
      dbDriver !== 'supabase' && 'DB_DRIVER',
      githubProvider === 'mock' && 'GITHUB_PROVIDER',
      hostingProvider === 'mock' && 'HOSTING_PROVIDER',
      supabaseConnectProvider === 'mock' && 'SUPABASE_CONNECT_PROVIDER',
      aiProvider === 'mock' && 'AI_PROVIDER',
      billingProvider === 'mock' && 'BILLING_PROVIDER',
    ].filter(Boolean) as string[];
    if (mocks.length > 0) {
      throw new ConfigError([`production mode forbids mock providers; set ${mocks.join(', ')}`]);
    }
  }

  const port = Number(str(env.PORT, '3000'));
  const appName = str(env.APP_NAME, 'Ship It')!;
  const appUrl = str(env.APP_URL, `http://localhost:${port}`)!;
  const previewOrigin = str(env.PREVIEW_ORIGIN, 'http://localhost:3001')!;

  const viteSupabaseUrl = str(env.VITE_SUPABASE_URL, supabaseUrl ?? '')!;
  const viteSupabaseKey = str(env.VITE_SUPABASE_PUBLISHABLE_KEY, supabasePublishableKey ?? '')!;

  return {
    nodeEnv: nodeEnv as 'development' | 'production' | 'test',
    port,
    appName,
    appUrl,
    previewOrigin,
    sessionSecret,
    encryptionKey,
    authProvider,
    dbDriver,
    sqlitePath: str(env.SQLITE_PATH, './data/dev.db')!,
    githubProvider,
    hostingProvider,
    supabaseConnectProvider,
    aiProvider,
    billingProvider,
    supabaseUrl,
    supabasePublishableKey,
    supabaseSecretKey,
    githubAppId: str(env.GITHUB_APP_ID),
    githubAppSlug: str(env.GITHUB_APP_SLUG),
    githubAppClientId: str(env.GITHUB_APP_CLIENT_ID),
    githubAppClientSecret: str(env.GITHUB_APP_CLIENT_SECRET),
    githubAppPrivateKey: str(env.GITHUB_APP_PRIVATE_KEY),
    supabaseOAuthClientId: str(env.SUPABASE_OAUTH_CLIENT_ID),
    supabaseOAuthClientSecret: str(env.SUPABASE_OAUTH_CLIENT_SECRET),
    platformAiEnabled,
    platformAiBaseUrl: str(env.PLATFORM_AI_BASE_URL),
    platformAiApiKey: str(env.PLATFORM_AI_API_KEY),
    platformAiModel: str(env.PLATFORM_AI_MODEL),
    whopApiBase,
    whopApiVersionDate,
    whopApiKey: str(env.WHOP_API_KEY),
    whopAccountId: str(env.WHOP_ACCOUNT_ID),
    whopWebhookSecret: str(env.WHOP_WEBHOOK_SECRET),
    whopVariantPro: str(env.WHOP_VARIANT_ID_PRO),
    whopVariantStudio: str(env.WHOP_VARIANT_ID_STUDIO),
    vite: {
      supabaseUrl: viteSupabaseUrl,
      supabasePublishableKey: viteSupabaseKey,
      appName,
      previewOrigin,
      authProvider,
      platformAiEnabled,
    },
  };
}