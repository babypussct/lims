import type { PdfTextPiece } from './pdf-copy-text';

/** Resolution the page is drawn at for recognition. Sizes below are in pixels at this resolution. */
export const OCR_DPI = 300;
/** Shortest straight dark run treated as a table rule: longer than any letter stroke. */
const RULE_LENGTH = Math.round(OCR_DPI * 0.28);
/** How far one rule may drift across a slightly tilted scan. */
const TILT = Math.round(OCR_DPI * 0.05);
/** Breaks this short in a faded rule are ignored. */
const RULE_BREAK = Math.round(OCR_DPI * 0.012);
/** Words read with less confidence are marked for the reader to check. */
const SURE_CONFIDENCE = 80;

export interface OcrWord {
  text: string;
  confidence: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface OcrPiece extends PdfTextPiece {
  unsure: boolean;
}

interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Table rules found on a page: 1 = horizontal, 2 = vertical, 3 = both. */
export interface PageRules {
  mask: Uint8Array;
  width: number;
  height: number;
}

interface Cell {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface FilledCell {
  cell: Cell;
  words: OcrWord[];
}

/** One line of free text, or one table row, at its height on the page. */
interface Unit {
  top: number;
  line?: OcrWord[];
  row?: FilledCell[];
}

/**
 * Prepares a scan in place: stamps and pen ink (coloured pixels) and table rules are painted
 * white, because Tesseract otherwise reads them as letters. Returns the rules it removed.
 */
export function cleanScan({ data, width, height }: Pixels): PageRules {
  const dark = new Uint8Array(width * height);
  for (let index = 0, offset = 0; index < dark.length; index++, offset += 4) {
    const red = data[offset];
    const green = data[offset + 1];
    const blue = data[offset + 2];
    const highest = Math.max(red, green, blue);
    const coloured = highest > 90 && highest - Math.min(red, green, blue) > 60;
    const grey = coloured ? 255 : (red * 77 + green * 150 + blue * 29) >> 8;
    data[offset] = data[offset + 1] = data[offset + 2] = grey;
    dark[index] = grey < 150 ? 1 : 0;
  }

  const mask = new Uint8Array(width * height);
  markRuns(dark, mask, height, width, width, 1, 1);
  markRuns(dark, mask, width, height, 1, width, 2);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      for (let row = Math.max(0, y - 2); row <= Math.min(height - 1, y + 2); row++) {
        for (let column = Math.max(0, x - 2); column <= Math.min(width - 1, x + 2); column++) {
          const offset = (row * width + column) * 4;
          data[offset] = data[offset + 1] = data[offset + 2] = 255;
        }
      }
    }
  }
  return { mask, width, height };
}

function markRuns(
  dark: Uint8Array, mask: Uint8Array,
  lines: number, length: number, lineStep: number, step: number, flag: number,
): void {
  for (let line = 0; line < lines; line++) {
    let start = -1;
    let end = -1;
    for (let position = 0; position <= length; position++) {
      if (position < length && dark[line * lineStep + position * step]) {
        if (start < 0) start = position;
        end = position;
        continue;
      }
      if (start < 0 || (position < length && position - end <= RULE_BREAK)) continue;
      if (end - start >= RULE_LENGTH) {
        for (let index = start; index <= end; index++) mask[line * lineStep + index * step] |= flag;
      }
      start = -1;
    }
  }
}

/**
 * Puts recognised words in reading order. Words inside a ruled table carry their row and column,
 * so copying keeps cells together and leaves empty cells empty.
 */
export function layoutOcrWords(words: readonly OcrWord[], rules: PageRules): OcrPiece[] {
  const kept = words
    .map(word => ({ ...word, text: word.text.replace(/^[|\s]+|[|\s]+$/g, '') }))
    .filter(word => word.confidence >= requiredConfidence(word.text));
  if (!kept.length) return [];
  const size = median(kept.map(word => word.bottom - word.top));

  const cells: FilledCell[] = [];
  const free: OcrWord[] = [];
  for (const word of kept) {
    const box = findCell(word, rules);
    if (!box) {
      free.push(word);
      continue;
    }
    const known = cells.find(({ cell }) => (['left', 'right', 'top', 'bottom'] as const)
      .every(side => Math.abs(cell[side] - box[side]) <= TILT));
    if (known) known.words.push(word);
    else cells.push({ cell: box, words: [word] });
  }

  const units: Unit[] = [
    ...textLines(free, size).map(line => ({ top: median(line.map(word => word.top)), line })),
    ...groupBy(cells, item => item.cell.top, TILT).map(row => ({
      top: Math.min(...row.map(item => item.cell.top)),
      row: row.sort((a, b) => a.cell.left - b.cell.left),
    })),
  ].sort((a, b) => a.top - b.top);

  const pieces: OcrPiece[] = [];
  let rowNumber = 0;
  for (let index = 0; index < units.length; index++) {
    const { line } = units[index];
    if (line) {
      pieces.push(...toPieces(line, size));
      continue;
    }
    const table: FilledCell[][] = [];
    for (; index < units.length && units[index].row; index++) table.push(units[index].row!);
    index--;
    const columns = groupBy(table.flat(), item => item.cell.left, TILT)
      .map(group => Math.max(...group.map(item => item.cell.left)));
    for (const row of table) {
      for (const { cell, words: content } of row) {
        const col = columns.findIndex(left => cell.left <= left);
        for (const text of textLines(content, size)) {
          pieces.push(...toPieces(text, size).map(piece => ({ ...piece, row: rowNumber, col })));
        }
      }
      rowNumber++;
    }
  }
  return pieces;
}

