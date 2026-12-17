import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { prisma, MediaSourceKind, MediaType } from '@yogaos/database';
import {
  GenerateTtsInput,
  SaveTtsAudioInput,
  TtsVoiceOption,
} from '@yogaos/contracts';
import { KokoroTtsProvider } from './kokoro-tts.provider.js';
import { MediaService } from '../media.service.js';
import { TtsSynthesisResult } from './tts-provider.interface.js';
import {validateAssetFolder} from '../media-folder-validation.js';

interface CachedPreviewEntry {
  result: TtsSynthesisResult;
  textHash: string;
  createdAt: number;
}

@Injectable()
export class TtsService {
  private readonly previewCache = new Map<string, CachedPreviewEntry>();
  private readonly maxCacheEntries = 40;

  constructor(
    private readonly provider: KokoroTtsProvider,
    private readonly mediaService: MediaService
  ) {}

  listVoices(): TtsVoiceOption[] {
    return this.provider.listVoices();
  }

  private assertValidVoice(voiceId: string, language: string) {
    const match = this.listVoices().find(
      (v) => v.id === voiceId && v.language === language
    );
    if (!match) {
      throw new BadRequestException(
        `Voice '${voiceId}' is not available for language '${language}'`
      );
    }
  }

  computeTextHash(input: {
    language: string;
    voiceId: string;
    speed: number;
    text: string;
  }): string {
    const normalized = [
      this.provider.providerId,
      input.language,
      input.voiceId,
      input.speed.toFixed(2),
      input.text.trim(),
    ].join('|');
    return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
  }

  private putPreviewCache(key: string, entry: CachedPreviewEntry) {
    if (this.previewCache.has(key)) {
      this.previewCache.delete(key);
    } else if (this.previewCache.size >= this.maxCacheEntries) {
      const oldestKey = this.previewCache.keys().next().value;
      if (oldestKey) this.previewCache.delete(oldestKey);
    }
    this.previewCache.set(key, entry);
  }

