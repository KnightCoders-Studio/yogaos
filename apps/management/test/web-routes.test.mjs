import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'../src/app');
test('Portal route boundaries',()=>{
assert.ok(fs.existsSync(path.join(root,"login/page.tsx")));
assert.ok(fs.existsSync(path.join(root,"superadmin/page.tsx")));
assert.ok(!fs.existsSync(path.join(root,"register/page.tsx")),"only the superadmin opens studios");
assert.ok(fs.existsSync(path.join(root,"forgot-password/page.tsx")));
assert.ok(fs.existsSync(path.join(root,"reset-password/page.tsx")));
assert.ok(fs.existsSync(path.join(root,"dashboard/page.tsx")));
assert.ok(fs.existsSync(path.join(root,"institute/page.tsx")));
assert.ok(fs.existsSync(path.join(root,"admissions/page.tsx")));
assert.ok(fs.existsSync(path.join(root,"students/page.tsx")));
assert.ok(fs.existsSync(path.join(root,"teachers/page.tsx")));
assert.ok(fs.existsSync(path.join(root,"settings/page.tsx")));
assert.ok(!fs.existsSync(path.join(root,"portal/page.tsx")));
assert.ok(!fs.existsSync(path.join(root,"academy/page.tsx")));
assert.ok(fs.existsSync(path.join(root,"teaching/page.tsx")));
assert.ok(fs.existsSync(path.join(root,"instructor/page.tsx")));
for(const route of ["student","training","careers","applications","join","site"])assert.ok(!fs.existsSync(path.join(root,route)));
});
test('Studio V3 canonical routes exist and obsolete V1/rejected routes are deleted',()=>{
 const management=path.resolve(import.meta.dirname,'../src');
 const read=(file)=>fs.readFileSync(path.join(management,file),'utf8');
 assert.match(read('app/asana-library/page.tsx'),/AsanaTimelineLibrary/);
 assert.ok(fs.existsSync(path.join(management,'app/sequences-v2/page.tsx')));
 assert.ok(fs.existsSync(path.join(management,'app/media-library/page.tsx')));
 assert.ok(fs.existsSync(path.join(management,'app/conductor-v2/[id]/page.tsx')));
 for(const removed of ['timeline-editor','asana-library/[id]','sequences','practice-activities','conductor','memberships','accept-invite']){
  assert.ok(!fs.existsSync(path.join(root,removed)),`Obsolete route ${removed} should be removed`);
 }
});
