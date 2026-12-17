export type LibraryCategory='VISUALS'|'VOICEOVERS'|'ELEMENTS'|'SUPPORTING_AUDIO';
export function folderBreadcrumb<T extends {id:string;parentId?:string|null}>(folders:T[],id:string|null){
 const result:T[]=[];const seen=new Set<string>();let current=folders.find(f=>f.id===id);
 while(current&&!seen.has(current.id)){seen.add(current.id);result.unshift(current);current=folders.find(f=>f.id===current?.parentId)}return result;
}
