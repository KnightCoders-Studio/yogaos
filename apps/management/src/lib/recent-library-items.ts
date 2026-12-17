export const RECENT_LIBRARY_LIMIT=12;
export function recentLibraryKey(userId:string,tenantId:string,category:string){return `yogaos:recent-library:v1:${userId}:${tenantId}:${category}`}
export function parseRecentLibraryIds(value:string|null):string[]{
 try{const ids=JSON.parse(value??'[]');return Array.isArray(ids)?[...new Set(ids.filter((id:unknown):id is string=>typeof id==='string'&&id.length>0))].slice(0,RECENT_LIBRARY_LIMIT):[]}catch{return []}
}
export function rememberLibraryId(ids:string[],id:string){return [id,...ids.filter(existing=>existing!==id)].slice(0,RECENT_LIBRARY_LIMIT)}
// History stores IDs only. Current asset data and permissions always come from the API.
export async function loadRecentLibraryItems(ids:string[],load:(id:string)=>Promise<any>){
 const rows=await Promise.all(ids.map(async id=>{try{const r=await load(id);const row=r.data??r;return row.isArchived||row.deletedAt?null:row}catch(e:any){if(e.status===403||e.status===404)return null;throw e}}));return rows.filter(Boolean);
}
