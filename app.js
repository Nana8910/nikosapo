'use strict';

/* =========================================================
   ベビーシッター管理アプリ（PWA・端末内保存）
   データは localStorage に JSON で保存する。
   ========================================================= */

const STORE_KEY = 'sitter-app.v1';

const CATEGORIES = [
  { id: 'famisapo', label: 'ファミサポ' },
  { id: 'poppins', label: 'ポピンズシッター' },
  { id: 'kidsline', label: 'キッズライン' },
];
const STATUSES = [
  { id: 'requesting', label: '依頼中' },
  { id: 'first_done', label: '初回依頼済み' },
  { id: 'on_hold', label: '保留' },
  { id: 'none', label: 'なし' },
];
const catLabel = (id) => (CATEGORIES.find((c) => c.id === id) || {}).label || '';
const statusLabel = (id) => (STATUSES.find((s) => s.id === id) || {}).label || '';
const statusOrder = (id) => STATUSES.findIndex((s) => s.id === id);

/* ---------- 保存 ---------- */
function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && Array.isArray(data.sitters)) return data;
    }
  } catch (e) { console.error(e); }
  return { version: 1, sitters: [] };
}
let db = load();
let lastSaved = null;
let saveError = false;

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(db));
    lastSaved = new Date();
    saveError = false;
  } catch (e) {
    console.error(e);
    saveError = true;
  }
  updateSavedLabel();
}

// ホーム画面のアプリのデータが勝手に消されないよう、永続化を依頼する
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}

