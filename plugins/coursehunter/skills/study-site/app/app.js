/* study-site app — vanilla JS, no build step. Data: /data/plan.json, /data/questions/*.json; state via /api. */
'use strict';

const S = {
  plan: null, topics: {}, itemMap: {}, banks: {}, qmap: {}, index: null,
  progress: null, answers: {}, feedback: {}, grader: { available: false, harness: 'claude' },
  grading: new Set(), gradingAll: false,
  session: null, online: true, saveTimer: null, lastAction: Date.now(),
};
function autoGradePref() { try { return localStorage.getItem('study-autograde') === '1'; } catch (e) { return false; } }
function setAutoGradePref(v) { try { localStorage.setItem('study-autograde', v ? '1' : '0'); } catch (e) { /* */ } }
function graderHarness() { try { return localStorage.getItem('study-harness') || S.grader.harness || 'claude'; } catch (e) { return S.grader.harness || 'claude'; } }
function setGraderHarness(v) { try { localStorage.setItem('study-harness', v); } catch (e) { /* */ } }
const app = document.getElementById('app');
const GRADE_LABEL = { again: 'Again', hard: 'Hard', good: 'Good', easy: 'Easy' };
const MASTERED = 21; // days

/* ---------------------------------------------------------------- utils */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const dstr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => dstr(new Date());
const parseD = (s) => { if (!s) return new Date(); const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return dstr(d); };
const diffDays = (a, b) => Math.round((parseD(a) - parseD(b)) / 86400000);
const fmtDate = (s) => (s ? parseD(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
const plural = (n, one, few, many) => (Math.abs(n) === 1 ? one : many);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); }
function qs() { const q = location.hash.split('?')[1] || ''; return Object.fromEntries(new URLSearchParams(q)); }

/* ---------------------------------------------------------------- markdown (small, safe) */
function linkHref(u, base) {
  if (/^https?:\/\//i.test(u)) return { href: u, ext: true };
  if (u.startsWith('#')) return { href: u, ext: false };
  if (u.startsWith('/files/')) return { href: `#/doc?path=${encodeURIComponent(u.slice(7))}`, ext: false };
  if (/^[\w./-]+\.(md|txt)(#.*)?$/i.test(u) && base !== undefined) {
    const parts = (base ? base.split('/') : []).concat(u.split('#')[0].split('/'));
    const outp = [];
    for (const p of parts) { if (p === '..') outp.pop(); else if (p && p !== '.') outp.push(p); }
    return { href: `#/doc?path=${encodeURIComponent(outp.join('/'))}`, ext: false };
  }
  if (u.startsWith('/')) return { href: u, ext: true };
  return null;
}
function inline(s, opt = {}) {
  const codes = [];
  s = String(s).replace(/`([^`]+)`/g, (m, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => {
    const l = linkHref(u.replace(/&amp;/g, '&'), opt.base);
    if (!l) return t;
    return `<a href="${esc(l.href)}"${l.ext ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>');
  s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => `<code>${esc(codes[+i])}</code>`);
  return s;
}
const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
function mdList(lines, opt) {
  const base = lines[0].match(/^\s*/)[0].length;
  const ordered = /^\s*\d+[.)]/.test(lines[0]);
  const items = [];
  let cur = null;
  for (const l of lines) {
    const m = l.match(LIST_RE);
    if (m && m[1].length <= base + 1) { cur = { text: m[3], sub: [] }; items.push(cur); } else if (cur) cur.sub.push(l);
  }
  const li = items.map((it) => {
    let sub = '';
    if (it.sub.length) {
      const k = it.sub.findIndex((l) => LIST_RE.test(l));
      const text = (k === -1 ? it.sub : it.sub.slice(0, k)).map((s) => s.trim()).filter(Boolean).join(' ');
      if (text) sub += `<p>${inline(text, opt)}</p>`;
      if (k !== -1) sub += mdList(it.sub.slice(k), opt);
    }
    const t = it.text.replace(/^\[( |x|X)\]\s+/, (m, c) => (c.trim() ? '☑ ' : '☐ '));
    return `<li>${inline(t, opt)}${sub}</li>`;
  }).join('');
  return ordered ? `<ol>${li}</ol>` : `<ul>${li}</ul>`;
}
function md(src, opt = {}) {
  const lines = String(src ?? '').replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  const splitRow = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*```/.test(l)) {
      i++; const buf = [];
      while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
      i++; out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`); continue;
    }
    if (/^\s*$/.test(l)) { i++; continue; }
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)$/))) { out.push(`<h${m[1].length}>${inline(m[2], opt)}</h${m[1].length}>`); i++; continue; }
    if (/^\s*(---+|\*\*\*+)\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(l)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${md(buf.join('\n'), opt)}</blockquote>`); continue;
    }
    if (l.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const head = splitRow(l); i += 2; const rows = [];
      while (i < lines.length && lines[i].includes('|') && !/^\s*$/.test(lines[i])) rows.push(splitRow(lines[i++]));
      out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c, opt)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c, opt)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    if (LIST_RE.test(l)) {
      const buf = [];
      while (i < lines.length && (LIST_RE.test(lines[i]) || (/^\s+\S/.test(lines[i]) && buf.length))) buf.push(lines[i++]);
      out.push(mdList(buf, opt)); continue;
    }
    const buf = [];
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^\s*(```|#{1,4}\s|>)/.test(lines[i]) && !LIST_RE.test(lines[i])) buf.push(lines[i++]);
    if (!buf.length) buf.push(lines[i++]);
    out.push(`<p>${inline(buf.join(' '), opt)}</p>`);
  }
  return out.join('');
}

/* ---------------------------------------------------------------- data & persistence */
async function getJSON(url) { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); }
function defaults() {
  return { version: 1, items: {}, notes: {}, srs: {}, activity: {}, algo: { solved: 0, log: [] },
    settings: { dailyNew: S.plan?.dailyNewQuestions || 20 } };
}
async function load() {
  S.plan = await getJSON('/data/plan.json');
  S.topics = {}; S.itemMap = {};
  for (const t of S.plan.topics || []) S.topics[t.id] = t;
  for (const w of S.plan.weeks || []) for (const it of w.items || []) S.itemMap[it.id] = { it, week: w };
  try {
    const st = await getJSON('/api/state');
    S.progress = Object.assign(defaults(), st.progress || {});
    S.answers = st.answers || {}; S.feedback = st.feedback || {};
    S.grader = st.grader || { available: false, harness: 'claude' };
  } catch (e) {
    S.online = false;
    let local = null; try { local = JSON.parse(localStorage.getItem(`study-progress-${S.plan.id}`) || 'null'); } catch (_) { /* */ }
    S.progress = Object.assign(defaults(), local || {});
  }
  for (const k of ['items', 'notes', 'srs', 'activity']) S.progress[k] ||= {};
  S.progress.algo ||= { solved: 0, log: [] };
  S.progress.settings ||= { dailyNew: S.plan.dailyNewQuestions || 20 };
  try { S.index = await getJSON('/data/questions/index.json'); } catch (e) { S.index = { banks: [] }; }
  await Promise.all((S.index.banks || []).map(async (b) => {
    try {
      const bank = await getJSON(`/data/questions/${b.topic}.json`);
      S.banks[b.topic] = bank;
      for (const q of bank.questions) S.qmap[q.id] = { q, topic: b.topic };
    } catch (e) { console.warn('bank failed', b.topic, e); }
  }));
}
function save() {
  S.progress.updatedAt = new Date().toISOString();
  try { localStorage.setItem(`study-progress-${S.plan.id}`, JSON.stringify(S.progress)); } catch (e) { /* */ }
  setSave('…');
  clearTimeout(S.saveTimer);
  S.saveTimer = setTimeout(async () => {
    try {
      const r = await fetch('/api/progress', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(S.progress) });
      if (!r.ok) throw new Error(r.status);
      S.online = true;
      const now = new Date();
      setSave(`Saved ${pad(now.getHours())}:${pad(now.getMinutes())}`);
    } catch (e) { S.online = false; setSave('Server offline — saved in this browser', true); }
  }, 450);
}
function setSave(t, err) { const el = document.getElementById('save-status'); el.textContent = t; el.classList.toggle('err', !!err); }
async function postAnswer(qid, text, self, points, existingAt = null) {
  const entry = { at: existingAt || new Date().toISOString(), text, self, points };
  try {
    const body = { qid, text, self, points };
    if (existingAt) body.at = existingAt;
    const r = await fetch('/api/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json(); entry.at = j.at || entry.at;
  } catch (e) { toast('The answer was not saved on the server'); }
  const arr = (S.answers[qid] ||= []);
  const idx = existingAt ? arr.findIndex((x) => x.at === existingAt) : -1;
  if (idx >= 0) arr[idx] = entry; else arr.push(entry);
  return entry.at;
}
async function requestGrade(qid, opts = {}) {
  if (!S.grader?.available || S.grading.has(qid)) return;
  S.grading.add(qid);
  const route = (location.hash || '#/').split('?')[0];
  if (route === '#/quiz' || route === '#/review') rerenderQuiz(); else if (route === '#/answers') render();
  try {
    const body = { qid, harness: graderHarness() };
    if (opts.text) body.text = opts.text;
    if (opts.points) body.points = opts.points;
    const r = await fetch('/api/grade', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok || !j.ok || !j.feedback) throw new Error(j.error || 'Grading failed');
    if (j.at && opts.text) {
      const arr = (S.answers[qid] ||= []);
      if (!arr.some((x) => x.at === j.at)) arr.push({ at: j.at, text: opts.text, self: null, points: opts.points || [] });
      if (S.session?.cur?.qid === qid) S.session.cur.savedAt = j.at;
    }
    S.feedback[qid] = j.feedback;
    toast(`AI grade: ${j.feedback.score}/10 (${graderHarness()})`);
  } catch (e) {
    toast(`AI grading error: ${e.message}`);
  } finally {
    S.grading.delete(qid);
    const curRoute = (location.hash || '#/').split('?')[0];
    if (curRoute === '#/quiz' || curRoute === '#/review') rerenderQuiz();
    else if (curRoute === '#/answers') render();
    else renderNav();
  }
}
async function requestGradeAll() {
  if (!S.grader?.available || S.gradingAll) return;
  S.gradingAll = true; render();
  try {
    const r = await fetch('/api/grade', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ all: true, harness: graderHarness() }) });
    const j = await r.json();
    if (j.graded) Object.assign(S.feedback, j.graded);
    const okCount = Object.keys(j.graded || {}).length;
    const errCount = Object.keys(j.errors || {}).length;
    toast(errCount ? `Graded ${okCount}, ${errCount} failed` : `Graded ${okCount} answer${okCount === 1 ? '' : 's'}`);
  } catch (e) {
    toast(`AI grading error: ${e.message}`);
  } finally {
    S.gradingAll = false; render();
  }
}
function act(field, n = 1) {
  const a = (S.progress.activity[today()] ||= { reviews: 0, new: 0, correct: 0, minutes: 0, items: 0 });
  a[field] = (a[field] || 0) + n;
}

