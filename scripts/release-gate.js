const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const {
  PRODUCTION_FIREBASE_PROJECT_ID,
  REQUIRED_AUDIT_STATES,
  DEFAULT_REPORT_PATH,
  isEnvFlagEnabled,
  resolveDistBrowserDir,
  computeBuildFingerprint,
} = require('./ui-zero-jump-audit');

function git(args, { allowFailure = false } = {}) {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim();
  } catch (error) {
    if (allowFailure) return '';
    const stderr = String(error?.stderr || '').trim();
    throw new Error(stderr || `git ${args.join(' ')} thất bại.`);
  }
}

function parseAheadBehind(value) {
  const [aheadRaw = '0', behindRaw = '0'] = String(value || '').trim().split(/\s+/);
  return {
    ahead: Number(aheadRaw) || 0,
    behind: Number(behindRaw) || 0
  };
}

function splitUpstream(upstream) {
  const value = String(upstream || '').trim();
  const separator = value.indexOf('/');
  if (separator <= 0 || separator === value.length - 1) return null;
  return {
    remote: value.slice(0, separator),
    branch: value.slice(separator + 1)
  };
}

function readUiAuditReport(reportPath = DEFAULT_REPORT_PATH, fsImpl = fs) {
  if (!fsImpl.existsSync(reportPath)) return null;
  try {
    return JSON.parse(fsImpl.readFileSync(reportPath, 'utf8'));
  } catch {
    return { status: 'invalid' };
  }
}

function evaluateUiAuditReport({
  required = false,
  report = null,
  buildInfo = null,
  gitHead = null,
  maxAgeMs = 4 * 3600_000,
  nowMs = Date.now(),
  allowProductionBackend = false,
}) {
  const errors = [];
  const status = report && typeof report === 'object' ? report.status || 'invalid' : 'missing';

  if (!required) {
    return {
      errors,
      status,
      skipped: status !== 'passed',
      reason: report?.reason || (status === 'missing' ? 'report_missing' : null),
    };
  }

  if (!buildInfo || !buildInfo.buildFingerprint) {
    errors.push('LIMS_UI_AUDIT_REQUIRED=1 nhưng chưa có bản build production (dist/lims-cloud-pro) để đối chiếu UI Zero-Jump audit.');
    return { errors, status, skipped: false, reason: 'missing_build' };
  }
  if (!report || typeof report !== 'object') {
    errors.push('LIMS_UI_AUDIT_REQUIRED=1 nhưng thiếu báo cáo artifacts/ui-zero-jump-audit.json.');
    return { errors, status: 'missing', skipped: false, reason: 'missing_report' };
  }
  if (report.status !== 'passed') {
    const detail = report.reason ? ` (${report.reason})` : '';
    errors.push(`LIMS_UI_AUDIT_REQUIRED=1 nhưng UI Zero-Jump audit chưa đạt (status=${report.status || 'unknown'}${detail}).`);
  }

  const states = report.states && typeof report.states === 'object' ? report.states : {};
  const missingStates = REQUIRED_AUDIT_STATES.filter(key => !states[key]);
  if (missingStates.length > 0) {
    errors.push(`Báo cáo UI Zero-Jump thiếu trạng thái kiểm tra: ${missingStates.join(', ')}.`);
  }

  if (!report.buildFingerprint || report.buildFingerprint !== buildInfo.buildFingerprint) {
    errors.push('Báo cáo UI Zero-Jump không khớp với bản build production hiện tại (buildFingerprint lệch). Hãy chạy lại build → UI audit.');
  }

  const reportTimeMs = Date.parse(String(report.timestamp || ''));
  if (!Number.isFinite(reportTimeMs)) {
    errors.push('Báo cáo UI Zero-Jump không có timestamp hợp lệ.');
  } else {
    if (Number.isFinite(buildInfo.buildMtimeMs) && reportTimeMs < buildInfo.buildMtimeMs - 5000) {
      errors.push('Báo cáo UI Zero-Jump được tạo trước lần build hiện tại; phải chạy audit lại sau khi build.');
    }
    if (nowMs - reportTimeMs > maxAgeMs) {
      errors.push('Báo cáo UI Zero-Jump đã quá hạn so với phiên kiểm tra hiện tại.');
    }
  }

  if (gitHead && report.gitHead && report.gitHead !== gitHead) {
    errors.push(`Báo cáo UI Zero-Jump thuộc commit ${report.gitHead.slice(0, 12)}, không khớp HEAD ${gitHead.slice(0, 12)}.`);
  }

  const backend = report.backend && typeof report.backend === 'object' ? report.backend : null;
  if (!allowProductionBackend) {
    if (!backend || !backend.projectId) {
      errors.push('Báo cáo UI Zero-Jump thiếu thông tin xác minh backend (backend.projectId / backend.emulator).');
    } else if (backend.mode === 'production' || (backend.projectId === PRODUCTION_FIREBASE_PROJECT_ID && backend.emulator !== true)) {
      errors.push(`Báo cáo UI Zero-Jump đang chạy trực tiếp vào Firestore production (${PRODUCTION_FIREBASE_PROJECT_ID}); phải dùng emulator hoặc staging.`);
    } else if (Number(backend.productionRequestsAttempted || 0) > 0) {
      errors.push(`UI Zero-Jump ghi nhận ${backend.productionRequestsAttempted} yêu cầu tới production Firebase bị chặn.`);
    }
  }

  return {
    errors,
    status,
    skipped: false,
    reason: errors.length ? 'gate_failed' : null,
  };
}

