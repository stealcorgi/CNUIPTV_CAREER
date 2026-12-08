// node tests/qr_test.js <json from python> : compare our matrices with python qrcode
var QR = require('../docs/qr.js'), cases = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8')), bad = 0;
cases.forEach(function (t) {
  var q = QR.matrix(t.text, { ecl: t.ecl, mask: t.mask, version: t.version });
  var a = q.rows.map(function (r) { return r.map(function (x) { return x ? 1 : 0; }).join(''); }).join('\n');
  if (a !== t.rows) { bad++; console.log('MISMATCH', t.ecl, 'v' + t.version, 'mask' + t.mask, t.text.slice(0, 30)); }
});
console.log(cases.length - bad + '/' + cases.length + ' match');
process.exit(bad ? 1 : 0);
