import {normalizeTimeline,type TimelineDocumentV2} from '@yogaos/timeline-engine';

export type StudioLibraryKind='SEQUENCE'|'ASANA';
export type LoadedStudioComposition={timeline:TimelineDocumentV2;title:string;status:string};

export function loadStudioComposition(kind:StudioLibraryKind,row:Record<string,unknown>):LoadedStudioComposition{
 const saved=kind==='SEQUENCE'?row.timelineDraft:row.timeline;
 if(!saved||typeof saved!=='object')throw new Error('This item has no saved timeline');
 return {
  timeline:normalizeTimeline(saved as TimelineDocumentV2),
  title:typeof row.title==='string'?row.title:'',
  status:kind==='ASANA'?'Asana':typeof row.status==='string'?row.status:'',
 };
}
