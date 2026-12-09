import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';
import { AuthUser } from '../types/auth';

interface AccessTokenClaims {
  sub: string;
  email: string;
  name: string;
}

/**
 * Signs a short/medium-lived JWT access token for an authenticated user.
 */
export function signAccessToken(user: AuthUser): string {
  const payload: AccessTokenClaims = {
    sub: user.id,
    email: user.email,
    name: user.name,
  };

  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  });
}

/**
 * Verifies a JWT access token and extracts the authenticated user claims.
 */
export function verifyAccessToken(token: string): AuthUser {
  const decoded = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;

  if (
    typeof decoded.sub !== 'string' ||
    typeof decoded.email !== 'string' ||
    typeof decoded.name !== 'string'
  ) {
    throw new Error('Malformed token claims');
  }

  return {
    id: decoded.sub,
    email: decoded.email,
    name: decoded.name,
  };
}
