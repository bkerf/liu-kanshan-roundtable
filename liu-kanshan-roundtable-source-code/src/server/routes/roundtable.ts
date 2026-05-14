import type { FastifyPluginAsync } from 'fastify';

import { RoundtableRunRequestSchema, createErrorResponse } from '../../shared/contracts/index.js';
import { runRoundtable } from '../services/roundtable-orchestrator.js';

export const roundtableRoutes: FastifyPluginAsync = async (app) => {
  app.post('/api/roundtable/run', async (request, reply) => {
    const parsed = RoundtableRunRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(createErrorResponse(400, 'Invalid roundtable payload.'));
    }

    const response = await runRoundtable(parsed.data, parsed.data.mode, request.log);
    return reply.send(response);
  });
};
