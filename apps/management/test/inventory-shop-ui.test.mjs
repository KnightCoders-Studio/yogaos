import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canOpenStaffPath, staffAccess } from '../src/lib/staff-access.ts';

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const member = (role, permissions, allBranches = true) => ({ role, allBranches, effectivePermissions: permissions });

test('Inventory & Shop has its own menu entry and left Institute Management', () => {
  assert.match(read('components/nav-header.tsx'), /\['Inventory & Shop', '\/inventory'/);
  const institute = read('app/institute/page.tsx');
  assert.doesNotMatch(institute, /InventoryWorkspace/);
  assert.match(institute, /\/inventory\?tab=stock/);
});

test('Inventory & Shop opens only for people who manage products or record payments', () => {
  const open = (role, permissions, allBranches) => canOpenStaffPath(role, staffAccess(member(role, permissions, allBranches)), '/inventory');
  assert.equal(open('OWNER', []), true);
  assert.equal(open('MANAGER', ['institute:store_manage']), true);
  assert.equal(open('ACCOUNTANT', ['billing:record_payment']), true);
  assert.equal(open('MANAGER', []), false);
  assert.equal(open('MANAGER', ['institute:store_manage'], false), false);
  assert.equal(open('RECEPTIONIST', ['billing:record_payment']), false);
});
