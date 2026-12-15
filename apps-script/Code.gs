/**
 * [대회] CNU IPTV 도우미 — 관리 콘솔 + TV 재생목록 API (Apps Script 웹앱)
 *
 * 처음 한 번:
 *   1) 스크립트 속성(프로젝트 설정 → 스크립트 속성)에 GEMINI_API_KEY 입력 (사용자가 직접)
 *   2) setup() 실행 → 시트·폴더·트리거·접속코드가 만들어진다 (실행 로그에 접속코드 표시)
 *   3) 배포 → 새 배포 → 웹 앱 (실행: 나, 액세스: 모든 사용자) → 나온 /exec 주소를 TV 플레이어 config.js 의 API_URL 에
 *
 * 화면/데이터 흐름:
 *   수집(포털 수집기 POST · 메일 · 콘솔 올리기) → Agent.gs analyze_ → 승인대기 → 사람이 승인 → 송출중 → 기간 끝나면 종료
 *   TV 플레이어 → GET ?action=playlist&tv=코드 (받을 때마다 TV 생존신호 기록)
 */

var APP = {
  NAME: 'CNU IPTV 도우미',
  PREFIX: '[대회] ',
  TABS: {
    content: ['ID', '상태', '출처', '부서', '원문주소', '원문키', '분류', '제목', '핵심1', '핵심2', '핵심3',
              '기간표시', '대상', '장소', '신청', '송출시작', '송출종료', 'TV', '이미지', '표시초',
              '적합', '판단이유', '확인필요', '근거', '등록시각', '승인시각', '처리자', '수정횟수', '프롬프트버전', '토큰수', '템플릿', '형식', '미디어', 'QR주소', '꾸밈', '수집원'],
    tv:      ['코드', '이름', '위치', '부서', '마지막신호', '상태', '알림보냄', '플레이어버전'],
    dept:    ['부서', '담당메일', '접속코드', '자동승인', '기본TV', '기본템플릿'],
    source:  ['ID', '부서', '이름', '주소', '방식', 'TV', '상태', '본글목록', '마지막확인', '마지막결과', '연속실패', '등록시각', '확인시각', '요일', '최근일수', '자동송출', '템플릿', '건수'],
    template:['ID', '이름', '부서', '기반', '배경', '글자색', '강조색', '배치', '등록시각', '영역', '포스터영역', '바탕색', 'AI판단', '제목영역', '제목색', 'QR영역', 'QR주소', '공지수', '태그영역', '태그', '숨김', 'D데이'],
    program: ['TV', '순서', '종류', '콘텐츠ID', '반복', '표시초', '시작시각', '끝시각', '요일'],
    log:     ['시각', '단계', '콘텐츠ID', '내용', '소요ms', '토큰수', '결과'],
    eval:    ['평가ID', '원문주소', '정답_적합', '정답_제목', '정답_종료일', '버전', 'AI_적합', 'AI_제목', 'AI_종료일', '적합일치', '종료일일치', '실행회차', '시각']
  },
  TAB_NAMES: { content: '콘텐츠', tv: 'TV', dept: '부서', log: '로그', eval: '평가', source: '수집원', template: '템플릿', program: '편성' },
  // 기본 템플릿 = 부서가 준 디자인 11종 (그림은 GitHub Pages docs/templates/, 글자 자리는 AI가 읽어 slide.js 에 저장)
  BUILTIN_TEMPLATES: [['cnu_news', 'CNU NEWS'], ['cnu_notice', 'CNU NOTICE'], ['xmas1', '크리스마스 1'], ['xmas2', '크리스마스 2'], ['people1', '일러스트 1'], ['people2', '일러스트 2'], ['winter1', '겨울밤 1'], ['winter2', '겨울밤 2'], ['autumn1', '가을 1'], ['autumn2', '가을 2'], ['leaf1', '초록 잎 1'], ['leaf2', '초록 잎 2'], ['sea1', '여름바다 1'], ['sea2', '여름바다 2'], ['gold1', '골드 리본 1'], ['gold2', '골드 리본 2']],
  DEFAULT_TEMPLATE: 'cnu_notice',
  PLAYER_BASE: 'https://stealcorgi.github.io/CNUIPTV_CAREER/',   // TV 플레이어 기본 주소 (스크립트 속성 PLAYER_BASE 로 바꿀 수 있다)
  AUTO_BY: '자동(게시판 승인)',
  STATUS: { WAIT: '승인대기', LIVE: '송출중', REJECT: '반려', END: '종료', SKIP: 'AI제외', STOP: '중지' },
  OFFLINE_MIN: 15
};

/* ================= 설정 ================= */

function props_() { return PropertiesService.getScriptProperties(); }
function playerBase_() { return prop_('PLAYER_BASE', APP.PLAYER_BASE); }
function prop_(k, def) { var v = props_().getProperty(k); return v == null || v === '' ? def : v; }

/* 이름이 _ 로 끝나지 않는 함수는 콘솔 페이지에서 누구나 부를 수 있다(google.script.run).
   자동 작업·설치 함수는 '진짜 트리거 실행'이거나 '편집기에서 소유자가 실행'할 때만 돈다 */
function fromTrigger_(e) {
  if (!e || !e.triggerUid) return false;
  var id = String(e.triggerUid);
  return ScriptApp.getProjectTriggers().some(function (t) { return t.getUniqueId() === id; });
}
function ownerRun_() {
  try { var a = Session.getActiveUser().getEmail(); return !!a && a === Session.getEffectiveUser().getEmail(); } catch (err) { return false; }
}
function internalOnly_(e, name) {
  if (fromTrigger_(e) || ownerRun_()) return;
  log_('보안', '', name + ' 외부 호출 차단', '', '', '차단');
  throw new Error(name + '은(는) 자동 작업이나 편집기에서만 실행할 수 있습니다');
}

function setup() {
  internalOnly_(null, 'setup');
  var p = props_();
  // FOLDER_ID(스크립트 속성): 포스터를 둘 Drive 폴더. 관리 시트는 접속코드가 들어 있어 공유 폴더가 아닌 내 드라이브 첫 화면에 비공개로 둔다.
  var folder = p.getProperty('FOLDER_ID') ? DriveApp.getFolderById(p.getProperty('FOLDER_ID')) : DriveApp.getRootFolder();
  var ss;
  if (p.getProperty('SHEET_ID')) ss = SpreadsheetApp.openById(p.getProperty('SHEET_ID'));
  else {
    ss = SpreadsheetApp.create(APP.PREFIX + 'IPTV 송출관리');
    p.setProperty('SHEET_ID', ss.getId());
  }
  Object.keys(APP.TABS).forEach(function (k) {
    var name = APP.TAB_NAMES[k], sh = ss.getSheetByName(name) || ss.insertSheet(name);
    var head = APP.TABS[k];
    cols_(sh, head.length).getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#e8eef7');
    sh.setFrozenRows(1);
  });
  var first = ss.getSheetByName('시트1') || ss.getSheetByName('Sheet1');
  if (first && ss.getSheets().length > 1) ss.deleteSheet(first);

  if (!p.getProperty('POSTER_FOLDER_ID')) {
    var pf = folder.createFolder(APP.PREFIX + '포스터');
    pf.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    p.setProperty('POSTER_FOLDER_ID', pf.getId());
  }
  ['ADMIN_CODE', 'COLLECT_TOKEN'].forEach(function (k) {
    if (!p.getProperty(k)) p.setProperty(k, k === 'ADMIN_CODE' ? randomCode_(8) : Utilities.getUuid());
  });
  p.deleteProperty('GEMINI_MODEL');                  // 모델은 Agent.gs 의 GEMINI_MODEL 로 관리 (바꿀 때만 MODEL_OVERRIDE 속성)

  seed_(ss);
  installTriggers_();
  Logger.log('시트: ' + ss.getUrl());
  Logger.log('관리자 접속코드·수집기 토큰: 설정됨 (값은 프로젝트 설정 → 스크립트 속성의 ADMIN_CODE, COLLECT_TOKEN 에서 확인)');
  Logger.log('Gemini 키: ' + (p.getProperty('GEMINI_API_KEY') ? '입력됨' : '아직 없음 → 스크립트 속성에 GEMINI_API_KEY 입력'));
}

