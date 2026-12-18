import type { VercelRequest, VercelResponse } from './_lib/vercel-types.js';
import { qcSpikeRouter } from './_lib/qc-spike/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  return qcSpikeRouter(req, res);
}
