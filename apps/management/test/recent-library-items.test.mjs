import test from 'node:test';
import assert from 'node:assert/strict';
import {recentLibraryKey,parseRecentLibraryIds,rememberLibraryId,loadRecentLibraryItems} from '../src/lib/recent-library-items.ts';
test('recent history is isolated by user, studio and category',()=>{
 const key=recentLibraryKey('user','studio','VISUALS');
 assert.notEqual(key,recentLibraryKey('other','studio','VISUALS'));
 assert.notEqual(key,recentLibraryKey('user','other','VISUALS'));
 assert.notEqual(key,recentLibraryKey('user','studio','ELEMENTS'));
});
test('reopening moves an asset to the front without duplicates and caps history',()=>{
 assert.deepEqual(rememberLibraryId(['a','b','c'],'b'),['b','a','c']);
 assert.equal(rememberLibraryId(Array.from({length:12},(_,i)=>String(i)),'new').length,12);
 assert.deepEqual(parseRecentLibraryIds(JSON.stringify(rememberLibraryId(['a','b'],'b'))),['b','a']);
});
test('corrupt or stale stored history is handled safely',()=>{
 assert.deepEqual(parseRecentLibraryIds('bad json'),[]);
 assert.deepEqual(parseRecentLibraryIds('{}'),[]);
 assert.deepEqual(parseRecentLibraryIds('["a",null,3,"a","b",""]'),['a','b']);
});
test('recent cards use current API records in history order and skip removed, archived and inaccessible items',async()=>{
 const rows=await loadRecentLibraryItems(['new','deleted','archived','forbidden','old'],async id=>{
  if(id==='deleted'||id==='forbidden')throw Object.assign(new Error(),{status:id==='deleted'?404:403});
  if(id==='archived')return {id,isArchived:true};
  return {data:{id,title:`Current ${id}`,folderId:'current-folder'}};
 });
 assert.deepEqual(rows.map(row=>row.id),['new','old']);
 assert.equal(rows[0].title,'Current new');assert.equal(rows[0].folderId,'current-folder');
 await assert.rejects(()=>loadRecentLibraryItems(['network'],async()=>{throw new Error('Offline')}),/Offline/);
});