/* 시연용 기본 데이터: 부서 2개(진로취업, 시연용), TV 2대(TV1, DEMO) */
function seed_(ss) {
  var dept = ss.getSheetByName(APP.TAB_NAMES.dept);
  if (dept.getLastRow() < 2) {
    var me = Session.getEffectiveUser().getEmail();
    dept.getRange(2, 1, 2, 5).setValues([
      ['진로취업', me, randomCode_(6), 'N', 'TV1'],
      ['시연용', me, randomCode_(6), 'N', 'DEMO']
    ]);
  }
  var tv = ss.getSheetByName(APP.TAB_NAMES.tv);
  if (tv.getLastRow() >= 2 && !tv.getRange(2, 1, tv.getLastRow() - 1, 1).getValues().some(function (r) { return r[0] === 'TV2'; }))
    tv.appendRow(['TV2', '진로취업 2층 TV', '시험용 미니PC 2', '진로취업']);     // 진로취업본부 TV는 2대
  if (tv.getLastRow() < 2) {
    tv.getRange(2, 1, 3, 4).setValues([
      ['TV1', '진로취업 1층 TV', '시험용 미니PC', '진로취업'],
      ['TV2', '진로취업 2층 TV', '시험용 미니PC 2', '진로취업'],
      ['DEMO', '시연용 TV', '심사위원 확인용 화면', '시연용']
    ]);
  }
}

function installTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('dailyCleanup').timeBased().everyDays(1).atHour(0).nearMinute(10).create();
  ScriptApp.newTrigger('checkMail').timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger('checkTvs').timeBased().everyMinutes(30).create();
  ScriptApp.newTrigger('watchBoards').timeBased().everyMinutes(15).create();   // 게시판마다 정한 시각이 지났는지 15분마다 확인
}

function randomCode_(n) {
  var s = '', abc = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  for (var i = 0; i < n; i++) s += abc.charAt(Math.floor(Math.random() * abc.length));
  return s;
}

/* ================= 시트 읽기·쓰기 ================= */

/* 시트는 실행 한 번에 한 번만 연다 */
var SS_ = null, SHEETS_ = {}, WIDE_ = {}, LOCKED_ = false;
function ss_() { return SS_ || (SS_ = SpreadsheetApp.openById(prop_('SHEET_ID'))); }
function sheet_(k) { return SHEETS_[k] || (SHEETS_[k] = ss_().getSheetByName(APP.TAB_NAMES[k])); }
function wide_(k) { if (!WIDE_[k]) { cols_(sheet_(k), APP.TABS[k].length); WIDE_[k] = true; } return sheet_(k); }

/* 고치기·지우기는 한 번에 한 명씩: 행이 지워져 번호가 밀리거나 같은 글을 동시에 처리하는 일을 막는다 */
function locked_(fn) {
  if (LOCKED_) return fn();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw new Error('다른 사람이 저장하는 중이에요. 잠시 뒤 다시 눌러 주세요');
  LOCKED_ = true;
  try { return fn(); }
  finally { LOCKED_ = false; try { freshPlaylist_(); } finally { lock.releaseLock(); } }
}

/* TV 재생목록 캐시 비우기: 시트에 다 쓴 다음 세대 번호를 바꾸면 옛 캐시는 더 이상 읽히지 않는다 */
function freshPlaylist_() { SpreadsheetApp.flush(); CacheService.getScriptCache().put('plgen', Utilities.getUuid(), 21600); }
function wrote_(k) { if (!LOCKED_ && /^(content|source|template|program)$/.test(k)) freshPlaylist_(); }

/* 게시판·메일에서 온 글이 = + - @ 로 시작해도 수식이 되지 않게 글자로 저장한다 (앞의 ' 는 시트가 떼고 읽어 준다).
   '26년 처럼 ' 로 시작하는 제목도 그대로 남긴다. '08:30 은 편성 시각을 글자로 넣는 표기라 그대로 둔다 */
