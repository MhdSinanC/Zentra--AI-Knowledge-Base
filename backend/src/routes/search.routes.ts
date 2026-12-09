import { Router } from 'express';
import { z } from 'zod';
import * as searchController from '../controllers/search.controller';
import { requireAuth, requireWorkspaceRole } from '../middleware/auth';
import { validateBody } from '../middleware/validate';

export const searchRouter = Router({ mergeParams: true });

const searchBodySchema = z.object({
  query: z
    .string()
    .trim()
    .min(1, 'Search query is required')
    .max(1000, 'Search query is too long'),
  topK: z.coerce.number().int().min(1).max(20).default(5),
  minScore: z.coerce.number().min(0).max(1).default(0),
});

searchRouter.use(requireAuth);

searchRouter.post(
  '/',
  requireWorkspaceRole('owner', 'admin', 'member'),
  validateBody(searchBodySchema),
  searchController.searchWorkspace,
);
