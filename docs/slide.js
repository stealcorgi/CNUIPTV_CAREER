/* CNU IPTV 도우미 — 슬라이드 그리기 (TV 플레이어와 관리 콘솔 미리보기가 같이 씀)
 *   Slide.render(item, box)  box 안에 1920×1080 슬라이드를 그리고 box 크기에 맞게 줄인다.
 *   item = { title, lines[], dept, period, target, place, apply, url, image, badge, template }
 *     image: 구글 드라이브 파일 ID 또는 이미지 주소. 없으면 글자 카드로 그린다.
 *     template: 기본 템플릿 이름(Slide.BUILTIN 의 키) 또는 부서가 만든 템플릿 객체
 *               { name, bg(배경 이미지: 드라이브 ID/주소), bgColor(바탕색), color(글자색), accent(강조색), layout('split'|'poster'|'custom'),
 *                 area(글자) / posterArea / titleArea: {x,y,w,h} 화면 대비 %
 *                 tags: [{text}] 늘 붙이는 태그(최대 4개, 자리는 자동), dday: 마감 D-day 표시, hide: {title,body,tag(자동 분류),poster,qr} 끈 요소
 *                 perSlide: 한 화면에 보여줄 홍보 수 1|2|3|4|'auto', qrUrl: 모든 글의 QR을 이 주소로 }
 *   item.qr: 이 글만 QR을 다른 주소로 (예: 업체 채용 공고 → 기업 홈페이지). 우선순위 item.qr > template.qrUrl > item.url
 *   Slide.render({ kind:'묶음', group:[item…], template }) → 한 화면에 2·3·4개를 칸으로 나눠 그림 — 올린 템플릿 파일을 AI가 읽어 글자·포스터 자리를 정한 값 }
 * 이 파일을 고치면 docs/index.html 과 apps-script/Console.html 의 ?v= 값도 같이 올린다(브라우저가 옛 파일을 쓰지 않게).
 * qr.js 를 먼저 불러야 QR이 나온다(없으면 QR 자리를 비움). */
