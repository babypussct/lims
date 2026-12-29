import { joinPdfText, PdfTextPiece, uprightBox } from './pdf-copy-text';

/** Returns the selected text of the given PDF pages, or '' when none of it is selected. */
export function selectedPdfText(
  selection: Selection | null,
  layers: readonly HTMLElement[],
  rotation: number,
): string {
  if (!selection || selection.isCollapsed) return '';
  const pages: string[] = [];
  for (const layer of layers) {
    const pieces: PdfTextPiece[] = [];
    for (let index = 0; index < selection.rangeCount; index++) {
      const range = selection.getRangeAt(index);
      if (range.intersectsNode(layer)) collectPieces(range, layer, rotation, pieces);
    }
    const text = joinPdfText(pieces);
    if (text) pages.push(text);
  }
  return pages.join('\n');
}

/** Returns all the text of one PDF page. */
export function pdfPageText(layer: HTMLElement, rotation: number): string {
  const range = document.createRange();
  range.selectNodeContents(layer);
  const pieces: PdfTextPiece[] = [];
  collectPieces(range, layer, rotation, pieces);
  return joinPdfText(pieces);
}

/** Text recognised on a sideways scan reads upright only when the view is turned the same way. */
function readingRotation(layer: HTMLElement, rotation: number): number {
  return rotation - Number(layer.dataset['textRotation'] || 0);
}

function collectPieces(range: Range, layer: HTMLElement, rotation: number, pieces: PdfTextPiece[]): void {
  const turn = readingRotation(layer, rotation);
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!range.intersectsNode(node)) continue;
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : node.length;
    if (end <= start) continue;
    const part = document.createRange();
    part.setStart(node, start);
    part.setEnd(node, end);
    const { ocr, row, col } = node.parentElement?.dataset ?? {};
    pieces.push({
      text: node.data.slice(start, end),
      ...uprightBox(part.getBoundingClientRect(), turn),
      ...(ocr ? { horizontal: true } : {}),
      ...(row && col ? { row: Number(row), col: Number(col) } : {}),
    });
  }
}

interface TextPoint {
  node: Node;
  offset: number;
}

/**
 * Keeps a mouse selection on the nearest text when the drag starts in, or crosses, empty space.
 * PDF words are separate positioned blocks, so browsers otherwise jump to unrelated text there.
 * Touch selection is left to the device.
 */
export class PdfSelectionGuard {
  private readonly blockers = new Map<HTMLElement, HTMLElement>();
  private listeners?: AbortController;
  private layer?: HTMLElement;
  private anchor?: TextPoint;
  private start?: { x: number; y: number };
  private point?: { x: number; y: number };

  constructor(private readonly rotation: () => number) {}

  attach(layer: HTMLElement): void {
    this.detach(layer);
    // While dragging, this unselectable block fills the gaps between words.
    const blocker = document.createElement('div');
    blocker.className = 'pdf-selection-blocker';
    layer.append(blocker);
    this.blockers.set(layer, blocker);
    this.listen();
  }

  detach(layer: HTMLElement): void {
    this.blockers.get(layer)?.remove();
    this.blockers.delete(layer);
    layer.classList.remove('selecting');
  }

  destroy(): void {
    this.release();
    this.listeners?.abort();
    this.listeners = undefined;
    [...this.blockers.keys()].forEach(layer => this.detach(layer));
  }

  private listen(): void {
    if (this.listeners) return;
    this.listeners = new AbortController();
    const { signal } = this.listeners;
    document.addEventListener('pointerdown', event => this.onPointerDown(event), { signal });
    document.addEventListener('pointermove', event => this.onPointerMove(event), { signal });
    document.addEventListener('pointerup', () => this.release(), { signal });
    document.addEventListener('pointercancel', () => this.release(), { signal });
    window.addEventListener('blur', () => this.release(), { signal });
    document.addEventListener('selectionchange', () => this.apply(), { signal });
  }

  private release(): void {
    this.blockers.forEach((_, layer) => layer.classList.remove('selecting'));
    this.layer = this.anchor = this.start = this.point = undefined;
  }

  private onPointerDown(event: PointerEvent): void {
    this.release();
    if (event.pointerType !== 'mouse' || event.button !== 0 || event.shiftKey) return;
    const layer = this.layerOf(event.target);
    if (!layer) return;
    this.layer = layer;
    this.start = { x: event.clientX, y: event.clientY };
    if (!this.isText(event.target)) this.anchor = this.nearestText(layer, this.start);
  }

  private onPointerMove(event: PointerEvent): void {
    if (!this.start || !this.layer) return;
    if (!this.point && Math.hypot(event.clientX - this.start.x, event.clientY - this.start.y) < 4) return;
    this.point = { x: event.clientX, y: event.clientY };
    this.layer = this.layerOf(event.target) || this.layer;
    this.blockers.forEach((_, layer) => layer.classList.add('selecting'));
    this.apply();
  }

  private apply(): void {
    const selection = document.getSelection();
    if (!selection || !this.point || !this.layer) return;
    const overText = this.isText(document.elementFromPoint(this.point.x, this.point.y));
    // A drag that began on text and is over text is already handled well by the browser.
    if (overText && !this.anchor) return;
    const anchor = this.anchor || pointOf(selection.anchorNode, selection.anchorOffset);
    const focus = this.nearestText(this.layer, this.point);
    if (!anchor?.node.isConnected || !focus) return;
    if (selection.anchorNode === anchor.node && selection.anchorOffset === anchor.offset
      && selection.focusNode === focus.node && selection.focusOffset === focus.offset) return;
    selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
  }

  private layerOf(target: EventTarget | null): HTMLElement | undefined {
    const layer = target instanceof Element ? target.closest<HTMLElement>('.pdf-text-layer') : null;
    return layer && this.blockers.has(layer) ? layer : undefined;
  }

  private isText(target: EventTarget | null): boolean {
    return target instanceof HTMLSpanElement && !!this.layerOf(target) && !!target.textContent;
  }

  private nearestText(layer: HTMLElement, point: { x: number; y: number }): TextPoint | undefined {
    const rotation = readingRotation(layer, this.rotation());
    const { left: x, top: y } = uprightBox({ left: point.x, right: point.x, top: point.y, bottom: point.y }, rotation);
    let best: { node: Text; box: ReturnType<typeof uprightBox> } | undefined;
    let bestDistance = Infinity;
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      if (!node.data.trim() || !node.parentElement) continue;
      const box = uprightBox(node.parentElement.getBoundingClientRect(), rotation);
      const dx = Math.max(box.left - x, 0, x - box.right);
      const dy = Math.max(box.top - y, 0, y - box.bottom);
      // The same line wins over text that is merely closer above or below.
      const distance = dx + dy * 20;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { node, box };
      }
    }
    if (!best) return undefined;
    const { node, box } = best;
    const ratio = Math.min(1, Math.max(0, (x - box.left) / Math.max(1, box.right - box.left)));
    return { node, offset: Math.round(ratio * node.length) };
  }
}

function pointOf(node: Node | null, offset: number): TextPoint | undefined {
  return node ? { node, offset } : undefined;
}
