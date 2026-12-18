import { z } from 'zod';

export const TIMELINE_SCHEMA_VERSION = 2 as const;

export const TimelineTrackEnum = z.enum([
  'visuals',
  'voiceover',
  'elements',
  'supporting_audio',
]);
export type TimelineTrack = z.infer<typeof TimelineTrackEnum>;

export const ElementTypeEnum = z.enum([
  'VOICEOVER',
  'TIMER',
  'REPETITION_LOOP',
  'SUPPORTING_AUDIO',
]);
export type ElementType = z.infer<typeof ElementTypeEnum>;

export const TimelineItemTypeEnum = z.enum([
  'VISUAL',
  'TEXT',
  'VOICEOVER',
  'TIMER',
  'REPETITION_LOOP',
  'SUPPORTING_AUDIO',
]);
export type TimelineItemType = z.infer<typeof TimelineItemTypeEnum>;

export const VisualMediaKindEnum = z.enum(['IMAGE', 'VIDEO']);
export type VisualMediaKind = z.infer<typeof VisualMediaKindEnum>;

export const VisualBehaviorEnum = z.enum(['LOOP', 'PLAY_ONCE']);
export type VisualBehavior = z.infer<typeof VisualBehaviorEnum>;
export const VisualFitEnum = z.enum(['CONTAIN', 'COVER', 'STRETCH']);
export const VisualPositionEnum = z.enum(['CENTER', 'TOP', 'BOTTOM', 'LEFT', 'RIGHT', 'TOP_LEFT', 'TOP_RIGHT', 'BOTTOM_LEFT', 'BOTTOM_RIGHT']);
export const VisualFrameSchema = z.object({
  x: z.number().min(0).max(100), y: z.number().min(0).max(100),
  width: z.number().positive().max(100), height: z.number().positive().max(100),
}).refine(frame => frame.x + frame.width <= 100 && frame.y + frame.height <= 100, 'Frame must stay within the composition');
export const CanvasSettingsSchema = z.object({
  width: z.number().int().min(64).max(8192),
  height: z.number().int().min(64).max(8192),
});
export const DEFAULT_CANVAS_SETTINGS = { width: 1920, height: 1080 } as const;
export type CanvasSettings = z.infer<typeof CanvasSettingsSchema>;

export const AnimatedPropertyEnum = z.enum(['x', 'y', 'width', 'height', 'scaleX', 'scaleY', 'rotation', 'opacity', 'volume']);
export type AnimatedProperty = z.infer<typeof AnimatedPropertyEnum>;
export const KeyframeSchema = z.object({
  id: z.string().uuid(), property: AnimatedPropertyEnum,
  offsetMs: z.number().int().min(0), value: z.number().finite(),
  easing: z.enum(['LINEAR', 'EASE_IN_OUT']).default('LINEAR'),
});
export type TimelineKeyframe = z.infer<typeof KeyframeSchema>;
export const TransitionSchema = z.object({
  type: z.enum(['NONE', 'FADE', 'DISSOLVE', 'SLIDE', 'ZOOM']).default('NONE'),
  durationMs: z.number().int().min(0).max(60000).default(0),
});
export const VisualTransformSchema = z.object({
  frame: VisualFrameSchema.optional(),
  scaleX: z.number().min(0.01).max(20).default(1),
  scaleY: z.number().min(0.01).max(20).default(1),
  aspectLocked: z.boolean().default(true),
  rotation: z.number().min(-3600).max(3600).default(0),
  opacity: z.number().min(0).max(1).default(1),
  hidden: z.boolean().default(false),
  zIndex: z.number().int().min(-1000).max(1000).default(0),
  entrance: TransitionSchema.default({type:'NONE',durationMs:0}),
  exit: TransitionSchema.default({type:'NONE',durationMs:0}),
});
export const AudioMixSchema = z.object({
  playbackSpeed: z.number().min(0.25).max(4).default(1),
  trimStartMs: z.number().int().min(0).default(0),
  trimEndMs: z.number().int().min(0).default(0),
  fadeInMs: z.number().int().min(0).default(0),
  fadeOutMs: z.number().int().min(0).default(0),
  muted: z.boolean().default(false),
});

export const TimerModeEnum = z.enum(['COUNTDOWN', 'COUNT_UP']);
export type TimerMode = z.infer<typeof TimerModeEnum>;
export const SpokenLanguageEnum = z.enum(['en-us','en-gb','hi','hinglish']);
export const SpokenAssetSchema = z.object({text:z.string().min(1).max(3000),mediaAssetId:z.string().uuid(),durationMs:z.number().int().min(1)});
export type SpokenAsset = z.infer<typeof SpokenAssetSchema>;
const SpokenOptionsSchema = z.object({
  spokenCuesEnabled:z.boolean().default(false),
  spokenLanguage:SpokenLanguageEnum.default('en-us'),
  spokenVoiceId:z.string().max(120).default(''),
  spokenVolume:z.number().min(0).max(1).default(1),
    spokenAssets:z.array(SpokenAssetSchema).max(72002).default([]),
  announceStart:z.boolean().default(false),
  startAnnouncementText:z.string().max(300).default('Begin'),
  announceCompletion:z.boolean().default(false),
  completionText:z.string().max(300).default('Complete'),
});

