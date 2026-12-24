import assert from 'node:assert/strict';
import test from 'node:test';
import { LabelCodeImages, type LabelCodeSpec } from './label-code-images';

const spec: LabelCodeSpec = { format: 'barcode', width: 2, height: 40, gs1Domain: 'https://id.example', gs1Gtin: '1' };

test('many copies of one label draw its code once', async () => {
  let drawn = 0;
  const images = new LabelCodeImages(async text => { drawn++; return 'img:' + text; });
  const copies = await Promise.all(Array.from({ length: 50 }, () => images.load('M1', spec)));
  await images.load('M1', spec);
  assert.ok(copies.every(image => image === 'img:M1'));
  assert.equal(drawn, 1);
});

test('settings changed while a code is drawn never mix two versions', async () => {
  const live = { ...spec };
  let release!: () => void;
  const library = new Promise<void>(resolve => { release = resolve; });
  const images = new LabelCodeImages(async (text, used) => { await library; return `${text}/${used.format}/${used.width}`; });
  const first = images.load('M1', live);
  live.format = 'qrcode'; live.width = 3;
  const second = images.load('M1', live);
  release();
  assert.deepEqual(await Promise.all([first, second]), ['M1/barcode/2', 'M1/qrcode/3']);
  assert.equal(images.cached('M1', spec), 'M1/barcode/2');
  assert.equal(images.cached('M1', live), 'M1/qrcode/3');
});

test('a code that cannot be drawn is an error, is not kept and can be retried', async () => {
  let fail = true;
  const images = new LabelCodeImages(async () => fail ? '' : 'ok');
  await assert.rejects(images.load('Mẫu', spec), /Mẫu/);
  assert.equal(images.cached('Mẫu', spec), undefined);
  fail = false;
  assert.equal(await images.load('Mẫu', spec), 'ok');
});

test('the image cache stays bounded', async () => {
  const images = new LabelCodeImages(async text => text, undefined, 2);
  for (const text of ['a', 'b', 'c']) await images.load(text, spec);
  assert.deepEqual(['a', 'b', 'c'].map(text => images.cached(text, spec)), [undefined, 'b', 'c']);
});
