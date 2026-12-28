/** Zod schema for the model's structured file-edit output. */

import { z } from 'zod';
import { FileOperation } from '@shipit/shared';

const fileOperation = z.discriminatedUnion('op', [
  z.object({ op: z.literal('create'), path: z.string(), content: z.string() }),
  z.object({ op: z.literal('replace'), path: z.string(), content: z.string() }),
  z.object({ op: z.literal('delete'), path: z.string() }),
]);

export const dependencyEditSchema = z.object({
  name: z.string(),
  version: z.string().optional(),
});

export const fileEditSchema = z.object({
  files: z.array(fileOperation).default([]),
  dependencies: z.array(dependencyEditSchema).default([]),
  summary: z.string().optional(),
});

export type FileEdit = z.infer<typeof fileEditSchema>;

/**
 * Parse a model reply into a structured FileEdit. Tolerates a JSON object
 * wrapped in markdown-code-fence noise.
 */
export function parseFileEdit(reply: string): { ok: true; edit: FileEdit } | { ok: false; error: string } {
  let text = reply.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  if (fence) text = fence[1].trim();
  // Fall back to the trailing JSON object if the model appended prose.
  if (!text.startsWith('{')) {
    const brace = text.indexOf('{');
    const last = text.lastIndexOf('}');
    if (brace !== -1 && last !== -1 && last > brace) text = text.slice(brace, last + 1);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: `model output was not valid JSON: ${(e as Error).message}` };
  }
  const result = fileEditSchema.safeParse(parsed);
  if (!result.success) {
    return { ok: false, error: `model output failed schema validation: ${result.error.message}` };
  }
  return { ok: true, edit: result.data as FileEdit };
}

export type { FileOperation };