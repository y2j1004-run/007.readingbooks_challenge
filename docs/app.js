import { firebaseConfig } from "./firebase-config.js";
const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
let collection, doc, onSnapshot, setDoc, writeBatch; // filled in at boot

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const ymOf = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1);
const todayStr = () => { const d = new Date(); return ymOf(d) + "-" + pad(d.getDate()); };
const daysIn = (ym) => { const [y, m] = ym.split("-").map(Number); return new Date(y, m, 0).getDate(); };
const dowOf = (ym, d) => { const [y, m] = ym.split("-").map(Number); return new Date(y, m - 1, d).getDay(); };
const lastSat = (ym) => { for (let d = daysIn(ym); d > 0; d--) if (dowOf(ym, d) === 6) return d; };
const shiftYm = (ym, k) => { const [y, m] = ym.split("-").map(Number); return ymOf(new Date(y, m - 1 + k, 1)); };
const won = (n) => n.toLocaleString("ko-KR") + "원";
const mLabel = (ym) => { const [y, m] = ym.split("-"); return y + "." + m; };
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};

const S = { ym: ymOf(new Date()), members: {}, myId: store.get("rc_mid"), uid: null, db: null, ready: false, selDay: null, detail: null, editingName: false, setupMissing: false, error: "" };

function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2400); }
function monthRec(uid, ym) { return S.members[uid]?.months?.[ym] || null; }
// 한 달에 여러 권: months[ym].books = [{title,totalPages,finished}] (예전 단일 book 필드도 읽음)
function booksOf(rec) {
  if (!rec) return [];
  if (Array.isArray(rec.books) && rec.books.length) return rec.books;
  return [{ title: rec.book || "", totalPages: +rec.totalPages || 0, finished: !!rec.finished }];
}
const entryBook = (e) => (Number.isInteger(e?.book) ? e.book : 0);
function bookProgress(rec, i) {
  let maxTo = 0;
  for (const k in rec?.days || {}) { const e = rec.days[k]; if (e && entryBook(e) === i) maxTo = Math.max(maxTo, +e.to || 0); }
  return maxTo;
}
const anyFinished = (rec) => booksOf(rec).some((b) => b.finished);
// 그 달에 처음 완독한 날(일). 이 날 다음부터 월말까지는 미인증이어도 발전기금 면제
function finishDay(rec, ym) {
  let m = 0;
  for (const b of booksOf(rec)) {
    if (b.finished && typeof b.finishedDate === "string" && b.finishedDate.slice(0, 7) === ym) {
      const d = +b.finishedDate.slice(8);
      if (d && (!m || d < m)) m = d;
    }
  }
  return m;
}
const defaultFinishDate = (ym) => { const t = todayStr(); return t.slice(0, 7) === ym ? t : t.slice(0, 7) > ym ? ym + "-" + pad(daysIn(ym)) : ""; };

// 한 달에 미인증 3회까지는 면제, 4회째부터 1회 1,000원
const FREE_MISSES = 3;
function stats(rec, ym) {
  const n = daysIn(ym), t = todayStr(), tym = t.slice(0, 7), tday = +t.slice(8);
  let start = 1;
  if (rec.startDate && rec.startDate.slice(0, 7) === ym) start = +rec.startDate.slice(8);
  const judgedEnd = ym < tym ? n : ym > tym ? 0 : tday - 1;
  const days = rec.days || {};
  let done = 0, pages = 0, maxTo = 0, missed = 0;
  for (const k in days) { const e = days[k]; if (!e) continue; pages += +e.pages || 0; maxTo = Math.max(maxTo, +e.to || 0); if (e.done) done++; }
  const finDay = finishDay(rec, ym);
  const reqEnd = finDay ? Math.min(judgedEnd, finDay) : judgedEnd;
  for (let d = start; d <= reqEnd; d++) { const e = days[pad(d)]; if (!(e && e.done)) missed++; }
  const monthOver = ym < tym;
  const bookFine = monthOver && !anyFinished(rec) ? 5000 : 0;
  const upto = ym < tym ? n : ym > tym ? 0 : tday;
  const elapsed = Math.max(0, (finDay ? Math.min(upto, finDay) : upto) - start + 1);
  return { done, pages, maxTo, missed, bookFine, fine: Math.max(0, missed - FREE_MISSES) * 1000 + bookFine, elapsed, start, monthOver, judgedEnd, finDay };
}

