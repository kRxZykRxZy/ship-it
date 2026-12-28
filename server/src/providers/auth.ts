/**
 * Authentication provider interface with a mock and a Supabase implementation.
 *
 * Login only *identifies* the user (email, profile) — it never asks for repo
 * access. Repo access is GitHub's App-provided token, configured later.
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AuthMode, Config } from '../config.js';

export interface AuthIdentity {
  providerUserId: string;
  email: string | null;
  name: string | null;
  avatarUrl: string | null;
}

export type AuthCredentials =
  | { provider: 'mock'; label?: string }
  | { provider: 'supabase'; accessToken: string };

export interface AuthProvider {
  readonly mode: AuthMode;
  /** Verify credentials and return a stable identity, or null if invalid. */
  authenticate(credentials: AuthCredentials): Promise<AuthIdentity | null>;
}

class MockAuthProvider implements AuthProvider {
  readonly mode: AuthMode = 'mock';
  async authenticate(credentials: AuthCredentials): Promise<AuthIdentity | null> {
    if (credentials.provider !== 'mock') return null;
    return {
      providerUserId: 'test-user',
      email: 'test@example.com',
      name: credentials.label || 'Test User',
      avatarUrl: null,
    };
  }
}

class SupabaseAuthProvider implements AuthProvider {
  readonly mode: AuthMode = 'supabase';
  private admin: SupabaseClient;
  constructor(config: Config) {
    if (!config.supabaseUrl || !config.supabaseSecretKey) {
      throw new Error('Supabase auth requires SUPABASE_URL and SUPABASE_SECRET_KEY');
    }
    this.admin = createClient(config.supabaseUrl, config.supabaseSecretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }

  async authenticate(credentials: AuthCredentials): Promise<AuthIdentity | null> {
    if (credentials.provider !== 'supabase') return null;
    try {
      const { data, error } = await this.admin.auth.getUser(credentials.accessToken);
      if (error || !data.user) return null;
      const u = data.user;
      return {
        providerUserId: u.id,
        email: u.email ?? null,
        name: (u.user_metadata?.['full_name'] as string) ||
          (u.user_metadata?.['name'] as string) ||
          u.email?.split('@')[0] ||
          null,
        avatarUrl: (u.user_metadata?.['avatar_url'] as string) || null,
      };
    } catch {
      return null;
    }
  }
}

export function createAuthProvider(config: Config): AuthProvider {
  if (config.authProvider === 'supabase') return new SupabaseAuthProvider(config);
  return new MockAuthProvider();
}