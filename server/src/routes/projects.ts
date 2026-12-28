/** Project routes: list, create, detail, messages and generation. */

import { Hono } from 'hono';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { AppEnv, apiError, csrfMiddleware, requireUser, sendError } from '../middleware/auth.js';
import { resolvePlan } from '@shipit/shared';
import { resolveAi, generateEdit } from '../services/generator.js';
import { buildProjectSource } from '../services/project-source.js';
import { commitProject, undoRevision } from '../services/commits.js';

const createProjectSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(2000).optional(),
});

const generateSchema = z.object({
  prompt: z.string().min(1).max(4000),
});

export const projectsRoutes = new Hono<AppEnv>();

projectsRoutes.use('*', csrfMiddleware, requireUser);

projectsRoutes.get('/', async (c) => {
  const user = c.get('user')!;
  const rows = await c.get('db').listProjects(user.id);
  const runtimeApps = await c.get('providers').runtime.listApps(user.id);
  const runtimeById = new Map(runtimeApps.map((app) => [app.id, app]));
  return c.json({
    projects: rows.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      stack: p.stack,
      status: p.status,
      repo: p.repoOwner && p.repoName ? `${p.repoOwner}/${p.repoName}` : null,
      createdAt: p.createdAt,
      runtimeStatus: runtimeById.get(p.id)?.status ?? 'stopped',
      appUrl: runtimeById.get(p.id)?.url ?? null,
    })),
  });
});

projectsRoutes.post('/', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const body = await c.req.json().catch(() => null);
  const parsed = createProjectSchema.safeParse(body);
  if (!parsed.success) return sendError(c, 400, apiError('VALIDATION', 'Name is required.'));
  const name = parsed.data.name.trim();
  const description = parsed.data.description?.trim() || null;

  const subscription = await db.getSubscription(user.id);
  const plan = resolvePlan(
    subscription
      ? { planId: subscription.planId, active: ['active', 'trialing'].includes(subscription.status) }
      : null,
  );
  const count = await db.countProjects(user.id);
  if (count >= plan.projects) {
    return sendError(
      c,
      403,
      apiError('PLAN_LIMIT', `Your ${plan.name} plan allows ${plan.projects} project(s). Upgrade to add another.`, {
        plan: plan.id,
      }),
    );
  }

  const project = await db.createProject({
    id: randomUUID(),
    userId: user.id,
    name,
    description,
    stack: 'vite-react-supabase',
  });
  const source = await buildProjectSource(c.get('providers'), project);
  await c.get('providers').runtime.saveProjectFiles(user.id, project.id, Object.entries(source.files).map(([path, content]) => ({ path, content })));
  return c.json({ project });
});

async function loadOwnProject(c: import('hono').Context<AppEnv>) {
  const user = c.get('user')!;
  const project = await c.get('db').findProjectById(c.req.param('id') as string);
  if (!project || project.userId !== user.id) return null;
  return project;
}
async function notFound(c: import('hono').Context<AppEnv>) {
  return sendError(c, 404, apiError('NOT_FOUND', 'Project not found.'));
}

projectsRoutes.get('/:id', async (c) => {
  const project = await loadOwnProject(c);
  if (!project) return notFound(c);
  return c.json({
    project: {
      id: project.id,
      name: project.name,
      description: project.description,
      stack: project.stack,
      status: project.status,
      repo: project.repoOwner && project.repoName ? `${project.repoOwner}/${project.repoName}` : null,
      createdAt: project.createdAt,
    },
  });
});

projectsRoutes.get('/:id/messages', async (c) => {
  const project = await loadOwnProject(c);
  if (!project) return notFound(c);
  const messages = await c.get('db').listMessages(project.id);
  return c.json({
    messages: messages.map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.createdAt })),
  });
});

