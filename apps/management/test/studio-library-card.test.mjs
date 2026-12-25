import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
const require=createRequire(import.meta.url);
const {Module}=require('node:module');
const ts=require('typescript');
const React=require('react');
const icons=await import('lucide-react');
const {renderToStaticMarkup}=require('react-dom/server');
const filename=fileURLToPath(new URL('../src/components/studio-library-card.tsx',import.meta.url));
const compiled=ts.transpileModule(readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText;
const loaded=new Module(filename);loaded.filename=filename;loaded.paths=Module._nodeModulePaths(dirname(filename));
const load=loaded.require.bind(loaded);loaded.require=id=>id==='lucide-react'?icons:id==='../lib/studio-item-actions'?require('../src/lib/studio-item-actions.ts'):id==='./sequence-batch-assignment'?{SequenceBatchAssignment:()=>null}:load(id);loaded._compile(compiled,filename);
const {StudioLibraryCard}=loaded.exports;
function loadComponent(relative){
 const file=fileURLToPath(new URL(relative,import.meta.url));const mod=new Module(file);mod.filename=file;mod.paths=Module._nodeModulePaths(dirname(file));const fallback=mod.require.bind(mod);mod.require=id=>id==='lucide-react'?icons:fallback(id);
 mod._compile(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText,file);return mod.exports;
}
test('library exposes four named tabs with asanas first, with Asanas hidden where imports are disabled',()=>{
 const {StudioLibraryTabs}=loadComponent('../src/components/studio-library-tabs.tsx');
 const html=renderToStaticMarkup(React.createElement(StudioLibraryTabs,{value:'ASANAS',allowAsanas:true,onChange:()=>{}}));
 assert.equal((html.match(/role="tab"/g)??[]).length,4);
 for(const label of ['Elements / Tools','Visuals','Voiceovers','Asanas'])assert.ok(html.includes(`aria-label="${label}"`));
 for(const word of ['Asanas','Pictures','Voice','Timers'])assert.ok(html.includes(`>${word}<`));assert.ok(html.indexOf('>Asanas<')<html.indexOf('>Pictures<'));
 const disabled=renderToStaticMarkup(React.createElement(StudioLibraryTabs,{value:'ELEMENTS',allowAsanas:false,onChange:()=>{}}));assert.equal((disabled.match(/role="tab"/g)??[]).length,3);assert.doesNotMatch(disabled,/aria-label="Asanas"/);
});
test('Asana parent track exposes one drag handle for linked children and respects child locks',()=>{
 const {AsanaTimelineTrack}=loadComponent('../src/components/asana-timeline-track.tsx');
 const block={id:'parent',title:'Sun Salutation',sourceActivityId:'source',startMs:5000,durationMs:6000,memberIds:['a','b'],locked:false};
 const props={blocks:[block],lanes:new Map([['parent',{lane:0,laneCount:1}]]),zoom:60,selected:[],onSelect:()=>{},onDrag:()=>{},onDrop:()=>{}};
 const html=renderToStaticMarkup(React.createElement(AsanaTimelineTrack,props));assert.match(html,/Asana parent track/);assert.match(html,/Move Asana Sun Salutation with all its items/);assert.match(html,/2 items/);assert.match(html,/top:300px/);
 const across=renderToStaticMarkup(React.createElement(AsanaTimelineTrack,{...props,orientation:'horizontal'}));assert.match(across,/left:300px;width:358px/);assert.doesNotMatch(across,/top:300px/);
 const locked=renderToStaticMarkup(React.createElement(AsanaTimelineTrack,{...props,blocks:[{...block,locked:true}]}));assert.match(locked,/disabled=""/);assert.match(locked,/Unlock child items/);
});
const menuFilename=fileURLToPath(new URL('../src/components/media-library/AddElementAssetMenu.tsx',import.meta.url));
const menuModule=new Module(menuFilename);menuModule.filename=menuFilename;menuModule.paths=Module._nodeModulePaths(dirname(menuFilename));
const loadMenu=menuModule.require.bind(menuModule);menuModule.require=id=>id==='lucide-react'?icons:loadMenu(id);
menuModule._compile(ts.transpileModule(readFileSync(menuFilename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText,menuFilename);
test('functional library shows one Add Asset dropdown instead of four permanent create buttons',()=>{
 const html=renderToStaticMarkup(React.createElement(menuModule.exports.AddElementAssetMenu,{onCreate:()=>{}}));
 assert.match(html,/Add Asset/);assert.match(html,/aria-haspopup="menu"/);assert.match(html,/aria-expanded="false"/);
 assert.equal((html.match(/<button /g)??[]).length,1);assert.doesNotMatch(html,/role="menuitem"/);
});
test('counter inspector displays the entire generated spoken script',()=>{
 const filename=fileURLToPath(new URL('../src/components/spoken-functional-inspector.tsx',import.meta.url));
 const mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(dirname(filename));
 mod._compile(ts.transpileModule(readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText,filename);
 const {TimerElementConfigSchema}=require('@yogaos/timeline-engine');
 const config=TimerElementConfigSchema.parse({title:'Counter',mode:'COUNT_UP',durationMs:5000,spokenCuesEnabled:true});
 const html=renderToStaticMarkup(React.createElement(mod.exports.SpokenFunctionalInspector,{item:{id:'counter',type:'TIMER',config},token:null,tenantId:null,voices:[],assets:[],onChange:()=>{},onAssetSaved:()=>{}}));
 assert.match(html,/aria-label="Counting script"/);assert.match(html,/one, two, three, four, five/);assert.match(html,/Generate Counting Voice/);
 assert.doesNotMatch(html,/Last countdown numbers/);
});
for(const [kind,href] of [['Sequence','/sequences-v2/sequence-id'],['Asana','/asana-library/timeline/asana-id']])test(`${kind} card exposes editor links, timeline metadata, and ordered menu/play controls`,()=>{
 const html=renderToStaticMarkup(React.createElement(StudioLibraryCard,{title:`Test ${kind}`,description:'Saved composition',durationMs:65000,status:kind,itemCount:3,href,folderId:'folder',folders:[],onMove:async()=>{},onDuplicate:async()=>{},onPlay:()=>{}}));
 assert.equal((html.match(new RegExp(`href="${href}"`,'g'))??[]).length,2);
 assert.match(html,/1:05/);assert.match(html,/3 items/);
 assert.ok(html.indexOf('>Edit<')<html.indexOf('aria-haspopup="menu"'));
 assert.ok(html.indexOf('aria-haspopup="menu"')<html.indexOf('>Play<'));
 assert.doesNotMatch(html,/>Duplicate<|>Move to folder</);
});
