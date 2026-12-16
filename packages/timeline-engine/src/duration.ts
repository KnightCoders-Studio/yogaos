import type {
  ElementType,
  RepetitionLoopElementConfig,
  SupportingAudioElementConfig,
  TimelineDocumentV2,
  TimelineItem,
  TimelineTrack,
  TimerElementConfig,
  VoiceoverElementConfig,
} from './schemas.js';
import { ElementTemplateConfigByTypeSchema } from './schemas.js';

export interface TimingValidationIssue {
  code:
    | 'VOICEOVER_SHORTER_THAN_AUDIO'
    | 'PHASE_A_AUDIO_EXCEEDS_PHASE'
    | 'PHASE_B_AUDIO_EXCEEDS_PHASE'
    | 'PHASE_AUDIO_MISSING';
  severity: 'ERROR' | 'WARNING';
  message: string;
}

/**
 * Deterministic total duration for a two-ended repetition loop in integer milliseconds.
 * Formula: (phaseADurationMs + phaseBDurationMs) * repetitions
 */
export function calculateRepetitionLoopTotalMs(
  phaseADurationMs: number,
  phaseBDurationMs: number,
  repetitions: number
): number {
  const phaseA = Math.max(0, Math.round(phaseADurationMs));
  const phaseB = Math.max(0, Math.round(phaseBDurationMs));
  const reps = Math.max(1, Math.round(repetitions));
  return (phaseA + phaseB) * reps;
}

/**
 * Computes the canonical default duration in ms for any configured element template.
 */
export function calculateElementDefaultDurationMs(
  elementType: ElementType,
  config:
    | VoiceoverElementConfig
    | TimerElementConfig
    | RepetitionLoopElementConfig
    | SupportingAudioElementConfig
): number {
  switch (elementType) {
    case 'VOICEOVER': {
      const cfg = config as VoiceoverElementConfig;
      return Math.max(1000, Math.round(cfg.assignedDurationMs));
    }
    case 'TIMER': {
      const cfg = config as TimerElementConfig;
      return Math.max(1000, Math.round(cfg.durationMs));
    }
    case 'REPETITION_LOOP': {
      const cfg = config as RepetitionLoopElementConfig;
      return calculateRepetitionLoopTotalMs(
        cfg.phaseADurationMs,
        cfg.phaseBDurationMs,
        cfg.repetitions
      );
    }
    case 'SUPPORTING_AUDIO': {
      const cfg = config as SupportingAudioElementConfig;
      return Math.max(1000, Math.round(cfg.assignedDurationMs));
    }
  }
}

/**
 * Validates voiceover assigned duration against actual audio duration.
 * Never truncates silently: returns a WARNING when assignedDurationMs < audioDurationMs.
 */
export function validateVoiceoverTiming(
  assignedDurationMs: number,
  audioDurationMs?: number | null
): TimingValidationIssue[] {
  if (!audioDurationMs || audioDurationMs <= 0) {
    return [];
  }
  if (assignedDurationMs < audioDurationMs) {
    return [
      {
        code: 'VOICEOVER_SHORTER_THAN_AUDIO',
        severity: 'WARNING',
        message: `Assigned duration (${(assignedDurationMs / 1000).toFixed(1)}s) is shorter than generated/uploaded audio (${(audioDurationMs / 1000).toFixed(1)}s). Match audio duration to prevent cut-off.`,
      },
    ];
  }
  return [];
}

/**
 * Validates that optional Phase A / Phase B spoken cue audio clips fit inside
 * their respective phase durations when spokenCuesEnabled is true.
 */
