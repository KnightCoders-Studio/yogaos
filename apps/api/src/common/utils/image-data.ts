import { BadRequestException } from '@nestjs/common';

export type ImageType = 'jpg' | 'png' | 'webp';
export const IMAGE_MIME: Record<ImageType, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** File type from the content itself; the name and type sent by the browser are not trusted. */
function typeOf(b: Buffer): ImageType | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** Reads one photo sent as a data URL. */
export function parseImageData(raw: unknown, maxMb: number): { type: ImageType; data: Buffer } {
  const base64 = typeof raw === 'string' ? /^data:image\/[a-z]+;base64,([A-Za-z0-9+/]+=*)$/.exec(raw)?.[1] : undefined;
  const data = base64 ? Buffer.from(base64, 'base64') : null, type = data && typeOf(data);
  if (!data || !type) throw new BadRequestException('Photos must be JPG, PNG or WebP');
  if (data.length > maxMb * 1024 * 1024) throw new BadRequestException(`A photo is larger than ${maxMb} MB`);
  return { type, data };
}
