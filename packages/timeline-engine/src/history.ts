import { normalizeTimeline } from './editor.js';
import type { TimelineDocumentV2 } from './schemas.js';

export type TimelineHistory = { present: TimelineDocumentV2; past: TimelineDocumentV2[]; future: TimelineDocumentV2[] };
export function recordTimelineEdit(history:TimelineHistory,next:TimelineDocumentV2):TimelineHistory {
  const present=normalizeTimeline(next);
  if(JSON.stringify(present)===JSON.stringify(history.present))return history;
  return {present,past:[...history.past.slice(-49),history.present],future:[]};
}
export function undoTimelineEdit(history:TimelineHistory):TimelineHistory {
  const previous=history.past.at(-1);
  return previous?{present:previous,past:history.past.slice(0,-1),future:[history.present,...history.future]}:history;
}
export function redoTimelineEdit(history:TimelineHistory):TimelineHistory {
  const next=history.future[0];
  return next?{present:next,past:[...history.past,history.present],future:history.future.slice(1)}:history;
}
