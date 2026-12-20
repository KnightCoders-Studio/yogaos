import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { mediaAsset } = vi.hoisted(() => ({ mediaAsset: { findFirst: vi.fn() } }));
vi.mock('@yogaos/database', () => ({ prisma: { mediaAsset }, MediaSourceKind: { TTS_GENERATED: 'TTS_GENERATED' }, MediaType: { AUDIO: 'AUDIO' } }));
import { TtsService } from './tts.service.js';
const voice={id:'af_bella',label:'Bella',language:'en-us',gender:'FEMALE' as const,provider:'kokoro-onnx',license:'Apache-2.0'};
describe('functional cue Kokoro preparation',()=>{
 let originalCwd:string;let tempDir:string;let synthesize:ReturnType<typeof vi.fn>;let createMedia:ReturnType<typeof vi.fn>;let service:TtsService;let mediaCount=0;
 beforeEach(()=>{originalCwd=process.cwd();tempDir=mkdtempSync(join(tmpdir(),'yogaos-functional-tts-'));process.chdir(tempDir);mediaCount=0;mediaAsset.findFirst.mockResolvedValue(null);synthesize=vi.fn().mockResolvedValue({buffer:Buffer.from('wav audio'),mimeType:'audio/wav',extension:'.wav',durationMs:850,provider:'kokoro-onnx'});createMedia=vi.fn(async(_tenant:string,data:any)=>({id:'asset-'+(++mediaCount),...data}));service=new TtsService({providerId:'kokoro-onnx',listVoices:()=>[voice],synthesize} as any,{createMedia} as any)});
 afterEach(()=>{process.chdir(originalCwd);rmSync(tempDir,{recursive:true,force:true})});
 it('validates Kokoro voice and persists generated timer and repetition cue assets',async()=>{
  const timer=await service.saveGeneratedAudio('tenant',{title:'Cue: 5',text:'5',language:'en-us',voiceId:'af_bella',speed:1},'user',{protocol:'http',host:'api.test'});
  const inhale=await service.saveGeneratedAudio('tenant',{title:'Cue: Inhale',text:'Inhale',language:'en-us',voiceId:'af_bella',speed:1},'user',{protocol:'http',host:'api.test'});
  const exhale=await service.saveGeneratedAudio('tenant',{title:'Cue: Exhale',text:'Exhale',language:'en-us',voiceId:'af_bella',speed:1},'user',{protocol:'http',host:'api.test'});
  expect(synthesize).toHaveBeenCalledTimes(3);expect(synthesize).toHaveBeenCalledWith({text:'5',language:'en-us',voiceId:'af_bella',speed:1});
  expect(timer.asset.ttsConfig).toMatchObject({provider:'kokoro-onnx',language:'en-us',voiceId:'af_bella',text:'5'});
  expect(inhale.asset.url).toContain('/v1/media/files/');expect(exhale.asset.ttsConfig).toMatchObject({text:'Exhale'});
  expect(createMedia.mock.calls.map(call=>call[1].sourceKind)).toEqual(['TTS_GENERATED','TTS_GENERATED','TTS_GENERATED']);
 });
 it('rejects a voice that is unavailable for the selected language',async()=>{
  await expect(service.saveGeneratedAudio('tenant',{title:'Cue',text:'5',language:'en-gb',voiceId:'af_bella',speed:1},'user',{protocol:'http',host:'api.test'})).rejects.toThrow('not available');
  expect(synthesize).not.toHaveBeenCalled();
 });
});
