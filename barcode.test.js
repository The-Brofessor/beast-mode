// barcode.js against barcodes drawn here: clean, soft, shadowed, grainy,
// upside down and small. Node's runner only; no camera.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const B = require('./barcode.js');

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const FIRST = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const flip = s => s.split('').map(c => (c === '1' ? '0' : '1')).join('');
const back = s => s.split('').reverse().join('');

// The 95 units of an EAN-13, 1 for dark, drawn from the standard's own tables.
function units(code) {
  let out = '101';
  for (let i = 0; i < 6; i++) { const l = L[Number(code[i + 1])]; out += FIRST[Number(code[0])][i] === 'L' ? l : back(flip(l)); }
  out += '01010';
  for (let i = 0; i < 6; i++) out += flip(L[Number(code[i + 7])]);
  return out + '101';
}

// A row of brightness: the barcode at `px` pixels a unit, clear space either side.
function row(code, { px = 3, quiet = 12, dark = 30, light = 225 } = {}) {
  const u = '0'.repeat(quiet) + units(code) + '0'.repeat(quiet), out = [];
  for (const c of u) for (let k = 0; k < px; k++) out.push(c === '1' ? dark : light);
  return out;
}
const blur = (a, r) => a.map((_, i) => { let s = 0, n = 0; for (let k = -r; k <= r; k++) if (a[i + k] !== undefined) { s += a[i + k]; n++; } return s / n; });
// A fixed sequence, so a failure can be run again.
function grain(a, amount) { let s = 7; return a.map(v => { s = (s * 1103515245 + 12345) % 2147483648; return Math.max(0, Math.min(255, v + (s / 2147483648 - 0.5) * 2 * amount)); }); }

const CODES = ['0016000275287', '4006381333931', '5901234123457', '0049000028911', '9780201379624', '0000000000000', '8711000366455', '3017620422003'];

test('the check digit, and a typed number', () => {
  CODES.forEach(c => assert.strictEqual(B.checkOk(c), true, c));
  assert.strictEqual(B.checkOk('016000275287'), true);     // UPC-A, 12 digits
  assert.strictEqual(B.checkOk('96385074'), true);         // EAN-8
  assert.strictEqual(B.checkOk('016000275288'), false);
  assert.strictEqual(B.checkOk('1234567'), false);
  assert.strictEqual(B.checkOk(16000275287), false);
  assert.strictEqual(B.clean(' 0160-0027 5287 '), '016000275287');
  assert.strictEqual(B.clean('016000275288'), '');
  assert.strictEqual(B.clean('abc'), '');
  assert.strictEqual(B.clean(null), '');
});

test('a clean barcode is read, at every first digit and several sizes', () => {
  CODES.forEach(c => [2, 3, 4, 7].forEach(px => assert.strictEqual(B.decodeRow(row(c, { px })), c, c + ' at ' + px + ' px')));
  // Every first digit, which is carried by the mirroring alone.
  for (let d = 0; d < 10; d++) {
    const body = d + '12345678901';
    let sum = 0;
    for (let i = 11, w = 3; i >= 0; i--, w = 4 - w) sum += Number(body[i]) * w;
    const code = body + (10 - sum % 10) % 10;
    assert.strictEqual(B.decodeRow(row(code)), code);
  }
});

test('a soft, grainy, shadowed or upside-down barcode is still read', () => {
  CODES.forEach(c => {
    assert.strictEqual(B.decodeRow(blur(row(c, { px: 4 }), 2)), c, 'soft ' + c);
    assert.strictEqual(B.decodeRow(grain(row(c, { px: 4 }), 30)), c, 'grainy ' + c);
    assert.strictEqual(B.decodeRow(row(c, { px: 3 }).slice().reverse()), c, 'upside down ' + c);
    // A shadow: the right side at under half the brightness of the left.
    const base = row(c, { px: 4 });
    assert.strictEqual(B.decodeRow(base.map((v, i) => v * (1 - 0.55 * i / base.length))), c, 'shadowed ' + c);
    // Low contrast, as through a plastic wrapper.
    assert.strictEqual(B.decodeRow(row(c, { px: 4, dark: 95, light: 160 })), c, 'faint ' + c);
    // Print that has spread: dark stripes a pixel fatter each side.
    const fat = row(c, { px: 5 }), spread = fat.map((v, i) => Math.min(v, fat[i - 1] === undefined ? v : fat[i - 1], fat[i + 1] === undefined ? v : fat[i + 1]));
    assert.strictEqual(B.decodeRow(spread), c, 'spread ' + c);
  });
});

test('nothing is read where there is no barcode', () => {
  assert.strictEqual(B.decodeRow([]), '');
  assert.strictEqual(B.decodeRow(new Array(600).fill(200)), '');
  assert.strictEqual(B.decodeRow(grain(new Array(900).fill(128), 120)), '');
  // Even stripes, like a striped shirt or a radiator.
  assert.strictEqual(B.decodeRow(Array.from({ length: 900 }, (_, i) => (Math.floor(i / 4) % 2 ? 30 : 220))), '');
  // A barcode with a stripe scratched out fails its check and is not guessed.
  const hurt = row('4006381333931', { px: 4 });
  for (let i = 200; i < 216; i++) hurt[i] = 225;
  assert.notStrictEqual(B.decodeRow(hurt), '4006381333931');
  // Many rows of grain: a false read must stay rare. None is allowed here.
  let s = 99, wrong = 0;
  for (let n = 0; n < 300; n++) {
    const noise = Array.from({ length: 700 }, () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 * 255; });
    if (B.decodeRow(noise)) wrong++;
  }
  assert.strictEqual(wrong, 0);
});

test('a camera frame: the barcode is found on a row that crosses it', () => {
  const code = '0016000275287', w = 640, h = 120, line = row(code, { px: 4 });
  const data = new Uint8ClampedArray(w * h * 4).fill(200);
  const left = Math.floor((w - line.length) / 2);
  // The barcode fills only the lower third of the frame.
  for (let y = 80; y < h; y++) for (let x = 0; x < line.length; x++) {
    const p = (y * w + left + x) * 4;
    data[p] = data[p + 1] = data[p + 2] = line[x];
  }
  assert.strictEqual(B.decodeImage(data, w, h), code);
  assert.strictEqual(B.decodeImage(new Uint8ClampedArray(w * h * 4).fill(200), w, h), '');
  assert.strictEqual(B.decodeImage(null, w, h), '');
});

test('the app ships barcode.js: the page loads it, the service worker keeps it, the iPhone build copies it', () => {
  const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
  assert.match(read('index.html'), /<script src="barcode\.js"><\/script>/);
  assert.match(read('sw.js'), /'\.\/barcode\.js'/);
  assert.match(read('native/tools/build-www.js'), /'barcode\.js'/);
  // The iPhone asks for the camera with a reason, or the app is closed by iOS.
  assert.match(read('native/ios/App/App/Info.plist'), /<key>NSCameraUsageDescription<\/key>\s*<string>[^<]{20,}<\/string>/);
});
