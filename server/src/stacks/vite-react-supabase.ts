/** The single shipped stack: a copy of templates/vite-react-supabase. */

import { promises as fs } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StackTemplate, FileToWrite } from '../providers/hosting.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
// ../../templates/vite-react-supabase
export const TEMPLATE_ROOT = join(__dirname, '..', '..', '..', 'templates', 'vite-react-supabase');

export const viteReactSupabase: StackTemplate = {
  id: 'vite-react-supabase',
  name: 'Vite + React + Supabase',
  description: 'TypeScript SPA with Supabase auth + RLS, deployable anywhere as static files.',
  buildCommand: 'npm run build',
  outputDir: 'dist',
  async scaffold(projectName: string): Promise<FileToWrite[]> {
    const files = await readTree(TEMPLATE_ROOT);
    // Rename the app in package.json and index.html title.
    return files.map((f) => {
      let content = f.content;
      if (f.path === 'package.json') content = content.replace('"my-ship-it-app"', `"${slugify(projectName)}"`);
      if (f.path === 'index.html') content = content.replace('<title>My app</title>', `<title>${projectName}</title>`);
      return { path: f.path, content };
    });
  },
};

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'app';
}

/** Recursively read a template dir into repo-relative {path, content} entries. */
async function readTree(root: string): Promise<FileToWrite[]> {
  const out: FileToWrite[] = [];
  async function walk(dir: string) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const abs = join(dir, e.name);
      if (e.isDirectory()) {
        await walk(abs);
      } else {
        const rel = relative(TEMPLATE_ROOT, abs);
        const content = await fs.readFile(abs, 'utf8');
        out.push({ path: rel.split('\\').join('/'), content });
      }
    }
  }
  await walk(root);
  return out;
}