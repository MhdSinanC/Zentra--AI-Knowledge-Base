import 'express';
import { AuthUser, WorkspaceRole } from './auth';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      workspaceMember?: {
        workspaceId: string;
        role: WorkspaceRole;
      };
    }
  }
}
