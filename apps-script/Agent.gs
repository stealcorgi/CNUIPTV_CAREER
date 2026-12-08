/**
 * TV 홍보 도우미 — AI 에이전트 (Gemini)
 *
 *   감지 → 읽기 → 판단·추출(프롬프트 ①) → 규칙 검사(코드) → 초안 저장 → 승인 요청
 *   한 문장 명령은 프롬프트 ③ + 함수 호출로 처리하고, 실행 전에 사람에게 확인받는다.
 *   모든 단계는 '로그' 탭에 시간·토큰과 함께 남는다(설명서의 활용과정·검증 근거).
 */

var PROMPT_VERSION = 'v1.2';   // v1.1: 본문 이미지까지 읽기, 확인필요 항목 한글 표시 / v1.2: 게시판 자동 확인(목록 추출 프롬프트 ②)
var GEMINI_MODEL = 'gemini-3.5-flash';   // 2026-12-08 확인: 2.5-flash 는 신규 사용자 사용 불가(404)

/* ---------- 프롬프트 ① 판단·추출 ---------- */
var EXTRACT_PROMPT = [
  '너는 전남대학교 부서 홍보물을 캠퍼스 TV 슬라이드로 만드는 "TV 홍보 도우미"다.',
  '입력: 게시글(제목·본문·주소) 또는 포스터 이미지/PDF. 오늘 날짜: {{TODAY}}. 출처: {{SOURCE}}.',
  '',
  '할 일',
  '1) TV 홍보 적합 여부(suitable)를 판단한다.',
  '   적합: 학생·교직원이 참여·신청·방문할 수 있는 채용, 프로그램, 행사, 모집, 설명회, 특강, 공모전.',
  '   부적합: 결과 발표, 합격자·명단 공지, 내부 업무 공문, 이미 끝난 일(마감일 < 오늘), 개인정보(이름+연락처, 학번 목록 등)가 들어간 글.',
  '2) 원문에 있는 내용만으로 슬라이드 항목을 채운다. 원문에 없으면 빈 문자열("")로 두고 needs_check 에 그 항목 이름을 넣는다. 추측·과장 금지.',
  '   - title: TV 한 화면 제목. 22자 이내, 핵심 명사 위주, 괄호·기호 최소화.',
  '   - lines: 핵심 내용 최대 3줄, 각 24자 이내. 혜택·내용·조건 순서.',
  '   - period: 행사·모집 기간을 사람이 읽는 형태로(예: "12. 17.(목) 14:00 ~ 17:00").',
  '   - end_date: 신청 마감일 또는 행사 마지막 날(YYYY-MM-DD). 연도가 없으면 오늘 이후의 가장 가까운 날짜로 본다.',
  '   - category: 채용 / 프로그램 / 행사 / 모집 / 공모전 / 안내 중 하나.',
  '3) evidence 에 날짜·대상·장소 등 중요한 값마다 근거가 된 원문 문장을 그대로 짧게 인용한다.',
  '4) reason 에 적합/부적합 판단 이유를 한 문장으로 쓴다.',
  '반드시 지정된 JSON 형식으로만 답한다.'
].join('\n');

var EXTRACT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    suitable: { type: 'BOOLEAN' },
    reason: { type: 'STRING' },
    category: { type: 'STRING', enum: ['채용', '프로그램', '행사', '모집', '공모전', '안내'] },
    title: { type: 'STRING' },
    lines: { type: 'ARRAY', items: { type: 'STRING' } },
    period: { type: 'STRING' },
    target: { type: 'STRING' },
    place: { type: 'STRING' },
    apply: { type: 'STRING' },
    end_date: { type: 'STRING' },
    personal_info: { type: 'BOOLEAN' },
    needs_check: { type: 'ARRAY', items: { type: 'STRING' } },
    evidence: { type: 'ARRAY', items: { type: 'OBJECT', properties: { field: { type: 'STRING' }, quote: { type: 'STRING' } }, required: ['field', 'quote'] } }
  },
  required: ['suitable', 'reason', 'category', 'title', 'lines', 'period', 'target', 'place', 'apply', 'end_date', 'personal_info', 'needs_check', 'evidence']
};

/* ---------- 프롬프트 ③ 한 문장 명령 (함수 호출) ---------- */
var COMMAND_PROMPT = [
  '너는 캠퍼스 TV 송출을 관리하는 "TV 홍보 도우미"다. 직원의 한 문장 요청을 아래 함수 중 하나로 바꾼다.',
  '오늘: {{TODAY}} ({{DOW}}). "다음 주 금요일" 같은 말은 오늘 기준 실제 날짜(YYYY-MM-DD)로 바꾼다.',
  'TV 목록: {{TVS}}',
  '최근 콘텐츠(ID | 상태 | 제목 | 송출종료): {{CONTENTS}}',
  '규칙: 콘텐츠·TV를 목록에서 확실히 고를 수 없거나 날짜가 모호하면 ask_user 로 되묻는다. 목록에 없는 ID·TV코드를 만들지 않는다.'
].join('\n');

