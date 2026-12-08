"""[대회] CNU IPTV 도우미 — 사무실 PC 포털 게시판 수집기

학교 로그인(SSO+MFA)이 필요한 게시판은 Google 서버(Apps Script)가 열 수 없어서, 사무실 PC가 대신 읽는다.

  1) 웹앱에서 '지금 확인할 로그인 게시판' 목록을 받는다 (?action=sources)
     - 게시판 자동 확인(정한 요일·시각)과, 콘솔 '올리기'에 넣은 로그인 주소(1회 요청)
  2) 운영 중인 IPTV 시스템이 아침에 만든 로그인 세션 파일을 '복사본'으로 읽어 포털에 들어간다.
     원본(iptv-jobs/school_state.json)은 읽기만 하고 절대 쓰지 않는다. 비밀번호는 다루지 않는다.
  3) 게시판 목록이면 줄들을 웹앱에 보내 AI가 게시글을 고르게 하고(프롬프트 ②),
     최근 N일 이내 새 글을 하나씩 열어 본문 글자와 큰 그림(포스터)을 웹앱에 보낸다 → AI 초안 → 승인대기.
     글 하나 주소면 그 글만.
  4) 로그인이 풀려 있으면 '포털 로그인 필요' 알림을 하루 한 번 보낸다.
  5) 로그인 게시판의 업데이트 시간 5분 전에 로그인이 풀려 있으면, 이 PC 화면에 학교 로그인 창을 띄운다.
     사람이 직접 로그인(비밀번호·MFA)하면 그 세션을 이 수집기 전용 파일(state/agent_login.json)에 저장한다.

  실행:  python collect.py            (Windows 작업이 5분마다 실행)
         python collect.py --dry URL  (시험: 웹앱에 초안을 만들지 않고 읽은 내용만 출력)
"""
import base64
import io
import json
import shutil
import sys
import time
from datetime import date, datetime
from pathlib import Path
from urllib.parse import urljoin, urlparse

import requests

HERE = Path(__file__).resolve().parent
CFG = json.loads((HERE / "config.json").read_text(encoding="utf-8"))
API, TOKEN = CFG["api_url"], CFG["token"]
SOURCE_STATE = Path(CFG.get("school_state", str(HERE.parent.parent / "iptv-jobs" / "school_state.json")))
STATE_DIR = HERE / "state"
COPY = STATE_DIR / "school_state_copy.json"
OWN = STATE_DIR / "agent_login.json"          # 로그인 창에서 사람이 로그인한 세션 (수집기 전용)
CAPD = "https://capd.jnu.ac.kr/"
PRELOGIN_MIN = 5
LOG_DIR = HERE / "logs"
LOGIN_URL = "https://portal.jnu.ac.kr/Common/Login/Login.aspx?rdUrl=http://capd.jnu.ac.kr"
MAX_POSTS = 10


class SessionExpired(Exception):
    pass


def log(msg):
    LOG_DIR.mkdir(exist_ok=True)
    line = f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
    print(line, flush=True)
    with open(LOG_DIR / f"collect_{date.today():%Y%m}.log", "a", encoding="utf-8") as f:
        f.write(line + "\n")


def first_line(e):
    """Playwright 오류 전문(Call log)에는 로그인 쿠키가 들어 있어 첫 줄만 남긴다."""
    s = str(e)
    return (s.splitlines()[0][:150] if s else type(e).__name__)


# ---------------- 웹앱과 주고받기 ----------------
def api_get(**params):
    r = requests.get(API, params=dict(params, token=TOKEN), timeout=120)
    r.raise_for_status()
    return r.json()


def api_post(body):
    r = requests.post(API, data=json.dumps(dict(body, token=TOKEN)), headers={"Content-Type": "text/plain"}, timeout=330)
    r.raise_for_status()
    d = r.json()
    if isinstance(d, dict) and d.get("error"):
        raise RuntimeError(d["error"])
    return d


# ---------------- 페이지에서 뽑기 ----------------
ROWS_JS = """() => {
  const out = [];
  const skip = el => el.closest('nav, header, footer, #header, #footer, .gnb, .lnb, .paging, .pagination');
  for (const el of document.querySelectorAll('tr, li')) {
    if (skip(el)) continue;
    const a = el.querySelector('a[href], [onclick]');
    if (!a) continue;
    if (el.querySelector('tr, li')) continue;              // 가장 안쪽 줄만
    const text = el.innerText.replace(/\\s+/g, ' ').trim();
    if (text.length < 8) continue;
    const href = a.getAttribute('href') || '';
    out.push({ text: text.slice(0, 160), href: /^https?:|^\\//.test(href) ? a.href : '', i: out.length });
  }
  return out.slice(0, 90);
}"""

