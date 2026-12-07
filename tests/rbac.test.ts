import test from 'node:test';
import assert from 'node:assert/strict';
import { can } from '../src/lib/rbac';

test('owners retain full business administration', () => {
  assert.equal(can('OWNER', 'settings:manage'), true);
  assert.equal(can('OWNER', 'team:manage'), true);
  assert.equal(can('OWNER', 'gst:file'), true);
});

test('external accountants can work on assigned books without owner administration', () => {
  assert.equal(can('ACCOUNTANT', 'console:access'), true);
  assert.equal(can('ACCOUNTANT', 'accounting:view'), true);
  assert.equal(can('ACCOUNTANT', 'journal:create'), true);
  assert.equal(can('ACCOUNTANT', 'gst:file'), true);
  assert.equal(can('ACCOUNTANT', 'team:manage'), false);
  assert.equal(can('ACCOUNTANT', 'settings:manage'), false);
  assert.equal(can('ACCOUNTANT', 'invoice:delete'), false);
  assert.equal(can('ACCOUNTANT', 'purchase:delete'), false);
});

test('unknown roles fail closed', () => {
  assert.equal(can('UNKNOWN_ROLE', 'invoice:view'), false);
  assert.equal(can(null, 'invoice:view'), false);
});
