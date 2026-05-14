import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';

import { createErrorResponse } from '../../shared/contracts/index.js';

type OAuthSession = {
  accessToken: string;
  tokenType: string;
  expiresAt: number;
  createdAt: number;
};

const STATE_COOKIE_NAME = 'zhihu_oauth_state';
const SESSION_COOKIE_NAME = 'zhihu_oauth_session';
const CALLBACK_SUFFIX = '/auth/zhihu/callback';
const DEFAULT_EXPIRES_IN_SECONDS = 30 * 24 * 60 * 60;
const sessions = new Map<string, OAuthSession>();

const OAuthTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().min(1).optional(),
  expires_in: z.union([z.number(), z.string()]).optional(),
});

function sanitizeMessage(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized ? normalized.slice(0, 180) : null;
}

function getPayloadMessage(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }

  const record = payload as Record<string, unknown>;
  return (
    sanitizeMessage(record.message) ??
    sanitizeMessage(record.msg) ??
    sanitizeMessage(record.error_description) ??
    sanitizeMessage(record.error) ??
    sanitizeMessage(record.data)
  );
}

function getRedirectUri(): string {
  const redirectUri = process.env.ZHIHU_REDIRECT_URI?.trim();
  if (!redirectUri) {
    throw new Error('缺少 ZHIHU_REDIRECT_URI，无法发起知乎授权。');
  }

  try {
    return new URL(redirectUri).toString();
  } catch {
    throw new Error('ZHIHU_REDIRECT_URI 不是合法 URL，无法发起知乎授权。');
  }
}

function getOAuthCredentials(): { appId: string; appKey: string } {
  const appId = process.env.ZHIHU_APP_ID?.trim();
  const appKey = process.env.ZHIHU_OAUTH_APP_KEY?.trim() || process.env.ZHIHU_APP_KEY?.trim();

  if (!appId || !appKey) {
    throw new Error('缺少知乎 OAuth 应用配置，请检查 ZHIHU_APP_ID 和 ZHIHU_OAUTH_APP_KEY/ZHIHU_APP_KEY。');
  }

  return { appId, appKey };
}

function getCookiePath(): string {
  const redirectUri = getRedirectUri();
  const callbackPath = new URL(redirectUri).pathname;
  if (!callbackPath.endsWith(CALLBACK_SUFFIX)) {
    return '/';
  }

  const basePath = callbackPath.slice(0, -CALLBACK_SUFFIX.length);
  return basePath || '/';
}

function getReturnUrl(result: 'success' | 'error', message?: string): string {
  const redirectUrl = new URL(getRedirectUri());
  const cookiePath = getCookiePath();

  redirectUrl.pathname = cookiePath === '/' ? '/' : `${cookiePath.replace(/\/$/, '')}/`;
  redirectUrl.search = '';
  redirectUrl.hash = '';
  redirectUrl.searchParams.set('zhihu_auth', result);
  if (message) {
    redirectUrl.searchParams.set('message', message);
  }

  return redirectUrl.toString();
}

function readCookie(request: FastifyRequest, name: string): string | null {
  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) {
    return null;
  }

  for (const part of cookieHeader.split(';')) {
    const separatorIndex = part.indexOf('=');
    if (separatorIndex < 0) {
      continue;
    }

    const cookieName = part.slice(0, separatorIndex).trim();
    if (cookieName !== name) {
      continue;
    }

    return decodeURIComponent(part.slice(separatorIndex + 1).trim());
  }

  return null;
}

