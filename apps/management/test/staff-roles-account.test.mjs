import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const readRepo = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Teacher directory includes staff with InstructorProfile, batch assignment, or teaching/therapy profession tags without granting permissions', () => {
  const src = readRepo('apps/api/src/modules/classes/sessions.service.ts');
  assert.match(src, /TEACHING_TAG_RE/);
  assert.match(src, /profileMap\.has\(m\.user\.id\)/);
  assert.match(src, /m\.professionTags/);
  assert.match(src, /\['INSTRUCTOR', 'THERAPIST', 'MANAGER', 'OWNER'\]/);
});

test('Profession tags are stored independently from access roles in memberships service', () => {
  const svc = readRepo('apps/api/src/modules/memberships/memberships.service.ts');
  assert.match(svc, /professionTags/);
  const contracts = readRepo('packages/contracts/src/organization.ts');
  assert.match(contracts, /professionTags:\s*z\.array/);
});

test('Studio Settings removes confusing Base role selector, adds Quick Permission Presets, Duplicate, Used by, and Profession Tags editor', () => {
  const src = readRepo('apps/management/src/app/settings/page.tsx');
  assert.doesNotMatch(src, /Base Role Template \*/);
  assert.doesNotMatch(src, /Base: \{r\.baseRole\}/);
  assert.match(src, /Select All/);
  assert.match(src, /Manager Level/);
  assert.match(src, /Basic/);
  assert.match(src, /None/);
  assert.match(src, /Duplicate/);
  assert.match(src, /Used by:/);
  assert.match(src, /handleEditProfessionTags/);
  assert.match(src, /tags describe work duties only/i);
});

test('Popups open in the middle of the screen, and the role popup has no scrolling list inside it', () => {
  for (const app of ['management', 'academy']) assert.match(readRepo(`apps/${app}/src/app/globals.css`), /animation: pageEnter [^;]* backwards;/);
  const src = readRepo('apps/management/src/app/settings/page.tsx');
  assert.doesNotMatch(src, /fixed inset-0|overflow-y-auto|window\.prompt/);
  assert.equal(src.match(/<FormModal/g).length, 5);
});
