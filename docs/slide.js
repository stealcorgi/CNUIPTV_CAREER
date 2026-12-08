/* TV 홍보 도우미 — 슬라이드 그리기 (TV 플레이어와 관리 콘솔 미리보기가 같이 씀)
 *   Slide.render(item, box)  box 안에 1920×1080 슬라이드를 그리고 box 크기에 맞게 줄인다.
 *   item = { title, lines[], dept, period, target, place, apply, url, image, badge }
 *     image: 구글 드라이브 파일 ID 또는 이미지 주소. 없으면 글자 카드로 그린다.
 * qr.js 를 먼저 불러야 QR이 나온다(없으면 QR 자리를 비움). */
(function (root) {
  'use strict';

  var CSS = [
    '.sl-wrap{position:relative;overflow:hidden;background:#0b1f3a}',
    '.sl{position:absolute;left:0;top:0;width:1920px;height:1080px;transform-origin:0 0;overflow:hidden;',
    ' font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif;color:#fff;background:#0b1f3a;word-break:keep-all}',
    '.sl-bg{position:absolute;inset:-40px;background-size:cover;background-position:center;filter:blur(36px) brightness(.45)}',
    '.sl-poster{position:absolute;left:60px;top:60px;bottom:60px;width:900px;display:flex;align-items:center;justify-content:center}',
    '.sl-poster img{max-width:100%;max-height:100%;border-radius:14px;box-shadow:0 18px 60px rgba(0,0,0,.55);background:#fff}',
    '.sl-panel{position:absolute;top:60px;bottom:60px;right:60px;left:1020px;display:flex;flex-direction:column;padding-bottom:250px;overflow:hidden}',
    '.sl.text .sl-panel{left:120px;right:120px}',
    '.sl.text{background:linear-gradient(135deg,#0b1f3a 0%,#123c69 60%,#1d6f5f 100%)}',
    '.sl-badges{display:flex;gap:14px;margin-bottom:26px;flex-wrap:wrap}',
    '.sl-badge{font-size:30px;font-weight:700;padding:8px 22px;border-radius:40px;background:#ffd54a;color:#14213d}',
    '.sl-badge.dept{background:rgba(255,255,255,.16);color:#fff}',
    '.sl-title{font-size:68px;font-weight:800;line-height:1.2;margin:0 0 24px;letter-spacing:-1px}',
    '.sl.text .sl-title{font-size:96px}',
    '.sl-lines{margin:0 0 26px;padding:0;list-style:none}',
    '.sl-lines li{font-size:38px;line-height:1.4;margin:0 0 10px;padding-left:40px;position:relative}',
    '.sl-lines li:before{content:"";position:absolute;left:4px;top:22px;width:16px;height:16px;border-radius:50%;background:#ffd54a}',
    '.sl-meta{display:grid;grid-template-columns:120px 1fr;gap:10px 16px;font-size:34px;line-height:1.3;margin-top:auto}',
    '.sl-meta dt{color:#ffd54a;font-weight:700}',
    '.sl-meta dd{margin:0}',
    '.sl-foot{position:absolute;left:0;right:0;bottom:0;height:220px;display:flex;align-items:flex-end;justify-content:space-between}',
    '.sl-brand{font-size:28px;opacity:.75}',
    '.sl-qr{display:flex;align-items:center;gap:20px;font-size:30px;font-weight:700}',
    '.sl-qr .q{width:200px;height:200px;background:#fff;border-radius:12px;padding:8px}',
    '.sl-qr .q svg{width:100%;height:100%;display:block}'
  ].join('\n');

  function injectCss() {
    if (document.getElementById('sl-css')) return;
    var s = document.createElement('style');
    s.id = 'sl-css'; s.textContent = CSS;
    document.head.appendChild(s);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function imageUrl(v) {
    if (!v) return '';
    v = String(v).trim();
    if (/^[\w-]{20,}$/.test(v)) return 'https://drive.google.com/thumbnail?id=' + v + '&sz=w1920';
    var m = v.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]+)/);
    return m ? 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w1920' : v;
  }

  function html(it) {
    var img = imageUrl(it.image), meta = '';
    [['기간', it.period], ['대상', it.target], ['장소', it.place], ['신청', it.apply]].forEach(function (p) {
      if (p[1]) meta += '<dt>' + p[0] + '</dt><dd>' + esc(p[1]) + '</dd>';
    });
    var badges = '';
    if (it.badge) badges += '<span class="sl-badge">' + esc(it.badge) + '</span>';
    if (it.dept) badges += '<span class="sl-badge dept">' + esc(it.dept) + '</span>';
    var lines = (it.lines || []).filter(Boolean).slice(0, 3).map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('');
    var qr = '';
    if (it.url && root.QR) {
      try { qr = '<div class="sl-qr"><span>자세히 보기</span><div class="q">' + root.QR.svg(it.url, { ecl: 'M', margin: 1 }) + '</div></div>'; }
      catch (e) { qr = ''; }
    }
    return (img ? '<div class="sl-bg" style="background-image:url(\'' + esc(img) + '\')"></div>' +
                  '<div class="sl-poster"><img src="' + esc(img) + '" alt=""></div>' : '') +
      '<div class="sl-panel">' +
        (badges ? '<div class="sl-badges">' + badges + '</div>' : '') +
        '<h1 class="sl-title">' + esc(it.title || '제목 확인 필요') + '</h1>' +
        (lines ? '<ul class="sl-lines">' + lines + '</ul>' : '') +
        (meta ? '<dl class="sl-meta">' + meta + '</dl>' : '') +
        '<div class="sl-foot"><div class="sl-brand">전남대학교 · TV 홍보 도우미</div>' + qr + '</div>' +
      '</div>';
  }

  function fit(box, sl) {
    var w = box.clientWidth || 1920, h = box.clientHeight || 1080;
    var k = Math.min(w / 1920, h / 1080);
    sl.style.transform = 'translate(' + (w - 1920 * k) / 2 + 'px,' + (h - 1080 * k) / 2 + 'px) scale(' + k + ')';
  }

  /* 그린 뒤 이미지가 다 뜨면 resolve(true), 이미지가 깨지면 resolve(false) */
  function render(item, box) {
    injectCss();
    box.classList.add('sl-wrap');
    box.innerHTML = '';
    var sl = document.createElement('div');
    sl.className = 'sl' + (imageUrl(item.image) ? '' : ' text');
    sl.innerHTML = html(item);
    box.appendChild(sl);
    fit(box, sl);
    if (!box.__slResize) {
      box.__slResize = true;
      root.addEventListener('resize', function () { var s = box.querySelector('.sl'); if (s) fit(box, s); });
    }
    var img = sl.querySelector('.sl-poster img');
    if (!img) return Promise.resolve(true);
    return new Promise(function (resolve) {
      var done = false;
      function end(ok) { if (!done) { done = true; resolve(ok); } }
      img.onload = function () { end(true); };
      img.onerror = function () { end(false); };
      setTimeout(function () { end(img.complete && img.naturalWidth > 0); }, 20000);
    });
  }

  root.Slide = { render: render, imageUrl: imageUrl };
})(this);
