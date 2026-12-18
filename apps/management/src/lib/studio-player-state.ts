export type StudioPlayerState = {
  positionMs: number;
  isPlaying: boolean;
  completed: boolean;
};

export type StudioPlayerAction =
  | { type: 'PLAY'; durationMs: number }
  | { type: 'PAUSE' }
  | { type: 'STOP' }
  | { type: 'RESTART'; durationMs: number }
  | { type: 'REPLAY'; durationMs: number }
  | { type: 'SEEK'; positionMs: number; durationMs: number }
  | { type: 'TICK'; elapsedMs: number; playbackRate: number; durationMs: number };

export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5] as const;

export function createStudioPlayerState(): StudioPlayerState {
  return { positionMs: 0, isPlaying: false, completed: false };
}

export function studioPlayerReducer(
  state: StudioPlayerState,
  action: StudioPlayerAction,
): StudioPlayerState {
  switch (action.type) {
    case 'PLAY':
      if (action.durationMs <= 0) return state;
      return {
        positionMs: state.positionMs >= action.durationMs ? 0 : state.positionMs,
        isPlaying: true,
        completed: false,
      };
    case 'PAUSE':
      return { ...state, isPlaying: false };
    case 'STOP':
      return createStudioPlayerState();
    case 'RESTART':
    case 'REPLAY':
      return {
        positionMs: 0,
        isPlaying: action.durationMs > 0,
        completed: false,
      };
    case 'SEEK': {
      const positionMs = clamp(action.positionMs, 0, action.durationMs);
      if (state.isPlaying && action.durationMs > 0 && positionMs >= action.durationMs) {
        return { positionMs, isPlaying: false, completed: true };
      }
      return { ...state, positionMs };
    }
    case 'TICK': {
      if (!state.isPlaying || action.durationMs <= 0) return state;
      const positionMs = state.positionMs + Math.max(0, action.elapsedMs) * action.playbackRate;
      if (positionMs >= action.durationMs) {
        return { positionMs: action.durationMs, isPlaying: false, completed: true };
      }
      return { ...state, positionMs };
    }
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

export function formatPlayerTime(milliseconds: number): string {
  const seconds = Math.floor(Math.max(0, milliseconds) / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return hours > 0
    ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

export function getAdjacentAsanaStart(
  blocks: readonly { startMs: number; durationMs: number }[],
  positionMs: number,
  direction: -1 | 1,
  durationMs: number,
): number {
  const ordered = [...blocks].sort((a, b) => a.startMs - b.startMs);
  let activeIndex = -1;
  for (let index = 0; index < ordered.length; index += 1) {
    const block = ordered[index];
    if (positionMs >= block.startMs && positionMs < block.startMs + block.durationMs) activeIndex = index;
  }

  if (direction < 0) {
    let targetIndex = activeIndex >= 0 ? activeIndex - 1 : -1;
    if (activeIndex < 0) {
      for (let index = 0; index < ordered.length; index += 1) {
        if (ordered[index].startMs < positionMs) targetIndex = index;
      }
    }
    return targetIndex >= 0 && targetIndex < ordered.length
      ? clamp(ordered[targetIndex].startMs, 0, durationMs)
      : 0;
  }

  const targetIndex = activeIndex >= 0
    ? activeIndex + 1
    : ordered.findIndex(block => block.startMs > positionMs);
  return targetIndex >= 0 && targetIndex < ordered.length
    ? clamp(ordered[targetIndex].startMs, 0, durationMs)
    : durationMs;
}

export function getAdjacentClipStart(
  clips: readonly { startMs: number; durationMs: number }[],
  positionMs: number,
  direction: -1 | 1,
  durationMs: number,
): number {
  const starts = [...new Set(clips
    .filter(clip => clip.durationMs > 0 && clip.startMs >= 0 && clip.startMs < durationMs)
    .map(clip => clip.startMs))].sort((a, b) => a - b);

  if (direction > 0) {
    const nextStart = starts.find(start => start > positionMs);
    if (nextStart !== undefined) return nextStart;
    const activeEnds = clips
      .filter(clip => positionMs >= clip.startMs && positionMs < clip.startMs + clip.durationMs)
      .map(clip => clip.startMs + clip.durationMs);
    return activeEnds.length ? clamp(Math.max(...activeEnds), 0, durationMs) : durationMs;
  }

  // A back click while partway through a clip restarts it; a click at its
  // start moves to the preceding clip.
  const currentStart = starts.filter(start => start < positionMs).at(-1);
  if (currentStart === undefined) return 0;
  if (positionMs - currentStart > 1000) return currentStart;
  return starts.filter(start => start < currentStart).at(-1) ?? 0;
}

export function shouldAutoHidePlayerControls(state: {
  isPlaying: boolean;
  scrubbing: boolean;
  menuOpen: boolean;
  focusWithinControls: boolean;
}): boolean {
  return state.isPlaying && !state.scrubbing && !state.menuOpen && !state.focusWithinControls;
}

export function getMasterVolume(volume: number, muted: boolean): number {
  return muted ? 0 : clamp(volume, 0, 1);
}

export function shouldClosePlayerOnEscape(isNativeFullscreen: boolean, lastFullscreenExitAt: number, now: number): boolean {
  return !isNativeFullscreen && now - lastFullscreenExitAt >= 500;
}

export function isEditablePlayerTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object' || !('closest' in target)) return false;
  const element = target as Element;
  return Boolean(element.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'));
}
