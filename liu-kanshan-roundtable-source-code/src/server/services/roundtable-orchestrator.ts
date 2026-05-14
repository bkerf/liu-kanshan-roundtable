import type { FastifyBaseLogger } from 'fastify';

import type { Mode, RoundtableResponse, RoundtableRunRequest } from '../../shared/contracts/index.js';
import { createApiMeta, RoundtableResponseSchema } from '../../shared/contracts/index.js';
import { liveCache } from '../cache/memory-live-cache.js';
import { isDirectAnswerUnavailable, runDirectAnswerAgent } from './direct-answer-agent.js';
import { resolveServicePayload } from './service-mode-resolver.js';

function getRoundtableCacheKey(topicId: string): string {
  return `roundtable:${topicId}`;
}

export async function runRoundtable(
  input: RoundtableRunRequest,
  requestedMode: Mode,
  logger?: FastifyBaseLogger,
): Promise<RoundtableResponse> {
  const cacheKey = getRoundtableCacheKey(input.topic.id);
  const { sourceMode, fallbackFrom, payload: result } = await resolveServicePayload({
    requestedMode,
    cacheKey,
    cache: liveCache,
    loadLive: async () => runDirectAnswerAgent(input, logger),
    isLiveFallbackError: isDirectAnswerUnavailable,
    preferCache: true,
  });

  return RoundtableResponseSchema.parse({
    ...createApiMeta(sourceMode, fallbackFrom),
    result,
  });
}
