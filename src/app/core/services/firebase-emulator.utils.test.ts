import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PRODUCTION_FIREBASE_PROJECT_ID,
  resolveLoopbackEmulatorConfig
} from './firebase-emulator.utils';

function makeWindow(
  location: { protocol: string; hostname: string },
  emulator: unknown
): any {
  return {
    location,
    __LIMS_FIREBASE_EMULATOR__: emulator
  };
}

test('resolves valid loopback emulator config on http://127.0.0.1 and http://localhost', () => {
  const valid = {
    projectId: 'demo-lims-ui-audit',
    firestoreHost: '127.0.0.1',
    firestorePort: 8080,
    authUrl: 'http://127.0.0.1:9099'
  };

  assert.deepEqual(
    resolveLoopbackEmulatorConfig(makeWindow({ protocol: 'http:', hostname: '127.0.0.1' }, valid)),
    valid
  );
  assert.deepEqual(
    resolveLoopbackEmulatorConfig(makeWindow({ protocol: 'http:', hostname: 'localhost' }, valid)),
    valid
  );
});

test('rejects emulator config on HTTPS or non-loopback production origins', () => {
  const valid = {
    projectId: 'demo-lims-ui-audit',
    firestoreHost: '127.0.0.1',
    firestorePort: 8080,
    authUrl: 'http://127.0.0.1:9099'
  };

  assert.equal(
    resolveLoopbackEmulatorConfig(makeWindow({ protocol: 'https:', hostname: 'nafiqpm6.vercel.app' }, valid)),
    null
  );
  assert.equal(
    resolveLoopbackEmulatorConfig(makeWindow({ protocol: 'https:', hostname: '127.0.0.1' }, valid)),
    null
  );
  assert.equal(
    resolveLoopbackEmulatorConfig(makeWindow({ protocol: 'http:', hostname: '192.168.1.10' }, valid)),
    null
  );
});

test('rejects production project ID or non-loopback emulator endpoints', () => {
  const localWin = (emulator: unknown) => makeWindow({ protocol: 'http:', hostname: '127.0.0.1' }, emulator);

  assert.equal(
    resolveLoopbackEmulatorConfig(localWin({
      projectId: PRODUCTION_FIREBASE_PROJECT_ID,
      firestoreHost: '127.0.0.1',
      firestorePort: 8080,
      authUrl: 'http://127.0.0.1:9099'
    })),
    null
  );
  assert.equal(
    resolveLoopbackEmulatorConfig(localWin({
      projectId: 'demo-lims-ui-audit',
      firestoreHost: 'firestore.googleapis.com',
      firestorePort: 8080,
      authUrl: 'http://127.0.0.1:9099'
    })),
    null
  );
  assert.equal(
    resolveLoopbackEmulatorConfig(localWin({
      projectId: 'demo-lims-ui-audit',
      firestoreHost: '127.0.0.1',
      firestorePort: 8080,
      authUrl: 'https://identitytoolkit.googleapis.com'
    })),
    null
  );
  assert.equal(
    resolveLoopbackEmulatorConfig(localWin({
      projectId: 'demo-lims-ui-audit',
      firestoreHost: '127.0.0.1',
      firestorePort: 0,
      authUrl: 'http://127.0.0.1:9099'
    })),
    null
  );
});