/* ---------------------------------------------------------------- plan helpers */
const isSelfPaced = () => S.plan?.mode === 'self-paced';
const isInterview = () => S.plan?.gradingStyle === 'interview';
const unitName = (plural = false) => {
  const s = S.plan?.unitLabel || (isSelfPaced() ? 'Module' : 'Week');
  return plural ? (s.endsWith('s') ? s : s + 's') : s;
};
function weekOf(n) { return S.plan.weeks.find((w) => w.n === n); }
function phaseOf(n) { return (S.plan.phases || []).find((p) => n >= p.weeks[0] && n <= p.weeks[1]); }
const isElectiveWeek = (n) => !!phaseOf(n)?.elective;
const isDone = (id) => !!S.progress.items[id]?.done;
function itemFrac(it) {
  if (isDone(it.id)) return 1;
  const t = it.tasks || [];
  return t.length ? t.filter((x) => isDone(x.id)).length / t.length : 0;
}
function weekStats(w) {
  const req = w.items.filter((it) => !it.optional);
  const pool = req.length ? req : w.items;
  let total = 0, done = 0;
  for (const it of pool) { const h = it.hours || 1; total += h; done += h * itemFrac(it); }
  return { total, done, frac: total ? done / total : 0 };
}
function planStats() {
  let total = 0, done = 0, elTotal = 0, elDone = 0;
  let coreDoneMods = 0, coreTotalMods = 0, elDoneMods = 0, elTotalMods = 0;
  for (const w of S.plan.weeks) {
    const s = weekStats(w);
    if (isElectiveWeek(w.n)) {
      elTotal += s.total; elDone += s.done; elTotalMods++;
      if (s.frac >= 1) elDoneMods++;
    } else {
      total += s.total; done += s.done; coreTotalMods++;
      if (s.frac >= 1) coreDoneMods++;
    }
  }
  return { total, done, frac: total ? done / total : 0, elTotal, elDone, coreDoneMods, coreTotalMods, elDoneMods, elTotalMods };
}
function currentWeek() {
  if (isSelfPaced()) {
    const core = S.plan.weeks.find((w) => !isElectiveWeek(w.n) && weekStats(w).frac < 1);
    if (core) return core.n;
    const el = S.plan.weeks.find((w) => isElectiveWeek(w.n) && weekStats(w).frac < 1);
    return el ? el.n : S.plan.weeks.length;
  }
  const d = diffDays(today(), S.plan.start);
  if (d < 0) return 0;
  return Math.min(S.plan.weeks.length, Math.floor(d / 7) + 1);
}
function setDone(id, val) {
  if (val) { S.progress.items[id] = { done: true, at: new Date().toISOString() }; act('items'); } else delete S.progress.items[id];
  save();
}

/* ---------------------------------------------------------------- SRS (SM-2, Anki-style grades) */
function schedule(qid, grade, opts = {}) {
  const p = S.progress;
  const prev = p.srs[qid];
  const isNew = !prev;
  const now = Date.now();
  const mins = Math.min(now - S.lastAction, 5 * 60000) / 60000; S.lastAction = now;
  act('reviews'); if (isNew) act('new'); if (grade !== 'again') act('correct'); act('minutes', +mins.toFixed(2));
  if (opts.cram && prev && prev.due > today()) { save(); return; } // cramming does not reschedule cards that aren't due
  let { ease = 2.5, interval = 0, reps = 0, lapses = 0 } = prev || {};
  if (grade === 'again') { if (reps > 0) lapses++; reps = 0; interval = 0; ease = Math.max(1.3, ease - 0.2); }
  else if (grade === 'hard') { interval = reps === 0 ? 1 : Math.max(interval + 1, Math.round(interval * 1.2)); ease = Math.max(1.3, ease - 0.15); reps++; }
  else if (grade === 'good') { interval = reps === 0 ? 1 : reps === 1 ? 3 : Math.max(interval + 1, Math.round(interval * ease)); reps++; }
  else { interval = reps === 0 ? 4 : Math.max(interval + 2, Math.round(interval * ease * 1.3)); ease += 0.15; reps++; }
  p.srs[qid] = { ease: +ease.toFixed(2), interval, reps, lapses, due: addDays(today(), interval), last: new Date().toISOString(), lastGrade: grade };
  save();
}
function cardState(qid) {
  const s = S.progress.srs[qid];
  if (!s) return 'new';
  if (s.interval >= MASTERED) return 'mastered';
  return 'learning';
}
const isDue = (qid) => { const s = S.progress.srs[qid]; return !!s && s.due <= today(); };
function topicQids(t) { return (S.banks[t]?.questions || []).map((q) => q.id); }
function topicStats(t) {
  const ids = topicQids(t);
  const st = { total: ids.length, new: 0, learning: 0, mastered: 0, due: 0, seen: 0, okLast: 0 };
  for (const id of ids) {
    const c = cardState(id); st[c]++;
    if (isDue(id)) st.due++;
    const s = S.progress.srs[id];
    if (s) { st.seen++; if (s.lastGrade !== 'again') st.okLast++; }
  }
  st.mastery = st.total ? (st.mastered + st.learning * 0.4) / st.total : 0;
  return st;
}
function unlockedTopics() {
  const cw = Math.max(1, currentWeek());
  return (S.plan.topics || []).filter((t) => {
    if (!S.banks[t.id]) return false;
    if (!t.weeks || t.weeks[0] <= cw) return true;
    if (isSelfPaced()) {
      for (let n = t.weeks[0]; n <= (t.weeks[1] ?? t.weeks[0]); n++) {
        const w = weekOf(n);
        if (w && w.items.some((it) => isDone(it.id))) return true;
      }
    }
    return false;
  }).map((t) => t.id);
}
function newToday() { return S.progress.activity[today()]?.new || 0; }
function newQuota() { return Math.max(0, (S.progress.settings.dailyNew || 20) - newToday()); }
function orderNew(ids) {
  const order = Object.fromEntries((S.plan.topics || []).map((t, i) => [t.id, i]));
  return ids.sort((a, b) => {
    const A = S.qmap[a], B = S.qmap[b];
    // highest priority first, then plan order, then easier first
    return ((B.q.freq || 2) - (A.q.freq || 2)) || (order[A.topic] - order[B.topic]) || (A.q.difficulty - B.q.difficulty) || a.localeCompare(b);
  });
}
function itemQids(it) { return (it?.questions || []).filter((id) => S.qmap[id]); }
function itemQuizStats(it) {
  const ids = itemQids(it);
  const st = { total: ids.length, seen: 0, new: 0, learning: 0, mastered: 0, due: 0, nextDue: null };
  for (const id of ids) {
    const c = cardState(id); st[c]++;
    if (c !== 'new') st.seen++;
    const s = S.progress.srs[id];
    if (s) {
      if (s.due <= today()) st.due++;
      else if (!st.nextDue || s.due < st.nextDue) st.nextDue = s.due;
    }
  }
  return st;
}
function courseGateMaps() {
  const owners = {}; const topicCourses = {};
  const cw = Math.max(1, currentWeek());
  for (const w of S.plan.weeks || []) {
    for (const it of w.items || []) {
      if (it.optional || (it.kind !== 'course' && it.kind !== 'reading')) continue;
      for (const qid of it.questions || []) (owners[qid] ||= []).push(it.id);
      if ((isSelfPaced() || w.n <= cw) && it.topics?.length) (topicCourses[it.topics[0]] ||= []).push(it.id);
    }
  }
  return { owners, topicCourses };
}
function isNewCardUnlocked(qid, unlockedSet, owners, topicCourses) {
  const entry = S.qmap[qid]; if (!entry) return false;
  const courseIds = owners[qid];
  if (courseIds && courseIds.length) return courseIds.some((id) => isDone(id));
  if (!unlockedSet.has(entry.topic)) return false;
  const tCourses = topicCourses[entry.topic];
  if (tCourses && tCourses.length) return tCourses.some((id) => isDone(id));
  return true;
}
function dailyQueue() {
  const all = Object.keys(S.qmap);
  const due = all.filter(isDue).sort((a, b) => S.progress.srs[a].due.localeCompare(S.progress.srs[b].due));
  const unlocked = new Set(unlockedTopics());
  const { owners, topicCourses } = courseGateMaps();
  // round-robin new cards across unlocked topics so one topic doesn't eat the quota
  const byTopic = {};
  for (const id of orderNew(all.filter((id) => !S.progress.srs[id] && isNewCardUnlocked(id, unlocked, owners, topicCourses)))) {
    (byTopic[S.qmap[id].topic] ||= []).push(id);
  }
  const fresh = []; const lists = Object.values(byTopic); let k = 0;
  while (fresh.length < newQuota() && lists.some((l) => l.length)) { const l = lists[k++ % lists.length]; if (l.length) fresh.push(l.shift()); }
  return { due, fresh };
}
function totalDue() { return Object.keys(S.qmap).filter(isDue).length; }

