import assert from 'node:assert/strict';
import test from 'node:test';
import { joinPdfText, PdfTextPiece, uprightBox } from './pdf-copy-text';

const at = (text: string, left: number, top: number, width = text.length * 8, height = 16): PdfTextPiece =>
  ({ text, left, right: left + width, top, bottom: top + height });

test('words stored as separate blocks stay on one line', () => {
  assert.equal(joinPdfText([at('PHÂN', 0, 0), at('TÍCH', 37, 1), at('HÓA', 74, 0), at('LÝ', 103, 0)]), 'PHÂN TÍCH HÓA LÝ');
});

test('split words join without a space, and stored spaces are kept once', () => {
  assert.equal(joinPdfText([at('Hista', 0, 0), at('min', 40, 0)]), 'Histamin');
  assert.equal(joinPdfText([at('Cá', 0, 0), at(' ', 16, 0), at('nục', 17, 0)]), 'Cá nục');
  assert.equal(joinPdfText([at('Cá ', 0, 0), at('nục', 26, 0)]), 'Cá nục');
});

test('table rows paste as columns, including a cell that wraps', () => {
  assert.equal(joinPdfText([
    at('1', 0, 9), at('L4314', 40, 9), at('Nước mắm', 110, 0), at('(NMPQ.01)', 110, 18), at('1 lít', 230, 9),
    at('2', 0, 48), at('L4414', 40, 48), at('Nước mắm', 110, 39), at('(NMPQ.02)', 110, 57), at('1 lít', 230, 48),
  ]), '1\tL4314\tNước mắm (NMPQ.01)\t1 lít\n2\tL4414\tNước mắm (NMPQ.02)\t1 lít');
});

test('narrow table columns still separate, and uneven scanned words do not', () => {
  assert.equal(joinPdfText([at('58', 0, 0, 11, 11), at(' ', 11, 0, 12, 11), at('L5826', 23, 0, 28, 11)]), '58\tL5826');
  assert.equal(joinPdfText([at('HL', 0, 0, 20, 12), at('–', 25, 5, 6, 3), at('40', 36, 0, 12, 12)]), 'HL – 40');
});

test('paragraph lines and a column selection keep their line breaks', () => {
  assert.equal(joinPdfText([at('Khách hàng', 0, 0), at('Địa chỉ', 0, 19)]), 'Khách hàng\nĐịa chỉ');
  assert.equal(joinPdfText([at('L5826', 40, 0), at('L5926', 40, 25)]), 'L5826\nL5926');
});

test('vertical column headings become columns', () => {
  assert.equal(joinPdfText([at('LCV', 0, 0, 14, 30), at('CAP', 25, 0, 14, 32), at('Fipronil', 50, 0, 14, 60), at('Sulfide', 66, 70, 14, 50)]), 'LCV\tCAP\tFipronil Sulfide');
});

test('a vertical heading below a normal heading is not merged into it', () => {
  assert.equal(joinPdfText([at('TT', 0, 0), at('Tên mẫu', 60, 0), at('CV', 118, 14, 10, 18)]), 'TT\tTên mẫu\tCV');
});

test('a rotated view copies the same text', () => {
  const upright = [at('Mã', 10, 20), at('mẫu', 30, 20), at('Tôm', 10, 60)];
  const turn: Record<number, (p: PdfTextPiece) => PdfTextPiece> = {
    90: p => ({ text: p.text, left: 500 - p.bottom, right: 500 - p.top, top: p.left, bottom: p.right }),
    180: p => ({ text: p.text, left: 500 - p.right, right: 500 - p.left, top: 500 - p.bottom, bottom: 500 - p.top }),
    270: p => ({ text: p.text, left: p.top, right: p.bottom, top: 500 - p.right, bottom: 500 - p.left }),
  };
  for (const rotation of [90, 180, 270]) {
    const seen = upright.map(turn[rotation]).map(p => ({ text: p.text, ...uprightBox(p, rotation) }));
    assert.equal(joinPdfText(seen), 'Mã mẫu\nTôm', String(rotation));
  }
});

test('decomposed Vietnamese is copied composed and null characters are dropped', () => {
  assert.equal(joinPdfText([at('Tôm\0'.normalize('NFD'), 0, 0)]), 'Tôm');
});
