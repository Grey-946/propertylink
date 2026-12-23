import { Injectable, NestMiddleware } from '@nestjs/common';
import { randomBytes } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_COOKIE = 'csrfToken';
const CSRF_HEADER = 'x-csrf-token';
const CSRF_EXEMPT_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/resend-verification',
  '/auth/verify-email',
];

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = value;
  }
  return out;
}

@Injectable()
export class CsrfMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    const url = (req.baseUrl ?? '') + (req.url ?? '');
    const isExempt = CSRF_EXEMPT_PATHS.some((p) => url.includes(p));

    // Ensure a double-submit token cookie exists on every response so the
    // client always has a value to echo back. Never marks it HttpOnly so the
    // frontend can read it and send it in the X-CSRF-Token header.
    if (!parseCookies(req.headers.cookie)[CSRF_COOKIE]) {
      res.cookie(CSRF_COOKIE, randomBytes(32).toString('hex'), {
        httpOnly: false,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 2 * 24 * 60 * 60 * 1000,
      });
    }

    // Safe methods pass through.
    if (SAFE_METHODS.has(req.method)) return next();

    // Session-establishing endpoints are not vulnerable to classic CSRF
    // (authentication is via Authorization header / body, not ambient cookies).
    if (isExempt) return next();

    const cookieToken = parseCookies(req.headers.cookie)[CSRF_COOKIE];
    const headerToken = req.headers[CSRF_HEADER];

    if (!cookieToken || !headerToken || String(headerToken) !== cookieToken) {
      return res.status(403).json({
        statusCode: 403,
        message: 'CSRF token validation failed',
      });
    }
    return next();
  }
}