/* ---------------------------------------------------------------- nav */
function renderNav() {
  const due = totalDue();
  const pending = pendingFeedback().length;
  const cw = currentWeek();
  const r = location.hash || '#/';
  const route = r.split('?')[0];
  const a = (href, label, extra = '') => {
    const active = route === href || (href !== '#/' && route.startsWith(href + '/'));
    return `<a href="${href}" class="${active ? 'active' : ''}">${label}${extra}</a>`;
  };
  let h = a('#/', 'Overview')
    + a('#/review', 'Review', `<span class="count ${due ? 'hot' : ''}">${due || ''}</span>`)
    + a('#/topics', 'Topics')
    + a('#/answers', 'My answers', pending ? `<span class="count">${pending}</span>` : '')
    + a('#/stats', 'Stats')
    + a('#/settings', 'Settings')
    + `<div class="nav-label">${esc(unitName(true))}</div>`;
  for (const w of S.plan.weeks) {
    const st = weekStats(w); const pct = Math.round(st.frac * 100);
    h += `<a href="#/week/${w.n}" class="wk ${w.n === cw ? 'now' : ''} ${route === `#/week/${w.n}` ? 'active' : ''}" title="${esc(w.title)}${isElectiveWeek(w.n) ? ' (Elective)' : ''}">${esc(unitName(false))} ${w.n}<span class="count">${pct ? pct + '%' : ''}</span></a>`;
  }
  if ((S.plan.links || []).length) {
    h += '<div class="nav-label">Materials</div>';
    for (const l of S.plan.links) {
      const li = linkHref(l.url, '');
      if (li) h += `<a href="${esc(li.href)}"${li.ext ? ' target="_blank" rel="noopener"' : ''}>${esc(l.title)}</a>`;
    }
  }
  document.getElementById('nav').innerHTML = h;
  const td = document.getElementById('topbar-due');
  td.textContent = due ? `${due} due` : '';
}

/* ---------------------------------------------------------------- views */
const KIND = { course: 'Course', project: 'Project', practice: 'Practice', reading: 'Reading', milestone: 'Milestone' };
const tcolor = (c) => `var(--c-${['teal', 'blue', 'violet', 'pink', 'amber'].includes(c) ? c : 'blue'})`;

function viewHome() {
  const cw = currentWeek(); const ps = planStats(); const W = S.plan.weeks.length;
  let when;
  if (isSelfPaced()) {
    when = ps.elTotalMods
      ? `Self-paced · ${unitName(false)} ${cw} of ${W} · ${ps.coreDoneMods} of ${ps.coreTotalMods} core done`
      : `Self-paced · ${unitName(false)} ${cw} of ${W} · ${ps.coreDoneMods} done`;
  } else {
    const dayN = diffDays(today(), S.plan.start) + 1;
    const totalDays = diffDays(S.plan.end || addDays(S.plan.start, W * 7 - 1), S.plan.start) + 1;
    when = dayN < 1 ? `Starts in ${1 - dayN} ${plural(1 - dayN, 'day', 'days', 'days')}, ${fmtDate(S.plan.start)}` : dayN > totalDays ? 'Plan finished' : `Week ${cw} of ${W} · day ${dayN} of ${totalDays}`;
  }
  const { due, fresh } = dailyQueue();
  const totalQ = Object.keys(S.qmap).length; const learned = Object.keys(S.progress.srs).filter((k) => S.qmap[k]).length;
  const wk = weekOf(Math.max(1, cw));
  const nPh = (S.plan.phases || []).length;
  const todayAct = S.progress.activity[today()] || {};
  const hrsLabel = ps.elTotal
    ? `${Number(ps.done.toFixed(2))} of ${Number(ps.total.toFixed(2))} core h${ps.elDone ? ` · +${Math.round(ps.elDone)}h elect.` : ''}`
    : `${Number(ps.done.toFixed(2))} of ${Number(ps.total.toFixed(2))} h`;
  let h = `<div class="page-head"><div><div class="over">${esc(when)}</div><h1>${esc(S.plan.title)}</h1><p class="sub">${esc(S.plan.subtitle || '')}</p></div>
    <div class="big-num"><b>${Math.round(ps.frac * 100)}%</b><span>${esc(hrsLabel)}</span></div></div>`;
  h += `<h2>Today</h2><div class="group"><div class="stats" style="--n:3">
      <div class="stat"><b>${due.length + fresh.length}</b><span>questions: ${due.length} due, ${fresh.length} new</span></div>
      <div class="stat"><b>${streak()} <small>${plural(streak(), 'day', 'days', 'days')}</small></b><span>streak</span></div>
      <div class="stat"><b>${learned} <small>of ${totalQ}</small></b><span>questions started</span></div></div>
    <div class="group-foot" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
      ${due.length + fresh.length ? '<a class="btn primary" href="#/review">Start review</a>' : ((todayAct.reviews || 0) ? '<span class="muted">All done for today.</span>' : `<a class="btn tinted" href="#/week/${Math.max(1, cw)}">Open ${esc(unitName(false).toLowerCase())} ${Math.max(1, cw)}</a><span class="faint small">Check off a course or click Check understanding to unlock its cards</span>`)}
      ${(todayAct.reviews || 0) || (due.length + fresh.length) ? `<span class="faint small">Today: ${todayAct.reviews || 0} ${plural(todayAct.reviews || 0, 'answer', 'answers', 'answers')}, ${Math.round(todayAct.minutes || 0)} min</span>` : ''}</div></div>`;
  h += `<h2>${esc(unitName(true))}</h2><div class="group" style="padding:20px"><div class="timeline" style="--n:${W}">${S.plan.weeks.map((w) => `<a class="tl ${w.n === cw ? 'now' : ''}" href="#/week/${w.n}" title="${esc(w.title)}${isElectiveWeek(w.n) ? ' (Elective)' : ''}" style="--p:${Math.round(weekStats(w).frac * 100)}%"><i></i>${w.n}</a>`).join('')}</div>`
    + (nPh ? `<div class="phases" style="--n:${W}">${S.plan.phases.map((p) => `<div class="phase" style="grid-column:${p.weeks[0]} / ${p.weeks[1] + 1}">${esc(p.title)}</div>`).join('')}</div>` : '') + '</div>';
  const ws = weekStats(wk);
  const curLabel = isSelfPaced() ? `Current ${unitName(false).toLowerCase()}` : (cw ? 'This week' : 'First week');
  h += `<h2>${esc(curLabel)}<span class="aside">${esc(wk.title)} · ${Number(ws.done.toFixed(2))} of ${Number(ws.total.toFixed(2))} h</span></h2>
    <div class="group">${wk.items.map(itemCompact).join('')}<a class="cell" href="#/week/${wk.n}"><span class="grow" style="color:var(--accent)">Open ${esc(unitName(false).toLowerCase())} ${wk.n}</span><span class="right">›</span></a></div>`;
  const tops = (S.plan.topics || []).filter((t) => S.banks[t.id]);
  if (tops.length) {
    const unl = new Set(unlockedTopics());
    const sorted = [...tops].sort((x, y) => (unl.has(y.id) - unl.has(x.id)));
    h += `<h2>Topics<span class="aside"><a href="#/topics">All ${tops.length}</a></span></h2><div class="tiles">${sorted.slice(0, 6).map(topicTile).join('')}</div>`;
  }
  h += algoCard();
  return h;
}
function itemCompact(it) {
  const done = isDone(it.id);
  const isCourse = it.kind === 'course' || it.kind === 'reading';
  const st = isCourse ? itemQuizStats(it) : null;
  const quizTag = st && st.total
    ? (st.due ? ` · <span style="color:var(--accent);font-weight:500">${st.due} due</span>` : (st.seen ? ` · ${st.seen}/${st.total} checked` : ''))
    : '';
  return `<label class="cell ${done ? 'done' : ''}" style="cursor:pointer"><input type="checkbox" class="check" data-item="${esc(it.id)}" ${done ? 'checked' : ''}>
    <span class="grow"><span class="title">${esc(it.title)}</span></span><span class="right">${it.optional ? 'Optional · ' : ''}${KIND[it.kind] || ''}${it.hours ? ` · ${it.hours} h` : ''}${quizTag}</span></label>`;
}
function algoCard() {
  const a = S.plan.algo; if (!a) return '';
  const n = S.progress.algo.solved || 0;
  return `<h2>${esc(a.label || 'Algorithms')}</h2><div class="group"><div class="cell"><div class="grow"><div class="bar"><i style="width:${Math.min(100, (n / a.target) * 100)}%"></i></div><div class="meta" style="margin-top:8px">${n} of ${a.target} problems</div></div>
    <div class="counter"><button data-algo="-1" aria-label="Minus one">−</button><b>${n}</b><button data-algo="1" aria-label="Plus one">+</button></div></div></div>`;
}
function topicTile(t) {
  const st = topicStats(t.id);
  return `<a class="tile" href="#/topic/${t.id}"><div class="t"><span class="dot" style="--c:${tcolor(t.color)}"></span>${esc(t.title)}</div><div class="d">${esc(t.summary || '')}</div>
    ${mastery(st)}<div class="n"><span>${st.total} ${plural(st.total, 'question', 'questions', 'questions')}</span>${st.due ? `<span class="due">${st.due} due</span>` : `<span>${Math.round(st.mastery * 100)}%</span>`}</div></a>`;
}
function mastery(st) {
  const p = (n) => (st.total ? (n / st.total) * 100 : 0);
  return `<div class="mastery"><i style="width:${p(st.mastered)}%;background:var(--accent)"></i><i style="width:${p(st.learning)}%;background:color-mix(in oklab, var(--accent) 40%, transparent)"></i></div>`;
}