function cell_(v) {
  if (v == null) return '';
  if (typeof v !== 'string') return v;
  // 수식처럼 보이는 글, 시트가 숫자로 바꿔 버리는 코드('01' → 1, '2345E6' → 2345000000)는 글자로 저장
  return /^(?:\s*[=+\-@]|'(?!\d{1,2}:\d{2}$))/.test(v) || /^\s*(?:0\d+|\d*\.?\d+[eE][+-]?\d+)\s*$/.test(v) ? "'" + v : v;
}

/* 머리줄에 새 열을 더했을 때 시트 폭이 모자라면 늘린다 */
function cols_(sh, n) { var m = sh.getMaxColumns(); if (m < n) sh.insertColumnsAfter(m, n - m); return sh; }

function readAll_(k) {
  var sh = wide_(k), last = sh.getLastRow();
  if (last < 2) return [];
  var head = APP.TABS[k], vals = sh.getRange(2, 1, last - 1, head.length).getValues();
  return vals.map(function (r, i) {
    var o = { _row: i + 2 };
    head.forEach(function (h, j) { o[h] = r[j] instanceof Date ? fmtDate_(r[j], h) : r[j]; });
    return o;
  });
}

/* 시트는 '2026-12-14 16:10:29' 같은 글자를 날짜로 바꿔 저장한다. 시각이 있는 열은 시각까지 돌려줘야 한다
   (마지막확인을 날짜만 돌려주던 탓에 '오늘 이미 봤다'를 몰라 게시판을 10분마다 다시 읽고 AI를 불렀다 — 2026-12-14 수정) */
function fmtDate_(d, h) {
  return /시각|신호|마지막확인/.test(h) ? Utilities.formatDate(d, 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss')
                             : Utilities.formatDate(d, 'Asia/Seoul', 'yyyy-MM-dd');
}

function append_(k, obj) {
  var head = APP.TABS[k], sh = sheet_(k);
  sh.appendRow(head.map(function (h) { return cell_(obj[h]); }));
  wrote_(k);
}

/* 바뀐 열만 쓰되, 붙어 있는 열은 묶어서 한 번에 쓴다 (행 전체를 다시 쓰면 그 사이 바뀐 칸을 덮거나 글자가 날짜로 바뀔 수 있다) */
function update_(k, row, obj) {
  var head = APP.TABS[k], sh = wide_(k), runs = [];
  head.forEach(function (h, c) {
    if (!Object.prototype.hasOwnProperty.call(obj, h)) return;
    var r = runs[runs.length - 1];
    if (r && r.c + r.v.length === c) r.v.push(cell_(obj[h])); else runs.push({ c: c, v: [cell_(obj[h])] });
  });
  runs.forEach(function (r) { sh.getRange(row, r.c + 1, 1, r.v.length).setValues([r.v]); });
  wrote_(k);
}

function findContent_(id) {
  var all = readAll_('content');
  for (var i = 0; i < all.length; i++) if (all[i].ID === id) return all[i];
  return null;
}

function log_(step, id, msg, ms, tokens, result) {
  try {
    append_('log', { '시각': now_(), '단계': step, '콘텐츠ID': id || '', '내용': String(msg || '').slice(0, 500),
                     '소요ms': ms || '', '토큰수': tokens || '', '결과': result || '' });
  } catch (e) { Logger.log('log 실패: ' + e); }
}

function now_() { return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss'); }
function today_() { return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd'); }
function addDays_(ymd, n) {
  var d = new Date(ymd + 'T00:00:00+09:00'); d.setDate(d.getDate() + n);
  return Utilities.formatDate(d, 'Asia/Seoul', 'yyyy-MM-dd');
}

/* ================= 웹 요청 ================= */

function doGet(e) {
  var a = (e && e.parameter && e.parameter.action) || '';
  if (a === 'playlist') return json_(playlist_(e.parameter.tv, e.parameter.v));
  if (a === 'video') return json_(videoPart_(e.parameter.id, e.parameter.n));          // TV가 올린 영상을 나눠 받는다
  if (a === 'approve') return approvePage_(e.parameter.id);
  var t = HtmlService.createTemplateFromFile('Console');
  t.playerBase = playerBase_();
  return t.evaluate().setTitle(APP.NAME)
    .addMetaTag('viewport', 'width=device-width,initial-scale=1');   // 다른 사이트가 콘솔을 iframe 으로 띄우지 못한다(기본값)
}

/* 사무실 PC 포털 수집기가 새 글을 보낸다: { token, items:[{source, board, url, title, body, posted, dept, images:[{mime,data(base64)}]}] } */
function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    var token = prop_('COLLECT_TOKEN');   // 토큰이 아직 없으면(setup 전) 아무 요청도 받지 않는다
    if (!token || body.token !== token) return json_({ error: '토큰 불일치' });
    if (body.action === 'sources') return json_({ sources: loginSources_() });                      // 확인할 로그인 게시판 (토큰이 주소에 남지 않게 POST)
    if (body.action === 'status') { log_('수집기', '', body.message, '', '', body.ok ? '정상' : '알림');
      if (!body.ok) notifyAdmin_('포털 수집 알림', body.message); return json_({ ok: true }); }
    if (body.action === 'pick') return json_({ posts: pickPosts_(body.url, body.rows || []) });       // 목록 줄 → 게시글 고르기
    if (body.action === 'done') return json_(sourceDone_(body));                                  // 게시판 한 곳 확인 끝
    var res = ingestBatch_(body.items || []);
    return json_(res);
  } catch (err) {
    log_('수집기', '', '오류: ' + err, '', '', '실패');
    return json_({ error: String(err) });
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ================= TV 재생목록 ================= */

function playlist_(code, ver) {
  code = String(code || '').trim().toUpperCase();
  if (!code) return { error: 'tv 코드가 없습니다' };
  var tvs = readAll_('tv'), tv = null;
  tvs.forEach(function (t) { if (String(t['코드']).toUpperCase() === code) tv = t; });
  if (!tv) return { error: '등록되지 않은 TV 코드: ' + code };

  // 생존신호: 같은 TV는 1분에 한 번만 기록
  var cache = CacheService.getScriptCache(), ck = 'seen_' + code;
  if (!cache.get(ck)) {
    cache.put(ck, '1', 60);
    var lock = LockService.getScriptLock();
    if (lock.tryLock(5000)) {
      try { update_('tv', tv._row, { '마지막신호': now_(), '상태': '켜짐', '알림보냄': '', '플레이어버전': ver || '' }); }
      finally { lock.releaseLock(); }
    }
  }

  // 목록은 5분 캐시(TV가 2분마다 묻는다). 승인·중지·편성 등으로 시트가 바뀌면 세대 번호가 바뀌어 바로 새로 만든다
  var d = today_(), key = ['pl', cache.get('plgen') || '0', d, code].join('|'), hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  // 시작일이 안 된 예약 송출도 같이 보낸다: 인터넷이 끊겨도 플레이어가 시작일에 맞춰 튼다(index.html live()에서 시작일 검사)
  var items = [], tmap = templateMap_(), per = {};
  readAll_('source').forEach(function (s) { if (+s['건수']) per[s.ID] = +s['건수']; });   // 게시판마다 정한 슬라이드당 건수
  readAll_('content').forEach(function (c) {
    if (c['상태'] !== APP.STATUS.LIVE) return;
    if (!tvMatch_(c['TV'], code)) return;
    if (c['송출종료'] && c['송출종료'] < d) return;
    var it = toSlide_(c, tmap);
    if (per[it.board]) it.per = per[it.board];
    items.push(it);
  });
  var out = { tv: { code: code, name: tv['이름'] }, items: items, boards: autoBoards_(), program: programFor_(code), updated: now_() };
  try { cache.put(key, JSON.stringify(out), 300); } catch (e) {}          // 100KB를 넘으면 캐시 없이
  return out;
}

/* 한 번 승인된(자동 송출) 게시판: ID → 이름. TV가 이 게시판 글로 '목록 → 상세' 화면을 만든다 */
function autoBoards_() {
  var m = {};
  readAll_('source').forEach(function (x) { if (x['상태'] === '사용' && x['자동송출'] === 'Y') m[x.ID] = { name: x['이름'], updated: String(x['마지막확인'] || '').slice(0, 10) }; });
  return m;
}

/* TV 편성: 순서대로 [콘텐츠 n회 / 나머지 전체 n바퀴], 시간대·요일. 비어 있으면 승인된 것을 차례로 */
function programFor_(code) {
  return readAll_('program').filter(function (r) { return String(r['TV']).toUpperCase() === code; })
    .sort(function (a, b) { return (+a['순서'] || 0) - (+b['순서'] || 0); })
    .map(function (r) {
      return { type: r['종류'] === '나머지' ? 'rest' : 'item', id: r['콘텐츠ID'] || '', repeat: Math.max(1, +r['반복'] || 1),
               seconds: +r['표시초'] || 0, from: hm_(r['시작시각']), to: hm_(r['끝시각']), days: String(r['요일'] || '매일') };
    });
}
function hm_(v) { if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Seoul', 'HH:mm'); var m = String(v || '').match(/(\d{1,2}):(\d{2})/); return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : ''; }

/* 송출할 TV 정하기: 관리자는 그대로. 부서는 우리 부서 TV·공용 TV만, '전체'는 그 TV들로 바꾼다 */
function tvTarget_(u, tvs) {
  var l = tvList_(tvs).filter(function (x) { return x !== '없음'; });
  if (u.role === 'admin') return l.join(',') || (tvList_(tvs).length ? '없음' : '전체');
  var mine = tvsFor_(u).map(function (t) { return String(t.code).toUpperCase(); });
  if (!l.length && tvList_(tvs).length) return '없음';
  if (!l.length || l.indexOf('전체') >= 0) {
    if (!mine.length) throw new Error('송출할 수 있는 TV가 없습니다. 관리자에게 TV 등록을 요청해 주세요');
    return mine.join(',');
  }
  l.forEach(function (x) { if (mine.indexOf(x) < 0) throw new Error(x + ' TV에는 송출할 수 없어요 (우리 부서 TV와 공용 TV만 가능)'); });
  return l.join(',');
}
function tvList_(list) { return String(list || '').toUpperCase().split(/[,\s]+/).filter(String); }
function tvMatch_(list, code) {
  var l = tvList_(list);
  if (l.indexOf(code) >= 0) return true;
  return (!l.length || l.indexOf('전체') >= 0) && code !== 'DEMO';      // 시연용 TV에는 시연용 콘텐츠만
}
/* 콘텐츠의 TV 목록에 tv 를 넣거나 뺀 값. '전체'는 지금 있는 TV들(시연용 제외)로 펼친 뒤 바꾼다. 바꿀 것이 없으면 null */
function tvToggle_(list, tv, on, allTvs) {
  if (tvMatch_(list, tv) === !!on) return null;
  var l = tvList_(list);
  if (!l.length || l.indexOf('전체') >= 0) l = l.concat(allTvs.filter(function (x) { return x !== 'DEMO'; }));
  l = l.filter(function (x, i) { return x !== '전체' && x !== '없음' && x !== tv && l.indexOf(x) === i; });
  if (on) l.push(tv);
  return l.join(',') || '없음';
}

/* 부서가 만든 템플릿: ID → 슬라이드가 쓰는 객체 */
function templateMap_() {
  var m = {};
  readAll_('template').forEach(function (t) {
    m[t.ID] = { id: t.ID, name: t['이름'], dept: t['부서'], base: t['기반'] || 'navy', bg: t['배경'],
                color: t['글자색'], accent: t['강조색'], layout: t['배치'] || 'split', bgColor: t['바탕색'] || '',
                area: parseJson_(t['영역']), posterArea: parseJson_(t['포스터영역']),
                titleArea: parseJson_(t['제목영역']), titleColor: t['제목색'] || '', qrArea: parseJson_(t['QR영역']),
                qrUrl: t['QR주소'] || '', perSlide: t['공지수'] || '',
                tagArea: parseJson_(t['태그영역']), tags: parseJson_(t['태그']) || [], hide: parseJson_(t['숨김']) || {}, ddayArea: parseJson_(t['D데이']), dday: !!parseJson_(t['D데이']) };
  });
  return m;
}

/* 직접 넣은 태그(최대 4개, 글자 6자, 자리는 화면에서 자동)와 끈 요소 정리 */
function tagsJson_(a) {
  var l = (a || []).filter(function (g) { return g && String(g.text || '').trim(); }).slice(0, 4).map(function (g) {
    return { text: (function (t) { return t.charAt(0) === '#' ? t.slice(0, 7) : t.slice(0, 6); })(String(g.text).trim()) };
  });
  return l.length ? JSON.stringify(l) : '';
}
function hideJson_(h) {
  var o = {};
  ['title', 'body', 'tag', 'poster', 'qr'].forEach(function (k) { if (h && h[k]) o[k] = 1; });
  return Object.keys(o).length ? JSON.stringify(o) : '';
}

/* 기본 템플릿이 지워진(옛) 템플릿이면 CNU NOTICE로 */
function okTpl_(id) {
  if (!id) return APP.DEFAULT_TEMPLATE;
  if (APP.BUILTIN_TEMPLATES.some(function (b) { return b[0] === id; }) || templateMap_()[id]) return id;
  return APP.DEFAULT_TEMPLATE;
}

function parseJson_(v) { try { return v ? JSON.parse(v) : null; } catch (e) { return null; } }

function toSlide_(c, tmap) {
  var tp = String(c['템플릿'] || '').trim();
  return {
    template: tmap && tmap[tp] ? tmap[tp] : (tmap && tp && !APP.BUILTIN_TEMPLATES.some(function (b) { return b[0] === tp; }) ? APP.DEFAULT_TEMPLATE : okTpl_(tp)),   // 지워진 템플릿은 기본으로
    kind: c['형식'] || '포스터', media: parseJson_(c['미디어']) || null,
    id: c.ID, badge: c['분류'], dept: c['부서'], title: c['제목'],
    lines: [c['핵심1'], c['핵심2']].concat(String(c['핵심3'] || '').split('\n')).filter(String).slice(0, 6),   // 4~6줄은 핵심3 칸에 줄바꿈으로
    period: c['기간표시'], target: c['대상'], place: c['장소'], apply: c['신청'],
    url: c['원문주소'], qr: c['QR주소'] || '', style: parseJson_(c['꾸밈']) || {}, image: c['이미지'], start: c['송출시작'], end: c['송출종료'],
    seconds: c['표시초'] === '' || c['표시초'] == null ? 15 : +c['표시초'],
    board: c['수집원'] || '', noDue: noDue_(c)
  };
}

/* 자동 송출 글의 송출종료가 진짜 마감일이 아니라 임시로 넣은 날짜면 TV에 마감·D-day를 보이지 않는다 */
function noDue_(c) {
  return c['처리자'] === APP.AUTO_BY && (/마감일 없어/.test(c['확인필요']) || c['송출종료'] === addDays_(c['송출시작'] || today_(), 90));
}

/* ================= 올린 파일 정리: 송출이 끝나면 드라이브 휴지통으로 ================= */

/* 콘텐츠가 쓰는 드라이브 파일 ID (주소로 불러오는 그림은 해당 없음) */
function driveIds_(c) {
  var m = parseJson_(c['미디어']) || {};
  return [c['이미지'], m.file].concat(m.slides || []).map(String).filter(function (v) { return /^[\w-]{20,}$/.test(v); });
}
/* 아직 쓰는 파일: 승인대기·송출중, 최근 7일 안에 AI가 거른 글(되살릴 수 있음), 템플릿 배경 */
function usedIds_(all) {
  var used = {}, week = addDays_(today_(), -7);
  all.forEach(function (c) {
    var st = c['상태'];
    if (st === APP.STATUS.WAIT || st === APP.STATUS.LIVE || (st === APP.STATUS.SKIP && String(c['등록시각']) >= week))
      driveIds_(c).forEach(function (id) { used[id] = 1; });
  });
  readAll_('template').forEach(function (t) { used[String(t['배경'])] = 1; });
  return used;
}
/* 포스터 폴더에 있는 파일 중, 끝난 콘텐츠만 쓰던 것을 휴지통으로 (30일 안에는 되살릴 수 있음) */
function sweepFiles_() {
  var n = 0;
  try {
    var all = readAll_('content'), used = usedIds_(all), done = {};
    all.forEach(function (c) { driveIds_(c).forEach(function (id) { if (!used[id]) done[id] = 1; }); });
    if (!Object.keys(done).length) return 0;
    var it = DriveApp.getFolderById(prop_('POSTER_FOLDER_ID')).getFiles();
    while (it.hasNext()) { var f = it.next(); if (done[f.getId()] && !f.isTrashed()) { f.setTrashed(true); n++; } }
    if (n) log_('파일정리', '', '송출이 끝난 파일 ' + n + '개를 드라이브 휴지통으로 보냈습니다', '', '', '정상');
  } catch (e) { log_('파일정리', '', '오류: ' + e, '', '', '실패'); }
  return n;
}
/* 중지했던 콘텐츠를 다시 송출할 때 휴지통에서 꺼낸다 */
function untrashFiles_(c) {
  driveIds_(c).forEach(function (id) { try { var f = DriveApp.getFileById(id); if (f.isTrashed()) f.setTrashed(false); } catch (e) {} });
}

/* ================= 정기 작업 ================= */

/* 매일 0시: 기간 끝난 송출을 내린다 */
function dailyCleanup(e) {
  internalOnly_(e, 'dailyCleanup');
  var d = today_(), n = 0;
  readAll_('content').forEach(function (c) {
    if (c['상태'] === APP.STATUS.LIVE && c['송출종료'] && c['송출종료'] < d) {
      update_('content', c._row, { '상태': APP.STATUS.END }); n++;
    }
  });
  log_('만료정리', '', '기간이 끝난 ' + n + '건을 내렸습니다', '', '', '정상');
  sweepFiles_();
}

/* 30분마다: 근무시간(평일 8–19시)에 신호가 끊긴 TV를 알린다 */
function checkTvs(e) {
  internalOnly_(e, 'checkTvs');
  var now = new Date(), h = +Utilities.formatDate(now, 'Asia/Seoul', 'H'), dow = +Utilities.formatDate(now, 'Asia/Seoul', 'u');
  if (dow > 5 || h < 8 || h >= 19) return;
  var off = [], rows = [];
  readAll_('tv').forEach(function (t) {
    if (t['코드'] === 'DEMO' || !t['마지막신호']) return;
    var last = new Date(String(t['마지막신호']).replace(' ', 'T') + '+09:00');
    if ((now - last) / 60000 > APP.OFFLINE_MIN) {
      if (t['상태'] !== '꺼짐') update_('tv', t._row, { '상태': '꺼짐' });
      if (!t['알림보냄']) { off.push(t['이름'] + ' (' + t['코드'] + ', 마지막 신호 ' + t['마지막신호'] + ')'); rows.push(t._row); }
    }
  });
  if (off.length) {
    notifyAdmin_('TV 화면 꺼짐 ' + off.length + '대', '아래 TV에서 신호가 ' + APP.OFFLINE_MIN + '분 넘게 없습니다.\n\n- ' + off.join('\n- ') +
                 '\n\n미니PC 전원·인터넷을 확인해 주세요.');
    rows.forEach(function (r) { update_('tv', r, { '알림보냄': now_() }); });     // 메일을 보낸 뒤에 표시(실패하면 다음 점검 때 다시)
    log_('TV점검', '', '꺼짐: ' + off.join(', '), '', '', '알림');
  }
}

function notifyAdmin_(subject, text) {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), '[' + APP.NAME + '] ' + subject, text);
}

/* ================= 콘솔 (google.script.run) ================= */

/* 접속코드 → { role:'admin'|'dept', dept, name } */
/* 접속코드 맞히기 막기: 틀린 코드가 10분 안에 20번 들어오면 10분 동안 모든 접속코드를 받지 않는다(맞는 코드도).
   잠그는 동안에는 맞는지 틀리는지 알려 주지 않으므로 계속 시도해도 알아낼 수 없다. 잠기면 관리자에게 메일 */
var AUTH_MAX_FAIL = 20, AUTH_WINDOW_SEC = 600, AUTH_LOCK_SEC = 600;
function authFail_() {
  var c = CacheService.getScriptCache(), n = (+c.get('auth_fail') || 0) + 1;
  if (n < AUTH_MAX_FAIL) { c.put('auth_fail', String(n), AUTH_WINDOW_SEC); return; }
  c.put('auth_fail', '0', AUTH_WINDOW_SEC);
  c.put('auth_lock', '1', AUTH_LOCK_SEC);
  log_('보안', '', '접속코드가 ' + n + '번 틀려 10분 동안 로그인을 막음', '', '', '알림');
  var p = PropertiesService.getScriptProperties();                 // 알림 메일은 하루 한 번만 (계속 공격받아도 메일 한도를 넘기지 않게)
  if (p.getProperty('AUTH_MAIL_DAY') === today_()) return;
  p.setProperty('AUTH_MAIL_DAY', today_());
  try { notifyAdmin_('접속코드 연속 실패', '틀린 접속코드가 10분 안에 ' + n + '번 들어와 10분 동안 모든 로그인을 막았습니다.\n' +
                     '직원이 코드를 잘못 넣은 것이 아니라면 TV관리에서 부서 접속코드를 새로 발급하는 것을 검토해 주세요.\n(오늘 다시 잠겨도 메일은 더 보내지 않고 활동 기록에만 남깁니다)'); } catch (e) {}
}

function auth_(code) {
  code = String(code || '').trim().toUpperCase();
  if (!code) throw new Error('접속코드를 입력해 주세요');
  if (CacheService.getScriptCache().get('auth_lock')) throw new Error('접속코드가 여러 번 틀려 잠시 로그인을 막았어요. 10분 뒤 다시 시도해 주세요');
  if (code === String(prop_('ADMIN_CODE', '')).toUpperCase()) return { role: 'admin', dept: '', name: '관리자', defaultTemplate: okTpl_(prop_('ADMIN_TEMPLATE', APP.DEFAULT_TEMPLATE)) };
  var hit = null;
  readAll_('dept').forEach(function (d) { if (String(d['접속코드']).toUpperCase() === code) hit = d; });
  if (!hit) { authFail_(); throw new Error('접속코드가 맞지 않습니다'); }
  return { role: 'dept', dept: hit['부서'], name: hit['부서'], defaultTv: hit['기본TV'], defaultTemplate: okTpl_(hit['기본템플릿']) };
}

function apiLogin(code) {
  var u = auth_(code);
  return { user: u, tvs: tvsFor_(u), templates: templatesFor_(u), playerBase: playerBase_() };
}

function tvsFor_(u) {
  return readAll_('tv').filter(function (t) {
    return u.role === 'admin' || t['부서'] === u.dept || (u.dept !== '시연용' && (t['부서'] === '공용' || !t['부서']));   // 부서는 자기 TV + 공용 TV
  }).map(function (t) {
    return { code: t['코드'], name: t['이름'], place: t['위치'], dept: t['부서'], lastSeen: t['마지막신호'], state: t['상태'] || '신호 없음' };
  });
}

function visible_(u, c) { return u.role === 'admin' || c['부서'] === u.dept; }

/* 고를 수 있는 템플릿: 기본 4종 + 우리 부서(관리자는 전체)가 만든 것 */
function templatesFor_(u) {
  var list = APP.BUILTIN_TEMPLATES.map(function (b) { return { id: b[0], name: b[1], builtin: true, def: b[0] }; });
  var m = templateMap_();
  Object.keys(m).forEach(function (k) {
    if (u.role === 'admin' || m[k].dept === u.dept || m[k].dept === '전체') list.push({ id: k, name: m[k].name, dept: m[k].dept, def: m[k] });
  });
  return list;
}

/* 파일 앞부분(매직 넘버)으로 그림 종류 확인. 그림이 아니면 '' */
function imageType_(b) {
  var h = function (i) { return (b[i] + 256) % 256; };
  if (!b || b.length < 12) return '';
  if (h(0) === 0xFF && h(1) === 0xD8 && h(2) === 0xFF) return 'image/jpeg';
  if (h(0) === 0x89 && h(1) === 0x50 && h(2) === 0x4E && h(3) === 0x47) return 'image/png';
  if (h(0) === 0x47 && h(1) === 0x49 && h(2) === 0x46) return 'image/gif';
  if (h(0) === 0x52 && h(1) === 0x49 && h(2) === 0x46 && h(3) === 0x46 && h(8) === 0x57 && h(9) === 0x45 && h(10) === 0x42 && h(11) === 0x50) return 'image/webp';
  return '';
}

/* 템플릿 만들기: 배경 이미지(16:9 권장) + 글자색·강조색·배치 */
function apiSaveTemplate(code, t) { return locked_(function () { return apiSaveTemplate_(code, t); }); }
function apiSaveTemplate_(code, t) {
  var u = auth_(code);
  if (!t || !String(t.name || '').trim()) throw new Error('템플릿 이름을 입력해 주세요');
  var bg = t.bgId || '';
  if (!bg && t.file && t.file.data) {
    var bytes = Utilities.base64Decode(t.file.data), mime = imageType_(bytes);      // 보낸 쪽 말(mime)이 아니라 파일 내용으로 확인
    if (!mime) throw new Error('배경은 그림 파일(JPG·PNG·WEBP·GIF)만 됩니다');
    if (bytes.length > 10 * 1024 * 1024) throw new Error('배경 그림은 10MB 이하로 올려 주세요');
    var blob = Utilities.newBlob(bytes, mime, String(t.file.name || 'bg').slice(0, 60));
    bg = savePoster_(blob, '템플릿_' + t.name);
  }
  tplHead_();
  var id = 'T' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyMMddHHmmss');
  append_('template', { 'ID': id, '이름': String(t.name).trim().slice(0, 20), '부서': u.role === 'admin' ? (t.dept || '전체') : u.dept,
                        '기반': t.base || 'navy', '배경': bg, '글자색': t.color || '', '강조색': t.accent || '',
                        '배치': t.layout || 'split', '등록시각': now_(), '바탕색': t.bgColor || '',
                        '영역': t.area ? JSON.stringify(t.area) : '', '포스터영역': t.posterArea ? JSON.stringify(t.posterArea) : '',
                        'AI판단': t.reason || '', '제목영역': t.titleArea ? JSON.stringify(t.titleArea) : '', '제목색': t.titleColor || '',
                        'QR영역': t.qrArea ? JSON.stringify(t.qrArea) : '', 'QR주소': t.qrUrl || '', '공지수': t.perSlide || '',
                        '태그영역': t.tagArea ? JSON.stringify(t.tagArea) : '', '태그': tagsJson_(t.tags), '숨김': hideJson_(t.hide), 'D데이': t.dday ? DDAY_ON_ : '' });
  log_('템플릿', '', u.name + ' 템플릿 추가: ' + t.name, '', '', '완료');
  return templatesFor_(u);
}

/* 템플릿 시트 머리줄에 새 열(QR영역 등)이 없으면 채운다 */
function contentHead_() { var h = APP.TABS.content; cols_(sheet_('content'), h.length).getRange(1, 1, 1, h.length).setValues([h]); }
function sourceHead_() { var h = APP.TABS.source; cols_(sheet_('source'), h.length).getRange(1, 1, 1, h.length).setValues([h]); }
function tplHead_() { var h = APP.TABS.template; cols_(sheet_('template'), h.length).getRange(1, 1, 1, h.length).setValues([h]); }

/* 세부조정: 보여줄 항목·태그·한 화면 홍보 수만 바꾼다. 자리는 화면에서 자동으로 정하므로 저장된 영역은 건드리지 않는다 */
var DDAY_ON_ = '{"on":1}';
function apiUpdateTemplate(code, id, a) { return locked_(function () { return apiUpdateTemplate_(code, id, a); }); }
function apiUpdateTemplate_(code, id, a) {
  var u = auth_(code), hit = null;
  readAll_('template').forEach(function (t) { if (t.ID === id) hit = t; });
  if (!hit || (u.role !== 'admin' && hit['부서'] !== u.dept)) throw new Error('고칠 수 없는 템플릿입니다');
  tplHead_();
  update_('template', hit._row, { '공지수': a.perSlide || '', '태그': tagsJson_(a.tags), '숨김': hideJson_(a.hide), 'D데이': a.dday ? hit['D데이'] || DDAY_ON_ : '' });
  log_('템플릿', '', u.name + ' 템플릿 세부조정: ' + hit['이름'], '', '', '완료');
  return templatesFor_(u);
}

function apiDeleteTemplate(code, id) { return locked_(function () { return apiDeleteTemplate_(code, id); }); }
function apiDeleteTemplate_(code, id) {
  var u = auth_(code), hit = null;
  readAll_('template').forEach(function (t) { if (t.ID === id) hit = t; });
  if (!hit || (u.role !== 'admin' && hit['부서'] !== u.dept)) throw new Error('지울 수 없는 템플릿입니다');
  sheet_('template').deleteRow(hit._row);
  return templatesFor_(u);
}

/* 부서 기본 템플릿 바꾸기 */
function apiSetDefaultTemplate(code, id) { return locked_(function () { return apiSetDefaultTemplate_(code, id); }); }
function apiSetDefaultTemplate_(code, id) {
  var u = auth_(code);
  if (!templatesFor_(u).some(function (t) { return t.id === id; })) throw new Error('고를 수 없는 템플릿입니다');   // 없는 번호·다른 부서 템플릿은 저장하지 않는다
  if (u.role === 'admin') { PropertiesService.getScriptProperties().setProperty('ADMIN_TEMPLATE', id); return true; }
  readAll_('dept').forEach(function (d) { if (d['부서'] === u.dept) update_('dept', d._row, { '기본템플릿': id }); });
  return true;
}

function apiState(code) {
  var u = auth_(code), out = { wait: [], live: [], skipped: [], tvs: tvsFor_(u), user: u, templates: templatesFor_(u), sources: sourcesFor_(u) };
  var tmap = templateMap_();
  readAll_('content').forEach(function (c) {
    if (!visible_(u, c)) return;
    var item = toCard_(c, tmap);
    if (c['상태'] === APP.STATUS.WAIT) out.wait.push(item);
    else if (c['상태'] === APP.STATUS.LIVE) out.live.push(item);
    else if (c['상태'] === APP.STATUS.SKIP && c['등록시각'] >= addDays_(today_(), -7)) out.skipped.push(item);
  });
  out.wait.reverse(); out.skipped.reverse();
  return out;
}

function toCard_(c, tmap) {
  var s = toSlide_(c, tmap);
  s.status = c['상태']; s.source = c['출처']; s.tvs = c['TV']; s.reason = c['판단이유'];
  s.check = c['확인필요']; s.evidence = c['근거']; s.created = c['등록시각']; s.templateId = String(c['템플릿'] || '');
  return s;
}

function apiLog(code) {
  var u = auth_(code);
  if (u.role !== 'admin') throw new Error('관리자만 볼 수 있습니다');
  var rows = readAll_('log');
  return rows.slice(-80).reverse();
}

/* 한꺼번에 승인: ids 전체를 각자 정해진 TV로(또는 tvs 로 바꿔서) 송출 */
function apiApproveMany(code, ids, tvs) { return locked_(function () { return apiApproveMany_(code, ids, tvs); }); }
function apiApproveMany_(code, ids, tvs) {
  var u = auth_(code), all = readAll_('content'), n = 0;
  (ids || []).forEach(function (id) {
    var c = null; all.forEach(function (x) { if (x.ID === id) c = x; });
    if (!c || !visible_(u, c) || c['상태'] !== APP.STATUS.WAIT) return;
    update_('content', c._row, { '상태': APP.STATUS.LIVE, '승인시각': now_(), '처리자': u.name,
                                 '송출시작': c['송출시작'] || today_(), 'TV': tvTarget_(u, tvs || c['TV'] || u.defaultTv || '전체') });
    n++;
  });
  log_('일괄 승인', '', u.name + ' ' + n + '건 한꺼번에 승인' + (tvs ? ' → ' + tvs : ''), '', '', '송출');
  return apiState(code);
}
function apiRejectMany(code, ids) { return locked_(function () { return apiRejectMany_(code, ids); }); }
function apiRejectMany_(code, ids) {
  var u = auth_(code), all = readAll_('content'), n = 0;
  (ids || []).forEach(function (id) {
    var c = null; all.forEach(function (x) { if (x.ID === id) c = x; });
    if (!c || !visible_(u, c) || c['상태'] !== APP.STATUS.WAIT) return;
    update_('content', c._row, { '상태': APP.STATUS.REJECT, '처리자': u.name, '승인시각': now_() }); n++;
  });
  log_('일괄 반려', '', u.name + ' ' + n + '건 반려', '', '', '반려');
  sweepFiles_();
  return apiState(code);
}

/* 송출 중인 것 한꺼번에: op = { tv:'TV1,TV2' } TV 바꿔 송출 | { end:'yyyy-MM-dd' } 종료일 변경 | { stop:true } 모든 TV에서 송출 중지
   | { off:'TV1' } 그 TV에서만 내리기 (남는 TV가 없으면 송출 중지) */
function apiLiveMany(code, ids, op) { return locked_(function () { return apiLiveMany_(code, ids, op || {}); }); }
function apiLiveMany_(code, ids, op) {
  var u = auth_(code), all = readAll_('content'), n = 0, upd, what;
  if (op.off) return offTv_(code, u, all, ids, String(op.off).toUpperCase());
  if (op.stop) { upd = { '상태': APP.STATUS.STOP, '처리자': u.name }; what = '송출 중지'; }
  else if (op.end) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(op.end)) throw new Error('종료일을 골라 주세요');
    if (op.end < today_()) throw new Error('종료일은 오늘 이후로 골라 주세요');
    upd = { '송출종료': op.end, '처리자': u.name }; what = '종료일 ' + op.end + '로 변경';
  } else if (op.tv) { upd = { 'TV': tvTarget_(u, op.tv), '처리자': u.name }; what = upd['TV'] + ' TV로 송출'; }
  else throw new Error('무엇을 할지 골라 주세요');
  (ids || []).forEach(function (id) {
    var c = null; all.forEach(function (x) { if (x.ID === id) c = x; });
    if (!c || !visible_(u, c) || c['상태'] !== APP.STATUS.LIVE) return;
    update_('content', c._row, upd); n++;
  });
  log_('일괄 처리', '', u.name + ' 송출 중 ' + n + '건 ' + what, '', '', op.stop ? '중지' : '송출');
  if (op.stop) sweepFiles_();
  return apiState(code);
}

/* ---------- TV 편성 (TV별로 무엇을, 어떤 순서·시간으로) ---------- */
function offTv_(code, u, all, ids, tv) {
  canTv_(u, tv);
  var allTvs = readAll_('tv').map(function (t) { return String(t['코드']).toUpperCase(); }), n = 0, ended = 0;
  (ids || []).forEach(function (id) {
    var c = null; all.forEach(function (x) { if (x.ID === id) c = x; });
    if (!c || !visible_(u, c) || c['상태'] !== APP.STATUS.LIVE) return;
    var v = tvToggle_(c['TV'], tv, false, allTvs);
    if (v === null) return;                                              // 원래 이 TV에 안 나오던 글
    if (v === '없음') { update_('content', c._row, { '상태': APP.STATUS.STOP, '처리자': u.name }); ended++; }
    else update_('content', c._row, { 'TV': v });                        // 처리자는 그대로: 자동 송출 글의 마감 표시 기준이라서
    n++;
  });
  log_('일괄 처리', '', u.name + ' 송출 중 ' + n + '건 ' + tv + '에서만 내림' + (ended ? ' (남은 TV가 없는 ' + ended + '건은 송출 중지)' : ''), '', '', '중지');
  if (ended) sweepFiles_();
  return apiState(code);
}
function canTv_(u, code) {
  var ok = false;
  tvsFor_(u).forEach(function (t) { if (String(t.code).toUpperCase() === String(code).toUpperCase()) ok = true; });
  if (!ok) throw new Error('이 TV를 관리할 권한이 없습니다');
}
function apiProgram(code, tv) {
  var u = auth_(code); canTv_(u, tv); tv = String(tv).toUpperCase();
  var tmap = templateMap_(), d = today_(), items = [];
  readAll_('content').forEach(function (c) {
    if (c['상태'] !== APP.STATUS.LIVE || (c['송출종료'] && c['송출종료'] < d)) return;
    if (!visible_(u, c) && !tvMatch_(c['TV'], tv)) return;
    var it = toCard_(c, tmap); it.on = tvMatch_(c['TV'], tv); items.push(it);
  });
  return { tv: tv, program: programFor_(tv), items: items };
}
/* entries: [{type:'item'|'rest', id, repeat, seconds, from, to, days}], onIds: 이 TV에서 송출할 콘텐츠 ID 목록 */
function apiSaveProgram(code, tv, entries, onIds) { return locked_(function () { return apiSaveProgram_(code, tv, entries, onIds); }); }
function apiSaveProgram_(code, tv, entries, onIds) {
  var u = auth_(code); canTv_(u, tv); tv = String(tv).toUpperCase();
  var sh = sheet_('program');
  readAll_('program').filter(function (r) { return String(r['TV']).toUpperCase() === tv; })
    .map(function (r) { return r._row; }).sort(function (a, b) { return b - a; }).forEach(function (row) { sh.deleteRow(row); });
  (entries || []).forEach(function (e, i) {
    append_('program', { 'TV': tv, '순서': i + 1, '종류': e.type === 'rest' ? '나머지' : '콘텐츠', '콘텐츠ID': e.id || '',
                         '반복': Math.max(1, +e.repeat || 1), '표시초': +e.seconds || '', '시작시각': e.from ? "'" + e.from : '',
                         '끝시각': e.to ? "'" + e.to : '', '요일': e.days || '매일' });
  });
  if (onIds) {                                   // 이 TV에서 송출할지(체크) → 콘텐츠의 TV 목록에 넣고 빼기
    var allTvs = readAll_('tv').map(function (t) { return String(t['코드']).toUpperCase(); });
    var on = {}; onIds.forEach(function (id) { on[id] = 1; });
    readAll_('content').forEach(function (c) {
      if (c['상태'] !== APP.STATUS.LIVE || !visible_(u, c)) return;
      var v = tvToggle_(c['TV'], tv, !!on[c.ID], allTvs);
      if (v !== null) update_('content', c._row, { 'TV': v });
    });
  }
  log_('편성', '', u.name + ' ' + tv + ' 편성 저장 (' + (entries || []).length + '줄)', '', '', '완료');
  return apiProgram(code, tv);
}

/* ---------- 부서·TV 관리 (관리자) / 우리 부서 TV (부서) ---------- */
function apiAdmin(code) {
  var u = auth_(code);
  if (u.role !== 'admin') throw new Error('관리자만 볼 수 있습니다');
  return { depts: readAll_('dept').map(function (d) { return { dept: d['부서'], mail: d['담당메일'], code: d['접속코드'], tv: d['기본TV'] }; }),
           tvs: tvsFor_(u) };
}
function apiSaveDept(code, d) { return locked_(function () { return apiSaveDept_(code, d); }); }
function apiSaveDept_(code, d) {
  var u = auth_(code);
  if (u.role !== 'admin') throw new Error('관리자만 부서를 만들 수 있습니다');
  var name = String(d.dept || '').trim(); if (!name) throw new Error('부서 이름을 입력해 주세요');
  var hit = null; readAll_('dept').forEach(function (x) { if (x['부서'] === name) hit = x; });
  var want = d.code ? pickCode_(d.code, name) : '';
  var tv = String(d.tv || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, ''); d.tv = tv;
  if (!hit && tv && !readAll_('tv').some(function (x) { return String(x['코드']).toUpperCase() === tv; }))     // 새 부서의 기본 TV가 없으면 같이 만든다
    append_('tv', { '코드': tv, '이름': name + ' TV', '위치': '', '부서': name, '상태': '신호 없음' });
  if (hit) update_('dept', hit._row, { '담당메일': d.mail || hit['담당메일'], '기본TV': d.tv || hit['기본TV'], '접속코드': want || (d.newCode ? newDeptCode_() : hit['접속코드']) });
  else append_('dept', { '부서': name, '담당메일': d.mail || '', '접속코드': want || newDeptCode_(), '자동승인': 'N', '기본TV': d.tv || '', '기본템플릿': APP.DEFAULT_TEMPLATE });
  log_('부서 관리', '', (hit ? '수정: ' : '추가: ') + name + (want || d.newCode ? ' (접속코드 변경)' : ''), '', '', '완료');
  return apiAdmin(code);
}
/* 관리자가 직접 정한 접속코드: 영문으로 시작하는 영문·숫자 6~12자, 다른 부서·관리자 코드와 겹치지 않게 */
function pickCode_(v, dept) {
  var c = String(v).trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]{5,11}$/.test(c)) throw new Error('접속코드는 영문으로 시작하는 영문·숫자 6~12자로 정해 주세요');
  var used = c === String(prop_('ADMIN_CODE', '')).toUpperCase();
  readAll_('dept').forEach(function (x) { if (x['부서'] !== dept && String(x['접속코드']).toUpperCase() === c) used = true; });
  if (used) throw new Error('이미 쓰고 있는 접속코드예요. 다른 코드로 정해 주세요');
  return c;
}
function newDeptCode_() {
  var used = {}; readAll_('dept').forEach(function (x) { used[String(x['접속코드']).toUpperCase()] = 1; });
  var c; do { c = randomCode_(6); } while (used[c] || c === String(prop_('ADMIN_CODE', '')).toUpperCase());
  return c;
}
function apiSaveTv(code, t) { return locked_(function () { return apiSaveTv_(code, t); }); }
function apiSaveTv_(code, t) {
  var u = auth_(code), c = String(t.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!c) throw new Error('TV 코드(영문·숫자)를 입력해 주세요');
  var hit = null;
  readAll_('tv').forEach(function (x) { if (String(x['코드']).toUpperCase() === c) hit = x; });
  var dept = u.role !== 'admin' ? u.dept : (t.dept || (hit && hit['부서']) || '공용');     // 관리자가 부서를 비우고 고치면 원래 부서 유지
  if (hit && u.role !== 'admin' && hit['부서'] !== u.dept) throw new Error('다른 부서가 쓰는 TV 코드입니다');
  if (hit) update_('tv', hit._row, { '이름': t.name || hit['이름'], '위치': t.place || hit['위치'], '부서': dept });
  else append_('tv', { '코드': c, '이름': t.name || c, '위치': t.place || '', '부서': dept, '상태': '신호 없음' });
  log_('TV 관리', '', u.name + (hit ? ' 수정: ' : ' 추가: ') + c, '', '', '완료');
  return tvsFor_(u);
}
/* TV 지우기: 관리자는 모든 TV, 부서는 자기 부서 TV만(공용 TV는 관리자만). 그 TV의 편성도 같이 지운다.
   홍보물의 TV 칸에 남은 코드는 그대로 둔다(없는 TV는 재생목록을 받지 않으므로 영향 없음) */
