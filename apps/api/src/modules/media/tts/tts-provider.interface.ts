import { TtsLanguage, TtsVoiceOption } from '@yogaos/contracts';

export interface TtsSynthesisRequest {
  text: string;
  language: TtsLanguage;
  voiceId: string;
  speed: number;
}

export interface TtsSynthesisResult {
  buffer: Buffer;
  mimeType: 'audio/mpeg' | 'audio/wav';
  extension: '.mp3' | '.wav';
  durationMs: number;
  provider: string;
}

export interface TtsProvider {
  readonly providerId: string;
  listVoices(): TtsVoiceOption[];
  synthesize(request: TtsSynthesisRequest): Promise<TtsSynthesisResult>;
}
