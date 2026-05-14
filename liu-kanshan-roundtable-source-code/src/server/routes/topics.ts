import type { FastifyPluginAsync } from 'fastify';

import { TopicsQuerySchema, createErrorResponse } from '../../shared/contracts/index.js';
import { getTopics } from '../services/zhihu-hot.js';

export const topicsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/topics', async (request, reply) => {
    const parsed = TopicsQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send(createErrorResponse(400, 'Invalid topics query.'));
    }

    const response = await getTopics(parsed.data.mode);
    return reply.send(response);
  });
};
