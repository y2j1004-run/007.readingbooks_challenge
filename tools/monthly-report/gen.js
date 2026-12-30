// 월간 결산 A4 이미지: 1장 요약 + 참여자별 도서별 소감
// 사용법: node gen.js [YYYY-MM] [출력폴더]
//   YYYY-MM 생략 시 지난달(한국 시간 기준). 기록은 실행할 때 Firestore 에서 읽어 옵니다(저장소에 저장하지 않음).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const FREE_MISSES = 3; // 한 달 미인증 3회까지 면제, 4회째부터 1회 1,000원
const PROJECT = 'reading1004', API_KEY = 'AIzaSyA4fiqA19GZjNOBac1j65hSpTrhc4nAq7c';
const FONTS = path.join(__dirname, 'node_modules/@fontsource');
const kst = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // 한국 날짜
const TODAY = kst;
const YM = process.argv[2] || (() => { const [y, m] = kst.split('-').map(Number); const d = new Date(Date.UTC(y, m - 2, 1)); return d.toISOString().slice(0, 7); })();
const OUT = path.resolve(process.argv[3] || `reading-${YM}`);

function conv(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return +v.integerValue;
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, conv(x)]));
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(conv);
  return v;
}
const raw = JSON.parse(execFileSync('curl', ['-sf', '--max-time', '30', `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/members?pageSize=300&key=${API_KEY}`], { encoding: 'utf8' }));
const M = Object.fromEntries((raw.documents || []).map((d) => [d.name.split('/').pop(), conv({ mapValue: { fields: d.fields } })]));

const pad = (n) => String(n).padStart(2, '0');
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const [Y, MO] = YM.split('-').map(Number);
const N = new Date(Y, MO, 0).getDate();
const dow = (d) => new Date(Y, MO - 1, d).getDay();
const lastSat = (() => { for (let d = N; d > 0; d--) if (dow(d) === 6) return d; })();
const booksOf = (r) => (Array.isArray(r.books) && r.books.length ? r.books : [{ title: r.book || '', totalPages: +r.totalPages || 0, finished: !!r.finished }]);
const entryBook = (e) => (Number.isInteger(e?.book) ? e.book : 0);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = (n) => n.toLocaleString('ko-KR') + '원';

function stats(r) {
  const tym = TODAY.slice(0, 7), tday = +TODAY.slice(8);
  const start = r.startDate && r.startDate.slice(0, 7) === YM ? +r.startDate.slice(8) : 1;
  const judgedEnd = YM < tym ? N : tday - 1;
  const books = booksOf(r), days = r.days || {};
  let finDay = 0;
  for (const b of books) if (b.finished && String(b.finishedDate || '').slice(0, 7) === YM) { const d = +b.finishedDate.slice(8); if (!finDay || d < finDay) finDay = d; }
  const reqEnd = finDay ? Math.min(judgedEnd, finDay) : judgedEnd;
  const missed = [];
  for (let d = start; d <= reqEnd; d++) if (!days[pad(d)]?.done) missed.push(d);
  const done = Object.values(days).filter((e) => e && e.done).length;
  const monthOver = YM < tym;
  const bookFine = monthOver && !books.some((b) => b.finished) ? 5000 : 0;
  const cells = [];
  for (let d = 1; d <= N; d++) {
    const e = days[pad(d)];
    cells.push(e?.done ? 'done' : e ? 'part' : d < start ? 'pre' : finDay && d > finDay ? 'exempt' : d <= judgedEnd ? 'miss' : 'future');
  }
  return { start, finDay, missed, done, fine: Math.max(0, missed.length - FREE_MISSES) * 1000 + bookFine, books, cells, finished: books.filter((b) => b.finished).length };
}

const people = Object.entries(M)
  .filter(([, m]) => m.months?.[YM])
  .map(([id, m]) => ({ id, name: m.nickname, r: m.months[YM], st: stats(m.months[YM]) }))
  .sort((a, b) => b.st.finished - a.st.finished || b.st.done - a.st.done || a.name.localeCompare(b.name, 'ko'));

