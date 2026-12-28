/**
 * Hosting providers sit behind a DeployAdapter interface and generated app
 * stacks behind a StackTemplate interface. Working Cloudflare, Netlify and
 * Render adapters are implemented in the publishing phase; mocks are here so
 * mock mode works with no accounts.
 */

import { HostingMode } from '../config.js';
import { FileToWrite, RepoRef } from './github.js';

export type { FileToWrite, RepoRef } from './github.js';
export type DeployProvider = 'cloudflare' | 'netlify' | 'render';

export const DEPLOY_PROVIDERS: DeployProvider[] = ['cloudflare', 'netlify', 'render'];

/** A generated app "stack". Version 1 ships only vite-react-supabase. */
export interface StackTemplate {
  id: string;
  name: string;
  description: string;
  /** npm scripts the build relies on. */
  buildCommand: string;
  /** static output dir consumed by Netlify/Cloudflare static hosting. */
  outputDir: string;
  /** Scaffold a fresh repo from the template (branch/root copy). */
  scaffold(projectName: string): Promise<FileToWrite[]>;
}

export interface DeployInput {
  repo: RepoRef;
  template: StackTemplate;
  /** encrypted/secret env to set on the provider. */
  env: Record<string, string>;
  /** public build-time variables. */
  buildEnv: Record<string, string>;
}

export type DeployStatus = 'queued' | 'building' | 'ready' | 'error' | 'removed';

export interface DeployAdapter {
  provider: DeployProvider;
  /** Trigger a deploy (real adapters usually just report; deploys run on push). */
  deploy(input: DeployInput): Promise<{ externalId: string }>;
  status(externalId: string): Promise<{ status: DeployStatus; url: string | null; error?: string }>;
  logs(externalId: string): Promise<string>;
  setEnv(project: string, key: string, value: string, isSecret: boolean): Promise<void>;
  rollback(externalId: string, targetVersion?: string): Promise<void>;
}

class MockDeployAdapter implements DeployAdapter {
  provider: DeployProvider;
  private deployed: Map<string, { status: DeployStatus; url: string | null }> = new Map();
  constructor(provider: DeployProvider) {
    this.provider = provider;
  }
  async deploy() {
    const id = `mock-${Math.random().toString(16).slice(2, 8)}`;
    this.deployed.set(id, { status: 'ready', url: `https://mock-${this.provider}.example.dev` });
    return { externalId: id };
  }
  async status(externalId: string) {
    const d = this.deployed.get(externalId);
    return d ?? { status: 'queued', url: null };
  }
  async logs() {
    return `Mock ${this.provider} deploy logs:\n- build ok\n- published live URL`;
  }
  async setEnv() {
    /* recorded no-op */
  }
  async rollback() {
    /* recorded no-op */
  }
}

const adapters: Record<DeployProvider, MockDeployAdapter> = {
  cloudflare: new MockDeployAdapter('cloudflare'),
  netlify: new MockDeployAdapter('netlify'),
  render: new MockDeployAdapter('render'),
};

export function getDeployAdapter(provider: DeployProvider, mode: HostingMode): DeployAdapter {
  if (provider === 'cloudflare') return adapters.cloudflare;
  if (provider === 'netlify') return adapters.netlify;
  if (provider === 'render') return adapters.render;
  void mode;
  throw new Error(`unknown deploy provider: ${provider}`);
}