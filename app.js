'use strict';

/* =========================================================
   にこサポアプリ（PWA・端末内保存）
   データは localStorage に JSON で保存する。
   ========================================================= */

const STORE_KEY = 'sitter-app.v1';
const DATA_VERSION = 2;

const CATEGORIES = [
  { id: 'famisapo', label: 'ファミサポ' },
  { id: 'poppins', label: 'ポピンズシッター' },
  { id: 'kidsline', label: 'キッズライン' },
];
// ステータスは3種。「進行中」はさらに3段階（stage）で管理する
const STATUSES = [
  { id: 'active', label: '進行中' },
  { id: 'on_hold', label: '保留' },
  { id: 'none', label: 'なし' },
];
const STAGES = [
  { id: 'contacting', label: '連絡中' },
  { id: 'arranging', label: '依頼調整中' },
  { id: 'first_done', label: '初回依頼済' },
];
const catLabel = (id) => (CATEGORIES.find((c) => c.id === id) || {}).label || '';
const statusLabel = (id) => (STATUSES.find((s) => s.id === id) || {}).label || '';
const stageLabel = (id) => (STAGES.find((s) => s.id === id) || {}).label || '';
const stageIndex = (id) => Math.max(0, STAGES.findIndex((s) => s.id === id));
// 一覧の並び：連絡中 → 依頼調整中 → 初回依頼済 → 保留 → なし
const sortKey = (s) => (s.status === 'active' ? stageIndex(s.stage) : s.status === 'on_hold' ? 3 : 4);
// 表示用のラベルと色
const displayLabel = (s) => (s.status === 'active' ? stageLabel(s.stage) : statusLabel(s.status));
const displayColor = (s) => `var(--s-${s.status === 'active' ? s.stage : s.status})`;

/* ---------- 保存 ---------- */
// 旧データ（依頼中／初回依頼済み の4種）を新しい形に移す
function migrate(data) {
  for (const s of data.sitters) {
    if (s.status === 'requesting') { s.status = 'active'; s.stage = 'contacting'; }
    else if (s.status === 'first_done') { s.status = 'active'; s.stage = 'first_done'; }
    if (!STAGES.some((x) => x.id === s.stage)) s.stage = 'contacting';
    if (!STATUSES.some((x) => x.id === s.status)) s.status = 'active';
    for (const t of s.todos) if (t.due === undefined) t.due = null;
  }
  data.version = DATA_VERSION;
  return data;
}
function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && Array.isArray(data.sitters)) return migrate(data);
    }
  } catch (e) { console.error(e); }
  return { version: DATA_VERSION, sitters: [] };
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
save(); // 移行した形で保存し直す

// ホーム画面のアプリのデータが勝手に消されないよう、永続化を依頼する
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}

