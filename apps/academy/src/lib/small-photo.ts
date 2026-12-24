/** Phone photos are large and can hold the place they were taken: a smaller copy without that data is sent. */
export async function smallCopy(file: File, max = 1600, square = false): Promise<string> {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height), w = square ? side : image.width, h = square ? side : image.height;
  const scale = Math.min(1, max / Math.max(w, h)), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, (image.width - w) / 2, (image.height - h) / 2, w, h, 0, 0, canvas.width, canvas.height); image.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}
