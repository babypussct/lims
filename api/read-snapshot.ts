import { handleReadSnapshot } from './_lib/read-snapshot.js';
import type { VercelRequest, VercelResponse } from './_lib/vercel-types.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  return handleReadSnapshot(req, res);
}
