import { z } from 'zod';

export const ModeSchema = z.enum(['live', 'cache']);
export type Mode = z.infer<typeof ModeSchema>;

export const ApiMetaSchema = z.object({
  mode: ModeSchema,
  generatedAt: z.string().datetime(),
  requestId: z.string().min(1),
  fallbackFrom: ModeSchema.nullable().optional(),
});
export type ApiMeta = z.infer<typeof ApiMetaSchema>;

export const ErrorResponseSchema = z.object({
  code: z.number().int(),
  message: z.string().min(1),
  data: z.null(),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

export function createApiMeta(mode: Mode, fallbackFrom: Mode | null = null): ApiMeta {
  return {
    mode,
    generatedAt: new Date().toISOString(),
    requestId: crypto.randomUUID(),
    ...(fallbackFrom ? { fallbackFrom } : {}),
  };
}

export function createErrorResponse(code: number, message: string): ErrorResponse {
  return {
    code,
    message,
    data: null,
  };
}