/**
 * Smudges, ticks and handwriting come back as short, low-confidence noise. Longer words and codes
 * are rarely noise, so they are kept (marked) rather than silently dropped.
 */
function requiredConfidence(text: string): number {
  if (/^[-–—+&/=]$/.test(text)) return 60;
  if (!/[\p{L}\p{N}]/u.test(text)) return Infinity;
  if (isCode(text)) return 20;
  return /^\d+$/.test(text) || text.length > 3 ? 40 : 55;
}

/** Sample codes and long numbers: one wrong digit looks right, so they always need checking. */
function isCode(text: string): boolean {
  return text.length >= 5 && /\d/.test(text);
}

/** Word boxes hug the ink; give every word on a line the height of the line's type instead. */
function toPieces(line: readonly OcrWord[], size: number): OcrPiece[] {
  const tallest = Math.max(...line.map(word => word.bottom - word.top));
  const half = Math.min(tallest, size * 1.6) * 0.65;
  return line.map(({ text, confidence, left, right, top, bottom }) => {
    const middle = (top + bottom) / 2;
    return { text, left, right, top: middle - half, bottom: middle + half, unsure: confidence < SURE_CONFIDENCE || isCode(text) };
  });
}

/** Looks outwards from a word for the four rules that enclose it. */
function findCell(word: OcrWord, { mask, width, height }: PageRules): Cell | null {
  const x = Math.round((word.left + word.right) / 2);
  const y = Math.round((word.top + word.bottom) / 2);
  const reach = Math.round(OCR_DPI * 0.03);
  const seek = (dx: number, dy: number, flag: number): number => {
    for (let column = x, row = y; column >= 0 && column < width && row >= 0 && row < height; column += dx, row += dy) {
      // Look slightly to both sides, so a small break in the rule is not missed.
      for (const shift of [0, -reach, reach]) {
        const index = (row + (dx ? shift : 0)) * width + column + (dy ? shift : 0);
        if (mask[index] & flag) return dx ? column : row;
      }
    }
    return -1;
  };
  const cell = { left: seek(-1, 0, 2), right: seek(1, 0, 2), top: seek(0, -1, 1), bottom: seek(0, 1, 1) };
  if (Object.values(cell).some(side => side < 0)) return null;
  // A frame around most of the page is not a table cell.
  return cell.right - cell.left > width * 0.7 ? null : cell;
}

/** Splits words into lines, top to bottom, each ordered left to right. */
function textLines(words: readonly OcrWord[], size: number): OcrWord[][] {
  const lines: { middle: number; words: OcrWord[] }[] = [];
  for (const word of [...words].sort((a, b) => a.left - b.left)) {
    const middle = (word.top + word.bottom) / 2;
    // Compare with the end of the line, so a tilted line stays in one piece.
    const line = lines
      .filter(item => Math.abs(item.middle - middle) < size * 0.5)
      .sort((a, b) => Math.abs(a.middle - middle) - Math.abs(b.middle - middle))[0];
    if (line) {
      line.words.push(word);
      line.middle = middle;
    } else {
      lines.push({ middle, words: [word] });
    }
  }
  const top = (line: OcrWord[]) => median(line.map(word => word.top + word.bottom));
  return lines.map(line => line.words).sort((a, b) => top(a) - top(b));
}

/** Groups items whose values follow each other within `gap`. */
function groupBy<T>(items: readonly T[], value: (item: T) => number, gap: number): T[][] {
  const groups: T[][] = [];
  let last = -Infinity;
  for (const item of [...items].sort((a, b) => value(a) - value(b))) {
    if (value(item) - last > gap) groups.push([]);
    groups[groups.length - 1].push(item);
    last = value(item);
  }
  return groups;
}

function median(values: readonly number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
}
