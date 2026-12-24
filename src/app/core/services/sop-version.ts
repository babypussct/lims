import { collection, getDocsFromServer, limit, query, where, type Firestore } from 'firebase/firestore';
import type { Sop } from '../models/sop.model';

export async function resolveBatchSop(
  db: Firestore, appId: string, id: string, version: number | undefined, current?: Sop
): Promise<Sop | undefined> {
  if (version == null || (current && (current.version ?? 1) === version)) return current;
  const history = collection(db, 'artifacts', appId, 'sops', id, 'history');
  const rows = await getDocsFromServer(query(history, where('version', '==', version), limit(2)));
  if (rows.size !== 1) throw new Error('SOP_VERSION_UNRESOLVED');
  return { ...rows.docs[0].data(), id } as Sop;
}
