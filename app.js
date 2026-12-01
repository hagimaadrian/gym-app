'use strict';
/* GYM app – jurnal de antrenament offline (PWA)
   Datele stau pe telefon (localStorage) si se copiaza in Google Sheets la sincronizare. */

const APP_VERSION = '1.9.0';
const LS_KEY = 'gymapp.v1';

/* ---------------- Faze si scheme ---------------- */
const PHASES = {
  incalzire: { label: 'Încălzire', sheet: 'Incalzire', color: '#60a5fa' },
  pro:       { label: 'Încărcare progresivă', sheet: 'Incarcare pro', color: '#22c55e' },
  max:       { label: 'Încărcare MAX', sheet: 'Incarcare MAX', color: '#f97316' },
  deload:    { label: 'Deload', sheet: 'Deload', color: '#a78bfa' },
};
// Doar seriile de lucru (incalzirea pe aparat nu se noteaza). Editabile in Setari.
const DEFAULT_SCHEMES = { incalzire: [7, 7, 6, 6, 6], pro: [10, 10, 8, 8, 8], max: [10, 10, 8, 8, 8], deload: [4, 4, 3, 3, 3] };
const KIND_LABEL = { warmup: 'Încălz.', work: 'Lucru', amrap: 'MAX', deload: 'Deload' };
const KIND_SHEET = { warmup: 'incalzire', work: 'lucru', amrap: 'max', deload: 'deload' };
const DELOAD_PCT = 0.5;

/* ---------------- Utilitare ---------------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
function toDateStr(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function parseDate(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
const todayStr = () => toDateStr(new Date());
function addDays(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return toDateStr(d); }
function daysBetween(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 86400000); }
function mondayOf(s) { const d = parseDate(s); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return toDateStr(d); }
const fmtDate = s => s ? parseDate(s).toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const fmtShort = s => s ? parseDate(s).toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit' }) : '';
const num = v => { if (v === '' || v == null) return null; const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : null; };
const r1 = n => Math.round(n * 10) / 10;
const fmtKg = n => n == null ? '—' : r1(n).toLocaleString('ro-RO');
const fmtInt = n => n == null ? '—' : Math.round(n).toLocaleString('ro-RO');
const roundTo = (x, step) => Math.max(0, Math.round(x / step) * step);
const WEEKDAYS = ['Duminică', 'Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă'];

/* ---------------- Formule 1RM ---------------- */
// Media Epley + Brzycki. Repetari efective = repetari facute + RIR (cate mai puteai face).
// Doar serii de max 10 repetari (peste 10, estimarea nu mai e de incredere).
function e1rmOf(kg, reps, rir) {
  if (!kg || !reps || reps > 10) return null;
  const r = reps + (rir || 0);
  if (r > 15) return null;
  if (r <= 1) return kg;
  return kg * ((1 + r / 30) + 36 / (37 - r)) / 2;
}
// Procent din 1RM pentru un numar de repetari efective (inversul formulei de mai sus)
function pctFor(r) {
  if (r <= 1) return 1;
  return (1 / (1 + r / 30) + (37 - r) / 36) / 2;
}

/* ---------------- Stare ---------------- */
function defaultState() {
  const ex = (id, name, slot, o = {}) => ({ id, name, slot, step: 2.5, perHand: false, start1RM: null, ...o });
  return {
    version: 1,
    slots: [
      { id: 'piept', name: 'Piept', muscle: 'Piept', variants: ['bench', 'piept_aparat', 'piept_db'] },
      { id: 'squat', name: 'Squat', muscle: 'Picioare', variants: ['squat', 'fandari'] },
      { id: 'spate', name: 'Spate (ramat)', muscle: 'Spate', variants: ['ramat_bara', 'ramat_aparat', 'ramat_db'] },
      { id: 'deadlift', name: 'Deadlift', muscle: 'Lant posterior', variants: ['deadlift'] },
      { id: 'militar', name: 'Impins militar', muscle: 'Umeri', variants: ['militar_bara', 'militar_db', 'militar_aparat'] },
    ],
    // start1RM = estimari de pornire din saptamana 1 a ciclului din octombrie (Foaie11) – se pot corecta in Setari
    exercises: [
      ex('bench', 'Impins la piept cu bara', 'piept', { start1RM: 69 }),
      ex('piept_aparat', 'Impins la piept la aparat', 'piept'),
      ex('piept_db', 'Impins alternativ cu gantere', 'piept', { step: 2, perHand: true }),
      ex('squat', 'Squat cu bara', 'squat', { start1RM: 76 }),
      ex('fandari', 'Fandari cu gantere', 'squat', { step: 2, perHand: true }),
      ex('ramat_bara', 'Ramat cu bara aplecat', 'spate'),
      ex('ramat_aparat', 'Ramat la aparat', 'spate'),
      ex('ramat_db', 'Ramat alternativ cu gantere', 'spate', { step: 2, perHand: true }),
      ex('deadlift', 'Deadlift', 'deadlift', { start1RM: 90 }),
      ex('militar_bara', 'Impins militar cu bara din picioare', 'militar', { start1RM: 38.5 }),
      ex('militar_db', 'Impins militar cu gantere din asezat', 'militar', { step: 2, perHand: true }),
      ex('militar_aparat', 'Impins militar la aparat', 'militar'),
    ],
    days: [
      { key: 'A', name: 'Luni', weekday: 1, kind: 'strength', slots: ['piept', 'squat', 'spate'] },
      { key: 'B', name: 'Miercuri', weekday: 3, kind: 'cardio', activities: ['vo2', 'stretch'] },
      { key: 'C', name: 'Vineri', weekday: 5, kind: 'strength', slots: ['deadlift', 'militar'] },
    ],
    activities: [
      { id: 'vo2', name: 'VO2 Max' },
      { id: 'stretch', name: 'Stretching / Mobilitate' },
      { id: 'zona2', name: 'Alergare zona 2' },
      { id: 'squash', name: 'Squash' },
    ],
    cycles: [
      { id: 'c1', start: '2026-10-19', loadWeeks: 4 },
      { id: 'c2', start: '2026-11-30', loadWeeks: 4 },
    ],
    schemes: JSON.parse(JSON.stringify(DEFAULT_SCHEMES)),
    sessions: {},
    bodyweight: [],
    goals: [
      { id: 'g1', exId: 'bench', type: 'kg', value: 100 },
      { id: 'g2', exId: 'deadlift', type: 'bw', value: 2 },
    ],
    settings: { syncUrl: '', syncToken: '', lastSync: null, lastSyncStatus: '' },
  };
}

let S = defaultState();
const exById = id => S.exercises.find(e => e.id === id);
const slotById = id => S.slots.find(s => s.id === id);
const dayByKey = k => S.days.find(d => d.key === k);
const sortedDays = () => [...S.days].sort((a, b) => ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7));
const actById = id => S.activities.find(a => a.id === id);
const schemeFor = phase => (S.schemes && S.schemes[phase] && S.schemes[phase].length ? S.schemes[phase] : DEFAULT_SCHEMES[phase]);

/* ---------------- Cicluri ---------------- */
const sortedCycles = () => [...S.cycles].sort((a, b) => a.start.localeCompare(b.start));
const cycleLen = c => c.loadWeeks + 2;
function cycleFor(date) {
  let found = null;
  for (const c of sortedCycles()) { const d = daysBetween(c.start, date); if (d >= 0 && d < cycleLen(c) * 7) found = c; }
  return found;
}
function phaseOfWeek(week, N) { return week === 1 ? 'incalzire' : week <= N ? 'pro' : week === N + 1 ? 'max' : 'deload'; }
function weekInfo(date) {
  const c = cycleFor(date);
  if (!c) return null;
  const week = Math.floor(daysBetween(c.start, date) / 7) + 1;
  const N = c.loadWeeks;
  const phase = phaseOfWeek(week, N);
  return {
    cycle: c, cycleNo: sortedCycles().indexOf(c) + 1, week, total: cycleLen(c), phase,
    proIdx: phase === 'pro' ? week - 2 : null, proCount: N - 1,
    weekStart: addDays(c.start, (week - 1) * 7),
  };
}

/* ---------------- Prescriptie ---------------- */
// Ce trebuie facut la seria idx (repetari reps) in faza curenta: tip, RIR tinta, pauza (sec)
function prescribe(info, idx, reps) {
  const p = info ? info.phase : 'pro';
  if (p === 'deload') return { kind: 'deload', rir: null, pct: DELOAD_PCT, rest: 90 };
  if (reps > 10) return { kind: 'warmup', rir: 6, rest: 60 };
  if (p === 'incalzire') return { kind: 'work', rir: 4, rest: 120 };
  if (p === 'max') {
    if (idx === schemeFor('max').length - 1) return { kind: 'amrap', rir: 0, rest: 180 };
    return { kind: 'work', rir: reps >= 10 ? 2 : 1, rest: reps >= 10 ? 150 : 180 };
  }
  // pro: primele saptamani putin mai usor, ultima saptamana pro la tinta
  const bonus = info && info.proCount > 1 ? Math.max(0, Math.min(2, info.proCount - 1 - info.proIdx)) : 0;
  return { kind: 'work', rir: (reps >= 10 ? 3 : 2) + bonus, rest: reps >= 10 ? 150 : 180 };
}
function targetKg(oneRM, presc, reps, step) {
  if (!oneRM) return null;
  const pct = presc.pct != null ? presc.pct : pctFor(reps + presc.rir);
  return roundTo(oneRM * pct, step);
}
const sortedSessions = () => Object.values(S.sessions).sort((a, b) => (a.date + a.dayKey).localeCompare(b.date + b.dayKey));

// 1RM curent: cea mai buna estimare din ultima sesiune (fara deload) inainte de `beforeDate`
function current1RM(exId, beforeDate) {
  const list = sortedSessions().filter(s => !beforeDate || s.date < beforeDate).reverse();
  for (const s of list) {
    const info = weekInfo(s.date);
    if (info && info.phase === 'deload') continue;
    let best = null;
    for (const en of Object.values(s.entries || {})) for (const st of en.sets || []) {
      if ((st.exId || en.exId) !== exId) continue;
      const e = e1rmOf(st.kg, st.reps, st.rir);
      if (e && (best == null || e > best)) best = e;
    }
    if (best != null) return { value: best, date: s.date, source: 'auto' };
  }
  const ex = exById(exId);
  return ex && ex.start1RM ? { value: ex.start1RM, date: null, source: 'start' } : null;
}