const totalFine = people.reduce((s, p) => s + p.st.fine, 0);
const totalFinished = people.reduce((s, p) => s + p.st.finished, 0);
const avgDone = (people.reduce((s, p) => s + p.st.done, 0) / people.length).toFixed(1);
const noteCount = people.reduce((s, p) => s + Object.values(p.r.days || {}).filter((e) => e?.note?.trim()).length, 0);

const fontCss = ['ibm-plex-sans-kr/400.css', 'ibm-plex-sans-kr/500.css', 'ibm-plex-sans-kr/600.css', 'ibm-plex-sans-kr/700.css', 'gowun-batang/700.css', 'ibm-plex-mono/500.css']
  .map((f) => `<link rel="stylesheet" href="file://${FONTS}/${f}">`).join('');

const CSS = `
:root { --paper:#FBFCFA; --ink:#1B2420; --muted:#5E6B65; --line:#D9DFDA; --soft:#EEF2EF; --accent:#1D6A54; --accent-soft:#DDEDE5; --mark:#F3D458; --warn:#B0502A; --warn-soft:#F6E2D8; --part:#B9801A; --part-soft:#F7EBCF;
  --display:"Gowun Batang", serif; --body:"IBM Plex Sans KR", sans-serif; --mono:"IBM Plex Mono", "IBM Plex Sans KR", monospace; }
* { box-sizing: border-box; }
body { margin:0; background:#C9CFCB; font-family:var(--body); color:var(--ink); }
.page { width:794px; height:1123px; background:var(--paper); margin:0 0 24px; position:relative; overflow:hidden; display:flex; flex-direction:column; padding:44px 52px 34px 60px; }
.page::before { content:""; position:absolute; left:0; top:0; bottom:0; width:10px; background:var(--accent); }
.content { flex:1; min-height:0; overflow:hidden; display:flex; flex-direction:column; gap:12px; }
.foot { display:flex; justify-content:space-between; font-size:10.5px; color:var(--muted); padding-top:12px; border-top:1px solid var(--line); margin-top:10px; letter-spacing:.02em; }
.eyebrow { font-size:11px; font-weight:600; letter-spacing:.14em; color:var(--accent); }
h1 { font-family:var(--display); font-size:31px; line-height:1.2; margin:4px 0 0; letter-spacing:-.01em; }
h2 { font-family:var(--display); font-size:19px; margin:0; }
.sub { color:var(--muted); font-size:13px; margin-top:6px; }
.num { font-family:var(--mono); font-variant-numeric:tabular-nums; }
.kpis { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin:6px 0 0; }
.kpi { background:#fff; border:1px solid var(--line); border-radius:10px; padding:9px 14px; }
.kpi b { display:block; font-family:var(--mono); font-size:21px; font-weight:600; margin-top:2px; }
.kpi span { font-size:11.5px; color:var(--muted); }
.kpi.fund b { color:var(--warn); }
table.sum { width:100%; border-collapse:collapse; font-size:12.5px; }
.sum th { text-align:left; font-size:11px; color:var(--muted); font-weight:600; padding:6px 6px; border-bottom:1.5px solid var(--ink); white-space:nowrap; }
.sum td { padding:5px 6px; border-bottom:1px solid var(--line); vertical-align:top; }
.sum td.r, .sum th.r { text-align:right; white-space:nowrap; }
.sum .nm { font-weight:700; white-space:nowrap; }
.blist { display:grid; gap:2px; }
.blist div { line-height:1.35; }
.ok { color:var(--accent); font-weight:600; }
.pill { display:inline-block; font-size:10.5px; font-weight:600; padding:0 7px; border-radius:99px; line-height:18px; }
.pill.ok { background:var(--accent-soft); color:var(--accent); }
.pill.wait { background:var(--part-soft); color:var(--part); }
.fine { color:var(--warn); font-weight:600; }
.grid { border-collapse:separate; border-spacing:2px; font-size:9.5px; }
.grid th { font-family:var(--mono); font-weight:500; color:var(--muted); width:15px; text-align:center; font-size:8.5px; }
.grid th.sat { color:var(--accent); } .grid th.sun { color:var(--warn); }
.grid th.meet { background:var(--mark); color:#3A3000; border-radius:4px 4px 0 0; }
.grid td.n { font-size:11px; font-weight:600; padding-right:6px; white-space:nowrap; text-align:right; }
.c { width:15px; height:13px; border-radius:3px; }
.c.done { background:var(--accent); } .c.part { background:var(--part-soft); box-shadow:inset 0 0 0 1.2px var(--part); }
.c.miss { background:var(--warn-soft); box-shadow:inset 0 0 0 1.2px var(--warn); }
.c.exempt { background:repeating-linear-gradient(135deg, var(--accent-soft) 0 3px, transparent 3px 6px); }
.c.pre, .c.future { background:var(--soft); }
.legend { display:flex; gap:14px; font-size:10.5px; color:var(--muted); align-items:center; flex-wrap:wrap; }
.legend span { display:inline-flex; align-items:center; gap:5px; }
.legend .c { width:12px; height:11px; display:inline-block; }
.rules { font-size:11px; color:var(--muted); line-height:1.6; background:var(--soft); border-radius:8px; padding:10px 14px; }
.sec { display:flex; align-items:baseline; justify-content:space-between; margin-top:4px; }
.sec small { color:var(--muted); font-size:11px; }
/* person pages */
.phead { display:flex; justify-content:space-between; align-items:flex-end; gap:16px; padding-bottom:12px; border-bottom:1.5px solid var(--ink); }
.phead h1 { font-size:32px; }
.chips { display:flex; gap:6px; flex-wrap:wrap; justify-content:flex-end; }
.chip { font-size:11.5px; padding:4px 10px; border-radius:99px; background:#fff; border:1px solid var(--line); white-space:nowrap; }
.chip b { font-family:var(--mono); font-weight:600; }
.chip.f b { color:var(--warn); }
.cont { font-size:12px; color:var(--muted); padding-bottom:8px; border-bottom:1px solid var(--line); }
.book { margin-top:8px; padding:12px 14px; background:#fff; border:1px solid var(--line); border-left:4px solid var(--accent); border-radius:8px; display:grid; gap:6px; }
.book .t { display:flex; justify-content:space-between; gap:10px; align-items:baseline; }
.book .t b { font-family:var(--display); font-size:18px; }
.book .meta { font-size:11.5px; color:var(--muted); }
.bar { height:5px; background:var(--soft); border-radius:99px; overflow:hidden; } .bar i { display:block; height:100%; background:var(--accent); }
.entry { display:grid; grid-template-columns:96px 1fr; gap:12px; padding:2px 2px 9px 4px; border-bottom:1px dashed var(--line); }
.entry .d { font-family:var(--mono); font-size:11.5px; line-height:1.5; }
.entry .d small { display:block; color:var(--muted); font-size:10.5px; }
.entry .tx { font-size:12.5px; line-height:1.62; white-space:pre-wrap; overflow-wrap:anywhere; word-break:keep-all; }
.empty { font-size:12px; color:var(--muted); padding:4px; }
`;