var COMMAND_TOOLS = [{
  functionDeclarations: [
    { name: 'schedule_content', description: '승인대기 또는 기존 콘텐츠를 지정한 TV에 기간을 정해 송출한다',
      parameters: { type: 'OBJECT', properties: {
        content_id: { type: 'STRING' }, tv_codes: { type: 'ARRAY', items: { type: 'STRING' } },
        start_date: { type: 'STRING' }, end_date: { type: 'STRING' } }, required: ['content_id', 'tv_codes', 'end_date'] } },
    { name: 'stop_content', description: '송출 중인 콘텐츠를 내린다',
      parameters: { type: 'OBJECT', properties: { content_id: { type: 'STRING' } }, required: ['content_id'] } },
    { name: 'extend_content', description: '송출 종료일을 바꾼다',
      parameters: { type: 'OBJECT', properties: { content_id: { type: 'STRING' }, end_date: { type: 'STRING' } }, required: ['content_id', 'end_date'] } },
    { name: 'watch_board', description: '게시판 주소를 등록해 매일 아침 새 글을 자동으로 확인한다',
      parameters: { type: 'OBJECT', properties: { url: { type: 'STRING' }, name: { type: 'STRING' },
        tv_codes: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['url'] } },
    { name: 'show_status', description: 'TV별로 지금 송출 중인 목록을 보여 준다',
      parameters: { type: 'OBJECT', properties: { tv_code: { type: 'STRING' } } } },
    { name: 'ask_user', description: '요청이 모호할 때 직원에게 되묻는다',
      parameters: { type: 'OBJECT', properties: { question: { type: 'STRING' } }, required: ['question'] } }
  ]
}];

/* ================= Gemini 호출 ================= */

function gemini_(parts, opt) {
  var key = prop_('GEMINI_API_KEY');
  if (!key) throw new Error('Gemini 키가 없습니다. 스크립트 속성 GEMINI_API_KEY 를 입력해 주세요.');
  var model = prop_('MODEL_OVERRIDE', GEMINI_MODEL);
  var body = { contents: [{ role: 'user', parts: parts }], generationConfig: { temperature: 0 } };
  if (opt.system) body.systemInstruction = { parts: [{ text: opt.system }] };
  if (opt.schema) { body.generationConfig.responseMimeType = 'application/json'; body.generationConfig.responseSchema = opt.schema; }
  if (opt.tools) { body.tools = opt.tools; body.toolConfig = { functionCallingConfig: { mode: 'ANY' } }; }

  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent';
  var t0 = Date.now(), last;
  for (var attempt = 0; attempt < 3; attempt++) {          // 일시 오류(429/5xx)는 잠깐 쉬고 다시
    var res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
                                       headers: { 'x-goog-api-key': key }, payload: JSON.stringify(body) });
    var code = res.getResponseCode();
    if (code === 200) {
      var d = JSON.parse(res.getContentText());
      var cand = d.candidates && d.candidates[0], ps = (cand && cand.content && cand.content.parts) || [];
      var usage = d.usageMetadata || {};
      return { parts: ps, text: ps.map(function (p) { return p.text || ''; }).join(''),
               tokens: usage.totalTokenCount || 0, ms: Date.now() - t0, model: model };
    }
    last = code + ' ' + res.getContentText().slice(0, 300);
    if (code !== 429 && code < 500) break;
    Utilities.sleep(2000 * (attempt + 1));
  }
  throw new Error('Gemini 오류: ' + last);
}

/* 키 확인·사용 가능한 모델 이름 확인용 (편집기에서 실행) */
function testGemini() {
  var key = prop_('GEMINI_API_KEY');
  var res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
                              { headers: { 'x-goog-api-key': key }, muteHttpExceptions: true });
  var names = (JSON.parse(res.getContentText()).models || []).map(function (m) { return m.name; })
    .filter(function (n) { return /flash|pro/.test(n); });
  Logger.log('사용 가능한 모델: ' + names.join(', '));
  var r = gemini_([{ text: '"연결 성공"이라고만 답해.' }], {});
  Logger.log('응답: ' + r.text + ' (' + r.model + ', ' + r.ms + 'ms, 토큰 ' + r.tokens + ')');
}

/* ================= 판단·추출 → 초안 ================= */

/**
 * input: { source, dept, url, title, body, files:[Blob] , by }
 * 반환: 저장된 콘텐츠 카드(+ 단계 기록)
 */