// Pauza de la ultima sedinta de forta (vacanta, boala). >= 14 zile: greutati -5%; >= 28 zile: -10%
const GAP_SOFT = 14, GAP_HARD = 28;
function gapInfo(date) {
  const prev = sortedSessions().filter(s => s.date < date && Object.values(s.entries || {}).some(e => (e.sets || []).length)).pop();
  if (!prev) return null;
  const days = daysBetween(prev.date, date);
  return { days, last: prev.date, factor: days >= GAP_HARD ? 0.9 : days >= GAP_SOFT ? 0.95 : 1 };
}

// Verdict pe seriile de lucru ale unui exercitiu
function judge(sets) {
  const w = sets.filter(s => (s.kind === 'work' || s.kind === 'amrap') && s.reps != null);
  if (!w.length) return null;
  let missed = 0; const rirDiff = [], restRatio = [];
  for (const s of w) {
    if (s.tReps && s.reps < s.tReps) missed += s.tReps - s.reps;
    if (s.kind !== 'amrap' && s.rir != null && s.tRir != null) rirDiff.push(s.rir - s.tRir);
    if (s.rest && s.tRest) restRatio.push(s.rest / s.tRest);
  }
  const d = rirDiff.length ? avg(rirDiff) : 0;
  const rest = restRatio.length ? avg(restRatio) : 1;
  let level = 'ok', text = 'Greutate potrivită — continuă așa.';
  if (missed >= 2 || d <= -2) { level = 'greu'; text = 'Prea greu: ai ratat repetări sau ai fost prea aproape de eșec. Data viitoare greutatea recomandată scade automat.'; }
  else if (missed === 0 && d >= 2) { level = 'usor'; text = 'Prea ușor: mai aveai repetări în rezervă. Data viitoare greutatea recomandată crește automat.'; }
  if (rest > 1.4) text += ` Pauzele au fost cu ~${Math.round((rest - 1) * 100)}% mai lungi decât ținta — semn că ești la limită.`;
  return { level, text };
}

/* ---------------- Agregari ---------------- */
function allSets() {
  const out = [];
  for (const s of Object.values(S.sessions)) {
    const info = weekInfo(s.date);
    for (const [slotId, en] of Object.entries(s.entries || {})) for (const st of en.sets || []) {
      out.push({ ...st, date: s.date, sessionId: s.id, dayKey: s.dayKey, slotId, exId: st.exId || en.exId, info });
    }
  }
  return out;
}
function setVol(st) { const ex = exById(st.exId); return (st.kg || 0) * (st.reps || 0) * (ex && ex.perHand ? 2 : 1); }
const isWork = st => st.kind === 'work' || st.kind === 'amrap';
const isHard = st => isWork(st) && (st.rir == null || st.rir <= 4);
function aggregate(sets) {
  const a = { vol: 0, volWork: 0, hard: 0, reps: 0, sets: 0, e1: null, kgReps: 0, repsW: 0 };
  for (const st of sets) {
    if (st.reps == null) continue;
    const v = setVol(st);
    a.vol += v; a.reps += st.reps; a.sets++;
    if (isWork(st)) { a.volWork += v; a.kgReps += (st.kg || 0) * st.reps; a.repsW += st.reps; }
    if (isHard(st)) a.hard++;
    if (!st.info || st.info.phase !== 'deload') { const e = e1rmOf(st.kg, st.reps, st.rir); if (e && (a.e1 == null || e > a.e1)) a.e1 = e; }
  }
  a.avgKg = a.repsW ? a.kgReps / a.repsW : null;
  return a;
}
function groupKey(st, by) {
  if (by === 'session') return { k: st.date + st.dayKey, label: `${fmtShort(st.date)} ${dayByKey(st.dayKey)?.name || ''}` };
  if (by === 'week') { const m = mondayOf(st.date); const i = st.info; return { k: m, label: `Săpt. ${fmtShort(m)}${i ? ` · C${i.cycleNo}S${i.week}` : ''}` }; }
  if (by === 'cycle') { const i = st.info; return i ? { k: i.cycle.start, label: `Ciclul ${i.cycleNo} (${i.cycle.loadWeeks}+2 săpt.)` } : { k: '0000', label: 'Fără ciclu' }; }
  return { k: st.date.slice(0, 4), label: st.date.slice(0, 4) };
}
function regressionPerDay(points) { // points: [{date, y}]
  if (points.length < 3) return null;
  const x0 = points[0].date;
  const xs = points.map(p => daysBetween(x0, p.date)), ys = points.map(p => p.y);
  const mx = avg(xs), my = avg(ys);
  let nu = 0, de = 0;
  xs.forEach((x, i) => { nu += (x - mx) * (ys[i] - my); de += (x - mx) ** 2; });
  if (!de || xs[xs.length - 1] - xs[0] < 14) return null;
  return nu / de;
}
function e1rmSeries(exId) {
  const by = {};
  for (const st of allSets()) {
    if (st.exId !== exId || (st.info && st.info.phase === 'deload')) continue;
    const e = e1rmOf(st.kg, st.reps, st.rir);
    if (e && (!by[st.date] || e > by[st.date])) by[st.date] = e;
  }
  return Object.entries(by).sort().map(([date, y]) => ({ date, y }));
}
// Greutatea corporala la o data: ultima cantarire de dinainte (sau prima de dupa, daca nu exista)
function bwAt(date) {
  const b = [...S.bodyweight].sort((a, c) => a.date.localeCompare(c.date));
  if (!b.length) return null;
  const before = b.filter(x => x.date <= date);
  return before.length ? before[before.length - 1].kg : b[0].kg;
}
const fmtRatio = r => r == null ? '—' : (Math.round(r * 100) / 100).toLocaleString('ro-RO', { minimumFractionDigits: 2 }) + '×';
const latestBw = () => { const b = [...S.bodyweight].sort((a, c) => a.date.localeCompare(c.date)); return b.length ? b[b.length - 1] : null; };
function goalTarget(g) { if (g.type === 'kg') return g.value; const bw = latestBw(); return bw ? g.value * bw.kg : null; }

/* ---------------- Durata sedintei ---------------- */
// startedAt / warmupEnd / endedAt = momente (ms). Sedinta neterminata: durata pana acum.
function sessionDuration(s, now) {
  if (!s || !s.startedAt) return null;
  return (s.endedAt || now || s.startedAt) - s.startedAt;
}

/* ---------------- Export pentru Google Sheets ---------------- */
const noDia = v => typeof v === 'string' ? v.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : v;
function buildTables() {
  const serii = [['Data', 'Ciclu', 'Saptamana', 'Faza', 'Ziua', 'Grupa', 'Exercitiu', 'Seria', 'Tip', 'Kg', 'Repetari', 'RIR', 'Kg tinta', 'Rep tinta', 'Pauza (s)', 'Volum (kg)', '1RM estimat', 'ID']];
  const sets = allSets().sort((a, b) => (a.date + a.dayKey + a.slotId).localeCompare(b.date + b.dayKey + b.slotId) || a.idx - b.idx);
  let grp = '', nr = 0;
  for (const st of sets) {
    const g = st.date + st.dayKey + st.slotId; nr = g === grp ? nr + 1 : 1; grp = g;
    const i = st.info, sl = slotById(st.slotId), ex = exById(st.exId);
    const e = e1rmOf(st.kg, st.reps, st.rir);
    serii.push([st.date, i ? i.cycleNo : '', i ? i.week : '', i ? PHASES[i.phase].sheet : '', dayByKey(st.dayKey)?.name || '', sl ? sl.muscle : '', ex ? ex.name : st.exId,
      nr, KIND_SHEET[st.kind] || '', st.kg ?? '', st.reps ?? '', st.rir ?? '', st.tKg ?? '', st.tReps ?? '', st.rest ?? '', r1(setVol(st)), e ? r1(e) : '', st.id]);
  }
  const cardio = [['Data', 'Ziua', 'Activitate', 'Minute', 'Puls mediu', 'Puls maxim', 'Notite']];
  for (const s of sortedSessions()) for (const c of s.cardio || []) cardio.push([s.date, dayByKey(s.dayKey)?.name || '', actById(c.act)?.name || c.act, c.minutes ?? '', c.hrAvg ?? '', c.hrMax ?? '', c.note || '']);
  const greutate = [['Data', 'Greutate (kg)']].concat([...S.bodyweight].sort((a, b) => a.date.localeCompare(b.date)).map(b => [b.date, b.kg]));
  const hm = t => t ? new Date(t).toTimeString().slice(0, 5) : '';
  const hasContent = s => s.startedAt || s.note || (s.cardio || []).length || Object.values(s.entries || {}).some(e => (e.sets || []).length);
  const sedinte = [['Data', 'Ziua', 'Start', 'Final', 'Durata (min)', 'Incalzire generala (min)', 'Notite']].concat(sortedSessions().filter(hasContent).map(s => {
    const d = s.endedAt ? sessionDuration(s) : null, w = s.startedAt && s.warmupEnd ? Math.round((s.warmupEnd - s.startedAt) / 60000) : '';
    return [s.date, dayByKey(s.dayKey)?.name || '', hm(s.startedAt), s.startedAt && !s.endedAt ? 'in curs' : hm(s.endedAt), d != null ? Math.round(d / 60000) : '', w, s.note || ''];
  }));
  const clean = t => t.map(r => r.map(noDia)); // in tabel fara diacritice (usor de cautat/filtrat)
  return { App_Serii: clean(serii), App_Cardio: clean(cardio), App_Greutate: greutate, App_Sedinte: clean(sedinte) };
}

/* ---------------- Exporturi pentru teste (Node) ---------------- */
if (typeof module !== 'undefined') {
  module.exports = { bwAt, gapInfo, schemeFor, sessionDuration, e1rmOf, pctFor, weekInfo, prescribe, targetKg, current1RM, judge, aggregate, allSets, buildTables, regressionPerDay, mondayOf, addDays,
    setState: s => { S = s; }, defaultState, PHASES };
}

/* =========================================================
   Interfata (ruleaza doar in browser)
   ========================================================= */
