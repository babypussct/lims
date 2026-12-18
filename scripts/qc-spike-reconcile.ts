/**
 * SPK-18: CLI đối chiếu (reconcile) theo phân vùng tháng có ngân sách Spark,
 * phát hiện drift do đường ghi ngoài client (ví dụ restore backup) và phát
 * delta/revision sửa sai có audit.
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { DriveQcArchiveStore, InMemoryQcArchiveBlobStore, getQcSpikeDriveAccessToken, qcSpikeDriveFolderId } from '../api/_lib/qc-spike/storage.js';
import { DEFAULT_BACKFILL_DAILY_CAP, runPartitionReconcile } from '../api/_lib/qc-spike/worker.js';

function parseArgs(argv: string[]) {
  const args = new Map<string, string | boolean>();
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const eq = token.indexOf('=');
    if (eq > 0) args.set(token.slice(2, eq), token.slice(eq + 1));
    else if (argv[i + 1] && !argv[i + 1].startsWith('--')) args.set(token.slice(2), argv[++i]);
    else args.set(token.slice(2), true);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const projectId = String(args.get('project') || process.env['FIREBASE_PROJECT_ID'] || '').trim();
  const appId = String(args.get('app-id') || process.env['LIMS_APP_ID'] || 'lims-cloud-fixed').trim();
  const partition = String(args.get('partition') || 'all').trim();
  const maxDocs = Math.min(250, Math.max(1, Number(args.get('max-docs') || 150)));
  const maxReads = Math.min(5000, Math.max(50, Number(args.get('max-reads') || DEFAULT_BACKFILL_DAILY_CAP.reads)));
  const isEmulator = Boolean(process.env['FIRESTORE_EMULATOR_HOST']);

  if (!projectId) throw new Error('Bắt buộc chỉ định --project=<projectId>.');
  if (!isEmulator && String(args.get('confirm-project') || '') !== projectId) {
    throw new Error(`Chạy reconcile trên project thật yêu cầu --confirm-project=${projectId}`);
  }

  const app = initializeApp(
    isEmulator ? { projectId } : { projectId, credential: applicationDefault() },
    `qc-spike-reconcile-cli-${Date.now()}`,
  );
  const db = getFirestore(app);
  const blobStore = isEmulator
    ? new InMemoryQcArchiveBlobStore()
    : new DriveQcArchiveStore(await getQcSpikeDriveAccessToken(), qcSpikeDriveFolderId());

  const result = await runPartitionReconcile({
    db,
    blobStore,
    appId,
    partition,
    maxDocs,
    dailyCap: { reads: maxReads, writes: DEFAULT_BACKFILL_DAILY_CAP.writes },
    environment: isEmulator ? 'emulator' : String(args.get('env') || 'staging'),
  });

  console.log(JSON.stringify(result, null, 2));
}

main().catch(err => {
  console.error('[qc-spike-reconcile]', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
