export type UniversalPresetId = 'studio-class' | 'mobile-reels' | 'guided-calm';

export type SequenceStudioSettings = {
  presetName: string;
  aspectRatio: '16:9' | '9:16' | '1:1';
  canvasBackground: '#111827' | '#000000' | '#FAF8F5';
  mediaFit: 'CONTAIN' | 'COVER';
  snapSeconds: 0 | 0.5 | 1 | 2 | 5;
  dragMode: 'group-aware' | 'independent';
  defaultItemDurationSec: 15 | 30 | 45 | 60;
  autoSaveSeconds: 0 | 30 | 60;
  masterVolumePercent: number;
  autoDuckAudio: boolean;
  duckLevelPercent: number;
  voiceSpeed: 0.85 | 1 | 1.15;
  transitionLeadSec: 0 | 3 | 5;
  defaultPlaybackRate: 0.75 | 1 | 1.25;
  showStudentOverlay: boolean;
  onSequenceEnd: 'stop' | 'replay';
};

export type UniversalSequenceSettingsStore = {
  activePresetId: UniversalPresetId;
  presets: Record<UniversalPresetId, SequenceStudioSettings>;
};

const STORAGE_KEY = 'yogaos_universal_sequence_settings_v1';

export const DEFAULT_SEQUENCE_PRESETS: Record<UniversalPresetId, SequenceStudioSettings> = {
  'studio-class': {
    presetName: 'Studio Class',
    aspectRatio: '16:9',
    canvasBackground: '#111827',
    mediaFit: 'CONTAIN',
    snapSeconds: 1,
    dragMode: 'group-aware',
    defaultItemDurationSec: 30,
    autoSaveSeconds: 0,
    masterVolumePercent: 85,
    autoDuckAudio: true,
    duckLevelPercent: 25,
    voiceSpeed: 0.85,
    transitionLeadSec: 3,
    defaultPlaybackRate: 1,
    showStudentOverlay: true,
    onSequenceEnd: 'stop',
  },
  'mobile-reels': {
    presetName: 'Mobile / Reels',
    aspectRatio: '9:16',
    canvasBackground: '#000000',
    mediaFit: 'COVER',
    snapSeconds: 0.5,
    dragMode: 'group-aware',
    defaultItemDurationSec: 15,
    autoSaveSeconds: 30,
    masterVolumePercent: 90,
    autoDuckAudio: true,
    duckLevelPercent: 25,
    voiceSpeed: 1,
    transitionLeadSec: 0,
    defaultPlaybackRate: 1,
    showStudentOverlay: true,
    onSequenceEnd: 'replay',
  },
  'guided-calm': {
    presetName: 'Guided Calm',
    aspectRatio: '16:9',
    canvasBackground: '#FAF8F5',
    mediaFit: 'CONTAIN',
    snapSeconds: 2,
    dragMode: 'group-aware',
    defaultItemDurationSec: 60,
    autoSaveSeconds: 60,
    masterVolumePercent: 75,
    autoDuckAudio: true,
    duckLevelPercent: 20,
    voiceSpeed: 0.85,
    transitionLeadSec: 5,
    defaultPlaybackRate: 0.75,
    showStudentOverlay: false,
    onSequenceEnd: 'stop',
  },
};

export function loadUniversalSequenceSettings(): UniversalSequenceSettingsStore {
  const fallback: UniversalSequenceSettingsStore = {
    activePresetId: 'studio-class',
    presets: {
      'studio-class': { ...DEFAULT_SEQUENCE_PRESETS['studio-class'] },
      'mobile-reels': { ...DEFAULT_SEQUENCE_PRESETS['mobile-reels'] },
      'guided-calm': { ...DEFAULT_SEQUENCE_PRESETS['guided-calm'] },
    },
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const activePresetId: UniversalPresetId =
      parsed?.activePresetId && parsed.activePresetId in DEFAULT_SEQUENCE_PRESETS
        ? parsed.activePresetId
        : 'studio-class';
    return {
      activePresetId,
      presets: {
        'studio-class': { ...DEFAULT_SEQUENCE_PRESETS['studio-class'], ...(parsed?.presets?.['studio-class'] ?? {}) },
        'mobile-reels': { ...DEFAULT_SEQUENCE_PRESETS['mobile-reels'], ...(parsed?.presets?.['mobile-reels'] ?? {}) },
        'guided-calm': { ...DEFAULT_SEQUENCE_PRESETS['guided-calm'], ...(parsed?.presets?.['guided-calm'] ?? {}) },
      },
    };
  } catch {
    return fallback;
  }
}

export function saveUniversalSequenceSettings(store: UniversalSequenceSettingsStore): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}
