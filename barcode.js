/* Reading a food's barcode from the camera (food log stage 2, 2026-12-06).

   The picture never leaves the phone: this file turns a camera frame into
   the number under the bars, and the number is all that is sent on.

   It reads EAN-13 and UPC-A, the barcodes on packaged food. UPC-A is EAN-13
   with a leading 0, so both come back as 13 digits. Small UPC-E and EAN-8
   barcodes are not read here; the app lets the number be typed instead.

   How a barcode is laid out, left to right, in units of the thinnest bar:
     start guard (bar, space, bar: 1 1 1), six digits, centre guard
     (1 1 1 1 1), six digits, end guard (1 1 1). Every digit is four stripes
     adding up to 7 units. That is 59 stripes and 95 units in all. The first
     of the 13 digits is not drawn: it is told by which of the left six
     digits are drawn mirrored.

   A classic script, like beast-core.js: window.BeastBarcode in the app,
   module.exports under Node's test runner. No camera or page code here. */
(function (root) {
  'use strict';

  // Stripe widths for the digits 0 to 9.
  var WIDTHS = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112']
    .map(function (s) { return s.split('').map(Number); });
  // Which left digits are mirrored (G) tells the first digit.
  var FIRST = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  var STRIPES = 59, UNITS = 95;
  var MAX_DIGIT_ERR = 1.5;       // units of misfit allowed in one digit
  var MAX_MEAN_ERR = 0.75;       // and on average across the twelve

  // The last digit checks the rest: from the right, weights 3, 1, 3, 1.
  function checkOk(s) {
    if (typeof s !== 'string' || !/^\d+$/.test(s) || [8, 12, 13, 14].indexOf(s.length) === -1) return false;
    var sum = 0;
    for (var i = s.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(s.charAt(i)) * w;
    return (10 - sum % 10) % 10 === Number(s.charAt(s.length - 1));
  }

  // A typed barcode number with its spaces and dashes off, or '' when it is not one.
  function clean(code) {
    var s = String(typeof code === 'string' || typeof code === 'number' ? code : '').replace(/[\s-]/g, '');
    return checkOk(s) ? s : '';
  }

  // One digit from four stripes. mirrored: also try the pattern back to front.
  function digitOf(w, at, mirrored) {
    var total = w[at] + w[at + 1] + w[at + 2] + w[at + 3];
    if (!(total > 0)) return null;
    var unit = total / 7, best = null;
    for (var d = 0; d < 10; d++) {
      for (var g = 0; g < (mirrored ? 2 : 1); g++) {
        var err = 0;
        for (var k = 0; k < 4; k++) err += Math.abs(w[at + k] / unit - WIDTHS[d][g ? 3 - k : k]);
        if (!best || err < best.err) best = { d: d, g: g, err: err };
      }
    }
    return best && best.err <= MAX_DIGIT_ERR ? best : null;
  }

  // Stripe widths, starting at any dark stripe, read as a barcode or ''.
  function decodeStripes(widths, darkFirst) {
    for (var i = darkFirst ? 0 : 1; i + STRIPES <= widths.length; i += 2) {
      var total = 0, j;
      for (j = 0; j < STRIPES; j++) total += widths[i + j];
      var unit = total / UNITS;
      if (unit < 0.9) continue;
      // Clear space either side, as a barcode has.
      if (i > 0 && widths[i - 1] < 3 * unit) continue;
      if (i + STRIPES < widths.length && widths[i + STRIPES] < 3 * unit) continue;
      // The guards are single units. They also show how much a soft picture
      // has fattened the dark stripes, which is then taken back off.
      var darks = [0, 2, 28, 30, 56, 58], lights = [1, 27, 29, 31], dk = 0, lt = 0, ok = true;
      darks.forEach(function (o) { dk += widths[i + o]; if (widths[i + o] > 2.6 * unit) ok = false; });
      lights.forEach(function (o) { lt += widths[i + o]; if (widths[i + o] > 2.6 * unit) ok = false; });
      if (!ok) continue;
      var grow = (dk / darks.length - lt / lights.length) / 2;
      var w = new Array(STRIPES);
      for (j = 0; j < STRIPES; j++) w[j] = Math.max(0.2, widths[i + j] + (j % 2 === 0 ? -grow : grow));

      var digits = '', parity = '', err = 0, got;
      for (j = 0; j < 6 && ok; j++) {
        got = digitOf(w, 3 + 4 * j, true);
        if (!got) { ok = false; break; }
        digits += got.d; parity += got.g ? 'G' : 'L'; err += got.err;
      }
      for (j = 0; j < 6 && ok; j++) {
        got = digitOf(w, 32 + 4 * j, false);
        if (!got) { ok = false; break; }
        digits += got.d; err += got.err;
      }
      if (!ok || err / 12 > MAX_MEAN_ERR) continue;
      var first = FIRST.indexOf(parity);
      if (first === -1) continue;
      var code = first + digits;
      if (checkOk(code)) return code;
    }
    return '';
  }

  // A row of dark (1) and light (0) as stripe widths.
  function stripesOf(bits) {
    var widths = [], run = 1;
    for (var x = 1; x < bits.length; x++) {
      if (bits[x] === bits[x - 1]) run++;
      else { widths.push(run); run = 1; }
    }
    widths.push(run);
    return { widths: widths, darkFirst: bits[0] === 1 };
  }

  function readBits(bits) {
    var s = stripesOf(bits);
    var code = decodeStripes(s.widths, s.darkFirst);
    if (code) return code;
    // Upside down: the same stripes from the other end.
    var n = s.widths.length;
    var lastDark = s.darkFirst ? n % 2 === 1 : n % 2 === 0;
    return decodeStripes(s.widths.slice().reverse(), lastDark);
  }

  /* One row of brightness (0 dark to 255 light) as a barcode, or ''. Dark is
     judged twice: against the brightness nearby, which copes with a shadow
     across the pack, then against the whole row. */
  function decodeRow(lum) {
    var n = lum.length;
    if (n < 120) return '';
    var x, bits = new Uint8Array(n);
    var sums = new Float64Array(n + 1);
    for (x = 0; x < n; x++) sums[x + 1] = sums[x] + lum[x];
    var r = Math.max(12, Math.floor(n / 10));
    for (x = 0; x < n; x++) {
      var a = Math.max(0, x - r), b = Math.min(n, x + r + 1);
      bits[x] = lum[x] < (sums[b] - sums[a]) / (b - a) * 0.9 ? 1 : 0;
    }
    var code = readBits(bits);
    if (code) return code;
    var sorted = Array.prototype.slice.call(lum).sort(function (p, q) { return p - q; });
    var lo = sorted[Math.floor(n * 0.05)], hi = sorted[Math.floor(n * 0.95)];
    if (hi - lo < 30) return '';
    var mid = (lo + hi) / 2;
    for (x = 0; x < n; x++) bits[x] = lum[x] < mid ? 1 : 0;
    return readBits(bits);
  }

  /* A camera frame (canvas RGBA bytes) as a barcode, or ''. Several rows
     across the picture are tried, each averaged over three lines of pixels
     to quiet the grain. The barcode must lie across the picture. */
  function decodeImage(data, width, height) {
    if (!data || width < 120 || height < 3) return '';
    var at = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88];
    var lum = new Float32Array(width);
    for (var k = 0; k < at.length; k++) {
      var y = Math.min(height - 2, Math.max(1, Math.round(height * at[k])));
      for (var x = 0; x < width; x++) {
        var sum = 0;
        for (var dy = -1; dy <= 1; dy++) {
          var p = ((y + dy) * width + x) * 4;
          sum += data[p] * 2 + data[p + 1] * 5 + data[p + 2];
        }
        lum[x] = sum / 24;
      }
      var code = decodeRow(lum);
      if (code) return code;
    }
    return '';
  }

  var api = { checkOk: checkOk, clean: clean, decodeRow: decodeRow, decodeImage: decodeImage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BeastBarcode = api;
})(typeof window !== 'undefined' ? window : this);