export function validateRepetitionLoopTiming(
  config: RepetitionLoopElementConfig
): TimingValidationIssue[] {
  if (!config.spokenCuesEnabled) {
    return [];
  }
  const issues: TimingValidationIssue[] = [];
  if (!config.phaseAAudioMediaId && !config.phaseBAudioMediaId && !config.spokenAssets?.length) {
    issues.push({
      code: 'PHASE_AUDIO_MISSING',
      severity: 'WARNING',
      message: 'Spoken cues are enabled, but no generated or selected phase audio exists.',
    });
  }
  if (
    config.phaseAAudioMediaId &&
    config.phaseAAudioDurationMs &&
    config.phaseAAudioDurationMs > config.phaseADurationMs
  ) {
    issues.push({
      code: 'PHASE_A_AUDIO_EXCEEDS_PHASE',
      severity: 'ERROR',
      message: `Phase A audio (${(config.phaseAAudioDurationMs / 1000).toFixed(1)}s) exceeds Phase A duration (${(config.phaseADurationMs / 1000).toFixed(1)}s).`,
    });
  }
  if (
    config.phaseBAudioMediaId &&
    config.phaseBAudioDurationMs &&
    config.phaseBAudioDurationMs > config.phaseBDurationMs
  ) {
    issues.push({
      code: 'PHASE_B_AUDIO_EXCEEDS_PHASE',
      severity: 'ERROR',
      message: `Phase B audio (${(config.phaseBAudioDurationMs / 1000).toFixed(1)}s) exceeds Phase B duration (${(config.phaseBDurationMs / 1000).toFixed(1)}s).`,
    });
  }
  return issues;
}

/**
 * Validates an element template payload by elementType and returns normalized config,
 * computed defaultDurationMs, referenced media IDs, and timing issues.
 */
export function validateAndNormalizeElementConfig(
  elementType: ElementType,
  rawConfig: Record<string, unknown>
): {
  config:
    | VoiceoverElementConfig
    | TimerElementConfig
    | RepetitionLoopElementConfig
    | SupportingAudioElementConfig;
  defaultDurationMs: number;
  mediaAssetId: string | null;
  phaseAAudioMediaId: string | null;
  phaseBAudioMediaId: string | null;
  issues: TimingValidationIssue[];
} {
  const parsed = ElementTemplateConfigByTypeSchema.parse({
    elementType,
    config: rawConfig,
  });

  const defaultDurationMs = calculateElementDefaultDurationMs(
    parsed.elementType,
    parsed.config
  );

  let mediaAssetId: string | null = null;
  let phaseAAudioMediaId: string | null = null;
  let phaseBAudioMediaId: string | null = null;
  let issues: TimingValidationIssue[] = [];

  if (parsed.elementType === 'VOICEOVER') {
    mediaAssetId = parsed.config.mediaAssetId ?? null;
    issues = validateVoiceoverTiming(
      parsed.config.assignedDurationMs,
      parsed.config.audioDurationMs
    );
  } else if (parsed.elementType === 'SUPPORTING_AUDIO') {
    mediaAssetId = parsed.config.mediaAssetId;
  } else if (parsed.elementType === 'REPETITION_LOOP') {
    phaseAAudioMediaId = parsed.config.phaseAAudioMediaId ?? null;
    phaseBAudioMediaId = parsed.config.phaseBAudioMediaId ?? null;
    issues = validateRepetitionLoopTiming(parsed.config);
  }

  return {
    config: parsed.config,
    defaultDurationMs,
    mediaAssetId,
    phaseAAudioMediaId,
    phaseBAudioMediaId,
    issues,
  };
}

/**
 * Calculates total timeline duration across all items in integer milliseconds.
 */