// ---------------------------------------------------------------------------
// Element & Media Configuration Schemas (Shared across Templates, Activities, Sequences)
// ---------------------------------------------------------------------------

export const VisualElementConfigSchema = VisualTransformSchema.extend({
  title: z.string().trim().min(1).max(200),
  mediaAssetId: z.string().uuid(),
  mediaType: VisualMediaKindEnum,
  sourceStartMs: z.number().int().min(0).default(0),
  caption: z.string().trim().max(500).optional().nullable(),
  videoBehavior: VisualBehaviorEnum.default('LOOP'),
  muted: z.boolean().default(true),
  fit: VisualFitEnum.default('CONTAIN'),
  position: VisualPositionEnum.default('CENTER'),
  crop: z.object({top:z.number().min(0).max(99).default(0),right:z.number().min(0).max(99).default(0),bottom:z.number().min(0).max(99).default(0),left:z.number().min(0).max(99).default(0)}).optional(),
});
export type VisualElementConfig = z.infer<typeof VisualElementConfigSchema>;

export const TextOverlayConfigSchema = VisualTransformSchema.extend({
  title: z.string().trim().min(1).max(200),
  text: z.string().max(5000),
  fontFamily: z.string().trim().min(1).max(100).default('Arial'),
  fontSize: z.number().min(8).max(500).default(64),
  fontWeight: z.number().int().min(100).max(900).default(400),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#ffffff'),
  textAlign: z.enum(['left','center','right']).default('center'),
  background: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().default(null),
  outlineColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().default(null),
  outlineWidth: z.number().min(0).max(30).default(0),
  shadow: z.boolean().default(false),
});
export type TextOverlayConfig = z.infer<typeof TextOverlayConfigSchema>;

export const VoiceoverElementConfigSchema = AudioMixSchema.extend({
  title: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1).max(5000),
  mediaAssetId: z.string().uuid().nullable().optional(),
  audioDurationMs: z.number().int().min(0).max(3600000).nullable().optional(),
  assignedDurationMs: z.number().int().min(1000).max(3600000),
  volume: z.number().min(0).max(1).default(1),
  visualInstructionText: z.string().trim().max(2000).optional().nullable(),
  language: z.string().max(32).optional(),
  voice: z.string().max(100).optional(),
});
export type VoiceoverElementConfig = z.infer<typeof VoiceoverElementConfigSchema>;

export const TimerElementConfigSchema = SpokenOptionsSchema.extend({
  title: z.string().trim().min(1).max(200),
  durationMs: z.number().int().min(1000).max(7200000),
  mode: TimerModeEnum.default('COUNTDOWN'),
  displayText: z.string().trim().max(200).optional().nullable(),
  participantScreenVisible: z.boolean().default(true),
  countingIntervalMs: z.number().int().min(100).max(600000).default(1000),
  spokenLastN:z.number().int().min(1).max(60).default(5),
});
export type TimerElementConfig = z.infer<typeof TimerElementConfigSchema>;

export const RepetitionLoopElementConfigSchema = SpokenOptionsSchema.extend({
  title: z.string().trim().min(1).max(200),
  phaseAText: z.string().trim().min(1).max(120),
  phaseADurationMs: z.number().int().min(500).max(600000),
  phaseBText: z.string().trim().min(1).max(120),
  phaseBDurationMs: z.number().int().min(500).max(600000),
  repetitions: z.number().int().min(1).max(500),
  visualCueVisible: z.boolean().default(true),
  phaseASpokenText:z.string().max(300).default(''),
  phaseBSpokenText:z.string().max(300).default(''),
  announceRepetitions:z.boolean().default(false),
  phaseAAudioMediaId: z.string().uuid().nullable().optional(),
  phaseAAudioDurationMs: z.number().int().min(0).max(600000).nullable().optional(),
  phaseBAudioMediaId: z.string().uuid().nullable().optional(),
  phaseBAudioDurationMs: z.number().int().min(0).max(600000).nullable().optional(),
});
export type RepetitionLoopElementConfig = z.infer<typeof RepetitionLoopElementConfigSchema>;

export const SupportingAudioElementConfigSchema = AudioMixSchema.extend({
  title: z.string().trim().min(1).max(200),
  mediaAssetId: z.string().uuid(),
  audioDurationMs: z.number().int().min(0).max(7200000).nullable().optional(),
  assignedDurationMs: z.number().int().min(1000).max(14400000),
  loop: z.boolean().default(false),
  volume: z.number().min(0).max(1).default(0.35),
  duckDuringVoiceover: z.boolean().default(true),
});
export type SupportingAudioElementConfig = z.infer<typeof SupportingAudioElementConfigSchema>;

// ---------------------------------------------------------------------------
// Universal Timeline Item & Document Schemas (Foundations for Phases 2-5)
// ---------------------------------------------------------------------------

