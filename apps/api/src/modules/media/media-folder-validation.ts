import {BadRequestException,NotFoundException} from '@nestjs/common';
import {prisma} from '@yogaos/database';

// Creation and movement use the same tenant-owned MediaFolder relationships.
export async function validateAssetFolder(tenantId:string,folderId:string|null|undefined,kind:'ELEMENTS'|'IMAGE'|'VIDEO'|'AUDIO'|'DOCUMENT'){
 if(!folderId)return null;
 const folder=await prisma.mediaFolder.findFirst({where:{id:folderId,tenantId}});
 if(!folder)throw new NotFoundException('Library folder not found');
 const valid=kind==='ELEMENTS'?folder.category==='ELEMENTS':kind==='AUDIO'?['VOICEOVERS','SUPPORTING_AUDIO'].includes(folder.category):['IMAGE','VIDEO'].includes(kind)&&folder.category==='VISUALS';
 if(!valid)throw new BadRequestException('Asset type does not belong in this folder');
 return folder.id;
}