function evaluateReleaseGate(mode, state, options = {}) {
  if (!['verify', 'prepush', 'predeploy'].includes(mode)) {
    throw new Error(`Release gate không hỗ trợ mode "${mode}".`);
  }

  const deployBranch = options.deployBranch || 'main';
  const errors = [];

  if (mode !== 'verify') {
    if (!state.branch || state.branch === 'HEAD') {
      errors.push('HEAD đang ở trạng thái detached; hãy checkout một branch trước khi phát hành.');
    }
    if (state.conflicts?.length) {
      errors.push(`Repo còn file conflict chưa xử lý: ${state.conflicts.join(', ')}.`);
    }
    if (state.dirty?.length) {
      errors.push('Working tree chưa sạch; commit hoặc xử lý toàn bộ thay đổi trước khi push/deploy.');
    }
    if (!state.upstream) {
      errors.push('Branch hiện tại chưa có upstream; cần thiết lập upstream trước khi push/deploy.');
    }
  }

  if (mode === 'prepush') {
    if (state.remoteHead && state.upstreamHead && state.remoteHead !== state.upstreamHead) {
      errors.push('Remote đã thay đổi so với tracking ref local; hãy fetch/rebase rồi chạy lại gate trước khi push.');
    }
    if (state.behind > 0) {
      errors.push(`Branch local đang chậm hơn upstream ${state.behind} commit; cần đồng bộ remote trước khi push.`);
    }
  }

  if (mode === 'predeploy') {
    if (state.branch && state.branch !== 'HEAD' && state.branch !== deployBranch) {
      errors.push(`Chỉ được deploy production từ branch ${deployBranch}; hiện đang ở ${state.branch}.`);
    }
    if (state.ahead !== 0 || state.behind !== 0) {
      errors.push(`HEAD chưa đồng bộ upstream (ahead ${state.ahead}, behind ${state.behind}); phải push/fetch xong trước deploy.`);
    }
    if (!state.remoteHead) {
      errors.push('Không xác minh được HEAD của remote; dừng deploy để tránh phát hành từ trạng thái không truy vết được.');
    } else if (state.remoteHead !== state.head) {
      errors.push('HEAD local chưa trùng commit đang có trên remote; phải push đúng commit trước deploy.');
    }
  }

  if (options.uiAuditRequired) {
    const uiEval = evaluateUiAuditReport({
      required: true,
      report: options.uiAuditReport ?? null,
      buildInfo: options.buildInfo ?? null,
      gitHead: state.head || null,
      maxAgeMs: options.maxAgeMs,
      nowMs: options.nowMs,
      allowProductionBackend: options.allowProductionBackend === true,
    });
    errors.push(...uiEval.errors);
  }

  return errors;
}