function analyze_(input) {
  var steps = [], t0 = Date.now();
  function step(name, msg) { steps.push({ name: name, msg: msg, ms: Date.now() - t0 }); }

  // 1) 읽기: 글 + 첨부(이미지/PDF)
  var parts = [];
  var text = ['[게시판/출처] ' + (input.board || input.source || ''),
              '[제목] ' + (input.title || ''),
              '[주소] ' + (input.url || ''),
              '[본문]\n' + String(input.body || '').slice(0, 12000)].join('\n');
  parts.push({ text: text });
  var poster = null;
  (input.files || []).slice(0, 4).forEach(function (b) {
    var mime = b.getContentType();
    if (!/^image\/|application\/pdf/.test(mime)) return;
    if (b.getBytes().length > 15 * 1024 * 1024) return;
    parts.push({ inlineData: { mimeType: mime, data: Utilities.base64Encode(b.getBytes()) } });
    if (!poster) poster = b;
  });
  step('읽기', '글 ' + String(input.body || '').length + '자, 첨부 ' + (parts.length - 1) + '개');

  // 2) 판단·추출 (Gemini)
  var sys = EXTRACT_PROMPT.replace('{{TODAY}}', today_()).replace('{{SOURCE}}', input.source || '');
  var r = gemini_(parts, { system: sys, schema: EXTRACT_SCHEMA });
  var ai = JSON.parse(r.text);
  step('판단·추출', (ai.suitable ? '적합' : '부적합') + ' — ' + ai.reason);

  // 3) 규칙 검사 (코드로: AI 답을 그대로 믿지 않는다)
  var check = validate_(ai, input);
  step('규칙 검사', check.notes.length ? check.notes.join(' / ') : '이상 없음');

  // 4) 초안 저장
  var imageId = '';
  if (poster && check.suitable) imageId = savePoster_(poster, ai.title);
  var id = 'C' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyMMddHHmmss') + randomCode_(3);
  var row = {
    'ID': id, '상태': check.suitable ? APP.STATUS.WAIT : APP.STATUS.SKIP, '출처': input.source || '',
    '부서': input.dept || '', '원문주소': input.url || '', '원문키': input.key || '',
    '분류': ai.category, '제목': check.title, '핵심1': (ai.lines || [])[0] || '', '핵심2': (ai.lines || [])[1] || '',
    '핵심3': (ai.lines || [])[2] || '', '기간표시': ai.period, '대상': ai.target, '장소': ai.place, '신청': ai.apply,
    '송출시작': today_(), '송출종료': check.end, 'TV': input.tvs || '', '이미지': imageId, '표시초': 15,
    '적합': check.suitable ? 'Y' : 'N', '판단이유': check.reason, '확인필요': check.needs.join(', '),
    '근거': (ai.evidence || []).map(function (e) { return e.field + ': "' + e.quote + '"'; }).join('\n').slice(0, 2000),
    '등록시각': now_(), '수정횟수': 0, '프롬프트버전': PROMPT_VERSION, '토큰수': r.tokens,
    '템플릿': input.template || ''
  };
  append_('content', row);
  step('초안 저장', check.suitable ? '승인대기로 등록' : 'AI제외로 기록(사람이 되살릴 수 있음)');
  log_('판단·추출', id, (input.source || '') + ' | ' + check.title + ' | ' + check.reason, r.ms, r.tokens, row['상태']);

  var card = toCard_(row);
  card.steps = steps;
  return card;
}

function validate_(ai, input) {
  var KO = { title: '제목', lines: '핵심 내용', period: '기간', end_date: '마감일', target: '대상', place: '장소', apply: '신청방법', category: '분류' };
  var notes = [], suitable = !!ai.suitable, reason = ai.reason || '';
  var needs = (ai.needs_check || []).map(function (k) { return KO[k] || k; });
  var today = today_(), end = String(ai.end_date || '').trim();
  if (end && !/^\d{4}-\d{2}-\d{2}$/.test(end)) { notes.push('종료일 형식 오류 → 비움'); end = ''; }
  if (end && end < today) { suitable = false; reason = '마감일(' + end + ')이 지났습니다'; notes.push('마감 지남'); }
  if (!end) { end = addDays_(today, 14); needs.push('송출 끝(마감일 없어 14일로 임시)'); notes.push('마감일 없음 → 14일 뒤로 임시 설정'); }
  if (end > addDays_(today, 90)) { end = addDays_(today, 90); notes.push('송출 기간 최대 90일로 제한'); }
  if (ai.personal_info) { suitable = false; reason = '개인정보가 포함되어 TV 송출에서 제외'; notes.push('개인정보'); }
  var body = String(input.body || '') + ' ' + (ai.lines || []).join(' ');
  if (/\d{6}-[1-4]\d{6}|01[016789]-?\d{3,4}-?\d{4}/.test(body.replace(/\s/g, ' '))) { needs.push('개인 연락처 포함 여부'); notes.push('전화번호 형태 감지'); }
  var title = String(ai.title || '').trim();
  if (!title) { title = String(input.title || '').slice(0, 22); needs.push('제목'); notes.push('제목 비어 원문 제목 사용'); }
  if (title.length > 26) { notes.push('제목 길이 ' + title.length + '자(권장 22자)'); needs.push('제목 길이'); }
  return { suitable: suitable, reason: reason, end: end, title: title, needs: uniq_(needs), notes: notes };
}

