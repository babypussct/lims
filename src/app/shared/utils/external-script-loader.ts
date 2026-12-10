import { loadQrCode } from './qr-code';

export async function ensureQrious(): Promise<any> {
  const QRCode = await loadQrCode();

  // Compatibility wrapper for existing `new QRious({...})` call sites while
  // keeping the implementation bundled by Angular instead of loading code from CDN.
  return class QriousCompat {
    constructor(options: {
      element: HTMLCanvasElement;
      value: string;
      size?: number;
      level?: 'L' | 'M' | 'Q' | 'H';
    }) {
      void QRCode.toCanvas(options.element, options.value, {
        width: options.size || 200,
        errorCorrectionLevel: options.level || 'M'
      }).catch((error: unknown) => {
        console.error('[QR] Failed to render QR code:', error);
      });
    }
  };
}

export async function ensureHtml5Qrcode(): Promise<{ Html5Qrcode: any; Html5QrcodeSupportedFormats: any }> {
  // Dùng dynamic import từ npm (version pinned 2.3.8) thay vì CDN không ổn định
  const mod = await import('html5-qrcode');
  return {
    Html5Qrcode: mod.Html5Qrcode,
    Html5QrcodeSupportedFormats: mod.Html5QrcodeSupportedFormats
  };
}

const pendingStylesheets = new Map<string, Promise<void>>();

/** Load an external lazy stylesheet once and remove failed tags so retries recover cleanly. */
export function ensureStylesheet(href: string, id?: string): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  const base = document.baseURI || (typeof window !== 'undefined' ? window.location.href : 'http://localhost/');
  const resolvedHref = new URL(href, base).href;
  const existingById = id ? document.getElementById(id) : null;
  const existing = (existingById && existingById.tagName === 'LINK' ? existingById : null) as HTMLLinkElement | null
    ?? Array.from(document.querySelectorAll('link[rel="stylesheet"]')).find(
      el => (el as HTMLLinkElement).href === resolvedHref,
    ) as HTMLLinkElement | undefined;
  if (existing?.sheet) return Promise.resolve();

  const pending = pendingStylesheets.get(resolvedHref);
  if (pending) return pending;

  const link = existing ?? document.createElement('link');
  if (id) link.id = id;
  link.rel = 'stylesheet';
  link.href = href;

  const promise = new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      link.removeEventListener('load', onLoad);
      link.removeEventListener('error', onError);
    };
    const onLoad = () => {
      cleanup();
      pendingStylesheets.delete(resolvedHref);
      resolve();
    };
    const onError = () => {
      cleanup();
      pendingStylesheets.delete(resolvedHref);
      link.remove();
      reject(new Error(`Không thể tải tệp giao diện: ${href}`));
    };
    link.addEventListener('load', onLoad, { once: true });
    link.addEventListener('error', onError, { once: true });
    if (!existing) document.head.appendChild(link);
    if (link.sheet) onLoad();
  });

  pendingStylesheets.set(resolvedHref, promise);
  return promise;
}

export function ensureUniverStyles(): Promise<void> {
  return ensureStylesheet('univer-sheets.css', 'univer-sheets-css');
}
