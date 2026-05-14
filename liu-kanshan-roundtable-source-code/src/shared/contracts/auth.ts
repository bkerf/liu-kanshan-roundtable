import { z } from 'zod';

export const AuthStatusResponseSchema = z.object({
  authenticated: z.boolean(),
  expiresAt: z.string().datetime().nullable(),
});
export type AuthStatusResponse = z.infer<typeof AuthStatusResponseSchema>;
