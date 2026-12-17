import { createRoot } from 'react-dom/client';
import { useLayoutEffect } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, CalendarDays, ChartNoAxesColumn, Check,
  ChevronDown, ChevronLeft, ChevronRight, CirclePlay, Clock3, Flag, Flame, Layers, LayoutDashboard, LibraryBig, ListChecks,
  MessageSquareText, PencilLine, Settings, SquareTerminal } from 'lucide-react';
import { ExpandingArrowButton, Tabs, TaskCheck } from './beui';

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
  s = s.replace(/\*\*([^*]+)\*([^*]+)\*\*\*/g, '<b>$1<i>$2</i></b>');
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
  if (opt.brief && out.length > 1 && src.length > 600) {
    const steps = out.findIndex(block => block.startsWith('<ol>'));
    const first = steps >= 0 && steps < 3 ? steps + 1 : 1;
    if (first === out.length) return out.join('');
    return out.slice(0, first).join('') + '<details class="more"><summary>Full instructions</summary>' + out.slice(first).join('') + '</details>';
  }
  return out.join('');
}

/* ---------------------------------------------------------------- data & persistence */
async function getJSON(url) { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); }
function defaults() {
  return { version: 1, items: {}, notes: {}, srs: {}, activity: {}, algo: { solved: 0, log: [] },
    settings: { dailyNew: S.plan?.dailyNewQuestions ?? 20 } };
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
  S.progress.settings ||= { dailyNew: S.plan.dailyNewQuestions ?? 20 };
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
    if (!r.ok) throw new Error(r.status);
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
function requiredItems(w) {
  const req = w.items.filter(it => !it.optional);
  return req.length ? req : w.items;
}
function weekStats(w) {
  const pool = requiredItems(w);
  let total = 0, done = 0;
  for (const it of pool) { const h = it.hours ?? 1; total += h; done += h * itemFrac(it); }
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
  const interval = grade === 'again' ? 0 : previewInterval(prev || {}, grade);
  let { ease = 2.5, reps = 0, lapses = 0 } = prev || {};
  if (grade === 'again' && reps > 0) lapses++;
  reps = grade === 'again' ? 0 : reps + 1;
  if (grade === 'again' || grade === 'hard') ease = Math.max(1.3, ease - (grade === 'again' ? 0.2 : 0.15));
  if (grade === 'easy') ease += 0.15;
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
function newQuota() { return Math.max(0, (S.progress.settings.dailyNew ?? 20) - newToday()); }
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
function dailyQueue() {
  const all = Object.keys(S.qmap);
  // A deliberate pre-test also starts review. Due cards always precede the new-card quota.
  const due = all.filter(isDue).sort((a, b) => S.progress.srs[a].due.localeCompare(S.progress.srs[b].due));
  const quota = newQuota();
  if (!quota) return { due, fresh: [] };
  const linked = new Set(), ready = new Set();
  const gatedTopics = new Set(), startedTopics = new Set();
  for (const { it } of Object.values(S.itemMap)) {
    const done = itemFrac(it) >= 1;
    for (const id of it.questions || []) {
      linked.add(id);
      if (done) ready.add(id);
    }
    // Older plans can contain topic-only questions with no item links.
    if (!it.optional && (it.kind === 'course' || it.kind === 'reading')) {
      for (const topic of it.topics || []) {
        gatedTopics.add(topic);
        if (done) startedTopics.add(topic);
      }
    }
  }
  const unlocked = new Set(unlockedTopics());
  const available = all.filter(id => {
    if (S.progress.srs[id]) return false;
    if (linked.has(id)) return ready.has(id);
    const { topic } = S.qmap[id];
    return unlocked.has(topic) && (!gatedTopics.has(topic) || startedTopics.has(topic));
  });
  // round-robin new cards across unlocked topics so one topic doesn't eat the quota
  const byTopic = {};
  for (const id of orderNew(available)) {
    (byTopic[S.qmap[id].topic] ||= []).push(id);
  }
  const fresh = []; const lists = Object.values(byTopic); let k = 0;
  while (fresh.length < quota && lists.some((l) => l.length)) { const l = lists[k++ % lists.length]; if (l.length) fresh.push(l.shift()); }
  return { due, fresh };
}
function totalDue() { return Object.keys(S.qmap).filter(isDue).length; }

/* ---------------------------------------------------------------- study plan */
const navRoot = createRoot(document.getElementById('nav'));
const planRoot = createRoot(document.getElementById('plan'));
const KIND = { course: 'Course', project: 'Project', practice: 'Practice', reading: 'Reading', milestone: 'Milestone' };
const kindIcons = { course: CirclePlay, project: SquareTerminal, practice: PencilLine, reading: BookOpen, milestone: Flag };
const tcolor = (c) => `var(--c-${['teal', 'blue', 'violet', 'pink', 'amber'].includes(c) ? c : 'blue'})`;
function duration(hours) {
  const minutes = Math.round(hours * 60);
  return [minutes >= 60 && Math.floor(minutes / 60) + ' h', minutes % 60 && minutes % 60 + ' min'].filter(Boolean).join(' ') || '0 min';
}

function renderNav() {
  const route = (location.hash || '#/').split('?')[0];
  const due = totalDue();
  const cw = currentWeek();
  const entries = [
    ['#/', 'Overview', LayoutDashboard], ['#/review', 'Review', Layers, due],
    ['#/topics', 'Topics', LibraryBig], ['#/answers', 'My answers', MessageSquareText, pendingFeedback().length],
    ['#/stats', 'Stats', ChartNoAxesColumn], ['#/settings', 'Settings', Settings],
  ];
  navRoot.render(<>
    {entries.map(([href, label, Icon, count]) =>
      <a key={href} href={href} aria-current={route === href || (href === '#/topics' && route.startsWith('#/topic/')) ? 'page' : undefined}>
        <Icon size={18} />{label}{count > 0 && <span className="count">{count}</span>}
      </a>)}
    <div className="nav-label">{unitName(true)}</div>
    <div className={S.plan.weeks.length > 5 ? "units compact" : "units"}>
      {S.plan.weeks.map(w => {
        const href = '#/week/' + w.n;
        const pct = Math.round(weekStats(w).frac * 100);
        return <a key={w.n} aria-label={`${unitName()} ${w.n} · ${w.title} · ${pct}%`} className="wk" href={href} aria-current={route === href ? 'page' : undefined}
          title={`${w.title}${isElectiveWeek(w.n) ? ' (Elective)' : ''} · ${pct}%`}>
          <span className={w.n === cw ? 'number now' : 'number'}>{w.n}{pct === 100 && <Check size={10}/>}</span>
          <span className="qtext">{w.title}</span>
        </a>;
      })}
    </div>
    {!!S.plan.links?.length && <details className="materials"><summary className="nav-label">Materials</summary>
      {S.plan.links?.map((l, i) => {
        const link = linkHref(l.url, '');
        return link && <a key={i} href={link.href} target={link.ext ? '_blank' : undefined} rel="noopener"><BookOpen size={18}/>{l.title}</a>;
      })}
    </details>}
  </>);
  document.getElementById('topbar-due').textContent = due ? `${due} due` : '';
}

function Progress({ stats }) {
  const pct = Math.round(stats.frac * 100);
  return <div className="progress">
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="17" />
      <circle cx="20" cy="20" r="17" pathLength="100" strokeDasharray={pct + ' 100'} />
    </svg>
    <div><strong>{pct}%</strong><small>{stats.elTotal ? 'Core progress' : 'Plan progress'}</small></div>
  </div>;
}

function Task({ item, parent }) {
  return <TaskCheck checked={isDone(item.id)} data-item={item.id} aria-label={parent ? undefined : 'Complete ' + item.title}
    onCheckedChange={checked => {
      setDone(item.id, checked);
      if (parent && checked && parent.tasks.every(t => isDone(t.id)) && !isDone(parent.id)) {
        setDone(parent.id, true);
        toast('All tasks done — item checked');
      }
      render(false);
    }}>{parent && item.title}</TaskCheck>;
}

function Overview() {
  const cw = currentWeek();
  const wk = weekOf(Math.max(1, cw));
  const ps = planStats();
  const W = S.plan.weeks.length;
  const end = S.plan.end || addDays(S.plan.start, W * 7 - 1);
  const when = isSelfPaced() ? 'Self-paced' : cw === 0 ? 'Starts ' + fmtDate(S.plan.start)
    : today() > end ? 'Plan finished'
    : `Day ${diffDays(today(), S.plan.start) + 1} of ${diffDays(end, S.plan.start) + 1}`;
  const { due, fresh } = dailyQueue();
  const count = due.length + fresh.length;
  const learned = Object.keys(S.progress.srs).filter(k => S.qmap[k]).length;
  const days = streak();
  const nextDue = Object.keys(S.qmap).map(id => S.progress.srs[id]?.due).filter(Boolean).sort()[0];
  const tops = (S.plan.topics || []).filter(t => S.banks[t.id]);
  const unlocked = new Set(unlockedTopics());
  const href = '#/week/' + wk.n;
  const started = wk.items.some(it => itemFrac(it) > 0);
  const next = requiredItems(wk).find(it => itemFrac(it) < 1);
  return <>
    <div className="page-title"><h1>Overview</h1><span><CalendarDays size={16}/>
      {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}</span></div>
    <section className={S.plan.title.length > 32 ? "hero long" : "hero"}>
      <div className="eyebrow">{when} <span>·</span> {unitName()} {wk.n} of {W}</div>
      <h2>{S.plan.title}</h2>
      {S.plan.subtitle && <p>{S.plan.subtitle}</p>}
      <ExpandingArrowButton href={next ? href + '?item=' + next.id : href}>{weekStats(wk).frac >= 1 ? 'Revisit' : started ? 'Continue' : 'Start'} {unitName().toLowerCase()}</ExpandingArrowButton>
    </section>
    <section className="metrics group" aria-label="Study stats">
      <Progress stats={ps}/>
      <div><Clock3/><div><strong>{duration(ps.total - ps.done)}</strong><small>{ps.elTotal ? 'Core time left' : 'Time left'}</small></div></div>
      <div><Flame/><div><strong>{days} {days === 1 ? 'day' : 'days'}</strong><small>Study streak</small></div></div>
      <div><ListChecks/><div><strong>{learned} <em>/ {Object.keys(S.qmap).length}</em></strong><small>Questions started</small></div></div>
    </section>
    <div className="dashboard">
      <section>
        <h2>{!cw ? 'First' : 'Current'} {unitName().toLowerCase()} <a href={href}>Open <ArrowUpRight size={15}/></a></h2>
        <div className="group">
          <a className="module-head" href={href}><span>{wk.title}</span><small>{duration(weekStats(wk).total)}</small></a>
          {wk.items.map(it => {
            const Icon = kindIcons[it.kind] || BookOpen;
            const quiz = itemQuizStats(it);
            return <div className={'assignment' + (isDone(it.id) ? ' done' : '')} key={it.id}>
              <Task item={it}/>
              <a href={href + '?item=' + it.id}>
                <span>{it.title}</span>
                <small><Icon size={14}/>{KIND[it.kind]} · {duration(it.hours)}{it.optional && ' · Optional'}
                  {quiz.due ? ' · ' + quiz.due + ' due' : quiz.seen ? ` · ${quiz.seen}/${quiz.total} checked` : ''}</small>
              </a>
              <ChevronRight size={16}/>
            </div>;
          })}
        </div>
      </section>
      <section>
        <h2>Daily review</h2>
        <div className="group review-card">
          <span className="deck"><Layers size={25}/></span>
          <strong>{count ? count + (count === 1 ? ' question ready' : ' questions ready') : nextDue ? 'All done for today' : 'No cards queued'}</strong>
          <p>{count ? `${due.length} due · ${fresh.length} new` : nextDue ? 'Next review · ' + fmtDate(nextDue) : newQuota() ? 'Complete an assignment or take a quiz to start.' : 'Daily limit reached for new questions.'}</p>
          <a className="btn primary" href={count ? '#/review' : nextDue ? '#/stats' : href}>
            {count ? 'Start review' : nextDue ? 'View stats' : 'Open ' + unitName().toLowerCase()} <ArrowRight size={17}/>
          </a>
        </div>
      </section>
    </div>
    {(W > 1 || !!S.plan.phases?.length) && <>
      <h2>{unitName(true)} <small>{ps.coreDoneMods} of {ps.coreTotalMods} {ps.elTotal ? 'core ' : ''}done
        {!!ps.elTotal && ` · ${ps.elDoneMods} of ${ps.elTotalMods} electives done`}</small></h2>
      <div className="group roadmap" style={{'--n': W}}>
        <div className="timeline">{S.plan.weeks.map(w =>
          <a key={w.n} className={w.n === cw ? 'tl now' : 'tl'} href={'#/week/' + w.n}
            title={w.title + (isElectiveWeek(w.n) ? ' (Elective)' : '')} style={{'--p': weekStats(w).frac * 100 + '%'}}><i/>{w.n}</a>)}</div>
        <div className="phases">{S.plan.phases?.map(p =>
          <div key={p.id} className="phase" style={{gridColumn: p.weeks[0] + ' / ' + (p.weeks[1] + 1)}}>{p.title}</div>)}</div>
      </div>
    </>}
    {tops.length > 0 && <>
      <h2>Topics <a href="#/topics">View all <ArrowRight size={15}/></a></h2>
      <div className="tiles" dangerouslySetInnerHTML={{__html: tops.sort((a, b) => unlocked.has(b.id) - unlocked.has(a.id)).slice(0, 6).map(topicTile).join('')}}/>
    </>}
    {S.plan.algo && <Algorithms/>}
  </>;
}

function Algorithms() {
  const a = S.plan.algo;
  const progress = S.progress.algo;
  function adjust(d) {
    progress.solved = Math.max(0, progress.solved + d);
    if (d > 0) {
      const last = progress.log.at(-1);
      if (last?.at === today()) last.n++; else progress.log.push({ at: today(), n: 1 });
      act('items');
    }
    save(); render(false);
  }
  return <>
    <h2>{a.label || 'Algorithms'}</h2>
    <div className="group cell">
      <div className="grow"><div className="bar"><i style={{width: Math.min(100, progress.solved / a.target * 100) + '%'}}/></div>
        <div className="meta">{progress.solved} of {a.target} problems</div></div>
      <div className="counter"><button onClick={() => adjust(-1)} aria-label="Minus one">−</button>
        <b>{progress.solved}</b><button onClick={() => adjust(1)} aria-label="Plus one">+</button></div>
    </div>
  </>;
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

function Week({ n }) {
  const w = weekOf(n);
  const { item, tab } = qs();
  useLayoutEffect(() => {
    if (item) document.getElementById('item-' + item)?.scrollIntoView({ block: 'start' });
    else window.scrollTo({ top: 0 });
  }, [item]);
  if (!w) return <p className="muted">No {unitName().toLowerCase()} {n}</p>;
  const ph = phaseOf(n);
  const st = weekStats(w);
  const pct = Math.round(st.frac * 100);
  const next = requiredItems(w).find(it => itemFrac(it) < 1);
  const base = '#/week/' + n;
  return <>
    <header className="week-nav">
      <a className="back" href="#/"><ArrowLeft size={16}/>Overview</a>
      <div>
        {n > 1 && <a href={'#/week/' + (n - 1)} aria-label={'Previous ' + unitName()}><ChevronLeft size={18}/></a>}
        <span>{unitName()} {n} / {S.plan.weeks.length}</span>
        {n < S.plan.weeks.length && <a href={'#/week/' + (n + 1)} aria-label={'Next ' + unitName()}><ChevronRight size={18}/></a>}
      </div>
    </header>
    <div className="week-head">
      <div className="eyebrow">{unitName()} {n}{!isSelfPaced() && w.start && ' · ' + fmtDate(w.start)}
        {ph && ' · ' + ph.title}</div>
      <h1>{w.title}</h1>{w.goal && <p className="sub">{w.goal}</p>}
      <div className="week-progress">
        <div className="bar"><i style={{width: pct + '%'}}/></div>
        <b>{pct}%</b><span>{duration(st.done)} of {duration(st.total)}</span>
      </div>
    </div>
    <h2>Assignments <small>{w.items.filter(it => itemFrac(it) >= 1).length} of {w.items.length} done</small></h2>
    {w.items.map(it => {
      const Icon = kindIcons[it.kind] || BookOpen;
      const expanded = item === it.id;
      const questions = itemQids(it).length;
      return <section className="group lesson" id={'item-' + it.id} key={it.id}>
        <div className="lesson-row">
          <Task item={it}/>
          <a href={expanded ? base : base + '?item=' + it.id} aria-expanded={expanded}>
            <span className={'kind ' + it.kind}><Icon size={20}/></span>
            <span className="lesson-label">
              <strong>{it.title}</strong>
              <small>{KIND[it.kind]} · {duration(it.hours)}{it.optional && ' · Optional'}
                {!!it.tasks?.length && ` · ${it.tasks.filter(t => isDone(t.id)).length}/${it.tasks.length} tasks`}
                {questions > 0 && ` · ${questions} ${questions === 1 ? 'question' : 'questions'}`}</small>
            </span>
            {!item && it === next && <span className="start">{itemFrac(it) ? 'Continue' : 'Start'} <ArrowRight size={15}/></span>}
            <ChevronDown className="chevron" size={18}/>
          </a>
        </div>
        {expanded && <Assignment it={it} tab={tab}/>}
      </section>;
    })}
  </>;
}

function Assignment({ it, tab }) {
  const task = <>
    {it.warning && <p className="small warn">{it.warning}</p>}
    {it.watch && <p><b>Watch </b>{it.watch}</p>}
    {it.how && <div className="md" dangerouslySetInnerHTML={{__html: md(it.how, { brief: true })}}/>}
    <div className="actions">
      {/^https?:\/\//i.test(it.url) && <a className="btn primary" href={it.url} target="_blank" rel="noopener">
        {it.kind === 'course' ? 'Open course' : 'Open resource'} <ArrowUpRight size={16}/></a>}
      {it.links?.map((l, i) => {
        const link = linkHref(l.url, '');
        return link && <a key={i} className="btn tinted" href={link.href} target={link.ext ? '_blank' : undefined} rel="noopener">{l.title}</a>;
      })}
    </div>
    {(it.why || it.meta) && <details className="more">
      <summary>Background</summary>
      {it.why && <p className="muted" dangerouslySetInnerHTML={{__html: inline(it.why)}}/>}
      {it.meta && <p className="small muted">{it.meta}</p>}
    </details>}
    {!!it.alternatives?.length && <details className="more"><summary>Alternatives</summary><ul>
      {it.alternatives.map((a, i) => <li key={i}>{/^https?:\/\//i.test(a.url)
        ? <a href={a.url} target="_blank" rel="noopener">{a.title}</a> : a.title}
        {a.why && <span className="muted"> — {a.why}</span>}</li>)}
    </ul></details>}
  </>;
  const panels = [];
  if (it.how || it.watch || it.url || it.meta || it.why || it.warning || it.links?.length || it.alternatives?.length) {
    panels.push({key: 'task', label: 'Instructions', content: task});
  }
  if (it.tasks?.length) panels.push({key: 'tasks', label: 'Checklist', content:
    <ul className="tasks">{it.tasks.map(t => <li key={t.id}><Task item={t} parent={it}/></li>)}</ul>});
  if (itemQids(it).length || it.topics?.length) panels.push({key: 'quiz', label: 'Quiz', content: <ItemQuiz it={it}/>});
  panels.push({key: 'notes', label: 'Notes', content:
    <textarea aria-label={'Notes for ' + it.title} placeholder="Write a note…" className="note"
      data-note={it.id} defaultValue={S.progress.notes[it.id] || ''} onChange={event => {
        const value = event.target.value;
        if (value) S.progress.notes[it.id] = value; else delete S.progress.notes[it.id];
        save();
      }}/>});
  return <Tabs key={tab} panels={panels} initial={panels.some(p => p.key === tab) ? tab : panels[0].key}/>;
}

function ItemQuiz({ it }) {
  const st = itemQuizStats(it);
  const url = '#/quiz?item=' + it.id;
  return <>
    {st.total > 0 && <>
      <div className="actions">
        {st.due > 0 && <a className="btn primary" href={url + '&mode=due'}>Review {st.due} due</a>}
        {st.new > 0 && <a className={st.due ? 'btn tinted' : 'btn primary'} href={url + '&mode=check'}>
          {st.seen ? 'Continue quiz' : 'Start quiz'}</a>}
        {!st.due && !st.new && <a className="btn primary" href={url + '&mode=cram'}>Practice again</a>}
        <span className="muted small">{st.seen}/{st.total} checked{st.mastered > 0 && ` · ${st.mastered} mastered`}
          {!st.due && st.nextDue && ' · Next review ' + fmtDate(st.nextDue)}</span>
      </div>
      <details className="more"><summary>Choose a question</summary>
        {itemQids(it).map((id, i) => <a className="question-link" key={id} href={url + '&q=' + id}>
          <span>{i + 1}</span>{S.qmap[id].q.q.replace(/```[\s\S]*?```/g, '[code]').replace(/[`*]/g, '')}
        </a>)}
      </details>
    </>}
    <div className="topic-links">{it.topics?.filter(id => S.topics[id]).map(id =>
      <a key={id} href={'#/topic/' + id}><span className="dot" style={{'--c': tcolor(S.topics[id].color)}}/>{S.topics[id].title}</a>)}</div>
  </>;
}

function viewTopics() {
  const tops = S.plan.topics || [];
  const unl = new Set(unlockedTopics());
  const ready = tops.filter((t) => S.banks[t.id]); const missing = tops.filter((t) => !S.banks[t.id]);
  let h = `<div class="over">${ready.length} ${plural(ready.length, 'topic', 'topics', 'topics')} · ${Object.keys(S.qmap).length} questions</div><h1>Topics</h1>
    <p class="sub">Complete an assignment to unlock its questions for daily review. You can practice any topic here.</p>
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
  else if (p.item && S.itemMap[p.item]?.it) {
    const { it } = S.itemMap[p.item];
    const ids = itemQids(it);
    itemId = it.id; title = it.title;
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
  const origin = p.item && S.itemMap[p.item];
  if (origin?.it && (!p.q || itemQids(origin.it).includes(p.q))) {
    back = `#/week/${origin.week.n}?item=${origin.it.id}&tab=quiz`;
  }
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
      ? `<button class="btn primary" data-mark-item="${esc(s.itemId)}">Mark item done</button>`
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
        ${c.correct ? gradeButtons(['hard', 'good', 'easy'], 'good') : '<div><button class="btn primary" data-grade="again">Next</button><span class="faint small" style="margin-left:12px">You’ll retry this question</span></div>'}</div>`;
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
    const fb = fbAll && prevAns && prevAns.text === c.text && fbAll.forAt === prevAns.at ? fbAll : null;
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
  const hint = (g) => S.session.cram && s.due > today() ? 'unchanged' : (g === 'again' ? 'now' : `${previewInterval(s, g)} d`);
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
  const s = S.session;
  const c = s?.cur;
  if (c?.phase !== 'revealed' || c.submitting) return;
  c.submitting = true;
  const q = S.qmap[c.qid].q;
  if (q.type === 'mcq' && !c.correct) g = 'again';
  schedule(c.qid, g, { cram: s.cram });
  if (q.type === 'open' && c.text) await postAnswer(c.qid, c.text, g, [...c.points], c.savedAt || null);
  if (S.session !== s) return;
  s.stats.done++; if (g === 'again') s.stats.again++; else s.stats.correct++;
  if (g === 'again') s.queue.splice(Math.min(s.idx + 4, s.queue.length), 0, c.qid);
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
      return `<div class="quiz done-screen"><h1>No cards queued yet</h1><p class="sub" style="margin:0 auto 28px">${newQuota() ? 'Complete an assignment or start a quiz to unlock review.' : 'Daily limit reached for new questions.'}</p>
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
async function render(scroll = true) {
  const h = location.hash || '#/';
  const route = h.split('?')[0];
  let html;
  if (route === '#/' || route === '#') planRoot.render(<Overview/>);
  else if (route.startsWith('#/week/')) planRoot.render(<Week key={route} n={parseInt(route.slice(7), 10)}/>);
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
  if (html !== undefined) {
    planRoot.render(null);
    app.innerHTML = html;
    bindView();
  } else app.replaceChildren();
  renderNav();
  showMenu(false);
  if (scroll && !route.startsWith('#/week/')) window.scrollTo({ top: 0 });
}
function bindView() {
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
    toast('Item marked done');
    location.hash = S.session?.back || '#/';
  });
  app.querySelector('[data-restart]')?.addEventListener('click', (e) => {
    S.session = null;
    if ((location.hash || '#/') === '#/review') { e.preventDefault(); render(); }
  });
  app.querySelector('[data-setting="dailyNew"]')?.addEventListener('change', (e) => { S.progress.settings.dailyNew = Math.min(200, Math.max(0, parseInt(e.target.value, 10) || 0)); e.target.value = S.progress.settings.dailyNew; save(); toast('Saved'); });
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
  document.querySelectorAll('button[data-theme-mode]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.themeMode === mode)));
  const mob = document.getElementById('theme-toggle-mobile');
  if (mob) mob.textContent = root.dataset.theme === 'dark' ? '☾' : '☀';
}
function toggleTheme() { applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); }
darkMQ.addEventListener('change', () => { if (themeMode() === 'system') applyTheme('system'); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && sidebar.classList.contains('open')) { showMenu(false); return; }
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
const menu = document.getElementById('menu-toggle');
const sidebar = document.getElementById('sidebar');
function showMenu(open) {
  sidebar.classList.toggle('open', open);
  menu.setAttribute('aria-expanded', String(open));
  if (open) sidebar.querySelector('a').focus();
  else if (sidebar.contains(document.activeElement) && menu.offsetWidth) menu.focus();
}
menu.addEventListener('click', () => showMenu(true));
document.querySelector('.dismiss').addEventListener('click', () => showMenu(false));
sidebar.addEventListener('click', e => { if (e.target.closest('a')) showMenu(false); });
window.addEventListener('hashchange', () => render());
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
    document.getElementById('topbar-title').textContent = S.plan.title;
    setSave(S.online ? 'Saved' : 'Server offline', !S.online);
    await render();
  } catch (e) {
    app.innerHTML = `<p class="muted">Could not load the plan: ${esc(e.message)}. Start the study-site server.</p>`;
  }
})();