function uniq_(a) { var s = {}; return a.filter(function (x) { if (!x || s[x]) return false; s[x] = 1; return true; }); }

function savePoster_(blob, title) {
  var folder = DriveApp.getFolderById(prop_('POSTER_FOLDER_ID'));
  var f = folder.createFile(blob.copyBlob().setName(Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyMMdd_HHmmss_') +
                                                    String(title || 'poster').replace(/[\\/:*?"<>|]/g, '').slice(0, 30)));
  f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return f.getId();
}

/* ================= 입력 경로 ① 콘솔 올리기 ================= */

/* payload: { files:[{name,mime,data(base64)}], url, text } */
function apiUpload(code, payload) {
  var u = auth_(code);
  var files = (payload.files || []).map(function (f) {
    return Utilities.newBlob(Utilities.base64Decode(f.data), f.mime, f.name);
  });
  var input = { source: '콘솔 올리기', dept: u.dept || '진로취업', by: u.name, files: files,
                body: payload.text || '', url: payload.url || '', tvs: u.defaultTv || '', template: u.defaultTemplate || '' };
  if (payload.url && !files.length) {
    var page = readLink_(payload.url);
    if (page.error) throw new Error(page.error);
    input.title = page.title; input.body = (payload.text ? payload.text + '\n\n' : '') + page.text;
    input.files = page.images || [];
  }
  if (!input.files.length && !input.body) throw new Error('포스터, 링크, 내용 중 하나는 있어야 합니다');
  return analyze_(input);
}

/* 공개 웹페이지 읽기: 제목·본문 글자·대표 이미지(og:image) */
function readLink_(url) {
  if (/capd\.jnu\.ac\.kr|portal\.jnu\.ac\.kr/.test(url))
    return { error: '학교 로그인이 필요한 주소라 직접 읽을 수 없어요. 포스터 사진을 올리거나, 포털 게시판 글은 자동 수집을 기다려 주세요.' };
  var res;
  try { res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true }); }
  catch (e) { return { error: '주소를 열 수 없어요: ' + e.message }; }
  if (res.getResponseCode() >= 400) return { error: '주소를 열 수 없어요 (HTTP ' + res.getResponseCode() + ')' };
  var ct = String(res.getHeaders()['Content-Type'] || '');
  if (/image\/|application\/pdf/.test(ct)) return { title: '', text: '', images: [res.getBlob()] };
  var html = res.getContentText();
  var title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
  var og = (html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i) || [])[1];
  var text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
                 .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>|<\/tr>/gi, '\n').replace(/<[^>]+>/g, ' ')
                 .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
                 .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  // 본문 이미지: 학교 게시판은 공지 내용 자체가 포스터 이미지인 경우가 많다(12-08 시험에서 확인).
  // og:image 와 본문의 큰 이미지를 최대 3장까지 읽는다. 로고·아이콘·버튼 이미지는 뺀다.
  var srcs = [];
  if (og) srcs.push(og);
  var re = /<img[^>]+src=["']([^"']+)["']/gi, mm;
  while ((mm = re.exec(html)) && srcs.length < 12) {
    var src = mm[1].replace(/&amp;/g, '&');
    if (/logo|icon|btn_|sns|banner|common\/|blank|spacer|\.gif($|\?)/i.test(src)) continue;
    if (srcs.indexOf(src) < 0) srcs.push(src);
  }
  var images = [];
  srcs.forEach(function (src) {
    if (images.length >= 3) return;
    try {
      var ir = UrlFetchApp.fetch(URL_(src, url), { muteHttpExceptions: true });
      var b = ir.getBlob();
      if (ir.getResponseCode() === 200 && /^image\//.test(b.getContentType()) && b.getBytes().length > 15000) images.push(b);
    } catch (e) {}
  });
  return { title: title.trim(), text: text.slice(0, 12000), images: images };
}

function URL_(rel, base) {          // Apps Script 에는 URL 클래스가 없어서 간단히 절대주소로
  if (/^https?:\/\//.test(rel)) return rel;
  if (/^\/\//.test(rel)) return 'https:' + rel;
  if (rel.charAt(0) === '?') return base.split('?')[0] + rel;
  var m = base.match(/^(https?:\/\/[^\/]+)(\/.*)?$/);
  return rel.charAt(0) === '/' ? m[1] + rel : base.replace(/[^\/]*$/, '') + rel;
}

/* ================= 입력 경로 ② 메일 (+tv) ================= */

/* 10분마다: 내 주소+tv 로 온 안 읽은 메일 → 초안. 보낸 사람이 부서 담당메일이면 그 부서로 */
function checkMail() {
  var me = Session.getEffectiveUser().getEmail(), plus = me.replace('@', '+tv@');
  var threads = GmailApp.search('to:' + plus + ' is:unread newer_than:3d', 0, 10);
  if (!threads.length) return;
  var depts = readAll_('dept');
  threads.forEach(function (th) {
    th.getMessages().forEach(function (m) {
      if (!m.isUnread()) return;
      m.markRead();
      var from = (m.getFrom().match(/<([^>]+)>/) || [, m.getFrom()])[1].toLowerCase(), dept = '', tv = '';
      depts.forEach(function (d) { if (String(d['담당메일']).toLowerCase() === from && d['부서'] !== '시연용') { dept = d['부서']; tv = d['기본TV']; } });
      try {
        var card = analyze_({ source: '메일', dept: dept || '미지정', title: m.getSubject(), body: m.getPlainBody(),
                              files: m.getAttachments({ includeInlineImages: true }), tvs: tv });
        m.reply('TV 홍보 도우미입니다. 보내 주신 내용으로 ' + (card.status === APP.STATUS.WAIT ? '초안을 만들었습니다.' : '검토했지만 TV 송출에서 제외했습니다.') +
                '\n\n제목: ' + card.title + '\n판단: ' + card.reason +
                (card.check ? '\n확인 필요: ' + card.check : '') +
                '\n\n승인·수정: ' + ScriptApp.getService().getUrl() + '?action=approve&id=' + card.id);
      } catch (e) { log_('메일', '', '오류: ' + e, '', '', '실패'); }
    });
  });
}

/* ================= 입력 경로 ③ 포털 수집기 ================= */

function ingestBatch_(items) {
  var seen = {}, made = [], skipped = 0;
  readAll_('content').forEach(function (c) { if (c['원문키']) seen[c['원문키']] = 1; });
  var depts = {};
  readAll_('dept').forEach(function (d) { depts[d['부서']] = d; });
  items.forEach(function (it) {
    var key = it.key || it.url;
    if (!key || seen[key]) { skipped++; return; }
    seen[key] = 1;
    try {
      var files = (it.images || []).map(function (im, i) {
        return Utilities.newBlob(Utilities.base64Decode(im.data), im.mime || 'image/jpeg', 'poster' + i);
      });
      var d = depts[it.dept || '진로취업'] || {};
      var card = analyze_({ source: '포털 ' + (it.board || ''), board: it.board, dept: it.dept || '진로취업', key: key,
                            url: it.url, title: it.title, body: (it.posted ? '[게시일] ' + it.posted + '\n' : '') + (it.body || ''),
                            files: files, tvs: d['기본TV'] || '', template: d['기본템플릿'] || '' });
      made.push(card);
    } catch (e) { log_('수집', '', key + ' 오류: ' + e, '', '', '실패'); }
  });
  var waits = made.filter(function (c) { return c.status === APP.STATUS.WAIT; });
  if (waits.length) sendApprovalMail_(waits, made.length - waits.length);
  log_('수집', '', '새 글 ' + made.length + '건(승인대기 ' + waits.length + '), 이미 본 글 ' + skipped + '건', '', '', '정상');
  return { ok: true, created: made.length, waiting: waits.length, duplicate: skipped };
}

function sendApprovalMail_(cards, skippedCount) {
  var url = ScriptApp.getService().getUrl();
  var html = '<div style="font-family:Malgun Gothic,sans-serif">' +
    '<h2 style="margin:0 0 8px">TV 홍보 도우미: 새 초안 ' + cards.length + '건</h2>' +
    '<p style="color:#555">포털에서 새 글을 찾아 TV용 초안을 만들었습니다. 확인 후 승인해 주세요.' +
    (skippedCount ? ' (TV에 맞지 않아 제외한 글 ' + skippedCount + '건은 콘솔에서 볼 수 있습니다)' : '') + '</p>' +
    cards.map(function (c) {
      return '<div style="border:1px solid #dde;border-radius:10px;padding:12px 14px;margin:10px 0">' +
        '<b style="font-size:17px">' + esc_(c.title) + '</b><br>' +
        '<span style="color:#555">' + esc_([c.period, c.target].filter(String).join(' · ')) + '</span><br>' +
        (c.check ? '<span style="color:#c0392b">확인 필요: ' + esc_(c.check) + '</span><br>' : '') +
        '<a href="' + url + '?action=approve&id=' + c.id + '" style="display:inline-block;margin-top:8px;padding:8px 16px;' +
        'background:#1d4ed8;color:#fff;border-radius:6px;text-decoration:none">확인하고 승인하기</a></div>';
    }).join('') + '</div>';
  MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), subject: '[TV 홍보 도우미] 승인할 초안 ' + cards.length + '건', htmlBody: html });
}

