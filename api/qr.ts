import type { VercelRequest, VercelResponse } from './_lib/vercel-types.js';
import approve from './_lib/qr-http/approve.js';
import cancel from './_lib/qr-http/cancel.js';
import create from './_lib/qr-http/create.js';
import status from './_lib/qr-http/status.js';

const handlers = new Map([
  ['approve', approve],
  ['cancel', cancel],
  ['create', create],
  ['status', status],
]);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const path = req.url?.split('?')[0] ?? '';
  const operation = path.match(/^\/api\/qr\/([a-z]+)\/?$/)?.[1] ?? req.query['operation'];
  const target = typeof operation === 'string' ? handlers.get(operation) : undefined;
  if (!target) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(404).json({ error: 'QR operation not found' });
  }
  return target(req, res);
}
