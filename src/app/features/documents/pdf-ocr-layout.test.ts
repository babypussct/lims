import assert from 'node:assert/strict';
import test from 'node:test';
import { joinPdfText } from './pdf-copy-text';
import { cleanScan, layoutOcrWords, OcrWord } from './pdf-ocr-layout';

const WIDTH = 1200;
const HEIGHT = 700;

function blankPage(): { data: Uint8ClampedArray; width: number; height: number } {
  return { data: new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255), width: WIDTH, height: HEIGHT };
}

function fill(page: { data: Uint8ClampedArray }, x: number, y: number, w: number, h: number, colour = [0, 0, 0]): void {
  for (let row = y; row < y + h; row++) {
    for (let column = x; column < x + w; column++) page.data.set(colour, (row * WIDTH + column) * 4);
  }
}

/** Three columns, three rows; ruled at x 100/300/500/700 and y 100/200/300/400. */
function tablePage(tilt = 0) {
  const page = blankPage();
  for (const y of [100, 200, 300, 400]) {
    for (let x = 100; x < 704; x += 100) fill(page, x, y + Math.round((x - 100) / 600 * tilt), Math.min(100, 704 - x), 4);
  }
  for (const x of [100, 300, 500, 700]) fill(page, x, 100, 4, 304 + tilt);
  return page;
}

const word = (text: string, left: number, top: number, confidence = 95): OcrWord =>
  ({ text, confidence, left, right: left + text.length * 16, top, bottom: top + 30 });

test('rules and coloured ink are removed, printed strokes stay', () => {
  const page = tablePage();
  fill(page, 150, 140, 6, 30);
  fill(page, 800, 500, 40, 40, [200, 30, 40]);
  cleanScan(page);
  const at = (x: number, y: number) => page.data[(y * WIDTH + x) * 4];
  assert.equal(at(200, 101), 255, 'horizontal rule');
  assert.equal(at(301, 250), 255, 'vertical rule');
  assert.equal(at(820, 520), 255, 'stamp');
  assert.equal(at(152, 150), 0, 'letter stroke');
});

test('empty table cells keep their place, even on a tilted scan', () => {
  for (const tilt of [0, 9]) {
    const rules = cleanScan(tablePage(tilt));
    const pieces = layoutOcrWords([
      word('X', 580, 340), word('Chỉ', 540, 130), word('Mã', 130, 130), word('tiêu', 600, 130), word('Tên', 330, 130),
      word('Tôm', 330, 235), word('L5826', 130, 230), word('L5926', 130, 330),
    ], rules);
    assert.equal(joinPdfText(pieces), 'Mã\tTên\tChỉ tiêu\nL5826\tTôm\nL5926\t\tX', `tilt ${tilt}`);
  }
});

test('a cell with several lines stays one cell; text around the table keeps its lines', () => {
  const rules = cleanScan(tablePage());
  const pieces = layoutOcrWords([
    word('Người', 100, 600), word('giao', 190, 600), word('Phiếu', 100, 30),
    word('Nước', 330, 210), word('(NMPQ.01)', 330, 250), word('mắm', 410, 212), word('1', 150, 230),
  ], rules);
  assert.equal(joinPdfText(pieces), 'Phiếu\n1\tNước mắm (NMPQ.01)\nNgười giao');
});

test('noise is dropped, but a doubtful sample code is kept and marked', () => {
  const rules = cleanScan(blankPage());
  const pieces = layoutOcrWords([
    word('v⁄', 100, 100, 45), word('|', 200, 100, 90), word('ĐT/3626/GC02', 300, 100, 25), word('mẫu', 600, 100, 60), word('kg', 700, 100),
  ], rules);
  assert.deepEqual(pieces.map(piece => [piece.text, piece.unsure]), [['ĐT/3626/GC02', true], ['mẫu', true], ['kg', false]]);
});

test('sample codes are always marked for checking, however confident the engine is', () => {
  const [code] = layoutOcrWords([word('VICB22624343', 100, 100, 96)], cleanScan(blankPage()));
  assert.equal(code.unsure, true);
});
