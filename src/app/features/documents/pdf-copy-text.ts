/** One run of selected PDF text and where it sits on the upright page. */
export interface PdfTextPiece {
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Table row and column, when known (recognised scans). */
  row?: number;
  col?: number;
  /** Recognised words are always horizontal, however short and tall their box is. */
  horizontal?: boolean;
}

type Box = Pick<PdfTextPiece, 'left' | 'right' | 'top' | 'bottom'>;

/** Maps an on-screen box back to the upright page, so a rotated view copies the same text. */
export function uprightBox({ left, right, top, bottom }: Box, rotation: number): Box {
  switch (((rotation % 360) + 360) % 360) {
    case 90: return { left: top, right: bottom, top: -right, bottom: -left };
    case 180: return { left: -right, right: -left, top: -bottom, bottom: -top };
    case 270: return { left: -bottom, right: -top, top: left, bottom: right };
    default: return { left, right, top, bottom };
  }
}

/**
 * Rebuilds readable text from PDF pieces in document order. PDFs often store every word as its
 * own block, which browsers copy as one word per line. Words on a line are joined with a space,
 * table columns with a tab (so a table pastes into Excel), and a new row starts a new line.
 */
export function joinPdfText(pieces: readonly PdfTextPiece[]): string {
  let output = '';
  let row: Box | null = null;
  let cell: Box | null = null;
  let last: PdfTextPiece | null = null;
  let spaced = false;
  const firstColumn = Math.min(...pieces.map(piece => piece.col ?? Infinity));

  for (const piece of pieces) {
    const text = piece.text.replace(/\0/g, '').replace(/\s+/g, ' ');
    if (!text.trim()) {
      spaced ||= text.length > 0;
      continue;
    }

    const vertical = isVertical(piece);
    const size = vertical ? piece.right - piece.left : piece.bottom - piece.top;
    const inTable = piece.row !== undefined && piece.col !== undefined;
    let separator = '';
    if (inTable && last?.row === piece.row) {
      const columns = piece.col! - last!.col!;
      separator = columns > 0 ? '\t'.repeat(columns) : ' ';
    } else if (inTable) {
      separator = (last ? '\n' : '') + '\t'.repeat(piece.col! - firstColumn);
    } else if (last?.row !== undefined) {
      separator = '\n';
    } else if (last && row && cell) {
      const lastSize = isVertical(last) ? last.right - last.left : last.bottom - last.top;
      const em = Math.max(1, Math.min(size, lastSize));
      // Scanned words vary in height, so judge gaps by the taller neighbour.
      const space = Math.max(em, size, lastSize);
      const gap = piece.left - last.right;
      const shift = middle(piece) - middle(last);
      const sameLine = !vertical && !isVertical(last) && Math.abs(shift) < em * 0.5 && gap > -em * 0.5;
      const nextVerticalLine = vertical && isVertical(last) && Math.abs(gap) < em * 0.5;
      const besideCell = piece.left >= cell.right - em * 0.25 && piece.top < row.bottom && piece.bottom > row.top;
      const wrapsInCell = !vertical && cell.left > row.left + em && piece.left >= cell.left - em * 0.5
        && shift > 0 && shift < em * 1.7;

      if (sameLine) separator = gap > space * 0.6 ? '\t' : spaced || gap > em * 0.12 ? ' ' : '';
      else if (nextVerticalLine) separator = ' ';
      else if (besideCell) separator = '\t';
      else if (wrapsInCell) separator = ' ';
      else separator = '\n';
    }

    if (separator === ' ' && (output.endsWith(' ') || text.startsWith(' '))) separator = '';
    const breaks = /[\t\n]/.test(separator);
    output = breaks
      ? output.trimEnd() + separator + text.trimStart()
      : output + separator + text;
    row = !row || separator.startsWith('\n') ? { ...piece } : union(row, piece);
    cell = !cell || breaks ? { ...piece } : union(cell, piece);
    last = piece;
    spaced = false;
  }
  return output.replace(/^ +|\s+$/g, '').normalize('NFC');
}

function middle(box: Box): number {
  return (box.top + box.bottom) / 2;
}

function isVertical(piece: PdfTextPiece): boolean {
  return !piece.horizontal && piece.text.trim().length > 1 && piece.bottom - piece.top > (piece.right - piece.left) * 1.3;
}

function union(a: Box, b: Box): Box {
  return {
    left: Math.min(a.left, b.left),
    right: Math.max(a.right, b.right),
    top: Math.min(a.top, b.top),
    bottom: Math.max(a.bottom, b.bottom),
  };
}
