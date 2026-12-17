import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmStudioDelete} from '../src/lib/studio-item-actions.ts';
import {folderBreadcrumb} from '../src/lib/media-library-folders.ts';

test('delete cancellation never calls the mutation; confirmation deletes only the selected closure',async()=>{
 const deleted=[];
 assert.equal(await confirmStudioDelete('Selected sequence',async()=>{deleted.push('selected-id')},()=>false),false);
 assert.deepEqual(deleted,[]);
 await confirmStudioDelete('Selected Asana',async()=>{deleted.push('selected-id')},message=>{assert.match(message,/Selected Asana/);return true});
 assert.deepEqual(deleted,['selected-id']);
 await assert.rejects(()=>confirmStudioDelete('Selected',async()=>{throw new Error('Denied')},()=>true),/Denied/);
});
test('canonical media breadcrumbs support nested folders, root and stale or cyclic navigation',()=>{
 const folders=[{id:'root',parentId:null,name:'Visuals'},{id:'child',parentId:'root',name:'Images'}];
 assert.deepEqual(folderBreadcrumb(folders,'child').map(f=>f.name),['Visuals','Images']);
 assert.deepEqual(folderBreadcrumb(folders,null),[]);
 assert.deepEqual(folderBreadcrumb(folders,'deleted'),[]);
 assert.equal(folderBreadcrumb([{id:'one',parentId:'two'},{id:'two',parentId:'one'}],'one').length,2);
});
