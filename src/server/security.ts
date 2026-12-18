import type { IncomingMessage, ServerResponse } from 'node:http';
import type { z } from 'zod';
import { getSupabaseAdmin, isSupabaseAdminConfigured } from './supabaseAdmin';

export interface ServerRequestLike extends IncomingMessage {
  body?: unknown;
  rawBody?: Buffer | string;
}

export type ServerResponseLike = ServerResponse;

export function getAllowedOrigins(req: ServerRequestLike): string[] {
  const allowed = new Set<string>();
  const appUrl = (process.env.APP_URL ?? '').trim();
  if (appUrl) {
    try {
      allowed.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid URL
    }
  }
  const host = headerValue(req, 'x-forwarded-host') ?? headerValue(req, 'host');
  const proto = headerValue(req, 'x-forwarded-proto') ?? 'http';
  if (host) {
    allowed.add(`${proto}://${host}`);
    allowed.add(`https://${host}`);
    allowed.add(`http://${host}`);
  }
  allowed.add('http://localhost:3000');
  allowed.add('http://127.0.0.1:3000');
  allowed.add('http://localhost:4173');
  allowed.add('http://127.0.0.1:4173');
  return Array.from(allowed);
}

export function headerValue(
  req: ServerRequestLike,
  name: string,
): string | null {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(req.headers)) {
    if (k.toLowerCase() === target) {
      if (Array.isArray(v)) return v[0] ?? null;
      return typeof v === 'string' ? v : null;
    }
  }
  return null;
}

export function applySecurityHeaders(
  req: ServerRequestLike,
  res: ServerResponseLike,
): void {
  const origin = headerValue(req, 'origin');
  const allowedOrigins = getAllowedOrigins(req);
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Requested-With',
  );
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
}

export function handlePreflightIfOptions(
  req: ServerRequestLike,
  res: ServerResponseLike,
): boolean {
  applySecurityHeaders(req, res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  return false;
}

export function assertCsrfSafe(req: ServerRequestLike): void {
  const method = (req.method ?? 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return;
  }
  const origin = headerValue(req, 'origin');
  const allowed = getAllowedOrigins(req);
  if (origin && !allowed.includes(origin)) {
    throw new HttpRouteError(403, 'Forbidden cross-origin mutation request.');
  }
  const customHeader = headerValue(req, 'x-requested-with');
  const authHeader = headerValue(req, 'authorization');
  if (!customHeader && !authHeader && !origin) {
    throw new HttpRouteError(
      403,
      'Missing CSRF verification header (Origin or X-Requested-With).',
    );
  }
}

const memoryWindows = new Map<string, { windowStart: number; count: number }>();

export async function checkRateLimit(params: {
  scopeKey: string;
  limit: number;
  windowSeconds: number;
}): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const nowMs = Date.now();
  const windowMs = params.windowSeconds * 1000;
  const existing = memoryWindows.get(params.scopeKey);
  if (!existing || nowMs - existing.windowStart >= windowMs) {
    memoryWindows.set(params.scopeKey, { windowStart: nowMs, count: 1 });
    return {
      allowed: true,
      remaining: Math.max(0, params.limit - 1),
      retryAfterSeconds: params.windowSeconds,
    };
  }
  existing.count += 1;
  const retryAfter = Math.max(
    1,
    Math.ceil((existing.windowStart + windowMs - nowMs) / 1000),
  );
  if (existing.count > params.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: retryAfter,
    };
  }
  return {
    allowed: true,
    remaining: Math.max(0, params.limit - existing.count),
    retryAfterSeconds: retryAfter,
  };
}

export function clientIpKey(req: ServerRequestLike): string {
  const forwarded = headerValue(req, 'x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0]?.trim() || 'unknown';
  }
  return req.socket?.remoteAddress ?? 'unknown';
}

export async function readRawBody(
  req: ServerRequestLike,
  maxBytes = 262_144,
): Promise<Buffer> {
  if (Buffer.isBuffer(req.rawBody)) {
    return req.rawBody;
  }
  if (typeof req.rawBody === 'string') {
    return Buffer.from(req.rawBody, 'utf8');
  }
  if (Buffer.isBuffer(req.body)) {
    return req.body;
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    total += buf.byteLength;
    if (total > maxBytes) {
      throw new HttpRouteError(413, 'Request payload exceeds maximum allowed size.');
    }
    chunks.push(buf);
  }
  if (chunks.length === 0 && req.body && typeof req.body === 'object') {
    return Buffer.from(JSON.stringify(req.body), 'utf8');
  }
  if (chunks.length === 0 && typeof req.body === 'string') {
    return Buffer.from(req.body, 'utf8');
  }
  return Buffer.concat(chunks);
}

export async function parseJsonBody<T>(
  req: ServerRequestLike,
  schema: z.ZodType<T>,
  maxBytes = 65_536,
): Promise<T> {
  let rawJson: unknown = req.body;
  if (rawJson === undefined || rawJson === null || Buffer.isBuffer(rawJson)) {
    const buf = await readRawBody(req, maxBytes);
    const text = buf.toString('utf8').trim();
    if (!text) {
      throw new HttpRouteError(400, 'Request body is required.');
    }
    try {
      rawJson = JSON.parse(text);
    } catch {
      throw new HttpRouteError(400, 'Malformed JSON request body.');
    }
  }
  const parsed = schema.safeParse(rawJson);
  if (!parsed.success) {
    throw new HttpRouteError(
      400,
      parsed.error.issues[0]?.message ?? 'Invalid request payload.',
    );
  }
  return parsed.data;
}

export interface AuthenticatedCaller {
  userId: string;
  email: string;
}

export async function requireAuthenticatedCaller(
  req: ServerRequestLike,
): Promise<AuthenticatedCaller> {
  const auth = headerValue(req, 'authorization');
  if (!auth || !auth.toLowerCase().startsWith('bearer ')) {
    throw new HttpRouteError(401, 'Sign in required. Missing Bearer token.');
  }
  const token = auth.slice(7).trim();
  if (!token) {
    throw new HttpRouteError(401, 'Empty Bearer token.');
  }
  if (!isSupabaseAdminConfigured()) {
    throw new HttpRouteError(
      503,
      'Cloud authentication service is not configured in this environment.',
    );
  }
  const admin = getSupabaseAdmin();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user || !data.user.email) {
    throw new HttpRouteError(401, 'Invalid or expired session token.');
  }
  return {
    userId: data.user.id,
    email: data.user.email,
  };
}

export function sendJson(
  res: ServerResponseLike,
  statusCode: number,
  body: unknown,
): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

export class HttpRouteError extends Error {
  public readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'HttpRouteError';
    this.statusCode = statusCode;
  }
}