ROW_CLICK_JS = """(i) => {
  let n = 0;
  const skip = el => el.closest('nav, header, footer, #header, #footer, .gnb, .lnb, .paging, .pagination');
  for (const el of document.querySelectorAll('tr, li')) {
    if (skip(el)) continue;
    const a = el.querySelector('a[href], [onclick]');
    if (!a || el.querySelector('tr, li')) continue;
    if (el.innerText.replace(/\\s+/g, ' ').trim().length < 8) continue;
    if (n++ === i) { a.click(); return true; }
  }
  return false;
}"""

POST_JS = """() => {
  const pick = ['#boardContent', '.view_content', '.board_view', '.bbs_view', '.view-con', 'article', '#content', 'main'];
  let c = null;
  for (const s of pick) { const e = document.querySelector(s); if (e && e.innerText.trim().length > 20) { c = e; break; } }
  if (!c) c = document.body;
  const imgs = [...c.querySelectorAll('img')].map(i => ({ src: i.currentSrc || i.src, a: (i.naturalWidth || 0) * (i.naturalHeight || 0),
                                                          w: i.naturalWidth || 0, h: i.naturalHeight || 0 }))
    .filter(i => i.src && i.w >= 300 && i.h >= 200).sort((x, y) => y.a - x.a).slice(0, 3).map(i => i.src);
  const h = document.querySelector('.view_title, .board_title, .subject, h3, h2, h1');
  return { title: h ? h.innerText.trim().slice(0, 120) : document.title, text: c.innerText.slice(0, 6000), imgs };
}"""


def logged_in(page):
    host = urlparse(page.url).netloc
    if "sso" in host or "/login" in page.url.lower():
        return False
    if "capd.jnu.ac.kr" in host:
        return "로그아웃" in page.content()            # 로그인된 화면에만 상단 '로그아웃'이 있다
    return True


def open_url(page, url):
    """주소를 연다. 취업포털 세션만 끊겼으면 포털 로그인 주소를 한 번 거쳐 SSO로 다시 들어간다(비밀번호 입력 없음)."""
    u = urlparse(url)
    page.goto(url, referer=f"{u.scheme}://{u.netloc}/", wait_until="load", timeout=60000)
    if logged_in(page):
        return
    page.goto(LOGIN_URL, wait_until="domcontentloaded", timeout=60000)
    try:
        page.wait_for_url(f"{u.scheme}://{u.netloc}/**", timeout=30000)
    except Exception:  # noqa: BLE001 - 통합인증 로그인 화면에 멈춤 = 비밀번호 필요
        pass
    page.goto(url, referer=f"{u.scheme}://{u.netloc}/", wait_until="load", timeout=60000)
    if not logged_in(page):
        raise SessionExpired("포털 로그인이 풀려 있습니다")


def grab_image(ctx, src, referer):
    """그림을 브라우저로 직접 받아(학교 인증서 체인 문제 회피) 1600px 이하 JPEG(base64)로."""
    from PIL import Image
    p = ctx.new_page()
    try:
        resp = p.goto(src, referer=referer, wait_until="load", timeout=60000)
        if resp is None or not resp.ok:
            return None
        img = Image.open(io.BytesIO(resp.body()))
        if img.mode in ("RGBA", "LA", "P"):
            img = img.convert("RGBA")
            bg = Image.new("RGB", img.size, (255, 255, 255))
            bg.paste(img, mask=img.split()[-1])
            img = bg
        else:
            img = img.convert("RGB")
        img.thumbnail((1600, 1600))
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=85, optimize=True)
        return {"mime": "image/jpeg", "data": base64.b64encode(buf.getvalue()).decode()}
    except Exception as e:  # noqa: BLE001
        log(f"  그림 실패: {first_line(e)}")
        return None
    finally:
        p.close()


def read_post(ctx, page, title=""):
    d = page.evaluate(POST_JS)
    images = [x for x in (grab_image(ctx, s, page.url) for s in d["imgs"]) if x]
    return {"url": page.url, "key": page.url, "title": title or d["title"], "body": d["text"], "images": images}