function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

/* ================= 한 문장 명령 ================= */

/* 1단계: 해석만 하고 확인 카드를 돌려준다 (실행하지 않음) */
function apiCommand(code, sentence) {
  var u = auth_(code), t0 = Date.now();
  var tvs = tvsFor_(u).map(function (t) { return t.code + '=' + t.name + (t.place ? '(' + t.place + ')' : ''); }).join(', ');
  var contents = readAll_('content').filter(function (c) {
    return visible_(u, c) && [APP.STATUS.WAIT, APP.STATUS.LIVE, APP.STATUS.STOP].indexOf(c['상태']) >= 0;
  }).slice(-30).map(function (c) { return c.ID + ' | ' + c['상태'] + ' | ' + c['제목'] + ' | ' + c['송출종료']; }).join('\n');
  var dow = ['일', '월', '화', '수', '목', '금', '토'][new Date().getDay()] + '요일';
  var sys = COMMAND_PROMPT.replace('{{TODAY}}', today_()).replace('{{DOW}}', dow)
                          .replace('{{TVS}}', tvs).replace('{{CONTENTS}}', contents || '(없음)');
  var r = gemini_([{ text: sentence }], { system: sys, tools: COMMAND_TOOLS });
  var call = null;
  r.parts.forEach(function (p) { if (p.functionCall && !call) call = p.functionCall; });
  if (!call) call = { name: 'ask_user', args: { question: r.text || '무엇을 할지 조금 더 자세히 말해 주세요.' } };
  log_('명령 해석', (call.args || {}).content_id || '', sentence + ' → ' + call.name + ' ' + JSON.stringify(call.args), r.ms, r.tokens, '확인대기');
  return describeCall_(u, call);
}