function apiDeleteTv(code, tv) { return locked_(function () { return apiDeleteTv_(code, tv); }); }
function apiDeleteTv_(code, tv) {
  var u = auth_(code), c = String(tv || '').trim().toUpperCase(), hit = null;
  readAll_('tv').forEach(function (x) { if (String(x['코드']).toUpperCase() === c) hit = x; });
  if (!hit) throw new Error('없는 TV 코드입니다');
  if (u.role !== 'admin' && hit['부서'] !== u.dept) throw new Error('우리 부서 TV만 지울 수 있어요');
  var sh = sheet_('program');
  readAll_('program').filter(function (r) { return String(r['TV']).toUpperCase() === c; })
    .map(function (r) { return r._row; }).sort(function (a, b) { return b - a; }).forEach(function (row) { sh.deleteRow(row); });
  sheet_('tv').deleteRow(hit._row);
  log_('TV 관리', '', u.name + ' 삭제: ' + c + ' (' + hit['이름'] + ')', '', '', '완료');
  return tvsFor_(u);
}
/* 부서 지우기(관리자): 부서 줄이 없어지면 그 접속코드로는 더 들어올 수 없다.
   그 부서의 홍보물·TV·템플릿은 기록으로 남겨 둔다(관리자 화면에서 계속 보이고 고칠 수 있음) */
