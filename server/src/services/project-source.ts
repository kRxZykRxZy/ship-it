/** Assemble the current full source of a project: template scaffold + edits. */

import { Providers } from '../providers/registry.js';
import { viteReactSupabase } from '../stacks/vite-react-supabase.js';
import { ProjectRow } from '../db/types.js';
import { FileOperation } from '@shipit/shared';

/** Rebuild the virtual filesystem of a project (mirrors the repo content). */
export async function buildProjectSource(
  providers: Providers,
  project: Pick<ProjectRow, 'id' | 'name'>,
): Promise<{ files: Record<string, string> }> {
  const files: Record<string, string> = {};
  // Start from the template scaffold.
  const scaffold = await viteReactSupabase.scaffold(project.name);
  for (const f of scaffold) files[f.path] = f.content;

  // Apply every accepted revision's operations in order (create/replace/delete).
  const revisions = await providers.db.listRevisions(project.id);
  for (const rev of revisions) {
    if (!rev.operationsJson) continue;
    let ops: FileOperation[];
    try {
      const parsed = JSON.parse(rev.operationsJson);
      ops = Array.isArray(parsed?.files) ? parsed.files : parsed;
    } catch {
      continue;
    }
    for (const op of ops) {
      const path = op.path.replace(/^\/+/, '');
      if (op.op === 'delete') {
        delete files[path];
      } else if (typeof op.content === 'string') {
        files[path] = op.content;
      }
    }
  }
  return { files };
}