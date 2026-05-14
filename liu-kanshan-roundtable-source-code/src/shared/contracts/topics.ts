import { z } from 'zod';

import { ApiMetaSchema, ModeSchema } from './common.js';

export const TopicSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  rank: z.number().int().positive(),
  summary: z.string(),
});
export type Topic = z.infer<typeof TopicSchema>;

export const TopicsQuerySchema = z.object({
  mode: ModeSchema.optional().default('live'),
});
export type TopicsQuery = z.infer<typeof TopicsQuerySchema>;

export const TopicsResponseSchema = ApiMetaSchema.extend({
  topics: z.array(TopicSchema),
});
export type TopicsResponse = z.infer<typeof TopicsResponseSchema>;
