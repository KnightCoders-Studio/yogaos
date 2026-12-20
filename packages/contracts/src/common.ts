import { z } from 'zod';

export const ApiResponseSchema = <T extends z.ZodTypeAny>(dataSchema: T) =>
  z.object({
    success: z.boolean(),
    data: dataSchema,
    message: z.string().optional(),
    timestamp: z.string(),
  });

export const ApiErrorSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.any().optional(),
  }),
  timestamp: z.string(),
});

export const PaginationParamsSchema = z.object({
  page: z.coerce.number<number>().int().min(1).default(1),
  limit: z.coerce.number<number>().int().min(1).max(100).default(20),
  search: z.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export type PaginationParams = z.infer<typeof PaginationParamsSchema>;
export type ApiError = z.infer<typeof ApiErrorSchema>;

const PHONE_MESSAGE = 'Enter a valid phone number (8–15 digits, optional + country code)';
/** Shared phone rule for every form: digits with optional +, spaces, dashes, dots or brackets; 8–15 digits. */
export const phoneField = (message = PHONE_MESSAGE) =>
  z
    .string()
    .trim()
    .min(1, message)
    .max(32, message)
    .refine((value) => {
      if (!/^\+?[\d\s().-]+$/.test(value)) return false;
      const digits = value.replace(/\D/g, '').length;
      return digits >= 8 && digits <= 15;
    }, message);
