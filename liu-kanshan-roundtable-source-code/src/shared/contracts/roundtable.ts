import { z } from 'zod';

import { ApiMetaSchema, ModeSchema } from './common.js';
import { SourceCardSchema } from './sources.js';
import { TopicSchema } from './topics.js';

export const ParticipantRoleSchema = z.enum(['expert', 'skeptic', 'observer']);
export type ParticipantRole = z.infer<typeof ParticipantRoleSchema>;

export const RoleSchema = z.enum(['liu-kanshan', 'expert', 'skeptic', 'observer']);
export type Role = z.infer<typeof RoleSchema>;

export const RoundtableOpeningSchema = z.object({
  role: z.literal('liu-kanshan'),
  text: z.string().min(1),
  evidenceRefs: z.array(z.string()),
});
export type RoundtableOpening = z.infer<typeof RoundtableOpeningSchema>;

export const RoundtableMessageSchema = z.object({
  role: ParticipantRoleSchema,
  stance: z.string().min(1),
  text: z.string().min(1),
  evidenceRefs: z.array(z.string()),
});
export type RoundtableMessage = z.infer<typeof RoundtableMessageSchema>;

export const RoundtableTurnSchema = z.object({
  turn: z.union([z.literal(1), z.literal(2)]),
  messages: z.array(RoundtableMessageSchema).length(3),
});
export type RoundtableTurn = z.infer<typeof RoundtableTurnSchema>;

export const RoundtableResultSchema = z.object({
  topic: TopicSchema,
  sourceCards: z.array(SourceCardSchema),
  opening: RoundtableOpeningSchema,
  rounds: z.array(RoundtableTurnSchema).length(2),
  notes: z.array(z.string().min(1)).min(3).max(5),
  publishDraft: z.string().min(1),
});
export type RoundtableResult = z.infer<typeof RoundtableResultSchema>;

export const RoundtableRunRequestSchema = z.object({
  mode: ModeSchema.optional().default('live'),
  topic: TopicSchema,
  sourceCards: z.array(SourceCardSchema),
});
export type RoundtableRunRequest = z.infer<typeof RoundtableRunRequestSchema>;

export const RoundtableResponseSchema = ApiMetaSchema.extend({
  result: RoundtableResultSchema,
});
export type RoundtableResponse = z.infer<typeof RoundtableResponseSchema>;
