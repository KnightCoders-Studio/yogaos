import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../src/${rel}`, import.meta.url), 'utf8');

test('syllabus and sequences list only teaching files; shop and website keep their own photos', () => {
  assert.match(read('components/yttc-syllabus-panel.tsx'), /<LessonFilePicker/);
  assert.match(read('components/lesson-file-picker.tsx'), /getMediaAssets\(\{ purpose: 'TEACHING'/);
  assert.match(read('components/timeline-insert-library.tsx'), /purpose:folderId\?undefined:'TEACHING'/);
  assert.match(read('components/inventory-workspace.tsx'), /<PhotoPicker purpose="PRODUCT"/);
  assert.match(read('app/website/page.tsx'), /<PhotoPicker purpose="WEBSITE"/);
});
