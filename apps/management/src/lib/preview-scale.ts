/** Fits a composition inside the measured preview viewport without changing its aspect ratio. */
export function calculatePreviewScale(viewportWidth: number, viewportHeight: number, canvasWidth: number, canvasHeight: number): number {
  if (viewportWidth <= 0 || viewportHeight <= 0 || canvasWidth <= 0 || canvasHeight <= 0) return 0;
  return Math.min(viewportWidth / canvasWidth, viewportHeight / canvasHeight, 2);
}