def is_post_url(url):
    q = url.lower()
    return "mode=view" in q or "seq=" in q or "/view" in q or "read" in q


# ---------------- 게시판 한 곳 ----------------
def process(ctx, page, s, dry=False):
    url, seen = s["url"], set(s.get("seen") or [])
    since = s.get("since") or ""
    open_url(page, url)
    posts = []                                   # [(제목, 게시일, 글 읽기 함수)]
    if is_post_url(url):
        mode = "글 하나"
        posts.append(read_post(ctx, page))
        marked = [page.url]
    else:
        rows = page.evaluate(ROWS_JS)
        picks = api_post({"action": "pick", "url": url, "rows": [{"text": r["text"]} for r in rows]})["posts"] if rows else []
        if len(picks) < 2:
            mode = "글 하나"
            posts.append(read_post(ctx, page))
            marked = [page.url]
        else:
            mode = f"게시판 (글 {len(picks)}개)"
            marked = []
            todo = [p for p in picks if not (p["date"] and since and p["date"] < since)]
            old = len(picks) - len(todo)
            for p in todo:
                if len(posts) >= MAX_POSTS:
                    break
                r = rows[p["n"]]
                if r["href"] and r["href"] in seen:
                    continue
                try:
                    if r["href"]:
                        open_url(page, r["href"])
                    else:                                    # 자바스크립트 링크: 목록에서 그 줄을 눌러 연다
                        open_url(page, url)
                        with page.expect_navigation(wait_until="load", timeout=60000):
                            page.evaluate(ROW_CLICK_JS, p["n"])
                        if not logged_in(page):
                            raise SessionExpired("글을 여는 중 로그인이 풀렸습니다")
                    if page.url in seen:
                        continue
                    it = read_post(ctx, page, p["title"])
                    it["posted"] = p["date"]
                    posts.append(it)
                    marked.append(page.url)
                except SessionExpired:
                    raise
                except Exception as e:  # noqa: BLE001 - 글 하나 실패해도 나머지는 계속
                    log(f"  글 열기 실패 [{p['title'][:20]}]: {first_line(e)}")
            if old:
                mode += f", 기간 밖 {old}개 제외"

    made = 0
    for it in posts:
        it.update({"board": s.get("name", ""), "dept": s.get("dept") or "진로취업", "tvs": s.get("tvs") or ""})
        if dry:
            log(f"  [시험] {it['title'][:40]} | 본문 {len(it['body'])}자 | 그림 {len(it['images'])}장 | {it['url']}")
            continue
        try:
            res = api_post({"items": [it]})
            made += res.get("created", 0)
        except Exception as e:  # noqa: BLE001
            log(f"  보내기 실패 [{it['title'][:20]}]: {first_line(e)}")
            marked = [m for m in marked if m != it["url"]]     # 다음에 다시 시도
    result = f"{mode} → 새 글 {len(posts)}건, 초안 {made}건"
    if not dry:
        api_post({"action": "done", "id": s["id"], "seen": marked, "result": result})
    return result


def alert_login_once():
    flag = STATE_DIR / f"login_alert_{date.today():%Y%m%d}.flag"
    if flag.exists():
        return
    flag.touch()
    try:
        api_post({"action": "status", "ok": False,
                  "message": "포털 로그인이 풀려 로그인 게시판을 읽지 못했습니다. 사무실 PC 바탕화면의 '학교 로그인 (IPTV)'을 실행해 주세요."})
    except Exception as e:  # noqa: BLE001
        log(f"알림 실패: {first_line(e)}")


def use_state():
    """쓸 로그인 세션을 복사본으로 준비한다. 수집기 전용 세션이 운영 세션보다 새것이면 그걸 쓴다. 원본은 읽기만."""
    STATE_DIR.mkdir(exist_ok=True)
    own_new = OWN.exists() and (not SOURCE_STATE.exists() or OWN.stat().st_mtime > SOURCE_STATE.stat().st_mtime)
    if own_new:
        shutil.copyfile(OWN, COPY)
    elif SOURCE_STATE.exists():
        shutil.copyfile(SOURCE_STATE, COPY)
    else:
        return None
    return "own" if own_new else "ops"


