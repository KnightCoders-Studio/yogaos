import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { prisma } from '@yogaos/database';
import { normalizeTimeline, serializeTimeline } from '@yogaos/timeline-engine';

@Injectable()
export class SequencesV2Service {
  private db = (prisma as any).sequence;
  async list(tenantId:string,search:string,folderId?:string){
    return {success:true,data:await this.db.findMany({where:{tenantId,deletedAt:null,builderVersion:2,...(folderId?{folderId}:{}),...(search?{OR:[{title:{contains:search,mode:'insensitive'}},{description:{contains:search,mode:'insensitive'}}]}:{})},orderBy:{updatedAt:'desc'}})};
  }
  async get(tenantId:string,id:string){
    const row=await this.db.findFirst({where:{id,tenantId,deletedAt:null,builderVersion:2},include:{versions:{orderBy:{versionNumber:'desc'}}}});
    if(!row)throw new NotFoundException('V2 sequence not found');
    return {success:true,data:row};
  }
  private async requireSequenceFolder(tenantId:string,folderId?:string){
    if(!folderId)throw new BadRequestException('A project folder is required for every sequence');
    const folder=await (prisma as any).studioFolder.findFirst({where:{id:folderId,tenantId,kind:'SEQUENCE'}});
    if(!folder)throw new BadRequestException('Choose a project folder that belongs to this studio');
  }
  async create(tenantId:string,userId:string,body:any){
    await this.requireSequenceFolder(tenantId,body.folderId);
    const timeline=normalizeTimeline(body.timeline);
    const row=await this.db.create({data:{tenantId,creatorUserId:userId,folderId:body.folderId,title:body.title,description:body.description??null,builderVersion:2,activeVersion:0,timelineDraft:JSON.parse(serializeTimeline(timeline)),estimatedTotalDurationSecs:Math.ceil(timeline.totalDurationMs/1000),status:'DRAFT'}});
    return {success:true,data:row};
  }
  async update(tenantId:string,id:string,body:any){
    await this.get(tenantId,id);await this.requireSequenceFolder(tenantId,body.folderId);
    const timeline=normalizeTimeline(body.timeline);
    return {success:true,data:await this.db.update({where:{id},data:{folderId:body.folderId,title:body.title,description:body.description??null,timelineDraft:JSON.parse(serializeTimeline(timeline)),estimatedTotalDurationSecs:Math.ceil(timeline.totalDurationMs/1000)}})};
  }
  async duplicate(tenantId:string,userId:string,id:string){
    const source=(await this.get(tenantId,id)).data;const timeline=JSON.parse(JSON.stringify(source.timelineDraft));
    const itemIds=new Map(timeline.items.map((item:any)=>[item.id,crypto.randomUUID()]));const groupIds=new Map(timeline.groups.map((group:any)=>[group.id,crypto.randomUUID()]));
    const copy={...timeline,groups:timeline.groups.map((group:any)=>({...group,id:groupIds.get(group.id),...(group.parentGroupId?{parentGroupId:groupIds.get(group.parentGroupId)??null}:{})})),items:timeline.items.map((item:any)=>({...item,id:itemIds.get(item.id),groupId:item.groupId?groupIds.get(item.groupId)??null:null}))};
    return this.create(tenantId,userId,{title:`${source.title} (Copy)`,description:source.description,folderId:source.folderId,timeline:copy});
  }
  async archive(tenantId:string,id:string){
    await this.get(tenantId,id);
    await prisma.$transaction(async tx=>{
      const versions=await tx.sequenceVersion.findMany({where:{sequenceId:id,tenantId},select:{id:true}});
      if (versions.length) {
        const versionIds = versions.map(version => version.id);
        await tx.classBatch.updateMany({where:{tenantId,defaultSequenceVersionId:{in:versionIds}},data:{defaultSequenceVersionId:null}});
        await tx.batchWeeklySlot.updateMany({where:{tenantId,defaultSequenceVersionId:{in:versionIds}},data:{defaultSequenceVersionId:null}});
      }
      await tx.sequenceVersion.updateMany({where:{sequenceId:id,tenantId},data:{status:'ARCHIVED'}});
      await tx.sequence.updateMany({where:{id,tenantId,builderVersion:2,deletedAt:null},data:{status:'ARCHIVED',deletedAt:new Date()}});
    });
    return {success:true,archived:true};
  }
  async publish(tenantId:string,id:string){
    const source=(await this.get(tenantId,id)).data;
    const version=await (prisma as any).sequenceVersion.create({data:{tenantId,sequenceId:id,versionNumber:source.activeVersion+1,status:'PUBLISHED',publishedAt:new Date(),totalEstimatedDurationSecs:source.estimatedTotalDurationSecs,timelineSnapshot:JSON.parse(JSON.stringify(source.timelineDraft)),builderVersion:2}});
    await this.db.update({where:{id},data:{activeVersion:version.versionNumber,status:'PUBLISHED'}});
    return {success:true,data:version};
  }
}
