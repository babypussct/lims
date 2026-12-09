const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parseAheadBehind,
  splitUpstream,
  evaluateUiAuditReport,
  evaluateReleaseGate
} = require('./release-gate');
const {
  REQUIRED_AUDIT_STATES,
  isEnvFlagEnabled,
  resolveAuditBackendPolicy
} = require('./ui-zero-jump-audit');

function state(overrides = {}) {
  return {
    branch: 'main',
    head: 'aaaaaaaa',
    upstream: 'origin/main',
    upstreamHead: 'bbbbbbbb',
    remoteHead: 'bbbbbbbb',
    ahead: 1,
    behind: 0,
    dirty: [],
    conflicts: [],
    ...overrides
  };
}

test('parses git ahead/behind counts', () => {
  assert.deepEqual(parseAheadBehind('3\t2'), { ahead: 3, behind: 2 });
  assert.deepEqual(splitUpstream('origin/feature/release'), {
    remote: 'origin',
    branch: 'feature/release'
  });
});

test('prepush accepts a clean branch that is only ahead of a fresh upstream', () => {
  assert.deepEqual(evaluateReleaseGate('prepush', state()), []);
});

test('prepush blocks dirty working trees and stale remote tracking state', () => {
  const errors = evaluateReleaseGate('prepush', state({
    dirty: [' M package.json'],
    remoteHead: 'cccccccc'
  }));

  assert.equal(errors.some(error => error.includes('Working tree chưa sạch')), true);
  assert.equal(errors.some(error => error.includes('Remote đã thay đổi')), true);
});

test('predeploy requires main, a clean synchronized branch and the exact pushed commit', () => {
  const cleanPushedState = state({
    head: 'aaaaaaaa',
    upstreamHead: 'aaaaaaaa',
    remoteHead: 'aaaaaaaa',
    ahead: 0,
    behind: 0
  });

  assert.deepEqual(evaluateReleaseGate('predeploy', cleanPushedState), []);
});

test('predeploy blocks an unpushed commit or a non-production branch', () => {
  const errors = evaluateReleaseGate('predeploy', state({
    branch: 'feature/release',
    remoteHead: 'bbbbbbbb'
  }));

  assert.equal(errors.some(error => error.includes('Chỉ được deploy production từ branch main')), true);
  assert.equal(errors.some(error => error.includes('HEAD chưa đồng bộ upstream')), true);
  assert.equal(errors.some(error => error.includes('HEAD local chưa trùng')), true);
});

function validAuditReport(overrides = {}) {
  const states = Object.fromEntries(REQUIRED_AUDIT_STATES.map(key => [key, true]));
  return {
    timestamp: '2026-12-09T10:05:00.000Z',
    status: 'passed',
    reason: null,
    buildFingerprint: 'fp-1234',
    gitHead: 'aaaaaaaa',
    backend: {
      mode: 'emulator',
      projectId: 'demo-lims-ui-audit',
      emulator: true,
      productionBlocked: true,
      productionRequestsAttempted: 0
    },
    states,
    ...overrides
  };
}

test('verify mode skips UI audit cleanly when optional and working tree is dirty', () => {
  const errors = evaluateReleaseGate('verify', state({
    branch: 'feature/wip',
    upstream: '',
    dirty: [' M src/app/app.component.ts']
  }));
  assert.deepEqual(errors, []);

  const skippedEval = evaluateUiAuditReport({
    required: false,
    report: { status: 'skipped', reason: 'missing_credentials' },
    buildInfo: { buildFingerprint: 'fp-1234', buildMtimeMs: Date.parse('2026-12-09T10:00:00.000Z') },
    nowMs: Date.parse('2026-12-09T10:10:00.000Z')
  });
  assert.deepEqual(skippedEval.errors, []);
  assert.equal(skippedEval.skipped, true);
  assert.equal(skippedEval.reason, 'missing_credentials');
});

test('strict UI audit passes only for a fresh, matching 7-state passed report', () => {
  const buildInfo = {
    buildFingerprint: 'fp-1234',
    buildMtimeMs: Date.parse('2026-12-09T10:00:00.000Z')
  };
  const nowMs = Date.parse('2026-12-09T10:15:00.000Z');

  const ok = evaluateUiAuditReport({
    required: true,
    report: validAuditReport(),
    buildInfo,
    gitHead: 'aaaaaaaa',
    nowMs
  });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.skipped, false);

  const releaseErrors = evaluateReleaseGate('verify', state(), {
    uiAuditRequired: true,
    uiAuditReport: validAuditReport(),
    buildInfo,
    nowMs
  });
  assert.deepEqual(releaseErrors, []);
});

test('strict UI audit blocks missing, skipped, stale, incomplete, or mismatched reports', () => {
  const buildInfo = {
    buildFingerprint: 'fp-1234',
    buildMtimeMs: Date.parse('2026-12-09T10:00:00.000Z')
  };
  const nowMs = Date.parse('2026-12-09T10:15:00.000Z');

  assert.equal(
    evaluateUiAuditReport({ required: true, buildInfo: null, report: validAuditReport(), nowMs }).errors.length > 0,
    true
  );
  assert.equal(
    evaluateUiAuditReport({ required: true, buildInfo, report: null, nowMs }).errors.length > 0,
    true
  );
  assert.equal(
    evaluateUiAuditReport({
      required: true,
      buildInfo,
      report: validAuditReport({ status: 'skipped', reason: 'missing_credentials' }),
      nowMs
    }).errors.some(e => e.includes('missing_credentials')),
    true
  );

  const missingStateReport = validAuditReport();
  delete missingStateReport.states.state7_sop_editor_responsive;
  assert.equal(
    evaluateUiAuditReport({ required: true, buildInfo, report: missingStateReport, nowMs }).errors.some(e =>
      e.includes('state7_sop_editor_responsive')
    ),
    true
  );

  assert.equal(
    evaluateUiAuditReport({
      required: true,
      buildInfo,
      report: validAuditReport({ buildFingerprint: 'fp-old' }),
      nowMs
    }).errors.some(e => e.includes('buildFingerprint')),
    true
  );

  assert.equal(
    evaluateUiAuditReport({
      required: true,
      buildInfo,
      report: validAuditReport({ timestamp: '2026-12-09T09:50:00.000Z' }),
      nowMs
    }).errors.some(e => e.includes('trước lần build')),
    true
  );

  assert.equal(
    evaluateUiAuditReport({
      required: true,
      buildInfo,
      report: validAuditReport({ gitHead: 'cccccccc1111' }),
      gitHead: 'aaaaaaaa2222',
      nowMs
    }).errors.some(e => e.includes('HEAD')),
    true
  );

  assert.equal(
    evaluateReleaseGate('verify', state(), {
      uiAuditRequired: true,
      uiAuditReport: { status: 'skipped', reason: 'missing_browser' },
      buildInfo,
      nowMs
    }).length > 0,
    true
  );
});

test('strict UI audit blocks missing backend metadata, production Firestore target, or attempted production requests', () => {
  const buildInfo = {
    buildFingerprint: 'fp-1234',
    buildMtimeMs: Date.parse('2026-12-09T10:00:00.000Z')
  };
  const nowMs = Date.parse('2026-12-09T10:15:00.000Z');

  assert.equal(
    evaluateUiAuditReport({
      required: true,
      buildInfo,
      report: validAuditReport({ backend: null }),
      nowMs
    }).errors.some(e => e.includes('backend.projectId')),
    true
  );

  assert.equal(
    evaluateUiAuditReport({
      required: true,
      buildInfo,
      report: validAuditReport({
        backend: {
          mode: 'production',
          projectId: 'lims-cloud-by-otada',
          emulator: false,
          productionRequestsAttempted: 0
        }
      }),
      nowMs
    }).errors.some(e => e.includes('Firestore production')),
    true
  );

  assert.equal(
    evaluateUiAuditReport({
      required: true,
      buildInfo,
      report: validAuditReport({
        backend: {
          mode: 'staging',
          projectId: 'lims-cloud-by-otada',
          emulator: false,
          productionRequestsAttempted: 0
        }
      }),
      nowMs
    }).errors.some(e => e.includes('Firestore production')),
    true
  );

  assert.equal(
    evaluateUiAuditReport({
      required: true,
      buildInfo,
      report: validAuditReport({
        backend: {
          mode: 'emulator',
          projectId: 'demo-lims-ui-audit',
          emulator: true,
          productionRequestsAttempted: 2
        }
      }),
      nowMs
    }).errors.some(e => e.includes('yêu cầu tới production Firebase bị chặn')),
    true
  );

  // Explicit override allows production report when intentionally enabled
  assert.deepEqual(
    evaluateUiAuditReport({
      required: true,
      buildInfo,
      report: validAuditReport({
        backend: {
          mode: 'production',
          projectId: 'lims-cloud-by-otada',
          emulator: false,
          productionRequestsAttempted: 0
        }
      }),
      nowMs,
      allowProductionBackend: true
    }).errors,
    []
  );
});

test('trims whitespace on Windows cmd.exe env flags like LIMS_UI_AUDIT_REQUIRED="1 "', () => {
  assert.equal(isEnvFlagEnabled('1'), true);
  assert.equal(isEnvFlagEnabled('1 '), true);
  assert.equal(isEnvFlagEnabled(' 1\r'), true);
  assert.equal(isEnvFlagEnabled('0 '), false);
  assert.equal(isEnvFlagEnabled(''), false);

  const policy = resolveAuditBackendPolicy({
    LIMS_UI_AUDIT_BACKEND: 'production ',
    LIMS_UI_AUDIT_ALLOW_PROD: '1 '
  });
  assert.equal(policy.mode, 'production');
  assert.equal(policy.allowProduction, true);
  assert.equal(policy.blocked, false);
});
