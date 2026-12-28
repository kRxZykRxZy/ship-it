/** Connection / account roles and provider identifiers. */

export const CONN_TYPES = [
  'github',
  'supabase',
  'cloudflare',
  'netlify',
  'render',
  'ai',
] as const;

export type ConnectionType = (typeof CONN_TYPES)[number];

export const CONNECTION_LABELS: Record<ConnectionType, string> = {
  github: 'GitHub',
  supabase: 'Supabase',
  cloudflare: 'Cloudflare',
  netlify: 'Netlify',
  render: 'Render',
  ai: 'AI provider',
};

/** Connection status values surfaced in the checklist. */
export type ConnectionStatus =
  | 'disconnected'
  | 'needs_setup'
  | 'connected'
  | 'error';

export interface ConnectionDTO {
  type: ConnectionType;
  status: ConnectionStatus;
  /** Human label for the connected account, e.g. GitHub username. */
  label?: string | null;
  /** Terse reason when status is error or needs_setup. */
  detail?: string | null;
  /** True if a test/verify action can be re-run. */
  testable: boolean;
  /** True if a disconnect action is available. */
  disconnectable: boolean;
}