function viewWeek(n) {
  const w = weekOf(n); if (!w) return `<p class="muted">No ${esc(unitName(false).toLowerCase())} ${n}</p>`;
  const ph = phaseOf(n); const st = weekStats(w); const cw = currentWeek();
  const dateBit = !isSelfPaced() && w.start ? ` · from ${fmtDate(w.start)}` : '';
  let h = `<div class="page-head"><div><div class="over">${esc(unitName(false))} ${n}${n === cw ? ' · current' : ''}${dateBit}${ph ? ` · ${esc(ph.title)}` : ''}</div><h1>${esc(w.title)}</h1>${w.goal ? `<p class="sub">${esc(w.goal)}</p>` : ''}</div>
    <div class="big-num"><b>${Math.round(st.frac * 100)}%</b><span>${Number(st.done.toFixed(2))} of ${Number(st.total.toFixed(2))} h</span></div></div>`;
  h += `<div class="group" style="margin-top:32px">${w.items.map(itemFull).join('')}</div>`;
  h += `<div class="actions" style="justify-content:space-between">${n > 1 ? `<a class="btn plain" href="#/week/${n - 1}">‹ ${esc(unitName(false))} ${n - 1}</a>` : '<span></span>'}${n < S.plan.weeks.length ? `<a class="btn plain" href="#/week/${n + 1}">${esc(unitName(false))} ${n + 1} ›</a>` : ''}</div>`;
  return h;
}
function itemFull(it) {
  const done = isDone(it.id);
  const title = /^https?:\/\//i.test(it.url) ? `<a class="item-title" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a>` : `<span class="item-title">${esc(it.title)}</span>`;
  const meta = [it.optional ? 'Optional' : '', KIND[it.kind], it.hours ? `${it.hours} h` : '', it.meta || ''].filter(Boolean).join(' · ');
  let more = '';
  const kv = [];
  if (it.watch) kv.push(['Watch', esc(it.watch)]);
  if (it.why) kv.push(['Why', inline(it.why)]);
  if (it.alternatives?.length) kv.push(['Instead', `<ul>${it.alternatives.map((a) => `<li>${/^https?:\/\//i.test(a.url) ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.title)}</a>` : esc(a.title)}${a.why ? ` <span class="muted">— ${esc(a.why)}</span>` : ''}</li>`).join('')}</ul>`]);
  const tl = (it.topics || []).filter((t) => S.topics[t]);
  if (tl.length) kv.push(['Questions', `<span class="topic-links">${tl.map((t) => `<a href="#/topic/${t}"><span class="dot" style="--c:${tcolor(S.topics[t].color)}"></span>${esc(S.topics[t].title)}</a>`).join('')}</span>`]);
  const note = S.progress.notes[it.id] || '';
  more = `<details class="more"${note ? ' open' : ''}><summary>Details</summary><dl class="kv">${kv.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}<dt>Notes</dt><dd><textarea class="note" data-note="${esc(it.id)}" placeholder="Empty">${esc(note)}</textarea></dd></dl></details>`;
  const tasks = it.tasks?.length ? `<ul class="tasks">${it.tasks.map((t) => `<li><label><input type="checkbox" class="check sm" data-item="${esc(t.id)}" data-parent="${esc(it.id)}" ${isDone(t.id) ? 'checked' : ''}><span class="${isDone(t.id) ? 'done-t' : ''}">${esc(t.title)}</span></label></li>`).join('')}</ul>` : '';
  const how = it.how ? `<div class="md small" style="margin-top:8px;color:var(--text)">${md(it.how)}</div>` : '';
  const links = (it.links || []).map((l) => { const li = linkHref(l.url, ''); if (!li) return ''; return `<a class="btn small plain" href="${esc(li.href)}"${li.ext ? ' target="_blank" rel="noopener"' : ''}>${esc(l.title)}${li.ext ? ' ↗' : ''}</a>`; });
  let acts = '';
  const isCourse = it.kind === 'course' || it.kind === 'reading';
  const qids = itemQids(it);
  if (isCourse && qids.length) {
    const st = itemQuizStats(it);
    const btns = [];
    if (st.due > 0) {
      btns.push(`<a class="btn small primary" href="#/quiz?item=${esc(it.id)}&mode=due">Review · ${st.due} due</a>`);
      if (st.new > 0) btns.push(`<a class="btn small tinted" href="#/quiz?item=${esc(it.id)}&mode=check">Check ${st.new} left</a>`);
    } else if (st.new > 0) {
      btns.push(`<a class="btn small tinted" href="#/quiz?item=${esc(it.id)}&mode=check">${st.seen ? `Continue check · ${st.seen}/${st.total}` : `Check understanding · ${st.total} ${plural(st.total, 'question', 'questions', 'questions')}`}</a>`);
    } else {
      btns.push(`<a class="btn small" href="#/quiz?item=${esc(it.id)}&mode=cram">Practice again · ${st.total}/${st.total}</a>`);
    }
    const statusParts = [];
    if (st.seen > 0) {
      if (st.mastered === st.total) statusParts.push('All mastered');
      else statusParts.push(`${st.seen}/${st.total} checked${st.mastered ? ` · ${st.mastered} mastered` : ''}`);
      if (st.due === 0 && st.nextDue) statusParts.push(`next ${fmtDate(st.nextDue)}`);
    }
    const statusHtml = statusParts.length ? `<span class="faint small tnum">${statusParts.join(' · ')}</span>` : '';
    acts = `<div class="actions" style="margin-top:10px">${btns.join('')}${statusHtml}${links.join('')}</div>`;
  } else {
    const qbtns = qids.map((q) => {
      const full = S.qmap[q].q.q.replace(/```[\s\S]*?```/g, '').replace(/[`*]/g, '').split(/[.:?]/)[0].trim();
      const short = full.length <= 44 ? full : `${full.slice(0, 44).replace(/\s+\S*$/, '')}…`;
      return `<a class="btn small tinted" href="#/quiz?q=${q}" title="${esc(S.qmap[q].q.q.slice(0, 200))}">${esc(short)}</a>`;
    });
    acts = qbtns.length || links.length ? `<div class="actions" style="margin-top:10px">${qbtns.length ? '<span class="faint small">Practice here:</span>' : ''}${qbtns.join('')}${links.join('')}</div>` : '';
  }
  return `<div class="cell top ${done ? 'done' : ''}"><input type="checkbox" class="check" data-item="${esc(it.id)}" ${done ? 'checked' : ''} aria-label="Done" style="margin-top:1px">
    <div class="grow">${title}<div class="meta">${esc(meta)}</div>
    ${it.warning ? `<div class="small warn" style="margin-top:6px">${esc(it.warning)}</div>` : ''}${how}${acts}${tasks}${more}</div></div>`;
}

function viewTopics() {
  const tops = S.plan.topics || [];
  const unl = new Set(unlockedTopics());
  const ready = tops.filter((t) => S.banks[t.id]); const missing = tops.filter((t) => !S.banks[t.id]);
  let h = `<div class="over">${ready.length} ${plural(ready.length, 'topic', 'topics', 'topics')} · ${Object.keys(S.qmap).length} questions</div><h1>Topics</h1>
    <p class="sub">New questions in the daily queue come from topics that have already started in the plan, in priority order.</p>
    <div class="legend"><span><i style="background:var(--accent)"></i>mastered</span><span><i style="background:color-mix(in oklab, var(--accent) 40%, transparent)"></i>learning</span><span><i style="background:var(--fill)"></i>new</span></div>`;
  h += `<div class="tiles" style="margin-top:24px">${[...ready].sort((x, y) => (unl.has(y.id) - unl.has(x.id))).map(topicTile).join('')}</div>`;
  if (missing.length) h += `<p class="muted small" style="margin-top:24px">No questions yet: ${missing.map((t) => esc(t.title)).join(', ')}. Ask your agent to add questions with the study-site skill.</p>`;
  return h;
}
function viewTopic(id) {
  const t = S.topics[id]; const bank = S.banks[id];
  if (!t) return '<p class="muted">No such topic.</p>';
  if (!bank) return `<h1>${esc(t.title)}</h1><p class="sub">No questions yet. Ask your agent to add questions with the study-site skill.</p>`;
  const st = topicStats(id);
  const sortedQs = [...bank.questions].sort((x, y) => ((y.freq || 2) - (x.freq || 2)) || x.id.localeCompare(y.id));
  const weak = bank.questions.filter((q) => { const s = S.progress.srs[q.id]; return s && (s.lapses > 0 || ['again', 'hard'].includes(s.lastGrade)); }).length;
  const classic = bank.questions.filter((q) => q.freq === 3).length;
  const openWord = isInterview() ? 'spoken' : 'open';
  const wk = t.weeks ? `${t.weeks[1] !== t.weeks[0] ? unitName(true) : unitName(false)} ${t.weeks[0]}${t.weeks[1] !== t.weeks[0] ? '–' + t.weeks[1] : ''}` : '';
  let h = `<div class="over">${esc(wk)} · ${bank.questions.filter((q) => q.type === 'mcq').length} multiple choice, ${bank.questions.filter((q) => q.type === 'open').length} ${openWord}</div>
    <h1>${esc(t.title)}</h1><p class="sub">${esc(t.summary || '')}</p>
    <div class="group" style="margin-top:28px"><div class="stats" style="--n:3">
      <div class="stat"><b>${Math.round(st.mastery * 100)}%</b><span>mastered</span></div>
      <div class="stat"><b>${st.due}</b><span>due now</span></div>
      <div class="stat"><b>${st.seen ? Math.round((st.okLast / st.seen) * 100) + '%' : '—'}</b><span>right last time</span></div></div></div>
    <div class="actions">
      <a class="btn primary" href="#/quiz?topic=${id}&mode=learn">Learn new</a>
      <a class="btn tinted" href="#/quiz?topic=${id}&mode=review" ${st.due ? '' : 'aria-disabled="true"'}>Review ${st.due || ''}</a>
      <a class="btn tinted" href="#/quiz?topic=${id}&mode=popular">${'High priority'} ${classic}</a>
      <a class="btn tinted" href="#/quiz?topic=${id}&mode=weak" ${weak ? '' : 'aria-disabled="true"'}>Weak spots ${weak || ''}</a>
      <a class="btn" href="#/quiz?topic=${id}&mode=open">${'Open questions'}</a>
      <a class="btn" href="#/quiz?topic=${id}&mode=cram">Shuffle all</a></div>`;
  h += `<h2>Questions<span class="aside">highest priority first</span></h2><div class="group">${sortedQs.map((q) => {
    const s = S.progress.srs[q.id]; const c = cardState(q.id);
    const col = c === 'mastered' ? 'var(--accent)' : c === 'learning' ? 'color-mix(in oklab, var(--accent) 45%, transparent)' : 'var(--fill)';
    const due = s ? (s.due <= today() ? 'today' : fmtDate(s.due)) : '';
    return `<a class="cell" href="#/quiz?q=${q.id}"><span class="dot" style="--c:${col}"></span><span class="grow qtext">${q.freq === 3 ? '<span class="star" title="High priority">★</span>' : ''}${esc(q.q.replace(/```[\s\S]*?```/g, '[code]').replace(/[`*]/g, ''))}</span><span class="right">${q.type === 'mcq' ? 'choice' : openWord}${due ? ' · ' + due : ''}</span></a>`;
  }).join('')}</div>`;
  return h;
}

/* ---------------------------------------------------------------- quiz */
function buildSession(key, p) {
  let queue = [], title = 'Review', back = '#/', itemId = null;
  const cram = p.mode === 'cram';
  if (p.q) { queue = [p.q]; title = 'One question'; back = S.qmap[p.q] ? `#/topic/${S.qmap[p.q].topic}` : '#/'; }
  else if (p.item && S.itemMap[p.item]) {
    const { it, week } = S.itemMap[p.item];
    const ids = itemQids(it);
    itemId = it.id; back = `#/week/${week.n}`; title = it.title;
    if (p.mode === 'due' || p.mode === 'review') queue = ids.filter(isDue);
    else if (p.mode === 'cram') queue = shuffle(ids.slice());
    else {
      const dueIds = ids.filter(isDue);
      const unseenIds = ids.filter((id) => !S.progress.srs[id]);
      queue = [...dueIds, ...unseenIds];
    }
  }
  else if (p.topic) {
    const ids = topicQids(p.topic); back = `#/topic/${p.topic}`; title = S.topics[p.topic]?.title || p.topic;
    if (p.mode === 'learn') queue = orderNew(ids.filter((id) => !S.progress.srs[id])).slice(0, 20);
    else if (p.mode === 'review') queue = ids.filter(isDue);
    else if (p.mode === 'weak') queue = shuffle(ids.filter((id) => { const s = S.progress.srs[id]; return s && (s.lapses > 0 || ['again', 'hard'].includes(s.lastGrade)); }));
    else if (p.mode === 'open') queue = shuffle(ids.filter((id) => S.qmap[id].q.type === 'open'));
    else if (p.mode === 'popular') queue = shuffle(ids.filter((id) => S.qmap[id].q.freq === 3));
    else queue = shuffle(ids.slice());
  } else { const { due, fresh } = dailyQueue(); queue = [...due, ...fresh]; title = 'Review'; }
  return { key, queue, idx: 0, title, back, itemId, cram, stats: { done: 0, correct: 0, again: 0 }, started: Date.now(), cur: null };
}
function viewQuiz() {
  const key = location.hash;
  if (!S.session || S.session.key !== key) S.session = buildSession(key, qs());
  S.lastAction = Date.now();
  return renderSession();
}
function renderSession() {
  const s = S.session;
  if (!s.queue.length) return `<div class="quiz done-screen"><h1>Nothing here</h1><p class="sub" style="margin:0 auto 28px">Nothing to review right now.</p><a class="btn" href="${s.back}">Back</a></div>`;
  if (s.idx >= s.queue.length) {
    const mins = Math.max(1, Math.round((Date.now() - s.started) / 60000));
    const acc = s.stats.done ? Math.round((s.stats.correct / s.stats.done) * 100) : 0;
    const markBtn = s.itemId && !isDone(s.itemId)
      ? `<button class="btn primary" data-mark-item="${esc(s.itemId)}">Mark course done</button>`
      : '';
    return `<div class="quiz done-screen"><h1>Done</h1><p class="sub" style="margin:0 auto 28px">${s.itemId ? `${esc(s.title)} · ` : ''}${s.stats.done} ${plural(s.stats.done, 'answer', 'answers', 'answers')} · ${acc}% without Again · ${mins} min</p>
      <div class="actions" style="justify-content:center">${markBtn}<a class="btn ${markBtn ? '' : 'primary'}" href="${s.back}">Back</a>${s.itemId ? '' : '<a class="btn tinted" href="#/review" data-restart>Review more</a>'}</div></div>`;
  }
  const qid = s.queue[s.idx]; const entry = S.qmap[qid];
  if (!entry) { s.idx++; return renderSession(); }
  const { q, topic } = entry; const t = S.topics[topic] || {};
  if (!s.cur || s.cur.qid !== qid) s.cur = { qid, phase: 'ask', sel: new Set(), text: '', points: new Set(), correct: null };
  const c = s.cur;
  const state = S.progress.srs[qid];
  const seen = q.seenIn?.length ? ` title="Seen in: ${esc(q.seenIn.join(', '))}"` : '';
  const metaParts = [
    `<a href="#/topic/${topic}"><span class="dot" style="--c:${tcolor(t.color)};margin-right:6px;vertical-align:0"></span>${esc(t.title || topic)}</a>`,
    `<span class="sepd">${q.type === 'mcq' ? (q.answer.length > 1 ? 'multiple answers' : 'multiple choice') : (isInterview() ? 'spoken answer' : 'open answer')}</span>`,
    `<span class="sepd">difficulty ${q.difficulty} of 3</span>`,
    q.level ? `<span class="sepd">${esc(q.level)}</span>` : '',
    q.freq === 3 ? `<span class="sepd hot"${seen}>high priority</span>` : q.freq === 1 ? '<span class="sepd">niche</span>' : '',
    state ? `<span class="sepd">interval ${state.interval} d${state.lapses ? `, ${state.lapses} lapses` : ''}</span>` : '',
  ].filter(Boolean).join('');
  let h = `<div class="quiz"><div class="quiz-top"><a class="btn small" href="${s.back}">Close</a><div class="bar"><i style="width:${Math.round((s.idx / s.queue.length) * 100)}%"></i></div><span class="count">${s.idx + 1} of ${s.queue.length}</span></div>
    ${s.itemId ? `<div class="over" style="margin-bottom:8px">${esc(s.title)}</div>` : ''}
    <div class="qmeta">${metaParts}</div><div class="qtitle md">${md(q.q)}</div>`;
  if (q.type === 'mcq') {
    const multi = q.answer.length > 1;
    h += `<div class="group opts">${q.options.map((o, i) => {
      let cls = '', mark = '';
      if (c.phase === 'revealed') { if (q.answer.includes(i)) { cls = 'right'; mark = '✓'; } else if (c.sel.has(i)) { cls = 'wrong'; mark = '✕'; } } else if (c.sel.has(i)) cls = 'sel';
      return `<button class="cell ${cls}" data-opt="${i}" ${c.phase === 'revealed' ? 'disabled' : ''}><span class="k">${i + 1}</span><span class="grow md">${md(o)}</span>${mark ? `<span class="mark">${mark}</span>` : ''}</button>`;
    }).join('')}</div>`;
    if (c.phase === 'ask' && multi) h += `<div class="actions"><button class="btn primary" data-check ${c.sel.size ? '' : 'disabled'}>Check</button><span class="faint small">Select all that apply</span></div>`;
    if (c.phase === 'revealed') {
      h += `<div class="reveal"><div><div class="verdict ${c.correct ? 'ok' : 'bad'}">${c.correct ? 'Correct' : 'Incorrect'}</div><div class="md" style="margin-top:8px">${md(q.explanation)}</div></div>
        ${c.correct ? gradeButtons(['hard', 'good', 'easy'], 'good') : '<div><button class="btn primary" data-grade="again">Next</button><span class="faint small" style="margin-left:12px">This question comes back in a few cards</span></div>'}</div>`;
    }
  } else if (c.phase === 'ask') {
    const autoCtl = S.grader?.available
      ? `<label class="small faint" style="display:inline-flex;align-items:center;gap:6px;margin-left:8px;cursor:pointer"><input type="checkbox" class="check sm" data-autograde ${autoGradePref() ? 'checked' : ''}><span>Auto-grade via hbridge</span></label>
         <select class="btn small" data-harness style="padding:4px 8px;margin-left:4px"><option value="claude" ${graderHarness() === 'claude' ? 'selected' : ''}>claude</option><option value="codex" ${graderHarness() === 'codex' ? 'selected' : ''}>codex</option></select>`
      : '<span class="faint small">Your answer is saved for review with your agent</span>';
    const phText = !isInterview() ? 'Write your answer and explain how you checked it.' : 'Answer out loud as in an interview, then jot your key points here. Optional.';
    h += `<textarea class="answer" data-answer placeholder="${phText}">${esc(c.text)}</textarea>
      <div class="actions"><button class="btn primary" data-reveal>Show answer</button>${autoCtl}</div>`;
  } else {
    const fbAll = S.feedback[qid]; const hist = S.answers[qid] || [];
    const prevAns = c.savedAt ? hist.find((x) => x.at === c.savedAt) : (hist.length ? hist[hist.length - 1] : null);
    const fb = fbAll && prevAns && fbAll.forAt === prevAns.at ? fbAll : null;
    const isGrading = S.grading.has(qid);
    const ratio = q.keyPoints.length ? c.points.size / q.keyPoints.length : 0;
    const sug = fb
      ? (fb.score >= 9 ? 'easy' : fb.score >= 7 ? 'good' : fb.score >= 5 ? 'hard' : 'again')
      : (ratio >= 0.85 ? 'good' : ratio >= 0.5 ? 'hard' : 'again');
    const aiBtn = S.grader?.available && c.text
      ? `<div class="actions" style="margin-top:8px"><button class="btn tinted small" data-ai-grade="${qid}" ${isGrading ? 'disabled' : ''}>${isGrading ? `Grading via hbridge:${graderHarness()}…` : (fb ? `Re-grade via hbridge:${graderHarness()}` : `Grade with AI (${graderHarness()})`)}</button>
         <select class="btn small" data-harness style="padding:4px 8px"><option value="claude" ${graderHarness() === 'claude' ? 'selected' : ''}>claude</option><option value="codex" ${graderHarness() === 'codex' ? 'selected' : ''}>codex</option></select></div>`
      : '';
    h += `<div class="reveal">${c.text ? `<div><div class="label">Your answer</div><div class="quote">${esc(c.text)}</div>${aiBtn}</div>` : ''}
      ${fb ? feedbackBlock(fb, `AI review (${fb.grader || 'agent'})`) : ''}
      <div><div class="label">What you covered</div><ul class="points">${q.keyPoints.map((k, i) => `<li><label><input type="checkbox" class="check sm" data-point="${i}" ${c.points.has(i) ? 'checked' : ''}><span>${inline(k)}</span></label></li>`).join('')}</ul></div>
      <div><div class="label">Strong answer</div><div class="md">${md(q.modelAnswer)}</div></div>
      ${q.followUps?.length ? `<div><div class="label">Likely follow-ups</div><ul class="md" style="margin:0;padding-left:18px;color:var(--text-2)">${q.followUps.map((f) => `<li>${inline(f)}</li>`).join('')}</ul></div>` : ''}
      ${gradeButtons(['again', 'hard', 'good', 'easy'], sug)}</div>`;
  }
  if (c.phase === 'revealed' && (q.type === 'open' || c.correct)) h += '<div class="hint"><kbd>1</kbd>–<kbd>4</kbd> grade · <kbd>Enter</kbd> highlighted</div>';
  else if (c.phase === 'ask') h += `<div class="hint">${q.type === 'mcq' ? `<kbd>1</kbd>–<kbd>${q.options.length}</kbd> choose` : '<kbd>⌘ Enter</kbd> show answer'}</div>`;
  return h + '</div>';
}
function freqPill() { return ''; }
function gradeButtons(list, suggest) {
  const s = S.progress.srs[S.session.cur.qid] || { ease: 2.5, interval: 0, reps: 0 };
  const hint = (g) => (g === 'again' ? 'now' : `${previewInterval(s, g)} d`);
  return `<div class="grades ${list.length === 3 ? 'three' : ''}">${list.map((g) => `<button class="grade ${g === suggest ? 'suggest' : ''} ${g === 'again' ? 'again' : ''}" data-grade="${g}">${GRADE_LABEL[g]}<small>${hint(g)}</small></button>`).join('')}</div>`;
}
function previewInterval(s, g) {
  const { ease = 2.5, interval = 0, reps = 0 } = s;
  if (g === 'hard') return reps === 0 ? 1 : Math.max(interval + 1, Math.round(interval * 1.2));
  if (g === 'good') return reps === 0 ? 1 : reps === 1 ? 3 : Math.max(interval + 1, Math.round(interval * ease));
  return reps === 0 ? 4 : Math.max(interval + 2, Math.round(interval * ease * 1.3));
}
function feedbackBlock(fb, title) {
  const list = (name, arr) => (arr?.length ? `<div style="margin-top:10px"><div class="label" style="margin-bottom:2px">${name}</div><ul>${arr.map((x) => `<li>${inline(x)}</li>`).join('')}</ul></div>` : '');
  return `<div class="feedback"><div class="label">${esc(title)} · ${fb.score ?? '?'} / 10</div>${fb.verdict ? `<div>${inline(fb.verdict)}</div>` : ''}
    ${list('Good', fb.good)}${list('Missing', fb.missing)}${list('Inaccurate', fb.wrong)}${fb.better ? `<div style="margin-top:10px"><div class="label" style="margin-bottom:2px">A stronger answer</div><div class="md">${md(fb.better)}</div></div>` : ''}</div>`;
}
function rerenderQuiz() { app.innerHTML = renderSession(); bindView(); }
function pickOption(i) {
  const s = S.session; const c = s.cur; const q = S.qmap[c.qid].q;
  if (c.phase !== 'ask' || i < 0 || i >= q.options.length) return;
  if (q.answer.length > 1) { c.sel.has(i) ? c.sel.delete(i) : c.sel.add(i); rerenderQuiz(); return; }
  c.sel = new Set([i]); checkMcq();
}
function checkMcq() {
  const c = S.session.cur; const q = S.qmap[c.qid].q;
  if (!c.sel.size) return;
  const ans = new Set(q.answer);
  c.correct = c.sel.size === ans.size && [...c.sel].every((x) => ans.has(x));
  c.phase = 'revealed'; rerenderQuiz();
}
async function reveal() {
  const c = S.session.cur; const ta = app.querySelector('[data-answer]'); if (ta) c.text = ta.value.trim();
  c.phase = 'revealed'; rerenderQuiz();
  if (S.grader?.available && autoGradePref() && c.text) {
    requestGrade(c.qid, { text: c.text, points: [...c.points] });
  }
}
async function grade(g) {
  const s = S.session; const c = s.cur; const q = S.qmap[c.qid].q;
  if (c.phase !== 'revealed') return;
  if (q.type === 'mcq' && !c.correct) g = 'again';
  schedule(c.qid, g, { cram: s.cram });
  if (q.type === 'open' && c.text) await postAnswer(c.qid, c.text, g, [...c.points], c.savedAt || null);
  s.stats.done++; if (g === 'again') s.stats.again++; else s.stats.correct++;
  if (g === 'again' && s.queue.length > 1) s.queue.splice(Math.min(s.idx + 4, s.queue.length), 0, c.qid);
  s.idx++; s.cur = null;
  renderNav(); rerenderQuiz(); window.scrollTo({ top: 0 });
}

/* ---------------------------------------------------------------- review, answers, stats, settings, docs */
function viewReview() {
  const { due, fresh } = dailyQueue();
  if (!due.length && !fresh.length) {
    const cw = Math.max(1, currentWeek());
    const todayAct = S.progress.activity[today()] || {};
    const week = forecast(7).reduce((a, f) => a + f.n, 0);
    if (!todayAct.reviews && !week) {
      return `<div class="quiz done-screen"><h1>No cards queued yet</h1><p class="sub" style="margin:0 auto 28px">Check off a course or click <b>Check understanding</b> on any course card to start its spaced-repetition questions.</p>
        <div class="actions" style="justify-content:center"><a class="btn primary" href="#/week/${cw}">Open ${esc(unitName(false))} ${cw}</a><a class="btn tinted" href="#/topics">Browse topics</a></div></div>`;
    }
    return `<div class="quiz done-screen"><h1>All done for today</h1><p class="sub" style="margin:0 auto 28px">New today: ${newToday()} of ${S.progress.settings.dailyNew}. Due this week: ${week}.</p>
      <div class="actions" style="justify-content:center"><a class="btn tinted" href="#/week/${cw}">${esc(unitName(false))} ${cw} courses</a><a class="btn" href="#/topics">Study a topic early</a></div></div>`;
  }
  return viewQuiz();
}
function pendingFeedback() {
  const out = [];
  for (const [qid, arr] of Object.entries(S.answers)) {
    const last = arr[arr.length - 1]; if (!last) continue;
    if (!(S.feedback[qid] && S.feedback[qid].forAt === last.at)) out.push(qid);
  }
  return out;
}
function viewAnswers() {
  const entries = Object.entries(S.answers).filter(([qid]) => S.qmap[qid]).map(([qid, arr]) => ({ qid, last: arr[arr.length - 1], n: arr.length })).sort((x, y) => y.last.at.localeCompare(x.last.at));
  const pend = pendingFeedback().length;
  const bar = S.grader?.available && pend
    ? `<div class="actions" style="margin-top:14px"><button class="btn primary" data-grade-all ${S.gradingAll ? 'disabled' : ''}>${S.gradingAll ? `Grading ${pend} via hbridge:${graderHarness()}…` : `Grade all pending (${pend}) via hbridge:${graderHarness()}`}</button>
       <select class="btn small" data-harness style="padding:6px 10px"><option value="claude" ${graderHarness() === 'claude' ? 'selected' : ''}>claude</option><option value="codex" ${graderHarness() === 'codex' ? 'selected' : ''}>codex</option></select></div>`
    : '';
  let h = `<h1>My answers</h1><p class="sub">${pend ? `${pend} ${plural(pend, 'answer is', 'answers are', 'answers are')} waiting for review.${S.grader?.available ? ' Click below to grade automatically via Harness Bridge.' : ' Ask your agent to review pending answers with the study-site skill and the feedback shows up here and under the question.'}` : 'Your answers and feedback.'}</p>${bar}`;
  if (!entries.length) return h + '<p class="muted" style="margin-top:28px">No answers yet. Open questions appear here after you answer them.</p>';
  h += '<div style="margin-top:28px">';
  for (const e of entries) {
    const { q, topic } = S.qmap[e.qid]; const t = S.topics[topic] || {};
    const fb = S.feedback[e.qid] && S.feedback[e.qid].forAt === e.last.at ? S.feedback[e.qid] : null;
    const isG = S.grading.has(e.qid);
    const gradeOneBtn = S.grader?.available && !fb
      ? `<button class="btn small primary" data-ai-grade-saved="${e.qid}" ${isG || S.gradingAll ? 'disabled' : ''}>${isG ? 'Grading…' : 'Grade'}</button>`
      : '';
    h += `<div class="group"><div class="cell top"><div class="grow"><div class="qmeta" style="margin-bottom:6px"><a href="#/topic/${topic}"><span class="dot" style="--c:${tcolor(t.color)};margin-right:6px;vertical-align:0"></span>${esc(t.title || topic)}</a><span class="sepd">${new Date(e.last.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span><span class="sepd">${e.n} ${plural(e.n, 'attempt', 'attempts', 'attempts')}</span><span class="sepd">self-grade: ${(GRADE_LABEL[e.last.self] || '—').toLowerCase()}</span></div>
      <div class="md" style="font-weight:600;margin-bottom:10px">${md(q.q)}</div><div class="quote">${esc(e.last.text)}</div>
      <div style="margin-top:12px">${fb ? feedbackBlock(fb, `AI feedback (${fb.grader || 'agent'})`) : '<span class="faint small">Waiting for review</span>'}</div></div>
      <div style="display:flex;gap:8px;align-items:center">${gradeOneBtn}<a class="btn small tinted" href="#/quiz?q=${e.qid}">Again</a></div></div></div>`;
  }
  return h + '</div>';
}
function streak() {
  const act = S.progress.activity; let n = 0; let d = today();
  const active = (x) => act[x] && ((act[x].reviews || 0) + (act[x].items || 0) > 0);
  if (!active(d)) d = addDays(d, -1);
  while (active(d)) { n++; d = addDays(d, -1); }
  return n;
}
function forecast(days) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(today(), i);
    let n = 0; for (const [id, s] of Object.entries(S.progress.srs)) if (S.qmap[id] && (i === 0 ? s.due <= d : s.due === d)) n++;
    out.push({ d, n });
  }
  return out;
}
function viewStats() {
  const act = S.progress.activity;
  const weeks = 20; const end = today(); const startD = addDays(end, -(weeks * 7 - 1));
  const first = addDays(startD, -((parseD(startD).getDay() + 6) % 7));
  const cells = [];
  for (let d = first; diffDays(d, end) <= 0 || cells.length % 7; d = addDays(d, 1)) {
    const a = act[d]; const v = a ? (a.reviews || 0) + (a.items || 0) * 5 : 0;
    const l = v === 0 ? 0 : v < 15 ? 1 : v < 40 ? 2 : v < 80 ? 3 : 4;
    cells.push(`<i data-l="${l}" class="${diffDays(d, end) > 0 ? 'future' : ''}" title="${d}: ${a ? `${a.reviews || 0} answers, ${a.items || 0} items, ${Math.round(a.minutes || 0)} min` : 'no activity'}"></i>`);
  }
  const fc = forecast(14); const max = Math.max(1, ...fc.map((f) => f.n));
  const tot = Object.values(act).reduce((s, a) => ({ r: s.r + (a.reviews || 0), c: s.c + (a.correct || 0), m: s.m + (a.minutes || 0) }), { r: 0, c: 0, m: 0 });
  return `<h1>Stats</h1>
    <div class="group" style="margin-top:28px"><div class="stats" style="--n:4">
      <div class="stat"><b>${tot.r}</b><span>answers</span></div>
      <div class="stat"><b>${tot.r ? Math.round((tot.c / tot.r) * 100) + '%' : '—'}</b><span>without Again</span></div>
      <div class="stat"><b>${Math.round((tot.m / 60) * 10) / 10} <small>h</small></b><span>in quizzes</span></div>
      <div class="stat"><b>${streak()} <small>${plural(streak(), 'day', 'days', 'days')}</small></b><span>streak</span></div></div></div>
    <h2>Activity</h2><div class="group"><div class="heatmap">${cells.join('')}</div></div>
    <h2>Reviews, next 14 days</h2><div class="group"><div class="forecast">${fc.map((f, i) => `<div class="fc" title="${f.d}"><b>${f.n || ''}</b><i style="height:${(f.n / max) * 85}%"></i>${i === 0 ? 'today' : parseD(f.d).getDate()}</div>`).join('')}</div></div>
    <h2>By topic</h2><div class="group">${(S.plan.topics || []).filter((t) => S.banks[t.id]).map((t) => { const st = topicStats(t.id); return `<a class="cell" href="#/topic/${t.id}"><span class="dot" style="--c:${tcolor(t.color)}"></span><span style="width:200px;flex:none" class="qtext">${esc(t.title)}</span><span class="grow">${mastery(st)}</span><span class="right" style="width:40px;text-align:right">${Math.round(st.mastery * 100)}%</span></a>`; }).join('')}</div>`;
}
function viewSettings() {
  const st = S.progress.settings;
  const seg = ['system', 'light', 'dark'].map((m) => `<button data-theme-mode="${m}" role="radio" aria-checked="${themeMode() === m}">${{ system: 'Auto', light: 'Light', dark: 'Dark' }[m]}</button>`).join('');
  return `<h1>Settings</h1>
    <h2>Review</h2><div class="group">
      <div class="cell"><div class="grow"><div class="title">New questions per day</div><div class="meta">${newToday()} so far today</div></div><input class="num" type="number" min="0" max="200" value="${st.dailyNew}" data-setting="dailyNew"></div>
      <div class="cell"><div class="grow"><div class="title">Reset reviews</div><div class="meta">Plan checkboxes stay; question history is cleared</div></div><button class="btn small" data-reset style="color:var(--bad)">Reset</button></div></div>
    <h2>Appearance</h2><div class="group">
      <div class="cell"><div class="grow"><div class="title">Theme</div><div class="meta">Auto follows the system. Press t to toggle</div></div><div class="seg" style="width:240px">${seg}</div></div></div>
    <h2>Data</h2><div class="group">
      <div class="cell"><div class="grow"><div class="title">Export progress</div><div class="meta">The server already keeps it in state/ with a daily backup</div></div><button class="btn small tinted" data-export>Download JSON</button></div>
      <div class="cell"><div class="grow"><div class="title">Import progress</div><div class="meta">Replaces the current progress</div></div><input type="file" accept="application/json" data-import style="max-width:200px"></div></div>
    <h2>Keyboard</h2><div class="group">
      <div class="cell"><span class="grow">Review · Overview · Theme</span><span class="right"><kbd>r</kbd> · <kbd>g</kbd> · <kbd>t</kbd></span></div>
      <div class="cell"><span class="grow">In a quiz: choose, grade, show answer</span><span class="right"><kbd>1</kbd>–<kbd>6</kbd> · <kbd>Enter</kbd> · <kbd>⌘ Enter</kbd></span></div></div>`;
}
async function viewDoc() {
  const path = qs().path || '';
  try {
    const r = await fetch(`/files/${path.split('/').map(encodeURIComponent).join('/')}`);
    if (!r.ok) throw new Error(r.status);
    const text = await r.text();
    const base = path.split('/').slice(0, -1).join('/');
    return `<div class="over">${esc(path)}</div><article class="doc md">${path.endsWith('.md') ? md(text, { base }) : `<pre><code>${esc(text)}</code></pre>`}</article>`;
  } catch (e) { return `<p class="muted">Could not open ${esc(path)}</p>`; }
}

/* ---------------------------------------------------------------- router & events */
async function render() {
  const h = location.hash || '#/';
  const route = h.split('?')[0];
  let html;
  if (route === '#/' || route === '#') html = viewHome();
  else if (route.startsWith('#/week/')) html = viewWeek(parseInt(route.slice(7), 10));
  else if (route === '#/topics') html = viewTopics();
  else if (route.startsWith('#/topic/')) html = viewTopic(decodeURIComponent(route.slice(8)));
  else if (route === '#/quiz') html = viewQuiz();
  else if (route === '#/review') html = viewReview();
  else if (route === '#/answers') html = viewAnswers();
  else if (route === '#/stats') html = viewStats();
  else if (route === '#/settings') html = viewSettings();
  else if (route === '#/doc') html = await viewDoc();
  else html = '<p class="muted">Page not found</p>';
  if (!route.startsWith('#/quiz') && route !== '#/review') S.session = null;
  app.innerHTML = html;
  renderNav(); bindView();
  document.getElementById('sidebar').classList.remove('open');
  if (!route.startsWith('#/quiz') && route !== '#/review') window.scrollTo({ top: 0 });
}
function bindView() {
  app.querySelectorAll('[data-item]').forEach((el) => el.addEventListener('change', () => {
    setDone(el.dataset.item, el.checked);
    const parent = el.dataset.parent;
    if (parent && el.checked) {
      const it = S.plan.weeks.flatMap((w) => w.items).find((x) => x.id === parent);
      if (it && it.tasks.every((t) => isDone(t.id)) && !isDone(parent)) { setDone(parent, true); toast('All tasks done — item checked'); }
    }
    render();
  }));
  app.querySelectorAll('[data-note]').forEach((el) => el.addEventListener('input', () => {
    const v = el.value; if (v) S.progress.notes[el.dataset.note] = v; else delete S.progress.notes[el.dataset.note]; save();
  }));
  app.querySelectorAll('[data-algo]').forEach((el) => el.addEventListener('click', () => {
    const d = +el.dataset.algo; const a = S.progress.algo;
    a.solved = Math.max(0, (a.solved || 0) + d);
    if (d > 0) { const last = a.log[a.log.length - 1]; if (last && last.at === today()) last.n++; else a.log.push({ at: today(), n: 1 }); act('items'); }
    save(); render();
  }));
  app.querySelectorAll('[data-opt]').forEach((el) => el.addEventListener('click', () => pickOption(+el.dataset.opt)));
  app.querySelector('[data-check]')?.addEventListener('click', checkMcq);
  app.querySelector('[data-reveal]')?.addEventListener('click', reveal);
  app.querySelector('[data-autograde]')?.addEventListener('change', (e) => { setAutoGradePref(e.target.checked); });
  app.querySelectorAll('[data-harness]').forEach((el) => el.addEventListener('change', (e) => { setGraderHarness(e.target.value); const r = (location.hash || '#/').split('?')[0]; if (r === '#/quiz' || r === '#/review') rerenderQuiz(); else render(); }));
  app.querySelectorAll('[data-ai-grade]').forEach((el) => el.addEventListener('click', () => {
    const c = S.session?.cur; if (c && c.text) requestGrade(el.dataset.aiGrade, { text: c.text, points: [...c.points] });
  }));
  app.querySelectorAll('[data-ai-grade-saved]').forEach((el) => el.addEventListener('click', () => requestGrade(el.dataset.aiGradeSaved)));
  app.querySelector('[data-grade-all]')?.addEventListener('click', requestGradeAll);
  app.querySelector('[data-answer]')?.addEventListener('input', (e) => { S.session.cur.text = e.target.value; });
  app.querySelectorAll('[data-point]').forEach((el) => el.addEventListener('change', () => {
    const c = S.session.cur; const i = +el.dataset.point; el.checked ? c.points.add(i) : c.points.delete(i); rerenderQuiz();
  }));
  app.querySelectorAll('[data-grade]').forEach((el) => el.addEventListener('click', () => grade(el.dataset.grade)));
  app.querySelector('[data-mark-item]')?.addEventListener('click', (e) => {
    const id = e.currentTarget.dataset.markItem;
    setDone(id, true);
    toast('Course marked done');
    location.hash = S.session?.back || '#/';
  });
  app.querySelector('[data-restart]')?.addEventListener('click', (e) => {
    S.session = null;
    if ((location.hash || '#/') === '#/review') { e.preventDefault(); render(); }
  });
  app.querySelector('[data-setting="dailyNew"]')?.addEventListener('change', (e) => { S.progress.settings.dailyNew = Math.max(0, parseInt(e.target.value, 10) || 0); save(); toast('Saved'); });
  app.querySelectorAll('[data-theme-mode]').forEach((b) => b.addEventListener('click', () => applyTheme(b.dataset.themeMode)));
  app.querySelector('[data-export]')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(S.progress, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `progress-${S.plan.id}-${today()}.json`; a.click();
  });
  app.querySelector('[data-import]')?.addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const obj = JSON.parse(await f.text()); S.progress = Object.assign(defaults(), obj); save(); toast('Progress imported'); render(); } catch (err) { toast('Not a JSON file'); }
  });
  const reset = app.querySelector('[data-reset]');
  reset?.addEventListener('click', () => {
    if (reset.dataset.armed) { S.progress.srs = {}; save(); toast('Reviews reset'); render(); return; }
    reset.dataset.armed = '1'; reset.textContent = 'Click again to reset'; setTimeout(() => { if (reset.isConnected) { delete reset.dataset.armed; reset.textContent = 'Reset'; } }, 3000);
  });
}
/* theme: 'system' (follows the OS, live), 'dark' or 'light' — saved per browser */
const darkMQ = window.matchMedia('(prefers-color-scheme: dark)');
function themeMode() { return document.documentElement.dataset.themeMode || 'system'; }
function applyTheme(mode) {
  const root = document.documentElement;
  root.dataset.themeMode = mode;
  root.dataset.theme = mode === 'dark' || (mode === 'system' && darkMQ.matches) ? 'dark' : 'light';
  try { localStorage.setItem('study-theme', mode); } catch (e) { /* */ }
  document.querySelectorAll('[data-theme-mode]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.themeMode === mode)));
  const mob = document.getElementById('theme-toggle-mobile');
  if (mob) mob.textContent = root.dataset.theme === 'dark' ? '☾' : '☀';
}
function toggleTheme() { applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); }
darkMQ.addEventListener('change', () => { if (themeMode() === 'system') applyTheme('system'); });
document.addEventListener('keydown', (e) => {
  const inField = /^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement?.tagName);
  const route = (location.hash || '#/').split('?')[0];
  const quiz = (route === '#/quiz' || route === '#/review') && S.session?.cur;
  if (quiz) {
    const c = S.session.cur; const q = S.qmap[c.qid]?.q; if (!q) return;
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && c.phase === 'ask' && q.type === 'open') { e.preventDefault(); reveal(); return; }
    if (inField) { if (e.key === 'Escape') document.activeElement.blur(); return; }
    if (c.phase === 'ask') {
      if (q.type === 'mcq' && /^[1-9]$/.test(e.key)) { e.preventDefault(); pickOption(+e.key - 1); return; }
      if (e.key === 'Enter') { e.preventDefault(); if (q.type === 'mcq') checkMcq(); else reveal(); return; }
    } else {
      const map = { 1: 'again', 2: 'hard', 3: 'good', 4: 'easy' };
      if (map[e.key]) { e.preventDefault(); const ok = q.type === 'open' || c.correct || map[e.key] === 'again'; if (ok) grade(map[e.key]); return; }
      if (e.key === 'Enter') { e.preventDefault(); const sug = app.querySelector('.grade.suggest') || app.querySelector('[data-grade]'); if (sug) grade(sug.dataset.grade); return; }
    }
    return;
  }
  if (inField || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 't') toggleTheme();
  else if (e.key === 'r') location.hash = '#/review';
  else if (e.key === 'g') location.hash = '#/';
});
document.querySelectorAll('.sidebar [data-theme-mode]').forEach((b) => b.addEventListener('click', () => applyTheme(b.dataset.themeMode)));
document.getElementById('theme-toggle-mobile').addEventListener('click', toggleTheme);
applyTheme(themeMode());
document.getElementById('menu-toggle').addEventListener('click', () => document.getElementById('sidebar').classList.toggle('open'));
window.addEventListener('hashchange', render);
// The agent writes feedback (and the server may get answers from another tab): refresh them when the tab regains focus.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !S.plan) return;
  try {
    const st = await getJSON('/api/state');
    const before = JSON.stringify(S.feedback);
    S.answers = st.answers || S.answers; S.feedback = st.feedback || S.feedback;
    if (JSON.stringify(S.feedback) !== before) {
      toast('New feedback from your agent');
      const route = (location.hash || '#/').split('?')[0];
      if (route === '#/answers' || route === '#/') render(); else renderNav();
    }
  } catch (e) { /* offline */ }
});

(async () => {
  try {
    await load();
    document.title = S.plan.title;
    document.getElementById('brand-title').textContent = S.plan.title;
    document.getElementById('brand-sub').textContent = isSelfPaced() || !S.plan.start
      ? `Self-paced · ${S.plan.weeks.length} ${unitName(true).toLowerCase()}`
      : `${fmtDate(S.plan.start)} — ${fmtDate(S.plan.end || addDays(S.plan.start, S.plan.weeks.length * 7 - 1))}`;
    document.getElementById('topbar-title').textContent = S.plan.title;
    setSave(S.online ? 'Saved' : 'Server offline', !S.online);
    await render();
  } catch (e) {
    app.innerHTML = `<p class="muted">Could not load the plan: ${esc(e.message)}. Start the study-site server.</p>`;
  }
})();
