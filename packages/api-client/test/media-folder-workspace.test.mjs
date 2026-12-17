import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {getApiClient}=createRequire(import.meta.url)('../dist/index.js');
test('media workspace and editor picker carry canonical category, folder and unfiled queries',async()=>{
 const original=globalThis.fetch;const urls=[];const bodies=[];
 try{
  globalThis.fetch=async(url,options)=>{urls.push(new URL(url));if(options?.body)bodies.push(JSON.parse(options.body));return {ok:true,json:async()=>({data:{items:[]}})}};
  const client=getApiClient();
  await client.getMediaAssets({folderId:'visual-folder',libraryCategory:'VISUALS'});
  await client.getMediaAssets({folderId:'voice-folder',libraryCategory:'VOICEOVERS'});
  await client.getElementTemplates({folderId:'tool-folder'});
  await client.getMediaAssets({unfiledOnly:true,libraryCategory:'SUPPORTING_AUDIO'});
  await client.createMediaAsset({title:'Upload or import',folderId:'visual-folder'});
  await client.saveTtsAudio({title:'Voice',folderId:'voice-folder'});
  await client.createElementTemplate({title:'Timer',folderId:'tool-folder'});
  assert.deepEqual(urls.slice(0,3).map(u=>u.searchParams.get('folderId')),['visual-folder','voice-folder','tool-folder']);
  assert.equal(urls[0].searchParams.get('libraryCategory'),'VISUALS');assert.equal(urls[1].searchParams.get('libraryCategory'),'VOICEOVERS');
  assert.equal(urls[3].searchParams.get('unfiledOnly'),'true');
  assert.deepEqual(bodies.map(b=>b.folderId),['visual-folder','voice-folder','tool-folder']);
 }finally{globalThis.fetch=original}
});
test('Asana picker uses tenant-scoped canonical StudioFolder and saved timeline listing endpoints',async()=>{
 const original=globalThis.fetch;const urls=[];const client=getApiClient();client.setTenantId('selected-studio');
 try{
  globalThis.fetch=async(url,options)=>{urls.push(new URL(url));assert.equal(options.headers.get('X-Tenant-ID'),'selected-studio');return {ok:true,json:async()=>({data:{items:[]}})}};
  await client.getStudioFolders('ASANA');await client.getPracticeActivities({folderId:'asana-folder',page:2,limit:100});
  assert.equal(urls[0].searchParams.get('kind'),'ASANA');assert.ok(urls[0].pathname.endsWith('/studio-folders'));
  assert.ok(urls[1].pathname.endsWith('/practice-activities'));assert.equal(urls[1].searchParams.get('folderId'),'asana-folder');assert.equal(urls[1].searchParams.get('page'),'2');
 }finally{globalThis.fetch=original;client.setTenantId(undefined)}
});
