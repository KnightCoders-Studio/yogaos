import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { MediaFoldersService } from '../src/modules/media/media-folders.service.js';
import { TtsController } from '../src/modules/media/tts/tts.controller.js';

describe('studio library tenant boundaries',()=>{
 it('rejects missing tenant and another tenant’s parent folder',async()=>{
  const svc=new MediaFoldersService();
  await expect(svc.list(null,'VISUALS')).rejects.toThrow(ForbiddenException);
  const find=vi.fn().mockResolvedValue(null);
  (svc as any).db={mediaFolder:{findFirst:find}};
  await expect(svc.create('tenant-a',{category:'VISUALS',name:'Yoga',parentId:'other-id'})).rejects.toThrow(NotFoundException);
  expect(find).toHaveBeenCalledWith({where:{id:'other-id',tenantId:'tenant-a'}});
 });
 it('rejects cross-category moves and folder cycles',async()=>{
  const svc=new MediaFoldersService();
  await expect(svc.moveItem('tenant-a',{kind:'element',itemId:'item',folderId:null,category:'VISUALS'})).rejects.toThrow(BadRequestException);
  const find=vi.fn().mockImplementation(async ({where}:any)=>({id:where.id,tenantId:'tenant-a',category:'VISUALS',parentId:where.id==='child'?'parent':null,name:'Folder'}));
  (svc as any).db={mediaFolder:{findFirst:find}};
  await expect(svc.update('tenant-a','parent',{parentId:'child'})).rejects.toThrow(BadRequestException);
 });
});

describe('functional TTS cue asset reuse',()=>{
 it('saves each distinct cue once and surfaces generation failure',async()=>{
  const save=vi.fn().mockResolvedValueOnce({asset:{id:'asset-a',metadata:{durationMs:750}},reusedExisting:true}).mockRejectedValueOnce(new Error('Backend unavailable'));
  const controller=new TtsController({saveGeneratedAudio:save} as any);
  const user={id:'user',activeTenantId:'tenant-a'} as any;
  const req={protocol:'http',headers:{host:'localhost'}} as any;
  const one=await controller.functionalCues(user,{texts:['Inhale','Inhale'],language:'en-us',voiceId:'af_bella'},req);
  expect(one.data.assets).toEqual([{text:'Inhale',mediaAssetId:'asset-a',durationMs:750,reused:true}]);
  expect(save).toHaveBeenCalledTimes(1);
  await expect(controller.functionalCues(user,{texts:['Exhale'],language:'en-us',voiceId:'af_bella'},req)).rejects.toThrow('Backend unavailable');
 });
});
