import { z } from 'zod';

import { ApiMetaSchema, ModeSchema } from './common.js';

export const SourceCardSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  sourceType: z.enum(['zhihu-story', 'zhihu-ring']),
  author: z.string().min(1),
  sourceLabel: z.string().min(1),
  summary: z.string().min(1),
  keyPoint: z.string().min(1),
  evidenceRef: z.string().min(1),
  url: z.string().url(),
});
export type SourceCard = z.infer<typeof SourceCardSchema>;

export const SourcesQuerySchema = z.object({
  topicId: z.string().min(1),
  mode: ModeSchema.optional().default('live'),
});
export type SourcesQuery = z.infer<typeof SourcesQuerySchema>;

export const SourcesResponseSchema = ApiMetaSchema.extend({
  topicId: z.string().min(1),
  sourceCards: z.array(SourceCardSchema),
});
export type SourcesResponse = z.infer<typeof SourcesResponseSchema>;