/* ---------- ユーティリティ ---------- */
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const nowIso = () => new Date().toISOString();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayStr = () => ymd(new Date());
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
function fmtDate(s) {
  const dt = parseYmd(s);
  const thisYear = new Date().getFullYear();
  return `${dt.getFullYear() !== thisYear ? dt.getFullYear() + '年' : ''}${dt.getMonth() + 1}月${dt.getDate()}日（${WEEK[dt.getDay()]}）`;
}
// やることの日付：今日・明日・期限切れが分かる短い表示
function dueInfo(due) {
  if (!due) return null;
  const today = todayStr();
  const t = new Date(); t.setDate(t.getDate() + 1);
  const dt = parseYmd(due);
  const short = `${dt.getMonth() + 1}/${dt.getDate()}（${WEEK[dt.getDay()]}）`;
  if (due < today) return { text: `${short}・期限切れ`, cls: 'overdue' };
  if (due === today) return { text: '今日', cls: 'today' };
  if (due === ymd(t)) return { text: '明日', cls: '' };
  return { text: short, cls: '' };
}
function dueHtml(due, done) {
  const d = dueInfo(due);
  if (!d) return '';
  return `<span class="due ${done ? '' : d.cls}">${ICON.cal}${esc(d.text)}</span>`;
}
function fmtUpdated(iso) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}月${d.getDate()}日に更新`;
}
const getSitter = (id) => db.sitters.find((s) => s.id === id);
const touch = (s) => { s.updatedAt = nowIso(); };
// 未完了のやること：日付のあるものを日付順に先へ、日付なしは登録順で後ろへ
const openTodos = (s) => s.todos.filter((t) => !t.done).sort((a, b) => {
  if (a.due && b.due) return a.due.localeCompare(b.due) || a.createdAt.localeCompare(b.createdAt);
  if (a.due) return -1;
  if (b.due) return 1;
  return a.createdAt.localeCompare(b.createdAt);
});

const ICON = {
  plus: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M10 3v14M3 10h14"/></svg>',
  plusSmall: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M7 1v12M1 7h12"/></svg>',
  chev: '<svg width="8" height="14" viewBox="0 0 8 14" fill="none" stroke="var(--chev)" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M1 1l6 6-6 6"/></svg>',
  back: '<svg width="10" height="17" viewBox="0 0 10 17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 1.5L1.5 8.5l7 7"/></svg>',
  circle: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="10"/></svg>',
  checked: '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#3FBF8A"/><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  x: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12"/></svg>',
  down: '<svg width="14" height="8" viewBox="0 0 14 8" fill="none" stroke="var(--chev)" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M1 1l6 6 6-6"/></svg>',
  up: '<svg width="14" height="8" viewBox="0 0 14 8" fill="none" stroke="var(--chev)" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M1 7l6-6 6 6"/></svg>',
  cal: '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true" style="margin-right:3px;vertical-align:-1px"><rect x="1" y="2" width="10" height="9" rx="2"/><path d="M1 5h10M4 1v2M8 1v2"/></svg>',
};

/* ---------- 画面の状態 ---------- */
const ui = {
  cat: 'all',          // カテゴリタブ
  filter: null,        // 集計で絞り込み中（active / 各段階 / on_hold / none）
  showNone: false,     // 「なし」を表示
  showDone: false,     // 詳細：完了済みを表示
  newDue: '',          // 詳細：追加するやることの日付
};
const app = document.getElementById('app');
const sheetRoot = document.getElementById('sheet-root');

function matchesFilter(s, f) {
  if (!f) return true;
  if (f === 'active') return s.status === 'active';
  if (STAGES.some((x) => x.id === f)) return s.status === 'active' && s.stage === f;
  return s.status === f;
}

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
  ui.newDue = '';
  renderList();
}
window.addEventListener('hashchange', () => { closeSheet(); route(); window.scrollTo(0, 0); });

/* =========================================================
   一覧
   ========================================================= */
function sortSitters(list) {
  return [...list].sort((a, b) =>
    sortKey(a) - sortKey(b) || (b.updatedAt > a.updatedAt ? 1 : b.updatedAt < a.updatedAt ? -1 : 0));
}

function renderList() {
  const all = db.sitters;
  const inCat = ui.cat === 'all' ? all : all.filter((s) => s.category === ui.cat);
  const filtered = inCat.filter((s) => matchesFilter(s, ui.filter));
  const sorted = sortSitters(filtered);
  const active = sorted.filter((s) => s.status !== 'none');
  const none = sorted.filter((s) => s.status === 'none');
  // 「なし」で絞り込んでいるときは折りたたまない
  const foldNone = ui.filter !== 'none';

  const total = inCat.length;
  const n = (f) => inCat.filter((s) => matchesFilter(s, f)).length;
  const segs = [...STAGES.map((x) => ({ id: x.id, n: n(x.id) })), { id: 'on_hold', n: n('on_hold') }, { id: 'none', n: n('none') }];
  const countBtn = (id, label) => `
    <button class="count" data-act="filter" data-id="${id}" aria-pressed="${ui.filter === id}">
      <b style="--dot:var(--s-${id})">${n(id)}</b><span>${label}</span>
    </button>`;

  const summary = `
    <section class="card summary" aria-label="ステータスの集計">
      <div class="summary-top">
        <strong>候補 ${total}人</strong>
        ${ui.filter ? `<button class="text-btn" data-act="clear-filter">絞り込みを解除</button>` : ''}
      </div>
      <div class="bar" aria-hidden="true">
        ${segs.filter((c) => c.n > 0).map((c) => `<span style="width:${(c.n / total) * 100}%;background:var(--s-${c.id})"></span>`).join('')}
      </div>
      <div class="counts">
        <div class="count-group">
          <button class="group-label" data-act="filter" data-id="active" aria-pressed="${ui.filter === 'active'}">進行中 ${n('active')}人</button>
          <div class="stage-counts">${STAGES.map((x) => countBtn(x.id, x.label)).join('')}</div>
        </div>
        ${countBtn('on_hold', '保留')}
        ${countBtn('none', 'なし')}
      </div>
    </section>`;

  const tabs = `
    <nav class="tabs" aria-label="カテゴリ">
      ${[{ id: 'all', label: 'すべて' }, ...CATEGORIES].map((c) => {
        const cnt = c.id === 'all' ? all.length : all.filter((s) => s.category === c.id).length;
        return `<button class="tab" data-act="tab" data-id="${c.id}" aria-pressed="${ui.cat === c.id}">${c.label} <small>${cnt}</small></button>`;
      }).join('')}
    </nav>`;

  let body;
  if (all.length === 0) {
    body = `<div class="card empty">まだ担当者がいません。<br>右上の＋ボタンから、候補のシッターさんを追加しましょう。<br><button class="btn" data-act="add">担当者を追加</button></div>`;
  } else if (sorted.length === 0) {
    body = `<div class="card empty">この条件の担当者はいません</div>`;
  } else {
    const shownNone = ui.showNone ? none : [];
    body = `
      <div class="section-head"><h2><span class="mark">${foldNone ? `候補 ${active.length}人` : `${sorted.length}人`}</span></h2><span class="saved">ステータス順</span></div>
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