function summaryPage() {
  const rows = people.map((p) => {
    const bl = p.st.books.map((b) => `<div>${b.finished ? '<span class="ok">✓</span> ' : '<span style="color:var(--muted)">·</span> '}${esc(b.title || '(제목 없음)')}${b.finished && b.finishedDate ? ` <span class="num" style="color:var(--muted);font-size:11px">${+b.finishedDate.slice(5, 7)}/${+b.finishedDate.slice(8)}</span>` : ''}</div>`).join('');
    return `<tr><td class="nm">${esc(p.name)}</td><td><div class="blist">${bl}</div></td><td class="r num">${p.st.finished}권</td><td class="r num">${p.st.done}일</td><td class="r num">${p.st.missed.length ? p.st.missed.map((d) => d).join(', ') : '–'}</td><td class="r num ${p.st.fine ? 'fine' : ''}">${won(p.st.fine)}</td></tr>`;
  }).join('');
  let head = '<tr><th></th>';
  for (let d = 1; d <= N; d++) head += `<th class="${dow(d) === 6 ? 'sat' : dow(d) === 0 ? 'sun' : ''} ${d === lastSat ? 'meet' : ''}">${d}</th>`;
  head += '</tr>';
  const grid = people.map((p) => `<tr><td class="n">${esc(p.name)}</td>${p.st.cells.map((c) => `<td><div class="c ${c}"></div></td>`).join('')}</tr>`).join('');
  return `<section class="page" data-kind="summary"><div class="content">
    <div><div class="eyebrow">READING CHALLENGE · MONTHLY REPORT</div>
    <h1>한 달 한 권 챌린지 · ${Y}년 ${MO}월 결산</h1>
    <div class="sub">${MO}월 1일 ~ ${YM < TODAY.slice(0, 7) ? N : +TODAY.slice(8) - 1}일 기록 기준${YM < TODAY.slice(0, 7) ? ' (최종)' : ''} · 마지막주 모임 ${MO}월 ${lastSat}일(토) 달리기 후 커피</div></div>
    <div class="kpis">
      <div class="kpi"><span>참여</span><b>${people.length}명</b></div>
      <div class="kpi"><span>완독 합계</span><b>${totalFinished}권</b></div>
      <div class="kpi"><span>평균 인증</span><b>${avgDone}일</b></div>
      <div class="kpi fund"><span>발전기금 합계</span><b>${won(totalFine)}</b></div>
    </div>
    <div class="sec"><h2>참여자별 현황</h2><small>완독 많은 순 · ✓ 완독(완독일)</small></div>
    <table class="sum"><thead><tr><th>이름</th><th>이달 읽은 책</th><th class="r">완독</th><th class="r">인증</th><th class="r">미인증일</th><th class="r">발전기금</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="sec"><h2>날짜별 인증</h2><small>노란 칸: 마지막주 모임</small></div>
    <table class="grid"><thead>${head}</thead><tbody>${grid}</tbody></table>
    <div class="legend"><span><i class="c done"></i>달성</span><span><i class="c part"></i>기록했지만 미달성</span><span><i class="c miss"></i>미인증</span><span><i class="c exempt"></i>완독 후 면제</span><span><i class="c pre"></i>참여 전 · 남은 날</span></div>
    <div class="rules">규칙 · 매일 10쪽 이상 인증 · 미인증 월 3회까지 면제, 4회째부터 1회 1,000원 · 한 달 책 미완독 5,000원 · 첫 완독 다음 날부터 월말까지 면제 · 이달 소감 ${noteCount}개</div>
  </div><div class="foot"><span>한 달 한 권 챌린지</span><span>${Y}.${pad(MO)} 결산 · 요약</span></div></section>`;
}

