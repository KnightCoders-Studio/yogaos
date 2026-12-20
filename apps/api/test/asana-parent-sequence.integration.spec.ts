import {expect,it} from 'vitest';
import {prisma} from '@yogaos/database';
import {getEnv} from '@yogaos/config';
import {PracticeActivityListQuerySchema} from '@yogaos/contracts';
import {normalizeTimeline,importAsanaTimeline,moveAsanaGroup,getAsanaTimelineBlocks} from '@yogaos/timeline-engine';
import {PracticeActivitiesService} from '../src/modules/practice-activities/practice-activities.service.js';
import {SequencesV2Service} from '../src/modules/sequences/sequences-v2.service.js';

it('loads canonical Asana folder contents and saves, moves, reloads and duplicates the parent hierarchy',async()=>{
 const url=new URL(getEnv().DATABASE_URL);expect(url.port).toBe(String(getEnv().POSTGRES_PORT));expect(url.pathname).toBe('/yogaos_dev');expect(['localhost','127.0.0.1']).toContain(url.hostname);
 const member=await prisma.organizationMember.findFirst({select:{tenantId:true,userId:true}});expect(member).toBeTruthy();const {tenantId,userId}=member!;
 const folders:string[]=[];const sequences:string[]=[];let asanaId:string|undefined;
 try{
  const asanaFolder=await prisma.studioFolder.create({data:{tenantId,kind:'ASANA',name:'QA Asana parent'}});folders.push(asanaFolder.id);
  const sequenceFolder=await prisma.studioFolder.create({data:{tenantId,kind:'SEQUENCE',name:'QA Asana target'}});folders.push(sequenceFolder.id);
  const groupId=crypto.randomUUID();const assetId=crypto.randomUUID();
  const source=normalizeTimeline({schemaVersion:2,groups:[{id:groupId,title:'Source group'}],items:[{id:crypto.randomUUID(),groupId,type:'VISUAL',track:'visuals',startMs:0,durationMs:5000,config:{title:'Pose',mediaType:'IMAGE',mediaAssetId:assetId}},{id:crypto.randomUUID(),groupId,type:'TIMER',track:'elements',startMs:1000,durationMs:3000,config:{title:'Hold',durationMs:3000}}],totalDurationMs:0});
  const activities=new PracticeActivitiesService();const library=await activities.create(tenantId,userId,{title:'QA Saved Asana',folderId:asanaFolder.id,category:'CUSTOM',tags:[],timeline:source});asanaId=library.id;
  const rows=await activities.list(tenantId,PracticeActivityListQuerySchema.parse({folderId:asanaFolder.id}));expect(rows.items.some((row:any)=>row.id===library.id)).toBe(true);
  const unfiled=await activities.list(tenantId,PracticeActivityListQuerySchema.parse({unfiledOnly:true}));expect(unfiled.items.some((row:any)=>row.id===library.id)).toBe(false);
  await expect(activities.list('00000000-0000-4000-8000-000000000000',PracticeActivityListQuerySchema.parse({folderId:asanaFolder.id}))).rejects.toThrow('folder');
  await expect(activities.list(tenantId,PracticeActivityListQuerySchema.parse({folderId:sequenceFolder.id}))).rejects.toThrow('folder');
  const saved=await activities.get(tenantId,library.id);const imported=importAsanaTimeline(normalizeTimeline({schemaVersion:2,groups:[],items:[],totalDurationMs:0}),{id:saved.id,title:saved.title,timeline:saved.timeline as any},5000);
  const service=new SequencesV2Service();const input={title:'QA Parent Sequence',folderId:sequenceFolder.id,timeline:imported};const sequence=(await service.create(tenantId,userId,input)).data;sequences.push(sequence.id);
  const first=(await service.get(tenantId,sequence.id)).data;const parent=getAsanaTimelineBlocks(first.timelineDraft as any)[0];expect(parent.memberIds).toHaveLength(2);expect(parent.startMs).toBe(5000);
  const moved=moveAsanaGroup(first.timelineDraft as any,parent.id,4000);await service.update(tenantId,sequence.id,{...input,timeline:moved});
  const reloaded=(await service.get(tenantId,sequence.id)).data;expect(reloaded.folderId).toBe(sequenceFolder.id);expect(getAsanaTimelineBlocks(reloaded.timelineDraft as any)[0].startMs).toBe(9000);expect((reloaded.timelineDraft as any).items.map((i:any)=>i.startMs)).toEqual([9000,10000]);
  const copy=(await service.duplicate(tenantId,userId,sequence.id)).data;sequences.push(copy.id);const copyParent=getAsanaTimelineBlocks(copy.timelineDraft as any)[0];expect(copyParent.memberIds).toHaveLength(2);expect(copyParent.id).not.toBe(parent.id);expect(copyParent.sourceActivityId).toBe(library.id);
  expect((copy.timelineDraft as any).items[0].config.mediaAssetId).toBe(assetId);
  expect((await activities.get(tenantId,library.id)).timeline).toEqual(source);
 }finally{
  for(const id of sequences)await prisma.sequence.delete({where:{id}});
  if(asanaId)await prisma.practiceActivity.delete({where:{id:asanaId}});
  for(const id of folders.reverse())await prisma.studioFolder.delete({where:{id}});
 }
},20000);