/* ---------- ユーティリティ ---------- */
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const nowIso = () => new Date().toISOString();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
function fmtDate(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const thisYear = new Date().getFullYear();
  return `${y !== thisYear ? y + '年' : ''}${m}月${d}日（${WEEK[dt.getDay()]}）`;
}
function fmtUpdated(iso) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}月${d.getDate()}日に更新`;
}
const getSitter = (id) => db.sitters.find((s) => s.id === id);
const touch = (s) => { s.updatedAt = nowIso(); };
const openTodos = (s) => s.todos.filter((t) => !t.done);

const ICON = {
  plus: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M10 3v14M3 10h14"/></svg>',
  plusSmall: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M7 1v12M1 7h12"/></svg>',
  chev: '<svg width="8" height="14" viewBox="0 0 8 14" fill="none" stroke="var(--chev)" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M1 1l6 6-6 6"/></svg>',
  back: '<svg width="10" height="17" viewBox="0 0 10 17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 1.5L1.5 8.5l7 7"/></svg>',
  circle: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="10"/></svg>',
  checked: '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="var(--s-first_done)"/><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  x: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12"/></svg>',
  down: '<svg width="14" height="8" viewBox="0 0 14 8" fill="none" stroke="var(--chev)" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M1 1l6 6 6-6"/></svg>',
  up: '<svg width="14" height="8" viewBox="0 0 14 8" fill="none" stroke="var(--chev)" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M1 7l6-6 6 6"/></svg>',
};

/* ---------- 画面の状態 ---------- */
const ui = {
  cat: 'all',          // カテゴリタブ
  status: null,        // ステータス集計で絞り込み中
  showNone: false,     // 「なし」を表示
  showDone: false,     // 詳細：完了済みを表示
};
const app = document.getElementById('app');
const sheetRoot = document.getElementById('sheet-root');

/* ---------- ルーティング（#/ と #/sitter/<id>） ---------- */
function route() {
  const m = location.hash.match(/^#\/sitter\/(.+)$/);
  if (m) {
    const s = getSitter(decodeURIComponent(m[1]));
    if (s) return renderDetail(s);
    location.replace('#/');
    return;
  }
  ui.showDone = false;
  renderList();
}
window.addEventListener('hashchange', () => { closeSheet(); route(); window.scrollTo(0, 0); });

/* =========================================================
   一覧
   ========================================================= */
function sortSitters(list) {
  return [...list].sort((a, b) =>
    statusOrder(a.status) - statusOrder(b.status) || (b.updatedAt > a.updatedAt ? 1 : b.updatedAt < a.updatedAt ? -1 : 0));
}

function renderList() {
  const all = db.sitters;
  const inCat = ui.cat === 'all' ? all : all.filter((s) => s.category === ui.cat);
  const filtered = ui.status ? inCat.filter((s) => s.status === ui.status) : inCat;
  const sorted = sortSitters(filtered);
  const active = sorted.filter((s) => s.status !== 'none');
  const none = sorted.filter((s) => s.status === 'none');
  // ステータスで「なし」を選んでいるときは折りたたまない
  const foldNone = ui.status !== 'none';

  const total = inCat.length;
  const counts = STATUSES.map((st) => ({ ...st, n: inCat.filter((s) => s.status === st.id).length }));

  const summary = `
    <section class="card summary" aria-label="ステータスの集計">
      <div class="summary-top">
        <strong>候補 ${total}人</strong>
        ${ui.status ? `<button class="text-btn" data-act="clear-status">絞り込みを解除</button>` : ''}
      </div>
      <div class="bar" aria-hidden="true">
        ${counts.filter((c) => c.n > 0).map((c) => `<span style="width:${(c.n / total) * 100}%;background:var(--s-${c.id})"></span>`).join('')}
      </div>
      <div class="counts">
        ${counts.map((c) => `
          <button class="count" data-act="filter-status" data-id="${c.id}" aria-pressed="${ui.status === c.id}">
            <b style="--dot:var(--s-${c.id})">${c.n}</b><span>${c.label}</span>
          </button>`).join('')}
      </div>
    </section>`;

  const tabs = `
    <nav class="tabs" aria-label="カテゴリ">
      ${[{ id: 'all', label: 'すべて' }, ...CATEGORIES].map((c) => {
        const n = c.id === 'all' ? all.length : all.filter((s) => s.category === c.id).length;
        return `<button class="tab" data-act="tab" data-id="${c.id}" aria-pressed="${ui.cat === c.id}">${c.label} <small>${n}</small></button>`;
      }).join('')}
    </nav>`;

  let body;
  if (all.length === 0) {
    body = `<div class="card empty">まだ担当者がいません。<br>右上の＋ボタンから、候補のシッターさんを追加しましょう。<br><button class="btn" data-act="add">担当者を追加</button></div>`;
  } else if (sorted.length === 0) {
    body = `<div class="card empty">この条件の担当者はいません</div>`;
  } else {
    const shownNone = foldNone ? (ui.showNone ? none : []) : none;
    body = `
      <div class="section-head"><h2><span class="mark">${foldNone ? `進行中 ${active.length}人` : `${sorted.length}人`}</span></h2><span class="saved">ステータス順</span></div>
      <div class="list">
        ${(foldNone ? active : sorted).map(cardHtml).join('')}
        ${foldNone && none.length ? `
          <button class="fold-btn" data-act="toggle-none" aria-expanded="${ui.showNone}">
            <span>「なし」の担当者 ${none.length}人</span><b>${ui.showNone ? '隠す' : '表示'}</b>
          </button>` : ''}
        ${foldNone ? shownNone.map(cardHtml).join('') : ''}
      </div>`;
  }

  app.innerHTML = `
    <div class="screen">
      <header class="head">
        <div class="brand">
          <h1><img src="icons/logo.png" alt="にこサポアプリ" width="92" height="76"></h1>
          <p>馴染みのシッターさんが<br>見つかるまで <span class="saved" id="saved-label"></span></p>
        </div>
        <button class="icon-btn" data-act="add" aria-label="担当者を追加">${ICON.plus}</button>
      </header>
      ${all.length ? summary : ''}
      ${all.length ? tabs : ''}
      ${body}
    </div>`;
  updateSavedLabel();
}

function cardHtml(s) {
  const open = openTodos(s);
  const next = open[0];
  return `
    <article class="card sitter">
      <button class="sitter-main" data-act="open" data-id="${s.id}" aria-label="${esc(s.name)}の詳細">
        <div class="names">
          <span class="name">${esc(s.name)}</span>
          <span class="cat"><i style="background:var(--c-${s.category})"></i>${catLabel(s.category)}</span>
        </div>
        <span class="badge" style="background:var(--s-${s.status})">${statusLabel(s.status)}</span>
        ${ICON.chev}
      </button>
      ${s.status === 'none'
        ? (s.reason ? `<div class="reason">理由：${esc(s.reason)}</div>` : '<div style="height:8px"></div>')
        : `<div class="next">
            <span class="next-tag">つぎ</span>
            ${next
              ? `<span class="next-text">${esc(next.text)}</span>
                 ${open.length > 1 ? `<span class="next-more">ほか${open.length - 1}件</span>` : ''}
                 <button class="check" data-act="done-next" data-id="${s.id}" data-todo="${next.id}" aria-label="「${esc(next.text)}」を完了にする">${ICON.circle}</button>`
              : `<span class="next-empty">やることはありません</span>`}
          </div>`}
    </article>`;
}

function updateSavedLabel() {
  const el = document.getElementById('saved-label');
  if (!el) return;
  if (saveError) { el.textContent = '・保存できませんでした'; el.style.color = 'var(--danger)'; return; }
  el.style.color = '';
  el.textContent = lastSaved ? '・保存済み' : '';
}

/* =========================================================
   詳細
   ========================================================= */
function renderDetail(s) {
  const open = openTodos(s);
  const done = s.todos.filter((t) => t.done);
  const notes = [...s.notes].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));

  app.innerHTML = `
    <div class="screen" style="gap:18px">
      <div class="nav">
        <button data-act="back">${ICON.back}一覧</button>
        <button data-act="edit">編集</button>
      </div>
      <div class="title-block">
        <h1>${esc(s.name)}</h1>
        <div class="meta">
          <span class="cat" style="font-size:inherit"><i style="background:var(--c-${s.category})"></i>${catLabel(s.category)}</span>
          <span>${fmtUpdated(s.updatedAt)}</span>
        </div>
      </div>

      <section class="group">
        <h2><span class="mark" style="--mk:var(--lavender)">ステータス</span></h2>
        <div class="seg" role="group" aria-label="ステータス">
          ${STATUSES.map((st) => `
            <button data-act="status" data-id="${st.id}" aria-pressed="${s.status === st.id}"
              style="${s.status === st.id ? `background:var(--s-${st.id})` : ''}">${st.label.replace('依頼済み', '<wbr>依頼済み')}</button>`).join('')}
        </div>
        ${s.status === 'none' ? `
          <div class="card field-row">
            <input id="reason" type="text" placeholder="理由（例：日程が合わない）" aria-label="「なし」の理由" value="${esc(s.reason || '')}" maxlength="100">
          </div>` : ''}
      </section>

      <section class="group">
        <h2><span class="mark">つぎやること</span></h2>
        <div class="card" style="overflow:hidden">
          ${open.map((t) => todoHtml(t)).join('')}
          <form class="field-row row-line" id="todo-form">
            <input id="todo-input" type="text" placeholder="やることを追加" aria-label="やることを追加" enterkeyhint="done" maxlength="200">
            <button class="add-btn" type="submit" disabled>追加</button>
          </form>
          ${done.length ? `
            <button class="show-done" data-act="toggle-done" aria-expanded="${ui.showDone}">
              <span>${ui.showDone ? '完了済みを隠す' : `完了済み ${done.length}件を表示`}</span>${ui.showDone ? ICON.up : ICON.down}
            </button>
            ${ui.showDone ? done.map((t) => todoHtml(t)).join('') : ''}` : ''}
        </div>
      </section>

      <section class="group">
        <div class="section-head" style="min-height:36px">
          <h2><span class="mark" style="--mk:var(--pink)">会ってみた感想</span></h2>
          <button class="write-btn" data-act="write-note">${ICON.plusSmall}書く</button>
        </div>
        <div class="card notes">
          ${notes.length
            ? notes.map((n) => `
              <button class="note" data-act="edit-note" data-id="${n.id}" aria-label="${fmtDate(n.date)}の感想を編集">
                <b>${fmtDate(n.date)}</b><p>${esc(n.text)}</p>
              </button>`).join('')
            : '<div class="notes-empty">まだ感想はありません。会ったあとに「書く」から残せます。</div>'}
        </div>
      </section>
    </div>`;

  // 「なし」の理由：入力しながら自動保存（再描画しない）
  const reason = document.getElementById('reason');
  if (reason) {
    reason.addEventListener('input', () => { s.reason = reason.value; touch(s); save(); });
  }
  // やることの追加
  const form = document.getElementById('todo-form');
  const input = document.getElementById('todo-input');
  const addBtn = form.querySelector('button');
  input.addEventListener('input', () => { addBtn.disabled = !input.value.trim(); });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    s.todos.push({ id: uid(), text, done: false, createdAt: nowIso(), doneAt: null });
    touch(s); save();
    renderDetail(s);
    document.getElementById('todo-input').focus();
  });
}

function todoHtml(t) {
  return `
    <div class="todo ${t.done ? 'done' : ''}">
      <button class="check" data-act="toggle-todo" data-id="${t.id}" aria-pressed="${t.done}" aria-label="${t.done ? '未完了に戻す' : '完了にする'}">${t.done ? ICON.checked : ICON.circle}</button>
      <span>${esc(t.text)}</span>
      <button class="del" data-act="del-todo" data-id="${t.id}" aria-label="「${esc(t.text)}」を削除">${ICON.x}</button>
    </div>`;
}

/* =========================================================
   シート（追加・編集・感想）
   ========================================================= */
let sheetOnClose = null;
function openSheet(html, onMount) {
  sheetRoot.innerHTML = `<div class="backdrop" data-backdrop><div class="sheet" role="dialog" aria-modal="true">${html}</div></div>`;
  const bd = sheetRoot.querySelector('[data-backdrop]');
  bd.addEventListener('click', (e) => { if (e.target === bd) closeSheet(); });
  document.body.style.overflow = 'hidden';
  onMount(sheetRoot.querySelector('.sheet'));
}
function closeSheet() {
  sheetRoot.innerHTML = '';
  document.body.style.overflow = '';
  if (sheetOnClose) { const f = sheetOnClose; sheetOnClose = null; f(); }
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetRoot.innerHTML) closeSheet(); });

function catChoiceHtml(selected) {
  return `<div class="cat-choice" role="group" aria-label="カテゴリ">
    ${CATEGORIES.map((c) => `<button type="button" data-cat="${c.id}" aria-pressed="${selected === c.id}"><i style="background:var(--c-${c.id})"></i>${c.label}</button>`).join('')}
  </div>`;
}
function wireCatChoice(sheet, onPick) {
  sheet.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => {
    sheet.querySelectorAll('[data-cat]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    onPick(b.dataset.cat);
  }));
}

// 担当者を追加 / 編集（F2）
function sitterSheet(existing) {
  let cat = existing ? existing.category : (ui.cat !== 'all' ? ui.cat : null);
  openSheet(`
    <div class="sheet-bar">
      <button type="button" data-x="cancel">キャンセル</button>
      <h2>${existing ? '担当者を編集' : '担当者を追加'}</h2>
      <button type="button" data-x="ok" disabled>${existing ? '保存' : '追加'}</button>
    </div>
    <p class="label">名前</p>
    <div class="card field-row"><input id="f-name" type="text" placeholder="例：佐藤さん" aria-label="名前" maxlength="50" value="${esc(existing ? existing.name : '')}"></div>
    <p class="label">カテゴリ</p>
    ${catChoiceHtml(cat)}
    ${existing ? `
      <button class="danger-btn" type="button" data-x="delete">この担当者を削除</button>
    ` : `
      <p class="label">最初のつぎやること（任意）</p>
      <div class="card field-row"><input id="f-todo" type="text" placeholder="例：プロフィールを確認する" aria-label="最初のつぎやること" maxlength="200"></div>
      <p class="hint">ステータスは「依頼中」から始まります。あとで詳細画面から変更できます。</p>
    `}
  `, (sheet) => {
    const name = sheet.querySelector('#f-name');
    const ok = sheet.querySelector('[data-x="ok"]');
    const check = () => { ok.disabled = !(name.value.trim() && cat); };
    name.addEventListener('input', check);
    wireCatChoice(sheet, (c) => { cat = c; check(); });
    check();
    sheet.querySelector('[data-x="cancel"]').addEventListener('click', closeSheet);
    ok.addEventListener('click', () => {
      if (ok.disabled) return;
      if (existing) {
        existing.name = name.value.trim();
        existing.category = cat;
        touch(existing); save();
        closeSheet(); route();
      } else {
        const t = nowIso();
        const first = (sheet.querySelector('#f-todo').value || '').trim();
        const s = {
          id: uid(), name: name.value.trim(), category: cat, status: 'requesting', reason: '',
          todos: first ? [{ id: uid(), text: first, done: false, createdAt: t, doneAt: null }] : [],
          notes: [], createdAt: t, updatedAt: t,
        };
        db.sitters.push(s); save();
        closeSheet(); route();
      }
    });
    const del = sheet.querySelector('[data-x="delete"]');
    if (del) del.addEventListener('click', () => {
      if (confirm(`「${existing.name}」を削除しますか？\nつぎやることと感想もすべて消え、元に戻せません。`)) {
        db.sitters = db.sitters.filter((x) => x.id !== existing.id);
        save();
        closeSheet();
        location.hash = '#/';
      }
    });
    if (!existing) setTimeout(() => name.focus(), 250);
  });
}

// 感想を書く / 編集（F5・F9）
function noteSheet(s, note) {
  const showSwitch = !note && s.status === 'requesting';
  openSheet(`
    <div class="sheet-bar">
      <button type="button" data-x="cancel">キャンセル</button>
      <h2>${note ? '感想を編集' : '感想を書く'}</h2>
      <button type="button" data-x="ok" disabled>保存</button>
    </div>
    <div class="card field-row" style="justify-content:space-between">
      <b>${esc(s.name)}</b>
      <span class="cat"><i style="background:var(--c-${s.category})"></i>${catLabel(s.category)}</span>
    </div>
    <p class="label">会った日</p>
    <div class="card field-row"><input id="n-date" type="date" aria-label="会った日" value="${note ? note.date : todayStr()}" max="${todayStr()}"></div>
    <p class="label">感想</p>
    <div class="card field-row"><textarea id="n-text" rows="6" placeholder="例：子どもがすぐなついた。時間に正確で、連絡もこまめ。" aria-label="感想">${esc(note ? note.text : '')}</textarea></div>
    ${showSwitch ? `
      <label class="card switch-row">
        <span>ステータスを「初回依頼済み」にする</span>
        <span class="switch"><input id="n-status" type="checkbox" checked><span></span></span>
      </label>` : ''}
    ${note ? '<button class="danger-btn" type="button" data-x="delete">この感想を削除</button>' : ''}
  `, (sheet) => {
    const date = sheet.querySelector('#n-date');
    const text = sheet.querySelector('#n-text');
    const ok = sheet.querySelector('[data-x="ok"]');
    const check = () => { ok.disabled = !(text.value.trim() && date.value); };
    text.addEventListener('input', check);
    date.addEventListener('input', check);
    check();
    sheet.querySelector('[data-x="cancel"]').addEventListener('click', closeSheet);
    ok.addEventListener('click', () => {
      if (ok.disabled) return;
      if (note) {
        note.date = date.value; note.text = text.value.trim();
      } else {
        s.notes.push({ id: uid(), date: date.value, text: text.value.trim(), createdAt: nowIso() });
        const sw = sheet.querySelector('#n-status');
        if (sw && sw.checked) s.status = 'first_done';
      }
      touch(s); save();
      closeSheet(); renderDetail(s);
    });
    const del = sheet.querySelector('[data-x="delete"]');
    if (del) del.addEventListener('click', () => {
      if (confirm('この感想を削除しますか？')) {
        s.notes = s.notes.filter((n) => n.id !== note.id);
        touch(s); save();
        closeSheet(); renderDetail(s);
      }
    });
    if (!note) setTimeout(() => text.focus(), 250);
  });
}

/* =========================================================
   タップ操作
   ========================================================= */
app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const id = el.dataset.id;
  const cur = (location.hash.match(/^#\/sitter\/(.+)$/) || [])[1];
  const s = cur ? getSitter(decodeURIComponent(cur)) : null;

  switch (act) {
    // 一覧
    case 'add': sitterSheet(null); break;
    case 'open': ui.fromList = true; location.hash = `#/sitter/${encodeURIComponent(id)}`; break;
    case 'tab': ui.cat = id; renderList(); break;
    case 'filter-status': ui.status = ui.status === id ? null : id; renderList(); break;
    case 'clear-status': ui.status = null; renderList(); break;
    case 'toggle-none': ui.showNone = !ui.showNone; renderList(); break;
    case 'done-next': {
      const sitter = getSitter(id);
      const t = sitter && sitter.todos.find((x) => x.id === el.dataset.todo);
      if (t) { t.done = true; t.doneAt = nowIso(); touch(sitter); save(); renderList(); }
      break;
    }
    // 詳細
    case 'back':
      if (ui.fromList) { ui.fromList = false; history.back(); } else location.hash = '#/';
      break;
    case 'edit': if (s) sitterSheet(s); break;
    case 'status':
      if (s && s.status !== id) { s.status = id; touch(s); save(); renderDetail(s); }
      break;
    case 'toggle-todo': {
      const t = s && s.todos.find((x) => x.id === id);
      if (t) { t.done = !t.done; t.doneAt = t.done ? nowIso() : null; touch(s); save(); renderDetail(s); }
      break;
    }
    case 'del-todo':
      if (s) { s.todos = s.todos.filter((x) => x.id !== id); touch(s); save(); renderDetail(s); }
      break;
    case 'toggle-done': ui.showDone = !ui.showDone; if (s) renderDetail(s); break;
    case 'write-note': if (s) noteSheet(s, null); break;
    case 'edit-note': {
      const n = s && s.notes.find((x) => x.id === id);
      if (n) noteSheet(s, n);
      break;
    }
  }
});

/* ---------- 起動 ---------- */
if (!location.hash) history.replaceState(null, '', '#/');
route();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