function apiDeleteDept(code, dept) { return locked_(function () { return apiDeleteDept_(code, dept); }); }
function apiDeleteDept_(code, dept) {
  var u = auth_(code);
  if (u.role !== 'admin') throw new Error('관리자만 부서를 지울 수 있습니다');
  var hit = null; readAll_('dept').forEach(function (x) { if (x['부서'] === dept) hit = x; });
  if (!hit) throw new Error('없는 부서입니다');
  sheet_('dept').deleteRow(hit._row);
  log_('부서 관리', '', '삭제: ' + dept + ' (접속코드 사용 중지)', '', '', '완료');
  return apiAdmin(code);
}

/* 승인(수정 포함): fields 가 있으면 고친 내용으로 저장 */
function apiApprove(code, id, fields) { return locked_(function () { return apiApprove_(code, id, fields); }); }
function apiApprove_(code, id, fields) {
  if (fields && (fields.qr != null || fields.style)) contentHead_();
  var u = auth_(code), c = findContent_(id);
  if (!c || !visible_(u, c)) throw new Error('콘텐츠를 찾을 수 없습니다');
  if (c['상태'] === APP.STATUS.SKIP) throw new Error('AI가 제외한 글은 먼저 [되살리기]로 승인대기에 옮긴 뒤 승인해 주세요');
  var upd = fieldsToRow_(fields || {});
  var edited = Object.keys(upd).filter(function (k) { return String(upd[k]) !== String(c[k]); }).length;
  if (c['상태'] !== APP.STATUS.WAIT && c['상태'] !== APP.STATUS.LIVE) untrashFiles_(c);      // 중지·반려했던 글이면 파일을 휴지통에서 꺼낸다
  upd['상태'] = APP.STATUS.LIVE;
  upd['승인시각'] = now_();
  upd['처리자'] = u.name;
  upd['수정횟수'] = (+c['수정횟수'] || 0) + (edited ? 1 : 0);
  if (!upd['송출시작'] && !c['송출시작']) upd['송출시작'] = today_();
  upd['TV'] = tvTarget_(u, upd['TV'] || c['TV'] || u.defaultTv || '전체');
  update_('content', c._row, upd);
  log_('승인', id, u.name + ' 승인' + (edited ? ' (사람이 ' + edited + '개 항목 수정)' : ' (수정 없음)'), '', '', '송출');
  return apiState(code);
}

