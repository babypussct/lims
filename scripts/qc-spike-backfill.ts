/**
 * SPK-17: CLI quản trị backfill kho lịch sử QC Spike có dry-run, checkpoint/resume và ngân sách Spark.
 *
 * Mặc định chạy chế độ --dry-run (chỉ đọc, không ghi Drive/manifest).
 * Chặn chạy lên project ngoài emulator nếu thiếu cờ xác nhận tường minh --confirm-project=<projectId>.
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { DriveQcArchiveStore, InMemoryQcArchiveBlobStore, getQcSpikeDriveAccessToken, qcSpikeDriveFolderId } from '../api/_lib/qc-spike/storage.js';
import { DEFAULT_BACKFILL_DAILY_CAP, runBackfillStep } from '../api/_lib/qc-spike/worker.js';

function parseArgs(argv: string[]) {
  const args = new Map<string, string | boolean>();
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const eq = token.indexOf('=');
    if (eq > 0) {
      args.set(token.slice(2, eq), token.slice(eq + 1));
    } else if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
      args.set(token.slice(2), argv[++i]);
    } else {
      args.set(token.slice(2), true);
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const projectId = String(args.get('project') || process.env['FIREBASE_PROJECT_ID'] || '').trim();
  const appId = String(args.get('app-id') || process.env['LIMS_APP_ID'] || 'lims-cloud-fixed').trim();
  const dryRun = args.get('live') !== true;
  const runId = String(args.get('resume') || args.get('run-id') || `bf_${Date.now()}`).trim();
  const pageSize = Math.min(200, Math.max(1, Number(args.get('page-size') || 100)));
  const maxPages = Math.min(50, Math.max(1, Number(args.get('max-pages') || 5)));
  const maxReads = Math.min(5000, Math.max(50, Number(args.get('max-reads') || DEFAULT_BACKFILL_DAILY_CAP.reads)));
  const isEmulator = Boolean(process.env['FIRESTORE_EMULATOR_HOST']);

  if (!projectId) {
    throw new Error('Bắt buộc chỉ định --project=<projectId> hoặc FIREBASE_PROJECT_ID.');
  }
  if (!isEmulator && !dryRun && String(args.get('confirm-project') || '') !== projectId) {
    throw new Error(`Chế độ --live trên project thật yêu cầu xác nhận tường minh --confirm-project=${projectId}`);
  }

  const app = initializeApp(
    isEmulator ? { projectId } : { projectId, credential: applicationDefault() },
    `qc-spike-backfill-cli-${Date.now()}`,
  );
  const db = getFirestore(app);
  const blobStore = dryRun || isEmulator
    ? new InMemoryQcArchiveBlobStore()
    : new DriveQcArchiveStore(await getQcSpikeDriveAccessToken(), qcSpikeDriveFolderId());

  const checkpoint = await runBackfillStep({
    db,
    blobStore,
    appId,
    runId,
    dryRun,
    pageSize,
    maxPagesPerStep: maxPages,
    dailyCap: { reads: maxReads, writes: DEFAULT_BACKFILL_DAILY_CAP.writes },
    environment: isEmulator ? 'emulator' : String(args.get('env') || 'staging'),
  });

  console.log(JSON.stringify({
    runId: checkpoint.runId,
    dryRun: checkpoint.dryRun,
    status: checkpoint.status,
    scanned: checkpoint.scanned,
    detailReads: checkpoint.detailReads,
    lastVerifiedDocId: checkpoint.lastVerifiedDocId,
    counters: checkpoint.counters,
    errorCount: checkpoint.errors.length,
    publishedGeneration: checkpoint.publishedGeneration,
  }, null, 2));
}

main().catch(err => {
  console.error('[qc-spike-backfill]', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
