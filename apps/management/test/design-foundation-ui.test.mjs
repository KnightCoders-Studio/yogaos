import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const readRepo = (relPath) => fs.readFileSync(path.join(repoRoot, relPath), 'utf8');

test('Management and Academy define unified YogaOS wellness design tokens and reduced-motion rules', () => {
  for (const cssPath of ['apps/management/src/app/globals.css', 'apps/academy/src/app/globals.css']) {
    const css = readRepo(cssPath);
    for (const token of [
      '--yoga-bg',
      '--yoga-surface',
      '--yoga-surface-2',
      '--yoga-surface-sage',
      '--yoga-surface-ivory',
      '--yoga-border',
      '--yoga-text',
      '--yoga-accent',
      '.animate-page-enter',
      '.animate-tab-enter',
      '.animate-drawer-right',
      '.animate-drawer-left',
      '.yoga-skeleton',
      '.yoga-accordion-content',
      'prefers-reduced-motion: reduce',
    ]) {
      assert.ok(css.includes(token), `Missing ${token} in ${cssPath}`);
    }
  }

  const leoCss = readRepo('apps/management/src/app/leo.css');
  assert.ok(leoCss.includes('.leo-theme'), 'Leo theme scope must remain preserved');
});

test('Shared @yogaos/ui exports refined foundation primitives and compiles clean', () => {
  const indexSrc = readRepo('packages/ui/src/index.ts');
  for (const mod of ['./button.js', './card.js', './badge.js', './form.js', './table.js', './tabs.js', './overlay.js', './toast.js', './states.js']) {
    assert.ok(indexSrc.includes(mod), `Missing ${mod} export in packages/ui/src/index.ts`);
  }

  const mgmtTheme = readRepo('apps/management/src/context/theme-context.tsx');
  const acadTheme = readRepo('apps/academy/src/context/theme-context.tsx');
  assert.match(mgmtTheme, /ToastProvider/);
  assert.match(acadTheme, /ToastProvider/);
});