function apiReject(code, id, why) { return locked_(function () { return apiReject_(code, id, why); }); }
function apiReject_(code, id, why) {
  var u = auth_(code), c = findContent_(id);
  if (!c || !visible_(u, c)) throw new Error('콘텐츠를 찾을 수 없습니다');
  if (c['상태'] !== APP.STATUS.WAIT && c['상태'] !== APP.STATUS.SKIP) throw new Error('승인대기 중인 글만 반려할 수 있어요 (송출 중이면 [중지]를 눌러 주세요)');
  update_('content', c._row, { '상태': APP.STATUS.REJECT, '처리자': u.name, '승인시각': now_() });
  log_('반려', id, u.name + ' 반려: ' + (why || ''), '', '', '반려');
  sweepFiles_();
  return apiState(code);
}

function apiStop(code, id) { return locked_(function () { return apiStop_(code, id); }); }
function apiStop_(code, id) {
  var u = auth_(code), c = findContent_(id);
  if (!c || !visible_(u, c)) throw new Error('콘텐츠를 찾을 수 없습니다');
  if (c['상태'] !== APP.STATUS.LIVE) throw new Error('송출 중인 글만 중지할 수 있어요');
  update_('content', c._row, { '상태': APP.STATUS.STOP, '처리자': u.name });
  log_('중지', id, u.name + ' 송출 중지', '', '', '중지');
  sweepFiles_();
  return apiState(code);
}

