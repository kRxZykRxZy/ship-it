/** Build the full provider set from validated config. */

import { Config } from '../config.js';
import { Database } from '../db/types.js';
import { AuthProvider, createAuthProvider } from './auth.js';
import { AiProvider, createAiProvider } from './ai.js';
import { GithubProvider, createGithubProvider } from './github.js';
import { BillingProvider, createBillingProvider } from './billing.js';
import { SupabaseConnectProvider, createSupabaseConnectProvider } from './supabase-connect.js';

export interface Providers {
  auth: AuthProvider;
  ai: AiProvider;
  github: GithubProvider;
  billing: BillingProvider;
  supabaseConnect: SupabaseConnectProvider;
  db: Database;
}

export function createProviders(config: Config): Providers {
  return {
    auth: createAuthProvider(config),
    ai: createAiProvider(config.aiProvider),
    github: createGithubProvider(config.githubProvider),
    billing: createBillingProvider(config.billingProvider),
    supabaseConnect: createSupabaseConnectProvider(config.supabaseConnectProvider),
    db: createDb(config),
  };
}

import { createDatabase } from '../db/index.js';
function createDb(config: Config) {
  return createDatabase(config);
}