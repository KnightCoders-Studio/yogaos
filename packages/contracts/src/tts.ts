import { z } from 'zod';

export const MediaSourceKindEnum = z.enum([
  'UPLOAD',
  'EXTERNAL_URL',
  'TTS_GENERATED',
]);
export type MediaSourceKind = z.infer<typeof MediaSourceKindEnum>;

export const TtsLanguageEnum = z.enum([
  'en-us',
  'en-gb',
  'hi',
  'hinglish',
]);
export type TtsLanguage = z.infer<typeof TtsLanguageEnum>;

export const TtsConfigMetadataSchema = z.object({
  provider: z.string().min(1).max(64),
  language: TtsLanguageEnum,
  voiceId: z.string().min(1).max(120),
  speed: z.number().min(0.5).max(2.0),
  text: z.string().min(1).max(5000),
  textHash: z.string().length(64),
  durationMs: z.number().int().min(0).optional(),
});
export type TtsConfigMetadata = z.infer<typeof TtsConfigMetadataSchema>;

export const GenerateTtsSchema = z.object({
  text: z.string().trim().min(1).max(3000),
  language: TtsLanguageEnum,
  voiceId: z.string().trim().min(1).max(120),
  speed: z.number().min(0.6).max(1.5).default(0.95),
  skipCache: z.boolean().default(false).optional(),
});
export type GenerateTtsInput = z.infer<typeof GenerateTtsSchema>;

export const SaveTtsAudioSchema = z.object({
  folderId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(1000).optional(),
  text: z.string().trim().min(1).max(3000),
  language: TtsLanguageEnum,
  voiceId: z.string().trim().min(1).max(120),
  speed: z.number().min(0.6).max(1.5).default(0.95),
  regenerate: z.boolean().default(false).optional(),
});
export type SaveTtsAudioInput = z.infer<typeof SaveTtsAudioSchema>;

export const GenerateFunctionalCuesSchema = z.object({
  texts:z.array(z.string().trim().min(1).max(3000)).min(1).max(120),
  language:TtsLanguageEnum,
  voiceId:z.string().trim().min(1).max(120),
  speed:z.number().min(0.6).max(1.5).default(0.95),
});
export type GenerateFunctionalCuesInput=z.infer<typeof GenerateFunctionalCuesSchema>;

export interface TtsVoiceOption {
  id: string;
  label: string;
  language: TtsLanguage;
  gender: 'FEMALE' | 'MALE' | 'NEUTRAL';
  provider: string;
  license: string;
  notes?: string;
}
