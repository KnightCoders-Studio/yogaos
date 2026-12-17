import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {getApiClient}=createRequire(import.meta.url)('../dist/index.js');
test('Sequence list retains rows after HTTP envelope normalization and scopes folder query',async()=>{
 const original=globalThis.fetch;
 const rows=[{id:'sequence',folderId:'folder',timelineDraft:{items:[{id:'item'}]}}];
 try{
  for(const response of [{success:true,data:rows},{data:{success:true,data:rows}}]){
   globalThis.fetch=async url=>{
    const parsed=new URL(url);assert.equal(parsed.searchParams.get('folderId'),'folder');
    assert.equal(parsed.searchParams.get('search'),'Flow');
    return {ok:true,json:async()=>response};
   };
   const result=await getApiClient().getSequencesV2('Flow','folder');
   assert.deepEqual(result.data.filter(row=>row.folderId==='folder'),rows);
  }
 }finally{globalThis.fetch=original}
});
test('V2 card deletion uses its own selected-item endpoint',async()=>{
 const original=globalThis.fetch;
 try{
  globalThis.fetch=async(url,options)=>{assert.equal(new URL(url).pathname.endsWith('/sequences-v2/selected-sequence'),true);assert.equal(options.method,'DELETE');return {ok:true,json:async()=>({success:true,archived:true})}};
  await getApiClient().archiveSequenceV2('selected-sequence');
 }finally{globalThis.fetch=original}
});
