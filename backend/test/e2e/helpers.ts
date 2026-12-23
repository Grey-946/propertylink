import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcrypt';

const API = process.env.E2E_API_URL ?? 'http://localhost:3001';
const ORIGIN = process.env.E2E_ORIGIN ?? 'http://localhost:3000';
const PASSWORD = process.env.E2E_PASSWORD ?? 'password123';
const PGPASSWORD = process.env.E2E_PGPASSWORD ?? 'yourpassword';
const DB_URL = process.env.DATABASE_URL ?? '';

export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: DB_URL }),
});

export const PASSWORD_HASH_READY = bcrypt.hash(PASSWORD, 12);

export function cookiesFrom(res: Response): string[] {
  return (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]);
}

export function cookieValue(cookies: string[], name: string): string | null {
  const found = cookies.find((c) => c.startsWith(`${name}=`));
  return found ? decodeURIComponent(found.slice(name.length + 1)) : null;
}

export interface ApiResult {
  status: number;
  data: any;
  cookies: string[];
}

export async function api(
  path: string,
  opts: {
    method?: string;
    body?: unknown;
    token?: string;
    csrf?: string;
    extraCookies?: string[];
    form?: FormData;
  } = {},
): Promise<ApiResult> {
  const { method = 'GET', body, token, csrf, extraCookies, form } = opts;
  const headers: Record<string, string> = { Origin: ORIGIN };
  if (form) {
    // Do NOT set Content-Type manually; fetch sets it with the multipart boundary
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) headers.Authorization = `Bearer ${token}`;
  if (csrf) headers['X-CSRF-Token'] = csrf;
  if (extraCookies?.length) headers.Cookie = extraCookies.join('; ');

  const res = await fetch(API + path, {
    method,
    headers,
    body: form ? form : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const cookies = cookiesFrom(res);
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data, cookies };
}

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

export function assertStatus(
  result: ApiResult,
  expected: number | number[],
  message: string,
): void {
  const list = Array.isArray(expected) ? expected : [expected];
  if (!list.includes(result.status)) {
    throw new Error(`ASSERTION FAILED: ${message} (got ${result.status}: ${JSON.stringify(result.data)})`);
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export async function loginRetry(path: string, body: unknown): Promise<ApiResult> {
  let res: ApiResult;
  for (let attempt = 0; attempt < 6; attempt++) {
    res = await api(path, { method: 'POST', body });
    if (res.status !== 429) return res;
    await sleep(15000);
  }
  return res;
}

export async function markEmailVerified(email: string): Promise<void> {
  execFileSync(
    'C:\\Program Files\\PostgreSQL\\19\\bin\\psql.exe',
    [
      '-h', 'localhost', '-U', 'postgres', '-d', 'propertylink',
      '-v', 'ON_ERROR_STOP=1',
      '-c', `UPDATE "User" SET "emailVerified"=true WHERE email='${email}'`,
    ],
    { encoding: 'utf8', env: { ...process.env, PGPASSWORD } },
  );
}

export async function seedUser(
  email: string,
  role: 'ADMIN' | 'AGENT' | 'CUSTOMER',
  permissions: string[] = [],
  opts: { fullName?: string } = {},
): Promise<{ id: string; email: string; token: string; csrf: string; cookies: string[] }> {
  const hash = await bcrypt.hash(PASSWORD, 12);
  const phone = `+2557${String(Date.now() + Math.floor(Math.random() * 100000)).slice(-10)}`;
  await prisma.user.upsert({
    where: { email },
    update: { password: hash, role, emailVerified: true, permissions },
    create: {
      email,
      fullName: opts.fullName ?? 'E2E User',
      phone,
      password: hash,
      role,
      emailVerified: true,
      permissions,
    },
  });

  const login = await loginRetry('/auth/login', { email, password: PASSWORD });
  assert(login.status < 300, `seedUser login failed for ${email}: ${login.status}`);
  const token = login.data.accessToken;
  const csrf = cookieValue(login.cookies, 'csrfToken') ?? 'x';
  const cookies = [...login.cookies];

  return { id: (await prisma.user.findUniqueOrThrow({ where: { email } })).id, email, token, csrf, cookies };
}

/**
 * E2E-only helper: creates a user and mints a valid access token directly
 * (no /auth/login), by creating a matching UserSession and signing the same
 * JWT claims/issuer/audience the JwtStrategy validates. This keeps the suite
 * fast and immune to the production login brute-force throttle (5/min/IP)
 * without weakening it in the running app. CSRF uses the stateless
 * double-submit cookie/value pair expected by CsrfMiddleware.
 */
export async function seedUserMinted(
  email: string,
  role: 'ADMIN' | 'AGENT' | 'CUSTOMER',
  permissions: string[] = [],
  opts: { fullName?: string } = {},
): Promise<{ id: string; email: string; token: string; csrf: string; cookies: string[] }> {
  const hash = await bcrypt.hash(PASSWORD, 12);
  const phone = `+2557${String(Date.now() + Math.floor(Math.random() * 100000)).slice(-10)}`;
  const user = await prisma.user.upsert({
    where: { email },
    update: { password: hash, role, emailVerified: true, permissions },
    create: {
      email,
      fullName: opts.fullName ?? 'E2E User',
      phone,
      password: hash,
      role,
      emailVerified: true,
      permissions,
    },
  });

  const sessionId = randomUUID();
  await prisma.userSession.create({
    data: {
      id: sessionId,
      userId: user.id,
      refreshTokenHash: `e2e-minted-${randomUUID()}`,
      userAgent: 'e2e',
      ipAddress: '127.0.0.1',
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      revokedAt: null,
    },
  });

  const accessToken = jwt.sign(
    { sub: user.id, sid: sessionId, type: 'access' },
    process.env.JWT_SECRET as string,
    {
      expiresIn: '15m',
      issuer: 'propertylink-api',
      audience: 'propertylink-web',
      algorithm: 'HS256',
    },
  );

  const csrf = `e2e-csrf-${randomUUID()}`;
  return { id: user.id, email, token: accessToken, csrf, cookies: [`csrfToken=${csrf}`] };
}

export async function cleanupUsers(emails: string[]): Promise<void> {
  for (const email of emails) {
    const u = await prisma.user.findUnique({ where: { email } });
    if (u) {
      // Clean up related rows that may block deletion
      await prisma.userSession.deleteMany({ where: { userId: u.id } });
      await prisma.verification.deleteMany({ where: { userId: u.id } }).catch(() => {});
      await prisma.property.deleteMany({ where: { ownerId: u.id } }).catch(() => {});
      await prisma.favorite.deleteMany({ where: { userId: u.id } }).catch(() => {});
      await prisma.review.deleteMany({ where: { userId: u.id } }).catch(() => {});
      await prisma.user.delete({ where: { id: u.id } }).catch(() => {});
    }
  }
}

export const uniqueEmail = (prefix: string): string =>
  `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100000)}@propertylink.test`;