/* 확인 카드: 사람이 읽을 수 있는 문장 + 실행에 필요한 값 */
function describeCall_(u, call) {
  var a = call.args || {}, c = a.content_id ? findContent_(a.content_id) : null;
  if (a.content_id && (!c || !visible_(u, c))) return { kind: 'ask', text: '그 콘텐츠를 찾지 못했어요. 제목을 조금 더 정확히 말해 주세요.' };
  if (a.tv_codes) {
    var ok = tvsFor_(u).map(function (t) { return t.code; });
    var bad = a.tv_codes.filter(function (x) { return ok.indexOf(x) < 0; });
    if (bad.length) return { kind: 'ask', text: '등록되지 않은 TV예요: ' + bad.join(', ') };
  }
  switch (call.name) {
    case 'schedule_content':
      return { kind: 'confirm', call: call, text: '「' + c['제목'] + '」을(를) ' + a.tv_codes.join(', ') + ' TV에 ' +
               (a.start_date || today_()) + ' ~ ' + a.end_date + ' 동안 송출할까요?' };
    case 'stop_content':
      return { kind: 'confirm', call: call, text: '「' + c['제목'] + '」 송출을 중지할까요?' };
    case 'extend_content':
      return { kind: 'confirm', call: call, text: '「' + c['제목'] + '」 종료일을 ' + a.end_date + '(으)로 바꿀까요?' };
    case 'watch_board':
      return { kind: 'confirm', call: call, text: (a.name ? '「' + a.name + '」 ' : '') + a.url + '\n이 게시판을 매일 아침 8시 30분에 확인해서, 새 글이 있으면 TV용 초안을 만들어 승인 요청할까요?' };
    case 'show_status':
      var st = apiState_(u), lines = st.live.filter(function (x) { return !a.tv_code || tvMatch_(x.tvs, a.tv_code); })
        .map(function (x) { return '· ' + x.title + ' (~' + x.end + ', ' + (x.tvs || '전체') + ')'; });
      return { kind: 'info', text: lines.length ? '지금 송출 중:\n' + lines.join('\n') : '지금 송출 중인 홍보물이 없어요.' };
    default:
      return { kind: 'ask', text: a.question || '무엇을 할지 조금 더 자세히 말해 주세요.' };
  }
}

function apiState_(u) {
  var out = { live: [] };
  readAll_('content').forEach(function (c) { if (visible_(u, c) && c['상태'] === APP.STATUS.LIVE) out.live.push(toCard_(c)); });
  return out;
}

/* 2단계: 사람이 [확인]을 누르면 실행 */
function apiRunCommand(code, call) {
  if (call.name === 'watch_board') { var w = apiWatch(code, call.args.url, call.args.name, (call.args.tv_codes || []).join(',')); return { watch: w, state: apiState(code) }; }
  var u = auth_(code), a = call.args || {}, c = findContent_(a.content_id);
  if (!c || !visible_(u, c)) throw new Error('콘텐츠를 찾을 수 없습니다');
  if (call.name === 'schedule_content') {
    update_('content', c._row, { '상태': APP.STATUS.LIVE, 'TV': a.tv_codes.join(','), '송출시작': a.start_date || today_(),
                                 '송출종료': a.end_date, '승인시각': now_(), '처리자': u.name });
  } else if (call.name === 'stop_content') {
    update_('content', c._row, { '상태': APP.STATUS.STOP, '처리자': u.name });
  } else if (call.name === 'extend_content') {
    update_('content', c._row, { '송출종료': a.end_date, '처리자': u.name });
  } else throw new Error('실행할 수 없는 명령');
  log_('명령 실행', c.ID, u.name + ' 확인 → ' + call.name + ' ' + JSON.stringify(a), '', '', '완료');
  return apiState(code);
}


/* ================= 입력 경로 ④ 게시판 자동 확인 (주소만 등록하면 매일 아침) ================= */

