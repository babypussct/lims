import '@angular/compiler';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Injector, runInInjectionContext } from '@angular/core';
import { AuthService } from './auth.service';
import { READ_PATH_FLAGS, ReadPathFlagsService, resolveReadPathFlags, type ReadPath } from './read-path-flags.service';

const paths = Object.keys(READ_PATH_FLAGS) as ReadPath[];

function service(uid: string | null) {
  const injector = Injector.create({ providers: [{ provide: AuthService, useValue: { currentUserUid: () => uid } }] });
  return runInInjectionContext(injector, () => new ReadPathFlagsService());
}

test('every new read path is off for missing or malformed configuration', () => {
  for (const config of [null, undefined, {}, { readPathStandardsExport: 'true', readPathDriveCache: 1 }]) {
    assert.ok(Object.values(resolveReadPathFlags(config as any).enabled).every(value => value === false));
  }
  const flags = service('a');
  assert.ok(paths.every(path => !flags.isEnabled(path)));
});

test('each path can be turned on and off without touching the others', () => {
  const flags = service('a');
  for (const path of paths) {
    flags.applySystemConfig({ [READ_PATH_FLAGS[path]]: true });
    assert.deepEqual(paths.filter(item => flags.isEnabled(item)), [path]);
  }
  flags.applySystemConfig({});
  assert.ok(paths.every(path => !flags.isEnabled(path)));
});

test('a canary account can try the paths while everyone else keeps the old reader', () => {
  const config = { readPathCanaryUids: ['a'] };
  const canary = service('a'), other = service('b'), signedOut = service(null);
  for (const flags of [canary, other, signedOut]) flags.applySystemConfig(config);
  assert.equal(canary.isEnabled('driveCache'), true);
  assert.equal(other.isEnabled('driveCache'), false);
  signedOut.applySystemConfig({ readPathDriveCache: true });
  assert.equal(signedOut.isEnabled('driveCache'), false);
});
