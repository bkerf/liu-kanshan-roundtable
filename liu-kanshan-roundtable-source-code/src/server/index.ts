import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createErrorResponse } from '../shared/contracts/index.js';
import { loadLocalEnv } from './load-local-env.js';
import { authRoutes } from './routes/auth.js';
import { roundtableRoutes } from './routes/roundtable.js';
import { sourcesRoutes } from './routes/sources.js';
import { topicsRoutes } from './routes/topics.js';

loadLocalEnv();

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
function resolveProjectRoot(startDirectory: string): string {
  let currentPath = startDirectory;

  while (true) {
    if (existsSync(path.join(currentPath, 'package.json')) && existsSync(path.join(currentPath, 'dist', 'index.html'))) {
      return currentPath;
    }

    const parentPath = path.dirname(currentPath);
    if (parentPath === currentPath) {
      return process.cwd();
    }

    currentPath = parentPath;
  }
}

const projectRoot = resolveProjectRoot(serverDirectory);
const distDirectory = path.join(projectRoot, 'dist');
const indexHtmlPath = path.join(distDirectory, 'index.html');

type DirectAnswerErrorDiagnostic = {
  model?: string;
  path?: string;
  purpose?: string;
  attempt?: number;
  attempts?: number;
  httpStatus?: number;
  statusText?: string | null;
  contentType?: string | null;
  responseChars?: number;
  responseBodyPreview?: string;
  durationMs?: number;
  errorType?: string;
  errorCode?: string;
  errorParam?: string | null;
  payloadErrorMessage?: string;
};

function parseDirectAnswerDiagnostic(errorMessage: string): DirectAnswerErrorDiagnostic | null {
  const startIndex = errorMessage.indexOf('{');
  const endIndex = errorMessage.lastIndexOf('}');
  if (startIndex < 0 || endIndex < startIndex) {
    return null;
  }

  try {
    return JSON.parse(errorMessage.slice(startIndex, endIndex + 1)) as DirectAnswerErrorDiagnostic;
  } catch {
    return null;
  }
}

function getDirectAnswerFailureKind(errorMessage: string): string {
  if (errorMessage.includes('HTTP failure from direct answer endpoint')) {
    return 'HTTP 请求失败';
  }

  if (errorMessage.includes('non-JSON response from direct answer endpoint')) {
    return '返回了非 JSON 响应';
  }

  if (errorMessage.includes('request to direct answer endpoint failed')) {
    return '请求未完成';
  }

  if (errorMessage.includes('direct answer JSON shape is invalid')) {
    return '返回 JSON 结构不符合约定';
  }

  if (errorMessage.includes('direct answer returned invalid JSON')) {
    return '返回 JSON 无法解析';
  }

  if (errorMessage.includes('missing ZHIHU_APP_SECRET')) {
    return '缺少 ZHIHU_APP_SECRET';
  }

  return '调用失败';
}

function buildDirectAnswerErrorMessage(errorMessage: string): string {
  const diagnostic = parseDirectAnswerDiagnostic(errorMessage);
  const details = [
    diagnostic?.httpStatus ? `HTTP ${diagnostic.httpStatus}` : null,
    diagnostic?.statusText ? `statusText=${diagnostic.statusText}` : null,
    diagnostic?.errorType ? `errorType=${diagnostic.errorType}` : null,
    diagnostic?.errorCode ? `errorCode=${diagnostic.errorCode}` : null,
    diagnostic?.errorParam ? `errorParam=${diagnostic.errorParam}` : null,
    diagnostic?.contentType !== undefined ? `contentType=${diagnostic.contentType ?? '空'}` : null,
    typeof diagnostic?.responseChars === 'number' ? `responseChars=${diagnostic.responseChars}` : null,
    typeof diagnostic?.responseChars === 'number' && diagnostic.responseChars === 0 ? 'body=空' : null,
    diagnostic?.responseBodyPreview ? `body=${diagnostic.responseBodyPreview}` : null,
    diagnostic?.model ? `model=${diagnostic.model}` : null,
    diagnostic?.path ? `path=${diagnostic.path}` : null,
    diagnostic?.purpose ? `purpose=${diagnostic.purpose}` : null,
    diagnostic?.attempt && diagnostic?.attempts ? `attempt=${diagnostic.attempt}/${diagnostic.attempts}` : null,
    typeof diagnostic?.durationMs === 'number' ? `durationMs=${diagnostic.durationMs}` : null,
    diagnostic?.payloadErrorMessage ? `message=${diagnostic.payloadErrorMessage}` : null,
  ].filter(Boolean);

  const suffix = details.length > 0 ? `：${details.join('，')}` : '';
  return `知乎直答接口${getDirectAnswerFailureKind(errorMessage)}${suffix}。当前话题没有真实圆桌缓存，无法回退。`;
}

function sanitizeRequestUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) {
    return rawUrl;
  }

  try {
    const url = new URL(rawUrl, 'http://local');
    for (const key of ['code', 'authorization_code', 'state', 'token', 'access_token']) {
      if (url.searchParams.has(key)) {
        url.searchParams.set(key, '<redacted>');
      }
    }

    return `${url.pathname}${url.search}`;
  } catch {
    return rawUrl
      .replace(/([?&](?:code|authorization_code|state|token|access_token)=)[^&]+/gi, '$1<redacted>');
  }
}

export function createServer() {
  const app = Fastify({
    logger: {
      serializers: {
        req(request: {
          method?: string;
          url?: string;
          hostname?: string;
          headers?: { host?: string };
          ip?: string;
          socket?: { remoteAddress?: string; remotePort?: number };
        }) {
          return {
            method: request.method,
            url: sanitizeRequestUrl(request.url),
            host: request.hostname ?? request.headers?.host,
            remoteAddress: request.ip ?? request.socket?.remoteAddress,
            remotePort: request.socket?.remotePort,
          };
        },
      },
    },
  });

  app.register(cors, {
    origin: true,
  });

  app.get('/health', async () => ({
    code: 200,
    data: {
      service: 'liu-kanshan-roundtable',
      status: 'ok',
    },
    message: 'ok',
  }));

  app.register(authRoutes);
  app.register(topicsRoutes);
  app.register(sourcesRoutes);
  app.register(roundtableRoutes);

  if (process.env.NODE_ENV === 'production' && existsSync(indexHtmlPath)) {
    app.register(fastifyStatic, {
      root: distDirectory,
      prefix: '/',
    });

    app.setNotFoundHandler((request, reply) => {
      if (request.raw.url?.startsWith('/api/')) {
        return reply.status(404).send(createErrorResponse(404, 'API route not found.'));
      }

      return reply.sendFile('index.html');
    });
  }

  app.setErrorHandler((error, _request, reply) => {
    app.log.error(error);
    const errorMessage = error instanceof Error ? error.message : '';
    if (errorMessage.startsWith('LIVE_DATA_UNAVAILABLE')) {
      if (errorMessage.includes('ZHIHU_DIRECT_ANSWER_UNAVAILABLE')) {
        reply
          .status(502)
          .send(createErrorResponse(502, buildDirectAnswerErrorMessage(errorMessage)));
        return;
      }

      reply
        .status(502)
        .send(createErrorResponse(502, '真实数据接口暂不可用，请检查知乎 OpenAPI 凭证、授权状态和回调地址配置。'));
      return;
    }

    reply.status(500).send(createErrorResponse(500, 'Internal server error.'));
  });

  return app;
}

async function start() {
  const app = createServer();
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';

  try {
    await app.listen({ host, port });
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
}

const entryPath = process.argv[1] ?? '';
if (entryPath.endsWith('index.ts') || entryPath.endsWith('index.js')) {
  void start();
}