/* AI가 거른 글을 사람이 되살림 → 승인대기로 */
function apiRestore(code, id) { return locked_(function () { return apiRestore_(code, id); }); }
function apiRestore_(code, id) {
  var u = auth_(code), c = findContent_(id);
  if (!c || !visible_(u, c)) throw new Error('콘텐츠를 찾을 수 없습니다');
  if (c['상태'] !== APP.STATUS.SKIP) throw new Error('AI가 제외한 글만 되살릴 수 있어요');
  untrashFiles_(c);
  update_('content', c._row, { '상태': APP.STATUS.WAIT });
  log_('되살림', id, u.name + '이(가) AI 제외 판단을 뒤집음', '', '', '승인대기');
  return apiState(code);
}

function fieldsToRow_(f) {
  var map = { title: '제목', period: '기간표시', target: '대상', place: '장소', apply: '신청',
              start: '송출시작', end: '송출종료', tvs: 'TV', seconds: '표시초', badge: '분류', template: '템플릿', image: '이미지', qr: 'QR주소' };
  var o = {};
  Object.keys(map).forEach(function (k) { if (f[k] != null) o[map[k]] = f[k]; });
  if (f.style) o['꾸밈'] = JSON.stringify(f.style);
  if (f.lines) { o['핵심1'] = f.lines[0] || ''; o['핵심2'] = f.lines[1] || ''; o['핵심3'] = f.lines.slice(2, 6).join('\n'); }
  return o;
}

/* 승인 메일의 링크 → 확인 버튼이 있는 페이지 (메일 보안검사가 링크를 미리 열어도 자동 승인되지 않게) */
function approvePage_(id) {
  var t = HtmlService.createTemplateFromFile('Console');
  t.playerBase = playerBase_();
  return t.evaluate().setTitle(APP.NAME + ' · 승인').addMetaTag('viewport', 'width=device-width,initial-scale=1');
}

function include_(name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }
