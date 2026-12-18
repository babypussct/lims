/**
 * SPK-25: CLI kiểm chứng restore độc lập từ kho QC Spike Drive sang kho đích tách biệt,
 * xác minh toàn bộ byte hash, schema, số lượng record, chuỗi revision và đo thời gian RTO.
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { QC_SPIKE_PERMISSION_SCOPE } from '../api/_lib/qc-spike/auth.js';
import {
  DriveQcArchiveStore,
  InMemoryQcArchiveBlobStore,
  getQcSpikeDriveAccessToken,
  qcSpikeDriveFolderId,
  verifyAndRestoreArchive,
} from '../api/_lib/qc-spike/storage.js';
import { readCurrentPointer } from '../api/_lib/qc-spike/worker.js';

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
  const environment = String(args.get('env') || (process.env['FIRESTORE_EMULATOR_HOST'] ? 'emulator' : 'staging')).trim();
  const targetFolderId = String(args.get('target-folder') || process.env['LIMS_QC_SPIKE_BACKUP_COPY_FOLDER_ID'] || '').trim();
  const isEmulator = Boolean(process.env['FIRESTORE_EMULATOR_HOST']);

  if (!projectId) throw new Error('Bắt buộc chỉ định --project=<projectId>.');
  const app = initializeApp(
    isEmulator ? { projectId } : { projectId, credential: applicationDefault() },
    `qc-spike-restore-verify-${Date.now()}`,
  );
  const db = getFirestore(app);
  const pointer = await readCurrentPointer(db, appId);
  if (!pointer) throw new Error(`Không tìm thấy manifest pointer tại artifacts/${appId}/qc_spike_sync/manifest`);

  const accessToken = isEmulator ? '' : await getQcSpikeDriveAccessToken();
  const sourceStore = isEmulator
    ? new InMemoryQcArchiveBlobStore()
    : new DriveQcArchiveStore(accessToken, qcSpikeDriveFolderId());
  const targetStore = targetFolderId && !isEmulator
    ? new DriveQcArchiveStore(accessToken, targetFolderId)
    : new InMemoryQcArchiveBlobStore();

  const report = await verifyAndRestoreArchive({
    sourceStore,
    targetStore,
    namespace: { environment, appId, permissionScope: pointer.permissionScope || QC_SPIKE_PERMISSION_SCOPE },
    manifestFileId: pointer.manifestFileId,
    manifestHash: pointer.manifestHash,
  });

  console.log(JSON.stringify({
    verified: report.verified,
    generation: report.generation,
    manifestHash: report.manifestHash,
    format: report.format,
    recordCount: report.recordCount,
    revisionCount: report.revisionCount,
    copiedBlobs: report.copiedBlobs,
    verifiedBlobs: report.verifiedBlobs,
    rtoMeasuredMs: report.durationMs,
    errors: report.errors,
  }, null, 2));

  if (!report.verified) process.exitCode = 1;
}

main().catch(err => {
  console.error('[qc-spike-restore-verify]', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