function collectReleaseState() {
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const head = git(['rev-parse', 'HEAD']);
  const upstream = git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { allowFailure: true });
  const upstreamParts = splitUpstream(upstream);
  const upstreamHead = upstream ? git(['rev-parse', '@{u}'], { allowFailure: true }) : '';
  const divergence = upstream
    ? parseAheadBehind(git(['rev-list', '--left-right', '--count', 'HEAD...@{u}'], { allowFailure: true }))
    : { ahead: 0, behind: 0 };
  const status = git(['status', '--porcelain=v1'], { allowFailure: true });
  const conflicts = git(['diff', '--name-only', '--diff-filter=U'], { allowFailure: true });

  let remoteHead = '';
  if (upstreamParts) {
    const remoteResult = git(
      ['ls-remote', '--exit-code', upstreamParts.remote, `refs/heads/${upstreamParts.branch}`],
      { allowFailure: true }
    );
    remoteHead = remoteResult.split(/\s+/)[0] || '';
  }

  return {
    branch,
    head,
    upstream,
    upstreamHead,
    remoteHead,
    ahead: divergence.ahead,
    behind: divergence.behind,
    dirty: status ? status.split(/\r?\n/).filter(Boolean) : [],
    conflicts: conflicts ? conflicts.split(/\r?\n/).filter(Boolean) : []
  };
}

function appendStepSummary(text) {
  const summaryPath = (process.env.GITHUB_STEP_SUMMARY || '').trim();
  if (!summaryPath) return;
  try {
    fs.appendFileSync(summaryPath, `${text}\n`, 'utf8');
  } catch {
    // Ignore step summary write failures outside writable runners.
  }
}

function run() {
  const mode = process.argv[2] || 'predeploy';
  const state = mode === 'verify'
    ? { branch: git(['rev-parse', '--abbrev-ref', 'HEAD'], { allowFailure: true }), head: git(['rev-parse', 'HEAD'], { allowFailure: true }) }
    : collectReleaseState();
  const uiAuditRequired = isEnvFlagEnabled(process.env.LIMS_UI_AUDIT_REQUIRED);
  const allowProductionBackend = isEnvFlagEnabled(process.env.LIMS_UI_AUDIT_ALLOW_PROD);
  const buildInfo = computeBuildFingerprint(resolveDistBrowserDir());
  const uiAuditReport = readUiAuditReport();
  const uiStatusEval = evaluateUiAuditReport({
    required: uiAuditRequired,
    report: uiAuditReport,
    buildInfo,
    gitHead: state.head || null,
    allowProductionBackend,
  });

  const errors = evaluateReleaseGate(mode, state, {
    deployBranch: process.env.RELEASE_DEPLOY_BRANCH || 'main',
    uiAuditRequired,
    uiAuditReport,
    buildInfo,
    allowProductionBackend,
  });

  if (errors.length) {
    console.error(`[Release Gate] ❌ ${mode} bị chặn:`);
    for (const error of errors) console.error(`- ${error}`);
    appendStepSummary(`### Release Gate (${mode}): FAILED\n${errors.map(e => `- ${e}`).join('\n')}`);
    process.exitCode = 1;
    return;
  }

  const auditTag = uiStatusEval.skipped
    ? `UI Zero-Jump SKIPPED (${uiStatusEval.reason || uiStatusEval.status})`
    : 'UI Zero-Jump PASSED (7/7)';
  if (uiStatusEval.skipped) {
    console.warn(`[Release Gate] ⚠️ ${auditTag}; đặt LIMS_UI_AUDIT_REQUIRED=1 để bắt buộc kiểm thử giao diện.`);
  }
  appendStepSummary(`### Release Gate (${mode}): PASS — ${auditTag}`);

  if (mode === 'verify') {
    console.log(`[Release Gate] ✅ verify đạt (${auditTag}).`);
    return;
  }

  const remoteStatus = state.remoteHead ? state.remoteHead.slice(0, 12) : 'không bắt buộc';
  console.log(
    `[Release Gate] ✅ ${mode} đạt: ${state.branch} @ ${state.head.slice(0, 12)}, remote ${remoteStatus} (${auditTag}).`
  );
}

if (require.main === module) run();

module.exports = {
  parseAheadBehind,
  splitUpstream,
  readUiAuditReport,
  evaluateUiAuditReport,
  evaluateReleaseGate,
  collectReleaseState
};
