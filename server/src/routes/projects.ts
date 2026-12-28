/** Project routes: list + create (+ detail). Generation itself lands in Phase 2. */

import { Hono } from 'hono';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { AppEnv, apiError, csrfMiddleware, requireUser, sendError } from '../middleware/auth.js';
import { resolvePlan } from '@shipit/shared';

const createProjectSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(2000).optional(),
});

export const projectsRoutes = new Hono<AppEnv>();

projectsRoutes.use('*', csrfMiddleware, requireUser);

projectsRoutes.get('/', async (c) => {
  const user = c.get('user')!;
  const rows = await c.get('db').listProjects(user.id);
  return c.json({
    projects: rows.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      stack: p.stack,
      status: p.status,
      repo: p.repoOwner && p.repoName ? `${p.repoOwner}/${p.repoName}` : null,
      createdAt: p.createdAt,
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

  // Enforce plan project limit on the server.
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
  return c.json({ project });
});

projectsRoutes.get('/:id', async (c) => {
  const user = c.get('user')!;
  const project = await c.get('db').findProjectById(c.req.param('id'));
  if (!project || project.userId !== user.id) {
    return sendError(c, 404, apiError('NOT_FOUND', 'Project not found.'));
  }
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