export function calculateTimelineDurationMs(items: readonly TimelineItem[]): number {
  let maxEnd = 0;
  for (const item of items) {
    const end = item.startMs + item.durationMs;
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

/**
 * Extracts all unique MediaAsset UUIDs referenced by a timeline document.
 */
export function extractMediaAssetIdsFromTimeline(
  doc: Pick<TimelineDocumentV2, 'items'>
): string[] {
  const ids = new Set<string>();
  for (const item of doc.items) {
    if (item.type === 'VISUAL' || item.type === 'SUPPORTING_AUDIO') {
      ids.add(item.config.mediaAssetId);
    } else if (item.type === 'VOICEOVER') {
      if (item.config.mediaAssetId) ids.add(item.config.mediaAssetId);
    } else if (item.type === 'REPETITION_LOOP') {
      if (item.config.phaseAAudioMediaId) ids.add(item.config.phaseAAudioMediaId);
      if (item.config.phaseBAudioMediaId) ids.add(item.config.phaseBAudioMediaId);
    }
  }
  return Array.from(ids);
}

/**
 * Maps ElementType to its canonical vertical timeline track.
 */
export function trackForElementType(elementType: ElementType): TimelineTrack {
  switch (elementType) {
    case 'VOICEOVER':
      return 'voiceover';
    case 'TIMER':
    case 'REPETITION_LOOP':
      return 'elements';
    case 'SUPPORTING_AUDIO':
      return 'supporting_audio';
  }
}

/**
 * Instantiates a copy-on-import TimelineItem from an ElementTemplate with a fresh UUID
 * so modifying the timeline item never mutates the original template.
 */
export function instantiateElementTemplate(params: {
  newItemId: string;
  templateId: string;
  elementType: ElementType;
  config:
    | VoiceoverElementConfig
    | TimerElementConfig
    | RepetitionLoopElementConfig
    | SupportingAudioElementConfig;
  startMs: number;
  groupId?: string | null;
  laneIndex?: number;
}): TimelineItem {
  const durationMs = calculateElementDefaultDurationMs(params.elementType, params.config);
  const clonedConfig = structuredClone(params.config);
  const common = {
    id: params.newItemId,
    groupId: params.groupId ?? null,
    laneIndex: params.laneIndex ?? 0,
    startMs: Math.max(0, Math.round(params.startMs)),
    durationMs,
    locked: false,
    keyframes: [],
    sourceTemplateId: params.templateId,
    sourceActivityId: null,
  };

  switch (params.elementType) {
    case 'VOICEOVER':
      return {
        ...common,
        type: 'VOICEOVER',
        track: 'voiceover',
        config: clonedConfig as VoiceoverElementConfig,
      };
    case 'TIMER':
      return {
        ...common,
        type: 'TIMER',
        track: 'elements',
        config: clonedConfig as TimerElementConfig,
      };
    case 'REPETITION_LOOP':
      return {
        ...common,
        type: 'REPETITION_LOOP',
        track: 'elements',
        config: clonedConfig as RepetitionLoopElementConfig,
      };
    case 'SUPPORTING_AUDIO':
      return {
        ...common,
        type: 'SUPPORTING_AUDIO',
        track: 'supporting_audio',
        config: clonedConfig as SupportingAudioElementConfig,
      };
  }
}

/**
 * Computes active phase and repetition snapshot at `elapsedMs` inside a Repetition Loop.
 */
export function evaluateRepetitionLoopAt(
  config: Pick<
    RepetitionLoopElementConfig,
    'phaseAText' | 'phaseADurationMs' | 'phaseBText' | 'phaseBDurationMs' | 'repetitions'
  >,
  elapsedMs: number
): {
  completed: boolean;
  currentRepetition: number;
  totalRepetitions: number;
  activePhase: 'A' | 'B';
  activePhaseText: string;
  phaseRemainingMs: number;
  overallRemainingMs: number;
} {
  const totalMs = calculateRepetitionLoopTotalMs(
    config.phaseADurationMs,
    config.phaseBDurationMs,
    config.repetitions
  );
  const clamped = Math.max(0, Math.min(elapsedMs, totalMs));
  if (clamped >= totalMs) {
    return {
      completed: true,
      currentRepetition: config.repetitions,
      totalRepetitions: config.repetitions,
      activePhase: 'B',
      activePhaseText: config.phaseBText,
      phaseRemainingMs: 0,
      overallRemainingMs: 0,
    };
  }

  const cycleMs = config.phaseADurationMs + config.phaseBDurationMs;
  const repIndex = Math.min(config.repetitions - 1, Math.floor(clamped / cycleMs));
  const inCycleMs = clamped - repIndex * cycleMs;

  if (inCycleMs < config.phaseADurationMs) {
    return {
      completed: false,
      currentRepetition: repIndex + 1,
      totalRepetitions: config.repetitions,
      activePhase: 'A',
      activePhaseText: config.phaseAText,
      phaseRemainingMs: config.phaseADurationMs - inCycleMs,
      overallRemainingMs: totalMs - clamped,
    };
  }

  const inPhaseBMs = inCycleMs - config.phaseADurationMs;
  return {
    completed: false,
    currentRepetition: repIndex + 1,
    totalRepetitions: config.repetitions,
    activePhase: 'B',
    activePhaseText: config.phaseBText,
    phaseRemainingMs: config.phaseBDurationMs - inPhaseBMs,
    overallRemainingMs: totalMs - clamped,
  };
}