  private async findExistingTenantTtsAsset(tenantId: string, textHash: string,folderId?:string) {
    return prisma.mediaAsset.findFirst({
      where: {
        tenantId,
        ...(folderId?{folderId}:{}),
        sourceKind: MediaSourceKind.TTS_GENERATED,
        deletedAt: null,
        isArchived: false,
        ttsConfig: {
          path: ['textHash'],
          equals: textHash,
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async generatePreview(tenantId: string | null, input: GenerateTtsInput) {
    if (!tenantId) {
      throw new ForbiddenException('Studio organization context is required');
    }
    this.assertValidVoice(input.voiceId, input.language);

    const textHash = this.computeTextHash(input);
    const cacheKey = `${tenantId}:${textHash}`;

    if (!input.skipCache) {
      const existing = await this.findExistingTenantTtsAsset(tenantId, textHash);
      if (existing) {
        const storedFile = path.basename(decodeURIComponent(existing.url.split('?')[0] || ''));
        const localPath = path.join(path.resolve(process.cwd(), 'uploads'), storedFile);
        if (fs.existsSync(localPath)) {
          const buf = fs.readFileSync(localPath);
          const durationMs =
            Number((existing.metadata as any)?.durationMs) ||
            (existing.durationSeconds ? existing.durationSeconds * 1000 : 1000);
          return {
            audioDataUrl: `data:${existing.mimeType};base64,${buf.toString('base64')}`,
            mimeType: existing.mimeType,
            durationMs,
            durationSeconds: Math.max(1, Math.round(durationMs / 1000)),
            textHash,
            provider: this.provider.providerId,
            cached: true,
            existingAssetId: existing.id,
          };
        }
      }

      const cached = this.previewCache.get(cacheKey);
      if (cached) {
        return {
          audioDataUrl: `data:${cached.result.mimeType};base64,${cached.result.buffer.toString('base64')}`,
          mimeType: cached.result.mimeType,
          durationMs: cached.result.durationMs,
          durationSeconds: Math.max(1, Math.round(cached.result.durationMs / 1000)),
          textHash,
          provider: cached.result.provider,
          cached: true,
          existingAssetId: null,
        };
      }
    }

    const synth = await this.provider.synthesize({
      text: input.text,
      language: input.language,
      voiceId: input.voiceId,
      speed: input.speed,
    });

    this.putPreviewCache(cacheKey, {
      result: synth,
      textHash,
      createdAt: Date.now(),
    });

    return {
      audioDataUrl: `data:${synth.mimeType};base64,${synth.buffer.toString('base64')}`,
      mimeType: synth.mimeType,
      durationMs: synth.durationMs,
      durationSeconds: Math.max(1, Math.round(synth.durationMs / 1000)),
      textHash,
      provider: synth.provider,
      cached: false,
      existingAssetId: null,
    };
  }

  async saveGeneratedAudio(
    tenantId: string | null,
    input: SaveTtsAudioInput,
    userId: string,
    origin: { protocol: string; host: string }
  ) {
    if (!tenantId) {
      throw new ForbiddenException('Studio organization context is required');
    }
    this.assertValidVoice(input.voiceId, input.language);
    const folderId=await validateAssetFolder(tenantId,input.folderId,'AUDIO');

    const textHash = this.computeTextHash(input);
    const cacheKey = `${tenantId}:${textHash}`;

    if (!input.regenerate) {
      const existing = (folderId?await this.findExistingTenantTtsAsset(tenantId,textHash,folderId):null)??await this.findExistingTenantTtsAsset(tenantId, textHash);
      if (existing) {
        if(input.folderId!==undefined&&(existing as any).folderId!==folderId){
          // Reuse the audio bytes without moving an asset referenced elsewhere.
          const asset=await this.mediaService.createMedia(tenantId,{
            title:input.title,description:input.description,folderId,mediaType:'AUDIO',
            fileName:existing.fileName,fileSize:existing.fileSize,mimeType:existing.mimeType,
            storageKey:existing.storageKey,url:existing.url,sourceKind:'TTS_GENERATED',
            durationSeconds:existing.durationSeconds??undefined,sha256Hash:existing.sha256Hash??undefined,
            metadata:existing.metadata as any,ttsConfig:existing.ttsConfig as any,
          },userId);
          return {asset,reusedExisting:true};
        }
        return { asset: existing, reusedExisting: true };
      }
    }

    let synth: TtsSynthesisResult | undefined;
    if (!input.regenerate) {
      synth = this.previewCache.get(cacheKey)?.result;
    }
    if (!synth) {
      synth = await this.provider.synthesize({
        text: input.text,
        language: input.language,
        voiceId: input.voiceId,
        speed: input.speed,
      });
      this.putPreviewCache(cacheKey, {
        result: synth,
        textHash,
        createdAt: Date.now(),
      });
    }

    const uploadsDir = path.resolve(process.cwd(), 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });

    const safeSlug = input.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'voiceover';
    const fileName = `${safeSlug}${synth.extension}`;
    const storedName = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${fileName}`;
    const targetPath = path.join(uploadsDir, storedName);
    fs.writeFileSync(targetPath, synth.buffer);

    const sha256Hash = crypto.createHash('sha256').update(synth.buffer).digest('hex');
    const url = `${origin.protocol}://${origin.host}/v1/media/files/${encodeURIComponent(storedName)}`;
    const storageKey = `studios/${tenantId}/audios/${storedName}`;
    const durationSeconds = Math.max(1, Math.round(synth.durationMs / 1000));

    const asset = await this.mediaService.createMedia(
      tenantId,
      {
        title: input.title,
        folderId,
        description: input.description,
        mediaType: MediaType.AUDIO,
        fileName,
        fileSize: synth.buffer.length,
        mimeType: synth.mimeType,
        storageKey,
        url,
        sha256Hash,
        durationSeconds,
        sourceKind: 'TTS_GENERATED',
        ttsConfig: {
          provider: synth.provider,
          language: input.language,
          voiceId: input.voiceId,
          speed: input.speed,
          text: input.text.trim(),
          textHash,
          durationMs: synth.durationMs,
        },
        metadata: {
          durationMs: synth.durationMs,
          generatedByTts: true,
        },
      },
      userId
    );

    return { asset, reusedExisting: false };
  }
}
