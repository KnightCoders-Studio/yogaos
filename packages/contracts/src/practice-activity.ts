import { z } from 'zod';
export const PracticeActivityCategorySchema=z.enum(['ASANA','WARM_UP','DYNAMIC_MOVEMENT','PRANAYAMA','MEDITATION','RELAXATION','CUSTOM']);
export const PracticeActivityTimelineSchema=z.object({schemaVersion:z.literal(2),canvas:z.object({width:z.number().int().min(64).max(8192),height:z.number().int().min(64).max(8192)}).optional(),groups:z.array(z.record(z.string(),z.unknown())),items:z.array(z.record(z.string(),z.unknown())),totalDurationMs:z.number().int().min(0)});
export const PracticeActivityInputSchema=z.object({title:z.string().trim().min(2).max(200),description:z.string().max(2000).optional().nullable(),category:PracticeActivityCategorySchema,tags:z.array(z.string().trim().min(1).max(50)).max(25).default([]),asanaId:z.string().uuid().optional().nullable(),folderId:z.string().uuid().optional().nullable(),timeline:PracticeActivityTimelineSchema});
export const PracticeActivityListQuerySchema=z.object({search:z.string().optional(),category:PracticeActivityCategorySchema.optional(),asanaId:z.string().uuid().optional(),includeArchived:z.coerce.boolean().default(false),page:z.coerce.number().int().min(1).default(1),limit:z.coerce.number().int().min(1).max(100).default(24)});
export type PracticeActivityInput=z.infer<typeof PracticeActivityInputSchema>;
export type PracticeActivityListQuery=z.infer<typeof PracticeActivityListQuerySchema>;