function stepsHtml(s) {
  if (s.status !== 'active') return '';
  const i = stageIndex(s.stage);
  return `<span class="steps" aria-label="3段階中${i + 1}段階目">${STAGES.map((_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</span>`;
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
        <span class="badge-wrap">
          <span class="badge" style="background:${displayColor(s)}">${displayLabel(s)}</span>
          ${stepsHtml(s)}
        </span>
        ${ICON.chev}
      </button>
      ${s.status === 'none'
        ? (s.reason ? `<div class="reason">理由：${esc(s.reason)}</div>` : '<div style="height:8px"></div>')
        : `<div class="next">
            <span class="next-tag">つぎ</span>
            ${next
              ? `<span class="next-text">${esc(next.text)}</span>
                 ${dueHtml(next.due)}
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
  const done = s.todos.filter((t) => t.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
  const notes = [...s.notes].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  const si = stageIndex(s.stage);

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
          ${STATUSES.map((st) => {
            const on = s.status === st.id;
            const bg = st.id === 'active' ? `var(--s-${s.stage})` : `var(--s-${st.id})`;
            return `<button data-act="status" data-id="${st.id}" aria-pressed="${on}" style="${on ? `background:${bg}` : ''}">${st.label}</button>`;
          }).join('')}
        </div>
        ${s.status === 'active' ? `
          <div class="card">
            <div class="stepper" role="group" aria-label="進行中の段階">
              ${STAGES.map((x, k) => `
                <button class="step ${k < si ? 'past' : ''}" data-act="stage" data-id="${x.id}" aria-pressed="${k === si}" style="--stc:var(--s-${x.id})">
                  <span class="num">${k + 1}</span>${x.label.replace('依頼済', '<wbr>依頼済').replace('調整中', '<wbr>調整中')}
                </button>`).join('')}
            </div>
            <p class="stage-hint">タップして段階を切り替えられます</p>
          </div>` : ''}
        ${s.status === 'on_hold' ? `<p class="hint">「進行中」に戻すと「${stageLabel(s.stage)}」から再開します。</p>` : ''}
        ${s.status === 'none' ? `
          <div class="card field-row">
            <input id="reason" type="text" placeholder="理由（例：日程が合わない）" aria-label="「なし」の理由" value="${esc(s.reason || '')}" maxlength="100">
          </div>` : ''}
      </section>

      <section class="group">
        <h2><span class="mark">つぎやること</span></h2>
        <div class="card" style="overflow:hidden">
          ${open.map((t) => todoHtml(t)).join('')}
          <form class="todo-add" id="todo-form">
            <div class="field-row">
              <input id="todo-input" type="text" placeholder="やることを追加" aria-label="やることを追加" enterkeyhint="done" maxlength="200">
              <button class="add-btn" type="submit" disabled>追加</button>
            </div>
            <div class="date-row">
              <label class="date-chip ${ui.newDue ? 'set' : ''}">
                ${ICON.cal}<span>${ui.newDue ? esc(fmtDate(ui.newDue)) : '日付を入れる（任意）'}</span>
                <input id="todo-due" type="date" aria-label="やることの日付" value="${ui.newDue}">
              </label>
              ${ui.newDue ? `<button type="button" class="date-clear" id="todo-due-clear" aria-label="日付を消す">${ICON.x}</button>` : ''}
            </div>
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
  // やることの追加（日付は任意）
  const form = document.getElementById('todo-form');
  const input = document.getElementById('todo-input');
  const addBtn = form.querySelector('button[type="submit"]');
  const due = document.getElementById('todo-due');
  input.addEventListener('input', () => { addBtn.disabled = !input.value.trim(); });
  due.addEventListener('click', () => { try { due.showPicker(); } catch (e) { /* 対応していない端末はそのまま */ } });
  due.addEventListener('change', () => {
    const keep = input.value;
    ui.newDue = due.value;
    renderDetail(s);
    const i2 = document.getElementById('todo-input');
    i2.value = keep;
    i2.dispatchEvent(new Event('input'));
  });
  const clear = document.getElementById('todo-due-clear');
  if (clear) clear.addEventListener('click', () => {
    const keep = input.value;
    ui.newDue = '';
    renderDetail(s);
    const i2 = document.getElementById('todo-input');
    i2.value = keep;
    i2.dispatchEvent(new Event('input'));
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    s.todos.push({ id: uid(), text, due: ui.newDue || null, done: false, createdAt: nowIso(), doneAt: null });
    ui.newDue = '';
    touch(s); save();
    renderDetail(s);
    document.getElementById('todo-input').focus();
  });
}

function todoHtml(t) {
  return `
    <div class="todo ${t.done ? 'done' : ''}">
      <button class="check" data-act="toggle-todo" data-id="${t.id}" aria-pressed="${t.done}" aria-label="${t.done ? '未完了に戻す' : '完了にする'}">${t.done ? ICON.checked : ICON.circle}</button>
      <button class="todo-body" data-act="edit-todo" data-id="${t.id}" aria-label="「${esc(t.text)}」を編集">
        <span class="t">${esc(t.text)}</span>
        ${dueHtml(t.due, t.done)}
      </button>
      <button class="del" data-act="del-todo" data-id="${t.id}" aria-label="「${esc(t.text)}」を削除">${ICON.x}</button>
    </div>`;
}

/* =========================================================
   シート（追加・編集・感想・やること）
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
      <div class="card field-row date-field"><span class="label" style="padding:0">日付</span><input id="f-due" type="date" aria-label="最初のつぎやることの日付"></div>
      <p class="hint">ステータスは「進行中・連絡中」から始まります。あとで詳細画面から変更できます。</p>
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
        const firstDue = sheet.querySelector('#f-due').value || null;
        const s = {
          id: uid(), name: name.value.trim(), category: cat, status: 'active', stage: 'contacting', reason: '',
          todos: first ? [{ id: uid(), text: first, due: firstDue, done: false, createdAt: t, doneAt: null }] : [],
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

// つぎやることを編集（内容・日付・削除）
function todoSheet(s, t) {
  openSheet(`
    <div class="sheet-bar">
      <button type="button" data-x="cancel">キャンセル</button>
      <h2>やることを編集</h2>
      <button type="button" data-x="ok">保存</button>
    </div>
    <p class="label">内容</p>
    <div class="card field-row"><input id="t-text" type="text" aria-label="やることの内容" maxlength="200" value="${esc(t.text)}"></div>
    <p class="label">日付（任意）</p>
    <div class="card field-row date-field">
      <input id="t-due" type="date" aria-label="やることの日付" value="${t.due || ''}">
      <button type="button" class="date-clear" data-x="clear" aria-label="日付を消す">${ICON.x}</button>
    </div>
    <button class="danger-btn" type="button" data-x="delete">このやることを削除</button>
  `, (sheet) => {
    const text = sheet.querySelector('#t-text');
    const due = sheet.querySelector('#t-due');
    const ok = sheet.querySelector('[data-x="ok"]');
    text.addEventListener('input', () => { ok.disabled = !text.value.trim(); });
    sheet.querySelector('[data-x="clear"]').addEventListener('click', () => { due.value = ''; });
    sheet.querySelector('[data-x="cancel"]').addEventListener('click', closeSheet);
    ok.addEventListener('click', () => {
      if (!text.value.trim()) return;
      t.text = text.value.trim();
      t.due = due.value || null;
      touch(s); save();
      closeSheet(); renderDetail(s);
    });
    sheet.querySelector('[data-x="delete"]').addEventListener('click', () => {
      s.todos = s.todos.filter((x) => x.id !== t.id);
      touch(s); save();
      closeSheet(); renderDetail(s);
    });
  });
}

// 感想を書く / 編集（F5・F9）
function noteSheet(s, note) {
  // 進行中で、まだ「初回依頼済」になっていないときだけスイッチを出す
  const showSwitch = !note && s.status === 'active' && s.stage !== 'first_done';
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
        <span>ステータスを「初回依頼済」にする</span>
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
        if (sw && sw.checked) s.stage = 'first_done';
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
    case 'filter': ui.filter = ui.filter === id ? null : id; renderList(); break;
    case 'clear-filter': ui.filter = null; renderList(); break;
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
    case 'stage':
      if (s && s.stage !== id) { s.stage = id; touch(s); save(); renderDetail(s); }
      break;
    case 'toggle-todo': {
      const t = s && s.todos.find((x) => x.id === id);
      if (t) { t.done = !t.done; t.doneAt = t.done ? nowIso() : null; touch(s); save(); renderDetail(s); }
      break;
    }
    case 'edit-todo': {
      const t = s && s.todos.find((x) => x.id === id);
      if (t) todoSheet(s, t);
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