function personBlocks(p) {
  const days = p.r.days || {};
  const blocks = [];
  p.st.books.forEach((b, i) => {
    const ents = Object.keys(days).sort().map((k) => ({ d: +k, e: days[k] })).filter((x) => x.e && entryBook(x.e) === i);
    const notes = ents.filter((x) => x.e.note && x.e.note.trim());
    const tp = +b.totalPages || 0, mt = Math.max(0, ...ents.map((x) => +x.e.to || 0));
    const pct = b.finished ? 100 : tp ? Math.min(100, Math.round((mt / tp) * 100)) : 0;
    const pagesRead = ents.reduce((s, x) => s + (+x.e.pages || 0), 0);
    blocks.push({ keep: true, html: `<div class="book"><div class="t"><b>${esc(b.title || '(제목 없음)')}</b>${b.finished ? `<span class="pill ok">완독${b.finishedDate ? ` ${+b.finishedDate.slice(5, 7)}/${+b.finishedDate.slice(8)}` : ''}</span>` : '<span class="pill wait">읽는 중</span>'}</div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="meta num">${tp ? `p.${mt} / ${tp}` : '총 페이지 미입력'} · 인증 ${ents.length}일 · 기록 ${pagesRead}쪽 · 소감 ${notes.length}개</div></div>` });
    if (!notes.length) blocks.push({ html: `<div class="empty">남긴 소감이 없어요.</div>` });
    for (const { d, e } of notes) {
      blocks.push({ html: `<div class="entry"><div class="d">${MO}/${d} (${DOW[dow(d)]})<small>${e.from != null || e.to != null ? `p.${e.from ?? '?'}–${e.to ?? '?'}<br>` : ''}${e.pages ? `${e.pages}쪽` : ''}</small></div><div class="tx">${esc(e.note.trim())}</div></div>` });
    }
  });
  return blocks;
}

