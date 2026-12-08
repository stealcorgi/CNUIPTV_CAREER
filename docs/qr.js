/* 작은 QR 코드 생성기 (바이트 모드, 버전 1–40). 외부 라이브러리 없이 TV·콘솔에서 같이 씀.
 *   QR.matrix(text, {ecl:'M', mask:n, version:v}) → { size, rows: [[true/false…]…], version, mask }
 *   QR.svg(text, {ecl:'M', margin:2}) → '<svg …>' 문자열
 * 검증: python qrcode 라이브러리와 같은 버전·마스크로 모듈 배열이 일치하는지 tests/qr_test.js 로 확인. */
(function (root) {
  'use strict';
  var RS=[[1,26,19],[1,26,16],[1,26,13],[1,26,9],[1,44,34],[1,44,28],[1,44,22],[1,44,16],[1,70,55],[1,70,44],[2,35,17],[2,35,13],[1,100,80],[2,50,32],[2,50,24],[4,25,9],[1,134,108],[2,67,43],[2,33,15,2,34,16],[2,33,11,2,34,12],[2,86,68],[4,43,27],[4,43,19],[4,43,15],[2,98,78],[4,49,31],[2,32,14,4,33,15],[4,39,13,1,40,14],[2,121,97],[2,60,38,2,61,39],[4,40,18,2,41,19],[4,40,14,2,41,15],[2,146,116],[3,58,36,2,59,37],[4,36,16,4,37,17],[4,36,12,4,37,13],[2,86,68,2,87,69],[4,69,43,1,70,44],[6,43,19,2,44,20],[6,43,15,2,44,16],[4,101,81],[1,80,50,4,81,51],[4,50,22,4,51,23],[3,36,12,8,37,13],[2,116,92,2,117,93],[6,58,36,2,59,37],[4,46,20,6,47,21],[7,42,14,4,43,15],[4,133,107],[8,59,37,1,60,38],[8,44,20,4,45,21],[12,33,11,4,34,12],[3,145,115,1,146,116],[4,64,40,5,65,41],[11,36,16,5,37,17],[11,36,12,5,37,13],[5,109,87,1,110,88],[5,65,41,5,66,42],[5,54,24,7,55,25],[11,36,12,7,37,13],[5,122,98,1,123,99],[7,73,45,3,74,46],[15,43,19,2,44,20],[3,45,15,13,46,16],[1,135,107,5,136,108],[10,74,46,1,75,47],[1,50,22,15,51,23],[2,42,14,17,43,15],[5,150,120,1,151,121],[9,69,43,4,70,44],[17,50,22,1,51,23],[2,42,14,19,43,15],[3,141,113,4,142,114],[3,70,44,11,71,45],[17,47,21,4,48,22],[9,39,13,16,40,14],[3,135,107,5,136,108],[3,67,41,13,68,42],[15,54,24,5,55,25],[15,43,15,10,44,16],[4,144,116,4,145,117],[17,68,42],[17,50,22,6,51,23],[19,46,16,6,47,17],[2,139,111,7,140,112],[17,74,46],[7,54,24,16,55,25],[34,37,13],[4,151,121,5,152,122],[4,75,47,14,76,48],[11,54,24,14,55,25],[16,45,15,14,46,16],[6,147,117,4,148,118],[6,73,45,14,74,46],[11,54,24,16,55,25],[30,46,16,2,47,17],[8,132,106,4,133,107],[8,75,47,13,76,48],[7,54,24,22,55,25],[22,45,15,13,46,16],[10,142,114,2,143,115],[19,74,46,4,75,47],[28,50,22,6,51,23],[33,46,16,4,47,17],[8,152,122,4,153,123],[22,73,45,3,74,46],[8,53,23,26,54,24],[12,45,15,28,46,16],[3,147,117,10,148,118],[3,73,45,23,74,46],[4,54,24,31,55,25],[11,45,15,31,46,16],[7,146,116,7,147,117],[21,73,45,7,74,46],[1,53,23,37,54,24],[19,45,15,26,46,16],[5,145,115,10,146,116],[19,75,47,10,76,48],[15,54,24,25,55,25],[23,45,15,25,46,16],[13,145,115,3,146,116],[2,74,46,29,75,47],[42,54,24,1,55,25],[23,45,15,28,46,16],[17,145,115],[10,74,46,23,75,47],[10,54,24,35,55,25],[19,45,15,35,46,16],[17,145,115,1,146,116],[14,74,46,21,75,47],[29,54,24,19,55,25],[11,45,15,46,46,16],[13,145,115,6,146,116],[14,74,46,23,75,47],[44,54,24,7,55,25],[59,46,16,1,47,17],[12,151,121,7,152,122],[12,75,47,26,76,48],[39,54,24,14,55,25],[22,45,15,41,46,16],[6,151,121,14,152,122],[6,75,47,34,76,48],[46,54,24,10,55,25],[2,45,15,64,46,16],[17,152,122,4,153,123],[29,74,46,14,75,47],[49,54,24,10,55,25],[24,45,15,46,46,16],[4,152,122,18,153,123],[13,74,46,32,75,47],[48,54,24,14,55,25],[42,45,15,32,46,16],[20,147,117,4,148,118],[40,75,47,7,76,48],[43,54,24,22,55,25],[10,45,15,67,46,16],[19,148,118,6,149,119],[18,75,47,31,76,48],[34,54,24,34,55,25],[20,45,15,61,46,16]];
var ALIGN=[[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50],[6,30,54],[6,32,58],[6,34,62],[6,26,46,66],[6,26,48,70],[6,26,50,74],[6,30,54,78],[6,30,56,82],[6,30,58,86],[6,34,62,90],[6,28,50,72,94],[6,26,50,74,98],[6,30,54,78,102],[6,28,54,80,106],[6,32,58,84,110],[6,30,58,86,114],[6,34,62,90,118],[6,26,50,74,98,122],[6,30,54,78,102,126],[6,26,52,78,104,130],[6,30,56,82,108,134],[6,34,60,86,112,138],[6,30,58,86,114,142],[6,34,62,90,118,146],[6,30,54,78,102,126,150],[6,24,50,76,102,128,154],[6,28,54,80,106,132,158],[6,32,58,84,110,136,162],[6,26,54,82,110,138,166],[6,30,58,86,114,142,170]];
  var ECL = { L: 0, M: 1, Q: 2, H: 3 }, ECL_BITS = { L: 1, M: 0, Q: 3, H: 2 };

  var EXP = new Array(256), LOG = new Array(256);
  (function () { var x = 1; for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } EXP[255] = EXP[0]; })();
  function gmul(a, b) { return a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0; }

  function blocks(v, ecl) {
    var t = RS[(v - 1) * 4 + ECL[ecl]], out = [];
    for (var i = 0; i < t.length; i += 3) for (var k = 0; k < t[i]; k++) out.push({ total: t[i + 1], data: t[i + 2] });
    return out;
  }
  function capacity(v, ecl) { return blocks(v, ecl).reduce(function (s, b) { return s + b.data; }, 0); }

  function utf8(s) {
    var out = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length) { c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00); }
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | c >> 6, 0x80 | c & 63);
      else if (c < 0x10000) out.push(0xe0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63);
      else out.push(0xf0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
    }
    return out;
  }

  function codewords(bytes, v, ecl) {
    var bits = [];
    function put(n, len) { for (var i = len - 1; i >= 0; i--) bits.push((n >>> i) & 1); }
    put(4, 4); put(bytes.length, v < 10 ? 8 : 16);
    bytes.forEach(function (b) { put(b, 8); });
    var limit = capacity(v, ecl) * 8;
    for (var i = 0; i < 4 && bits.length < limit; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    var data = [];
    for (i = 0; i < bits.length; i += 8) { var x = 0; for (var k = 0; k < 8; k++) x = x << 1 | bits[i + k]; data.push(x); }
    for (var p = 0; data.length < limit / 8; p++) data.push(p % 2 ? 0x11 : 0xec);

    var bl = blocks(v, ecl), dcs = [], ecs = [], off = 0;
    bl.forEach(function (b) {
      var d = data.slice(off, off + b.data); off += b.data;
      var n = b.total - b.data, gen = [1];
      for (var i = 0; i < n; i++) {                 // (x - α^i) 곱
        var g = new Array(gen.length + 1).fill(0);
        for (var j = 0; j < gen.length; j++) { g[j] ^= gen[j]; g[j + 1] ^= gmul(gen[j], EXP[i]); }
        gen = g;
      }
      var rem = d.concat(new Array(n).fill(0));
      for (i = 0; i < d.length; i++) {
        var c = rem[i];
        if (c) for (j = 0; j < gen.length; j++) rem[i + j] ^= gmul(gen[j], c);
      }
      dcs.push(d); ecs.push(rem.slice(d.length));
    });
    var out = [];
    function weave(arr) {
      var m = Math.max.apply(null, arr.map(function (a) { return a.length; }));
      for (var i = 0; i < m; i++) arr.forEach(function (a) { if (i < a.length) out.push(a[i]); });
    }
    weave(dcs); weave(ecs);
    return out;
  }

  function bch(data, g) {
    function digit(x) { var n = 0; while (x) { n++; x >>>= 1; } return n; }
    var d = data << (digit(g) - 1);
    while (digit(d) - digit(g) >= 0) d ^= g << (digit(d) - digit(g));
    return (data << (digit(g) - 1)) | d;
  }

  var MASKS = [
    function (i, j) { return (i + j) % 2 === 0; },
    function (i) { return i % 2 === 0; },
    function (i, j) { return j % 3 === 0; },
    function (i, j) { return (i + j) % 3 === 0; },
    function (i, j) { return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0; },
    function (i, j) { return (i * j) % 2 + (i * j) % 3 === 0; },
    function (i, j) { return ((i * j) % 2 + (i * j) % 3) % 2 === 0; },
    function (i, j) { return ((i * j) % 3 + (i + j) % 2) % 2 === 0; }
  ];

  function build(v, ecl, mask, data) {
    var n = v * 4 + 17, m = [];
    for (var r = 0; r < n; r++) m.push(new Array(n).fill(null));
    function probe(row, col) {
      for (var r = -1; r <= 7; r++) for (var c = -1; c <= 7; c++) {
        if (row + r < 0 || row + r >= n || col + c < 0 || col + c >= n) continue;
        m[row + r][col + c] = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6)) ||
                              (r >= 2 && r <= 4 && c >= 2 && c <= 4);
      }
    }
    probe(0, 0); probe(n - 7, 0); probe(0, n - 7);
    var pos = ALIGN[v - 1];
    pos.forEach(function (row) { pos.forEach(function (col) {
      if (m[row][col] !== null) return;
      for (var r = -2; r <= 2; r++) for (var c = -2; c <= 2; c++)
        m[row + r][col + c] = r === -2 || r === 2 || c === -2 || c === 2 || (r === 0 && c === 0);
    }); });
    for (r = 8; r < n - 8; r++) { if (m[r][6] === null) m[r][6] = r % 2 === 0; if (m[6][r] === null) m[6][r] = r % 2 === 0; }

    var fmt = bch(ECL_BITS[ecl] << 3 | mask, 0x537) ^ 0x5412;
    for (var i = 0; i < 15; i++) {
      var b = (fmt >> i & 1) === 1;
      if (i < 6) m[i][8] = b; else if (i < 8) m[i + 1][8] = b; else m[n - 15 + i][8] = b;
      if (i < 8) m[8][n - i - 1] = b; else if (i < 9) m[8][15 - i] = b; else m[8][14 - i] = b;
    }
    m[n - 8][8] = true;
    if (v >= 7) {
      var vb = bch(v, 0x1f25);
      for (i = 0; i < 18; i++) {
        b = (vb >> i & 1) === 1;
        m[Math.floor(i / 3)][i % 3 + n - 11] = b;
        m[i % 3 + n - 11][Math.floor(i / 3)] = b;
      }
    }

    var inc = -1, row = n - 1, bit = 7, idx = 0, f = MASKS[mask];
    for (var c0 = n - 1; c0 > 0; c0 -= 2) {
      var col = c0 <= 6 ? c0 - 1 : c0;            // 세로 타이밍 열(6) 건너뛰기
      for (;;) {
        for (var c = 0; c < 2; c++) {
          var cc = col - c;
          if (m[row][cc] === null) {
            var dark = idx < data.length && ((data[idx] >> bit) & 1) === 1;
            if (f(row, cc)) dark = !dark;
            m[row][cc] = dark;
            if (--bit < 0) { idx++; bit = 7; }
          }
        }
        row += inc;
        if (row < 0 || row >= n) { row -= inc; inc = -inc; break; }
      }
    }
    return m;
  }

  function penalty(m) {
    var n = m.length, p = 0, r, c, k;
    for (r = 0; r < n; r++) for (var pass = 0; pass < 2; pass++) {       // 규칙 1: 같은 색 5칸 이상 연속
      var run = 1;
      for (c = 1; c <= n; c++) {
        var same = c < n && (pass ? m[c][r] === m[c - 1][r] : m[r][c] === m[r][c - 1]);
        if (same) run++; else { if (run >= 5) p += run - 2; run = 1; }
      }
    }
    for (r = 0; r < n - 1; r++) for (c = 0; c < n - 1; c++) {            // 규칙 2: 2x2 같은 색
      var v0 = m[r][c];
      if (v0 === m[r][c + 1] && v0 === m[r + 1][c] && v0 === m[r + 1][c + 1]) p += 3;
    }
    var pat = [true, false, true, true, true, false, true];               // 규칙 3: 1011101 + 흰 4칸
    for (r = 0; r < n; r++) for (c = 0; c + 7 <= n; c++) for (pass = 0; pass < 2; pass++) {
      var ok = true;
      for (k = 0; k < 7 && ok; k++) ok = (pass ? m[c + k][r] : m[r][c + k]) === pat[k];
      if (!ok) continue;
      var white = function (a, b) { for (var t = a; t < b; t++) { if (t < 0 || t >= n) continue; if (pass ? m[t][r] : m[r][t]) return false; } return true; };
      if (white(c - 4, c) || white(c + 7, c + 11)) p += 40;
    }
    var dark = 0;                                                          // 규칙 4: 검은 칸 비율
    for (r = 0; r < n; r++) for (c = 0; c < n; c++) if (m[r][c]) dark++;
    p += Math.floor(Math.abs(dark * 100 / (n * n) - 50) / 5) * 10;
    return p;
  }

  function matrix(text, opt) {
    opt = opt || {};
    var ecl = opt.ecl || 'M', bytes = utf8(String(text)), v = opt.version;
    if (!v) for (v = 1; v <= 40; v++) if (capacity(v, ecl) * 8 >= 4 + (v < 10 ? 8 : 16) + bytes.length * 8) break;
    if (v > 40) throw new Error('QR: 글자가 너무 많음');
    var data = codewords(bytes, v, ecl), best = null, bestMask = 0;
    var masks = opt.mask != null ? [opt.mask] : [0, 1, 2, 3, 4, 5, 6, 7];
    masks.forEach(function (k) {
      var mm = build(v, ecl, k, data), s = masks.length > 1 ? penalty(mm) : 0;
      if (!best || s < best.s) { best = { m: mm, s: s }; bestMask = k; }
    });
    return { size: best.m.length, rows: best.m, version: v, mask: bestMask };
  }

  function svg(text, opt) {
    opt = opt || {};
    var q = matrix(text, opt), mg = opt.margin == null ? 2 : opt.margin, n = q.size + mg * 2, d = '';
    for (var r = 0; r < q.size; r++) for (var c = 0; c < q.size; c++)
      if (q.rows[r][c]) d += 'M' + (c + mg) + ' ' + (r + mg) + 'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + ' ' + n + '" shape-rendering="crispEdges">' +
           '<rect width="' + n + '" height="' + n + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }

  var api = { matrix: matrix, svg: svg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.QR = api;
})(this);
