import { Router } from 'express';
import { z } from 'zod';
import * as chatController from '../controllers/chat.controller';
import { requireAuth, requireWorkspaceRole } from '../middleware/auth';
import { validateBody, validateParams } from '../middleware/validate';

export const chatRouter = Router({ mergeParams: true });

const conversationParamsSchema = z.object({
  workspaceId: z.string().uuid('Invalid workspace ID'),
  conversationId: z.string().uuid('Invalid conversation ID'),
});

const chatQuestionSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, 'Question is required')
    .max(2000, 'Question is too long'),
  conversationId: z.string().uuid('Invalid conversation ID').optional(),
  topK: z.coerce.number().int().min(1).max(10).optional(),
  minScore: z.coerce.number().min(0).max(1).optional(),
});

chatRouter.use(requireAuth);

chatRouter.get(
  '/conversations',
  requireWorkspaceRole('owner', 'admin', 'member'),
  chatController.listConversations,
);

chatRouter.get(
  '/conversations/:conversationId',
  validateParams(conversationParamsSchema),
  requireWorkspaceRole('owner', 'admin', 'member'),
  chatController.getConversation,
);

chatRouter.delete(
  '/conversations/:conversationId',
  validateParams(conversationParamsSchema),
  requireWorkspaceRole('owner', 'admin', 'member'),
  chatController.deleteConversation,
);

chatRouter.post(
  '/',
  requireWorkspaceRole('owner', 'admin', 'member'),
  validateBody(chatQuestionSchema),
  chatController.askQuestion,
);

chatRouter.post(
  '/stream',
  requireWorkspaceRole('owner', 'admin', 'member'),
  validateBody(chatQuestionSchema),
  chatController.streamQuestion,
);
