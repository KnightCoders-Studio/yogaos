import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const readRepo = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Owner Website Builder enforces OWNER role, uses shared renderer, Media Library picker, and publish/restore actions', () => {
  const page = readRepo('apps/management/src/app/website/page.tsx');
  assert.match(page, /activeRole === 'OWNER'/);
  assert.match(page, /Owner Access Required/);
  assert.match(page, /StudioWebsiteRenderer/);
  const picker = readRepo('apps/management/src/components/photo-picker.tsx');
  assert.match(page, /<PhotoPicker/);
  assert.match(picker, /getMediaAssets/);
  assert.match(page, /saveWebsiteDraft/);
  assert.match(page, /publishWebsite/);
  assert.match(page, /restoreWebsiteDraft/);
  assert.match(page, /WebsiteHomeEditor/);
  assert.match(page, /uploadMediaFileMultipart/);
  assert.match(page, /Desktop/);
  assert.match(page, /Mobile/);
});

test('Public Website API enforces Owner RBAC, draft/published separation, active Batch V2 reuse, and teacher privacy', () => {
  const ctrl = readRepo('apps/api/src/modules/website/website.controller.ts');
  assert.match(ctrl, /@RequireRoles\('OWNER'\)/);

  const pubCtrl = readRepo('apps/api/src/modules/website/public-website.controller.ts');
  assert.match(pubCtrl, /RateLimitGuard/);
  assert.match(pubCtrl, /@Post\(':slug\/inquiries'\)/);

  const svc = readRepo('apps/api/src/modules/website/website.service.ts');
  assert.match(svc, /status:\s*\{\s*in:\s*\['ACTIVE',\s*'PUBLISHED'\]\s*\}/);
  assert.match(svc, /LeadSource\.WEBSITE/);
  assert.match(svc, /publishedConfig/);
  assert.doesNotMatch(svc, /bankAccountHint|hourlyRate|perSessionRate|monthlySalary/);
});

test('Academy public website routes render published pages and Batch V2 detail view', () => {
  const home = readRepo('apps/academy/src/app/site/[slug]/page.tsx');
  const dyn = readRepo('apps/academy/src/app/site/[slug]/[pageSlug]/page.tsx');
  const detail = readRepo('apps/academy/src/app/site/[slug]/classes/[batchId]/page.tsx');
  const shared = readRepo('packages/ui/src/studio-website-renderer.tsx');

  assert.match(home, /StudioLanding site=\{published\}/);
  assert.match(home, /getPublicWebsite/);
  assert.match(dyn, /PublishedStudioPage/);
  assert.match(detail, /getPublicWebsiteBatch/);
  assert.match(detail, /Pricing Packages/);
  assert.match(detail, /Weekly Schedule/);
  assert.match(shared, /WebsiteInquiryForm/);
  assert.doesNotMatch(shared, /dangerouslySetInnerHTML/);
});

test('Home page builder and public home page share one design; the preview only trusts the management app', () => {
  const root = readRepo('apps/academy/src/app/page.tsx');
  const landing = readRepo('apps/academy/src/components/studio-landing.tsx');
  const preview = readRepo('apps/academy/src/app/website-preview/page.tsx');
  const editor = readRepo('apps/management/src/components/website-home-editor.tsx');
  assert.match(root, /StudioLanding site=\{publishedSite\}/);
  assert.match(landing, /createDefaultWebsiteLanding/);
  assert.match(landing, /if \(preview\) \{ setError/);
  assert.doesNotMatch(landing, /dangerouslySetInnerHTML/);
  assert.match(preview, /event\.origin !== origin/);
  assert.match(preview, /StudioWebsiteConfigSchema\.safeParse/);
  assert.match(preview, /StudioLanding site=\{site\} preview/);
  assert.match(editor, /website-draft/);
});
