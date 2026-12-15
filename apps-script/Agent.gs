/**
 * CNU IPTV 도우미 — AI 에이전트 (Gemini)
 *
 *   감지 → 읽기 → 판단·추출(프롬프트 ①) → 규칙 검사(코드) → 초안 저장 → 승인 요청
 *   한 문장 명령은 프롬프트 ③ + 함수 호출로 처리하고, 실행 전에 사람에게 확인받는다.
 *   모든 단계는 '로그' 탭에 시간·토큰과 함께 남는다(설명서의 활용과정·검증 근거).
 */

var PROMPT_VERSION = 'v1.6';   // v1.6: 연도 없는 날짜는 게시일 기준, 지난 날짜를 내년으로 넘기지 않기 / v1.5: '추후 공지·미정'은 빈칸+확인 필요, 행사 일시와 신청 기간을 나눠 적기 / v1.1: 본문 이미지까지 읽기, 확인필요 항목 한글 표시 / v1.2: 게시판 자동 확인(목록 추출 프롬프트 ②) / v1.3: 확인 시각·기간 지정, 템플릿 파일 읽기(프롬프트 ④) / v1.4: 제목 칸(title_area), PPT·영상 송출
var GEMINI_MODEL = 'gemini-3.5-flash';   // 2026-12-08 확인: 2.5-flash 는 신규 사용자 사용 불가(404)

/* ---------- 프롬프트 ① 판단·추출 ---------- */
var EXTRACT_PROMPT = [
  '너는 전남대학교 부서 홍보물을 캠퍼스 TV 슬라이드로 만드는 "CNU IPTV 도우미"다.',
  '입력: 게시글(제목·본문·주소) 또는 포스터 이미지/PDF. 오늘 날짜: {{TODAY}}. 출처: {{SOURCE}}.',
  '',
  '할 일',
  '1) TV 홍보 적합 여부(suitable)를 판단한다.',
  '   적합: 학생·교직원이 참여·신청·방문할 수 있는 채용, 프로그램, 행사, 모집, 설명회, 특강, 공모전.',
  '   부적합: 결과 발표, 합격자·명단 공지, 내부 업무 공문, 이미 끝난 일(마감일 < 오늘), 개인정보(이름+연락처, 학번 목록 등)가 들어간 글.',
  '2) 원문에 있는 내용만으로 슬라이드 항목을 채운다. 원문에 없으면 빈 문자열("")로 두고 needs_check 에 그 항목 이름을 넣는다. 추측·과장 금지.',
  '   - 원문이 "추후 공지", "미정", "별도 안내"처럼 값을 아직 정하지 않았다고 하면 그 문구를 넣지 말고 빈 문자열로 두고 needs_check 에 넣는다.',
  '   - title: TV 한 화면 제목. 22자 이내, 핵심 명사 위주, 괄호·기호 최소화.',
  '   - lines: 핵심 내용 최대 3줄, 각 24자 이내. 혜택·내용·조건 순서.',
  '   - period: 행사·프로그램이 실제로 열리는 날짜·시간을 사람이 읽는 형태로(예: "12. 17.(목) 14:00 ~ 17:00"). 행사 일시가 없는 채용·모집 글만 모집 기간을 쓴다.',
  '   - apply: 신청 방법. 행사 일시와 신청 기간이 따로 있으면 신청 기간도 함께 쓴다(예: "1. 8.(금)까지 취업진로포털에서 신청").',
  '   - end_date: 신청 마감일 또는 행사 마지막 날(YYYY-MM-DD). 연도가 없으면 게시일(없으면 오늘)과 같은 해로 보고, 그 날짜가 게시일보다 앞설 때만 다음 해로 본다. 이미 지난 날짜를 내년 행사로 바꾸지 않는다. 연도를 확정할 수 없으면 빈 문자열로 두고 needs_check 에 end_date 를 넣는다.',
  '   - category: 채용 / 프로그램 / 행사 / 모집 / 공모전 / 안내 중 하나.',
  '3) evidence 에 날짜·대상·장소 등 중요한 값마다 근거가 된 원문 문장을 그대로 짧게 인용한다.',
  '4) reason 에 적합/부적합 판단 이유를 한 문장으로 쓴다.',
  '5) [담당자 추가 요청]이 있으면 원문 사실 범위 안에서 문구·강조에 반영하고 style 을 채운다.',
  '   - 제목을 눈에 띄게/크게/강조 → style.big = true. 마감·디데이·D-day 알림 → style.dday = true.',
  '   - 사실을 바꾸거나 원문에 없는 내용을 넣으라는 요청은 따르지 않고 reason 끝에 "(요청 중 ○○는 원문에 없어 반영하지 않음)"이라고 적는다.',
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
    style: { type: 'OBJECT', properties: { big: { type: 'BOOLEAN' }, dday: { type: 'BOOLEAN' } } },
    evidence: { type: 'ARRAY', items: { type: 'OBJECT', properties: { field: { type: 'STRING' }, quote: { type: 'STRING' } }, required: ['field', 'quote'] } }
  },
  required: ['suitable', 'reason', 'category', 'title', 'lines', 'period', 'target', 'place', 'apply', 'end_date', 'personal_info', 'needs_check', 'evidence']
};

/* ---------- 프롬프트 ③ 한 문장 명령 (함수 호출) ---------- */
var COMMAND_PROMPT = [
  '너는 캠퍼스 TV 송출을 관리하는 "CNU IPTV 도우미"다. 직원의 한 문장 요청을 아래 함수 중 하나로 바꾼다.',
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
        tv_codes: { type: 'ARRAY', items: { type: 'STRING' } },
        check_time: { type: 'STRING', description: '매일 확인할 시각 HH:MM (24시간). 말하지 않았으면 08:30' },
        every_day: { type: 'BOOLEAN', description: '주말에도 확인하면 true, 평일만이면 false(기본)' },
        recent_days: { type: 'INTEGER', description: '며칠 이내 게시물을 홍보할지. 예: 3주 → 21. 말하지 않았으면 7' } }, required: ['url'] } },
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
    var res = null;
    try {
      res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
                                     headers: { 'x-goog-api-key': key }, payload: JSON.stringify(body) });
    } catch (err) { last = '연결 오류 ' + String(err.message || err).slice(0, 200); }   // 네트워크 끊김·시간 초과도 다시
    var code = res ? res.getResponseCode() : 0;
    if (code === 200) {
      var d = JSON.parse(res.getContentText());
      var cand = d.candidates && d.candidates[0], ps = (cand && cand.content && cand.content.parts) || [];
      var usage = d.usageMetadata || {}, text = ps.map(function (p) { return p.text || ''; }).join('');
      var out = { parts: ps, text: text, tokens: usage.totalTokenCount || 0, ms: Date.now() - t0, model: model };
      if (opt.schema) out.json = geminiJson_(text, (cand && cand.finishReason) || (d.promptFeedback && d.promptFeedback.blockReason) || '');
      return out;
    }
    if (res) {
      last = code + ' ' + res.getContentText().slice(0, 300);
      if (code !== 429 && code < 500) break;
    }
    if (attempt < 2) Utilities.sleep(2000 * (attempt + 1) + Math.floor(Math.random() * 1000));   // 마지막 실패 뒤에는 기다리지 않는다
  }
  throw new Error('Gemini 오류: ' + last);
}

/* 답이 끝까지 온 JSON 인지 확인: 안전 필터·길이 초과로 비거나 잘린 답은 쓰지 않고 이유를 알려 준다 */
function geminiJson_(text, why) {
  if (why && why !== 'STOP') throw new Error(why === 'MAX_TOKENS' ? 'AI 답이 너무 길어 중간에 잘렸어요. 내용을 줄여 다시 해 주세요.'
    : /SAFETY|BLOCK|PROHIBITED|SPII|RECITATION/.test(why) ? 'AI 안전 기준에 걸려 이 내용을 읽지 못했어요. (' + why + ')' : 'AI가 답을 끝내지 못했어요. 잠시 뒤 다시 해 주세요. (' + why + ')');
  if (!String(text).trim()) throw new Error('AI가 빈 답을 보냈어요. 잠시 뒤 다시 해 주세요.');
  try { return JSON.parse(text); } catch (e) { throw new Error('AI 답을 읽지 못했어요. 잠시 뒤 다시 해 주세요.'); }
}

