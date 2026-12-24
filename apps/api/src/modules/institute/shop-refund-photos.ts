import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { IMAGE_MIME, parseImageData, type ImageType } from '../../common/utils/image-data.js';

export const MAX_REFUND_PHOTOS = 3;
/** A folder of its own: the public media route only serves files directly inside `uploads`. */
const folder = () => path.resolve(process.cwd(), 'uploads', 'refunds');
export type RefundPhoto = { name: string; data: Buffer };

/** Reads photos sent as data URLs. */
export function parseRefundPhotos(raw: unknown): RefundPhoto[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_REFUND_PHOTOS) throw new BadRequestException(`Add up to ${MAX_REFUND_PHOTOS} photos`);
  return raw.map((item) => {
    const { type, data } = parseImageData(item, 4);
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
  return `data:${IMAGE_MIME[path.extname(name).slice(1) as ImageType] ?? 'image/jpeg'};base64,${data.toString('base64')}`;
}
