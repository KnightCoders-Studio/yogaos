import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BadRequestException, NotFoundException } from '@nestjs/common';

export const MAX_REFUND_PHOTOS = 3;
const MAX_BYTES = 4 * 1024 * 1024;
/** A folder of its own: the public media route only serves files directly inside `uploads`. */
const folder = () => path.resolve(process.cwd(), 'uploads', 'refunds');
const MIME: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** File type from the content itself; the name and type sent by the browser are not trusted. */
function typeOf(b: Buffer): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export type RefundPhoto = { name: string; data: Buffer };

/** Reads photos sent as data URLs. */
export function parseRefundPhotos(raw: unknown): RefundPhoto[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_REFUND_PHOTOS) throw new BadRequestException(`Add up to ${MAX_REFUND_PHOTOS} photos`);
  return raw.map((item) => {
    const base64 = typeof item === 'string' ? /^data:image\/[a-z]+;base64,([A-Za-z0-9+/]+=*)$/.exec(item)?.[1] : undefined;
    const data = base64 ? Buffer.from(base64, 'base64') : null, type = data && typeOf(data);
    if (!data || !type) throw new BadRequestException('Photos must be JPG, PNG or WebP');
    if (data.length > MAX_BYTES) throw new BadRequestException('A photo is larger than 4 MB');
    return { name: `${randomUUID()}.${type}`, data };
  });
}

export async function saveRefundPhotos(photos: RefundPhoto[]): Promise<void> {
  if (!photos.length) return;
  await mkdir(folder(), { recursive: true });
  await Promise.all(photos.map((p) => writeFile(path.join(folder(), p.name), p.data, { flag: 'wx' })));
}
export async function deleteRefundPhotos(names: string[]): Promise<void> {
  await Promise.all(names.map((n) => rm(path.join(folder(), path.basename(n)), { force: true })));
}
export async function readRefundPhoto(name: string): Promise<string> {
  const data = await readFile(path.join(folder(), path.basename(name))).catch(() => null);
  if (!data) throw new NotFoundException('Photo not found');
  return `data:${MIME[path.extname(name).slice(1)] ?? 'image/jpeg'};base64,${data.toString('base64')}`;
}
