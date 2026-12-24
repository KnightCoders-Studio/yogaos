import { z } from 'zod';
import { SafeUrlSchema } from './website-url.js';
import { MediaSourceKindEnum, TtsConfigMetadataSchema } from './tts.js';

export const MediaTypeEnum = z.enum([
  'IMAGE',
  'VIDEO',
  'AUDIO',
  'DOCUMENT',
]);
export type MediaType = z.infer<typeof MediaTypeEnum>;

export const MediaStatusEnum = z.enum([
  'PENDING_UPLOAD',
  'PROCESSING',
  'READY',
  'FAILED',
  'ARCHIVED',
]);
export type MediaStatus = z.infer<typeof MediaStatusEnum>;

// Media Asset Schemas
export const MediaPurposeEnum = z.enum(['TEACHING', 'PRODUCT', 'WEBSITE']);
export type MediaPurpose = z.infer<typeof MediaPurposeEnum>;

export const CreateMediaAssetSchema = z.object({
  folderId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(1000).optional(),
  mediaType: MediaTypeEnum,
  fileName: z.string().trim().min(1).max(255),
  fileSize: z.number().int().positive(),
  mimeType: z.string().trim().min(3).max(100),
  url: SafeUrlSchema.refine((v) => v !== '', 'File address is required'),
  thumbnailUrl: SafeUrlSchema.optional(),
  storageKey: z.string().min(1).max(512),
  durationSeconds: z.number().int().min(0).optional(),
  sha256Hash: z.string().max(64).optional(),
  metadata: z.record(z.string(), z.any()).optional(),
  sourceKind: MediaSourceKindEnum.default('UPLOAD').optional(),
  /** Left out: TEACHING */
  purpose: MediaPurposeEnum.optional(),
  ttsConfig: TtsConfigMetadataSchema.optional(),
  isSharedReference: z.boolean().default(false).optional(),
});
export type CreateMediaAssetInput = z.infer<typeof CreateMediaAssetSchema>;

export const UpdateMediaAssetSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(1000).optional(),
  isArchived: z.boolean().optional(),
  purpose: MediaPurposeEnum.optional(),
});
export type UpdateMediaAssetInput = z.infer<typeof UpdateMediaAssetSchema>;

export const ReplaceMediaAssetSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  fileSize: z.number().int().positive(),
  mimeType: z.string().trim().min(3).max(100),
  url: SafeUrlSchema.refine((v) => v !== '', 'File address is required'),
  storageKey: z.string().min(1).max(512),
  sha256Hash: z.string().max(64).optional(),
  durationSeconds: z.number().int().min(0).optional(),
});
export type ReplaceMediaAssetInput = z.infer<typeof ReplaceMediaAssetSchema>;

export const MediaListQuerySchema = z.object({
  unfiledOnly: z.union([z.boolean(),z.enum(['true','false'])]).transform(v=>v===true||v==='true').optional(),
  folderId: z.string().uuid().optional(),
  libraryCategory: z.enum(['VISUALS','VOICEOVERS','SUPPORTING_AUDIO']).optional(),
  search: z.string().optional(),
  mediaType: MediaTypeEnum.optional(),
  mediaStatus: MediaStatusEnum.optional(),
  sourceKind: MediaSourceKindEnum.optional(),
  purpose: MediaPurposeEnum.optional(),
  includeArchived: z.coerce.boolean<boolean>().default(false).optional(),
  includeShared: z.coerce.boolean<boolean>().default(true).optional(),
  page: z.coerce.number<number>().int().min(1).default(1).optional(),
  limit: z.coerce.number<number>().int().min(1).max(100).default(20).optional(),
});
export type MediaListQuery = z.infer<typeof MediaListQuerySchema>;

export const UploadMediaFileSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(3).max(100),
  mediaType: MediaTypeEnum,
  contentBase64: z.string().min(1),
});
export type UploadMediaFileInput = z.infer<typeof UploadMediaFileSchema>;
