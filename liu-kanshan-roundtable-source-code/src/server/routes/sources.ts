import type { FastifyPluginAsync } from 'fastify';

import { SourcesQuerySchema, createErrorResponse } from '../../shared/contracts/index.js';
import { getTopicById } from '../services/zhihu-hot.js';
import { getSources } from '../services/zhihu-sources.js';

export const sourcesRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/sources', async (request, reply) => {
    const parsed = SourcesQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send(createErrorResponse(400, 'Invalid sources query.'));
    }

    const topic = await getTopicById(parsed.data.topicId, parsed.data.mode);
    if (!topic) {
      return reply.status(404).send(createErrorResponse(404, 'Topic not found.'));
    }

    const response = await getSources(parsed.data.topicId, parsed.data.mode, topic);
    return reply.send(response);
  });
};
