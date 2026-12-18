import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveOnboardingCompletion } from './onboardingState';

test('a fresh profile stays pending', () => {
  assert.deepEqual(resolveOnboardingCompletion(false, false), {
    completed: false,
    migratedLegacy: false,
  });
});

test('a native completion flag wins without migration', () => {
  assert.deepEqual(resolveOnboardingCompletion(true, false), {
    completed: true,
    migratedLegacy: false,
  });
  assert.deepEqual(resolveOnboardingCompletion(true, true), {
    completed: true,
    migratedLegacy: false,
  });
});

test('an existing localStorage completion flag migrates to completed', () => {
  assert.deepEqual(resolveOnboardingCompletion(false, true), {
    completed: true,
    migratedLegacy: true,
  });
});
