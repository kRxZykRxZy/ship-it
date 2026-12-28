/** One shared instance of the database, platform store and runtime manager. */
import type { Config } from '../config.js';
import type { Database } from '../db/types.js';
import { createDatabase } from '../db/index.js';
import { AuthProvider, createAuthProvider } from './auth.js';
import { AiProvider, createAiProvider } from './ai.js';
import { GithubProvider, createGithubProvider } from './github.js';
import { BillingProvider, createBillingProvider } from './billing.js';
import { SupabaseConnectProvider, createSupabaseConnectProvider } from './supabase-connect.js';
import { createPlatformStore, PlatformStore } from '../runtime/platform-store.js';
import { RuntimeManager } from '../runtime/manager.js';

export interface Providers {
  auth:AuthProvider; ai:AiProvider; github:GithubProvider; billing:BillingProvider;
  supabaseConnect:SupabaseConnectProvider; db:Database; platformStore:PlatformStore;
  runtime:RuntimeManager;
}
export function createProviders(config:Config):Providers {
  const db=createDatabase(config);
  const platformStore=createPlatformStore(config);
  return {
    auth:createAuthProvider(config),
    ai:createAiProvider(config.aiProvider),
    github:createGithubProvider(config.githubProvider),
    billing:createBillingProvider(config),
    supabaseConnect:createSupabaseConnectProvider(config.supabaseConnectProvider),
    db,platformStore,runtime:new RuntimeManager(config,db,platformStore)
  };
}