function personHeader(p) {
  return `<div class="phead"><div><div class="eyebrow">${Y}년 ${MO}월 독서 노트</div><h1>${esc(p.name)}</h1></div>
    <div class="chips"><span class="chip">완독 <b>${p.st.finished}권</b></span><span class="chip">인증 <b>${p.st.done}일</b></span><span class="chip f">발전기금 <b>${won(p.st.fine)}</b></span></div></div>`;
}

const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8">${fontCss}<style>${CSS}</style></head><body><div id="root">${summaryPage()}</div></body></html>`;

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 3 });
  const htmlPath = path.join(OUT, '.report.html');
  fs.writeFileSync(htmlPath, html);
  await page.goto('file://' + htmlPath);
  await page.evaluate(() => document.fonts.ready);
  // 요약 장이 넘치면 표를 조금씩 줄여 한 장에 맞춤
  await page.evaluate(() => {
    const c = document.querySelector('section[data-kind=summary] .content'), t = c.querySelector('table.sum');
    for (let z = 1; c.scrollHeight > c.clientHeight + 1 && z > 0.7; z -= 0.03) t.style.zoom = z.toFixed(2);
  });
  // 참여자별 페이지: 넘치면 다음 장으로
  const plan = people.map((p) => ({ name: p.name, header: personHeader(p), blocks: personBlocks(p), foot: `한 달 한 권 챌린지 · ${Y}.${pad(MO)}` }));
  await page.evaluate((plan) => {
    const root = document.getElementById('root');
    for (const p of plan) {
      const pages = [];
      const newPage = (cont) => {
        const s = document.createElement('section');
        s.className = 'page'; s.dataset.kind = 'person'; s.dataset.name = p.name;
        s.innerHTML = `<div class="content">${cont ? `<div class="cont">${p.name} · 이어서</div>` : p.header}</div><div class="foot"><span>${p.foot}</span><span class="pg"></span></div>`;
        root.appendChild(s); pages.push(s); return s.querySelector('.content');
      };
      let c = newPage(false);
      const over = (el) => el.scrollHeight > el.clientHeight + 1;
      p.blocks.forEach((b, i) => {
        const t = document.createElement('template'); t.innerHTML = b.html.trim();
        const node = t.content.firstChild; c.appendChild(node);
        if (over(c)) {
          node.remove();
          const prev = c.lastElementChild;
          const carry = prev && prev.dataset.keep === '1' ? prev : null;
          if (carry) carry.remove();
          c = newPage(true);
          if (carry) c.appendChild(carry);
          c.appendChild(node);
        }
        if (b.keep) node.dataset.keep = '1';
      });
      pages.forEach((s, i) => (s.querySelector('.pg').textContent = `${p.name} · ${i + 1} / ${pages.length}`));
    }
  }, plan);
  await page.evaluate(() => document.fonts.ready);
  const sections = await page.$$('section.page');
  const counter = {};
  let idx = 0, files = [];
  for (const s of sections) {
    const kind = await s.getAttribute('data-kind');
    let name;
    if (kind === 'summary') name = `00_${MO}월_요약.png`;
    else {
      const nm = await s.getAttribute('data-name');
      if (!(nm in counter)) { counter[nm] = 0; idx++; }
      counter[nm]++;
      name = `${pad(idx)}_${nm}_${counter[nm]}.png`;
    }
    await s.screenshot({ path: path.join(OUT, name) });
    files.push(name);
  }
  // 넘침 점검
  const overflow = await page.$$eval('.content', (cs) => cs.map((c, i) => (c.scrollHeight > c.clientHeight + 1 ? i : -1)).filter((i) => i >= 0));
  console.log('overflowing pages:', overflow);
  console.log(files.join('\n'));
  fs.rmSync(htmlPath, { force: true });
  await browser.close();
})();