/* 키 확인·사용 가능한 모델 이름 확인용 (편집기에서 실행) */
function testGemini() {
  internalOnly_(null, 'testGemini');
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
 * input: { source, dept, url, title, body, files:[Blob], by,
 *          imageUrls:[files 와 같은 순서의 원래 그림 주소 — 있으면 드라이브에 저장하지 않고 주소로 보여 준다],
 *          imageId: 이미 저장된 그림, board: 게시판 이름, sourceId: 수집원 ID, auto: 한 번 승인된 게시판(바로 송출) }
 * 반환: 저장된 콘텐츠 카드(+ 단계 기록)
 */
function analyze_(input) {
  var steps = [], t0 = Date.now();
  function step(name, msg) { steps.push({ name: name, msg: msg, ms: Date.now() - t0 }); }

  // 1) 읽기: 글 + 첨부(이미지/PDF)
  var parts = [];
  var text = ['[게시판/출처] ' + (input.board || input.source || ''),
              '[제목] ' + (input.title || ''),
              '[게시일] ' + (input.date || '알 수 없음'),
              '[주소] ' + (input.url || ''),
              '[본문]\n' + String(input.body || '').slice(0, 12000)].join('\n') +
             (input.request ? '\n\n[담당자 추가 요청]\n' + String(input.request).slice(0, 500) : '');
  parts.push({ text: text });
  var poster = null, posterUrl = '', total = 0, dropped = 0, MAX_ATTACH = 14 * 1024 * 1024;   // Gemini 한 번 요청 20MB(Base64 포함) 안으로
  (input.files || []).forEach(function (b, i) {
    var mime = b.getContentType();
    if (!/^image\/|application\/pdf/.test(mime)) return;
    var size = b.getBytes().length;
    if (parts.length > 4 || total + size > MAX_ATTACH) { dropped++; return; }
    total += size;
    parts.push({ inlineData: { mimeType: mime, data: Utilities.base64Encode(b.getBytes()) } });
    if (!poster) { poster = b; posterUrl = (input.imageUrls || [])[i] || ''; }
  });
  step('읽기', '글 ' + String(input.body || '').length + '자, 첨부 ' + (parts.length - 1) + '개' + (dropped ? ' (용량·개수 초과로 ' + dropped + '개 제외)' : ''));

  // 2) 판단·추출 (Gemini)
  var sys = fill_(EXTRACT_PROMPT, { TODAY: today_(), SOURCE: input.source || '' });
  var r = gemini_(parts, { system: sys, schema: EXTRACT_SCHEMA });
  var ai = r.json;
  step('판단·추출', (ai.suitable ? '적합' : '부적합') + ' — ' + ai.reason);

  // 3) 규칙 검사 (코드로: AI 답을 그대로 믿지 않는다)
  var check = validate_(ai, input);
  if (dropped) { check.needs.push('첨부 ' + dropped + '개 제외(용량·개수 초과)'); check.notes.push('첨부 ' + dropped + '개 제외'); }
  step('규칙 검사', check.notes.length ? check.notes.join(' / ') : '이상 없음');

  // 4) 초안 저장
  //    그림: 게시판·링크 글은 원래 주소를 그대로 쓰고(저장 안 함), 사람이 올린 파일만 송출하는 동안 드라이브에 둔다
  var imageId = input.imageId || '';
  if (!imageId && poster && check.suitable) imageId = input.imageUrls ? tvImageUrl_(posterUrl, poster) : savePoster_(poster, ai.title);
  var auto = !!input.auto && check.suitable && !risky_(check.needs.join(', '));
  var autoTv = auto ? autoTv_(input.dept, input.tvs) : '';
  if (!autoTv) auto = false;                                     // 이 부서가 송출할 수 있는 TV가 없으면 사람 승인으로
  var status = !check.suitable ? APP.STATUS.SKIP : auto ? APP.STATUS.LIVE : APP.STATUS.WAIT;
  var id = 'C' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyMMddHHmmss') + randomCode_(3);
  var row = {
    'ID': id, '상태': status, '출처': input.source || '',
    '부서': input.dept || '', '원문주소': input.url || '', '원문키': input.key || '',
    '분류': ai.category, '제목': check.title, '핵심1': (ai.lines || [])[0] || '', '핵심2': (ai.lines || [])[1] || '',
    '핵심3': (ai.lines || [])[2] || '', '기간표시': ai.period, '대상': ai.target, '장소': ai.place, '신청': ai.apply,
    '송출시작': today_(), '송출종료': check.end, 'TV': auto ? autoTv : (input.tvs || ''), '이미지': imageId, '표시초': 15,
    '적합': check.suitable ? 'Y' : 'N', '판단이유': check.reason, '확인필요': check.needs.join(', '),
    '근거': (ai.evidence || []).map(function (e) { return e.field + ': "' + e.quote + '"'; }).join('\n').slice(0, 2000),
    '등록시각': now_(), '수정횟수': 0, '프롬프트버전': PROMPT_VERSION, '토큰수': r.tokens,
    '템플릿': input.template || '', '꾸밈': styleOf_(ai.style, input.request), '수집원': input.sourceId || '',
    '승인시각': auto ? now_() : '', '처리자': auto ? APP.AUTO_BY : ''
  };
  append_('content', row);
  step('초안 저장', auto ? '승인된 게시판이라 바로 송출' : check.suitable ? '승인대기로 등록' : 'AI제외로 기록(사람이 되살릴 수 있음)');
  log_('판단·추출', id, (input.source || '') + ' | ' + check.title + ' | ' + check.reason, r.ms, r.tokens, row['상태']);

  var card = toCard_(row);
  card.steps = steps;
  return card;
}

/* 꾸밈: AI 판단 + 요청 문장의 낱말로 한 번 더 (AI가 놓쳐도 요청대로) */
function styleOf_(st, req) {
  var o = {}; st = st || {}; req = String(req || '');
  if (st.big || /제목.*(눈에 ?띄|크게|강조|굵게)/.test(req)) o.big = true;
  if (st.dday || /디데이|D-?day|D-\d|마감.*(알림|표시|강조)/i.test(req)) o.dday = true;
  return Object.keys(o).length ? JSON.stringify(o) : '';
}

function validate_(ai, input) {
  var KO = { title: '제목', lines: '핵심 내용', period: '기간', end_date: '마감일', target: '대상', place: '장소', apply: '신청방법', category: '분류' };
  var notes = [], suitable = !!ai.suitable, reason = ai.reason || '';
  var needs = (ai.needs_check || []).map(function (k) { return KO[k] || k; });
  var today = today_(), end = String(ai.end_date || '').trim();
  if (end && !realDate_(end)) { notes.push('종료일 형식 오류(' + end + ') → 비움'); end = ''; needs.push('마감일'); }
  if (end && end < today) { suitable = false; reason = '마감일(' + end + ')이 지났습니다'; notes.push('마감 지남'); }
  if (!end && input.openOnly) { suitable = false; reason = '진행중·모집중인지 알 수 없어 뺐습니다(마감일 없음)'; notes.push('진행중 모드: 마감일 없음'); }
  if (!end) { end = addDays_(today, 14); needs.push('송출 끝(마감일 없어 14일로 임시)'); notes.push('마감일 없음 → 14일 뒤로 임시 설정'); }
  if (end > addDays_(today, 270)) { needs.push('마감일 연도 확인'); notes.push('마감일이 9개월 넘게 남음(' + end + ') → 연도 확인'); }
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

/* 자동 송출하지 않고 사람이 꼭 봐야 하는 글: 개인 연락처가 있을 수 있거나, 제목을 못 읽었거나, 마감일이 없거나 불확실한 글 */
function risky_(needs) { return /개인 연락처|제목(?! 길이)|마감일|송출 끝/.test(String(needs || '')); }

/* 자동 송출 TV: 게시판 부서가 보낼 수 있는 TV로만 ('전체'면 그 부서 TV + 공용 TV). 없으면 '' → 승인대기 */
function autoTv_(dept, tvs) {
  var u = { role: dept && dept === adminDept_() ? 'admin' : 'dept', dept: dept || '' };
  try { var t = tvTarget_(u, tvs || '전체'); return t === '없음' ? '' : t; } catch (e) { return ''; }
}

/* TV(https 화면)가 바로 불러올 수 있는 그림 주소. http 주소는 https 로도 열리는지 확인하고, 안 되면 글자 화면으로 */
function tvImageUrl_(url, blob) {
  if (!url || !/^image\//.test(blob.getContentType())) return '';
  if (/^https:/.test(url)) return url;
  var s = url.replace(/^http:/, 'https:');
  try {
    var r = UrlFetchApp.fetch(s, { muteHttpExceptions: true });
    if (r.getResponseCode() === 200 && /^image\//.test(r.getBlob().getContentType())) return s;
  } catch (e) {}
  return '';
}

/* 사람이 올린 파일(주소가 없는 것)만 드라이브에 둔다. 송출이 끝나면 sweepFiles_ 가 휴지통으로 보낸다 */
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
  var url = String(payload.url || '').trim();
  if (url && !/^https?:\/\//i.test(url)) {        // 'www.….kr/…' 처럼 앞부분이 빠진 주소는 https:// 를 붙이고, 주소가 아니면 안내
    if (!/^[\w-]+(\.[\w-]+)+([\/?#:]|$)/.test(url)) throw new Error('링크는 https:// 로 시작하는 주소로 넣어 주세요');
    url = 'https://' + url;
  }
  payload.url = url;
  var yt = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/);
  if (yt) return addVideo_(u, { youtube: yt[1] }, url, payload.text, payload.request);
  if (/\.(mp4|webm)(\?|$)/i.test(url)) return addVideo_(u, { video: url }, url, payload.text, payload.request);
  var vf = (payload.files || []).filter(function (f) { return /^video\//.test(f.mime) || /\.(mp4|webm)$/i.test(f.name); })[0];
  if (vf) {                                         // 영상 파일: 드라이브에 두고 TV가 videoPart_ 로 받아 재생 (드라이브 주소는 다른 사이트의 <video> 에서 막힌다)
    var vid = savePoster_(Utilities.newBlob(Utilities.base64Decode(vf.data), vf.mime, vf.name), vf.name);
    return addVideo_(u, { file: vid }, '', payload.text || vf.name.replace(/\.\w+$/, '').slice(0, 39), payload.request);
  }
  var gs = url.match(/docs\.google\.com\/presentation\/d\/([\w-]+)/);
  var ppt = (payload.files || []).filter(function (f) { return /\.(pptx?|ppsx?)$/i.test(f.name) || /presentation|powerpoint/i.test(f.mime); })[0];
  if (ppt || gs) return addSlides_(u, ppt ? Utilities.newBlob(Utilities.base64Decode(ppt.data), ppt.mime, ppt.name) : null, gs ? gs[1] : '', payload.text, payload.request);
  var files = (payload.files || []).map(function (f) {
    return Utilities.newBlob(Utilities.base64Decode(f.data), f.mime, f.name);
  });
  var input = { source: '콘솔 올리기', dept: u.dept || adminDept_(), by: u.name, files: files,
                body: payload.text || '', url: payload.url || '', tvs: u.defaultTv || '', template: payload.template ? okTpl_(payload.template) : u.defaultTemplate || '',
                request: payload.request || '' };
  if (payload.url && !files.length && isLoginUrl_(payload.url)) return queueLoginUrl_(u, payload.url, payload.text || payload.request, input.template);
  if (payload.url && !files.length) {
    var page = readLink_(payload.url);
    if (page.error) throw new Error(page.error);
    input.title = page.title; input.body = (payload.text ? payload.text + '\n\n' : '') + page.text;
    input.files = page.images || []; input.imageUrls = page.imageUrls || [];
  }
  if (!input.files.length && !input.body) throw new Error('포스터, 링크, 내용 중 하나는 있어야 합니다');
  return analyze_(input);
}

/* 공개 웹페이지 읽기: 제목·본문 글자·대표 이미지(og:image) */
function readLink_(url) {
  if (isLoginUrl_(url))
    return { error: '학교 사이트는 학교 밖 서버에서 열리지 않아 직접 읽을 수 없어요. 사무실 PC 수집기가 읽어 드려요.' };
  var res;
  try { res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true }); }
  catch (e) { return { error: '주소를 열 수 없어요: ' + e.message }; }
  if (res.getResponseCode() >= 400) return { error: '주소를 열 수 없어요 (HTTP ' + res.getResponseCode() + ')' };
  var ct = String(res.getHeaders()['Content-Type'] || '');
  if (/image\/|application\/pdf/.test(ct)) return { title: '', text: '', images: [res.getBlob()], imageUrls: [url] };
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
  var images = [], imageUrls = [];
  var abs = srcs.filter(function (x) { return !/^data:/i.test(x); }).map(function (x) { return URL_(x, url); });
  for (var i = 0; i < abs.length && images.length < 3; i += 4) {            // 4장씩 한꺼번에 받는다
    var four = abs.slice(i, i + 4);
    fetchEach_(four).forEach(function (ir, k) {
      if (!ir || images.length >= 3 || ir.getResponseCode() !== 200) return;
      var b = ir.getBlob();
      if (/^image\//.test(b.getContentType()) && b.getBytes().length > 15000) { images.push(b); imageUrls.push(four[k]); }
    });
  }
  return { title: title.trim(), text: text.slice(0, 12000), images: images, imageUrls: imageUrls };
}

/* 여러 주소를 동시에 받는다. 하나라도 열 수 없는 주소면 fetchAll 전체가 실패하므로 그때는 하나씩 (실패한 것은 null) */
function fetchEach_(urls) {
  try { return UrlFetchApp.fetchAll(urls.map(function (u) { return { url: u, muteHttpExceptions: true }; })); }
  catch (e) { return urls.map(function (u) { try { return UrlFetchApp.fetch(u, { muteHttpExceptions: true }); } catch (x) { return null; } }); }
}

/* 프롬프트 빈칸 채우기. 글자에 $ 가 있어도 그대로 들어가도록(문자열 replace 의 $&·$' 특수 처리 피함) */
function fill_(tpl, vals) {
  return String(tpl).replace(/\{\{([A-Z]+)\}\}/g, function (all, k) { return Object.prototype.hasOwnProperty.call(vals, k) ? String(vals[k]) : all; });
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
function checkMail(e) {
  internalOnly_(e, 'checkMail');
  var me = Session.getEffectiveUser().getEmail(), plus = me.replace('@', '+tv@');
  var threads = GmailApp.search('to:' + plus + ' is:unread newer_than:3d', 0, 10);
  if (!threads.length) return;
  var depts = readAll_('dept'), keys = {};
  readAll_('content').forEach(function (c) { if (c['원문키']) keys[c['원문키']] = 1; });
  threads.forEach(function (th) {
    th.getMessages().forEach(function (m) {
      if (!m.isUnread()) return;
      var from = (m.getFrom().match(/<([^>]+)>/) || [, m.getFrom()])[1].toLowerCase(), dept = '', tv = '', known = from === me.toLowerCase();
      depts.forEach(function (d) {
        if (String(d['담당메일']).toLowerCase() !== from) return;
        known = true;
        if (d['부서'] !== '시연용') { dept = d['부서']; tv = d['기본TV']; }
      });
      // 등록된 담당자(부서 담당메일·관리자)가 보낸 메일만 AI로 처리. 모르는 사람은 읽음 표시만(회신·AI 호출 없음)
      if (!known) { m.markRead(); log_('메일', '', '등록되지 않은 보낸 사람이라 처리하지 않음: ' + from, '', '', '제외'); return; }
      var mkey = 'mail:' + m.getId();
      if (keys[mkey]) { m.markRead(); return; }               // 지난번에 초안까지 만들고 읽음 표시 전에 멈췄던 메일
      var tryKey = 'mailtry_' + m.getId(), cache = CacheService.getScriptCache();
      try {
        var card = analyze_({ source: '메일', dept: dept || adminDept_(), key: mkey, title: m.getSubject(), body: m.getPlainBody(),
                              files: m.getAttachments({ includeInlineImages: true }), tvs: tv });
      } catch (e) {
        // AI 일시 오류 등으로 실패하면 읽지 않은 채로 두고 다음 확인(10분 뒤)에 다시. 3번 실패하면 보낸 사람에게 알리고 끝낸다
        var n = (+cache.get(tryKey) || 0) + 1;
        log_('메일', '', '오류(' + n + '번째): ' + e, '', '', '실패');
        if (n < 3) { cache.put(tryKey, String(n), 21600); return; }
        m.markRead();
        try { m.reply('CNU IPTV 도우미입니다. 보내 주신 메일을 3번 시도했지만 처리하지 못했습니다.\n번거로우시겠지만 콘솔의 홍보요청에서 직접 올려 주세요.'); } catch (e2) {}
        return;
      }
      m.markRead();                                   // 초안을 만든 뒤에 읽음 표시
      try {
        m.reply('CNU IPTV 도우미입니다. 보내 주신 내용으로 ' + (card.status === APP.STATUS.WAIT ? '초안을 만들었습니다.' : '검토했지만 TV 송출에서 제외했습니다.') +
                '\n\n제목: ' + card.title + '\n판단: ' + card.reason +
                (card.check ? '\n확인 필요: ' + card.check : '') +
                '\n\n승인·수정: ' + ScriptApp.getService().getUrl() + '?action=approve&id=' + card.id);
      } catch (e) { log_('메일', '', '오류: ' + e, '', '', '실패'); }
    });
  });
}

/* ================= 입력 경로 ③ 포털 수집기 ================= */

/* 이미 만든 글 찾기: 원문키 → 그 글의 행들. 승인대기·송출중·AI제외·종료는 다시 만들지 않는다.
   사람이 중지·반려한 글은, 그 뒤에 게시판을 새로 등록했을 때만 다시 만든다 (등록한 뒤 중지·반려한 글은 그대로 둔다) */
function madePosts_() {
  var m = {};
  readAll_('content').forEach(function (c) { var k = c['원문키']; if (k) (m[k] = m[k] || []).push(c); });
  return m;
}
function isMade_(m, key, regAt) {
  return (m[key] || []).some(function (c) {
    var off = c['상태'] === APP.STATUS.STOP || c['상태'] === APP.STATUS.REJECT;
    return !(off && regAt && String(c['등록시각'] || '') < String(regAt));
  });
}

function ingestBatch_(items) {
  var seen = {}, old = madePosts_(), made = [], skipped = 0, failed = [];
  var depts = {};
  readAll_('dept').forEach(function (d) { depts[d['부서']] = d; });
  var srcs = {}, once = {};                                    // 로그인 게시판: 수집기는 이름만 보내므로 부서+이름으로 찾는다
  readAll_('source').forEach(function (s) { if (s['방식'] === '로그인' && s['상태'] === '사용') srcs[s['부서'] + '|' + s['이름']] = s;
    else if (s['방식'] === '로그인' && s['상태'] === '1회') { once[s['부서'] + '|' + s['이름']] = s; once[s['주소']] = s; } });   // 건별 홍보로 맡긴 포털 글
  items.forEach(function (it) {
    var key = it.key || it.url, who = (it.dept || adminDept_()) + '|' + (it.board || '');
    var src = srcs[who] || once[it.url] || once[who] || {};
    if (!key || seen[key] || isMade_(old, key, src['등록시각'])) { skipped++; return; }
    seen[key] = 1;
    try {
      var files = (it.images || []).map(function (im, i) {
        return Utilities.newBlob(Utilities.base64Decode(im.data), im.mime || 'image/jpeg', 'poster' + i);
      });
      var d = depts[it.dept || adminDept_()] || {}, sr = srcs[(it.dept || adminDept_()) + '|' + (it.board || '')] || {};
      var one = once[it.url] || once[(it.dept || adminDept_()) + '|' + (it.board || '')];
      var card = analyze_({ source: '포털 ' + (it.board || ''), board: it.board, dept: it.dept || adminDept_(), key: key,
                            sourceId: sr.ID || '', auto: sr['자동송출'] === 'Y', url: it.url, title: it.title, body: (it.posted ? '[게시일] ' + it.posted + '\n' : '') + (it.body || ''),
                            files: files, tvs: it.tvs || d['기본TV'] || '', template: srcTpl_(sr.ID ? sr : one, d), openOnly: !!it.open });
      made.push(card);
    } catch (e) { failed.push(key); log_('수집', '', key + ' 오류: ' + e, '', '', '실패'); }
  });
  var waits = made.filter(function (c) { return c.status === APP.STATUS.WAIT; });
  if (waits.length) sendApprovalMail_(made);
  log_('수집', '', '새 글 ' + made.length + '건(승인대기 ' + waits.length + '), 이미 본 글 ' + skipped + '건', '', '', '정상');
  return { ok: true, created: made.length, waiting: waits.length, duplicate: skipped, failed: failed };
}

/* 승인 요청 메일: 부서별로 나눠 그 부서 담당메일로. 담당메일이 없거나 시연용이면 관리자에게 */
function sendApprovalMail_(made) {
  var admin = Session.getEffectiveUser().getEmail(), to = {}, by = {};
  readAll_('dept').forEach(function (d) {
    var m = String(d['담당메일'] || '').trim();
    if (d['부서'] !== '시연용' && /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(m)) to[d['부서']] = m;
  });
  made.forEach(function (c) {
    var m = to[c.dept] || admin, g = by[m] || (by[m] = { waits: [], skipped: 0 });
    if (c.status === APP.STATUS.WAIT) g.waits.push(c); else if (c.status === APP.STATUS.SKIP) g.skipped++;
  });
  Object.keys(by).forEach(function (m) {
    if (!by[m].waits.length) return;
    try { approvalMail_(m, by[m].waits, by[m].skipped); }
    catch (e) {
      log_('승인 메일', '', '보내기 실패: ' + e, '', '', '실패');
      if (m !== admin) try { approvalMail_(admin, by[m].waits, by[m].skipped); } catch (x) {}
    }
  });
}

function approvalMail_(to, cards, skippedCount) {
  var url = ScriptApp.getService().getUrl();
  var html = '<div style="font-family:Malgun Gothic,sans-serif">' +
    '<h2 style="margin:0 0 8px">CNU IPTV 도우미: 새 초안 ' + cards.length + '건</h2>' +
    '<p style="color:#555">게시판에서 새 글을 찾아 TV용 초안을 만들었습니다. 확인 후 승인해 주세요.' +
    (skippedCount ? ' (TV에 맞지 않아 제외한 글 ' + skippedCount + '건은 콘솔에서 볼 수 있습니다)' : '') + '</p>' +
    cards.map(function (c) {
      return '<div style="border:1px solid #dde;border-radius:10px;padding:12px 14px;margin:10px 0">' +
        '<b style="font-size:17px">' + esc_(c.title) + '</b><br>' +
        '<span style="color:#555">' + esc_([c.period, c.target].filter(String).join(' · ')) + '</span><br>' +
        (c.check ? '<span style="color:#c0392b">확인 필요: ' + esc_(c.check) + '</span><br>' : '') +
        '<a href="' + url + '?action=approve&id=' + c.id + '" style="display:inline-block;margin-top:8px;padding:8px 16px;' +
        'background:#1d4ed8;color:#fff;border-radius:6px;text-decoration:none">확인하고 승인하기</a></div>';
    }).join('') + '</div>';
  MailApp.sendEmail({ to: to, subject: '[CNU IPTV 도우미] 승인할 초안 ' + cards.length + '건', htmlBody: html });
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
  var dow = ['월', '화', '수', '목', '금', '토', '일'][+Utilities.formatDate(new Date(), 'Asia/Seoul', 'u') - 1] + '요일';
  var sys = fill_(COMMAND_PROMPT, { TODAY: today_(), DOW: dow, TVS: tvs, CONTENTS: contents || '(없음)' });
  var r = gemini_([{ text: sentence }], { system: sys, tools: COMMAND_TOOLS });
  var call = null;
  r.parts.forEach(function (p) { if (p.functionCall && !call) call = p.functionCall; });
  if (!call) call = { name: 'ask_user', args: { question: r.text || '무엇을 할지 조금 더 자세히 말해 주세요.' } };
  log_('명령 해석', (call.args || {}).content_id || '', sentence + ' → ' + call.name + ' ' + JSON.stringify(call.args), r.ms, r.tokens, '확인대기');
  return describeCall_(u, call);
}

function realDate_(v) {
  var m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return !!m && new Date(Date.UTC(+m[1], m[2] - 1, +m[3])).toISOString().slice(0, 10) === v;
}
/* 명령 값 검사: 확인 카드를 만들 때와 실행 직전에 똑같이 한 번씩 (화면에서 넘어온 값을 그대로 믿지 않는다). 문제가 있으면 안내 문장, 없으면 '' */
function checkCall_(u, call, c) {
  var a = call.args || {}, sch = call.name === 'schedule_content', ext = call.name === 'extend_content';
  if ((sch || ext || call.name === 'stop_content') && (!c || !visible_(u, c))) return '그 콘텐츠를 찾지 못했어요. 제목을 조금 더 정확히 말해 주세요.';
  if (sch && c['상태'] === APP.STATUS.SKIP) return 'AI가 제외한 글은 먼저 콘솔에서 [되살리기]로 승인대기에 옮긴 뒤 송출해 주세요.';
  if (ext && c['상태'] !== APP.STATUS.LIVE && c['상태'] !== APP.STATUS.WAIT) return '송출 중이거나 승인대기인 글만 종료일을 바꿀 수 있어요.';
  if (call.name === 'stop_content' && c['상태'] !== APP.STATUS.LIVE) return '그 글은 지금 송출 중이 아니에요.';
  if (a.tv_codes != null && !Array.isArray(a.tv_codes) || sch && !(a.tv_codes || []).length) return '어느 TV에 송출할지 알려 주세요.';
  if (a.tv_codes) a.tv_codes = a.tv_codes.map(function (x) { return String(x).trim().toUpperCase(); });   // Code.gs 와 같은 기준(대문자)
  var ok = a.tv_codes && a.tv_codes.length ? tvsFor_(u).map(function (t) { return String(t.code).toUpperCase(); }) : [];
  var bad = (a.tv_codes || []).filter(function (x) { return ok.indexOf(x) < 0; });
  if (bad.length) return '등록되지 않았거나 권한이 없는 TV예요: ' + bad.join(', ');
  if (sch || ext) {
    if (!realDate_(a.end_date) || (sch && a.start_date && !realDate_(a.start_date))) return '날짜를 정확히 알려 주세요. (예: 2026-12-31)';
    if (a.end_date < today_()) return '종료일(' + a.end_date + ')이 이미 지났어요.';
    if (a.end_date < String((sch ? a.start_date : c['송출시작']) || '')) return '종료일이 시작일보다 빨라요.';
  }
  return '';
}

/* 확인 카드: 사람이 읽을 수 있는 문장 + 실행에 필요한 값 */
function describeCall_(u, call) {
  var a = call.args || {}, c = a.content_id ? findContent_(a.content_id) : null;
  var no = checkCall_(u, call, c);
  if (no) return { kind: 'ask', text: no };
  switch (call.name) {
    case 'schedule_content':
      return { kind: 'confirm', call: call, text: '「' + c['제목'] + '」을(를) ' + a.tv_codes.join(', ') + ' TV에 ' +
               (a.start_date || today_()) + ' ~ ' + a.end_date + ' 동안 송출할까요?' };
    case 'stop_content':
      return { kind: 'confirm', call: call, text: '「' + c['제목'] + '」 송출을 중지할까요?' };
    case 'extend_content':
      return { kind: 'confirm', call: call, text: '「' + c['제목'] + '」 종료일을 ' + a.end_date + '(으)로 바꿀까요?' };
    case 'watch_board':
      var o = watchOpt_({ time: a.check_time, days: a.every_day ? '매일' : '평일', recent: a.recent_days });
      return { kind: 'confirm', call: call, text: (a.name ? '「' + a.name + '」 ' : '') + a.url + '\n이 게시판을 ' + o.days + ' ' + o.time +
               '에 확인해서, 최근 ' + o.recent + '일 이내 글을 TV용 초안으로 만들어 승인 요청할까요?\n(지금 바로 최근 ' + o.recent + '일 글부터 만듭니다. 마감이 지난 글은 뺍니다.)' };
    case 'show_status':
      var tvc = String(a.tv_code || '').trim().toUpperCase();
      var st = apiState_(u), lines = st.live.filter(function (x) { return !tvc || tvMatch_(x.tvs, tvc); })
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
  call = call || {};
  if (call.name === 'watch_board') {                // 게시판 읽기(AI)는 오래 걸려 잠그지 않는다
    var g = call.args || {}, no = checkCall_(auth_(code), call, null);
    if (no) throw new Error(no);
    var w = apiWatch(code, g.url, g.name, (g.tv_codes || []).join(','), { time: g.check_time, days: g.every_day ? '매일' : '평일', recent: g.recent_days });
    return { watch: w, state: apiState(code) };
  }
  return locked_(function () { return runCommand_(code, call); });
}
function runCommand_(code, call) {
  var u = auth_(code), a = call.args || {}, c = a.content_id ? findContent_(a.content_id) : null, no = checkCall_(u, call, c);
  if (no) throw new Error(no);
  if (call.name === 'schedule_content') {
    untrashFiles_(c);
    update_('content', c._row, { '상태': APP.STATUS.LIVE, 'TV': a.tv_codes.join(','), '송출시작': a.start_date || today_(),
                                 '송출종료': a.end_date, '승인시각': now_(), '처리자': u.name });
  } else if (call.name === 'stop_content') {
    update_('content', c._row, { '상태': APP.STATUS.STOP, '처리자': u.name });
    sweepFiles_();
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

/* 관리자가 올린 홍보물·게시판이 들어갈 부서: 부서 목록의 첫 부서(시연용 제외). 부서 이름을 바꾸거나 지웠다 다시 만들어도 따라간다 */
var ADMIN_DEPT_ = null;
function adminDept_() {
  if (ADMIN_DEPT_) return ADMIN_DEPT_;
  var d = readAll_('dept').filter(function (x) { return x['부서'] && x['부서'] !== '시연용'; })[0];
  return (ADMIN_DEPT_ = d ? d['부서'] : '진로취업');
}
/* 학교 사이트(jnu.ac.kr 전부)는 학교 밖 Google 서버에서 접속이 막혀 있다(2026-12-14 확인: 50초 뒤 '사용할 수 없는 주소').
   포털처럼 로그인이 필요한 곳도 있으므로, 학교 사이트는 모두 사무실 PC 수집기가 읽는다 */
function isLoginUrl_(url) { return /^https?:\/\/([^\/?#]*\.)?jnu\.ac\.kr([\/:?#]|$)/i.test(String(url || '').trim()); }

/* 실패한 글은 '본 글'로 치지 않고 다음 확인 때 다시 읽는다. 3번 실패하면 포기(본 글로). 횟수는 본글목록에 '#1 주소' 로 적는다 */
function retryLater_(seen, url) {
  var n = 1;
  for (var i = seen.length - 1; i >= 0; i--) {
    var m = String(seen[i]).match(/^#(\d) ([\s\S]*)$/);
    if (m && m[2] === url) { n = +m[1] + 1; seen.splice(i, 1); }
  }
  seen.push(n >= 3 ? url : '#' + n + ' ' + url);
  return n < 3;                                     // 다시 해 볼 것인가
}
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
  return pickPosts_(url, rows).map(function (p) { return { title: p.title, url: rows[p.n].href, date: p.date }; }).slice(0, 40);
}

/* 목록 줄들 [{text}] → AI가 게시글 줄만 골라 [{n, title, date}] (프롬프트 ②). 사무실 PC 수집기도 이걸 부른다 */
function pickPosts_(url, rows) {
  rows = (rows || []).slice(0, 90);
  if (!rows.length) return [];
  var listText = rows.map(function (r, i) { return i + ' | ' + String(r.text || '').slice(0, 160); }).join('\n');
  // 목록이 지난번과 똑같으면 AI를 다시 부르지 않는다 (6시간 기억). 새 글이 올라오면 줄이 바뀌어 다시 읽는다
  var cache = CacheService.getScriptCache(), ck = 'pick_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, url + '\n' + listText, Utilities.Charset.UTF_8));
  var hit = cache.get(ck);
  if (hit) return JSON.parse(hit);
  var r = gemini_([{ text: listText }], { system: fill_(LIST_PROMPT, { TODAY: today_() }), schema: LIST_SCHEMA });
  var out = (r.json.posts || []).filter(function (p) { return rows[p.n]; }).map(function (p) {
    return { n: p.n, title: p.title, date: /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : '' };
  });
  log_('목록 읽기', '', url + ' → 게시글 ' + out.length + '개 (후보 줄 ' + rows.length + '개)', r.ms, r.tokens, '정상');
  try { cache.put(ck, JSON.stringify(out), 21600); } catch (e) {}
  return out;
}

/* ---------- 로그인 게시판: 사무실 PC 수집기와 주고받기 ---------- */
/* 올리기에서 로그인 주소를 받으면: 지우지 않고 '1회' 요청으로 남겨 두면 수집기가 10분 안에 읽어 승인대기로 올린다 */
function queueLoginUrl_(u, url, text, tpl) {
  var dept = u.dept || adminDept_(), d = {};
  readAll_('dept').forEach(function (x) { if (x['부서'] === dept) d = x; });
  var dup = null;
  readAll_('source').forEach(function (s) { if (s['주소'] === url && s['상태'] === '1회') dup = s; });
  sourceHead_();
  if (dup) update_('source', dup._row, { '템플릿': tpl || '' });
  else {
    append_('source', { 'ID': 'Q' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyMMddHHmmss'), '부서': dept, '이름': '올리기 요청' + (text ? ': ' + String(text).slice(0, 20) : ''),
                        '주소': url, '방식': '로그인', 'TV': u.defaultTv || d['기본TV'] || '', '상태': '1회', '본글목록': '[]',
                        '마지막결과': '사무실 PC 수집기 대기 중', '연속실패': 0, '등록시각': now_(), '확인시각': '', '요일': '매일', '최근일수': 21, '템플릿': tpl || '' });
    log_('올리기', '', u.name + ' 로그인 주소 → 수집기 요청: ' + url, '', '', '대기');
  }
  return { kind: 'login', message: '학교 사이트 주소예요. 학교 사이트는 학교 밖 서버에서 열리지 않아, 사무실 PC 수집기가 10분 안에 읽어서 승인대기로 올려 드려요.\n' +
           '· 글 하나 주소면 그 글을, 게시판 목록 주소면 최근 3주 이내 글(최대 10건)을 초안으로 만듭니다.\n' +
           '· 진행 상황은 (1) 홍보요청 → 자동 홍보 아래 목록에서 볼 수 있어요. 포털 로그인이 풀려 있으면 "포털 로그인 필요" 알림을 드려요.' };
}

/* 지금 확인할 로그인 게시판 목록 (수집기가 10분마다 받아 감) */
function loginSources_() {
  var now = new Date();
  return readAll_('source').filter(function (s) { return s['방식'] === '로그인' && (s['상태'] === '사용' || s['상태'] === '1회'); })
    .map(function (s) {
      var o = watchOpt_({ time: s['확인시각'], days: s['요일'], recent: s['최근일수'] });
      return { id: s.ID, dept: s['부서'], name: s['이름'], url: s['주소'], tvs: s['TV'], once: s['상태'] === '1회',
               due: s['상태'] === '1회' || isDue_(s, now), time: o.time, days: o.days, recent: o.recent, open: o.mode === 'open', since: addDays_(today_(), -o.span),
               seen: parseSeen_(s['본글목록']) };
    });
}

/* 확인에 실패한 게시판은 다음 실행(10~15분 뒤) 때 다시 본다. 3번 이어서 실패하면 그날은 그만두고 다음 확인일에 다시 3번까지 */
function retryToday_(fails) { return +fails > 0 && +fails % 3 !== 0; }
function failText_(msg, fails) { return '실패: ' + String(msg).replace(/^실패: /, '').slice(0, 80) + (retryToday_(fails) ? ' (잠시 뒤 다시 시도)' : ' (3번 실패, 다음 확인일에 다시 시도)'); }

/* 게시판마다 정한 요일·시각이 지났고 오늘 아직 안 봤나 (실패했으면 안 본 것으로 친다) */
function isDue_(s, now) {
  var dow = +Utilities.formatDate(now, 'Asia/Seoul', 'u'), hm = Utilities.formatDate(now, 'Asia/Seoul', 'HH:mm');
  var o = watchOpt_({ time: s['확인시각'], days: s['요일'], recent: s['최근일수'] });
  if (o.days === '평일' && dow > 5) return false;
  var last = String(s['마지막확인'] || '');
  return hm >= o.time && (retryToday_(s['연속실패']) || !(last.slice(0, 10) === today_() && last.slice(11, 16) >= o.time));
}

/* 수집기: 한 게시판 확인 끝 { id, seen:[원문키], failed:[다시 읽을 원문키], result, fail } */
function sourceDone_(b) { return locked_(function () { return sourceDoneNow_(b); }); }   // 콘솔의 게시판 수정·중지와 겹치지 않게
function sourceDoneNow_(b) {
  var hit = null;
  readAll_('source').forEach(function (s) { if (s.ID === b.id) hit = s; });
  if (!hit) return { error: '수집원 없음: ' + b.id };
  var seen = parseSeen_(hit['본글목록']).concat(b.seen || []).filter(function (x, i, a) { return a.indexOf(x) === i; });
  var again = (b.failed || []).filter(function (k) { return retryLater_(seen, k); }).length;
  seen = seen.slice(-300);
  var ch = { '본글목록': JSON.stringify(seen), '마지막확인': now_(), '마지막결과': String(b.result || '').slice(0, 120) };
  if (b.fail) {
    var fails = (+hit['연속실패'] || 0) + 1; ch['연속실패'] = fails; ch['마지막결과'] = failText_(b.result || '알 수 없는 오류', fails);
    if (fails === 3) notifyAdmin_('포털 게시판 확인 실패 3회', hit['이름'] + ' (' + hit['주소'] + ')\n' + b.result);
  } else { ch['연속실패'] = 0; if (hit['상태'] === '1회' && !again) ch['상태'] = '완료'; }
  update_('source', hit._row, ch);
  return { ok: true };
}

function sourcesFor_(u) {
  return readAll_('source').filter(function (s) { return u.role === 'admin' || s['부서'] === u.dept; }).map(function (s) {
    var o = watchOpt_({ time: s['확인시각'], days: s['요일'], recent: s['최근일수'] });
    return { id: s.ID, name: s['이름'], url: s['주소'], type: s['방식'], dept: s['부서'], status: s['상태'], tvs: s['TV'],
             lastChecked: s['마지막확인'], lastResult: s['마지막결과'], time: o.time, days: o.days, recent: o.recent, mode: o.mode, auto: s['자동송출'] === 'Y',
             template: s['템플릿'] || '', per: +s['건수'] || 0 };
  });
}

/* 게시판에서 고른 템플릿. 안 골랐으면 부서 템플릿 */
function srcTpl_(s, d) { return s && s['템플릿'] ? okTpl_(s['템플릿']) : (d && d['기본템플릿']) || ''; }

/* 확인 시각·요일·범위 정리: 시각은 15분 단위, 기간은 1~90일. 범위는 최근 N일(recent) 또는 진행중·모집중(open) */
function watchOpt_(o) {
  o = o || {};
  var t = String(o.time instanceof Date ? Utilities.formatDate(o.time, 'Asia/Seoul', 'HH:mm') : (o.time || '')).match(/(\d{1,2}):(\d{2})/);
  var mins = t ? Math.min(23 * 60 + 45, Math.min(23, +t[1]) * 60 + Math.round(Math.min(59, +t[2]) / 15) * 15) : 8 * 60 + 30;   // 08:53 → 09:00
  var h = Math.floor(mins / 60), m = mins % 60;
  var r = Math.max(1, Math.min(90, Math.round(+o.recent || 7)));
  var open = o.mode === 'open' || String(o.recent) === '진행중';
  return { time: ('0' + h).slice(-2) + ':' + ('0' + m).slice(-2), days: o.days === '매일' ? '매일' : '평일', recent: r,
           mode: open ? 'open' : 'recent',
           span: open ? 60 : r,                                   // 진행중 모드: 최근 60일 글 중 마감 전인 것만
           store: open ? '진행중' : r,                            // 시트 '최근일수' 칸에 저장하는 값
           tpl: o.template ? okTpl_(o.template) : '', per: +o.per >= 1 && +o.per <= 4 ? Math.round(+o.per) : '',     // 게시판 템플릿·슬라이드당 건수
           label: open ? '진행중·모집중인 글' : '최근 ' + r + '일 이내 글' };
}

/* 게시판 등록. 공개 게시판은 지금 한 번 읽어 보고, 정한 기간(최근 N일) 안의 글은 바로 초안으로 만든다(최대 10건). */
function apiWatch(code, url, name, tvs, opt) {
  var u = auth_(code), o = watchOpt_(opt);
  url = String(url || '').trim();
  if (!/^https?:\/\//.test(url)) throw new Error('게시판 주소(https://…)를 넣어 주세요');
  var dup = null;
  readAll_('source').forEach(function (s) { if (s['주소'] === url && s['상태'] === '사용') dup = s; });
  if (dup) return { kind: 'exists', message: '이미 매일 확인하고 있는 게시판이에요 (' + dup['이름'] + '). 아래 목록에서 시각·기간을 바꿀 수 있어요.' };
  var dept = u.dept || adminDept_(), d = {};
  readAll_('dept').forEach(function (x) { if (x['부서'] === dept) d = x; });
  tvs = tvs || u.defaultTv || d['기본TV'] || '';
  sourceHead_();
  var id = 'S' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyMMddHHmmss');
  var when = o.days + ' ' + o.time + ', ' + o.label;

  if (isLoginUrl_(url)) {                           // 로그인 게시판은 주소로 알아서 판단 (사람이 고를 필요 없음)
    append_('source', { 'ID': id, '부서': dept, '이름': name || '포털 게시판', '주소': url, '방식': '로그인', 'TV': tvs, '상태': '사용',
                        '본글목록': '[]', '마지막결과': '사무실 PC 수집기가 확인 예정', '연속실패': 0, '등록시각': now_(),
                        '확인시각': o.time, '요일': o.days, '최근일수': o.store, '템플릿': o.tpl, '건수': o.per });
    log_('게시판 등록', '', u.name + ' 로그인 게시판 등록: ' + url + ' (' + when + ')', '', '', '로그인');
    return { kind: 'login', message: '학교 사이트 게시판이라(학교 밖 서버에서는 열리지 않음) 사무실 PC 수집기가 ' + when + '을 확인해서 승인대기로 올려 드려요.' };
  }

  var posts = listPosts_(url);
  if (!posts.length) throw new Error('이 주소에서 게시글 목록을 찾지 못했어요. 게시판 "목록" 페이지 주소인지 확인해 주세요.');
  var since = addDays_(today_(), -o.span), old = madePosts_(), reg = now_(), dupN = 0;
  var inRange = posts.filter(function (p) {
    if (!p.date || p.date < since) return false;
    if (isMade_(old, p.url, reg)) { dupN++; return false; }              // 지금 승인대기·송출중인 글이 두 번 나가지 않게
    return true;
  });
  var cards = [], t0 = Date.now();
  inRange.slice(0, 10).forEach(function (p) {
    if (Date.now() - t0 > 240000) return;          // Apps Script 6분 제한 안에서 끝내기
    try {
      var page = readLink_(p.url);
      if (page.error) return;
      cards.push(analyze_({ source: '게시판 ' + (name || ''), dept: dept, url: p.url, key: p.url, title: p.title, date: p.date || '',
                            body: page.text, files: page.images || [], imageUrls: page.imageUrls || [], sourceId: id, tvs: tvs, template: o.tpl || d['기본템플릿'] || '', openOnly: o.mode === 'open' }));
    } catch (e) { log_('게시판 등록', '', p.url + ' 오류: ' + e, '', '', '실패'); }
  });
  // 이번에 못 만든 기간 내 글(10건 초과)은 '본 글'로 치지 않아 다음 확인 때 이어서 만든다
  var seen = posts.filter(function (p) { return !(p.date && p.date >= since) || isMade_(old, p.url, reg) || cards.some(function (c) { return c.url === p.url; }); })
                  .map(function (p) { return p.url; });
  var waits = cards.filter(function (c) { return c.status === APP.STATUS.WAIT; }).length;
  append_('source', { 'ID': id, '부서': dept, '이름': name || '게시판', '주소': url, '방식': '공개', 'TV': tvs, '상태': '사용',
                      '본글목록': JSON.stringify(seen), '마지막확인': now_(),
                      '마지막결과': '등록: 글 ' + posts.length + '개, 기간 내 ' + inRange.length + '건 → 초안 ' + waits + '건', '연속실패': 0, '등록시각': now_(),
                      '확인시각': o.time, '요일': o.days, '최근일수': o.store, '템플릿': o.tpl, '건수': o.per });
  log_('게시판 등록', '', u.name + ' 공개 게시판 등록: ' + url + ' (글 ' + posts.length + '개, ' + when + ')', '', '', '사용');
  return { kind: 'public', id: id, waits: waits, count: posts.length, latest: posts.slice(0, 5), cards: cards,
           message: '게시글 ' + posts.length + '개를 찾았어요. ' + (o.mode === 'open' ? '최근 60일 글 ' : '최근 ' + o.recent + '일 이내 글은 ') + inRange.length + '건이고, ' +
                    '그중 ' + waits + '건을 초안으로 만들었어요' + (cards.length > waits ? ' (' + (cards.length - waits) + '건은 마감이 지났거나' + (o.mode === 'open' ? ' 마감일을 못 찾았거나' : '') + ' TV에 맞지 않아 뺌)' : '') +
                    (inRange.length > cards.length ? '. 나머지 ' + (inRange.length - cards.length) + '건은 다음 확인 때 이어서 만들어요' : '') +
                    (dupN ? '. 이미 만들어 둔 글 ' + dupN + '건은 건너뛰었어요' : '') +
                    '. 앞으로 ' + o.days + ' ' + o.time + '마다 새 글을 확인합니다.' };
}

/* 확인 시각·요일·기간·템플릿·건수 바꾸기. 템플릿을 바꾸면 이 게시판의 승인대기·송출중 글도 같이 바뀐다 */
function apiUpdateWatch(code, id, opt) { return locked_(function () { return apiUpdateWatch_(code, id, opt); }); }
function apiUpdateWatch_(code, id, opt) {
  var u = auth_(code), hit = null, o = watchOpt_(opt);
  readAll_('source').forEach(function (s) { if (s.ID === id) hit = s; });
  if (!hit || (u.role !== 'admin' && hit['부서'] !== u.dept)) throw new Error('게시판을 찾을 수 없습니다');
  var ch = { '확인시각': o.time, '요일': o.days, '최근일수': o.store };
  sourceHead_();
  if (opt && opt.per !== undefined) ch['건수'] = o.per;
  if (opt && opt.template !== undefined && o.tpl !== String(hit['템플릿'] || '')) {
    ch['템플릿'] = o.tpl;
    var d = readAll_('dept').filter(function (x) { return x['부서'] === hit['부서']; })[0], t = o.tpl || (d && d['기본템플릿']) || APP.DEFAULT_TEMPLATE;
    readAll_('content').forEach(function (c) {
      if (c['수집원'] === id && (c['상태'] === APP.STATUS.WAIT || c['상태'] === APP.STATUS.LIVE) && c['템플릿'] !== t) update_('content', c._row, { '템플릿': t });
    });
  }
  update_('source', hit._row, ch);
  log_('게시판 설정', '', u.name + ' ' + hit['이름'] + ' → ' + o.days + ' ' + o.time + ', ' + o.label, '', '', '변경');
  return apiState(code);
}

/* 게시판 승인(한 번): 지금 승인대기인 이 게시판 글을 송출하고, 앞으로 새 글은 AI·규칙 검사만 거쳐 바로 송출한다.
   on=false 면 다시 글마다 승인으로 (이미 송출 중인 글은 마감까지 그대로) */
function apiBoardAuto(code, id, on) { return locked_(function () { return apiBoardAuto_(code, id, on); }); }
function apiBoardAuto_(code, id, on) {
  var u = auth_(code), hit = null, n = 0, left = 0;
  readAll_('source').forEach(function (s) { if (s.ID === id) hit = s; });
  if (!hit || hit['상태'] !== '사용' || (u.role !== 'admin' && hit['부서'] !== u.dept)) throw new Error('게시판을 찾을 수 없습니다');
  sourceHead_(); contentHead_();
  update_('source', hit._row, { '자동송출': on ? 'Y' : '' });
  if (on) readAll_('content').forEach(function (c) {
    var mine = c['수집원'] === id || (!c['수집원'] && c['부서'] === hit['부서'] && c['출처'] === (hit['방식'] === '로그인' ? '포털 ' : '게시판 ') + hit['이름']);
    if (!mine || c['상태'] !== APP.STATUS.WAIT && c['상태'] !== APP.STATUS.LIVE) return;
    var ch = { '수집원': id };
    if (c['상태'] === APP.STATUS.WAIT) {
      if (risky_(c['확인필요']) || (c['송출종료'] && c['송출종료'] < today_())) { left++; return; }
      var tv = autoTv_(hit['부서'], c['TV'] || hit['TV']);
      if (!tv) { left++; return; }
      ch['상태'] = APP.STATUS.LIVE; ch['승인시각'] = now_(); ch['처리자'] = APP.AUTO_BY; ch['TV'] = tv; n++;
    }
    update_('content', c._row, ch);
  });
  log_('게시판 승인', '', u.name + ' ' + hit['이름'] + (on ? ' 자동 송출 승인 (바로 송출 ' + n + '건, 직접 확인 ' + left + '건)' : ' → 글마다 승인'), '', '', on ? '자동송출' : '변경');
  var st = apiState(code); st.autoCount = n; st.autoLeft = left;
  return st;
}

function apiStopWatch(code, id) { return locked_(function () { return apiStopWatch_(code, id); }); }
function apiStopWatch_(code, id) {
  var u = auth_(code), hit = null;
  readAll_('source').forEach(function (s) { if (s.ID === id) hit = s; });
  if (!hit || (u.role !== 'admin' && hit['부서'] !== u.dept)) throw new Error('게시판을 찾을 수 없습니다');
  update_('source', hit._row, { '상태': '중지' });
  log_('게시판 중지', '', u.name + ' ' + hit['이름'] + ' 자동 확인 중지', '', '', '중지');
  return apiState(code);
}

/* 15분마다 트리거: 게시판마다 정한 요일·시각이 지났고 오늘 아직 안 봤으면 새 글 → 초안 → 승인 요청 메일
   (로그인 게시판은 사무실 PC 수집기 담당) */
function watchBoards(e) {
  internalOnly_(e, 'watchBoards');
  var now = new Date(), dow = +Utilities.formatDate(now, 'Asia/Seoul', 'u'), hm = Utilities.formatDate(now, 'Asia/Seoul', 'HH:mm');
  var today = today_(), due = readAll_('source').filter(function (s) {
    return s['방식'] === '공개' && s['상태'] === '사용' && isDue_(s, now);
  });
  if (!due.length) return;
  var budget = 15, made = [], keys = {}, old = madePosts_(), depts = {}, t0 = Date.now();
  readAll_('dept').forEach(function (d) { depts[d['부서']] = d; });
  due.forEach(function (s) {
    if (Date.now() - t0 > 270000) return;          // 남은 게시판은 15분 뒤 다음 실행에서
    var o = watchOpt_({ time: s['확인시각'], days: s['요일'], recent: s['최근일수'] });
    var seen = parseSeen_(s['본글목록']);
    try {
      var posts = listPosts_(s['주소']), fresh = posts.filter(function (p) { return seen.indexOf(p.url) < 0 && !keys[p.url] && !isMade_(old, p.url, s['등록시각']); });
      var since = addDays_(today, -o.span), n = 0, left = 0, bad = 0;
      fresh.forEach(function (p) {
        if (p.date && p.date < since) { seen.push(p.url); return; }        // 기간 밖 글은 홍보하지 않음
        if (budget <= 0 || Date.now() - t0 > 270000) { left++; return; }  // 다 못 하면 다음에 이어서
        budget--;
        try {
          var page = readLink_(p.url);
          if (page.error) throw new Error(page.error);
          var d = depts[s['부서']] || {};
          made.push(analyze_({ source: '게시판 ' + s['이름'], dept: s['부서'], url: p.url, key: p.url, title: p.title, date: p.date || '',
                               body: page.text, files: page.images || [], imageUrls: page.imageUrls || [], sourceId: s.ID, auto: s['자동송출'] === 'Y', tvs: s['TV'], template: srcTpl_(s, d), openOnly: o.mode === 'open' }));
          keys[p.url] = 1; n++; seen.push(p.url);
        } catch (e) { bad++; retryLater_(seen, p.url); log_('게시판 확인', '', p.url + ' 오류: ' + e, '', '', '실패'); }
      });
      update_('source', s._row, { '본글목록': JSON.stringify(seen.slice(-300)), '마지막확인': left ? String(s['마지막확인'] || '') : now_(),   // 남은 글이 있으면 '오늘 확인'으로 치지 않아 15분 뒤 이어서
                                  '마지막결과': '새 글 ' + fresh.length + '건, 초안 ' + n + '건' + (bad ? ', 읽기 실패 ' + bad + '건' : '') + (left ? ', 다음에 ' + left + '건' : ''), '연속실패': 0 });
    } catch (e) {
      var fails = (+s['연속실패'] || 0) + 1;
      update_('source', s._row, { '마지막확인': now_(), '마지막결과': failText_(e.message || e, fails), '연속실패': fails });
      if (fails === 3) notifyAdmin_('게시판 확인 실패 3회', s['이름'] + ' (' + s['주소'] + ')\n' + e);
    }
  });
  var waits = made.filter(function (c) { return c.status === APP.STATUS.WAIT; });
  if (waits.length) sendApprovalMail_(made);
  if (made.length) log_('게시판 확인', '', '초안 ' + made.length + '건 (승인대기 ' + waits.length + ')', '', '', '정상');
}

/* ================= 템플릿 파일 읽기 (프롬프트 ④) ================= */
var TEMPLATE_PROMPT = [
  '너는 대학 홍보 TV 화면(가로 16:9, 1920×1080) 디자이너다. 올린 그림은 한 부서가 쓰고 싶은 "템플릿"이다.',
  '이 템플릿 위에 [제목·핵심 3줄·기간·장소·QR] 글자 칸과 [행사 포스터 그림] 칸을 얹을 자리를 정해라.',
  '1) kind: 가로 화면이고 로고·띠·테두리·무늬만 있고 내용을 넣을 빈 곳이 있으면 "frame"(그림을 그대로 배경으로 씀).',
  '   이미 다른 내용(글·사진)이 꽉 차 있는 디자인 예시이거나 세로 그림이면 "sample"(배경으로 쓰지 않고 색과 분위기만 따름).',
  '2) text_area / poster_area: 화면 왼쪽 위를 0으로 한 퍼센트 x, y, w, h (0~100).',
  '   frame: 로고·글자·장식과 겹치지 않는 가장 넓은 빈 곳. 두 칸은 서로 겹치지 않게. text_area 는 너비 30% 이상, 높이 55% 이상.',
  '   빈 곳이 하나뿐이면 그곳을 text_area 로 하고 poster_area 는 w=0.',
  '   sample: 그 디자인의 배치를 따르되, 특별한 배치가 없으면 text_area {53,6,44,88}, poster_area {3,6,47,88}.',
  '3) bg_color: 바탕의 주된 색(#RRGGBB). sample 일 때 화면 바탕이 된다.',
  '4) text_color: text_area 바탕 위에서 또렷하게 읽히는 글자색. accent: 디자인의 대표 강조색(분류 띠·점·항목명에 씀).',
  '   accent 는 text_area 바탕과 충분히 대비되게 고른다.',
  '5) base: text_area 바탕이 어두우면 "dark", 밝으면 "light".',
  '6) title_area: 템플릿에 제목을 쓰라고 만든 띠·칸(예: 위쪽 흰 띠)이 따로 있으면 그 칸, 없으면 w=0. title_color: 그 칸 위 제목 글자색.',
  '   title_area 는 로고·배지와 겹치지 않게 하고, text_area 와 겹치지 않게 한다.',
  '7) name: 디자인을 설명하는 10자 이내 한국어 이름. reason: 무엇을 보고 이렇게 정했는지 2문장 이내.'
].join('\n');

var AREA_ = { type: 'OBJECT', properties: { x: { type: 'NUMBER' }, y: { type: 'NUMBER' }, w: { type: 'NUMBER' }, h: { type: 'NUMBER' } }, required: ['x', 'y', 'w', 'h'] };
var TEMPLATE_SCHEMA = {
  type: 'OBJECT',
  properties: { kind: { type: 'STRING', enum: ['frame', 'sample'] }, name: { type: 'STRING' }, base: { type: 'STRING', enum: ['dark', 'light'] },
                bg_color: { type: 'STRING' }, text_color: { type: 'STRING' }, accent: { type: 'STRING' },
                text_area: AREA_, poster_area: AREA_, title_area: AREA_, title_color: { type: 'STRING' }, reason: { type: 'STRING' } },
  required: ['kind', 'name', 'base', 'bg_color', 'text_color', 'accent', 'text_area', 'poster_area', 'title_area', 'title_color', 'reason']
};

/* 그림·PDF·PPT 파일 → 그림 한 장(PDF·PPT 는 첫 장) → AI가 글자·포스터 자리와 색을 정해 템플릿 초안으로 돌려준다(저장은 사람이 확인 후) */
function apiReadTemplate(code, file) {
  var u = auth_(code);
  if (!file || !file.data) throw new Error('템플릿 파일을 골라 주세요');
  var blob = Utilities.newBlob(Utilities.base64Decode(file.data), file.mime, file.name), img = blob;
  if (!/^image\//.test(blob.getContentType())) {
    if (!/pdf|presentation|powerpoint|officedocument/i.test(blob.getContentType() + file.name)) throw new Error('그림(JPG·PNG), PDF, PPT 파일만 읽을 수 있어요');
    img = firstPageImage_(blob);
  }
  var t0 = Date.now();
  var r = gemini_([{ inlineData: { mimeType: img.getContentType(), data: Utilities.base64Encode(img.getBytes()) } }, { text: '이 템플릿을 분석해 줘.' }],
                  { system: TEMPLATE_PROMPT, schema: TEMPLATE_SCHEMA });
  var a = r.json;
  function box(b) {
    if (!b || !(b.w > 0)) return null;
    var x = clamp_(b.x, 0, 95), y = clamp_(b.y, 0, 95);
    return { x: x, y: y, w: clamp_(b.w, 5, 100 - x), h: clamp_(b.h, 5, 100 - y) };
  }
  var hex = function (v, d) { return /^#[0-9a-f]{6}$/i.test(v || '') ? v : d; };
  var out = { name: String(a.name || '내 템플릿').slice(0, 20), kind: a.kind, base: a.base === 'light' ? 'light' : 'navy',
              color: hex(a.text_color, a.base === 'light' ? '#14213d' : '#ffffff'), accent: hex(a.accent, '#ffd54a'),
              bgColor: a.kind === 'sample' ? hex(a.bg_color, '') : '', area: box(a.text_area), posterArea: box(a.poster_area),
              layout: 'custom', reason: a.reason || '', file: null,
              titleArea: box(a.title_area), titleColor: hex(a.title_color, '') };
  if (!out.area) out.area = { x: 53, y: 6, w: 44, h: 88 };
  // 배경은 [저장]을 누를 때만 드라이브에 둔다(apiSaveTemplate). 그림 파일은 화면이 이미 갖고 있고, PDF·PPT 는 첫 장 그림을 돌려준다
  if (a.kind === 'frame' && img !== blob) out.file = { name: 'template.png', mime: img.getContentType(), data: Utilities.base64Encode(img.getBytes()) };
  log_('템플릿 읽기', '', u.name + ' ' + file.name + ' → ' + a.kind + ' / 글자칸 ' + JSON.stringify(out.area), Date.now() - t0, r.tokens, '완료');
  return out;
}

function clamp_(v, lo, hi) { v = +v || 0; return Math.max(lo, Math.min(hi, Math.round(v * 10) / 10)); }

/* PDF·PPT 첫 장을 그림으로: 드라이브에 잠깐 올려 썸네일(가로 1600px)을 받고 지운다 */
function firstPageImage_(blob) {
  var folder = DriveApp.getFolderById(prop_('POSTER_FOLDER_ID')), f = folder.createFile(blob);
  try {
    for (var i = 0; i < 8; i++) {
      Utilities.sleep(i ? 2500 : 1500);
      var res = UrlFetchApp.fetch('https://drive.google.com/thumbnail?id=' + f.getId() + '&sz=w1600',
                                  { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true, followRedirects: true });
      if (res.getResponseCode() === 200 && /^image\//.test(res.getHeaders()['Content-Type'] || res.getBlob().getContentType())) return res.getBlob().setName('template.png');
    }
    throw new Error('파일 첫 장을 그림으로 바꾸지 못했어요. 그림(PNG·JPG)으로 저장해서 올려 주세요.');
  } finally { f.setTrashed(true); }
}


/* ================= 송출 방식 ② PPT 슬라이드 ③ 영상 ================= */

/* PPT(또는 구글 슬라이드 주소) → 장마다 그림으로 저장 → 첫 장을 AI가 읽어 제목·기간을 채운 초안 */
function addSlides_(u, blob, slidesId, text, request) {
  var t0 = Date.now(), made = '';
  if (blob) {
    var f = Drive.Files.create({ name: APP.PREFIX + '변환_' + blob.getName(), mimeType: 'application/vnd.google-apps.presentation',
                                 parents: [prop_('POSTER_FOLDER_ID')] }, blob);
    slidesId = made = f.id;
  }
  try {
    var pres, ids = [];
    if (!blob && u.role !== 'admin') {                // 주소로 받은 슬라이드는 '링크 공개'된 것만 (배포자 계정의 비공개 파일을 읽지 않게)
      var acc = null;
      try { acc = DriveApp.getFileById(slidesId).getSharingAccess(); } catch (e) {}
      if (acc !== DriveApp.Access.ANYONE && acc !== DriveApp.Access.ANYONE_WITH_LINK)
        throw new Error('구글 슬라이드를 열 수 없어요. 공유를 "링크가 있는 모든 사용자 - 뷰어"로 바꾼 뒤 다시 올려 주세요');
    }
    try { pres = Slides.Presentations.get(slidesId, { fields: 'slides.objectId' }); }
    catch (e) {
      if (blob) throw e;
      throw new Error('구글 슬라이드를 열 수 없어요. 공유를 "링크가 있는 모든 사용자 - 뷰어"로 바꾼 뒤 다시 올려 주세요');
    }
    (pres.slides || []).slice(0, 30).forEach(function (sl, i) {
      var th = Slides.Presentations.Pages.getThumbnail(slidesId, sl.objectId,
                 { 'thumbnailProperties.thumbnailSize': 'LARGE', 'thumbnailProperties.mimeType': 'PNG' });
      var img = UrlFetchApp.fetch(th.contentUrl).getBlob().setName('slide' + (i + 1) + '.png');
      ids.push(savePoster_(img, (blob ? blob.getName() : '슬라이드') + '_' + (i + 1)));
    });
  } finally { if (made) DriveApp.getFileById(made).setTrashed(true); }
  if (!ids.length) throw new Error('슬라이드를 읽지 못했어요');
  var first = DriveApp.getFileById(ids[0]).getBlob();
  var card = analyze_({ source: '콘솔 올리기 (PPT ' + ids.length + '장)', dept: u.dept || adminDept_(), by: u.name, files: [first], imageId: ids[0], request: request || '',
                        body: (text || '') + '\n(PPT 슬라이드 ' + ids.length + '장 중 첫 장)', title: blob ? blob.getName().replace(/\.\w+$/, '') : '',
                        tvs: u.defaultTv || '', template: u.defaultTemplate || '' });
  var c = findContent_(card.id);
  var st = c['상태'] === APP.STATUS.SKIP && /개인정보/.test(c['판단이유']) ? c['상태'] : APP.STATUS.WAIT;   // 직접 만든 PPT는 개인정보가 아니면 승인대기로
  update_('content', c._row, { '형식': '슬라이드', '미디어': JSON.stringify({ slides: ids }), '이미지': ids[0], '표시초': 10, '상태': st,
                               '분류': c['분류'] || 'PPT' });
  log_('PPT 변환', card.id, ids.length + '장 → 그림 저장', Date.now() - t0, '', st);
  var steps = card.steps || [];
  card = toCard_(findContent_(card.id)); card.steps = steps.concat([{ name: 'PPT 변환', msg: ids.length + '장을 TV 화면용 그림으로', ms: Date.now() - t0 }]);
  return card;
}

/* TV가 올린 영상을 나눠 받는다(한 번에 4MB). 송출 중인 콘텐츠의 영상만 준다 → { total, mime, data(base64) } */
var VIDEO_PART = 4 * 1024 * 1024;
/* 송출 중인 영상 파일 목록: 영상 한 편을 여러 조각으로 받을 때마다 시트를 읽지 않도록 5분 기억 (시트가 바뀌면 plgen 이 바뀌어 새로 읽는다) */
function liveVideoIds_() {
  var c = CacheService.getScriptCache(), key = ['vids', c.get('plgen') || '0', today_()].join('|'), hit = c.get(key);
  if (hit) return JSON.parse(hit);
  var ids = readAll_('content').filter(function (r) { return r['상태'] === APP.STATUS.LIVE && r['형식'] === '영상'; })
    .map(function (r) { return (parseJson_(r['미디어']) || {}).file; }).filter(Boolean);
  c.put(key, JSON.stringify(ids), 300);
  return ids;
}

function videoPart_(id, n) {
  id = String(id || ''); n = Math.max(0, Math.floor(+n || 0));
  var ok = /^[\w-]{20,}$/.test(id) && liveVideoIds_().indexOf(id) >= 0;
  if (!ok) return { error: '송출 중인 영상이 아닙니다' };
  var res = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + id + '?alt=media', { muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), Range: 'bytes=' + n * VIDEO_PART + '-' + ((n + 1) * VIDEO_PART - 1) } });
  var h = res.getHeaders(), total = +(String(h['Content-Range'] || h['content-range'] || '').split('/')[1] || 0);
  if (res.getResponseCode() !== 206 || !total) return { error: '영상을 읽지 못했습니다 (HTTP ' + res.getResponseCode() + ')' };
  return { total: total, part: VIDEO_PART, mime: h['Content-Type'] || h['content-type'] || 'video/mp4', data: Utilities.base64Encode(res.getContent()) };
}

/* 영상: 유튜브 주소(또는 mp4 주소) → 바로 초안. 제목은 유튜브에서 가져오고, 송출 시간은 영상 길이만큼 */
function addVideo_(u, media, url, text, request) {
  // 추가 요청: '제목: ○○' 이라고 쓰면 그 제목으로. 나머지는 AI가 처리하지 않으니 승인하는 사람이 보게 남긴다
  var title = '', req = String(request || '').trim(), want = (req.match(/제목\s*[:：]\s*([^\n]+)/) || [])[1];
  if (want) text = want.trim().slice(0, 39);
  if (media.youtube) {
    try { title = JSON.parse(UrlFetchApp.fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + media.youtube),
                                               { muteHttpExceptions: true }).getContentText()).title || ''; } catch (e) {}
  }
  var id = 'C' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyMMddHHmmss') + randomCode_(3);
  append_('content', { 'ID': id, '상태': APP.STATUS.WAIT, '출처': '콘솔 올리기 (영상)', '부서': u.dept || adminDept_(), '원문주소': url,
                       '분류': '영상', '제목': (text && text.length < 40 ? text : '') || title || '홍보 영상', '송출시작': today_(),
                       '송출종료': addDays_(today_(), 14), 'TV': u.defaultTv || '', '표시초': 0, '적합': 'Y',
                       '판단이유': '영상은 사람이 올린 홍보물이라 AI 판단 없이 승인대기로', '확인필요': '송출 끝(14일로 임시)' + (req ? ', 추가 요청: ' + req.slice(0, 200) : ''),
                       '등록시각': now_(), '수정횟수': 0, '프롬프트버전': PROMPT_VERSION, '형식': '영상', '미디어': JSON.stringify(media),
                       '템플릿': u.defaultTemplate || '' });
  log_('영상 등록', id, title || url, '', '', '승인대기');
  var card = toCard_(findContent_(id));
  card.steps = [{ name: '읽기', msg: media.youtube ? '유튜브 영상 「' + (title || media.youtube) + '」' : '영상 파일 주소', ms: 0 },
                { name: '초안 저장', msg: '승인대기로 등록 (영상 길이만큼 재생, 소리는 TV 설정에 따름)', ms: 0 }];
  return card;
}