function cellState(rec, ym, d, st) {
  const e = rec?.days?.[pad(d)];
  if (e && e.done) return "done";
  if (e) return "part";
  if (!rec || d < st.start) return "pre";
  if (st.finDay && d > st.finDay) return "exempt";
  if (d <= st.judgedEnd) return "miss";
  const t = todayStr();
  if (ym === t.slice(0, 7) && d === +t.slice(8)) return "today";
  return "future";
}

function memberIds() {
  return Object.keys(S.members).sort((a, b) => {
    if (a === S.myId) return -1; if (b === S.myId) return 1;
    return (S.members[a].nickname || "").localeCompare(S.members[b].nickname || "", "ko");
  });
}

/* ---------- header ---------- */
function renderHeader() {
  $("#monthLbl").textContent = mLabel(S.ym);
  const ls = lastSat(S.ym), [y, m] = S.ym.split("-").map(Number);
  const meetDate = new Date(y, m - 1, ls), now = new Date(); now.setHours(0, 0, 0, 0);
  const dd = Math.round((meetDate - now) / 86400000);
  const dtxt = dd > 0 ? "D-" + dd : dd === 0 ? "오늘!" : "지난 모임";
  $("#meet").innerHTML = `<strong>${m}월 ${ls}일 (토) 마지막주 모임</strong><span>달리기모임 후 커피 · 소감 나누기 1시간</span><span class="num">${dtxt}</span>`;
}

/* ---------- board ---------- */
function renderBoard() {
  const ym = S.ym, n = daysIn(ym), ls = lastSat(ym), t = todayStr();
  const active = memberIds().filter((id) => monthRec(id, ym));
  let total = 0;
  const cards = active.map((id) => {
    const mem = S.members[id], rec = monthRec(id, ym), st = stats(rec, ym);
    total += st.fine;
    const books = booksOf(rec), finN = books.filter((b) => b.finished).length;
    const bookPill = finN ? `<span class="pill ok">완독 ${finN}권</span>` : st.monthOver ? `<span class="pill no">미완독 +5,000</span>` : `<span class="pill wait">읽는 중</span>`;
    return `<div class="card${id === S.myId ? " me" : ""}">
      <div class="who"><b>${esc(mem.nickname || "이름 없음")}</b>${bookPill}</div>
      ${books.map((b, i) => {
        const tp = +b.totalPages || 0, mt = bookProgress(rec, i), pct = b.finished ? 100 : tp ? Math.min(100, Math.round((mt / tp) * 100)) : 0;
        return `<div class="bk">
          <div class="book">${b.title ? esc(b.title) : '<span class="muted">책 제목 미입력</span>'}${b.finished ? ' <span class="pill ok">완독</span>' : ""}</div>
          <div class="bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
          <div class="kv"><span class="muted">진행</span><span class="num">${b.finished ? `완독${tp ? ` · ${tp}쪽` : ""}` : tp ? `p.${mt} / ${tp} (${pct}%)` : "총 페이지 미입력"}</span></div>
        </div>`;
      }).join("")}
      <div class="kv"><span class="muted">이달 읽은 쪽수</span><span class="num">${st.pages}쪽</span></div>
      <div class="kv"><span class="muted">달성</span><span class="num">${st.done} / ${st.elapsed}일</span></div>
      <div class="kv"><span class="muted">발전기금</span><span class="num" style="color:${st.fine ? "var(--warn)" : "inherit"}">${won(st.fine)}</span></div>
    </div>`;
  });
  $("#cards").innerHTML = cards.length ? cards.join("") : `<div class="empty" style="grid-column:1/-1">${S.ready ? `${+ym.slice(5)}월에 책을 등록한 사람이 아직 없어요. 위 ‘내 기록’에서 이번 달 책을 등록해 보세요.` : "불러오는 중…"}</div>`;
  $("#fund").innerHTML = active.length ? `<span>${+ym.slice(5)}월 참여 <b style="color:var(--ink)">${active.length}</b>명 · 발전기금 누적</span><b>${won(total)}</b>` : "";

  let head = `<thead><tr><th class="name">이름</th>`;
  for (let d = 1; d <= n; d++) {
    const w = dowOf(ym, d), cls = [w === 6 ? "sat" : w === 0 ? "sun" : "", d === ls ? "meetday" : "", ym + "-" + pad(d) === t ? "today" : ""].join(" ");
    head += `<th class="${cls}" title="${+ym.slice(5)}/${d} (${DOW[w]})${d === ls ? " 모임" : ""}">${d}</th>`;
  }
  head += `</tr></thead>`;
  let body = "<tbody>";
  for (const id of active) {
    const rec = monthRec(id, ym), st = stats(rec, ym);
    body += `<tr><th class="name" scope="row">${esc(S.members[id].nickname || "이름 없음")}</th>`;
    for (let d = 1; d <= n; d++) {
      const cs = cellState(rec, ym, d, st), has = cs === "done" || cs === "part";
      const sel = S.detail && S.detail.id === id && S.detail.d === d ? " sel" : "";
      const label = `${S.members[id].nickname || ""} ${d}일`;
      body += `<td>${has || (id === S.myId && cs !== "future") ? `<button class="cell ${cs}${sel}" data-id="${esc(id)}" data-d="${d}" aria-label="${esc(label)}">${cs === "done" ? "✓" : ""}</button>` : `<i class="cell ${cs}"></i>`}</td>`;
    }
    body += "</tr>";
  }
  body += "</tbody>";
  $("#grid").innerHTML = active.length ? head + body : "";
  renderDetail();
}