def prelogin(sources):
    """업데이트 시간 5분 전: 로그인이 풀려 있으면 화면에 학교 로그인 창을 띄우고 사람이 로그인할 때까지 기다린다."""
    now = datetime.now()
    soon = []
    for s in sources:
        if s.get("once") or not s.get("time"):
            continue
        if s.get("days") == "평일" and now.weekday() >= 5:
            continue
        hh, mm = (int(x) for x in s["time"].split(":")[:2])
        at = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
        if 0 < (at - now).total_seconds() <= (PRELOGIN_MIN + 1) * 60:
            soon.append(s["time"])
    if not soon:
        return
    STATE_DIR.mkdir(exist_ok=True)
    flag = STATE_DIR / f"prelogin_{date.today():%Y%m%d}_{min(soon).replace(':', '')}.flag"
    if flag.exists():
        return
    flag.touch()
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        has = use_state()
        if has:                                      # 1) 창 없이 먼저 확인
            b = p.chromium.launch(headless=True)
            try:
                c = b.new_context(storage_state=str(COPY), locale="ko-KR")
                pg = c.new_page()
                try:
                    open_url(pg, CAPD)
                    log(f"로그인 확인({min(soon)} 업데이트 전): 이미 로그인됨")
                    return
                except SessionExpired:
                    pass
                except Exception as e:  # noqa: BLE001
                    log(f"로그인 확인 실패: {first_line(e)}")
            finally:
                b.close()
        log(f"로그인 창을 띄웁니다 ({min(soon)} 업데이트 {PRELOGIN_MIN}분 전)")
        b = p.chromium.launch(headless=False, args=["--start-maximized"])   # 2) 화면에 로그인 창
        try:
            c = b.new_context(storage_state=str(COPY) if has else None, locale="ko-KR", no_viewport=True)
            pg = c.new_page()
            pg.goto(LOGIN_URL, wait_until="domcontentloaded", timeout=60000)
            pg.bring_to_front()
            end = time.time() + 10 * 60
            while time.time() < end:
                try:
                    if "capd.jnu.ac.kr" in pg.url and logged_in(pg):
                        c.storage_state(path=str(OWN))   # 수집기 전용 파일에만 저장
                        log("학교 로그인 완료 → 수집기 세션 저장")
                        return
                except Exception:  # noqa: BLE001 - 페이지 이동 중
                    pass
                pg.wait_for_timeout(3000)
            log("10분 안에 로그인하지 않아 창을 닫습니다")
        finally:
            b.close()


def main():
    dry = "--dry" in sys.argv
    if dry:
        url = sys.argv[sys.argv.index("--dry") + 1]
        sources = [{"id": "DRY", "name": "시험", "url": url, "due": True, "since": "", "seen": []}]
    else:
        allsrc = api_get(action="sources").get("sources", [])
        try:
            prelogin(allsrc)
        except Exception as e:  # noqa: BLE001
            log(f"로그인 창 오류: {first_line(e)}")
        sources = [s for s in allsrc if s.get("due")]
        if not sources:
            return
    log(f"확인할 곳 {len(sources)}개")
    which = use_state()                          # 원본은 읽기만 한다
    if not which:
        log("로그인 세션 파일이 없습니다 (아침 '학교 로그인 (IPTV)' 필요)")
        if not dry:
            alert_login_once()
        return

    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(storage_state=str(COPY), locale="ko-KR", viewport={"width": 1400, "height": 1000})
        page = ctx.new_page()
        page.on("dialog", lambda d: d.dismiss())
        try:
            for s in sources:
                t0 = time.time()
                try:
                    log(f"- {s['name']} : {s['url']}")
                    log(f"  {process(ctx, page, s, dry)} ({time.time() - t0:.0f}초)")
                except SessionExpired as e:
                    log(f"  {e}")
                    if not dry:                      # 요청은 그대로 두고 로그인 뒤 다음 실행에서 이어서
                        alert_login_once()
                    break
                except Exception as e:  # noqa: BLE001
                    log(f"  실패: {first_line(e)}")
                    if not dry:
                        try:
                            api_post({"action": "done", "id": s["id"], "seen": [], "result": "실패: " + first_line(e), "fail": True})
                        except Exception:  # noqa: BLE001
                            pass
            ctx.storage_state(path=str(COPY))    # 갱신된 쿠키는 복사본에만
            if which == "own":
                ctx.storage_state(path=str(OWN))
        finally:
            browser.close()


if __name__ == "__main__":
    main()
