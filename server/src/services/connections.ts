/** Build the connection checklist for a user without exposing tokens. */

import { ConnectionDTO, ConnectionType, CONNECTION_LABELS, CONN_TYPES } from '@shipit/shared';
import { Providers } from '../providers/registry.js';

/**
 * Build a status checklist for each supported connection type.
 * Only GitHub is *required* before the first prompt; the AI key is required on
 * plans without platform AI. Everything else is opportunistic.
 */
export async function buildConnectionsChecklist(
  providers: Providers,
  userId: string,
  opts?: { platformAiEnabled: boolean; planHasPlatformAI: boolean },
): Promise<ConnectionDTO[]> {
  const rows = await providers.db.listConnections(userId);
  const byType = new Map(rows.map((r) => [r.type, r]));

  const out: ConnectionDTO[] = [];
  for (const type of CONN_TYPES) {
    const row = byType.get(type as string);
    out.push(await toDTO(type as ConnectionType, row, opts));
  }
  return out;
}

async function toDTO(
  type: ConnectionType,
  row: { status: string; label: string | null; detail: string | null } | undefined,
  opts?: { platformAiEnabled: boolean; planHasPlatformAI: boolean },
): Promise<ConnectionDTO> {
  const label = CONNECTION_LABELS[type];

  if (!row) {
    // Requires setup:
    if (type === 'github') {
      return { type, status: 'needs_setup', label: label + ' (required)', testable: true, disconnectable: false, detail: 'Connect to get started' };
    }
    if (type === 'ai' && !opts?.platformAiEnabled) {
      return { type, status: 'needs_setup', label, testable: true, disconnectable: false, detail: 'Free plan: bring your own AI key' };
    }
    return { type, status: 'disconnected', label, testable: false, disconnectable: false };
  }

  const mapStatus = (s: string) => (s === 'connected' ? 'connected' : s === 'error' ? 'error' : 'disconnected') as ConnectionDTO['status'];
  const status = mapStatus(row.status);
  const ordinal = row.status === 'connected' ? 'connected' : row.status;
  void ordinal;
  return {
    type,
    status,
    label: row.label || label,
    detail: status === 'error' ? (row.detail ?? '') : status === 'disconnected' ? row.detail ?? 'Setup incomplete' : null,
    testable: true,
    disconnectable: true,
  };
}