projectsRoutes.get('/:id/source', async (c) => {
  const providers = c.get('providers');
  const project = await loadOwnProject(c);
  if (!project) return notFound(c);
  const stored = await providers.platformStore.listProjectFiles(project.id);
  if (stored.length) return c.json({ files: Object.fromEntries(stored.map((f) => [f.path, f.content])) });
  const { files } = await buildProjectSource(providers, project);
  await providers.runtime.saveProjectFiles(project.userId, project.id, Object.entries(files).map(([path, content]) => ({ path, content })));
  return c.json({ files });
});

projectsRoutes.get('/:id/revisions', async (c) => {
  const project = await loadOwnProject(c);
  if (!project) return notFound(c);
  const revisions = await c.get('db').listRevisions(project.id);
  return c.json({
    revisions: revisions.map((r) => ({
      id: r.id,
      messageId: r.messageId,
      commitId: r.commitSha,
      operations: r.operationsJson ? JSON.parse(r.operationsJson) : null,
      createdAt: r.createdAt,
    })),
  });
});

projectsRoutes.post('/:id/generate', async (c) => {
  const cfg = c.get('config');
  const providers = c.get('providers');
  const user = c.get('user')!;
  const project = await loadOwnProject(c);
  if (!project) return notFound(c);

  const body = await c.req.json().catch(() => null);
  const parsed = generateSchema.safeParse(body);
  if (!parsed.success) return sendError(c, 400, apiError('VALIDATION', 'A prompt is required.'));
  const prompt = parsed.data.prompt.trim();

  let ai;
  try {
    ai = await resolveAi(cfg, providers, user.id);
  } catch (e) {
    return sendError(c, 400, apiError('PROVIDER_NEEDS_SETUP', (e as Error).message));
  }

  const historyRows = await providers.db.listMessages(project.id);
  const history = historyRows
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-8)
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

  let outcome;
  try {
    outcome = await generateEdit(providers, ai, prompt, history);
  } catch (e) {
    return sendError(c, 502, apiError('PROVIDER_ERROR', (e as Error).message));
  }

  await providers.db.addMessage({ id: randomUUID(), projectId: project.id, role: 'user', content: prompt, tokens: 0 });
  const replyMessage = randomUUID();
  await providers.db.addMessage({
    id: replyMessage,
    projectId: project.id,
    role: 'assistant',
    content: outcome.summary,
    tokens: 0,
  });
  await providers.db.addRevision({
    id: randomUUID(),
    projectId: project.id,
    messageId: replyMessage,
    commitSha: null, // committed in the GitHub phase
    operations: { files: outcome.files, dependencies: outcome.dependencies, prompt },
  })
  const updatedSource = await buildProjectSource(providers, project);
  await providers.runtime.saveProjectFiles(user.id, project.id, Object.entries(updatedSource.files).map(([path, content]) => ({ path, content })));;

  return c.json({
    summary: outcome.summary,
    files: outcome.files.map((f) => ({ op: f.op, path: f.path, content: f.content })),
    dependencies: outcome.dependencies,
    retries: outcome.retries,
    aiKind: ai.kind,
    messageId: replyMessage,
  });
});

projectsRoutes.post('/:id/commit', async (c) => {
  const cfg = c.get('config');
  const providers = c.get('providers');
  const user = c.get('user')!;
  const project = await loadOwnProject(c);
  if (!project) return notFound(c);
  try {
    const outcome = await commitProject(providers, cfg, user, project);
    return c.json({ repo: outcome.repo, commits: outcome.commits, provisionedSha: outcome.provisionedSha });
  } catch (e) {
    return sendError(c, 502, apiError('PROVIDER_ERROR', (e as Error).message));
  }
});

projectsRoutes.post('/:id/revisions/:revId/revert', async (c) => {
  const cfg = c.get('config');
  const providers = c.get('providers');
  const user = c.get('user')!;
  const project = await loadOwnProject(c);
  if (!project) return notFound(c);
  const { revertSha, repo } = await undoRevision(providers, cfg, user, project, c.req.param('revId') as string);
  if (!revertSha) return sendError(c, 409, apiError('CONFLICT', 'This revision has not been committed yet, so it cannot be reverted.'));
  return c.json({ revertSha, repo });
});
