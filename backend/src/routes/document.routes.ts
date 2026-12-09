import { Router } from 'express';
import { z } from 'zod';
import * as documentController from '../controllers/document.controller';
import { requireAuth, requireWorkspaceRole } from '../middleware/auth';
import { uploadPdfMiddleware } from '../middleware/upload';
import { validateParams } from '../middleware/validate';

export const documentRouter = Router({ mergeParams: true });

const documentParamsSchema = z.object({
  workspaceId: z.string().uuid('Invalid workspace ID'),
  documentId: z.string().uuid('Invalid document ID'),
});

documentRouter.use(requireAuth);

documentRouter.get(
  '/',
  requireWorkspaceRole('owner', 'admin', 'member'),
  documentController.listDocuments,
);

documentRouter.post(
  '/',
  requireWorkspaceRole('owner', 'admin', 'member'),
  uploadPdfMiddleware,
  documentController.uploadDocument,
);

documentRouter.get(
  '/:documentId',
  validateParams(documentParamsSchema),
  requireWorkspaceRole('owner', 'admin', 'member'),
  documentController.getDocument,
);

documentRouter.post(
  '/:documentId/reindex',
  validateParams(documentParamsSchema),
  requireWorkspaceRole('owner', 'admin', 'member'),
  documentController.reindexDocument,
);

documentRouter.delete(
  '/:documentId',
  validateParams(documentParamsSchema),
  requireWorkspaceRole('owner', 'admin'),
  documentController.deleteDocument,
);