function buildCookie(name: string, value: string, maxAgeSeconds: number): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${getCookiePath()}`,
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
    'SameSite=Lax',
  ];

  if (new URL(getRedirectUri()).protocol === 'https:') {
    parts.push('Secure');
  }

  return parts.join('; ');
}

function clearCookie(name: string): string {
  return buildCookie(name, '', 0);
}

function getSessionFromRequest(request: FastifyRequest): OAuthSession | null {
  const sessionId = readCookie(request, SESSION_COOKIE_NAME);
  if (!sessionId) {
    return null;
  }

  const session = sessions.get(sessionId);
  if (!session) {
    return null;
  }

  if (session.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }

  return session;
}

function normalizeExpiresIn(value: number | string | undefined): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.floor(value);
  }

  if (typeof value === 'string' && /^\d+$/.test(value)) {
    return Number(value);
  }

  return DEFAULT_EXPIRES_IN_SECONDS;
}

async function exchangeAuthorizationCode(code: string): Promise<OAuthSession> {
  const redirectUri = getRedirectUri();
  const { appId, appKey } = getOAuthCredentials();
  const body = new URLSearchParams({
    app_id: appId,
    app_key: appKey,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    code,
  });

  let response: Response;
  try {
    response = await fetch('https://openapi.zhihu.com/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : '网络请求失败';
    throw new Error(`知乎 OAuth token 接口请求失败：${message}。`);
  }

  const text = await response.text();
  const contentType = response.headers.get('content-type');

  let payload: unknown = null;
  if (text.trim()) {
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error(
        `知乎 OAuth token 接口返回了非 JSON 响应：HTTP ${response.status}，contentType=${contentType ?? '空'}，responseChars=${text.length}。`,
      );
    }
  }

  if (!response.ok) {
    const payloadMessage = getPayloadMessage(payload);
    const suffix = payloadMessage ? `，message=${payloadMessage}` : '';
    throw new Error(`知乎 OAuth token 接口返回 HTTP ${response.status}${suffix}。`);
  }

  const parsed = OAuthTokenResponseSchema.safeParse(payload);
  if (!parsed.success) {
    const keys = payload && typeof payload === 'object' ? Object.keys(payload).join(',') || '空' : '空';
    const payloadMessage = getPayloadMessage(payload);
    const suffix = payloadMessage ? `，message=${payloadMessage}` : '';
    throw new Error(`知乎 OAuth token 接口返回结构不完整：缺少 access_token，keys=${keys}${suffix}。`);
  }

  const expiresIn = normalizeExpiresIn(parsed.data.expires_in);
  return {
    accessToken: parsed.data.access_token,
    tokenType: parsed.data.token_type ?? 'Bearer',
    expiresAt: Date.now() + expiresIn * 1000,
    createdAt: Date.now(),
  };
}

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/auth/zhihu/status', async (request, reply) => {
    const session = getSessionFromRequest(request);
    if (!session) {
      reply.header('Set-Cookie', clearCookie(SESSION_COOKIE_NAME));
      return reply.send({
        authenticated: false,
        expiresAt: null,
      });
    }

    return reply.send({
      authenticated: true,
      expiresAt: new Date(session.expiresAt).toISOString(),
    });
  });

  app.get('/api/auth/zhihu/start', async (_request, reply) => {
    let redirectUri: string;
    let appId: string;

    try {
      redirectUri = getRedirectUri();
      appId = getOAuthCredentials().appId;
    } catch (error) {
      const message = error instanceof Error ? error.message : '知乎授权配置不可用。';
      return reply.status(500).send(createErrorResponse(500, message));
    }

    const state = crypto.randomBytes(16).toString('hex');
    const authorizeUrl = new URL('https://openapi.zhihu.com/authorize');
    authorizeUrl.searchParams.set('redirect_uri', redirectUri);
    authorizeUrl.searchParams.set('app_id', appId);
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('state', state);

    reply.header('Set-Cookie', buildCookie(STATE_COOKIE_NAME, state, 10 * 60));
    return reply.redirect(authorizeUrl.toString());
  });

  app.get('/auth/zhihu/callback', async (request, reply) => {
    const query = request.query as Record<string, string | undefined>;
    const code = query.code?.trim() || query.authorization_code?.trim();
    const error = query.error?.trim();
    const state = query.state?.trim();
    const expectedState = readCookie(request, STATE_COOKIE_NAME);
    const cookiesToSet = [clearCookie(STATE_COOKIE_NAME)];

    if (error) {
      reply.header('Set-Cookie', cookiesToSet);
      return reply.redirect(getReturnUrl('error', sanitizeMessage(error) ?? '知乎授权失败。'));
    }

    if (!code) {
      reply.header('Set-Cookie', cookiesToSet);
      return reply.redirect(getReturnUrl('error', '知乎回调缺少授权码。'));
    }

    if (state && (!expectedState || state !== expectedState)) {
      reply.header('Set-Cookie', cookiesToSet);
      return reply.redirect(getReturnUrl('error', '知乎授权状态校验失败，请重新登录。'));
    }

    try {
      const session = await exchangeAuthorizationCode(code);
      const sessionId = crypto.randomBytes(24).toString('hex');
      sessions.set(sessionId, session);
      const maxAgeSeconds = Math.max(1, Math.floor((session.expiresAt - Date.now()) / 1000));
      cookiesToSet.push(buildCookie(SESSION_COOKIE_NAME, sessionId, maxAgeSeconds));
      reply.header('Set-Cookie', cookiesToSet);
      return reply.redirect(getReturnUrl('success'));
    } catch (error) {
      const message = error instanceof Error ? error.message : '知乎授权失败。';
      request.log.warn({ err: error }, 'Zhihu OAuth token exchange failed.');
      reply.header('Set-Cookie', cookiesToSet);
      return reply.redirect(getReturnUrl('error', message));
    }
  });
};