const TimelineItemBaseSchema = z.object({
  id: z.string().uuid(),
  track: TimelineTrackEnum,
  groupId: z.string().uuid().nullable().default(null),
  /** Optional sub-lane within a track so simultaneous elements (e.g. Timer + Loop) never clash */
  laneIndex: z.number().int().min(0).max(16).default(0),
  startMs: z.number().int().min(0),
  durationMs: z.number().int().min(1000),
  label: z.string().trim().max(200).optional(),
  locked: z.boolean().default(false),
  keyframes: z.array(KeyframeSchema).max(500).default([]),
  sourceTemplateId: z.string().uuid().nullable().optional(),
  sourceActivityId: z.string().uuid().nullable().optional(),
});

export const TimelineItemSchema = z.discriminatedUnion('type', [
  TimelineItemBaseSchema.extend({
    type: z.literal('VISUAL'),
    track: z.literal('visuals'),
    config: VisualElementConfigSchema,
  }),
  TimelineItemBaseSchema.extend({
    type: z.literal('TEXT'),
    track: z.literal('visuals'),
    config: TextOverlayConfigSchema,
  }),
  TimelineItemBaseSchema.extend({
    type: z.literal('VOICEOVER'),
    track: z.literal('voiceover'),
    config: VoiceoverElementConfigSchema,
  }),
  TimelineItemBaseSchema.extend({
    type: z.literal('TIMER'),
    track: z.literal('elements'),
    config: TimerElementConfigSchema,
  }),
  TimelineItemBaseSchema.extend({
    type: z.literal('REPETITION_LOOP'),
    track: z.literal('elements'),
    config: RepetitionLoopElementConfigSchema,
  }),
  TimelineItemBaseSchema.extend({
    type: z.literal('SUPPORTING_AUDIO'),
    track: z.literal('supporting_audio'),
    config: SupportingAudioElementConfigSchema,
  }),
]);
export type TimelineItem = z.infer<typeof TimelineItemSchema>;

export const TimelineGroupSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  collapsed: z.boolean().default(false),
  sourceActivityId: z.string().uuid().nullable().optional(),
  parentGroupId: z.string().uuid().nullable().optional(),
  asanaId: z.string().uuid().nullable().optional(),
  color: z.string().trim().max(32).optional(),
});
export type TimelineGroup = z.infer<typeof TimelineGroupSchema>;

export const TimelineDocumentV2Schema = z.object({
  schemaVersion: z.literal(TIMELINE_SCHEMA_VERSION),
  canvas: CanvasSettingsSchema.optional(),
  groups: z.array(TimelineGroupSchema).default([]),
  items: z.array(TimelineItemSchema).default([]),
  totalDurationMs: z.number().int().min(0),
});
export type TimelineDocumentV2 = z.infer<typeof TimelineDocumentV2Schema>;

// ---------------------------------------------------------------------------
// Element Template API Contracts (Phase 1)
// ---------------------------------------------------------------------------

export const ElementTemplateConfigByTypeSchema = z.discriminatedUnion('elementType', [
  z.object({ elementType: z.literal('VOICEOVER'), config: VoiceoverElementConfigSchema }),
  z.object({ elementType: z.literal('TIMER'), config: TimerElementConfigSchema }),
  z.object({ elementType: z.literal('REPETITION_LOOP'), config: RepetitionLoopElementConfigSchema }),
  z.object({ elementType: z.literal('SUPPORTING_AUDIO'), config: SupportingAudioElementConfigSchema }),
]);

export const CreateElementTemplateSchema = z.object({
  folderId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(1000).optional(),
  elementType: ElementTypeEnum,
  config: z.record(z.string(), z.unknown()),
  tags: z.array(z.string().trim().min(1).max(50)).max(25).default([]).optional(),
});
export type CreateElementTemplateInput = z.infer<typeof CreateElementTemplateSchema>;

export const UpdateElementTemplateSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(25).optional(),
  isArchived: z.boolean().optional(),
});
export type UpdateElementTemplateInput = z.infer<typeof UpdateElementTemplateSchema>;

export const ElementTemplateListQuerySchema = z.object({
  unfiledOnly: z.union([z.boolean(),z.enum(['true','false'])]).transform(v=>v===true||v==='true').optional(),
  folderId: z.string().uuid().optional(),
  search: z.string().optional(),
  elementType: ElementTypeEnum.optional(),
  includeArchived: z.coerce.boolean<boolean>().default(false).optional(),
  page: z.coerce.number<number>().int().min(1).default(1).optional(),
  limit: z.coerce.number<number>().int().min(1).max(100).default(24).optional(),
});
export type ElementTemplateListQuery = z.infer<typeof ElementTemplateListQuerySchema>;

export type ElementTemplateRecord = {
  id: string;
  tenantId: string;
  createdByUserId: string | null;
  title: string;
  description: string | null;
  elementType: ElementType;
  config:
    | VoiceoverElementConfig
    | TimerElementConfig
    | RepetitionLoopElementConfig
    | SupportingAudioElementConfig;
  defaultDurationMs: number;
  mediaAssetId: string | null;
  phaseAAudioMediaId: string | null;
  phaseBAudioMediaId: string | null;
  tags: string[];
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
};