if (typeof document !== 'undefined') {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const ui = { tab: 'azi', date: todayStr(), dayKey: null, variant: {}, editing: null, progEx: 'bench', group: 'week', scope: 'ex', extraAct: '' };

  /* ---- persistenta ---- */
  function load() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) { const d = JSON.parse(raw); S = Object.assign(defaultState(), d); S.settings = Object.assign(defaultState().settings, d.settings || {}); }
    } catch (e) { console.error(e); }
  }
  let syncTimer = null;
  function save(sync = true) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) { toast('Nu am putut salva pe telefon: ' + e.message); }
    if (sync && S.settings.syncUrl) { clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNow(false), 4000); }
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  function toast(msg, actLabel, fn) {
    const t = $('#toast');
    t.innerHTML = esc(msg) + (actLabel ? ` <button class="toastbtn" data-action="undo">${esc(actLabel)}</button>` : '');
    ui.undo = fn || null; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; ui.undo = null; }, actLabel ? 6000 : 3500);
  }

  /* ---- stergere serie prin glisare spre stanga ---- */
  function removeRow(key) {
    const [slotId, idxS] = key.split(':'); const idx = +idxS;
    const sess = getSession(true);
    const en = sess.entries[slotId];
    const set = en && en.sets.find(x => x.idx === idx);
    if (set) {
      en.sets = en.sets.filter(x => x.idx !== idx);
      const exId = en.exId;
      if (!en.sets.length) delete sess.entries[slotId];
      save(); rerender();
      toast('Serie ștearsă', 'Anulează', () => {
        const e2 = sess.entries[slotId] = sess.entries[slotId] || { exId, sets: [] };
        e2.sets = e2.sets.concat(set).sort((a, b) => a.idx - b.idx); save(); rerender();
      });
    } else {
      sess.hidden = sess.hidden || {};
      (sess.hidden[slotId] = sess.hidden[slotId] || []).push(idx);
      save(); rerender();
      toast('Serie scoasă', 'Anulează', () => { sess.hidden[slotId] = sess.hidden[slotId].filter(x => x !== idx); save(); rerender(); });
    }
  }
  let sw = null;
  document.addEventListener('touchstart', e => {
    const row = e.target.closest('[data-swipe]'); if (!row) return;
    const t = e.touches[0]; sw = { row, x: t.clientX, y: t.clientY, dx: 0, lock: null };
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!sw) return;
    const t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    if (sw.lock == null) { if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return; sw.lock = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'; if (sw.lock === 'h') sw.row.style.transition = 'none'; }
    if (sw.lock !== 'h') return;
    e.preventDefault();
    sw.dx = Math.min(0, dx);
    sw.row.style.transform = `translateX(${sw.dx}px)`;
    sw.row.classList.toggle('swipe-del', sw.dx < -90);
  }, { passive: false });
  document.addEventListener('touchend', () => {
    if (!sw) return;
    const { row, dx, lock } = sw; sw = null; row.style.transition = '';
    if (lock === 'h' && dx < -90) { row.style.transform = 'translateX(-110%)'; setTimeout(() => removeRow(row.dataset.swipe), 150); }
    else { row.style.transform = ''; row.classList.remove('swipe-del'); }
  });

  /* ---- cronometru ---- */
  const timer = { end: null, total: 0, label: '', fired: false, int: null, lock: null };
  let actx = null;
  function unlockAudio() { try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) { /* fara sunet */ } }
  function beep() {
    if (!actx) return;
    [0, 0.35, 0.7].forEach(t => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(actx.destination);
      const s = actx.currentTime + t; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.4, s + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.25);
      o.start(s); o.stop(s + 0.3);
    });
  }
  async function wake(on) {
    try {
      if (on && !timer.lock && navigator.wakeLock) timer.lock = await navigator.wakeLock.request('screen');
      if (!on && timer.lock) { await timer.lock.release(); timer.lock = null; }
    } catch (e) { /* nesuportat */ }
  }
  function startTimer(sec, label) {
    timer.total = sec; timer.end = Date.now() + sec * 1000; timer.label = label; timer.fired = false;
    clearInterval(timer.int); timer.int = setInterval(tickTimer, 250); tickTimer(); wake(true);
  }
  function stopTimer() { timer.end = null; clearInterval(timer.int); tickTimer(); wake(false); }
  const mmss = s => `${Math.floor(Math.abs(s) / 60)}:${String(Math.abs(s) % 60).padStart(2, '0')}`;
  function tickTimer() {
    const el = $('#timer');
    if (!timer.end) { el.hidden = true; return; }
    const left = Math.round((timer.end - Date.now()) / 1000);
    el.hidden = false;
    el.classList.toggle('over', left <= 0);
    $('#timer-time').textContent = (left < 0 ? '+' : '') + mmss(left);
    $('#timer-label').textContent = left > 0 ? `Pauză · ${timer.label}` : 'Gata pauza — următoarea serie!';
    $('#timer-bar').style.width = Math.max(0, Math.min(100, 100 * left / timer.total)) + '%';
    if (left <= 0 && !timer.fired) { timer.fired = true; beep(); if (navigator.vibrate) navigator.vibrate([300, 120, 300]); }
    if (left < -300) stopTimer();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && timer.end) { tickTimer(); wake(true); } });

  /* ---- grafic simplu SVG ---- */
  function lineChart(points, opts = {}) {
    if (!points.length) return '<p class="muted">Încă nu sunt date.</p>';
    const W = 340, H = opts.h || 150, P = { l: 34, r: 8, t: 10, b: 20 };
    const xs = points.map(p => parseDate(p.date).getTime());
    let ys = points.map(p => p.y); if (opts.goal) ys = ys.concat(opts.goal);
    let x0 = Math.min(...xs), x1 = Math.max(...xs); if (x0 === x1) { x0 -= 86400000; x1 += 86400000; }
    let y0 = Math.min(...ys), y1 = Math.max(...ys); const pad = (y1 - y0) * 0.1 || 5; y0 -= pad; y1 += pad;
    const X = x => P.l + (x - x0) / (x1 - x0) * (W - P.l - P.r), Y = y => P.t + (1 - (y - y0) / (y1 - y0)) * (H - P.t - P.b);
    const path = points.map((p, i) => `${i ? 'L' : 'M'}${X(xs[i]).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
    const color = opts.color || 'var(--accent)';
    let g = '';
    for (let k = 0; k <= 3; k++) { const v = y0 + (y1 - y0) * k / 3; g += `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${P.l - 4}" y="${Y(v) + 3}" class="ax" text-anchor="end">${Math.round(v)}</text>`; }
    if (opts.goal) g += `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(opts.goal)}" y2="${Y(opts.goal)}" class="goal"/><text x="${W - P.r}" y="${Y(opts.goal) - 3}" class="ax goaltxt" text-anchor="end">obiectiv ${fmtKg(opts.goal)}</text>`;
    const dots = points.map((p, i) => `<circle cx="${X(xs[i]).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="3" fill="${color}"><title>${fmtDate(p.date)}: ${fmtKg(p.y)}</title></circle>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" class="chart">${g}<path d="${path}" fill="none" stroke="${color}" stroke-width="2"/>${dots}
      <text x="${P.l}" y="${H - 4}" class="ax">${fmtShort(points[0].date)}</text><text x="${W - P.r}" y="${H - 4}" class="ax" text-anchor="end">${fmtShort(points[points.length - 1].date)}</text></svg>`;
  }
  const delta = (a, b) => { if (a == null || b == null || !b) return ''; const d = (a - b) / b * 100; const cls = d > 0.5 ? 'up' : d < -0.5 ? 'down' : 'flat'; return `<span class="delta ${cls}">${d > 0 ? '+' : ''}${Math.round(d)}%</span>`; };

  /* ---- sesiuni ---- */
  const sessionId = (date, key) => `${date}_${key}`;
  function getSession(create) {
    const id = sessionId(ui.date, ui.dayKey);
    if (!S.sessions[id] && create) S.sessions[id] = { id, date: ui.date, dayKey: ui.dayKey, entries: {}, cardio: [], note: '', updatedAt: Date.now() };
    return S.sessions[id];
  }
  function defaultDayKey(date) {
    const wd = parseDate(date).getDay();
    for (let o = 0; o < 7; o++) { const d = S.days.find(x => x.weekday === (wd + o) % 7); if (d) return d.key; }
    return S.days[0].key;
  }
  const hms = ms => { const t = Math.max(0, Math.floor(ms / 1000)); const hh = Math.floor(t / 3600), mm = Math.floor(t % 3600 / 60), ss = t % 60; return (hh ? hh + ':' + String(mm).padStart(2, '0') : mm) + ':' + String(ss).padStart(2, '0'); };
  function renderClockCard(sess) {
    if (!sess || !sess.startedAt) return `<div class="card clockcard"><button class="btn big" data-action="startSession">▶ Începe ședința</button><span class="muted small">Pornește-l când începi încălzirea (bandă, coardă…)</span></div>`;
    const running = !sess.endedAt;
    const warm = sess.warmupEnd ? `din care încălzire <b>${hms(sess.warmupEnd - sess.startedAt)}</b> · antrenament <b data-clock-train="${sess.id}">${hms(sessionDuration(sess, Date.now()) - (sess.warmupEnd - sess.startedAt))}</b>`
      : (running ? `<button class="chip" data-action="warmupDone">Marchează finalul încălzirii</button> <span class="muted">(ceasul merge mai departe)</span>` : '');
    return `<div class="card clockcard ${running ? 'running' : ''}">
      <div><div class="muted small">${running ? 'Durata totală a ședinței' : 'Ședință terminată'} · start ${new Date(sess.startedAt).toTimeString().slice(0, 5)}</div>
      <div class="clockbig" data-clock="${sess.id}">${hms(sessionDuration(sess, Date.now()))}</div><div class="small">${warm}</div>
      ${sess.autoEnded ? '<div class="small muted">Închisă automat după 3 ore, la ultima serie notată (uitasei să apeși Termină).</div>' : ''}</div>
      <div class="col">${running ? '<button class="btn ghost" data-action="endSession">■ Termină</button>' : '<button class="link" data-action="resumeSession">reia</button>'}<button class="link danger small" data-action="resetSession">resetează</button></div></div>`;
  }
  // ceasul de sus: ședința în curs (oricare ar fi ziua afișată)
  function runningSession() { return Object.values(S.sessions).find(s => s.startedAt && !s.endedAt); }
  // Ședință uitată pornită: după 3 ore se închide singură, la ultima activitate (ultima serie / cardio salvat)
  const AUTO_END_MS = 3 * 3600000;
  function autoEndSessions() {
    let changed = false;
    for (const s of Object.values(S.sessions)) {
      if (!s.startedAt || s.endedAt || Date.now() - s.startedAt < AUTO_END_MS) continue;
      const last = Math.max(lastSetTs(s), s.updatedAt || 0);
      s.endedAt = last > s.startedAt + 60000 ? Math.min(last, s.startedAt + AUTO_END_MS) : s.startedAt + AUTO_END_MS;
      s.autoEnded = true; changed = true;
    }
    if (changed) { save(); if (ui.tab === 'azi') rerender(); }
  }
  function tickClock() {
    autoEndSessions();
    const r = runningSession(), el = document.getElementById('clock');
    if (el) { el.hidden = !r; if (r) el.textContent = '⏱ ' + hms(Date.now() - r.startedAt); }
    for (const c of document.querySelectorAll('[data-clock]')) { const s = S.sessions[c.dataset.clock]; if (s) c.textContent = hms(sessionDuration(s, Date.now())); }
    for (const c of document.querySelectorAll('[data-clock-train]')) { const s = S.sessions[c.dataset.clockTrain]; if (s && s.warmupEnd) c.textContent = hms(sessionDuration(s, Date.now()) - (s.warmupEnd - s.startedAt)); }
  }
  setInterval(tickClock, 1000);
  function lastSetTs(sess) {
    let t = 0;
    for (const en of Object.values(sess.entries || {})) for (const st of en.sets || []) if (st.ts > t) t = st.ts;
    return t;
  }

  /* ---- AZI ---- */
  function renderHero(info) {
    if (!info) return `<div class="card hero"><b>Nu ești într-un ciclu.</b><p class="muted">Creează un ciclu nou din Setări.</p><button class="btn" data-action="tab" data-tab="setari">Setări</button></div>`;
    const segs = Array.from({ length: info.total }, (_, i) => { const ph = phaseOfWeek(i + 1, info.cycle.loadWeeks); return `<span class="seg ${i + 1 === info.week ? 'cur' : ''} ${i + 1 < info.week ? 'past' : ''}" style="--c:${PHASES[ph].color}" title="S${i + 1} ${PHASES[ph].label}">${i + 1}</span>`; }).join('');
    const nextPh = info.week < info.total ? PHASES[phaseOfWeek(info.week + 1, info.cycle.loadWeeks)].label : 'ciclu nou';
    return `<div class="card hero">
      <div class="hero-top"><span class="pill" style="--c:${PHASES[info.phase].color}">${PHASES[info.phase].label}</span><span class="muted">Ciclul ${info.cycleNo}</span></div>
      <div class="hero-week">Săptămâna ${info.week} <small>din ${info.total}</small></div>
      <div class="segs">${segs}</div>
      <div class="muted small">${fmtDate(info.weekStart)} – ${fmtDate(addDays(info.weekStart, 6))} · urmează: ${nextPh}</div>
    </div>`;
  }

  function renderSetRow(slot, exId, i, reps, presc, set, oneRM, editing, pos) {
    const ex = exById(exId);
    const tKg = reps ? targetKg(oneRM, presc, reps, ex.step) : null;
    const tgt = reps ? `${reps} × ${tKg != null ? fmtKg(tKg) + ' kg' : '? kg'}${presc.rir != null ? ` · RIR ${presc.rir}` : ''}` : 'serie extra';
    const kind = presc.kind;
    if (set && !editing) {
      const hit = set.tReps ? (set.reps >= set.tReps ? 'hit' : 'miss') : '';
      return `<div class="setrow done ${kind}" data-swipe="${slot.id}:${i}"><span class="sn">${pos}</span><span class="kind">${KIND_LABEL[set.kind] || ''}</span>
        <span class="val ${hit}"><b>${fmtKg(set.kg)}</b> kg × <b>${set.reps}</b>${set.rir != null ? ` <small>RIR ${set.rir}</small>` : ''}</span>
        <button class="icon" data-action="editSet" data-slot="${slot.id}" data-idx="${i}" aria-label="Modifică">✎</button></div>`;
    }
    const kgV = set ? set.kg : tKg ?? '';
    const repV = set ? set.reps : reps ?? '';
    const rirV = set ? set.rir : null;
    const rirOpts = ['', 0, 1, 2, 3, 4, 5].map(v => `<option value="${v}" ${v !== '' && rirV === v ? 'selected' : ''}>${v === '' ? 'RIR' : v === 5 ? '5+' : v}</option>`).join('');
    return `<div class="setrow todo ${kind}" data-row="${slot.id}:${i}" data-swipe="${slot.id}:${i}">
      <span class="sn">${pos}</span><span class="kind">${KIND_LABEL[kind] || ''}</span>
      <div class="tgt small muted">${tgt}</div>
      <div class="inputs">
        <label><input class="kg" inputmode="decimal" value="${kgV}" placeholder="kg"><span>kg</span></label>
        <label><input class="reps" inputmode="numeric" value="${repV}" placeholder="rep"><span>rep</span></label>
        <select class="rir">${rirOpts}</select>
        <button class="ok" data-action="saveSet" data-slot="${slot.id}" data-idx="${i}" data-reps="${reps || ''}" data-kind="${kind}" data-tkg="${tKg ?? ''}" data-trir="${presc.rir ?? ''}" data-trest="${presc.rest}">✓</button>
        ${set ? `<button class="icon del" data-action="delSet" data-slot="${slot.id}" data-idx="${i}" aria-label="Șterge">🗑</button>` : ''}
      </div></div>`;
  }

  // Reper pentru incalzirea pe aparat (nu se noteaza): ~50% × 10 si ~75% × 5 din prima serie de lucru
  function warmupHint(exId, oneRM, info) {
    if (!oneRM || !info || info.phase === 'deload') return '';
    const ex = exById(exId), sch = schemeFor(info.phase);
    const w = targetKg(oneRM, prescribe(info, 0, sch[0]), sch[0], ex.step);
    if (!w) return '';
    return `<div class="warm small">Încălzire (nu se notează): ${fmtKg(roundTo(w * 0.5, ex.step))} kg × 10 → ${fmtKg(roundTo(w * 0.75, ex.step))} kg × 5</div>`;
  }
  function renderSlot(slot, sess, info) {
    const entry = sess && sess.entries[slot.id];
    const exId = ui.variant[slot.id] || (entry && entry.exId) || slot.variants[0];
    const ex = exById(exId);
    const one0 = current1RM(exId, ui.date);
    const gap = gapInfo(ui.date);
    const one = one0 && gap && gap.factor < 1 ? { ...one0, value: one0.value * gap.factor, reduced: Math.round((1 - gap.factor) * 100) } : one0;
    const scheme = schemeFor(info ? info.phase : 'pro');
    const sets = (entry && entry.sets) || [];
    const n = Math.max(scheme.length, sets.length ? Math.max(...sets.map(s => s.idx)) + 1 : 0) + (ui.extra && ui.extra[slot.id] || 0);
    let rows = '', pos = 0;
    const hiddenN = sess && sess.hidden ? (sess.hidden[slot.id] || []).filter(i => !sets.some(x => x.idx === i)).length : 0;
    for (let i = 0; i < n; i++) {
      const reps = scheme[i] || null;
      const set = sets.find(s => s.idx === i);
      if (!set && sess && sess.hidden && (sess.hidden[slot.id] || []).includes(i)) continue;
      const presc = reps ? prescribe(info, i, reps) : (set ? { kind: set.kind, rir: set.tRir, rest: set.tRest || 120 } : { kind: 'work', rir: null, rest: 120 });
      pos++;
      rows += renderSetRow(slot, exId, i, reps, presc, set, one && one.value, ui.editing === `${slot.id}:${i}`, pos);
    }
    const chips = slot.variants.length > 1 ? `<div class="chips">${slot.variants.map(v => `<button class="chip ${v === exId ? 'on' : ''}" data-action="variant" data-slot="${slot.id}" data-ex="${v}">${esc(exById(v).name)}</button>`).join('')}</div>` : '';
    const mySets = sets.map(s => ({ ...s, exId: s.exId || exId, info }));
    const ag = aggregate(mySets);
    // ultima sesiune anterioara cu acelasi exercitiu
    const prev = allSets().filter(s => s.exId === exId && s.date < ui.date);
    const prevDate = prev.length ? prev.map(s => s.date).sort().pop() : null;
    const agPrev = prevDate ? aggregate(prev.filter(s => s.date === prevDate)) : null;
    const j = judge(mySets);
    const goal = S.goals.find(g => g.exId === exId);
    const gT = goal ? goalTarget(goal) : null;
    return `<div class="card slot">
      <div class="slot-head"><h3>${esc(slot.name)}</h3><span class="muted small">${one ? `1RM ${one.source === 'start' ? 'de pornire' : 'estimat'}: <b>${fmtKg(one.value)} kg</b>${one.reduced ? ` <span class="warnc">(−${one.reduced}% după pauză)</span>` : ''}${bwAt(ui.date) ? ` · <b>${fmtRatio(one.value / bwAt(ui.date))}</b> greutatea ta` : ''}` : 'fără 1RM — alege o greutate de probă'}</span></div>
      ${chips}
      ${goal && gT && one ? `<div class="goalbar small"><span style="width:${Math.min(100, one.value / gT * 100)}%"></span><em>${fmtKg(one.value)} / ${fmtKg(gT)} kg obiectiv</em></div>` : ''}
      ${warmupHint(exId, one && one.value, info)}
      <div class="sets">${rows}</div>
      <div class="row between"><button class="link" data-action="addSet" data-slot="${slot.id}">+ serie</button><span class="muted small">${hiddenN ? `<button class="link" data-action="showHidden" data-slot="${slot.id}">↺ arată seriile scoase (${hiddenN})</button>` : '← glisează o serie ca s-o ștergi'}</span></div>
      ${ag.sets ? `<div class="sum">
        <div><span>Volum total</span><b>${fmtInt(ag.vol)} kg</b>${agPrev ? delta(ag.vol, agPrev.vol) : ''}</div>
        <div><span>Volum lucru</span><b>${fmtInt(ag.volWork)} kg</b>${agPrev ? delta(ag.volWork, agPrev.volWork) : ''}</div>
        <div><span>Repetări</span><b>${ag.reps}</b>${agPrev ? delta(ag.reps, agPrev.reps) : ''}</div>
        <div><span>1RM azi</span><b>${fmtKg(ag.e1)}</b>${agPrev ? delta(ag.e1, agPrev.e1) : ''}</div>
      </div>${agPrev ? `<div class="muted small">comparat cu ${fmtDate(prevDate)}: ${fmtInt(agPrev.vol)} kg, ${agPrev.reps} rep., kg mediu ${fmtKg(agPrev.avgKg)} → azi ${fmtKg(ag.avgKg)}</div>` : ''}` : ''}
      ${j ? `<div class="verdict ${j.level}">${j.text}</div>` : ''}
      ${ex.perHand ? '<div class="muted small">Kg = greutatea unei gantere (volumul se dublează automat).</div>' : ''}
    </div>`;
  }

  function renderCardio(act, c) {
    return `<div class="card cardio" data-act="${act.id}" data-cid="${c ? c.id : ''}">
      <h3>${esc(act.name)} ${c ? '<span class="tick">✓</span>' : ''}</h3>
      <div class="inputs grid3">
        <label>Minute<input class="c-min" inputmode="decimal" value="${c && c.minutes != null ? c.minutes : ''}"></label>
        <label>Puls mediu<input class="c-hra" inputmode="numeric" value="${c && c.hrAvg != null ? c.hrAvg : ''}"></label>
        <label>Puls max<input class="c-hrm" inputmode="numeric" value="${c && c.hrMax != null ? c.hrMax : ''}"></label>
      </div>
      <input class="c-note" placeholder="Notițe (ce ai lucrat, cum a mers)" value="${esc(c ? c.note : '')}">
      <div class="row"><button class="btn" data-action="saveCardio">Salvează</button>${c ? '<button class="link danger" data-action="delCardio">Șterge</button>' : ''}</div>
    </div>`;
  }

  function dayTotals(dateFrom, dateTo, dayKey) {
    return aggregate(allSets().filter(s => s.date >= dateFrom && s.date <= dateTo && (!dayKey || s.dayKey === dayKey)));
  }

  function renderAzi() {
    if (!ui.dayKey || !dayByKey(ui.dayKey)) ui.dayKey = defaultDayKey(ui.date);
    const info = weekInfo(ui.date);
    const day = dayByKey(ui.dayKey);
    const sess = getSession(false);
    let h = renderHero(info);
    h += renderClockCard(sess);
    h += `<div class="card row wrap"><input type="date" value="${ui.date}" data-change="date">
      <div class="chips">${sortedDays().map(d => `<button class="chip ${d.key === ui.dayKey ? 'on' : ''}" data-action="day" data-key="${d.key}">${esc(d.name)}</button>`).join('')}</div></div>`;
    const gap = gapInfo(ui.date);
    if (gap && gap.days >= GAP_SOFT) {
      const fresh = info && info.week === 1;
      h += `<div class="card gapcard"><b>Revenire după pauză</b>
        <div class="small">Ultima ședință de forță: ${fmtDate(gap.last)} (acum ${gap.days} zile). Greutățile recomandate sunt reduse cu ${Math.round((1 - gap.factor) * 100)}% până la prima ședință notată.</div>
        ${fresh ? '<div class="small muted">Ești deja în săptămâna 1 a unui ciclu — perfect pentru revenire.</div>'
          : `<div class="small">${gap.days >= GAP_HARD ? 'Recomand' : 'Poți'} să reîncepi ciclul de la săptămâna 1 (încălzire), ca să urci treptat.</div><button class="btn" data-action="restartCycle">Începe ciclu nou din această săptămână</button>`}</div>`;
    }
    for (const sid of day.slots || []) { const sl = slotById(sid); if (sl) h += renderSlot(sl, sess, info); }
    const acts = (day.activities || []).map(actById).filter(Boolean);
    const extra = (sess ? sess.cardio || [] : []).filter(c => !(day.activities || []).includes(c.act));
    for (const a of acts) h += renderCardio(a, sess && (sess.cardio || []).find(c => c.act === a.id));
    for (const c of extra) h += renderCardio(actById(c.act) || { id: c.act, name: c.act }, c);
    if (ui.extraAct) h += renderCardio(actById(ui.extraAct), null);
    h += `<div class="card row wrap"><select data-change="addCardio"><option value="">+ Adaugă cardio…</option>${S.activities.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></div>`;
    h += `<div class="card"><h3>Notițe</h3><textarea data-change="note" rows="2" placeholder="Cum te-ai simțit, aparate ocupate…">${esc(sess ? sess.note : '')}</textarea></div>`;
    if ((day.slots || []).length && sess) {
      const t = dayTotals(ui.date, ui.date, ui.dayKey);
      const prevS = sortedSessions().filter(s => s.dayKey === ui.dayKey && s.date < ui.date).pop();
      const tp = prevS ? dayTotals(prevS.date, prevS.date, ui.dayKey) : null;
      let same = null;
      if (info) {
        const cs = sortedCycles(); const pc = cs[cs.indexOf(info.cycle) - 1];
        if (pc && info.week <= cycleLen(pc)) { const ws = addDays(pc.start, (info.week - 1) * 7); same = dayTotals(ws, addDays(ws, 6), ui.dayKey); if (!same.sets) same = null; }
      }
      h += `<div class="card"><h3>Total ${esc(day.name)}</h3>
        <table class="tbl"><tr><th></th><th>Azi</th><th>Ultima ${esc(day.name.toLowerCase())}</th><th>Aceeași săpt., ciclul anterior</th></tr>
        <tr><td>Volum total</td><td><b>${fmtInt(t.vol)}</b></td><td>${tp ? fmtInt(tp.vol) + ' ' + delta(t.vol, tp.vol) : '—'}</td><td>${same ? fmtInt(same.vol) + ' ' + delta(t.vol, same.vol) : '—'}</td></tr>
        <tr><td>Volum lucru</td><td><b>${fmtInt(t.volWork)}</b></td><td>${tp ? fmtInt(tp.volWork) : '—'}</td><td>${same ? fmtInt(same.volWork) : '—'}</td></tr>
        <tr><td>Serii grele</td><td><b>${t.hard}</b></td><td>${tp ? tp.hard : '—'}</td><td>${same ? same.hard : '—'}</td></tr>
        <tr><td>Repetări</td><td><b>${t.reps}</b></td><td>${tp ? tp.reps : '—'}</td><td>${same ? same.reps : '—'}</td></tr>
        </table></div>`;
    }
    return h;
  }

  /* ---- PROGRES ---- */
  function renderProgres() {
    const sets = allSets();
    const exWith = S.exercises.filter(e => sets.some(s => s.exId === e.id) || e.start1RM);
    if (!exById(ui.progEx)) ui.progEx = S.exercises[0].id;
    const exId = ui.progEx, ex = exById(exId);
    const series = e1rmSeries(exId);
    const goal = S.goals.find(g => g.exId === exId);
    const mine = sets.filter(s => s.exId === exId);
    const volBy = {};
    for (const s of mine) volBy[s.date] = (volBy[s.date] || 0) + setVol(s);
    const volPts = Object.entries(volBy).sort().map(([date, y]) => ({ date, y }));
    // recorduri
    let prE = null, prKg = null;
    for (const s of mine) {
      const e = (s.info && s.info.phase === 'deload') ? null : e1rmOf(s.kg, s.reps, s.rir);
      if (e && (!prE || e > prE.v)) prE = { v: e, d: s.date, s };
      if (s.kg && (!prKg || s.kg > prKg.v || (s.kg === prKg.v && s.reps > prKg.s.reps))) prKg = { v: s.kg, d: s.date, s };
    }
    const prVol = volPts.reduce((b, p) => !b || p.y > b.y ? p : b, null);
    let h = `<div class="card"><select data-change="progEx">${S.exercises.map(e => `<option value="${e.id}" ${e.id === exId ? 'selected' : ''}>${esc(e.name)}${exWith.includes(e) ? '' : ' (fără date)'}</option>`).join('')}</select></div>`;
    h += `<div class="card"><h3>1RM estimat</h3>${lineChart(series, { goal: goal ? goalTarget(goal) : null })}</div>`;
    if (S.bodyweight.length) {
      const ratio = series.map(p => ({ date: p.date, y: p.y / bwAt(p.date) }));
      const gl = goal && goal.type === 'bw' ? goal.value : null;
      h += `<div class="card"><h3>1RM ÷ greutatea corporală</h3>${ratio.length ? `<div class="small">Acum: <b>${fmtRatio(ratio[ratio.length - 1].y)}</b></div>` : ''}${lineChart(ratio.map(p => ({ date: p.date, y: Math.round(p.y * 100) / 100 })), { color: '#f59e0b', goal: gl, h: 120 })}</div>`;
    } else h += `<div class="card small muted">Notează-ți greutatea în Obiective ca să vezi și 1RM raportat la greutatea corporală.</div>`;
    h += `<div class="card"><h3>Volum pe sesiune (kg × rep)</h3>${lineChart(volPts, { color: '#22c55e' })}</div>`;
    h += `<div class="card"><h3>Recorduri</h3><div class="sum">
      <div><span>1RM estimat</span><b>${prE ? fmtKg(prE.v) + ' kg' : '—'}</b><small>${prE ? fmtDate(prE.d) : ''}</small></div>
      <div><span>Cea mai mare greutate</span><b>${prKg ? `${fmtKg(prKg.v)} kg × ${prKg.s.reps}` : '—'}</b><small>${prKg ? fmtDate(prKg.d) : ''}</small></div>
      <div><span>Volum maxim</span><b>${prVol ? fmtInt(prVol.y) + ' kg' : '—'}</b><small>${prVol ? fmtDate(prVol.date) : ''}</small></div>
    </div></div>`;
    // agregari
    const scopeF = { ex: s => s.exId === exId, slot: s => s.slotId === ex.slot, all: () => true }[ui.scope];
    const groups = {};
    for (const s of sets.filter(scopeF)) { const g = groupKey(s, ui.group); (groups[g.k] = groups[g.k] || { label: g.label, sets: [] }).sets.push(s); }
    const keys = Object.keys(groups).sort();
    const rowsArr = keys.map(k => ({ label: groups[k].label, a: aggregate(groups[k].sets) }));
    let rows = '';
    for (let i = rowsArr.length - 1; i >= 0; i--) {
      const { label, a } = rowsArr[i], p = rowsArr[i - 1] && rowsArr[i - 1].a;
      rows += `<tr><td>${esc(label)}</td><td>${fmtInt(a.vol)} ${p ? delta(a.vol, p.vol) : ''}</td><td>${fmtInt(a.volWork)}</td><td>${a.hard}</td><td>${a.reps}</td><td>${fmtKg(a.avgKg)}</td><td>${fmtKg(a.e1)}</td></tr>`;
    }
    const chip = (k, v, l) => `<button class="chip ${ui[k] === v ? 'on' : ''}" data-action="set" data-k="${k}" data-v="${v}">${l}</button>`;
    h += `<div class="card"><h3>Comparații</h3>
      <div class="chips">${chip('group', 'session', 'Sesiune')}${chip('group', 'week', 'Săptămână')}${chip('group', 'cycle', 'Ciclu')}${chip('group', 'year', 'An')}</div>
      <div class="chips">${chip('scope', 'ex', 'Exercițiul')}${chip('scope', 'slot', 'Grupa (toate variantele)')}${chip('scope', 'all', 'Toate exercițiile')}</div>
      <div class="scroll"><table class="tbl"><tr><th>Perioadă</th><th>Volum</th><th>Volum lucru</th><th>Serii grele</th><th>Rep.</th><th>Kg mediu</th><th>1RM</th></tr>${rows || '<tr><td colspan="7" class="muted">Încă nu sunt date.</td></tr>'}</table></div>
      <p class="muted small">Volum = kg × repetări. „Lucru” = fără seriile de încălzire. Kg mediu = pe repetare, în seriile de lucru. Săgeata compară cu perioada anterioară.</p></div>`;
    // serii grele pe grupa musculara / saptamana
    const weeks = Array.from({ length: 6 }, (_, i) => addDays(mondayOf(todayStr()), -7 * (5 - i)));
    const muscles = [...new Set(S.slots.map(s => s.muscle))];
    let mrows = '';
    for (const m of muscles) {
      mrows += `<tr><td>${esc(m)}</td>${weeks.map(w => { const n = sets.filter(s => slotById(s.slotId)?.muscle === m && s.date >= w && s.date <= addDays(w, 6) && isHard(s)).length; return `<td class="${n >= 10 ? 'good' : n >= 6 ? 'mid' : n ? 'low' : ''}">${n || ''}</td>`; }).join('')}</tr>`;
    }
    h += `<div class="card"><h3>Serii grele pe grupă / săptămână</h3><div class="scroll"><table class="tbl"><tr><th></th>${weeks.map(w => `<th>${fmtShort(w)}</th>`).join('')}</tr>${mrows}</table></div>
      <p class="muted small">Serie grea = serie de lucru la max. 4 repetări de eșec. Volumul săptămânal crește masa musculară cu randament descrescător; verde ≥ 10 serii.</p></div>`;
    // istoric
    const hist = sortedSessions().reverse().slice(0, 15);
    h += `<div class="card"><h3>Istoric</h3>${hist.length ? hist.map(s => { const a = dayTotals(s.date, s.date, s.dayKey); const i = weekInfo(s.date); const c = (s.cardio || []).map(x => actById(x.act)?.name).join(', ');
      return `<button class="hist" data-action="open" data-date="${s.date}" data-key="${s.dayKey}"><b>${fmtDate(s.date)} · ${esc(dayByKey(s.dayKey)?.name || '')}</b><span class="muted small">${i ? `C${i.cycleNo} S${i.week} ${PHASES[i.phase].label}` : ''}</span><span>${a.sets ? `${fmtInt(a.vol)} kg · ${a.sets} serii` : ''}${c ? ' ' + esc(c) : ''}${s.startedAt ? ` · ⏱ ${Math.round(sessionDuration(s, Date.now()) / 60000)} min` : ''}</span></button>`; }).join('') : '<p class="muted">Nicio sesiune încă.</p>'}</div>`;
    return h;
  }

  /* ---- OBIECTIVE ---- */
  function renderObiective() {
    let h = '';
    for (const g of S.goals) {
      const ex = exById(g.exId); if (!ex) continue;
      const one = current1RM(g.exId);
      const target = goalTarget(g);
      const series = e1rmSeries(g.exId).filter(p => daysBetween(p.date, todayStr()) <= 120);
      const slope = regressionPerDay(series);
      let eta = '';
      if (one && target) {
        if (one.value >= target) eta = '<b class="ok">Atins! 🎉</b>';
        else if (slope && slope > 0) { const d = Math.ceil((target - one.value) / slope); eta = `Ritm: <b>${fmtKg(slope * 7)} kg/săpt.</b> → estimat în ~${Math.round(d / 7)} săptămâni (${fmtDate(addDays(todayStr(), d))})`; }
        else eta = slope != null ? 'Ritm: stagnare sau scădere în ultimele luni.' : 'Ritmul apare după câteva sesiuni (minim 3, pe 2+ săptămâni).';
      }
      h += `<div class="card"><div class="slot-head"><h3>${esc(ex.name)}</h3><button class="icon" data-action="delGoal" data-id="${g.id}" aria-label="Șterge">🗑</button></div>
        <div class="muted small">Obiectiv: ${g.type === 'kg' ? `${fmtKg(g.value)} kg` : `${g.value} × greutatea corporală${target ? ` = ${fmtKg(target)} kg` : ' (introdu greutatea mai jos)'}`}</div>
        ${one && target ? `<div class="goalbar big"><span style="width:${Math.min(100, one.value / target * 100)}%"></span><em>${fmtKg(one.value)} / ${fmtKg(target)} kg · ${Math.round(one.value / target * 100)}%</em></div>` : ''}
        ${one && latestBw() ? `<div class="small">1RM ÷ greutate: <b>${fmtRatio(one.value / latestBw().kg)}</b>${g.type === 'bw' ? ` din ${fmtRatio(g.value)}` : ''}</div>` : ''}
        <div class="small">${eta}</div>${lineChart(e1rmSeries(g.exId), { goal: target, h: 120 })}</div>`;
    }
    h += `<div class="card"><h3>Obiectiv nou</h3><div class="inputs grid3">
      <select id="g-ex">${S.exercises.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select>
      <select id="g-type"><option value="kg">kg (1RM)</option><option value="bw">× greutatea corporală</option></select>
      <input id="g-val" inputmode="decimal" placeholder="ex. 100 sau 2"></div>
      <button class="btn" data-action="addGoal">Adaugă</button></div>`;
    const bw = [...S.bodyweight].sort((a, b) => a.date.localeCompare(b.date));
    h += `<div class="card"><h3>Greutate corporală</h3><div class="row"><input id="bw-date" type="date" value="${todayStr()}"><input id="bw-kg" inputmode="decimal" placeholder="kg"><button class="btn" data-action="addBw">Salvează</button></div>
      ${lineChart(bw.map(b => ({ date: b.date, y: b.kg })), { color: '#f59e0b', h: 120 })}
      ${bw.length ? `<div class="muted small">Ultima: ${fmtKg(bw[bw.length - 1].kg)} kg (${fmtDate(bw[bw.length - 1].date)})${bw[bw.length - 1].health ? ' · din Apple Health' : ''} ${bw.length > 1 ? `<button class="link" data-action="delBw">șterge ultima</button>` : ''}</div>` : ''}</div>`;
    return h;
  }

  /* ---- SETARI ---- */
  function renderSetari() {
    const cs = sortedCycles();
    const last = cs[cs.length - 1];
    const nextStart = last ? addDays(last.start, cycleLen(last) * 7) : mondayOf(todayStr());
    let h = `<div class="card"><h3>Cicluri</h3>${cs.map((c, i) => `<div class="cyc"><div><b>Ciclul ${i + 1}</b> · ${c.loadWeeks} săpt. încărcare (+2) · ${fmtDate(c.start)} – ${fmtDate(addDays(c.start, cycleLen(c) * 7 - 1))}
        <div class="segs mini">${Array.from({ length: cycleLen(c) }, (_, k) => `<span class="seg" style="--c:${PHASES[phaseOfWeek(k + 1, c.loadWeeks)].color}">${k + 1}</span>`).join('')}</div></div>
        <button class="icon" data-action="delCycle" data-id="${c.id}" aria-label="Șterge">🗑</button></div>`).join('')}
      <div class="legend small">${Object.values(PHASES).map(p => `<span class="pill" style="--c:${p.color}">${p.label}</span>`).join(' ')}</div>
      <h4>Ciclu nou</h4><div class="inputs grid3"><label>Început<input id="c-start" type="date" value="${nextStart}"></label>
      <label>Săpt. încărcare<select id="c-n">${[2, 3, 4, 5, 6, 7, 8].map(n => `<option ${n === 4 ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <button class="btn" data-action="addCycle">Adaugă</button></div>
      <p class="muted small">Un ciclu de N săptămâni = 1 săpt. încălzire + N−1 progresive + 1 MAX + 1 deload.</p></div>`;
    // ---- program saptamanal ----
    const wdOpts = sel => [1, 2, 3, 4, 5, 6, 0].map(w => `<option value="${w}" ${w === sel ? 'selected' : ''}>${WEEKDAYS[w]}</option>`).join('');
    h += `<div class="card"><h3>Program săptămânal</h3><p class="muted small">Ce faci în fiecare zi de antrenament. Bifează grupele de forță și activitățile de cardio.</p>
      ${sortedDays().map(d => `<div class="dayed">
        <div class="row between"><select data-change="dayWeekday" data-key="${d.key}">${wdOpts(d.weekday)}</select><button class="icon" data-action="delDay" data-key="${d.key}" aria-label="Șterge ziua">🗑</button></div>
        <div class="chips">${S.slots.map(sl => `<button class="chip ${(d.slots || []).includes(sl.id) ? 'on' : ''}" data-action="toggleDaySlot" data-key="${d.key}" data-slot="${sl.id}">${esc(sl.name)}</button>`).join('')}</div>
        <div class="chips">${S.activities.map(a => `<button class="chip ${(d.activities || []).includes(a.id) ? 'on' : ''}" data-action="toggleDayAct" data-key="${d.key}" data-act="${a.id}">🏃 ${esc(a.name)}</button>`).join('')}</div>
      </div>`).join('')}
      <div class="row wrap"><select id="d-wd">${wdOpts(4)}</select><button class="btn" data-action="addDay">+ Adaugă zi</button></div>
      <h4>Grupă nouă (exercițiu nou)</h4><div class="inputs grid3"><input id="s-name" placeholder="Ex: Biceps"><input id="s-muscle" placeholder="Mușchi (ex: Brate)"><input id="s-ex" placeholder="Exercițiu (fără diacritice)"></div>
      <div class="row wrap"><label class="chk"><input id="s-ph" type="checkbox"> gantere</label><button class="btn" data-action="addSlot">+ Adaugă grupa</button></div>
      <h4>Activitate cardio nouă</h4><div class="row"><input id="a-name" placeholder="Ex: Inot"><button class="btn" data-action="addAct">+ Adaugă</button></div></div>`;
    h += `<div class="card"><h3>Serii de lucru pe fază</h3><p class="muted small">Repetările fiecărei serii, despărțite prin „-”. Se aplică la toate exercițiile. Peste 10 repetări = serie de încălzire.</p>
      ${Object.keys(PHASES).map(k => `<div class="exrow"><span><span class="pill" style="--c:${PHASES[k].color}">${PHASES[k].label}</span></span><input data-change="scheme" data-phase="${k}" value="${schemeFor(k).join('-')}" inputmode="numeric"></div>`).join('')}
      <button class="link" data-action="resetSchemes">Revino la 10-10-8-8-8</button></div>`;
    h += `<div class="card"><h3>Exerciții și 1RM de pornire</h3><p class="muted small">1RM de pornire se folosește doar până ai prima sesiune cu acel exercițiu. Valorile pentru bara la piept, squat, deadlift și militar sunt estimate din săptămâna 1 a ciclului din octombrie — corectează-le dacă știi altele.</p>
      ${S.slots.map(sl => `<h4>${esc(sl.name)} <small class="muted">${esc(sl.muscle)}</small></h4>${sl.variants.map(v => { const e = exById(v); return `<div class="exrow"><span>${esc(e.name)}${e.perHand ? ' <small class="muted">(gantere)</small>' : ''}</span><input inputmode="decimal" data-change="start1RM" data-ex="${e.id}" value="${e.start1RM ?? ''}" placeholder="1RM kg"></div>`; }).join('')}`).join('')}
      <h4>Variantă nouă</h4><div class="inputs grid3"><select id="v-slot">${S.slots.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select><input id="v-name" placeholder="Nume (fără diacritice)"><label class="chk"><input id="v-ph" type="checkbox"> gantere</label></div>
      <button class="btn" data-action="addVariant">Adaugă varianta</button></div>`;
    const st = S.settings;
    h += `<div class="card"><h3>Sincronizare Google Sheets</h3>
      <label>Adresa scriptului (Web app URL)<input id="s-url" value="${esc(st.syncUrl)}" placeholder="https://script.google.com/macros/s/…/exec"></label>
      <label>Cod secret (token)<input id="s-tok" value="${esc(st.syncToken)}" placeholder="din funcția setup()"></label>
      <div class="row wrap"><button class="btn" data-action="saveSync">Salvează</button><button class="btn" data-action="syncNow">Sincronizează acum</button><button class="btn ghost" data-action="restore">Restaurează din Sheets</button></div>
      <div class="muted small">${st.lastSync ? `Ultima sincronizare: ${new Date(st.lastSync).toLocaleString('ro-RO')}` : 'Nesincronizat încă.'} ${esc(st.lastSyncStatus || '')}</div>
      <p class="muted small">Sincronizarea pornește automat la câteva secunde după fiecare modificare, când ai internet. Datele rămân oricum pe telefon.</p></div>`;
    h += `<div class="card"><h3>Copie de siguranță</h3><div class="row wrap"><button class="btn ghost" data-action="export">Descarcă fișier</button><label class="btn ghost">Încarcă fișier<input type="file" accept="application/json" data-change="import" hidden></label></div></div>
      <p class="muted small center">GYM app v${APP_VERSION}</p>`;
    return h;
  }

  /* ---- render ---- */
  // Greutatea in bara de sus, cu tendinta fata de acum ~o saptamana
  function renderBwTop() {
    const el = $('#bwtop'), bw = [...S.bodyweight].sort((a, b) => a.date.localeCompare(b.date));
    if (!bw.length) { el.hidden = true; return; }
    const last = bw[bw.length - 1];
    const ref = bw.filter(b => b.date <= addDays(last.date, -6)).pop();
    const d = ref ? last.kg - ref.kg : null;
    const arrow = d == null || Math.abs(d) < 0.15 ? '' : d > 0 ? ` <span class="up">▲${fmtKg(Math.abs(d))}</span>` : ` <span class="down">▼${fmtKg(Math.abs(d))}</span>`;
    el.innerHTML = `⚖️ ${fmtKg(last.kg)} kg${arrow}`;
    el.title = `Ultima cântărire: ${fmtDate(last.date)}${ref ? ` · față de ${fmtDate(ref.date)}` : ''}`;
    el.hidden = false;
  }
  function render() {
    const views = { azi: renderAzi, progres: renderProgres, obiective: renderObiective, setari: renderSetari };
    const y = window.scrollY;
    $('#view').innerHTML = views[ui.tab]();
    $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === ui.tab));
    renderBwTop();
    window.scrollTo(0, ui.keepScroll ? y : 0); ui.keepScroll = false;
  }
  const rerender = () => { ui.keepScroll = true; render(); };

  /* ---- sincronizare ---- */
  function exportData() { const d = JSON.parse(JSON.stringify(S)); delete d.settings; return d; }
  async function syncNow(manual) {
    const { syncUrl, syncToken } = S.settings;
    if (!syncUrl) { if (manual) toast('Completează întâi adresa scriptului.'); return; }
    if (!navigator.onLine) { if (manual) toast('Fără internet — sincronizez mai târziu.'); return; }
    try {
      const r = await fetch(syncUrl, { method: 'POST', body: JSON.stringify({ token: syncToken, action: 'sync', app: APP_VERSION, data: exportData(), tables: buildTables() }) });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || 'eroare');
      S.settings.lastSync = new Date().toISOString(); S.settings.lastSyncStatus = '✓';
      await pullWeights();
      if (manual) toast('Sincronizat ✓');
    } catch (e) { S.settings.lastSyncStatus = 'Eroare: ' + e.message; if (manual) toast('Sincronizare eșuată: ' + e.message); }
    save(false); if (ui.tab === 'setari') rerender();
  }
  // Greutatea din Apple Health (trimisa de Scurtaturi la script) -> in aplicatie. Cantaririle notate manual au prioritate.
  async function pullWeights() {
    try {
      const { syncUrl, syncToken } = S.settings;
      const r = await fetch(`${syncUrl}?action=bw&token=${encodeURIComponent(syncToken)}`);
      const j = await r.json();
      if (!j.ok || !Array.isArray(j.weights)) return;
      let added = 0;
      for (const w of j.weights) {
        const cur = S.bodyweight.find(b => b.date === w.date);
        if (cur && !cur.health) continue;
        if (cur && cur.kg === w.kg) continue;
        S.bodyweight = S.bodyweight.filter(b => b.date !== w.date).concat({ date: w.date, kg: w.kg, health: true }); added++;
      }
      if (added) { save(false); renderBwTop(); if (ui.tab !== 'azi') rerender(); }
    } catch (e) { /* fara internet sau script vechi */ }
  }
  let lastPull = 0;
  function pullIfDue() { if (S.settings.syncUrl && navigator.onLine && Date.now() - lastPull > 10 * 60000) { lastPull = Date.now(); pullWeights(); } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pullIfDue(); });
  window.addEventListener('online', () => { if (S.settings.syncUrl) syncNow(false); });
  async function restore() {
    const { syncUrl, syncToken } = S.settings;
    if (!syncUrl) return toast('Completează întâi adresa scriptului.');
    if (!confirm('Înlocuiesc datele de pe telefon cu cele din Google Sheets?')) return;
    try {
      const r = await fetch(`${syncUrl}?action=restore&token=${encodeURIComponent(syncToken)}`);
      const j = await r.json();
      if (!j.ok || !j.data) throw new Error(j.error || 'nu există copie');
      const settings = S.settings; S = Object.assign(defaultState(), j.data); S.settings = settings;
      save(false); toast('Date restaurate ✓'); render();
    } catch (e) { toast('Restaurare eșuată: ' + e.message); }
  }

  /* ---- actiuni ---- */
  const actions = {
    tab: el => { ui.tab = el.dataset.tab; ui.editing = null; render(); },
    day: el => { ui.dayKey = el.dataset.key; ui.editing = null; ui.extraAct = ''; render(); },
    variant: el => { ui.variant[el.dataset.slot] = el.dataset.ex; const s = getSession(false); if (s && s.entries[el.dataset.slot]) { s.entries[el.dataset.slot].exId = el.dataset.ex; save(); } rerender(); },
    set: el => { ui[el.dataset.k] = el.dataset.v; rerender(); },
    open: el => { ui.date = el.dataset.date; ui.dayKey = el.dataset.key; ui.tab = 'azi'; render(); },
    saveSet: el => {
      const row = el.closest('.setrow');
      const kg = num($('.kg', row).value), reps = num($('.reps', row).value), rirRaw = $('.rir', row).value;
      if (kg == null || reps == null) return toast('Completează kg și repetări.');
      const slotId = el.dataset.slot, idx = +el.dataset.idx;
      const sess = getSession(true);
      const exId = ui.variant[slotId] || (sess.entries[slotId] && sess.entries[slotId].exId) || slotById(slotId).variants[0];
      const en = sess.entries[slotId] = sess.entries[slotId] || { exId, sets: [] };
      en.exId = exId;
      const old = en.sets.find(s => s.idx === idx);
      const now = Date.now();
      const prevTs = lastSetTs(sess);
      const set = {
        id: old ? old.id : uid(), idx, exId, kg, reps: Math.round(reps), rir: rirRaw === '' ? null : +rirRaw,
        kind: el.dataset.kind, tReps: num(el.dataset.reps), tKg: num(el.dataset.tkg), tRir: num(el.dataset.trir), tRest: num(el.dataset.trest),
        ts: old ? old.ts : now, rest: old ? old.rest : null,
      };
      if (!old && prevTs && now - prevTs < 15 * 60000) set.rest = Math.max(0, Math.round((now - prevTs) / 1000 - reps * 3));
      en.sets = en.sets.filter(s => s.idx !== idx).concat(set).sort((a, b) => a.idx - b.idx);
      if (!sess.startedAt) sess.startedAt = now;
      sess.updatedAt = now; ui.editing = null;
      save();
      if (!old) { unlockAudio(); startTimer(set.tRest || 120, exById(exId).name); }
      rerender();
    },
    editSet: el => { ui.editing = `${el.dataset.slot}:${el.dataset.idx}`; rerender(); },
    delSet: el => {
      const sess = getSession(false); if (!sess) return;
      const en = sess.entries[el.dataset.slot]; if (!en) return;
      en.sets = en.sets.filter(s => s.idx !== +el.dataset.idx);
      if (!en.sets.length) delete sess.entries[el.dataset.slot];
      ui.editing = null; save(); rerender();
    },
    addSet: el => { ui.extra = ui.extra || {}; ui.extra[el.dataset.slot] = (ui.extra[el.dataset.slot] || 0) + 1; rerender(); },
    saveCardio: el => {
      const card = el.closest('.cardio');
      const sess = getSession(true);
      const c = { id: card.dataset.cid || uid(), act: card.dataset.act, minutes: num($('.c-min', card).value), hrAvg: num($('.c-hra', card).value), hrMax: num($('.c-hrm', card).value), note: $('.c-note', card).value.trim() };
      sess.cardio = (sess.cardio || []).filter(x => x.id !== c.id).concat(c);
      sess.updatedAt = Date.now(); if (ui.extraAct === c.act) ui.extraAct = '';
      save(); toast('Salvat ✓'); rerender();
    },
    delCardio: el => { const card = el.closest('.cardio'); const sess = getSession(false); if (!sess) return; sess.cardio = (sess.cardio || []).filter(x => x.id !== card.dataset.cid); save(); rerender(); },
    addGoal: () => {
      const v = num($('#g-val').value); if (!v) return toast('Pune o valoare.');
      S.goals.push({ id: uid(), exId: $('#g-ex').value, type: $('#g-type').value, value: v }); save(); rerender();
    },
    delGoal: el => { if (!confirm('Ștergi obiectivul?')) return; S.goals = S.goals.filter(g => g.id !== el.dataset.id); save(); rerender(); },
    addBw: () => {
      const kg = num($('#bw-kg').value), date = $('#bw-date').value; if (!kg || !date) return toast('Pune greutatea.');
      S.bodyweight = S.bodyweight.filter(b => b.date !== date).concat({ date, kg }); save(); rerender();
    },
    delBw: () => { const bw = [...S.bodyweight].sort((a, b) => a.date.localeCompare(b.date)); bw.pop(); S.bodyweight = bw; save(); rerender(); },
    addCycle: () => {
      const start = $('#c-start').value, n = +$('#c-n').value; if (!start) return;
      const end = addDays(start, (n + 2) * 7 - 1);
      const clash = S.cycles.find(c => start <= addDays(c.start, cycleLen(c) * 7 - 1) && end >= c.start);
      if (clash && !confirm('Se suprapune cu alt ciclu (ciclul mai nou are prioritate). Continui?')) return;
      S.cycles.push({ id: uid(), start, loadWeeks: n }); save(); rerender();
    },
    delCycle: el => { if (!confirm('Ștergi ciclul? (sesiunile rămân)')) return; S.cycles = S.cycles.filter(c => c.id !== el.dataset.id); save(); rerender(); },
    addVariant: () => {
      const name = $('#v-name').value.trim(); if (!name) return toast('Pune un nume.');
      const slot = slotById($('#v-slot').value), ph = $('#v-ph').checked;
      const id = 'x_' + uid();
      S.exercises.push({ id, name, slot: slot.id, step: ph ? 2 : 2.5, perHand: ph, start1RM: null });
      slot.variants.push(id); save(); toast('Variantă adăugată ✓'); rerender();
    },
    saveSync: () => { S.settings.syncUrl = $('#s-url').value.trim(); S.settings.syncToken = $('#s-tok').value.trim(); save(false); toast('Salvat ✓'); },
    syncNow: () => { actions.saveSync(); syncNow(true); },
    restore: () => restore(),
    export: () => {
      const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `gym-backup-${todayStr()}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    },
    timerAdd: () => { if (timer.end) { timer.end = Math.max(Date.now(), timer.end) + 30000; timer.total += 30; timer.fired = false; tickTimer(); } },
    timerStop: () => stopTimer(),
    toggleDaySlot: el => { const d = dayByKey(el.dataset.key); const id = el.dataset.slot; d.slots = d.slots || [];
      d.slots = d.slots.includes(id) ? d.slots.filter(x => x !== id) : S.slots.map(x => x.id).filter(x => d.slots.includes(x) || x === id); save(); rerender(); },
    toggleDayAct: el => { const d = dayByKey(el.dataset.key); const id = el.dataset.act; d.activities = d.activities || [];
      d.activities = d.activities.includes(id) ? d.activities.filter(x => x !== id) : d.activities.concat(id); save(); rerender(); },
    addDay: () => { const w = +$('#d-wd').value; S.days.push({ key: 'D' + uid(), name: WEEKDAYS[w], weekday: w, kind: 'mixed', slots: [], activities: [] }); save(); toast('Zi adăugată — bifează ce faci în ea ✓'); rerender(); },
    delDay: el => { const d = dayByKey(el.dataset.key); if (S.days.length < 2) return toast('Trebuie să rămână măcar o zi.'); if (!confirm(`Ștergi ${d.name} din program? Ședințele deja notate rămân în istoric.`)) return;
      S.days = S.days.filter(x => x.key !== d.key); save(); rerender(); },
    addSlot: () => {
      const name = $('#s-name').value.trim(), exName = $('#s-ex').value.trim() || name, muscle = $('#s-muscle').value.trim() || name;
      if (!name) return toast('Pune un nume grupei.');
      const sid = 's_' + uid(), eid = 'x_' + uid(), ph = $('#s-ph').checked;
      S.slots.push({ id: sid, name, muscle, variants: [eid] });
      S.exercises.push({ id: eid, name: exName, slot: sid, step: ph ? 2 : 2.5, perHand: ph, start1RM: null });
      save(); toast('Grupă adăugată — bifeaz-o la ziua dorită ✓'); rerender();
    },
    addAct: () => { const name = $('#a-name').value.trim(); if (!name) return toast('Pune un nume.'); S.activities.push({ id: 'a_' + uid(), name }); save(); toast('Activitate adăugată ✓'); rerender(); },
    restartCycle: () => {
      const start = mondayOf(ui.date);
      const cur = weekInfo(ui.date), last = sortedCycles().pop();
      const n = (cur && cur.cycle.loadWeeks) || (last && last.loadWeeks) || 4;
      if (!confirm(`Încep un ciclu nou de ${n}+2 săptămâni din ${fmtDate(start)}? Ciclul curent se oprește aici (istoricul rămâne).`)) return;
      S.cycles.push({ id: uid(), start, loadWeeks: n });
      save(); toast('Ciclu nou început ✓'); render();
    },
    showHidden: el => { const sess = getSession(false); if (sess && sess.hidden) { delete sess.hidden[el.dataset.slot]; save(); } if (ui.extra) ui.extra[el.dataset.slot] = 0; rerender(); },
    resetSchemes: () => { S.schemes = JSON.parse(JSON.stringify(DEFAULT_SCHEMES)); save(); toast('Scheme resetate ✓'); rerender(); },
    undo: () => { const f = ui.undo; ui.undo = null; $('#toast').hidden = true; if (f) f(); },
    startSession: () => { const s = getSession(true); s.startedAt = Date.now(); s.endedAt = null; s.warmupEnd = null; save(); rerender(); tickClock(); },
    warmupDone: () => { const s = getSession(false); if (s) { s.warmupEnd = Date.now(); save(); rerender(); } },
    endSession: () => { const s = getSession(false); if (s) { s.endedAt = Date.now(); save(); stopTimer(); rerender(); tickClock(); } },
    resumeSession: () => { const s = getSession(false); if (s) { s.endedAt = null; s.autoEnded = false; save(); rerender(); tickClock(); } },
    resetSession: () => { const s = getSession(false); if (s && confirm('Resetez cronometrul ședinței?')) { s.startedAt = s.endedAt = s.warmupEnd = null; s.autoEnded = false; if (!Object.keys(s.entries || {}).length) { s.hidden = {}; ui.extra = {}; } save(); rerender(); tickClock(); } },
    clock: () => { const r = runningSession(); if (r) { ui.date = r.date; ui.dayKey = r.dayKey; ui.tab = 'azi'; render(); } },
    reload: () => location.reload(),
  };
  const changes = {
    date: el => { ui.date = el.value || todayStr(); ui.dayKey = defaultDayKey(ui.date); ui.editing = null; render(); },
    note: el => { const s = getSession(true); s.note = el.value; s.updatedAt = Date.now(); save(); },
    addCardio: el => { ui.extraAct = el.value; rerender(); },
    progEx: el => { ui.progEx = el.value; rerender(); },
    scheme: el => {
      const arr = el.value.split(/[^0-9]+/).map(Number).filter(n => n > 0 && n <= 50);
      if (!arr.length) { toast('Schemă invalidă'); el.value = schemeFor(el.dataset.phase).join('-'); return; }
      S.schemes = S.schemes || {}; S.schemes[el.dataset.phase] = arr; save(); toast('Schemă salvată ✓'); rerender();
    },
    dayWeekday: el => { const d = dayByKey(el.dataset.key); d.weekday = +el.value; d.name = WEEKDAYS[d.weekday]; save(); rerender(); },
    start1RM: el => { const e = exById(el.dataset.ex); e.start1RM = num(el.value); save(); },
    import: el => {
      const f = el.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => { try { const d = JSON.parse(rd.result); if (!d.sessions) throw new Error('fișier invalid'); if (!confirm('Înlocuiesc datele de pe telefon cu cele din fișier?')) return; const st = S.settings; S = Object.assign(defaultState(), d); S.settings = Object.assign(st, {}); save(); render(); toast('Importat ✓'); } catch (e) { toast('Import eșuat: ' + e.message); } };
      rd.readAsText(f);
    },
  };
  document.addEventListener('click', e => {
    unlockAudio();
    const el = e.target.closest('[data-action]');
    if (el && actions[el.dataset.action]) { e.preventDefault(); actions[el.dataset.action](el); }
  });
  document.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el && changes[el.dataset.change]) changes[el.dataset.change](el); });

  /* ---- service worker ---- */
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      reg.update().catch(() => {});
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw && nw.addEventListener('statechange', () => { if (nw.state === 'activated' && navigator.serviceWorker.controller) $('#update').hidden = false; });
      });
    }).catch(() => {});
  }

  load();
  render();
  tickClock();
  pullIfDue();
}