function renderDetail() {
  const el = $("#detail");
  if (!S.detail) { el.hidden = true; return; }
  const { id, d } = S.detail, rec = monthRec(id, S.ym), e = rec?.days?.[pad(d)], name = S.members[id]?.nickname || "";
  if (!rec) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<div class="sec-head"><h3>${esc(name)} · ${+S.ym.slice(5)}월 ${d}일 (${DOW[dowOf(S.ym, d)]})</h3><button class="link" id="closeDetail">닫기</button></div>` +
    (e ? `${booksOf(rec)[entryBook(e)]?.title ? `<div>《${esc(booksOf(rec)[entryBook(e)].title)}》</div>` : ""}<div class="muted num">${e.from || e.to ? `p.${esc(e.from || "?")} – ${esc(e.to || "?")} · ` : ""}${esc(e.pages || 0)}쪽 · ${e.done ? '<span class="pill ok">달성</span>' : '<span class="pill wait">미달성</span>'}</div>${e.note ? `<div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(e.note)}</div>` : '<div class="muted">메모 없음</div>'}`
       : `<div class="muted">이날 기록이 없어요.</div>`);
  $("#closeDetail").onclick = () => { S.detail = null; renderBoard(); };
}

$("#grid").addEventListener("click", (ev) => {
  const b = ev.target.closest("button.cell"); if (!b) return;
  const id = b.dataset.id, d = +b.dataset.d;
  S.detail = { id, d };
  if (id === S.myId) { S.selDay = d; fillDayForm(); }
  renderBoard();
});

/* ---------- feed ---------- */
function renderFeed() {
  const ym = S.ym, items = [];
  for (const id of Object.keys(S.members)) {
    const rec = monthRec(id, ym); if (!rec?.days) continue;
    for (const k in rec.days) { const e = rec.days[k]; if (e) items.push({ id, d: +k, e, book: booksOf(rec)[entryBook(e)]?.title || "" }); }
  }
  items.sort((a, b) => b.d - a.d || (b.e.at || "").localeCompare(a.e.at || ""));
  $("#feed").innerHTML = items.length ? items.map(({ id, d, e, book }) => `
    <article class="note">
      <div class="meta"><b>${esc(S.members[id].nickname || "이름 없음")}</b><span class="num muted">${+ym.slice(5)}/${d} (${DOW[dowOf(ym, d)]})</span>${book ? `<span class="muted">《${esc(book)}》</span>` : ""}<span class="num muted">${e.from || e.to ? `p.${esc(e.from || "?")}–${esc(e.to || "?")} · ` : ""}${esc(e.pages || 0)}쪽</span>${e.done ? '<span class="pill ok">달성</span>' : '<span class="pill wait">미달성</span>'}</div>
      ${e.note ? `<div class="body">${esc(e.note)}</div>` : ""}
    </article>`).join("") : `<div class="empty">${S.ready ? "아직 이번 달 독서 기록이 없어요. 첫 기록을 남겨 보세요." : "불러오는 중…"}</div>`;
}

/* ---------- writes ---------- */
let writeChain = Promise.resolve();
function saveMine(mutate, okMsg) {
  if (!S.db || !S.myId) return;
  S.dirty = false;
  const cur = structuredClone(S.members[S.myId] || {});
  mutate(cur);
  S.members[S.myId] = cur;
  renderAll(false);
  const mid = S.myId;
  writeChain = writeChain.then(() => setDoc(doc(S.db, "members", mid), cur))
    .then(() => toast(okMsg || "저장했어요"))
    .catch((e) => {
      if (e?.code === "permission-denied") {
        toast("이 기기에서 다시 PIN 확인이 필요해요");
        S.myId = null; store.set("rc_mid", null); renderAll();
      } else toast("저장하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.");
    });
}

function ensureMonth(cur, ym) {
  cur.months = cur.months || {};
  if (!cur.months[ym]) {
    const t = todayStr();
    cur.months[ym] = { books: [{ title: "", totalPages: 0, finished: false }], startDate: t.slice(0, 7) === ym ? t : ym + "-01", days: {} };
  }
  const r = cur.months[ym];
  if (!Array.isArray(r.books) || !r.books.length) r.books = booksOf(r).map((b) => ({ ...b }));
  delete r.book; delete r.totalPages; delete r.finished;
  return r;
}

const validPin = (p) => /^[0-9]{4}$/.test(p);

async function join(name, pin) {
  const mid = doc(collection(S.db, "members")).id;
  const cur = { nickname: name, joinedAt: new Date().toISOString(), months: {} };
  ensureMonth(cur, S.ym);
  const b = writeBatch(S.db);
  b.set(doc(S.db, "pins", mid), { pin });
  b.set(doc(S.db, "claims", mid + "_" + S.uid), { mid, uid: S.uid, pin });
  b.set(doc(S.db, "members", mid), cur);
  await b.commit();
  S.myId = mid; store.set("rc_mid", mid);
}

async function restore(mid, pin) {
  await setDoc(doc(S.db, "claims", mid + "_" + S.uid), { mid, uid: S.uid, pin });
  S.myId = mid; store.set("rc_mid", mid);
}

/* ---------- my panel ---------- */
function maxDaySelectable() {
  const t = todayStr(), tym = t.slice(0, 7);
  if (S.ym < tym) return daysIn(S.ym);
  if (S.ym > tym) return 0;
  return +t.slice(8);
}

function renderMine() {
  const box = $("#mine");
  $("#whoami").textContent = "";
  if (S.setupMissing) {
    box.innerHTML = `<div class="setup"><b>Firebase 설정이 아직 없어요.</b><span>저장소의 <code>docs/firebase-config.js</code> 에 Firebase 웹 앱 설정값을 넣어 주세요. 자세한 순서는 README 에 있어요.</span></div>`;
    return;
  }
  if (S.error) { box.innerHTML = `<div class="setup">${esc(S.error)}</div>`; return; }
  if (!S.ready || !S.uid) return;
  const me = S.myId && S.members[S.myId];
  if (!me) {
    const others = memberIds();
    box.innerHTML = `<div class="auth">
      <div class="panel form">
        <h3>챌린지에 참여하기</h3>
        <p class="muted" style="margin:0">다른 참여자에게 보일 이름과 4자리 PIN 을 정해 주세요. PIN 은 다른 기기에서 내 기록을 불러올 때 써요.</p>
        <div class="field"><label for="joinName">이름</label><input type="text" id="joinName" maxlength="20" placeholder="예: 지윤" autocomplete="nickname"></div>
        <div class="field"><label for="joinPin">PIN (숫자 4자리)</label><input type="password" id="joinPin" class="pin" maxlength="4" inputmode="numeric" autocomplete="new-password"></div>
        <div class="btns"><button class="btn" id="joinBtn">참여하기</button></div>
      </div>
      ${others.length ? `<div class="panel form">
        <h3>이미 참여했어요</h3>
        <p class="muted" style="margin:0">다른 기기나 브라우저에서 참여했다면 이름을 고르고 PIN 을 입력하세요.</p>
        <div class="field"><label for="restoreWho">이름</label><select id="restoreWho">${others.map((id) => `<option value="${esc(id)}">${esc(S.members[id].nickname || "이름 없음")}</option>`).join("")}</select></div>
        <div class="field"><label for="restorePin">PIN</label><input type="password" id="restorePin" class="pin" maxlength="4" inputmode="numeric" autocomplete="current-password"></div>
        <div class="btns"><button class="btn ghost" id="restoreBtn">내 기록 불러오기</button></div>
      </div>` : ""}
    </div>`;
    $("#joinBtn").onclick = async (ev) => {
      const name = $("#joinName").value.trim(), pin = $("#joinPin").value.trim();
      if (!name) return toast("이름을 입력해 주세요");
      if (!validPin(pin)) return toast("PIN 은 숫자 4자리로 정해 주세요");
      if (Object.values(S.members).some((m) => m.nickname === name)) return toast("같은 이름이 이미 있어요. 내 이름이면 오른쪽에서 불러오세요.");
      ev.target.disabled = true;
      try { await join(name, pin); toast("참여 완료! 이번 달 책을 등록해 보세요"); renderAll(); }
      catch { ev.target.disabled = false; toast("참여하지 못했어요. 잠시 후 다시 시도해 주세요."); }
    };
    if (others.length) $("#restoreBtn").onclick = async (ev) => {
      const mid = $("#restoreWho").value, pin = $("#restorePin").value.trim();
      if (!validPin(pin)) return toast("PIN 은 숫자 4자리예요");
      ev.target.disabled = true;
      try { await restore(mid, pin); toast("기록을 불러왔어요"); renderAll(); }
      catch (e) { ev.target.disabled = false; toast(e?.code === "permission-denied" ? "PIN 이 맞지 않아요" : "불러오지 못했어요. 잠시 후 다시 시도해 주세요."); }
    };
    return;
  }

  $("#whoami").innerHTML = S.editingName
    ? `<span class="btns"><input type="text" id="nameEdit" maxlength="20" value="${esc(me.nickname)}" style="width:140px"><button class="btn ghost" id="nameSave">변경</button></span>`
    : `${esc(me.nickname)} 님 · <button class="link" id="nameEditBtn">이름 변경</button> · <button class="link" id="logoutBtn">이 기기에서 로그아웃</button>`;
  if (S.editingName) $("#nameSave").onclick = () => { const v = $("#nameEdit").value.trim(); if (!v) return; S.editingName = false; saveMine((c) => (c.nickname = v), "이름을 바꿨어요"); };
  else {
    $("#nameEditBtn").onclick = () => { S.editingName = true; renderMine(); };
    $("#logoutBtn").onclick = () => { S.myId = null; store.set("rc_mid", null); S.detail = null; renderAll(); };
  }

  const rec = monthRec(S.myId, S.ym), mnum = +S.ym.slice(5), maxD = maxDaySelectable();
  const st = rec ? stats(rec, S.ym) : null;
  box.innerHTML = `<div class="mine">
    <div class="panel form">
      <h3>${mnum}월의 책</h3>
      <div class="books" id="bookRows">${(rec ? booksOf(rec) : [{ title: "", totalPages: 0, finished: false }]).map((b, i) => bookRow(i, b)).join("")}</div>
      <div class="btns"><button class="btn" id="bookSave">${rec ? "책 정보 저장" : "이 달 책 등록"}</button><button class="btn ghost" id="bookAdd">+ 책 추가</button></div>
      ${st ? `<div class="mystats"><span>달성 <b>${st.done}/${st.elapsed}</b>일</span><span>미인증 <b>${st.missed}</b>일${st.missed <= FREE_MISSES ? ` <span class="muted">(면제 ${FREE_MISSES - st.missed}회 남음)</span>` : ""}</span><span>발전기금 <b style="color:${st.fine ? "var(--warn)" : "inherit"}">${won(st.fine)}</b></span>${!anyFinished(rec) && !st.monthOver ? `<span class="muted">미완독시 월말 +5,000원</span>` : ""}${st.finDay ? `<span class="muted">${mnum}/${st.finDay} 완독 · 이후 면제</span>` : ""}</div>` : ""}
    </div>
    <div class="panel form" id="dayPanel">
      ${maxD ? `<div class="sec-head"><h3>하루 독서 인증</h3><span class="muted" id="dayLbl"></span></div>
      ${rec && booksOf(rec).length > 1 ? `<div class="field"><label for="dayBook">읽은 책</label><select id="dayBook">${booksOf(rec).map((b, i) => `<option value="${i}">${esc(b.title || `${i + 1}번째 책`)}${b.finished ? " (완독)" : ""}</option>`).join("")}</select></div>` : ""}
      <div class="row">
        <div class="field"><label for="dayDate">날짜</label><input type="date" id="dayDate" min="${S.ym}-01" max="${S.ym}-${pad(maxD)}"></div>
        <div class="field"><label for="pFrom">시작 페이지</label><input type="number" id="pFrom" min="0" inputmode="numeric"></div>
        <div class="field"><label for="pTo">끝 페이지</label><input type="number" id="pTo" min="0" inputmode="numeric"></div>
        <div class="field"><label for="pCount">읽은 쪽수</label><input type="number" id="pCount" min="0" inputmode="numeric"></div>
      </div>
      <div class="field"><label for="dayNote">오늘 읽은 내용 · 소감</label><textarea id="dayNote" maxlength="2000" placeholder="기억에 남는 문장, 줄거리, 느낀 점을 적어 주세요"></textarea></div>
      <label class="check"><input type="checkbox" id="dayDone"> 오늘 목표 달성 (10쪽 이상)</label>
      <div class="btns"><button class="btn" id="daySave">인증 저장</button><button class="btn danger" id="dayDel" hidden>기록 삭제</button></div>`
      : `<h3>하루 독서 인증</h3><div class="muted">${mnum}월은 아직 시작 전이에요. 미리 책을 등록해 둘 수 있어요.</div>`}
    </div>
  </div>`;

  const readRows = () => [...document.querySelectorAll("#bookRows .book-row")].map((row) => ({
    saved: row.dataset.saved === "1",
    title: row.querySelector(".bk-title").value.trim(),
    totalPages: Math.max(0, parseInt(row.querySelector(".bk-pages").value, 10) || 0),
    finished: row.querySelector(".bk-done").checked,
    finishedDate: row.querySelector(".bk-date").value || "",
  }));
  $("#bookSave").onclick = () => {
    const rows = readRows().filter((b, i) => b.saved || i === 0 || b.title);
    const prevFin = booksOf(rec).filter((b) => b.finished).length;
    const books = rows.map(({ title, totalPages, finished, finishedDate }) => {
      const fd = finished ? (finishedDate && finishedDate.slice(0, 7) === S.ym ? finishedDate : defaultFinishDate(S.ym)) : "";
      return fd ? { title, totalPages, finished, finishedDate: fd } : { title, totalPages, finished };
    });
    const newFin = books.filter((b) => b.finished).length;
    saveMine((c) => { const r = ensureMonth(c, S.ym); r.books = books; }, newFin > prevFin ? "완독 축하해요!" : "책 정보를 저장했어요");
  };
  $("#bookAdd").onclick = () => {
    const box = $("#bookRows"), n = box.querySelectorAll(".book-row").length;
    box.insertAdjacentHTML("beforeend", bookRow(n, { title: "", totalPages: 0, finished: false }, false));
    S.dirty = true;
    box.lastElementChild.querySelector(".bk-title").focus();
  };
  $("#bookRows").onchange = (ev) => {
    const cb = ev.target.closest(".bk-done"); if (!cb) return;
    const row = cb.closest(".book-row"), f = row.querySelector(".bk-date-f"), inp = row.querySelector(".bk-date");
    f.hidden = !cb.checked;
    if (cb.checked && !inp.value) inp.value = defaultFinishDate(S.ym);
  };
  $("#bookRows").onclick = (ev) => {
    const b = ev.target.closest(".bk-del"); if (!b) return;
    const row = b.closest(".book-row"), i = [...$("#bookRows").children].indexOf(row);
    if (row.dataset.saved !== "1") { row.remove(); return; }
    const used = Object.values(rec?.days || {}).some((e) => e && entryBook(e) === i);
    if (used) return toast("이 책으로 남긴 인증 기록이 있어서 지울 수 없어요");
    if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "정말 삭제?"; return; }
    saveMine((c) => {
      const r = ensureMonth(c, S.ym);
      r.books.splice(i, 1);
      for (const k in r.days || {}) { const e = r.days[k]; if (e && entryBook(e) > i) e.book = entryBook(e) - 1; }
    }, "책을 목록에서 지웠어요");
  };
  if (!maxD) return;
  if (!S.selDay || S.selDay > maxD) S.selDay = maxD;
  const doneBox = $("#dayDone");
  let doneTouched = false;
  doneBox.onchange = () => (doneTouched = true);
  const autoDone = () => { if (!doneTouched) doneBox.checked = (parseInt($("#pCount").value, 10) || 0) >= 10; };
  const recalc = () => {
    const f = parseInt($("#pFrom").value, 10), t = parseInt($("#pTo").value, 10);
    if (!isNaN(f) && !isNaN(t) && t >= f) $("#pCount").value = t - f + 1;
    autoDone();
  };
  $("#pFrom").oninput = recalc; $("#pTo").oninput = recalc; $("#pCount").oninput = autoDone;
  if ($("#dayBook")) $("#dayBook").onchange = () => { if (!monthRec(S.myId, S.ym)?.days?.[pad(S.selDay)]) autoFrom(); };
  $("#dayDate").onchange = () => { const v = $("#dayDate").value; if (v && v.slice(0, 7) === S.ym) { S.selDay = +v.slice(8); fillDayForm(); } };
  fillDayForm.reset = () => (doneTouched = false);
  $("#daySave").onclick = () => {
    const d = S.selDay, from = parseInt($("#pFrom").value, 10), to = parseInt($("#pTo").value, 10);
    const pages = Math.max(0, parseInt($("#pCount").value, 10) || 0), note = $("#dayNote").value.trim(), done = doneBox.checked;
    if (!pages && !note && !done) return toast("읽은 쪽수나 내용을 입력해 주세요");
    S.detail = { id: S.myId, d };
    saveMine((c) => {
      const r = ensureMonth(c, S.ym);
      r.days = r.days || {};
      r.days[pad(d)] = { book: $("#dayBook") ? +$("#dayBook").value : 0, from: isNaN(from) ? null : from, to: isNaN(to) ? null : to, pages, note, done, at: new Date().toISOString() };
    }, done ? `${d}일 인증 완료!` : `${d}일 기록을 저장했어요`);
  };
  $("#dayDel").onclick = () => {
    const d = S.selDay, b = $("#dayDel");
    if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "정말 삭제할까요?"; return; }
    saveMine((c) => { const r = ensureMonth(c, S.ym); if (r.days) delete r.days[pad(d)]; }, `${d}일 기록을 삭제했어요`);
  };
  fillDayForm();
}

function fillDayForm() {
  if (!$("#dayDate")) return;
  const d = S.selDay, days = monthRec(S.myId, S.ym)?.days || {}, e = days[pad(d)];
  $("#dayDate").value = S.ym + "-" + pad(d);
  $("#dayLbl").textContent = `${+S.ym.slice(5)}월 ${d}일 (${DOW[dowOf(S.ym, d)]})${e ? " · 기록 있음" : ""}`;
  $("#pFrom").value = e?.from ?? "";
  $("#pTo").value = e?.to ?? "";
  $("#pCount").value = e?.pages || "";
  $("#dayNote").value = e?.note || "";
  $("#dayDone").checked = !!e?.done;
  const del = $("#dayDel"); del.hidden = !e; del.dataset.confirm = ""; del.textContent = "기록 삭제";
  const sel = $("#dayBook");
  if (sel) {
    const books = booksOf(monthRec(S.myId, S.ym));
    let idx = e ? entryBook(e) : books.findIndex((b) => !b.finished);
    if (idx < 0 || idx >= books.length) idx = books.length - 1;
    sel.value = String(idx);
  }
  if (!e) autoFrom();
  fillDayForm.reset?.();
}

// 같은 책으로 마지막에 읽은 페이지 다음부터 시작 페이지를 채워 줌
function autoFrom() {
  const d = S.selDay, days = monthRec(S.myId, S.ym)?.days || {}, bi = $("#dayBook") ? +$("#dayBook").value : 0;
  let last = 0;
  for (const k in days) { const x = days[k]; if (x && +k < d && entryBook(x) === bi && x.to) last = Math.max(last, +x.to); }
  $("#pFrom").value = last ? last + 1 : "";
}

function bookRow(i, b, saved = true) {
  return `<div class="book-row" data-saved="${saved ? 1 : 0}">
    <div class="row-head"><span class="lbl">${i + 1}번째 책</span>${i > 0 ? `<button type="button" class="link bk-del">삭제</button>` : ""}</div>
    <div class="field"><label for="bkTitle${i}">도서 제목</label><input type="text" class="bk-title" id="bkTitle${i}" maxlength="80" value="${esc(b.title || "")}" placeholder="${i ? "추가로 읽을 책" : "이번 달에 읽을 책"}"></div>
    <div class="row">
      <div class="field"><label for="bkPages${i}">총 페이지</label><input type="number" class="bk-pages" id="bkPages${i}" min="0" inputmode="numeric" value="${b.totalPages || ""}" placeholder="예: 320"></div>
      <label class="check" style="align-self:end;padding-bottom:8px"><input type="checkbox" class="bk-done" ${b.finished ? "checked" : ""}> 완독</label>
    </div>
    <div class="field bk-date-f"${b.finished ? "" : " hidden"}><label for="bkDate${i}">완독한 날</label><input type="date" class="bk-date" id="bkDate${i}" min="${S.ym}-01" max="${S.ym}-${pad(maxDaySelectable() || daysIn(S.ym))}" value="${esc(b.finishedDate || "")}"></div>
  </div>`;
}

function renderAll(rebuildMine = true) {
  renderHeader();
  if (rebuildMine) renderMine(); else refreshMine();
  renderBoard();
  renderFeed();
}
function refreshMine() {
  if (S.dirty) return;
  const a = document.activeElement;
  if (a && $("#mine").contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return;
  renderMine();
}

$("#mine").addEventListener("input", () => (S.dirty = true));
$("#prevM").onclick = () => { S.dirty = false; S.ym = shiftYm(S.ym, -1); S.selDay = null; S.detail = null; renderAll(); };
$("#nextM").onclick = () => { S.dirty = false; S.ym = shiftYm(S.ym, 1); S.selDay = null; S.detail = null; renderAll(); };

/* ---------- boot ---------- */
renderAll();

if (!firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith("YOUR")) {
  S.setupMissing = true; S.ready = true; renderAll();
} else {
  boot().catch(() => { S.error = "Firebase 를 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요."; S.ready = true; renderAll(); });
}

async function boot() {
  const [appM, authM, fsM] = await Promise.all([import(FB + "firebase-app.js"), import(FB + "firebase-auth.js"), import(FB + "firebase-firestore.js")]);
  ({ collection, doc, onSnapshot, setDoc, writeBatch } = fsM);
  const app = appM.initializeApp(firebaseConfig);
  S.db = fsM.getFirestore(app);
  const auth = authM.getAuth(app);
  authM.onAuthStateChanged(auth, (u) => { S.uid = u?.uid || null; if (u) renderAll(); });
  authM.signInAnonymously(auth).catch(() => { S.error = "Firebase 익명 로그인을 사용할 수 없어요. Firebase 콘솔 → Authentication 에서 ‘익명’ 로그인을 켜 주세요."; renderAll(); });

  const timer = setTimeout(() => { $("#loadNote").textContent = "연결이 늦어지고 있어요. 내용이 최신이 아닐 수 있어요."; }, 10000);
  let firstLoad = true;
  onSnapshot(collection(S.db, "members"), (snap) => {
    clearTimeout(timer); $("#loadNote").textContent = "";
    const next = {};
    snap.forEach((d) => (next[d.id] = d.data()));
    S.members = next;
    S.ready = true;
    if (firstLoad) { firstLoad = false; renderAll(); } else renderAll(false);
  }, () => {
    clearTimeout(timer);
    S.error = "기록을 불러오지 못했어요. Firestore 데이터베이스와 보안 규칙이 설정되었는지 확인해 주세요.";
    S.ready = true; renderAll();
  });
}
