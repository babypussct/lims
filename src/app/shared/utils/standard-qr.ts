import { loadQrCode } from './qr-code';

export function buildStandardQrPayload(origin: string, standardId: string): string {
  const normalizedOrigin = origin.replace(/\/+$/, '');
  return `${normalizedOrigin}/#/standards/${encodeURIComponent(standardId)}`;
}

export async function createStandardQrDataUrl(
  origin: string,
  standardId: string,
  size = 150
): Promise<string> {
  const QRCode = await loadQrCode();
  return QRCode.toDataURL(buildStandardQrPayload(origin, standardId), {
    width: size,
    margin: 1,
    errorCorrectionLevel: 'M',
  });
}

/** Standard ID from a printed standard label, or null for any other code. */
export function readStandardQrId(rawValue: string): string | null {
  const match = rawValue.trim().match(/#\/standards\/([^/?#\s]+)/i);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}