(function (root) {
  'use strict';

  /* 이 파일이 있는 주소 (콘솔은 다른 사이트에서 불러오므로 템플릿 그림 주소를 절대주소로) */
  var BASE = (function () {
    var s = document.currentScript && document.currentScript.src;
    return s ? s.replace(/[^\/]*$/, '') : '';
  })();

  /* 바탕 색 묶음: 사용자가 직접 만드는 템플릿의 '바탕'으로만 쓴다 */
  var BASES = {
    navy:   { name: '기본 (남색)',     color: '#ffffff', accent: '#ffd54a', ink: '#14213d', bg: '#0b1f3a',
              card: 'linear-gradient(135deg,#0b1f3a 0%,#123c69 60%,#1d6f5f 100%)', bright: '.45', layout: 'split' },
    green:  { name: '전남대 초록',     color: '#ffffff', accent: '#f4c542', ink: '#123524', bg: '#0f3d2e',
              card: 'linear-gradient(135deg,#0c3326 0%,#14553d 55%,#2e7d4f 100%)', bright: '.42', layout: 'split' },
    light:  { name: '밝은 흰색',       color: '#14213d', accent: '#1d4ed8', ink: '#ffffff', bg: '#f4f6fa',
              card: 'linear-gradient(135deg,#ffffff 0%,#eef3fb 60%,#e3ecfa 100%)', bright: '1.25', layout: 'split', soft: true },
    poster: { name: '포스터 크게',     color: '#ffffff', accent: '#ffd54a', ink: '#14213d', bg: '#0b1f3a',
              card: 'linear-gradient(135deg,#0b1f3a 0%,#123c69 60%,#1d6f5f 100%)', bright: '.40', layout: 'poster' }
  };

  var CSS = [
    '.sl-wrap{position:relative;overflow:hidden;background:#0b1f3a}',
    '.sl{position:absolute;left:0;top:0;width:1920px;height:1080px;transform-origin:0 0;overflow:hidden;',
    ' font-family:"KoPubDotum","Malgun Gothic","Apple SD Gothic Neo",sans-serif;color:var(--c);background:var(--bg);word-break:keep-all}',
    '.sl-bg{position:absolute;inset:-40px;background-size:cover;background-position:center;filter:blur(36px) brightness(var(--bri))}',
    '.sl.soft .sl-bg{opacity:.35}',
    '.sl-custom{position:absolute;inset:0;background-size:cover;background-position:center}',
    '.sl-poster{position:absolute;left:60px;top:60px;bottom:60px;width:900px;display:flex;align-items:center;justify-content:center}',
    '.sl-poster img{max-width:100%;max-height:100%;border-radius:14px;box-shadow:0 18px 60px rgba(0,0,0,.45);background:#fff}',
    '.sl-panel{position:absolute;top:60px;bottom:60px;right:60px;left:1020px;display:flex;flex-direction:column;padding-bottom:250px;overflow:hidden}',
    '.sl.text .sl-panel{left:120px;right:120px}',
    '.sl.text{background:var(--card)}',
    '.sl-badges{display:flex;gap:14px;margin-bottom:26px;flex-wrap:wrap}',
    '.sl-badge{font-size:30px;font-weight:700;padding:8px 22px;border-radius:40px;background:var(--a);color:var(--ai)}',
    '.sl-badge.dept{background:rgba(127,127,127,.22);color:var(--c)}',
    '.sl-title{font-size:68px;font-weight:800;line-height:1.2;margin:0 0 24px;letter-spacing:-1px}',
    '.sl.text .sl-title{font-size:96px}',
    '.sl-lines{margin:0 0 26px;padding:0;list-style:none}',
    '.sl-lines li{font-size:38px;line-height:1.4;margin:0 0 10px;padding-left:40px;position:relative}',
    '.sl-lines li:before{content:"";position:absolute;left:4px;top:22px;width:16px;height:16px;border-radius:50%;background:var(--a)}',
    '.sl-meta{display:grid;grid-template-columns:120px 1fr;gap:10px 16px;font-size:34px;line-height:1.3;margin-top:auto}',
    '.sl-meta dt{color:var(--a);font-weight:700}',
    '.sl-meta dd{margin:0}',
    '.sl-foot{position:absolute;left:0;right:0;bottom:0;height:220px;display:flex;align-items:flex-end;justify-content:space-between}',
    '.sl-brand{font-size:28px;opacity:.75}',
    '.sl-qr{display:flex;align-items:center;gap:20px;font-size:30px;font-weight:700}',
    '.sl-qr .q{width:200px;height:200px;background:#fff;border-radius:12px;padding:8px;box-shadow:0 4px 18px rgba(0,0,0,.18)}',
    '.sl-qr .q svg{width:100%;height:100%;display:block}',
    /* 포스터 크게: 포스터가 화면 대부분, 오른쪽은 핵심만 */
    '.sl.lay-poster .sl-poster{left:40px;top:40px;bottom:40px;width:1200px}',
    '.sl.lay-poster .sl-panel{left:1290px;right:50px;top:50px;bottom:50px;padding-bottom:220px}',
    '.sl.lay-poster .sl-title{font-size:52px}',
    '.sl.lay-poster .sl-lines li{font-size:31px}',
    '.sl.lay-poster .sl-lines li:before{top:17px;width:13px;height:13px}',
    '.sl.lay-poster .sl-meta{grid-template-columns:1fr;gap:2px;font-size:30px}',
    '.sl.lay-poster .sl-meta dd{margin:0 0 10px}',
    '.sl.lay-poster .sl-brand{display:none}',
    '.sl.lay-poster .sl-qr .q{width:170px;height:170px}',
    '.sl.lay-custom .sl-brand{display:none}',
    '.sl-tbox{position:absolute;display:flex;align-items:center;justify-content:center;text-align:center;overflow:hidden}',
    '.sl-tbox .sl-title{margin:0;line-height:1.15;width:100%}',
    '.sl-lines.many li{font-size:31px;line-height:1.3;margin-bottom:6px}',
    '.sl-lines.many li:before{top:16px;width:13px;height:13px}',
    '.sl-trow{position:absolute;z-index:2;display:flex;align-items:center;justify-content:center;gap:.4em;overflow:hidden}',
    '.sl-trow .sl-badge{font-size:1em;line-height:1.3;font-weight:800;padding:.2em .7em;white-space:nowrap}',
    '.sl-badge.ctag{white-space:nowrap}',
    '.lay-custom .sl-badges{gap:.4em}',
    '.lay-custom .sl-badges .sl-badge{font-size:1em;padding:.25em .72em;white-space:nowrap}',
    '.lay-custom .sl-lines,.lay-custom .sl-meta{margin-right:var(--qr,0px)}',
    '.sl-qbox{position:absolute;z-index:3}',
    '.sl-qbox .q{width:100%;height:100%;box-sizing:border-box;background:#fff;border-radius:12px;padding:8px;box-shadow:0 4px 18px rgba(0,0,0,.18)}',
    '.sl-qbox svg{width:100%;height:100%;display:block}',
    /* PPT 한 장 / 영상 미리보기: 화면 가득 */
    '.sl-full{position:absolute;inset:0;background:#000 center/contain no-repeat}',
    '.sl-play{position:absolute;left:50%;top:50%;width:220px;height:220px;margin:-110px 0 0 -110px;border-radius:50%;background:rgba(0,0,0,.55);',
    ' color:#fff;font-size:120px;line-height:220px;text-align:center}',
    /* 한 화면에 여러 건 (2·3·4개) */
    '.sl-cell{position:absolute;display:flex;gap:4%;align-items:stretch;box-sizing:border-box;padding:2.2%;border-radius:22px;background:var(--cellbg);overflow:hidden}',
    '.sl-cimg{flex:0 0 36%;display:flex;align-items:center;justify-content:center}',
    '.sl-cimg img{max-width:100%;max-height:100%;border-radius:10px;box-shadow:0 8px 26px rgba(0,0,0,.3);background:#fff}',
    '.sl-cell.tall{flex-direction:column;gap:3%}',
    '.sl-cell.tall .sl-cimg{flex:0 0 52%;min-height:0}',
    '.sl-cb{flex:1;min-width:0;display:flex;flex-direction:column;gap:.45em;overflow:hidden}',
    '.sl-cb .sl-badge{align-self:flex-start;font-size:.62em;padding:.2em .8em}',
    '.sl-cb h2{margin:0;font-size:1.25em;line-height:1.2;font-weight:800;letter-spacing:-.5px}',
    '.sl-cb p{margin:0 var(--q,0px) 0 0;font-size:.8em;line-height:1.35;opacity:.92}',
    '.sl-cb p b{color:var(--a);margin-right:.4em}',
    '.sl-cq{position:absolute;right:2.2%;bottom:5%;background:#fff;border-radius:10px;padding:6px;box-shadow:0 4px 14px rgba(0,0,0,.2)}',
    '.sl-cq svg{width:100%;height:100%;display:block}',
    /* 게시판 전체 목록 */
    '.sl-list{position:absolute;box-sizing:border-box;border-radius:24px;background:rgba(255,255,255,.95);color:#222;padding:14px 30px;box-shadow:0 10px 34px rgba(0,0,0,.18);overflow:hidden}',
    '.sl-lr{display:flex;align-items:center;gap:.7em;border-top:1px solid rgba(0,0,0,.1);box-sizing:border-box;white-space:nowrap}',
    '.sl-lr.h{border-top:0;font-size:.72em;font-weight:700;color:#777}',
    '.sl-lr>*{overflow:hidden;text-overflow:ellipsis;flex:none}',
    '.sl-lr .n{width:1.7em;font-weight:700;color:#777}',
    '.sl-lr .c{width:5.2em}',
    '.sl-lr .c i{display:inline-block;max-width:100%;box-sizing:border-box;overflow:hidden;text-overflow:ellipsis;vertical-align:middle;font-style:normal;font-size:.72em;font-weight:700;padding:.2em .8em;border-radius:99px;background:#2f5d50;color:#fff}',
    '.sl-lr .t{flex:1 1 0;min-width:0;font-weight:700}',
    '.sl-lr .d{width:6.6em;text-align:right;font-size:.86em;color:#555}',
    '.sl-lr .d b{color:#c62828;margin-right:.45em}',
    '.sl-lfoot{position:absolute;text-align:center;font-size:26px;font-weight:700}',
    '.sl-badge.dday{background:#e53935;color:#fff}',
    '.sl.big .sl-title{color:var(--a);font-weight:900;font-size:84px}',
    '.sl.big.text .sl-title{font-size:112px}',
    '.sl-cap{position:absolute;left:0;right:0;bottom:0;padding:24px 40px;font-size:44px;font-weight:700;color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.75))}'
  ].join('\n');

  function injectCss() {
    if (document.getElementById('sl-css')) return;
    var s = document.createElement('style');
    s.id = 'sl-css';
    s.textContent = '@font-face{font-family:"KoPubDotum";font-weight:400 600;font-display:swap;src:url("' + BASE + 'fonts/kopub-dotum-medium.woff") format("woff")}\n' +
                    '@font-face{font-family:"KoPubDotum";font-weight:700 900;font-display:swap;src:url("' + BASE + 'fonts/kopub-dotum-bold.woff") format("woff")}\n' + CSS;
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

  /* 템플릿 이름/객체 → 실제 색·배치 값 */
  /* 기본 템플릿 11종: 부서가 준 디자인(PPT·PDF) 그림 + AI가 읽은 글자·포스터·제목 자리. TEMPLATES_JSON 은 아래에서 채움 */
  /* Gemini(템플릿 읽기 v1.4)가 11개 그림에서 읽은 값 — 2026-12-08 */
  var DEFAULT = 'cnu_notice';
  var TEMPLATES = {"cnu_news": {"name": "CNU NEWS", "base": "navy", "color": "#FFFFFF", "accent": "#FFC800", "area": {"x": 44, "y": 28, "w": 52, "h": 56}, "posterArea": {"x": 4, "y": 28, "w": 36, "h": 58}, "titleArea": {"x": 3, "y": 4, "w": 60, "h": 16}, "titleColor": "#014B30", "layout": "custom"}, "cnu_notice": {"name": "CNU NOTICE", "base": "navy", "color": "#FFFFFF", "accent": "#00E676", "area": {"x": 4, "y": 32, "w": 52, "h": 54}, "posterArea": {"x": 60, "y": 17, "w": 36, "h": 68}, "titleArea": {"x": 4, "y": 17, "w": 52, "h": 12}, "titleColor": "#FFFFFF", "layout": "custom"}, "xmas1": {"name": "크리스마스 1", "base": "light", "color": "#222222", "accent": "#8B1A2B", "area": {"x": 45, "y": 33, "w": 46, "h": 52}, "posterArea": {"x": 10, "y": 33, "w": 32, "h": 52}, "titleArea": {"x": 10, "y": 19, "w": 80, "h": 11}, "titleColor": "#8B1A2B", "layout": "custom"}, "xmas2": {"name": "크리스마스 2", "base": "light", "color": "#222222", "accent": "#8B1A2B", "area": {"x": 48, "y": 30, "w": 40, "h": 55}, "posterArea": {"x": 15, "y": 30, "w": 30, "h": 56}, "titleArea": {"x": 9, "y": 13, "w": 68, "h": 12}, "titleColor": "#8B1A2B", "layout": "custom"}, "people1": {"name": "일러스트 1", "base": "light", "color": "#222222", "accent": "#E8731A", "area": {"x": 50, "y": 24, "w": 35, "h": 62}, "posterArea": {"x": 18, "y": 24, "w": 28, "h": 62}, "titleArea": {"x": 6, "y": 3, "w": 88, "h": 13}, "titleColor": "#222222", "layout": "custom"}, "people2": {"name": "일러스트 2", "base": "light", "color": "#222222", "accent": "#E8731A", "area": {"x": 32, "y": 28, "w": 32, "h": 54}, "posterArea": {"x": 67, "y": 25, "w": 27, "h": 58}, "titleArea": {"x": 8, "y": 12, "w": 84, "h": 12}, "titleColor": "#222222", "layout": "custom"}, "winter1": {"name": "겨울밤 1", "base": "navy", "color": "#FFFFFF", "accent": "#FFD15C", "area": {"x": 40, "y": 24, "w": 42, "h": 56}, "posterArea": {"x": 6, "y": 24, "w": 30, "h": 56}, "titleArea": {"x": 6, "y": 8, "w": 80, "h": 12}, "titleColor": "#FFFFFF", "layout": "custom"}, "winter2": {"name": "겨울밤 2", "base": "navy", "color": "#FFFFFF", "accent": "#FFD15C", "area": {"x": 46, "y": 24, "w": 37, "h": 56}, "posterArea": {"x": 15, "y": 24, "w": 28, "h": 56}, "titleArea": {"x": 14, "y": 8, "w": 72, "h": 12}, "titleColor": "#FFFFFF", "layout": "custom"}, "autumn1": {"name": "가을 1", "base": "light", "color": "#3B2414", "accent": "#C84B26", "area": {"x": 46, "y": 32, "w": 40, "h": 52}, "posterArea": {"x": 14, "y": 32, "w": 28, "h": 52}, "titleArea": {"x": 14, "y": 15, "w": 72, "h": 11}, "titleColor": "#3B2414", "layout": "custom"}, "autumn2": {"name": "가을 2", "base": "light", "color": "#3B2414", "accent": "#C84B26", "area": {"x": 39, "y": 38, "w": 52, "h": 48}, "posterArea": {"x": 8, "y": 15, "w": 26, "h": 70}, "titleArea": {"x": 39, "y": 22, "w": 52, "h": 12}, "titleColor": "#3B2414", "layout": "custom"}, "leaf1": {"name": "초록 잎 1", "base": "light", "color": "#2B3227", "accent": "#3A6635", "area": {"x": 54, "y": 27, "w": 34, "h": 52}, "posterArea": {"x": 27, "y": 27, "w": 24, "h": 60}, "titleArea": {"x": 9, "y": 12, "w": 82, "h": 11}, "titleColor": "#2B3227", "layout": "custom"}, "leaf2": {"name": "초록 잎 2", "base": "light", "color": "#2B3227", "accent": "#3A6635", "area": {"x": 40, "y": 36, "w": 52, "h": 40}, "posterArea": {"x": 8, "y": 36, "w": 28, "h": 48}, "titleArea": {"x": 8, "y": 22, "w": 84, "h": 11}, "titleColor": "#2B3227", "layout": "custom"}, "sea1": {"name": "여름바다 1", "base": "light", "color": "#1A2B4C", "accent": "#E65A1E", "area": {"x": 68, "y": 30, "w": 26, "h": 40}, "posterArea": {"x": 45, "y": 30, "w": 20, "h": 52}, "titleArea": {"x": 45, "y": 14, "w": 48, "h": 11}, "titleColor": "#1A2B4C", "layout": "custom"}, "sea2": {"name": "여름바다 2", "base": "light", "color": "#1A2B4C", "accent": "#E65A1E", "area": {"x": 38, "y": 34, "w": 56, "h": 54}, "posterArea": {"x": 6, "y": 34, "w": 28, "h": 58}, "titleArea": {"x": 18, "y": 6, "w": 58, "h": 12}, "titleColor": "#1A2B4C", "layout": "custom"}, "gold1": {"name": "골드 리본 1", "base": "light", "color": "#3A3226", "accent": "#A8834F", "area": {"x": 47, "y": 30, "w": 44, "h": 40}, "posterArea": {"x": 9, "y": 17, "w": 31, "h": 65}, "titleArea": {"x": 47, "y": 14, "w": 44, "h": 12}, "titleColor": "#3A3226", "layout": "custom"}, "gold2": {"name": "골드 리본 2", "base": "light", "color": "#3A3226", "accent": "#A8834F", "area": {"x": 42, "y": 36, "w": 40, "h": 50}, "posterArea": {"x": 8, "y": 36, "w": 30, "h": 50}, "titleArea": {"x": 20, "y": 20, "w": 62, "h": 12}, "titleColor": "#3A3226", "layout": "custom"}};
  var BUILTIN = {};
  function loadBuiltin() {
    Object.keys(TEMPLATES).forEach(function (k) {
      var t = TEMPLATES[k], o = {}; Object.keys(t).forEach(function (x) { o[x] = t[x]; });
      o.bg = BASE + 'templates/' + k + '.jpg'; BUILTIN[k] = o;
    });
  }

  /* 자리는 늘 자동이다. 예전 세부조정에서 손으로 옮겨 저장한 템플릿도 원래 자리로 되돌려 읽는다:
     기본 템플릿에서 만든 것은 기본 템플릿의 자리, 올린 템플릿은 나눠 둔 D-day·태그·QR 자리를 글자 자리에 다시 합친다 */
  function autoAreas(t) {
    var m = String(t.bg || '').match(/templates\/(\w+)\.jpg/), b = m && TEMPLATES[m[1]];
    if (b) return Object.assign({}, t, { area: b.area, posterArea: b.posterArea, titleArea: b.titleArea, titleColor: t.titleColor || b.titleColor });
    if (!t.tagArea || !t.area) return t;
    var r = t.area, q = t.qrArea;
    [t.ddayArea, t.tagArea, q && { x: q.x, y: q.y, w: q.w, h: q.w * 16 / 9 }].forEach(function (a) {
      if (!a || !(a.w > 0)) return;
      var j = join(r, a);
      if (![t.posterArea, t.titleArea].some(function (o) { return o && o.w > 0 && over(j, o); })) r = j;
    });
    return Object.assign({}, t, { area: r });
  }

  function theme(t) {
    if (typeof t === 'string' && BUILTIN[t]) t = BUILTIN[t];
    if (t && typeof t === 'object') {
      var base = BASES[t.base] || BASES.navy, o = {};
      Object.keys(base).forEach(function (k) { o[k] = base[k]; });
      if (t.color) o.color = t.color;
      if (t.accent) { o.accent = t.accent; o.ink = isLight(t.accent) ? '#14213d' : '#ffffff'; }
      if (t.layout) o.layout = t.layout;
      if (t.bgColor) { o.bg = t.bgColor; o.card = t.bgColor; }
      t = autoAreas(t);
      if (t.area && t.area.w > 0) o.area = t.area;
      if (t.posterArea && t.posterArea.w > 0) o.posterArea = t.posterArea;
      if (t.titleArea && t.titleArea.w > 0) { o.titleArea = t.titleArea; o.titleColor = t.titleColor || o.color; }
      o.tags = (t.tags || []).map(function (g) { return tagText(g && g.text); }).filter(Boolean).slice(0, 4);
      o.dday = !!t.dday;
      o.hide = t.hide || {};
      if (t.qrUrl) o.qrUrl = t.qrUrl;
      if (t.perSlide) o.perSlide = t.perSlide;
      o.custom = imageUrl(t.bg);
      o.soft = isLight(o.color) ? false : true;
      if (o.custom) o.card = 'transparent';
      return o;
    }
    if (BUILTIN[DEFAULT]) return theme(BUILTIN[DEFAULT]);
    var n = {}; Object.keys(BASES.navy).forEach(function (k) { n[k] = BASES.navy[k]; }); n.hide = {}; n.tags = []; n.dday = false; return n;
  }

  function isLight(hex) {
    var m = String(hex || '').match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    if (!m) return false;
    return (parseInt(m[1], 16) * 299 + parseInt(m[2], 16) * 587 + parseInt(m[3], 16) * 114) / 1000 > 160;
  }

  function html(it, th) {
    var img = (th.hide || {}).poster ? '' : imageUrl(it.image), meta = '', H = th.hide || {};
    var rows = th.layout === 'poster' ? [['기간', it.period], ['장소', it.place]]
                                      : [['기간', it.period], ['대상', it.target], ['장소', it.place], ['신청', it.apply]];
    rows.forEach(function (p) { if (p[1]) meta += '<dt>' + p[0] + '</dt><dd>' + esc(p[1]) + '</dd>'; });
    var badges = '', dd = dday(it, th);
    if (dd) badges += '<span class="sl-badge dday">' + dd + '</span>';
    badges += tagHtml(th);
    if (it.badge && !H.tag) badges += '<span class="sl-badge">' + esc(it.badge) + '</span>';
    if (it.dept && !H.tag) badges += '<span class="sl-badge dept">' + esc(it.dept) + '</span>';
    if (H.body) meta = '';
    var lines = H.body ? [] : (it.lines || []).filter(Boolean).slice(0, 6).map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('');
    var many = (it.lines || []).filter(Boolean).length > 3;
    var qr = '', link = qrLink(it, th);
    if (link && root.QR && !H.qr) {
      try { qr = '<div class="sl-qr"><span>자세히 보기</span><div class="q">' + root.QR.svg(link, { ecl: 'M', margin: 1 }) + '</div></div>'; }
      catch (e) { qr = ''; }
    }
    return (th.custom ? '<div class="sl-custom" style="background-image:url(\'' + esc(th.custom) + '\')"></div>' : '') +
      (img && !th.custom && !th.area ? '<div class="sl-bg" style="background-image:url(\'' + esc(img) + '\')"></div>' : '') +
      (img ? '<div class="sl-poster"><img referrerpolicy="no-referrer" src="' + esc(img) + '" alt=""></div>' : '') +
      '<div class="sl-panel">' +
        (badges ? '<div class="sl-badges">' + badges + '</div>' : '') +
        (H.title ? '' : '<h1 class="sl-title">' + esc(it.title || '제목 확인 필요') + '</h1>') +
        (lines ? '<ul class="sl-lines' + (many ? ' many' : '') + '">' + lines + '</ul>' : '') +
        (meta ? '<dl class="sl-meta">' + meta + '</dl>' : '') +
        '<div class="sl-foot"><div class="sl-brand">전남대학교 · CNU IPTV 도우미</div>' + qr + '</div>' +
      '</div>';
  }

  /* AI가 정한 자리(%)에 글자 칸·포스터를 놓는다. 글자 칸이 좁으면 통째로 줄여서 넣는다(기본 칸 840×960 기준). */
  function placeTitle(sl, th) {
    var a = th.titleArea, t = sl.querySelector('.sl-title'), b = sl.querySelector('.sl-badges');
    var box = document.createElement('div');
    var x = 19.2 * a.x, y = 10.8 * a.y, w = 19.2 * a.w, h = 10.8 * a.h;
    box.className = 'sl-tbox';
    box.style.cssText = 'left:' + x + 'px;top:' + y + 'px;width:' + w + 'px;height:' + h + 'px;color:' + th.titleColor;
    if (t) { box.appendChild(t); t.style.fontSize = Math.max(34, Math.min(72, h * 0.42)) * (sl.classList.contains('big') ? 1.2 : 1) + 'px'; }
    sl.appendChild(box);
    if (b && !b.children.length) b.remove();
  }

  /* 늘 붙이는 태그: '#' 빼고 6자까지. 한 건이면 D-day 옆 태그 줄에, 여러 건이면 칸들 위 한 줄에 자동으로 놓는다 */
  function tagText(t) { t = String(t || '').trim(); return t.charAt(0) === '#' ? t.slice(0, 7) : t.slice(0, 6); }
  function tagHtml(th) { return (th.tags || []).map(function (t) { return '<span class="sl-badge ctag">' + esc(t) + '</span>'; }).join(''); }
  /* 담당자가 승인대기에서 정한 제목·내용 글자 크기(배율)·색 */
  function applyText(sl, st) {
    st = st || {};
    function scale(el, k) {
      if (!k || k === 1 || !el) return;
      var fs = parseFloat(getComputedStyle(el).fontSize);
      if (el.closest('.sl-cell')) el.style.fontSize = fs / parseFloat(getComputedStyle(el.parentNode).fontSize) * k + 'em';   // 칸 글씨 자동 맞춤이 따라오게
      else el.style.fontSize = fs * k + 'px';
    }
    var ts = +st.ts || 1, bs = +st.bs || 1;
    [].forEach.call(sl.querySelectorAll('.sl-title, .sl-cb h2'), function (t) { scale(t, ts); if (st.tc) t.style.color = st.tc; });
    [].forEach.call(sl.querySelectorAll('.sl-lines li, .sl-meta dt, .sl-meta dd, .sl-cb p'), function (e) { scale(e, bs); });
    if (st.bc) [].forEach.call(sl.querySelectorAll('.sl-lines li, .sl-meta dd, .sl-cb p'), function (e) { e.style.color = st.bc; });
  }

  function over(a, b) { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; }
  function join(a, b) {
    var x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return { x: x, y: y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
  }
  /* 여러 글을 나눠 담을 자리(cells)와 태그 줄 자리(tags).
     여러 건이면 템플릿의 큰 제목 자리가 빈다 → 태그가 있으면 거기에, 없으면 칸을 그만큼 키운다.
     제목 자리가 칸 위쪽에 따로 없으면 칸 맨 위를 조금 잘라 태그 줄로 쓴다 */
  function groupArea(th) {
    var r = th.area || { x: 5, y: 8, w: 90, h: 82 }, t = th.titleArea, tagged = (th.tags || []).length > 0;
    if (th.posterArea) r = join(r, th.posterArea);
    if (tagged) {
      if (t && t.y + t.h <= r.y + .5) return { cells: r, tags: t };
      return { cells: { x: r.x, y: r.y + 8, w: r.w, h: r.h - 8 }, tags: { x: r.x, y: r.y, w: r.w, h: 6.5 } };
    }
    if (t && t.y < r.y && t.x <= r.x + 3 && t.x + t.w >= r.x + r.w - 3)
      r = { x: r.x, y: t.y, w: r.w, h: r.y + r.h - t.y };       // 제목 자리가 칸들 너비를 다 덮을 때만 (옆의 로고·장식은 안 가린다)
    return { cells: r };
  }
  function tagRow(th, a) {
    if (!a) return '';
    var w = 19.2 * a.w, h = 10.8 * a.h, em = th.tags.reduce(function (s, t) { return s + t.length + 1.9; }, 0);   // 글자 + 양옆 여백 + 사이
    return '<div class="sl-trow" style="left:' + 19.2 * a.x + 'px;top:' + 10.8 * a.y + 'px;width:' + w + 'px;height:' + h + 'px;font-size:' + Math.min(44, h * .52, w / em) + 'px">' + tagHtml(th) + '</div>';
  }

  function place(sl, th, hasImg) {
    function px(a) { return { x: 19.2 * a.x, y: 10.8 * a.y, w: 19.2 * a.w, h: 10.8 * a.h }; }
    var ar = th.area, pa = th.posterArea;
    if (!hasImg && pa) {                          // 포스터가 없으면 포스터 자리까지 글자 칸을 옆으로 넓힌다 (위로는 안 넓혀 제목·D-day와 안 겹친다)
      var x1 = Math.min(ar.x, pa.x);
      ar = { x: x1, y: ar.y, w: Math.max(ar.x + ar.w, pa.x + pa.w) - x1, h: Math.max(ar.y + ar.h, pa.y + pa.h) - ar.y };
    }
    var a = px(ar), panel = sl.querySelector('.sl-panel'), poster = sl.querySelector('.sl-poster');
    var bh = (th.titleArea || th.hide.title ? 620 : 960) - 250;
    var k = Math.max(.55, Math.min(1.25, a.w / 840, a.h / bh));
    if (!hasImg) k = Math.max(.55, Math.min(1.25, a.w / 1100, a.h / bh));
    panel.style.cssText = 'left:' + a.x + 'px;top:' + a.y + 'px;right:auto;bottom:auto;width:' + (a.w / k) + 'px;height:' + (a.h / k) +
                          'px;box-sizing:border-box;transform:scale(' + k + ');transform-origin:0 0;padding-bottom:0';
    var q = sl.querySelector('.sl-qr .q'), qs = 0;
    if (q) {                                      // QR은 글자 칸 오른쪽 아래, 내용은 그 왼쪽까지만 (태그 줄은 너비를 다 쓴다)
      var qb = document.createElement('div'); qs = Math.min(192, a.w * .28, a.h * .5);
      qb.className = 'sl-qbox';
      qb.style.cssText = 'left:' + (a.x + a.w - qs) + 'px;top:' + (a.y + a.h - qs) + 'px;width:' + qs + 'px;height:' + qs + 'px';
      qb.appendChild(q); sl.appendChild(qb);
    }
    var foot = sl.querySelector('.sl-foot'); if (foot) foot.remove();
    panel.__fit = { a: a, k: k, qr: qs ? qs + 28 : 0 };
    if (poster) {
      var p = th.posterArea ? px(th.posterArea) : null;
      if (!p) {                                   // 포스터 자리를 안 정했으면 글자 칸 반대쪽 빈 곳
        var left = a.x > 1920 - a.x - a.w;
        p = left ? { x: 40, y: 40, w: a.x - 80, h: 1000 } : { x: a.x + a.w + 40, y: 40, w: 1920 - a.x - a.w - 80, h: 1000 };
      }
      if (p.w < 200) poster.style.display = 'none';
      else poster.style.cssText = 'left:' + p.x + 'px;top:' + p.y + 'px;width:' + p.w + 'px;height:' + p.h + 'px;bottom:auto';
    }
  }

  /* 글 양에 맞춰 글씨 자동 맞춤: 칸에서 넘치면 줄이고, 남으면 조금 키운다 (칸 자리·크기는 템플릿 그대로) */
  function fits(el) { return el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1; }
  function best(lo, hi, ok) {                    // ok(v)가 참인 가장 큰 v (lo는 항상 쓴다)
    if (ok(hi)) return hi;
    for (var i = 0; i < 9; i++) { var m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
    return lo;
  }
  function autoFit(sl) {
    if (!sl.isConnected) return;
    var panel = sl.querySelector('.sl-panel'), f = panel && panel.__fit;
    if (f && panel.offsetHeight) {
      var a = f.a, row = panel.querySelector('.sl-badges'), em = 0;
      if (row) [].forEach.call(row.children, function (b) { em += b.textContent.length + 2.1; });
      var set = function (k) { panel.style.width = a.w / k + 'px'; panel.style.height = a.h / k + 'px'; panel.style.transform = 'scale(' + k + ')';
        panel.style.setProperty('--qr', f.qr / k + 'px');
        if (row) { var b = Math.min(30 * k, a.w / em); row.style.fontSize = (b < 22 ? 24 : b) / k + 'px'; } };      // 태그는 한 줄에, 너무 작아지면 두 줄로
      var hi = Math.min(1.35, Math.max(f.k, 0.3) * 1.6), MIN = Math.min(0.62, hi), k = best(MIN, hi, function (k) { set(k); return fits(panel); });
      set(k);
      // TV에서 읽을 수 있는 크기(MIN)로도 넘치면 덜 중요한 것부터 뺀다: 신청 → 장소 → 대상 → 핵심 줄(3줄까지)
      var drop = function () {
        var dl = panel.querySelector('.sl-meta');
        if (dl) {
          var dts = dl.querySelectorAll('dt');
          for (var i = dts.length - 1; i >= 0; i--) if (dts[i].textContent !== '기간') { dts[i].nextElementSibling.remove(); dts[i].remove(); return true; }
        }
        var li = panel.querySelectorAll('.sl-lines li');
        if (li.length > 3) { li[li.length - 1].remove(); return true; }
        return false;
      };
      while (!fits(panel) && drop()) {}
      if (!fits(panel)) { k = best(0.3, MIN, function (k) { set(k); return fits(panel); }); set(k); }
    }
    var tb = sl.querySelector('.sl-tbox'), t = tb && tb.querySelector('.sl-title');
    if (t && tb.offsetHeight) {
      var base = parseFloat(t.dataset.fs || t.style.fontSize) || 64; t.dataset.fs = base;
      var fs = best(18, base * 1.15, function (v) { t.style.fontSize = v + 'px'; return fits(tb); });
      t.style.fontSize = fs + 'px';
    }
    [].forEach.call(sl.querySelectorAll('.sl-cell'), function (c) {
      var cb = c.querySelector('.sl-cb'); if (!cb || !c.offsetHeight) return;
      var b0 = parseFloat(c.dataset.fs || c.style.fontSize) || 30; c.dataset.fs = b0;
      var h2 = cb.querySelector('h2'), q = c.querySelector('.sl-cq');
      if (h2) h2.style.marginRight = '';
      var go = function () { c.style.fontSize = best(12, b0, function (v) { c.style.fontSize = v + 'px'; return fits(cb); }) + 'px'; };
      go();
      if (h2 && q && h2.getBoundingClientRect().bottom > q.getBoundingClientRect().top) { h2.style.marginRight = 'var(--q)'; go(); }   // 제목이 QR 높이까지 내려오면 QR 왼쪽까지만
    });
  }

  function fit(box, sl) {
    var w = box.clientWidth || 1920, h = box.clientHeight || 1080;
    var k = Math.min(w / 1920, h / 1080);
    sl.style.transform = 'translate(' + (w - 1920 * k) / 2 + 'px,' + (h - 1080 * k) / 2 + 'px) scale(' + k + ')';
  }

  /* 그린 뒤 이미지가 다 뜨면 resolve(true), 포스터가 깨지면 resolve(false) */
  function ytId(m) { return m && m.youtube ? m.youtube : ''; }

  /* PPT 한 장(page)·영상은 템플릿 없이 화면 가득. 콘솔 미리보기에서 영상은 썸네일 + ▶ */
  function renderFull(item, box) {
    var sl = document.createElement('div'), m = item.media || {}, url = '';
    sl.className = 'sl';
    if (item.kind === '슬라이드') {
      var ids = m.slides || [item.image], i = Math.min(item.page || 0, ids.length - 1);
      url = imageUrl(ids[i]);
      sl.innerHTML = '<div class="sl-full" style="background-image:url(\'' + esc(url) + '\')"></div>' +
        (item.page == null && ids.length > 1 ? '<div class="sl-cap">PPT ' + ids.length + '장 · ' + esc(item.title || '') + '</div>' : '');
    } else {
      url = ytId(m) ? 'https://img.youtube.com/vi/' + ytId(m) + '/hqdefault.jpg' : '';
      sl.innerHTML = '<div class="sl-full" style="background-image:url(\'' + esc(url) + '\')"></div><div class="sl-play">▶</div>' +
        '<div class="sl-cap">영상 · ' + esc(item.title || '') + '</div>';
    }
    box.appendChild(sl); fit(box, sl);
    if (!url) return Promise.resolve(true);
    return new Promise(function (ok) { var im = new Image(); im.onload = function () { ok(true); }; im.onerror = function () { ok(false); }; im.src = url; });
  }

  /* 꾸밈: 마감 D-day (송출 끝 날짜 = 마감일) */
  function dday(it, th) {
    if (it.noDue) return '';
    if (!((it.style && it.style.dday) || (th && th.dday)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(it.end || ''))) return '';
    var t = new Date(), a = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()), p = String(it.end).split('-');
    var n = Math.round((Date.UTC(+p[0], +p[1] - 1, +p[2]) - a) / 86400000);
    return n > 0 ? 'D-' + n : n === 0 ? 'D-day' : '';
  }

  function qrLink(it, th) { return String(it.qr || th.qrUrl || it.url || '').trim(); }

  /* 한 화면에 여러 건: groupArea 자리를 2칸(좌우 또는 위아래)·4칸(2×2)으로 나눈다 */
  function renderGroup(item, box) {
    var th = theme(item.template), its = item.group || [];
    box.classList.add('sl-wrap'); box.innerHTML = '';
    var sl = document.createElement('div');
    sl.className = 'sl lay-custom' + (th.soft ? ' soft' : '');
    sl.style.cssText = '--c:' + th.color + ';--a:' + th.accent + ';--ai:' + th.ink + ';--bg:' + th.bg + ';--card:' + th.card + ';--bri:' + th.bright +
                       ';--cellbg:' + (isLight(th.color) ? 'rgba(255,255,255,.10)' : 'rgba(255,255,255,.82)');
    var ga = groupArea(th), ar = ga.cells;
    var X = 19.2 * ar.x, Y = 10.8 * ar.y, W = 19.2 * ar.w, H = 10.8 * ar.h, n = its.length, gap = 26;
    var cols = n <= 1 ? 1 : n === 2 ? (W < H * 1.3 ? 1 : 2) : n === 3 ? (W < H * 1.3 ? 1 : 3) : 2, rows = Math.ceil(n / cols);
    var cw = (W - gap * (cols - 1)) / cols, ch = (H - gap * (rows - 1)) / rows;
    var tall = cw < ch * 1.15, fs = Math.max(18, Math.min(46, cw / (tall ? 13 : 17), ch / (tall ? 14 : 8.5))), qs = Math.min(ch * (tall ? 0.2 : 0.36), cw * (tall ? 0.3 : 0.2));
    var html = th.custom ? '<div class="sl-custom" style="background-image:url(\'' + esc(th.custom) + '\')"></div>' : '';
    its.forEach(function (it, i) {
      var H = th.hide, img = H.poster ? '' : imageUrl(it.image), link = H.qr ? '' : qrLink(it, th), q = '';
      if (link && root.QR) { try { q = '<div class="sl-cq" style="width:' + qs + 'px;height:' + qs + 'px">' + root.QR.svg(link, { ecl: 'M', margin: 1 }) + '</div>'; } catch (e) {} }
      var meta = H.body ? '' : [['기간', it.period], ['대상', it.target], ['장소', it.place]].filter(function (p) { return p[1]; })
                 .map(function (p) { return '<p><b>' + p[0] + '</b>' + esc(p[1]) + '</p>'; }).join('');
      html += '<div class="sl-cell' + (tall ? ' tall' : '') + '" style="left:' + (X + (i % cols) * (cw + gap)) + 'px;top:' + (Y + Math.floor(i / cols) * (ch + gap)) + 'px;width:' + cw + 'px;height:' + ch + 'px;font-size:' + fs + 'px">' +
        (img ? '<div class="sl-cimg"><img referrerpolicy="no-referrer" onerror="this.parentNode.remove()" src="' + esc(img) + '" alt=""></div>' : '') +
        '<div class="sl-cb" style="--q:' + (q ? qs + 14 : 0) + 'px">' + ((dday(it, th) ? '<span class="sl-badge dday">' + dday(it, th) + '</span>' : '') + (it.badge && !H.tag ? '<span class="sl-badge">' + esc(it.badge) + '</span>' : '')) +
          (H.title ? '' : '<h2' + (it.style && it.style.big ? ' style="color:var(--a)"' : '') + '>' + esc(it.title || '제목 확인 필요') + '</h2>') + meta + '</div>' + q + '</div>';
    });
    sl.innerHTML = html + tagRow(th, ga.tags);   // 글마다 제목이 있으니 템플릿의 큰 제목 칸에는 제목을 안 쓴다
    box.appendChild(sl); fit(box, sl);
    [].forEach.call(sl.querySelectorAll('.sl-cell'), function (cell, i) { applyText(cell, its[i] && its[i].style); });
    autoFit(sl);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { autoFit(sl); });
    if (!box.__slResize) { box.__slResize = true; root.addEventListener('resize', function () { var s = box.querySelector('.sl'); if (s) { autoFit(s); fit(box, s); } }); }
    var imgs = [].slice.call(sl.querySelectorAll('img'));
    return Promise.all(imgs.map(function (im) { return new Promise(function (ok) { if (im.complete) return ok(); im.onload = im.onerror = function () { ok(); }; setTimeout(ok, 15000); }); }))
      .then(function () { return true; });
  }

  /* 게시판 전체 목록 한 쪽: { kind:'목록', title, group:[item…](이 쪽에 보일 글), from(첫 번호), total, page, pages, template } */
  var LIST_ROWS = 8;
  function renderList(item, box) {
    var th = theme(item.template), its = item.group || [];
    box.classList.add('sl-wrap'); box.innerHTML = '';
    var sl = document.createElement('div');
    sl.className = 'sl lay-custom' + (th.soft ? ' soft' : '');
    sl.style.cssText = '--c:' + th.color + ';--a:' + th.accent + ';--ai:' + th.ink + ';--bg:' + th.bg + ';--card:' + th.card + ';--bri:' + th.bright;
    var ar = th.area || { x: 5, y: 22, w: 90, h: 68 }, pa = th.posterArea, ta = th.titleArea || { x: ar.x, y: Math.max(2, ar.y - 13), w: ar.w, h: 11 };
    var x1 = ar.x, y1 = ar.y, x2 = ar.x + ar.w, y2 = ar.y + ar.h;
    if (pa && pa.w > 0) { x1 = Math.min(x1, pa.x); y1 = Math.min(y1, pa.y); x2 = Math.max(x2, pa.x + pa.w); y2 = Math.max(y2, pa.y + pa.h); }
    if (ta.x < x2 && ta.x + ta.w > x1 && ta.y < y2) y1 = Math.max(y1, ta.y + ta.h + 1);     // 제목 자리와 안 겹치게 그 아래부터
    var X = 19.2 * x1, Y = 10.8 * y1, W = 19.2 * (x2 - x1), H = 10.8 * (y2 - y1) - 44;
    var rh = (H - 28) / (LIST_ROWS + .7), fs = Math.max(18, Math.min(38, rh * .52, W / 27)), today = new Date();
    var rows = its.map(function (it, i) {
      var e = String(it.end || '').split('-'), n = '', d = '원문 확인';
      if (!it.noDue && e.length === 3) {
        n = Math.round((Date.UTC(+e[0], +e[1] - 1, +e[2]) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 864e5);
        d = '<b>' + (n > 0 ? 'D-' + n : 'D-day') + '</b>' + (+e[1]) + '/' + (+e[2]);
      }
      return '<div class="sl-lr" style="height:' + rh + 'px"><span class="n">' + ((item.from || 1) + i) + '</span><span class="c">' + (it.badge ? '<i>' + esc(it.badge) + '</i>' : '') +
        '</span><span class="t">' + esc(it.title || '') + '</span><span class="d">' + d + '</span></div>';
    }).join('');
    sl.innerHTML = (th.custom ? '<div class="sl-custom" style="background-image:url(\'' + esc(th.custom) + '\')"></div>' : '') +
      '<div class="sl-list" style="left:' + X + 'px;top:' + Y + 'px;width:' + W + 'px;height:' + H + 'px;font-size:' + fs + 'px">' +
        '<div class="sl-lr h" style="height:' + rh * .7 + 'px"><span class="n">번호</span><span class="c">구분</span><span class="t">제목</span><span class="d">마감</span></div>' + rows + '</div>' +
      '<div class="sl-lfoot" style="left:' + X + 'px;width:' + W + 'px;top:' + (Y + H + 8) + 'px;color:' + th.color + '">총 ' + (item.total || its.length) + '건' +
        (item.pages > 1 ? ' · ' + item.page + ' / ' + item.pages : '') + (item.updated ? ' · ' + esc(item.updated) + ' 업데이트' : '') + '</div>' +
      '<h1 class="sl-title">' + esc(item.title || '전체 목록') + '</h1>';
    box.appendChild(sl);
    placeTitle(sl, Object.assign({}, th, { titleArea: ta, titleColor: th.titleColor || th.color }));
    autoFit(sl); fit(box, sl);
    if (!box.__slResize) { box.__slResize = true; root.addEventListener('resize', function () { var s = box.querySelector('.sl'); if (s) { autoFit(s); fit(box, s); } }); }
    return Promise.resolve(true);
  }

  /* 템플릿의 '한 화면 홍보 수' (1, 2, 4, 'auto') */
  function perSlide(t) { var p = theme(t).perSlide; return p === 'auto' ? 'auto' : (+p >= 2 && +p <= 4 ? +p : 1); }

  function render(item, box) {
    injectCss();
    if (item.kind === '묶음') return renderGroup(item, box);
    if (item.kind === '목록') return renderList(item, box);
    if (item.kind === '슬라이드' || item.kind === '영상') { box.classList.add('sl-wrap'); box.innerHTML = ''; return renderFull(item, box); }
    var th = theme(item.template);
    box.classList.add('sl-wrap');
    box.innerHTML = '';
    var sl = document.createElement('div');
    var hasImg = !!imageUrl(item.image) && !th.hide.poster;
    sl.className = 'sl' + (hasImg ? '' : ' text') + (th.layout === 'poster' && hasImg && !th.area ? ' lay-poster' : '') + (th.area ? ' lay-custom' : '') + (th.soft ? ' soft' : '') + (item.style && item.style.big ? ' big' : '');
    sl.style.cssText = '--c:' + th.color + ';--a:' + th.accent + ';--ai:' + th.ink + ';--bg:' + th.bg +
                       ';--card:' + th.card + ';--bri:' + th.bright;
    sl.innerHTML = html(item, th);
    box.appendChild(sl);
    if (th.area) place(sl, th, hasImg);
    if (th.titleArea) placeTitle(sl, th);
    applyText(sl, item.style);
    autoFit(sl);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { autoFit(sl); });
    fit(box, sl);
    if (!box.__slResize) {
      box.__slResize = true;
      root.addEventListener('resize', function () { var s = box.querySelector('.sl'); if (s) { autoFit(s); fit(box, s); } });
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

  loadBuiltin();
  root.Slide = { render: render, imageUrl: imageUrl, BUILTIN: BUILTIN, DEFAULT: DEFAULT, perSlide: perSlide, LIST_ROWS: LIST_ROWS };
})(this);
