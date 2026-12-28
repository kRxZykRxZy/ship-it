/** ZIP download of a project's full source (the self-hosting promise). */

import { Hono } from 'hono';
import { TextEncoder } from 'node:util';
import { AppEnv, apiError, csrfMiddleware, requireUser, sendError } from '../middleware/auth.js';
import { buildProjectSource } from '../services/project-source.js';

export const downloadRoutes = new Hono<AppEnv>();

downloadRoutes.use('*', csrfMiddleware, requireUser);

async function loadProject(c: import('hono').Context<AppEnv>) {
  const user = c.get('user')!;
  const project = await c.get('db').findProjectById(c.req.param('id') as string);
  if (!project || project.userId !== user.id) return null;
  return project;
}

downloadRoutes.get('/:id', async (c) => {
  const project = await loadProject(c);
  if (!project) return sendError(c, 404, apiError('NOT_FOUND', 'Project not found.'));
  const { files } = await buildProjectSource(c.get('providers'), project);

  const zip = await zipFiles(project.name, files);
  const safeName = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'app';
  return new Response(zip, {
    status: 200,
    headers: {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${safeName}-source.zip"`,
    },
  });
});

import { zipSync } from 'fflate';
async function zipFiles(projectName: string, files: Record<string, string>): Promise<Uint8Array> {
  const prefix = slugify(projectName) + '/';
  const out: Record<string, Uint8Array> = {};
  for (const [path, content] of Object.entries(files)) {
    out[prefix + path] = new TextEncoder().encode(content);
  }
  // We don't include node_modules/.env; dist is generated from source.
  return zipSync(out, { level: 6 });
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'app';
}