import type { PDFPageProxy } from 'pdfjs-dist';
import type { Worker as TesseractWorker } from 'tesseract.js';
import { cleanScan, layoutOcrWords, OCR_DPI, OcrPiece, OcrWord } from './pdf-ocr-layout';

/** Recognised text of one page, in pixels at OCR_DPI with the page turned by `rotation`. */
export interface OcrPage {
  pieces: OcrPiece[];
  rotation: number;
  width: number;
  height: number;
}

const LSTM_ONLY = 1;
/** Finds text anywhere on the page, which suits forms and tables better than flowing paragraphs. */
const SPARSE_TEXT = '11';
const LOAD_TIMEOUT_MS = 120_000;
/** Keeps very large pages within what phones can draw. */
const MAX_PIXELS = 12_000_000;

/**
 * Vietnamese text recognition for scanned pages. It runs on the user's own device with files served
 * by LIMS: nothing is uploaded, and the engine is only downloaded when someone asks for it.
 */
export class PdfOcr {
  private worker?: Promise<TesseractWorker>;
  private onProgress?: (progress: number) => void;

  async recognize(page: PDFPageProxy, rotation: number, onProgress: (progress: number) => void): Promise<OcrPage> {
    this.onProgress = onProgress;
    const loading = this.loadWorker();
    const worker = await loading;

    const natural = page.getViewport({ scale: OCR_DPI / 72, rotation });
    const shrink = Math.min(1, Math.sqrt(MAX_PIXELS / (natural.width * natural.height)));
    const viewport = shrink < 1 ? page.getViewport({ scale: OCR_DPI / 72 * shrink, rotation }) : natural;
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    try {
      const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      if (!context) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
      await page.render({ canvasContext: context, canvas, viewport }).promise;
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      const rules = cleanScan(image);
      context.putImageData(image, 0, 0);

      if (this.worker !== loading) throw new Error('Đã dừng nhận dạng.');
      const { data } = await worker.recognize(canvas, {}, { text: false, blocks: true });
      const words: OcrWord[] = (data.blocks ?? []).flatMap(block => block.paragraphs)
        .flatMap(paragraph => paragraph.lines)
        .flatMap(line => line.words.map(word => ({
          text: word.text,
          confidence: word.confidence,
          left: word.bbox.x0,
          right: word.bbox.x1,
          top: line.bbox.y0,
          bottom: line.bbox.y1,
        })));
      return { pieces: layoutOcrWords(words, rules), rotation, width: canvas.width, height: canvas.height };
    } finally {
      canvas.width = canvas.height = 0;
    }
  }

  /** Stops any work in progress and frees the engine's memory. */
  stop(): void {
    const worker = this.worker;
    this.worker = undefined;
    this.onProgress = undefined;
    void worker?.then(active => active.terminate()).catch(() => undefined);
  }

  private loadWorker(): Promise<TesseractWorker> {
    this.worker ??= this.createWorker().catch(error => {
      this.worker = undefined;
      throw error;
    });
    return this.worker;
  }

  private async createWorker(): Promise<TesseractWorker> {
    // The package is CommonJS: once bundled, its functions are only on the default export.
    const { createWorker } = (await import('tesseract.js')).default;
    const base = new URL('assets/ocr', document.baseURI).toString();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Tải bộ nhận dạng quá lâu.')), LOAD_TIMEOUT_MS);
    });
    try {
      const worker = await Promise.race([
        createWorker('vie', LSTM_ONLY, {
          workerPath: `${base}/worker.min.js`,
          corePath: base,
          langPath: base,
          // The app's security policy allows workers from its own address only.
          workerBlobURL: false,
          cacheMethod: 'none',
          logger: message => {
            if (message.status === 'recognizing text') this.onProgress?.(message.progress);
          },
        }),
        timeout,
      ]);
      await worker.setParameters({
        tessedit_pageseg_mode: SPARSE_TEXT as never,
        user_defined_dpi: String(OCR_DPI),
      });
      return worker;
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Lays recognised words over the page image so they can be selected and copied like PDF text. */
export function drawOcrPage(layer: HTMLElement, page: OcrPage, pageWidth: number): void {
  const sideways = page.rotation % 180 !== 0;
  const uprightWidth = sideways ? page.height : page.width;
  const uprightHeight = sideways ? page.width : page.height;
  const scale = pageWidth / uprightWidth;
  const measure = document.createElement('canvas').getContext('2d');
  const fragment = document.createDocumentFragment();
  for (const piece of page.pieces) {
    const height = (piece.bottom - piece.top) * scale;
    const { x, y } = toUpright(piece.left, piece.top, page.rotation, uprightWidth, uprightHeight);
    const span = document.createElement('span');
    span.textContent = piece.text;
    span.dir = 'ltr';
    span.style.left = `${(x / uprightWidth * 100).toFixed(3)}%`;
    span.style.top = `${(y / uprightHeight * 100).toFixed(3)}%`;
    span.style.fontFamily = 'sans-serif';
    span.style.setProperty('--font-height', `${height.toFixed(2)}px`);
    if (page.rotation) span.style.setProperty('--rotate', `${-page.rotation}deg`);
    if (measure) {
      measure.font = `${height}px sans-serif`;
      const width = measure.measureText(piece.text).width;
      if (width) span.style.setProperty('--scale-x', ((piece.right - piece.left) * scale / width).toFixed(4));
    }
    span.dataset['ocr'] = piece.unsure ? 'unsure' : 'sure';
    if (piece.row !== undefined && piece.col !== undefined) {
      span.dataset['row'] = String(piece.row);
      span.dataset['col'] = String(piece.col);
    }
    fragment.append(span);
  }
  layer.dataset['textRotation'] = String(page.rotation);
  layer.append(fragment);
}

/** Maps a point on the turned page back to the same point on the upright page. */
export function toUpright(
  x: number, y: number, rotation: number, width: number, height: number,
): { x: number; y: number } {
  switch (rotation) {
    case 90: return { x: y, y: height - x };
    case 180: return { x: width - x, y: height - y };
    case 270: return { x: width - y, y: x };
    default: return { x, y };
  }
}
