/** Small playback clock intended to be shared by browser preview and live conductor. */
export class PlaybackClock {
  private anchorWallMs: number | null = null;
  private anchorTimelineMs = 0;
  private durationMs: number;
  private isRunning = false;
  constructor(durationMs: number, initialMs = 0) { this.durationMs = Math.max(0, Math.round(durationMs)); this.anchorTimelineMs = this.clamp(initialMs); }
  private clamp(value: number) { return Math.max(0, Math.min(this.durationMs, Math.round(value))); }
  get playing() { return this.isRunning; }
  get positionMs() { return this.isRunning && this.anchorWallMs !== null ? this.clamp(this.anchorTimelineMs + Math.max(0, performance.now() - this.anchorWallMs)) : this.anchorTimelineMs; }
  play() { if (this.anchorTimelineMs >= this.durationMs) this.anchorTimelineMs = 0; this.anchorWallMs = performance.now(); this.isRunning = this.durationMs > 0; }
  pause() { this.anchorTimelineMs = this.positionMs; this.anchorWallMs = null; this.isRunning = false; }
  seek(positionMs: number) { this.anchorTimelineMs = this.clamp(positionMs); if (this.isRunning) this.anchorWallMs = performance.now(); }
  restart() { this.anchorTimelineMs = 0; this.play(); }
  setDuration(durationMs: number) { this.anchorTimelineMs = this.positionMs; this.durationMs = Math.max(0, Math.round(durationMs)); this.anchorTimelineMs = this.clamp(this.anchorTimelineMs); if (this.anchorTimelineMs >= this.durationMs) this.pause(); }
}