/* ---------- 프롬프트 ② 게시판 목록에서 게시글 줄 고르기 ---------- */
var LIST_PROMPT = [
  '아래는 한 웹 게시판 목록 페이지에서 뽑은 "줄" 목록이다(번호 | 줄의 글자).',
  '게시글(공지 고정글 포함)에 해당하는 줄만 고르고, 각 줄의 글 제목과 게시일을 돌려줘라.',
  '메뉴, 페이지 번호, 배너, 로그인·검색·SNS 링크, 첨부파일 이름만 있는 줄은 빼라.',
  '게시일은 YYYY-MM-DD 로 바꾸고(연도가 없으면 오늘 {{TODAY}} 기준 가장 가까운 과거), 줄에 날짜가 없으면 "".'
].join('\n');

var LIST_SCHEMA = {
  type: 'OBJECT',
  properties: { posts: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
    n: { type: 'INTEGER' }, title: { type: 'STRING' }, date: { type: 'STRING' } }, required: ['n', 'title', 'date'] } } },
  required: ['posts']
};

function isLoginUrl_(url) { return /capd\.jnu\.ac\.kr|portal\.jnu\.ac\.kr|sso\.jnu\.ac\.kr/i.test(url); }

function parseSeen_(v) { try { var a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }

/* 게시판 목록 페이지 → [{title, url, date}] (최신순, 최대 40개) */
function listPosts_(url) {
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
  if (res.getResponseCode() >= 400) throw new Error('게시판을 열 수 없어요 (HTTP ' + res.getResponseCode() + ')');
  var html = res.getContentText().replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ');
  var chunks = html.split(/<tr[\s>]|<li[\s>]/i), rows = [], seen = {};
  chunks.forEach(function (ch) {
    var m = ch.match(/<a[^>]+href=["']([^"'#][^"']*)["']/i);
    if (!m || /^(javascript|mailto|tel):/i.test(m[1])) return;
    var href = URL_(m[1].replace(/&amp;/g, '&'), url);
    if (seen[href]) return;
    var text = ch.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    if (text.length < 8) return;
    seen[href] = 1;
    rows.push({ href: href, text: text.slice(0, 160) });
  });
  rows = rows.slice(0, 90);
  if (!rows.length) return [];
  var listText = rows.map(function (r, i) { return i + ' | ' + r.text; }).join('\n');
  var r = gemini_([{ text: listText }], { system: LIST_PROMPT.replace('{{TODAY}}', today_()), schema: LIST_SCHEMA });
  var out = (JSON.parse(r.text).posts || []).filter(function (p) { return rows[p.n]; }).map(function (p) {
    return { title: p.title, url: rows[p.n].href, date: /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : '' };
  });
  log_('목록 읽기', '', url + ' → 게시글 ' + out.length + '개 (후보 줄 ' + rows.length + '개)', r.ms, r.tokens, '정상');
  return out.slice(0, 40);
}

function sourcesFor_(u) {
  return readAll_('source').filter(function (s) { return u.role === 'admin' || s['부서'] === u.dept; }).map(function (s) {
    return { id: s.ID, name: s['이름'], url: s['주소'], type: s['방식'], dept: s['부서'], status: s['상태'], tvs: s['TV'],
             lastChecked: s['마지막확인'], lastResult: s['마지막결과'] };
  });
}

/* 게시판 등록. 공개 게시판은 지금 한 번 읽어 보고, 최근 7일 안의 글 3개까지는 바로 초안으로 만든다. */
function apiWatch(code, url, name, tvs) {
  var u = auth_(code);
  url = String(url || '').trim();
  if (!/^https?:\/\//.test(url)) throw new Error('게시판 주소(https://…)를 넣어 주세요');
  var dup = null;
  readAll_('source').forEach(function (s) { if (s['주소'] === url && s['상태'] === '사용') dup = s; });
  if (dup) return { kind: 'exists', message: '이미 매일 확인하고 있는 게시판이에요 (' + dup['이름'] + ').' };
  var dept = u.dept || '진로취업', d = {};
  readAll_('dept').forEach(function (x) { if (x['부서'] === dept) d = x; });
  tvs = tvs || u.defaultTv || d['기본TV'] || '';
  var id = 'S' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyMMddHHmmss');

  if (isLoginUrl_(url)) {
    append_('source', { 'ID': id, '부서': dept, '이름': name || '포털 게시판', '주소': url, '방식': '로그인', 'TV': tvs, '상태': '사용',
                        '본글목록': '[]', '마지막결과': '사무실 PC 수집기가 확인 예정', '연속실패': 0, '등록시각': now_() });
    log_('게시판 등록', '', u.name + ' 로그인 게시판 등록: ' + url, '', '', '로그인');
    return { kind: 'login', message: '학교 로그인이 필요한 게시판이라, 사무실 PC의 수집기가 매일 아침 포털 로그인 상태로 확인합니다. ' +
             '로그인이 풀려 있으면 "포털 로그인 필요" 알림을 드려요.' };
  }

  var posts = listPosts_(url);
  if (!posts.length) throw new Error('이 주소에서 게시글 목록을 찾지 못했어요. 게시판 "목록" 페이지 주소인지 확인해 주세요.');
  var weekAgo = addDays_(today_(), -7), recent = posts.filter(function (p) { return p.date && p.date >= weekAgo; }).slice(0, 3);
  var cards = [];
  recent.forEach(function (p) {
    try {
      var page = readLink_(p.url);
      if (page.error) return;
      cards.push(analyze_({ source: '게시판 ' + (name || ''), dept: dept, url: p.url, key: p.url, title: p.title,
                            body: page.text, files: page.images || [], tvs: tvs, template: d['기본템플릿'] || '' }));
    } catch (e) { log_('게시판 등록', '', p.url + ' 오류: ' + e, '', '', '실패'); }
  });
  append_('source', { 'ID': id, '부서': dept, '이름': name || '게시판', '주소': url, '방식': '공개', 'TV': tvs, '상태': '사용',
                      '본글목록': JSON.stringify(posts.map(function (p) { return p.url; })), '마지막확인': now_(),
                      '마지막결과': '등록: 글 ' + posts.length + '개 확인, 최근 글 ' + cards.length + '건 초안', '연속실패': 0, '등록시각': now_() });
  log_('게시판 등록', '', u.name + ' 공개 게시판 등록: ' + url + ' (글 ' + posts.length + '개)', '', '', '사용');
  return { kind: 'public', count: posts.length, latest: posts.slice(0, 5), cards: cards,
           message: '게시글 ' + posts.length + '개를 찾았어요. 앞으로 평일 아침 8시 30분마다 새 글을 확인합니다.' +
                    (cards.length ? ' 최근 7일 글 ' + cards.length + '건은 지금 초안으로 만들었어요.' : '') };
}

function apiStopWatch(code, id) {
  var u = auth_(code), hit = null;
  readAll_('source').forEach(function (s) { if (s.ID === id) hit = s; });
  if (!hit || (u.role !== 'admin' && hit['부서'] !== u.dept)) throw new Error('게시판을 찾을 수 없습니다');
  update_('source', hit._row, { '상태': '중지' });
  log_('게시판 중지', '', u.name + ' ' + hit['이름'] + ' 자동 확인 중지', '', '', '중지');
  return apiState(code);
}

/* 평일 08:30 트리거: 등록된 공개 게시판의 새 글 → 초안 → 승인 요청 메일 (로그인 게시판은 사무실 PC 수집기 담당) */
function watchBoards() {
  var dow = +Utilities.formatDate(new Date(), 'Asia/Seoul', 'u');
  if (dow > 5) return;
  var budget = 15, made = [], keys = {}, depts = {};
  readAll_('content').forEach(function (c) { if (c['원문키']) keys[c['원문키']] = 1; });
  readAll_('dept').forEach(function (d) { depts[d['부서']] = d; });
  readAll_('source').forEach(function (s) {
    if (s['방식'] !== '공개' || s['상태'] !== '사용') return;
    var seen = parseSeen_(s['본글목록']), result;
    try {
      var posts = listPosts_(s['주소']), fresh = posts.filter(function (p) { return seen.indexOf(p.url) < 0 && !keys[p.url]; });
      var old = addDays_(today_(), -14), n = 0;
      fresh.forEach(function (p) {
        seen.push(p.url);
        if (budget <= 0 || (p.date && p.date < old)) return;
        budget--;
        try {
          var page = readLink_(p.url);
          if (page.error) return;
          var d = depts[s['부서']] || {};
          made.push(analyze_({ source: '게시판 ' + s['이름'], dept: s['부서'], url: p.url, key: p.url, title: p.title,
                               body: page.text, files: page.images || [], tvs: s['TV'], template: d['기본템플릿'] || '' }));
          keys[p.url] = 1; n++;
        } catch (e) { log_('게시판 확인', '', p.url + ' 오류: ' + e, '', '', '실패'); }
      });
      result = '새 글 ' + fresh.length + '건, 초안 ' + n + '건';
      update_('source', s._row, { '본글목록': JSON.stringify(seen.slice(-300)), '마지막확인': now_(), '마지막결과': result, '연속실패': 0 });
    } catch (e) {
      var fails = (+s['연속실패'] || 0) + 1;
      update_('source', s._row, { '마지막확인': now_(), '마지막결과': '실패: ' + String(e.message || e).slice(0, 80), '연속실패': fails });
      if (fails === 3) notifyAdmin_('게시판 확인 실패 3회', s['이름'] + ' (' + s['주소'] + ')\n' + e);
    }
  });
  var waits = made.filter(function (c) { return c.status === APP.STATUS.WAIT; });
  if (waits.length) sendApprovalMail_(waits, made.length - waits.length);
  log_('게시판 확인', '', '초안 ' + made.length + '건 (승인대기 ' + waits.length + ')', '', '', '정상');
}
