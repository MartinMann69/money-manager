'use strict';

/* =====================================================================
   Money Manager — all data lives in localStorage on this device and is
   optionally synced to a private GitHub Gist (see sync.js).
   ===================================================================== */

/** shown in Settings so you can check an update arrived — change it together with CACHE in sw.js */
const APP_VERSION = '26 (Dec 28, 2026)';

/* ---------------- Color theme ---------------- */
// per device, like the card layout (not synced); light or dark follows the device. The colors are in styles.css
const Theme = {
  key: 'mm-theme-v1',
  // id, name, swatch, color of the phone's status bar
  list: [
    ['', 'Green', 'linear-gradient(135deg, #2dd4bf, #0f766e)', '#0f766e'],
    ['mix', 'Pink & purple', 'linear-gradient(120deg, #ec4899, #7c3aed)', '#9333ea'],
    ['pink', 'Pink', 'linear-gradient(135deg, #f472b6, #be185d)', '#be185d'],
    ['purple', 'Purple', 'linear-gradient(135deg, #a78bfa, #7c3aed)', '#7c3aed'],
  ],
  get() {
    let t = '';
    try { t = localStorage.getItem(this.key) || ''; } catch { /* ignore */ }
    return this.list.some(x => x[0] === t) ? t : '';
  },
  set(t) {
    try { localStorage.setItem(this.key, t); } catch { /* ignore */ }
    this.apply(t);
  },
  apply(t = this.get()) {
    document.documentElement.dataset.theme = t;
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = this.list.find(x => x[0] === t)[3];
  },
};
Theme.apply();

/* ---------------- Utilities ---------------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
let _uidSeq = 0;
const uid = () => Date.now().toString(36) + (_uidSeq++ % 1296).toString(36).padStart(2, '0') + Math.random().toString(36).slice(2, 6);
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ym = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const today = () => { const d = new Date(); return `${ym(d)}-${pad(d.getDate())}`; };
const isMonth = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(s || '');
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

function addMonths(m, n) {
  let [y, mo] = m.split('-').map(Number);
  mo += n;
  y += Math.floor((mo - 1) / 12);
  mo = ((mo - 1) % 12 + 12) % 12 + 1;
  return `${y}-${pad(mo)}`;
}
/** months from a to b (b - a) */
function monthDiff(a, b) {
  const [ay, am] = a.split('-').map(Number), [by, bm] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am);
}
function addDays(date, n) {
  const [y, mo, d] = date.split('-').map(Number);
  const x = new Date(y, mo - 1, d + n);
  return `${ym(x)}-${pad(x.getDate())}`;
}
function daysInMonth(m) { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); }
/** whole days from date a to date b (YYYY-MM-DD) */
function daysBetween(a, b) {
  const [ay, am, ad] = a.split('-').map(Number), [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 864e5);
}

/** Accepts "12.5", "12,50", "1.234,56", "1,234.56", "€ 12" */
function parseAmount(v) {
  if (typeof v === 'number') return r2(v);
  let t = String(v || '').replace(/[^\d.,-]/g, '');
  if (!t) return NaN;
  if (t.includes(',') && t.includes('.')) {
    t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (t.includes(',')) {
    t = t.replace(',', '.');
  }
  const n = parseFloat(t);
  return isNaN(n) ? NaN : r2(n);
}

const locale = () => (Store.data.settings.locale || undefined);
let _fmt = null, _fmtKey = '';
function money(n) {
  const s = Store.data.settings;
  const key = `${s.currency}|${s.locale}`;
  if (key !== _fmtKey) {
    try { _fmt = new Intl.NumberFormat(s.locale || undefined, { style: 'currency', currency: s.currency || 'EUR' }); }
    catch { _fmt = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'EUR' }); }
    _fmtKey = key;
  }
  return _fmt.format(r2(n));
}
function monthLabel(m, short = false) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString(locale(), { month: short ? 'short' : 'long', year: 'numeric' });
}
function monthOnly(m) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString(locale(), { month: 'short' });
}
function dateLabel(d) {
  const [y, mo, da] = d.split('-').map(Number);
  return new Date(y, mo - 1, da).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
}
function timeAgo(ts) {
  if (!ts) return 'never';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleString(locale());
}

const EVERY = { 1: 'Monthly', 2: 'Every 2 months', 3: 'Every 3 months', 6: 'Every 6 months', 12: 'Yearly' };
const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'BGN', 'TRY', 'JPY', 'CNY', 'INR', 'CAD', 'AUD', 'NZD', 'BRL', 'MXN', 'ZAR'];
const LOCALES = [['', 'Automatic (this device)'], ['en-US', '1,234.56'], ['de-DE', '1.234,56'], ['fr-FR', '1 234,56'], ['de-CH', "1’234.56"], ['en-GB', '1,234.56 (UK)']];

/* ---------------- Data store ---------------- */
const STORAGE_KEY = 'mm-data-v1';
const COLLS = ['items', 'budgets', 'txs', 'credits', 'goals', 'wishes'];

function emptyData() {
  return { version: 1, settings: { currency: 'EUR', locale: '', balance: null, cushion: 0, carryOver: true, updatedAt: 0 }, items: [], budgets: [], txs: [], credits: [], goals: [], wishes: [] };
}
function normalizeData(d) {
  const e = emptyData();
  d = d || {};
  const out = { ...e, settings: { ...e.settings, ...(d.settings || {}) } };
  for (const k of COLLS) out[k] = Array.isArray(d[k]) ? d[k] : [];
  return out;
}

const Store = {
  data: emptyData(),
  rev: 0, // bumps on every change; used to cache calculations
  load() {
    this.rev++;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      this.data = raw ? normalizeData(JSON.parse(raw)) : emptyData();
    } catch { this.data = emptyData(); }
  },
  persist() {
    this.rev++;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data)); }
    catch (e) { toast('Could not save on this device: ' + e.message); }
  },
  /** save locally, re-render, push to sync */
  commit() {
    this.persist();
    render();
    Sync.schedule();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  },
  /** used by sync: replace without triggering another sync */
  replace(d) { this.data = normalizeData(d); this.persist(); render(true); },
  live(coll) { return this.data[coll].filter(r => !r.deleted); },
  get(coll, id) { return this.data[coll].find(r => r.id === id && !r.deleted); },
  put(coll, rec) {
    rec.updatedAt = Date.now();
    const arr = this.data[coll];
    const i = arr.findIndex(r => r.id === rec.id);
    if (i >= 0) arr[i] = rec; else arr.push(rec);
    this.commit();
    return rec;
  },
  del(coll, id) {
    const arr = this.data[coll];
    const i = arr.findIndex(r => r.id === id);
    if (i >= 0) arr[i] = { id, deleted: true, updatedAt: Date.now() };
    this.commit();
  },
  setSettings(patch) {
    this.data.settings = { ...this.data.settings, ...patch, updatedAt: Date.now() };
    this.commit();
  },
};
/** clone a record, change it, save it */
function edit(coll, id, fn) {
  const cur = Store.get(coll, id);
  if (!cur) return;
  const rec = structuredClone(cur);
  fn(rec);
  Store.put(coll, rec);
}
/** replace everything (restore / reset) in a way that also wins against synced copies */
function replaceAll(newData) {
  const n = Date.now();
  const d = normalizeData(newData);
  const out = emptyData();
  out.settings = { ...d.settings, updatedAt: n };
  for (const k of COLLS) {
    const keep = d[k].filter(r => !r.deleted).map(r => ({ ...r, updatedAt: n }));
    const ids = new Set(keep.map(r => r.id));
    const tomb = Store.data[k].filter(r => !ids.has(r.id)).map(r => ({ id: r.id, deleted: true, updatedAt: n }));
    out[k] = [...keep, ...tomb];
  }
  Store.data = out;
  Store.commit();
}

/* ---------------- Budget logic ----------------
   items:   recurring income / fixed costs  {kind, name, every, start, end, amounts:[{from,amount}], overrides:{month: amount|null}, paid:{month:true}}
   budgets: planned spending per category    {name, emoji, every:1, start, end, amounts, overrides}
   txs:     actual money in/out              {kind:'expense'|'income', name, amount, date, month (month it is paid in), budgetId,
                                             cleared (false = bank hasn't taken it yet), refund:{amount} (money back on its way),
                                             refundOf (arrived refund of that purchase: amount is negative)}
   credits: things paid off in installments  {name, total, payments, start, paid:{month:true}}
------------------------------------------------- */
const Model = {
  isActive(it, m) {
    if (!it.start || m < it.start) return false;
    if (it.end && m > it.end) return false;
    return monthDiff(it.start, m) % (it.every || 1) === 0;
  },
  baseAmount(it, m) {
    const list = [...(it.amounts || [])].sort((a, b) => (a.from < b.from ? -1 : 1));
    if (!list.length) return 0;
    let a = list[0].amount;
    for (const e of list) if (e.from <= m) a = e.amount;
    return a;
  },
  hasOverride(it, m) { return !!it.overrides && Object.prototype.hasOwnProperty.call(it.overrides, m); },
  isSkipped(it, m) { return this.hasOverride(it, m) && it.overrides[m] === null; },
  amountFor(it, m) {
    if (!this.isActive(it, m)) return null;
    if (this.hasOverride(it, m)) return it.overrides[m] === null ? 0 : it.overrides[m];
    return this.baseAmount(it, m);
  },
  /** change amount from month m on (history kept) */
  setAmountFrom(it, m, amount) {
    const from = m < it.start ? it.start : m;
    it.amounts = (it.amounts || []).filter(e => e.from < from);
    it.amounts.push({ from, amount });
    if (it.overrides) delete it.overrides[m];
  },
  setAmountOnly(it, m, amount) {
    it.overrides = { ...(it.overrides || {}) };
    if (amount === this.baseAmount(it, m)) delete it.overrides[m];
    else it.overrides[m] = amount;
  },

  creditPart(c, i) {
    const cents = Math.round(c.total * 100), n = c.payments;
    const base = Math.floor(cents / n);
    return (i < n - 1 ? base : cents - base * (n - 1)) / 100;
  },
  creditDue(c, m) {
    const i = monthDiff(c.start, m);
    if (i < 0 || i >= c.payments) return null;
    return { index: i, amount: this.creditPart(c, i) };
  },
  creditEnd(c) { return addMonths(c.start, c.payments - 1); },
  /** amount still to pay after month m */
  creditRemainingAfter(c, m) {
    let sum = 0;
    for (let i = Math.max(0, monthDiff(c.start, m) + 1); i < c.payments; i++) sum += this.creditPart(c, i);
    return r2(sum);
  },
  paymentsLeftFrom(c, m) { return Math.min(c.payments, Math.max(0, c.payments - monthDiff(c.start, m))); },

  /* ---- cached lookups (rebuilt whenever data changes) ---- */
  _idx: null,
  idx() {
    if (this._idx && this._idx.rev === Store.rev && this._idx.cur === ym()) return this._idx;
    this._idx = { rev: Store.rev, cur: ym(), sums: new Map(), periods: new Map(), paydays: new Map() };
    // spending in a budget counts in the budget period its date falls in (for month budgets: the month it's paid in)
    const spent = new Map(), byMonth = new Map(), btx = new Map(), inBudget = new Set(), refunds = new Map();
    const budgets = new Map(Store.live('budgets').map(b => [b.id, b]));
    for (const tx of Store.live('txs')) {
      if (!byMonth.has(tx.month)) byMonth.set(tx.month, []);
      byMonth.get(tx.month).push(tx);
      if (tx.refundOf) refunds.set(tx.refundOf, [...(refunds.get(tx.refundOf) || []), tx]);
      const b = tx.kind !== 'income' && tx.budgetId && budgets.get(tx.budgetId);
      if (!b) continue;
      const bm = this.budgetMonthOf(b, tx);
      if (!this.isActive(b, bm)) continue; // budget not running then: shows under "Other spending"
      const k = `${b.id}|${bm}`;
      spent.set(k, r2((spent.get(k) || 0) + tx.amount));
      if (!btx.has(k)) btx.set(k, []);
      btx.get(k).push(tx);
      inBudget.add(tx.id);
    }
    Object.assign(this._idx, { spent, byMonth, btx, inBudget, refunds });
    return this._idx;
  },
  budgetSpent(id, m) { return this.idx().spent.get(`${id}|${m}`) || 0; },

  /* ---- budget periods: 1st to end of month, payday to payday, or from a chosen day ---- */
  /** date of the main payday in month m (straight from the income items, no summary needed) */
  paydayDate(m, planned = false) {
    // planned: the usual day, ignoring that the money came in early/late this month
    const cache = this.idx().paydays, key = planned ? `${m}|p` : m;
    if (cache.has(key)) return cache.get(key);
    let best = null, bestAmt = -1;
    for (const it of Store.live('items')) {
      if (it.kind !== 'income' || !it.day || !this.isActive(it, m) || this.isSkipped(it, m)) continue;
      const a = this.amountFor(it, m) || 0;
      if (a > bestAmt) { bestAmt = a; best = `${m}-${pad(planned ? this.plannedDay(it, m) : this.dayOf(it, m))}`; }
    }
    cache.set(key, best);
    return best;
  },
  /** start day of b's period in month m (1 = normal calendar month); planned: the usual payday */
  budgetStartDay(b, m, planned = false) {
    if (b.period === 'pay') { const p = this.paydayDate(m, planned); return p ? +p.slice(8) : 1; }
    const n = parseInt(b.period, 10);
    return n > 1 ? Math.min(n, daysInMonth(m)) : 1;
  },
  /** dates of the budget period that belongs to month m. A period belongs to the month it covers most of:
      starting on the 25th → Oct 25 – Nov 24 is November's; starting on the 10th → Nov 10 – Dec 9 is November's */
  budgetPeriod(b, m) {
    const key = `${b.period || ''}|${m}`, cache = this.idx().periods;
    if (cache.has(key)) return cache.get(key);
    let res;
    const d = this.budgetStartDay(b, m);
    if (d === 1 && (!b.period || b.period === 'month' || b.period === 'pay' && !this.paydayDate(m))) {
      res = { from: `${m}-01`, to: `${m}-${pad(daysInMonth(m))}`, custom: false };
    } else {
      // which month a period belongs to goes by the usual day (so salary a day early doesn't shift it to another month);
      // the dates themselves follow the day the money really came in
      const startIn = this.budgetStartDay(b, m, true) > 15 ? addMonths(m, -1) : m, next = addMonths(startIn, 1);
      res = { from: `${startIn}-${pad(this.budgetStartDay(b, startIn))}`, to: addDays(`${next}-${pad(this.budgetStartDay(b, next))}`, -1), custom: true };
    }
    cache.set(key, res);
    return res;
  },
  /** month whose budget period a spending entry belongs to */
  budgetMonthOf(b, tx) {
    if (!b.period || b.period === 'month') return tx.month;
    // bought now, paid later: move the date along to the month it's paid in
    const date = tx.month === tx.date.slice(0, 7) ? tx.date : `${tx.month}-${pad(Math.min(+tx.date.slice(8), daysInMonth(tx.month)))}`;
    const m0 = date.slice(0, 7);
    for (const k of [m0, addMonths(m0, 1), addMonths(m0, -1)]) {
      const p = this.budgetPeriod(b, k);
      if (p.from <= date && date <= p.to) return k;
    }
    return m0;
  },
  /** 'past' (period over), 'now' or 'future' */
  periodStatus(p) { const t = today(); return p.to < t ? 'past' : p.from > t ? 'future' : 'now'; },

  /** money carried into month m from earlier months (only for budgets with carry-over on) */
  budgetCarry(b, m) {
    if (!b.rollover) return 0;
    let carry = 0;
    for (let k = b.start; k < m; k = addMonths(k, 1)) {
      if (!this.isActive(b, k)) continue;
      const avail = r2((this.amountFor(b, k) || 0) + carry);
      const st = this.periodStatus(this.budgetPeriod(b, k));
      if (st === 'past') carry = r2(avail - this.budgetSpent(b.id, k));             // what was really left
      else if (st === 'now') carry = Math.min(0, r2(avail - this.budgetSpent(b.id, k))); // overspending so far carries; leftover is still being spent
      else carry = Math.min(0, avail);                                               // future: assume the plan gets used
    }
    return carry;
  },
  /** budget money not spent yet, spread over the remaining days of each budget's period —
      per day of calendar month m (index = day), starting today like "Free to spend" does. */
  budgetSpread(m) {
    const cache = this.idx().sums, key = `spread|${m}`;
    if (cache.has(key)) return cache.get(key);
    const dim = daysInMonth(m), days = new Array(dim + 2).fill(0);
    const t0 = today(), first = `${m}-01`, last = `${m}-${pad(dim)}`;
    let total = 0;
    for (const k of [addMonths(m, -1), m, addMonths(m, 1)]) {
      for (const row of this.summarize(k).budgets) {
        const left = Math.max(0, row.available - row.spent);
        if (!left || row.to < first || row.from > last) continue;
        const from = row.from > t0 ? row.from : t0;
        if (from > row.to || from > last) continue;
        const per = left / (daysBetween(from, row.to) + 1);
        for (let d = Math.max(1, from <= first ? 1 : +from.slice(8)); d <= dim; d++) {
          if (`${m}-${pad(d)}` > row.to) break;
          days[d] += per; total += per;
        }
      }
    }
    const res = { days, total: r2(total) };
    cache.set(key, res);
    return res;
  },

  /* ---- savings goals ---- */
  /** contribution in each month from start until `until` */
  goalPlan(g, until) {
    if (g.mode === 'manual') return this.goalManualPlan(g, until);
    let saved = r2(g.initial || 0), reach = saved >= g.target ? g.start : null;
    const months = new Map();
    const last = until || addMonths(g.start, 600);
    for (let k = g.start; k <= last; k = addMonths(k, 1)) {
      let c;
      if (g.put && Object.prototype.hasOwnProperty.call(g.put, k)) c = g.put[k];
      else if (g.done) c = 0;
      else c = Math.max(0, Math.min(g.monthly || 0, r2(g.target - saved)));
      saved = r2(saved + c);
      months.set(k, { c, saved });
      if (!reach && saved >= g.target) reach = k;
      if (!until && (reach || g.done || !(g.monthly > 0)) && !(g.put && Object.keys(g.put).some(p => p > k))) break;
    }
    return { months, reach, saved };
  },
  goalContribution(g, m) {
    if (m < g.start) return 0;
    const e = this.goalPlan(g, m).months.get(m);
    return e ? e.c : 0;
  },
  goalSavedBy(g, m) {
    if (g.mode === 'manual') return r2((g.initial || 0) + (g.deposits || []).reduce((s, d) => s + (d.date.slice(0, 7) <= m ? d.amount : 0), 0));
    if (m < g.start) return r2(g.initial || 0);
    return this.goalPlan(g, m).saved;
  },
  /* goals where you add money yourself: no fixed monthly amount, just what you put in (and when) */
  goalDeposits(g, m) { return (g.deposits || []).filter(d => d.date.slice(0, 7) === m); },
  goalManualPlan(g, until) {
    const deps = g.deposits || [];
    const firstDep = deps.reduce((a, d) => (d.date.slice(0, 7) < a ? d.date.slice(0, 7) : a), g.start);
    const lastDep = deps.reduce((a, d) => (d.date.slice(0, 7) > a ? d.date.slice(0, 7) : a), g.start);
    let saved = r2(g.initial || 0), reach = saved >= g.target ? firstDep : null;
    const months = new Map();
    for (let k = firstDep; k <= (until || lastDep); k = addMonths(k, 1)) {
      const c = r2(this.goalDeposits(g, k).reduce((s, d) => s + d.amount, 0));
      saved = r2(saved + c);
      months.set(k, { c, saved });
      if (!reach && saved >= g.target) reach = k;
    }
    return { months, reach, saved };
  },
  /** how much should go into a "add it myself" goal in month m to reach it by its date (null without a date) */
  goalNeed(g, m) {
    const dl = goalDeadlineDate(g);
    if (!dl || g.done || m > dl.slice(0, 7)) return null;
    const before = this.goalSavedBy(g, addMonths(m, -1));
    const monthsLeft = monthDiff(m, dl.slice(0, 7)) + 1;
    const perMonth = Math.max(0, Math.ceil(((g.target - before) / monthsLeft) * 100) / 100);
    const inM = r2(this.goalDeposits(g, m).reduce((s, d) => s + d.amount, 0));
    return { perMonth, inM, still: r2(Math.max(0, perMonth - inM)), monthsLeft };
  },

  /* ---- wishlist ---- */
  /** what wish w costs in month m if bought in month `start` */
  wishCost(w, start, m) {
    if (!start) return 0;
    if (w.pay === 'split' && w.payments > 1) {
      const d = this.creditDue({ total: w.price, payments: w.payments, start }, m);
      return d ? d.amount : 0;
    }
    return m === start ? r2(w.price) : 0;
  },
  wishPlanned(w) { return !!(w.month && w.month >= ym()); },
  /** day of month m the wish is paid (installments: same day every month), or null without an exact date */
  wishDay(w, m) { return w.date && isDate(w.date) && w.month ? this.dayOf({ day: +w.date.slice(8) }, m) : null; },

  /** start-of-current-month balance and end-of-month balances for the next H months */
  /* ---- days within a month ---- */
  /** day of month m this record is paid (clamped to short months), or null if no day is set */
  dayOf(rec, m) {
    // the real date it came in / was taken this month, if it was different (e.g. salary a day early)
    const real = rec && rec.paidOn && rec.paidOn[m];
    if (real && real.slice(0, 7) === m) return +real.slice(8);
    return rec && rec.day ? Math.min(rec.day, daysInMonth(m)) : null;
  },
  /** the usual day in month m, ignoring a different real date */
  plannedDay(rec, m) { return rec && rec.day ? Math.min(rec.day, daysInMonth(m)) : null; },

  /** date of rec's payment of month m: the day it really happened if known, else the usual day (null = no day set) */
  payDay(rec, m) {
    const real = rec.paidOn && rec.paidOn[m];
    if (real && isDate(real)) return real;
    return rec.day ? `${m}-${pad(this.plannedDay(rec, m))}` : null;
  },
  /** true when month m's payment already went over the account in an earlier month (e.g. January's rent taken on Dec 30) */
  isAhead(rec, m) { const real = rec.paidOn && rec.paidOn[m]; return !!(real && isDate(real) && real.slice(0, 7) < m); },
  /** the payment went over the account in another month than its own (earlier, or later for a credit ticked late) */
  isElsewhere(rec, m) { const real = rec.paidOn && rec.paidOn[m]; return !!(real && isDate(real) && real.slice(0, 7) !== m); },
  /** Bills, credits and savings only leave the balance once they're ticked. Payments of months before this one count
      as taken (that's how the app worked until then), so old unticked ones don't suddenly come back. */
  tickFrom() { const t = Store.data.settings.trackFrom; return isMonth(t) && t > '2026-12' ? t : '2026-12'; },
  /** month m's payment of a fixed cost, credit or savings goal whose day has passed but that isn't ticked:
      still on the account, still to pay. (Income counts by itself once its day has passed.) */
  isOverdue(rec, m) {
    if (rec.kind === 'income' || rec.mode === 'manual') return false;
    if ((rec.paid && rec.paid[m]) || m < this.tickFrom() || m > ym()) return false;
    return m < ym() || !!(rec.day && this.payDay(rec, m) < today());
  },
  /** overdue payments of earlier months: [{ kind, rec, r, m, amount }] */
  overdueBefore() {
    const cache = this.idx().sums, cur = ym();
    if (cache.has('overdue')) return cache.get('overdue');
    const list = [];
    for (let m = this.tickFrom(); m < cur; m = addMonths(m, 1)) {
      const S = this.summarize(m);
      const look = (kind, rows, rec) => { for (const r of rows) if (!r.skipped && r.amount && this.isOverdue(rec(r), m)) list.push({ kind, rec: rec(r), r, m, amount: r.amount }); };
      look('fixed', S.fixed, r => r.it);
      look('credit', S.credits, r => r.c);
      look('savings', S.savings.filter(r => !r.manual), r => r.g);
    }
    cache.set('overdue', list);
    return list;
  },
  /** rows of one kind for month S.m, each with its own tick. In the current month also what's overdue from earlier
      months and what was ticked late this month. */
  monthRows(S, kind) {
    const list = kind === 'fixed' ? S.fixed.map(r => ({ r, rec: r.it })) : kind === 'credit' ? S.credits.map(r => ({ r, rec: r.c })) : S.savings.filter(r => !r.manual).map(r => ({ r, rec: r.g }));
    const row = (x, m, overdue) => ({ r: x.r, rec: x.rec, m, date: this.payDay(x.rec, m), overdue });
    const rows = list.map(x => row(x, S.m, S.current && !x.r.skipped && this.isOverdue(x.rec, S.m)));
    if (!S.current) return rows;
    return [
      ...this.overdueBefore().filter(x => x.kind === kind).map(x => row(x, x.m, true)),
      ...(this.ahead().get(S.m) || []).filter(x => x.kind === kind && x.m < S.m).map(x => row(x, x.m, false)),
      ...rows,
    ];
  },
  /** payments that happened in another month, by the month they really happened in: month → [{ kind, rec, r, m, date, amount (− = out) }] */
  ahead() {
    const cache = this.idx().sums;
    if (cache.has('ahead')) return cache.get('ahead');
    const map = new Map();
    const look = (rec, find) => {
      for (const m of Object.keys(rec.paidOn || {})) {
        if (!isMonth(m) || !this.isElsewhere(rec, m)) continue;
        const x = find(this.summarize(m));
        if (!x || x.r.skipped || !x.r.amount) continue;
        const date = rec.paidOn[m], k = date.slice(0, 7);
        if (!map.has(k)) map.set(k, []);
        map.get(k).push({ ...x, rec, m, date, amount: x.kind === 'income' ? x.r.amount : -x.r.amount });
      }
    };
    const pick = (kind, r) => (r ? { kind, r } : null);
    for (const it of Store.live('items')) look(it, S => pick(it.kind, S[it.kind === 'income' ? 'income' : 'fixed'].find(r => r.it && r.it.id === it.id)));
    for (const c of Store.live('credits')) look(c, S => pick('credit', S.credits.find(r => r.c.id === c.id)));
    for (const g of Store.live('goals')) look(g, S => pick('savings', S.savings.find(r => r.g.id === g.id && !r.manual)));
    cache.set('ahead', map);
    return map;
  },
  /** accountStart(m) as if every payment happened in its own month (early ones still to come, late and overdue ones gone) —
      for forecasts that take off every month's full plan */
  planStart(m) {
    let v = this.accountStart(m);
    if (v === null) return null;
    for (const [k, list] of this.ahead()) for (const x of list) {
      if (k < m && x.m >= m) v = r2(v - x.amount);
      if (k >= m && x.m < m) v = r2(v + x.amount); // an earlier month's payment that was only taken now
    }
    for (const x of this.overdueBefore()) if (x.m < m) v = r2(v - x.amount); // still has to be paid
    return v;
  },
  /** tick / untick month m's payment on rec (changes the record you pass in). Ticked before its day, or without a day:
      remembers today as the real date, so the balance, payday and budget periods follow it. Returns true when it was early. */
  tick(rec, m, late = false) {
    const t0 = today();
    rec.paid = { ...(rec.paid || {}) };
    rec.paidOn = { ...(rec.paidOn || {}) };
    if (rec.paid[m]) { delete rec.paid[m]; delete rec.paidOn[m]; return false; }
    rec.paid[m] = true;
    const planned = this.plannedDay(rec, m);
    const early = planned ? `${m}-${pad(planned)}` > t0 : m > ym();
    // late: an overdue payment of an earlier month is taken off now, not back then
    if (early || (!planned && m === ym()) || (late && m < ym())) rec.paidOn[m] = t0;
    return early;
  },
  /** fixed costs or credits of the pay period shown in month S.m (payday to payday), one row per payment.
      before / after: payments of that calendar month outside the period. null without a payday. */
  periodRows(S, kind) {
    const P = this.payCycle(S.m);
    if (!P) return null;
    const of = mm => (kind === 'fixed' ? this.summarize(mm).fixed.map(r => ({ r, rec: r.it })) : this.summarize(mm).credits.map(r => ({ r, rec: r.c })));
    if (S.past && !of(S.m).length) return null;
    const a = P.from.slice(0, 7), b = P.to.slice(0, 7);
    const res = { P, rows: [], before: [], after: [] };
    // overdue payments stay in the running period, however old they are; ticked late, they show in the period they were taken in
    const one = kind === 'credits' ? 'credit' : kind;
    const first = [a, S.m, ...(S.current ? this.overdueBefore().filter(x => x.kind === one).map(x => x.m) : []),
      ...[...this.ahead().values()].flat().filter(x => x.kind === one && x.date >= P.from && x.date <= P.to).map(x => x.m)].sort()[0];
    for (let mm = first, end = addMonths(b > S.m ? b : S.m, 1); mm <= end; mm = addMonths(mm, 1)) {
      for (const x of of(mm)) {
        const date = this.payDay(x.rec, mm), at = date || `${mm}-01`, row = { ...x, m: mm, date, at };
        // no day set and not ticked yet this month: still has to be paid now
        const open = !date && !x.r.paid && !x.r.skipped && S.current && mm === S.m;
        const overdue = S.current && !x.r.skipped && this.isOverdue(x.rec, mm);
        if ((at >= P.from && at <= P.to) || open || overdue) res.rows.push({ ...row, overdue });
        else if (mm === S.m) res[at < P.from ? 'before' : 'after'].push(row);
      }
    }
    for (const k of ['rows', 'before', 'after']) res[k].sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0));
    return res;
  },

  /** money in/out of month m in date order, with the running balance through the month */
  timeline(m) {
    const cache = this.idx().sums, key = `tl|${m}`;
    if (cache.has(key)) return cache.get(key);
    const S = this.summarize(m), cur = ym(), dim = daysInMonth(m);
    const todayD = m === cur ? new Date().getDate() : m < cur ? dim : 0;
    const ev = [];
    const add = (day, name, amount, kind, extra = {}) => { if (amount) ev.push({ day, name, amount: r2(amount), kind, tm: m, ...extra }); };
    const txDay = tx => (tx.date.slice(0, 7) === m ? +tx.date.slice(8) : 1);
    for (const r of S.income) {
      if (r.it) { if (!r.skipped && !this.isAhead(r.it, m)) add(this.dayOf(r.it, m), r.it.name, r.amount, 'income', { id: r.it.id, action: 'item-month', paid: r.paid }); }
      else add(txDay(r.tx), r.tx.name, r.amount, 'income', { id: r.tx.id, action: 'edit-tx', actual: true });
    }
    // a bill, credit or savings amount of month m; not taken yet from an earlier month: listed in the current month instead
    const bill = (rec, r, kind, action, extra = {}) => {
      if (this.isElsewhere(rec, m)) return;
      const overdue = this.isOverdue(rec, m);
      if (overdue && m < cur) return;
      add(this.dayOf(rec, m), `${rec.emoji ? rec.emoji + ' ' : ''}${rec.name}`, -r.amount, kind, { id: rec.id, action, paid: r.paid, overdue, due: overdue ? this.payDay(rec, m) : null, ...extra });
    };
    for (const r of S.fixed) if (!r.skipped) bill(r.it, r, 'fixed', 'item-month', { group: fixedGroup(r.it) });
    for (const r of S.credits) bill(r.c, r, 'credit', 'edit-credit');
    if (m === cur) for (const x of this.overdueBefore()) {
      add(todayD, `${x.rec.emoji ? x.rec.emoji + ' ' : ''}${x.rec.name} (${monthOnly(x.m)})`, -x.amount, x.kind, {
        id: x.rec.id, tm: x.m, paid: false, overdue: true, action: { credit: 'edit-credit', savings: 'goal-month' }[x.kind] || 'item-month',
        due: this.payDay(x.rec, x.m) || `${x.m}-${pad(daysInMonth(x.m))}`, ...(x.kind === 'fixed' ? { group: fixedGroup(x.rec) } : {}) });
    }
    const t0 = today();
    for (const r of S.savings) if (r.manual) for (const d of r.deposits) {
      add(+d.date.slice(8), `${r.g.emoji ? r.g.emoji + ' ' : ''}${r.g.name}`, -d.amount, 'savings', { id: r.g.id, action: 'goal-add', actual: true, paid: d.date <= t0 });
    }
    for (const r of S.savings) if (!r.manual) bill(r.g, r, 'savings', 'goal-month');
    // payments of another month that really happened this month (tm = the month they belong to)
    for (const x of this.ahead().get(m) || []) {
      add(+x.date.slice(8), `${x.rec.emoji ? x.rec.emoji + ' ' : ''}${x.rec.name} (${monthOnly(x.m)})`, x.amount, x.kind, {
        id: x.rec.id, tm: x.m, paid: x.r.paid, action: { credit: 'edit-credit', savings: 'goal-month' }[x.kind] || 'item-month',
        ...(x.kind === 'fixed' ? { group: fixedGroup(x.rec) } : {}) });
    }
    for (const r of S.wishes) add(this.wishDay(r.w, m), r.w.name, -r.amount, 'wish', { id: r.w.id, action: 'edit-wish' });
    // everyday spending (budgets + other) by its date — counted, but not listed one by one
    const daily = new Array(dim + 2).fill(0);
    for (const tx of this.idx().byMonth.get(m) || []) if (tx.kind !== 'income') daily[txDay(tx)] -= tx.amount;
    // budget money not spent yet is spread over the remaining days of each budget period
    const SP = this.budgetSpread(m), rem = SP.total;

    // start = money on the account on the 1st: entered savings/balance + leftovers since then
    const acct = this.accountStart(m);
    const known = acct !== null;
    // later months go on from where the month before is expected to end: that includes budget money
    // and planned purchases still to come, which accountStart leaves out (it only knows the real flows)
    const before = known && m > cur ? this.timeline(addMonths(m, -1)) : null;
    const startRaw = before && before.known ? before.endRaw : known ? acct : this.carryIn(m);
    const start = r2(startRaw);
    let bal = startRaw, low = Infinity, lowDay = null, now = null;
    // budget money assumed to be spent by then (from today on): balance + this = what you'd have without spending it
    let unspent = before && before.known ? before.unspentEnd : 0;
    const dayBal = [], dayUnspent = [];
    // something ticked as paid/received before its day already happened: count it today
    // and an overdue bill is still to pay: expect it today
    for (const e of ev) e.eff = e.overdue || (m === cur && e.paid && e.day && e.day > todayD) ? todayD : (e.day || 1);
    for (let d = 1; d <= dim; d++) {
      for (const e of ev) if (e.eff === d && e.amount > 0) bal += e.amount;   // money in first (usually arrives early in the day)
      for (const e of ev) if (e.eff === d && e.amount < 0) bal += e.amount;
      bal += daily[d];
      bal -= SP.days[d];
      unspent += SP.days[d];
      dayUnspent[d] = unspent;
      dayBal[d] = r2(bal); // only the shown value is rounded, so cents don't add up over the month
      if (d >= Math.max(1, todayD) && dayBal[d] < low) { low = dayBal[d]; lowDay = d; }
    }
    if (todayD === dim && lowDay === null) { low = r2(bal); lowDay = dim; }
    ev.sort((a, b) => (a.day || 0) - (b.day || 0) || b.amount - a.amount);
    ev.forEach(e => { e.balance = dayBal[e.eff]; });
    const nextIncome = d => ev.find(e => e.amount > 0 && (e.day || 1) > d);
    // balance today = start + what really came in / went out so far:
    // entries dated up to today, plus bills that are ticked and income that is ticked or whose day has passed.
    // Things without a day that aren't ticked yet are not counted (listed in `pending`).
    const pending = [];
    if (todayD) {
      now = start;
      for (const e of ev) {
        if (e.kind === 'wish') continue;
        // entries you typed in count from their date; bills once ticked; income once ticked, or automatically the day after its day
        const happened = e.actual ? (e.day || 1) <= todayD : (e.paid || (e.kind === 'income' && e.day && e.day < todayD));
        e.counted = !!happened;
        if (happened) now += e.amount;
        else if (!e.day) pending.push(e);
      }
      for (let d = 1; d <= todayD; d++) now += daily[d];
      now = r2(now);
    }
    // everyday spending per day (budget money spread out + entered spending), for forecasts
    const out = daily.map((v, d) => (SP.days[d] || 0) - v);
    const res = { m, ev, dayBal, dayUnspent, unspentEnd: unspent, start, known, end: r2(bal), endRaw: bal, low: low === Infinity ? null : low, lowDay, now, pending, todayD, nextIncome, undated: ev.filter(e => !e.day), budgetLeft: rem, out };
    cache.set(key, res);
    return res;
  },

  /* ---- paydays: how much has to be on the account for the bills ---- */
  /** main income of month m that has a day set (the biggest one) */
  payday(m) {
    let best = null;
    for (const r of this.summarize(m).income) {
      if (!r.it || r.skipped || !r.it.day) continue;
      if (!best || r.amount > best.amount) best = { it: r.it, amount: r.amount, day: this.dayOf(r.it, m), planned: this.plannedDay(r.it, m), date: `${m}-${pad(this.dayOf(r.it, m))}` };
    }
    return best;
  },
  /** bills (fixed costs, credits, savings) from date `from` to `to` (inclusive, YYYY-MM-DD) */
  billsBetween(from, to) {
    const out = [];
    for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addMonths(m, 1)) {
      for (const e of this.timeline(m).ev) {
        if (e.amount >= 0 || e.kind === 'wish') continue;
        const date = `${m}-${pad(e.overdue ? e.eff : e.day || 1)}`;
        if (date >= from && date <= to) out.push({ ...e, date, m, amount: -e.amount });
      }
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : 1));
  },
  /** the pay period around month m: from one payday to the day before the next one */
  payCycle(m) {
    const cur = ym();
    const t = today();
    const here = this.payday(m);
    if (!here) return null;
    let from, to, pay;
    const nextOf = mm => { for (let i = 1; i <= 3; i++) { const p = this.payday(addMonths(mm, i)); if (p) return p; } return null; };
    // this month: the period that contains today. Other months: the period covering most of the month
    const usePrev = m === cur ? t < here.date : (here.planned || here.day) > 15;
    if (usePrev) {                                  // period started at the previous payday
      let prev = null;
      for (let i = 1; i <= 3 && !prev; i++) prev = this.payday(addMonths(m, -i));
      pay = prev; from = prev ? prev.date : `${m}-01`; to = addDays(here.date, -1);
    } else {
      const next = nextOf(m);
      pay = here; from = here.date; to = next ? addDays(next.date, -1) : `${addMonths(m, 1)}-${pad(daysInMonth(addMonths(m, 1)))}`;
    }
    const bills = this.billsBetween(from, to);
    const total = r2(bills.reduce((s, b) => s + b.amount, 0));
    // everyday spending in that period, from the budgets
    let spend = 0;
    for (let mm = from.slice(0, 7); mm <= to.slice(0, 7); mm = addMonths(mm, 1)) {
      const dim = daysInMonth(mm);
      const d1 = mm === from.slice(0, 7) ? +from.slice(8) : 1, d2 = mm === to.slice(0, 7) ? +to.slice(8) : dim;
      spend += (this.summarize(mm).t.planned * Math.max(0, d2 - d1 + 1)) / dim;
    }
    const nextPay = addDays(to, 1);
    return { from, to, pay, nextPay, bills, total, spend: r2(spend), isCurrent: m === cur && t >= from && t <= to };
  },

  /** everything coming in / going out from one payday to the next (falls back to the calendar month) */
  cycleTimeline(m) {
    const cache = this.idx().sums, key = `cyc|${m}`;
    if (cache.has(key)) return cache.get(key);
    const P = this.payCycle(m);
    const from = P ? P.from : `${m}-01`, to = P ? P.to : `${m}-${pad(daysInMonth(m))}`;
    const t0 = today();
    const ev = [];
    let low = Infinity, lowDate = null, anyKnown = false;
    let saveLow = Infinity, saveDate = null; // the same if nothing more is spent from the budgets
    for (let mm = from.slice(0, 7); mm <= to.slice(0, 7); mm = addMonths(mm, 1)) {
      const T = this.timeline(mm);
      for (const e of T.ev) {
        const date = `${mm}-${pad(e.eff)}`;
        if (date >= from && date <= to) ev.push({ ...e, date, m: mm });
      }
      if (!T.known) continue; // balances only where the starting money is known
      anyKnown = true;
      for (let d = 1; d <= daysInMonth(mm); d++) {
        const date = `${mm}-${pad(d)}`;
        if (date < from || date > to || date < t0) continue; // lowest point from today on
        if (T.dayBal[d] < low) { low = T.dayBal[d]; lowDate = date; }
        const save = r2(T.dayBal[d] + T.dayUnspent[d]);
        if (save < saveLow) { saveLow = save; saveDate = date; }
      }
    }
    // money at the start of the period = what was there at the end of the day before
    const Tf = this.timeline(from.slice(0, 7));
    const start = from.slice(8) === '01' ? Tf.start : Tf.dayBal[+from.slice(8) - 1];
    const res = {
      P, from, to, ev, start: Tf.known ? start : null, known: anyKnown,
      low: low === Infinity ? null : low, lowDate,
      saveLow: saveLow === Infinity ? null : saveLow, saveDate,
      now: from <= t0 && t0 <= to ? this.timeline(ym()).now : null,
      budgetLeft: this.timeline(ym()).budgetLeft,
    };
    cache.set(key, res);
    return res;
  },

  /** bills not paid yet from today until `until`: dated ones after today (or today and not ticked),
      plus this month's bills without a day that aren't ticked yet */
  billsStillToPay(until) {
    const cur = ym(), t0 = today();
    // a bill is either still to pay or already paid (ticked) — never both
    const bills = this.billsBetween(t0, until).filter(b => (b.m !== cur || b.day) && !(b.paid && b.m === cur)); // ticked for a later month but no date known: not off the balance yet
    for (const e of this.timeline(cur).pending) if (e.amount < 0) bills.push({ ...e, amount: -e.amount, date: null, m: cur });
    return bills.sort((a, b) => ((a.date || '') < (b.date || '') ? -1 : 1));
  },

  /* ---- free to spend: money you can use for anything without missing a bill ---- */
  freeToSpend() {
    const cur = ym(), t0 = today();
    const T = this.timeline(cur);
    if (!T.known || T.now === null) return null;
    const P = this.payCycle(cur);
    const paydayKnown = !!(P && P.isCurrent);
    const until = paydayKnown ? P.to : `${cur}-${pad(daysInMonth(cur))}`;
    const bills = this.billsStillToPay(until);
    // spending you already entered that only leaves the account later (bought now, paid next month)
    for (let m = cur; m <= until.slice(0, 7); m = addMonths(m, 1)) {
      for (const tx of this.idx().byMonth.get(m) || []) {
        if (tx.kind === 'income') continue;
        const date = tx.date.slice(0, 7) === m ? tx.date : `${m}-01`;
        if (date > t0 && date <= until) bills.push({ name: /later|next month/i.test(tx.name || '') ? tx.name : `${tx.name || 'Spending'} (paid later)`, amount: tx.amount, date, m, day: +date.slice(8) });
      }
    }
    bills.sort((a, b) => ((a.date || '') < (b.date || '') ? -1 : 1));
    const billTotal = r2(bills.reduce((s, b) => s + b.amount, 0));
    // planned purchases in that period
    const wishes = [];
    for (let m = cur; m <= until.slice(0, 7); m = addMonths(m, 1)) {
      // planned purchases count on their exact day (without one: this month's are still to come, later ones from the 1st)
      for (const w of this.summarize(m).wishes) {
        const date = `${m}-${pad(this.wishDay(w.w, m) || 1)}`;
        if (date <= until) wishes.push({ name: w.w.name, amount: w.amount, m, date });
      }
    }
    const wishTotal = r2(wishes.reduce((s, w) => s + w.amount, 0));
    // budget money (food etc.) still planned until then: what's left in each budget period,
    // for the part of the period (from today) that falls before payday
    let budgets = 0;
    const todayD = new Date().getDate();
    for (let m = addMonths(cur, -1); m <= addMonths(until.slice(0, 7), 1); m = addMonths(m, 1)) {
      for (const row of this.summarize(m).budgets) {
        const left = Math.max(0, row.available - row.spent);
        const from = row.from > t0 ? row.from : t0, to = row.to < until ? row.to : until;
        if (!left || row.status === 'past' || from > to) continue;
        budgets += left * (daysBetween(from, to) + 1) / (daysBetween(from, row.to) + 1);
      }
    }
    budgets = r2(budgets);
    const cushion = r2(Store.data.settings.cushion || 0);
    const free = r2(T.now - billTotal - wishTotal - budgets - cushion);
    const [y, mo, d] = until.split('-').map(Number);
    const days = Math.max(1, Math.round((new Date(y, mo - 1, d) - new Date(new Date().getFullYear(), new Date().getMonth(), todayD)) / 864e5) + 1);
    return { free, now: T.now, bills, billTotal, wishes, wishTotal, budgets, cushion, until, paydayKnown, nextPay: paydayKnown ? P.nextPay : null, days, perDay: free > 0 ? r2(free / days) : 0 };
  },

  /** free to spend in the pay period that belongs to a later month m — a forecast from what's planned.
      { current: true } when that period is the one you're in now (use freeToSpend then) */
  freeForecast(m) {
    const cur = ym(), t0 = today();
    if (m <= cur) return null;
    const P = this.payCycle(m);
    const from = P ? P.from : `${m}-01`, to = P ? P.to : `${m}-${pad(daysInMonth(m))}`;
    if (from <= t0) return { current: true };
    const Tf = this.timeline(from.slice(0, 7));
    if (!Tf.known) return null;
    // what should be on the account the evening before the period starts (this period's leftovers included)
    const start = from.slice(8) === '01' ? Tf.start : Tf.dayBal[+from.slice(8) - 1];
    const income = [], bills = [], wishes = [];
    const byDate = new Map(); // date → { in, out }
    const at = d => byDate.get(d) || byDate.set(d, { in: 0, out: 0 }).get(d);
    let budgets = 0;
    for (let mm = from.slice(0, 7); mm <= to.slice(0, 7); mm = addMonths(mm, 1)) {
      const T = this.timeline(mm);
      for (const e of T.ev) {
        const date = `${mm}-${pad(e.eff)}`;
        if (date < from || date > to) continue;
        const row = { name: e.name, amount: Math.abs(e.amount), date, day: e.day, kind: e.kind };
        if (e.amount > 0) { income.push(row); at(date).in += row.amount; }
        else { (e.kind === 'wish' ? wishes : bills).push(row); at(date).out += row.amount; }
      }
      for (let d = 1; d <= daysInMonth(mm); d++) {
        const date = `${mm}-${pad(d)}`;
        if (date < from || date > to || !T.out[d]) continue;
        budgets += T.out[d]; at(date).out += T.out[d];
      }
    }
    // walk through the period day by day to find the tightest point
    let run = start, low = Infinity, lowDate = null;
    for (let date = from; date <= to; date = addDays(date, 1)) {
      const x = byDate.get(date);
      if (x) run = run + x.in - x.out;
      if (run < low - 0.005) { low = run; lowDate = date; }
    }
    const sum = rows => r2(rows.reduce((s, r) => s + r.amount, 0));
    const cushion = r2(Store.data.settings.cushion || 0);
    const free = r2(run - cushion);
    const days = daysBetween(from, to) + 1;
    return {
      m, from, to, nextPay: P ? P.nextPay : null, paydayKnown: !!P, start: r2(start),
      income, incomeTotal: sum(income), bills, billTotal: sum(bills), wishes, wishTotal: sum(wishes), budgets: r2(budgets),
      cushion, free, days, perDay: free > 0 ? r2(free / days) : 0,
      low: r2(low), lowDate, tight: low < run - 0.5 && lowDate < to ? r2(low - cushion) : null,
    };
  },

  /* ---- money left over from earlier months ---- */
  carryOn() { return Store.data.settings.carryOver !== false; },
  /** month you started tracking: when the first entry was created (ids start with a timestamp),
      or earlier if you entered/imported real spending for earlier months. At most 3 years back. */
  trackStart() {
    const cache = this.idx().sums;
    if (cache.has('start')) return cache.get('start');
    const fixedStart = Store.data.settings.trackFrom; // set by "start counting from this month"
    if (isMonth(fixedStart)) { cache.set('start', fixedStart); return fixedStart; }
    let s = ym();
    const now = Date.now();
    for (const k of COLLS) for (const r of Store.live(k)) {
      const ts = parseInt(String(r.id).slice(0, 8), 36);
      if (ts > 1.5e12 && ts <= now + 864e5) { const m = ym(new Date(ts)); if (m < s) s = m; }
    }
    for (const tx of Store.live('txs')) if (isMonth(tx.month) && tx.month < s) s = tx.month;
    const cap = addMonths(ym(), -36);
    if (s < cap) s = cap;
    cache.set('start', s);
    return s;
  },
  /** money on the account on the 1st of month m (entered balance + what was left since), or null if unknown */
  accountStart(m) {
    const bal = Store.data.settings.balance;
    if (!bal || !isMonth(bal.month) || bal.month > m) return null;
    const cache = this.idx().sums, key = `acct|${m}`;
    if (cache.has(key)) return cache.get(key);
    let v = bal.amount;
    for (let x = bal.month; x < m; x = addMonths(x, 1)) v = r2(v + this.monthFlow(x).net);
    cache.set(key, v);
    return v;
  },
  /** spending you entered that the bank hasn't taken yet ("taken from my account" not ticked), up to today.
      Entries from before this tick existed count as taken. */
  notTakenYet() {
    const t0 = today();
    return Store.live('txs')
      .filter(tx => tx.kind !== 'income' && tx.cleared === false && this.payDate(tx) <= t0)
      .sort((a, b) => (a.date < b.date ? -1 : 1));
  },
  /** refunds that arrived for a purchase */
  refundsOf(id) { return this.idx().refunds.get(id) || []; },
  /** purchases with a refund on its way */
  refundsWaiting() { return Store.live('txs').filter(tx => tx.refund && tx.refund.amount > 0).sort((a, b) => (a.date < b.date ? -1 : 1)); },
  /** day a spending entry leaves the account: its date, or the 1st of the month it's paid in if that's later */
  payDate(tx) { return tx.date.slice(0, 7) === tx.month ? tx.date : `${tx.month}-01`; },
  /** what really went over the account in month m: income and bills of that month, plus every spending entry
      paid in it — by the month it's paid, not by budget period. Plans (unspent budget money, purchases you
      haven't bought) don't count, so the balance follows your bank, not your plan. */
  monthFlow(m) {
    const cache = this.idx().sums, key = `flow|${m}`;
    if (cache.has(key)) return cache.get(key);
    const S = this.summarize(m), sum = (arr, f) => r2(arr.reduce((a, x) => a + f(x), 0));
    // a payment counts in the month it really happened in
    const here = (arr, kind) => r2(sum(arr, x => { const rec = x.it || x.c || x.g; return rec && (this.isElsewhere(rec, m) || (m < ym() && this.isOverdue(rec, m))) ? 0 : x.amount; })
      + (this.ahead().get(m) || []).reduce((a, x) => a + (x.kind === kind ? Math.abs(x.amount) : 0), 0));
    const f = {
      income: here(S.income, 'income'),
      fixed: here(S.fixed, 'fixed'),
      credits: here(S.credits, 'credit'),
      savings: here(S.savings, 'savings'),
      spending: sum((this.idx().byMonth.get(m) || []).filter(tx => tx.kind !== 'income'), tx => tx.amount),
    };
    f.net = r2(f.income - f.fixed - f.credits - f.savings - f.spending);
    cache.set(key, f);
    return f;
  },
  /** what was left over (or overspent, negative) from all months before m, since you started using the app */
  carryIn(m) {
    if (!this.carryOn()) return 0;
    const cache = this.idx().sums, key = `carry|${m}`;
    if (cache.has(key)) return cache.get(key);
    let v = 0;
    if (m > this.trackStart()) {
      const p = addMonths(m, -1);
      v = r2(this.carryIn(p) + this.summarize(p).t.left);
    }
    cache.set(key, v);
    return v;
  },

  balanceSeries(H = 24) {
    const cur = ym();
    const key = `bal|${H}`;
    const cache = this.idx().sums;
    if (cache.has(key)) return cache.get(key);
    const bal = Store.data.settings.balance;
    let running = 0;
    if (bal && isMonth(bal.month) && bal.month <= cur) {
      running = this.planStart(cur); // what's really on the account on the 1st
    } else running = this.carryIn(cur); // leftovers from earlier months (0 when switched off)
    const months = [], end = [], left = [];
    for (let i = 0; i < H; i++) {
      const m = addMonths(cur, i);
      if (bal && isMonth(bal.month) && bal.month > cur && bal.month === m) running = bal.amount;
      const l = this.summarize(m).t.left;
      running = r2(running + l);
      months.push(m); end.push(running); left.push(l);
    }
    const res = { months, end, left, hasBalance: !!bal };
    cache.set(key, res);
    return res;
  },
  /** balances with wish w taken out of the plan */
  seriesWithout(w, series) {
    if (!w || !this.wishPlanned(w)) return series.end.slice();
    let cum = 0;
    return series.end.map((v, i) => { cum += this.wishCost(w, w.month, series.months[i]); return r2(v + cum); });
  },
  /** does w fit if bought in month `start`? base = balances without w */
  wishFit(w, start, base, months, keep) {
    const i0 = months.indexOf(start);
    if (i0 < 0) return null;
    const cushion = keep ?? (Store.data.settings.cushion || 0);
    let cum = 0, worst = Infinity, worstM = null;
    for (let i = i0; i < months.length; i++) {
      cum += this.wishCost(w, start, months[i]);
      const v = r2(base[i] - cum);
      if (v < worst) { worst = v; worstM = months[i]; }
    }
    return { ok: worst >= cushion, worst, worstM };
  },
  wishBest(w, base, months, keep) {
    for (const m of months) { const f = this.wishFit(w, m, base, months, keep); if (f && f.ok) return m; }
    return null;
  },

  summarize(m) {
    const cache = this.idx().sums;
    if (cache.has(m)) return cache.get(m);
    const S = this._summarize(m);
    cache.set(m, S);
    return S;
  },
  _summarize(m) {
    const cur = ym();
    const S = { m, past: m < cur, current: m === cur, future: m > cur, income: [], fixed: [], budgets: [], credits: [], other: [], savings: [], wishes: [], t: {} };
    for (const it of Store.live('items')) {
      if (!this.isActive(it, m)) continue;
      const skipped = this.isSkipped(it, m);
      const row = {
        it, skipped,
        amount: skipped ? 0 : this.amountFor(it, m),
        paid: !!(it.paid && it.paid[m]),
        changed: !skipped && this.hasOverride(it, m),
      };
      (it.kind === 'income' ? S.income : S.fixed).push(row);
    }
    const I = this.idx();
    for (const b of Store.live('budgets')) {
      if (!this.isActive(b, m)) continue;
      const planned = this.amountFor(b, m) || 0, carry = this.budgetCarry(b, m);
      const p = this.budgetPeriod(b, m), txs = [...(I.btx.get(`${b.id}|${m}`) || [])];
      S.budgets.push({ b, planned, carry, available: r2(planned + carry), changed: this.hasOverride(b, m),
        spent: r2(txs.reduce((s, tx) => s + tx.amount, 0)), txs, from: p.from, to: p.to, custom: p.custom, status: this.periodStatus(p) });
    }
    for (const tx of I.byMonth.get(m) || []) {
      if (tx.kind === 'income') S.income.push({ tx, amount: tx.amount });
      else if (!I.inBudget.has(tx.id)) S.other.push(tx);
    }
    // order by the day money comes in / goes out (no day = at the end)
    const dayKey = x => (x.it ? this.dayOf(x.it, m) : x.tx ? +x.tx.date.slice(8) : null) || 99;
    S.income.sort((a, b) => dayKey(a) - dayKey(b));
    S.fixed.sort((a, b) => dayKey(a) - dayKey(b));
    S.budgets.forEach(b => b.txs.sort((a, c) => (a.date < c.date ? 1 : -1)));
    S.other.sort((a, c) => (a.date < c.date ? 1 : -1));
    for (const c of Store.live('credits')) {
      const d = this.creditDue(c, m);
      if (d) S.credits.push({ c, ...d, paid: !!(c.paid && c.paid[m]) });
    }
    for (const g of Store.live('goals')) {
      if (g.mode === 'manual') {
        // only what you really put in counts; this month it's also listed (with a suggestion) when nothing is in yet
        const deposits = this.goalDeposits(g, m);
        const saved = this.goalSavedBy(g, m);
        if (!deposits.length && !(m === cur && m >= g.start && !g.done && saved < g.target)) continue;
        S.savings.push({ g, manual: true, deposits, amount: r2(deposits.reduce((s, d) => s + d.amount, 0)), saved, paid: true, changed: false });
        continue;
      }
      if (m < g.start) continue;
      const plan = this.goalPlan(g, m).months.get(m);
      if (!plan || (plan.c === 0 && !(g.put && Object.prototype.hasOwnProperty.call(g.put, m)))) continue;
      S.savings.push({ g, amount: plan.c, saved: plan.saved, paid: !!(g.paid && g.paid[m]), changed: !!(g.put && Object.prototype.hasOwnProperty.call(g.put, m)) });
    }
    for (const w of Store.live('wishes')) {
      if (!this.wishPlanned(w)) continue;
      const amount = this.wishCost(w, w.month, m);
      if (amount) S.wishes.push({ w, amount, index: monthDiff(w.month, m) });
    }
    const sum = (arr, f) => r2(arr.reduce((a, x) => a + f(x), 0));
    const t = S.t;
    t.income = sum(S.income, x => x.amount);
    t.fixed = sum(S.fixed, x => x.amount);
    t.credits = sum(S.credits, x => x.amount);
    t.planned = sum(S.budgets, x => x.available);
    t.spent = sum(S.budgets, x => x.spent);
    // periods that are over: what was actually spent. running/coming ones: plan, or more if already over plan
    t.budgets = sum(S.budgets, x => (x.status === 'past' ? x.spent : Math.max(x.available, x.spent, 0)));
    t.budgetLeft = sum(S.budgets, x => (x.status === 'past' ? 0 : Math.max(0, x.available - x.spent)));
    t.budgetOver = sum(S.budgets, x => Math.max(0, x.spent - Math.max(0, x.available)));
    t.other = sum(S.other, x => x.amount);
    t.savings = sum(S.savings, x => x.amount);
    t.wishes = sum(S.wishes, x => x.amount);
    t.out = r2(t.fixed + t.credits + t.budgets + t.other + t.savings + t.wishes);
    t.left = r2(t.income - t.out);
    return S;
  },
};

/* ---------------- UI state ---------------- */
const UI = {
  tab: 'month', month: ym(), arrange: false, parts: new Set(),
  // sidebar open/closed is remembered; first time it's open on big screens
  side: (() => { try { const v = localStorage.getItem('mm-side-open'); return v === null ? innerWidth >= 1280 : v === '1'; } catch { return false; } })(),
};
let deferredInstall = null;
let pendingRender = false;

/** soft = background update (sync): wait if the user is typing in a field on the page */
function render(soft = false) {
  const ae = document.activeElement;
  if (soft && ae && $('#view').contains(ae) && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName)) { pendingRender = true; return; }
  pendingRender = false;
  const views = { month: viewMonth, plan: viewPlan, goals: viewGoals, helper: () => viewHelper(), forecast: viewForecast, settings: viewSettings };
  $('#view').innerHTML = (views[UI.tab] || viewMonth)();
  $('#view').dataset.tab = UI.tab;
  document.body.dataset.tab = UI.tab;
  $$('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === UI.tab));
  $('#fab').hidden = UI.tab !== 'month';
  renderSyncPill();
  renderBalancePill();
}

/* ---------------- Current balance ---------------- */
/** estimated money on the account today, or null if the app doesn't know the starting amount yet */
function currentBalance() {
  const T = Model.timeline(ym());
  return T.known && T.now !== null ? T.now : null;
}
function renderBalancePill() {
  const btn = $('#balBtn');
  if (!btn) return;
  const b = currentBalance();
  btn.innerHTML = b === null ? 'Set balance' : `<span class="bp-label">Balance</span> ${esc(money(b))}`;
  btn.classList.toggle('neg', b !== null && b < 0);
  btn.classList.toggle('unset', b === null);
}
function balanceTile() {
  const b = currentBalance();
  if (b === null) {
    return `<button type="button" class="bal-tile unset" data-action="balance-edit">
      <span class="pb-label">Current balance</span>
      <span class="bt-cta">Enter what's on your account now →</span>
    </button>`;
  }
  const pend = Model.notTakenYet(), pt = r2(pend.reduce((s, tx) => s + tx.amount, 0));
  const wt = r2(Model.refundsWaiting().reduce((s, tx) => s + tx.refund.amount, 0));
  return `<button type="button" class="bal-tile" data-action="balance-edit">
    <span class="pb-label">Current balance · ${esc(dateLabel(today()))}</span>
    <span class="pb-big ${b < 0 ? 'neg' : ''}">≈ ${money(b)}</span>
    <span class="bt-sub">${pend.length
      ? `Your bank should show ≈ <b>${money(r2(b + pt))}</b> — ${pend.length} purchase${pend.length === 1 ? '' : 's'} (${money(pt)}) not taken yet. Tap to check them off.`
      : 'Estimated from what you entered — tap to correct it to your bank balance'}${wt ? `<br>↩ ${money(wt)} refund on its way — not counted yet` : ''}</span>
  </button>`;
}
function freeTile() {
  const F = Model.freeToSpend();
  if (!F) return '';
  const untilText = F.paydayKnown ? `until payday (${esc(dateLabel(F.nextPay))})` : `until ${esc(dateLabel(F.until))}`;
  const parts = [
    F.billTotal ? `${money(F.billTotal)} bills` : '',
    F.budgets ? `${money(F.budgets)} for your budgets` : '',
    F.wishTotal ? `${money(F.wishTotal)} planned buys` : '',
    F.cushion ? `${money(F.cushion)} cushion` : '',
  ].filter(Boolean);
  return `<button type="button" class="free-tile ${F.free < 0 ? 'bad' : ''}" data-action="free-info">
    <span class="pb-label">Free to spend ${untilText}</span>
    <span class="pb-big">${money(F.free)}</span>
    <span class="bt-sub">${F.free > 0 ? `≈ ${money(F.perDay)} per day for ${F.days} day${F.days === 1 ? '' : 's'} · ` : F.free < 0 ? 'Not enough for what still has to be paid · ' : ''}${parts.length ? `already kept back: ${parts.join(', ')}` : 'nothing else to pay'}</span>
  </button>`;
}
function freeModal() {
  const F = Model.freeToSpend();
  if (!F) return;
  const line = (label, v, cls = '') => `<div class="carry-line ${cls}"><span>${label}</span><b>${v}</b></div>`;
  const billRows = F.bills.sort((a, b) => (a.date || '') < (b.date || '') ? -1 : 1).map(b =>
    `<div class="row"><span class="row-main"><span class="name">${esc(b.name)}</span><span class="sub">${b.overdue ? `was due ${esc(dateLabel(b.due))}, not ticked yet` : b.date ? esc(dateLabel(b.date)) : 'no day set, not ticked yet'}</span></span><span class="amt">${money(b.amount)}</span></div>`).join('');
  const body = `
    <p class="muted">What you can spend on anything — going out, a spontaneous buy — ${F.paydayKnown ? `until your next salary on ${esc(dateLabel(F.nextPay))}` : `until ${esc(dateLabel(F.until))}`}, and still pay everything that has to be paid.</p>
    <div class="carry">
      ${line('On your account now', money(F.now))}
      ${line('− Bills still to come', money(F.billTotal), 'muted')}
      ${line('− Budget money still planned (food etc.)', money(F.budgets), 'muted')}
      ${F.wishTotal ? line('− Planned purchases', money(F.wishTotal), 'muted') : ''}
      ${F.cushion ? line('− Cushion you always want to keep', money(F.cushion), 'muted') : ''}
      ${line('= Free to spend', `<span class="${F.free < 0 ? 'neg' : 'pos'}">${money(F.free)}</span>`, 'need-total')}
    </div>
    ${F.free < 0 ? `<p class="cal-alert bad">You're ${money(-F.free)} short until then. Spend less from your budgets, move money over, or move a planned purchase to a later month.</p>` : `<p class="hint">That's about ${money(F.perDay)} per day. Anything you spend from it, add as an expense ("Other spending") so the number stays right.</p>`}
    ${billRows ? `<h4 class="mini-head">Bills still to come</h4><div class="list">${billRows}</div>` : ''}
    ${!F.paydayKnown ? '<p class="hint">Tip: set the day your salary comes in to calculate this until payday instead of the end of the month.</p>' : ''}`;
  openModal('Free to spend', body);
}

/** top of a later month: free to spend in that month's pay period (a forecast) */
function futureFreeRow(m) {
  const FF = Model.freeForecast(m);
  if (!FF) return '';
  if (FF.current) return Model.freeToSpend() ? `<div class="top-row future-row">${freeTile()}</div>` : '';
  const period = `${dateLabel(FF.from)} – ${dateLabel(FF.to)}`;
  return `<div class="top-row future-row"><button type="button" class="free-tile forecast ${FF.free < 0 ? 'bad' : ''}" data-action="free-forecast" data-m="${m}">
    <span class="pb-label">Free to spend ${FF.paydayKnown ? 'next period' : 'that month'} · ${esc(period)} · forecast</span>
    <span class="pb-big">${money(FF.free)}</span>
    <span class="bt-sub">${FF.free > 0 ? `≈ ${money(FF.perDay)} per day for ${FF.days} days · ` : FF.free < 0 ? 'Not enough for everything planned · ' : ''}from ${money(FF.start)} expected before ${FF.paydayKnown ? 'payday' : 'the 1st'}${FF.incomeTotal ? ` + ${money(FF.incomeTotal)} coming in` : ''} — tap for details</span>
  </button></div>`;
}
function freeForecastModal(m) {
  const FF = Model.freeForecast(m);
  if (!FF || FF.current) return;
  const line = (label, v, cls = '') => `<div class="carry-line ${cls}"><span>${label}</span><b>${v}</b></div>`;
  const rows = list => list.map(b => `<div class="row"><span class="row-main"><span class="name">${esc(b.name)}</span><span class="sub">${b.day ? esc(dateLabel(b.date)) : `${esc(monthLabel(b.date.slice(0, 7)))} · no day set`}</span></span><span class="amt">${money(b.amount)}</span></div>`).join('');
  const F = Model.freeToSpend();
  const body = `
    <p class="muted">A forecast of what you'll be able to spend on anything from ${esc(fullDate(FF.from))} to ${esc(fullDate(FF.to))}${FF.paydayKnown ? ' (payday to payday)' : ''}, after everything that's planned for that time.</p>
    <div class="carry">
      ${line(`Expected on your account before ${FF.paydayKnown ? 'payday' : 'the 1st'}`, money(FF.start))}
      ${line('+ Income in the period', money(FF.incomeTotal), 'muted')}
      ${line('− Bills, credits & savings', money(FF.billTotal), 'muted')}
      ${line('− Budget money & other spending (food etc.)', money(FF.budgets), 'muted')}
      ${FF.wishTotal ? line('− Planned purchases', money(FF.wishTotal), 'muted') : ''}
      ${FF.cushion ? line('− Cushion you always want to keep', money(FF.cushion), 'muted') : ''}
      ${line('= Free to spend', `<span class="${FF.free < 0 ? 'neg' : 'pos'}">${money(FF.free)}</span>`, 'need-total')}
    </div>
    ${FF.free < 0 ? `<p class="cal-alert bad">${money(-FF.free)} short for that period. Lower a budget, move a planned purchase, or keep more of this period's money.</p>` : `<p class="hint">About ${money(FF.perDay)} per day for ${FF.days} days.</p>`}
    ${FF.tight !== null ? `<p class="cal-alert">It's tight before money comes in: around ${esc(dateLabel(FF.lowDate))} only ${money(FF.tight)} would be free. Spend the rest after that.</p>` : ''}
    <p class="hint">"Expected before ${FF.paydayKnown ? 'payday' : 'the 1st'}" counts on you spending only what's planned until then${F && F.free > 0 ? ` — the ${money(F.free)} free to spend now is part of it, so whatever you spend of that comes off here too` : ''}.</p>
    ${FF.income.length ? `<h4 class="mini-head">Coming in</h4><div class="list">${rows(FF.income)}</div>` : ''}
    ${FF.bills.length ? `<h4 class="mini-head">Bills, credits & savings</h4><div class="list">${rows(FF.bills)}</div>` : ''}
    ${FF.wishes.length ? `<h4 class="mini-head">Planned purchases</h4><div class="list">${rows(FF.wishes)}</div>` : ''}
    ${!FF.paydayKnown ? '<p class="hint">Tip: set the day your salary comes in to see this from payday to payday instead of by calendar month.</p>' : ''}`;
  openModal(`Free to spend · ${esc(dateLabel(FF.from))} – ${esc(dateLabel(FF.to))}`, body);
}

/** tick / untick "taken from my account" on a spending entry (changes the record you pass in).
    Ticked while it was planned to be paid later: it's paid already, so it counts from `when` (today) —
    the planned date is kept, and unticking puts it back. Returns true when the date was moved. */
function setTaken(tx, taken, when = today()) {
  tx.cleared = taken;
  if (taken && Model.payDate(tx) > when) {
    tx.due = { date: tx.date, month: tx.month };
    tx.month = when.slice(0, 7);
    if (tx.date > when) tx.date = when;
    return true;
  }
  if (!taken && tx.due) {
    tx.date = tx.due.date; tx.month = tx.due.month;
    delete tx.due;
    return true;
  }
  return false;
}

/* ---------------- Refunds ----------------
   on its way:  purchase.refund = { amount }  — shown, but changes no number yet
   arrived:     its own spending entry with a negative amount and refundOf = purchase id, dated when it arrived
                (so the balance goes up on that day and earlier months stay as they were) */
const isRefund = tx => tx.kind !== 'income' && (!!tx.refundOf || tx.amount < 0);
/** was the money never taken from the account (so there's nothing to come back)? */
const neverTaken = p => p.cleared === false || Model.payDate(p) > today();
/** money back while the purchase's budget period still runs → back into that budget; later it's free money */
function refundFitsBudget(p, date) {
  const b = p.budgetId && Store.get('budgets', p.budgetId);
  return !!b && Model.budgetMonthOf(b, p) === Model.budgetMonthOf(b, { date, month: date.slice(0, 7) });
}
const refundEntry = (p, amount, date, toBudget) => ({
  id: uid(), kind: 'expense', refundOf: p.id, name: p.name, amount: -Math.abs(amount), date, month: date.slice(0, 7),
  budgetId: toBudget ? p.budgetId || null : null, cleared: true,
});

/** refund for purchase p, or edit the arrived refund rf (p can be gone by then) */
function refundModal(p, rf = null, state = 'waiting') {
  const back = p ? r2(Model.refundsOf(p.id).filter(t => !rf || t.id !== rf.id).reduce((s, t) => s - t.amount, 0)) : 0;
  const max = p ? r2(p.amount - back) : Infinity;
  if (max <= 0) { toast('This purchase is already fully refunded'); return; }
  const base = p || rf;
  const b = Store.get('budgets', (p && p.budgetId) || (rf && rf.budgetId) || '');
  const canCancel = !rf && p && !back && neverTaken(p);
  const t0 = today();
  const minDate = p && p.date < t0 ? p.date : '';
  const states = [['waiting', 'On its way'], ['arrived', 'On my account'], ...(canCancel ? [['never', 'Never taken']] : [])];
  const body = `
    <p class="muted">${rf ? 'Refund for' : 'You bought'} <b>${esc(base.name)}</b>${p ? ` for ${money(p.amount)} on ${esc(dateLabel(p.date))}` : ''}${back ? ` · ${money(back)} already refunded` : ''}.</p>
    <label class="field"><span>Money back</span><input name="amount" class="amount-input" inputmode="decimal" value="${rf ? -rf.amount : p.refund ? Math.min(p.refund.amount, max) : max}" placeholder="0.00"></label>
    ${rf ? '' : `<fieldset class="field"><legend>Where is the money?</legend>${segRadio('state', states, state)}</fieldset>`}
    <div class="rf-arrived">
      <label class="field"><span>Arrived on</span><input type="date" name="date" ${minDate ? `min="${minDate}"` : ''} max="${t0}" value="${rf ? rf.date : t0}"></label>
      ${b ? `<label class="toggle"><input type="checkbox" name="toBudget" ${rf ? (rf.budgetId ? 'checked' : '') : ''}><span><b>Put it back into ${esc(`${b.emoji || ''} ${b.name}`.trim())}</b> — otherwise it's simply free money again.</span></label>` : ''}
    </div>
    <p class="hint rf-hint2"></p>
    <p class="form-error"></p>`;
  openModal(rf ? 'Edit refund' : 'Refund', body, {
    submitLabel: 'Save',
    extraButtons: rf || (p && p.refund) ? '<button type="button" class="btn danger" data-m="norefund">Remove refund</button>' : '',
    onMount(form) {
      const el = form.elements;
      const stateNow = () => (rf ? 'arrived' : form.querySelector('input[name=state]:checked').value);
      let touched = !!rf; // keep your own choice of "put it back into the budget"
      const upd = () => {
        const st = stateNow();
        $('.rf-arrived', form).hidden = st !== 'arrived';
        if (el.toBudget && !touched) el.toBudget.checked = isDate(el.date.value) && refundFitsBudget(p, el.date.value);
        $('.rf-hint2', form).textContent = st === 'waiting' ? 'Nothing changes in your balance until the money arrives. Then tap "Arrived?" on the purchase.'
          : st === 'never' ? 'The payment was cancelled before your bank took it. The purchase is removed (or lowered, if only a part was cancelled).'
            : 'The money is added to your balance on that day.';
      };
      el.toBudget?.addEventListener('change', () => { touched = true; });
      form.addEventListener('input', upd);
      form.addEventListener('change', upd);
      upd();
      $('[data-m=norefund]', form)?.addEventListener('click', () => {
        if (rf) Store.del('txs', rf.id); else edit('txs', p.id, r => { delete r.refund; });
        closeModal(); toast('Refund removed');
      });
    },
    onSubmit(fd, form) {
      const amount = parseAmount(fd.amount), st = rf ? 'arrived' : fd.state;
      if (!(amount > 0)) return formError(form, 'Please enter how much you get back.');
      if (amount > max + 0.004) return formError(form, `You can get back at most ${money(max)}.`);
      if (st === 'arrived') {
        if (!isDate(fd.date) || fd.date > t0) return formError(form, 'Pick the day it arrived — today or earlier.');
        if (minDate && fd.date < minDate) return formError(form, 'That is before you bought it.');
      }
      if (rf) {
        const keep = b ? b.id : null;
        edit('txs', rf.id, r => { Object.assign(r, { amount: -amount, date: fd.date, month: fd.date.slice(0, 7), budgetId: fd.toBudget ? keep : null }); });
        toast('Saved');
      } else if (st === 'waiting') {
        edit('txs', p.id, r => { r.refund = { amount }; });
        toast(`Waiting for ${money(amount)} back`);
      } else if (st === 'never') {
        if (amount >= p.amount - 0.004) Store.del('txs', p.id);
        else edit('txs', p.id, r => { r.amount = r2(r.amount - amount); delete r.refund; });
        toast(amount >= p.amount - 0.004 ? 'Purchase removed' : 'Purchase lowered');
      } else {
        // money came back, so the purchase itself must have been taken
        edit('txs', p.id, r => { delete r.refund; if (neverTaken(r)) setTaken(r, true, fd.date); });
        Store.put('txs', refundEntry(p, amount, fd.date, !!fd.toBudget));
        toast(`${money(amount)} is back on your account`);
      }
    },
  });
}

/** everything today's balance is made of, line by line, to compare with the bank statement */
function balanceTrail() {
  const cur = ym(), T = Model.timeline(cur), bal = Store.data.settings.balance;
  if (!T.known || T.now === null || !bal) return '';
  const sign = v => `${v < 0 ? '−' : '+'}${money(Math.abs(v))}`;
  const line = (label, v, cls = '') => `<div class="carry-line ${cls}"><span>${label}</span><b>${v}</b></div>`;
  const pend = Model.notTakenYet(), pt = r2(pend.reduce((s, tx) => s + tx.amount, 0));
  // where the money on the 1st comes from
  let head = '';
  if (bal.month < cur) {
    head += line(`You entered for ${esc(dateLabel(`${bal.month}-01`))}`, money(bal.amount));
    for (let x = bal.month; x < cur; x = addMonths(x, 1)) {
      const f = Model.monthFlow(x);
      const parts = [`+${money(f.income)} in`, f.fixed + f.credits ? `−${money(r2(f.fixed + f.credits))} bills` : '', f.savings ? `−${money(f.savings)} savings` : '', f.spending ? `${sign(-f.spending)} spending` : ''].filter(Boolean).join(' ');
      head += line(`${esc(monthLabel(x))} <span class="muted small">${parts}</span>`, sign(f.net), 'muted');
    }
  }
  head += line(`On your account on ${esc(dateLabel(`${cur}-01`))}`, money(T.start), bal.month < cur ? 'need-total' : '');
  // this month so far, in date order
  const todayD = T.todayD, rows = [];
  for (const e of T.ev) if (e.counted) rows.push({ d: e.eff, name: e.name, amount: e.amount, note: e.paid && e.day > todayD ? 'ticked early' : e.day ? '' : 'ticked' });
  for (const tx of Model.idx().byMonth.get(cur) || []) {
    if (tx.kind === 'income') continue; // income entries are already in the list above
    const d = tx.date.slice(0, 7) === cur ? +tx.date.slice(8) : 1;
    if (d <= todayD) rows.push({ d, name: tx.name || 'Spending', amount: -tx.amount, note: [isRefund(tx) ? 'refund' : '', tx.date.slice(0, 7) !== cur ? `bought ${dateLabel(tx.date)}` : '', tx.cleared === false ? 'not taken by the bank yet' : ''].filter(Boolean).join(' · ') });
  }
  rows.sort((a, b) => a.d - b.d || b.amount - a.amount);
  let run = T.start;
  const list = rows.map(r => {
    run = r2(run + r.amount);
    return `<div class="row"><span class="row-main"><span class="name">${esc(r.name)}</span><span class="sub">${esc(dateLabel(`${cur}-${pad(r.d)}`))}${r.note ? ` · ${esc(r.note)}` : ''}</span></span><span class="amt ${r.amount > 0 ? 'pos' : ''}">${sign(r.amount)}<small class="muted bal-run">${money(run)}</small></span></div>`;
  }).join('');
  // things that may already be on your bank but aren't counted yet
  const notYet = T.ev.filter(e => !e.counted && e.kind !== 'wish' && (e.day === todayD || !e.day || e.overdue));
  return `<details class="bal-check">
    <summary>Compare with your bank — what ${money(T.now)} is made of</summary>
    <div class="carry">${head}</div>
    ${list ? `<h4 class="mini-head">${esc(monthLabel(cur))} so far</h4><div class="list">${list}</div>` : '<p class="hint">Nothing came in or went out yet this month.</p>'}
    <div class="carry">${line('= Balance now', `<span class="${T.now < 0 ? 'neg' : 'pos'}">${money(T.now)}</span>`, 'need-total')}
      ${pt ? `${line(`+ Purchases the bank hasn't taken yet (${pend.length})`, money(pt), 'muted')}${line('= Your bank should show', money(r2(T.now + pt)), 'need-total')}` : ''}</div>
    ${notYet.length ? `<h4 class="mini-head">Not counted yet</h4><div class="list">${notYet.map(e => `<div class="row"><span class="row-main"><span class="name">${esc(e.name)}</span><span class="sub">${e.overdue ? `was due ${esc(dateLabel(e.due))} — tick it once your bank has taken it` : e.kind !== 'income' && e.day ? 'counts once you tick it' : e.day ? 'due today — counts from tomorrow, or tick it if your bank already shows it' : 'no day set — counts once you tick it'}</span></span><span class="amt">${sign(e.amount)}</span></div>`).join('')}</div>` : ''}
    <p class="hint">Go through your bank statement line by line. If your bank shows <b>more</b>: something here hasn't left your account yet (e.g. a card payment still pending), an amount is a bit different, or money came in that isn't entered. If it shows <b>less</b>: a payment is missing here.</p>
  </details>`;
}

function balanceModal() {
  const T = Model.timeline(ym());
  const est = T.known ? T.now : null;
  const movement = r2((T.now ?? T.start) - T.start); // what came in/went out this month so far
  const cur = ym();
  const fresh = Store.data.settings.trackFrom === cur && Store.data.settings.balance && Store.data.settings.balance.month === cur && Store.data.settings.balance.amount === 0;
  const pending = T.pending || [], overdue = T.ev.filter(e => e.overdue);
  // purchases you entered that the bank hasn't taken yet: the app counts them already, the bank doesn't
  const pend = Model.notTakenYet(), pt = r2(pend.reduce((s, tx) => s + tx.amount, 0));
  const bank = est !== null ? r2(est + pt) : null;
  const waiting = Model.refundsWaiting();
  const body = `
    ${est !== null ? `<p class="muted">${fresh ? `Counted from what came in and went out since ${esc(dateLabel(cur + '-01'))}` : 'From what you entered'}, you should have about <b>${money(est)}</b>${pt ? ` once everything you bought is taken — <b>your bank should show about ${money(bank)}</b> right now` : ''}.</p>
    <p class="hint">Only money that really came in or went out counts here. Money still left in your budgets is <b>not</b> taken off — it's still on your account. ("Free to spend" does keep it back, so you don't spend your food money twice.)</p>` : ''}
    ${pend.length ? `<div class="pending-box" data-reopen="balance">
      <h4 class="mini-head">Not taken from your account yet · ${money(pt)}</h4>
      <div class="list">${pend.map(tx => txRow(tx, true)).join('')}</div>
      <p class="hint">Tick ✓ when a purchase shows up at your bank.</p>
    </div>` : ''}
    ${waiting.length ? `<div class="refund-box">
      <h4 class="mini-head">Refunds on their way · ${money(r2(waiting.reduce((s, tx) => s + tx.refund.amount, 0)))}</h4>
      <div class="list">${waiting.map(tx => txRow(tx, true)).join('')}</div>
      <p class="hint">Not counted in your balance yet. Tap "Arrived?" once the money is on your account.</p>
    </div>` : ''}
    ${pending.length ? `<p class="hint">Not counted yet (no day set and not ticked as paid/received): ${pending.map(e => `${esc(e.name)} ${e.amount > 0 ? '+' : '−'}${money(Math.abs(e.amount))}`).join(', ')}. Tick them in the Month view once they've happened.</p>` : ''}
    ${overdue.length ? `<p class="hint">Not ticked yet, so not taken off: ${overdue.map(e => `<b>${esc(e.name)}</b> ${money(-e.amount)} (due ${esc(dateLabel(e.due))})`).join(', ')}. Tick them in the Month view once your bank has taken them.</p>` : ''}
    ${balanceTrail()}
    ${fresh ? '' : `<div class="fresh-box">
      <b>Start counting from this month</b>
      <p class="small muted">The balance is then worked out only from what you enter for ${esc(monthLabel(cur))}: add what you had left from last month as income, plus your salary and bills as they come in. Next month simply continues from there.</p>
      <button type="button" class="btn primary small" data-m="fresh">Start from ${esc(monthLabel(cur))} →</button>
    </div>`}
    <label class="field"><span>${est !== null ? 'Or correct it — what my bank shows right now' : 'Or enter what my bank shows right now'} (${esc(dateLabel(today()))})</span><input name="amount" class="amount-input" inputmode="decimal" value="${bank !== null ? bank : ''}" placeholder="0.00"></label>
    ${pt ? `<p class="hint">The ${money(pt)} not taken yet is taken off automatically, so your balance becomes ${money(pt)} less than what you type here.</p>` : ''}
    <p class="hint">Tip: if it doesn't match your bank, check that income and bills which already happened are entered, ticked, or have the right day.</p>
    <p class="form-error"></p>`;
  openModal('Current balance', body, {
    onMount(form) {
      $('[data-m=fresh]', form)?.addEventListener('click', () => {
        Store.setSettings({ balance: { amount: 0, month: cur }, trackFrom: cur });
        toast(`Counting from ${monthLabel(cur)} — now add what you had left`);
        txModal({ kind: 'income', name: 'Left over from last month', date: `${cur}-01` });
      });
    },
    onSubmit(fd, form) {
      const real = parseAmount(fd.amount);
      if (isNaN(real)) return formError(form, 'Please enter your balance.');
      // store it as "money on the 1st", so that today's estimate equals what you entered
      // (minus purchases the bank hasn't taken yet — they're already counted in the estimate)
      Store.setSettings({ balance: { amount: r2(real - pt - movement), month: ym() } });
      toast(pt ? `Bank ${money(real)} → balance ${money(r2(real - pt))} after what's not taken yet` : `Balance set to ${money(real)}`);
    },
  });
}

function renderSyncPill() {
  const btn = $('#syncBtn');
  const map = { off: 'Not synced', idle: 'Sync', syncing: 'Syncing…', ok: 'Synced', error: 'Sync problem', offline: 'Offline' };
  btn.textContent = map[Sync.status] || 'Sync';
  btn.className = `sync-pill s-${Sync.status}`;
  btn.title = Sync.error || (Sync.cfg.lastSync ? `Last sync ${timeAgo(Sync.cfg.lastSync)}` : '');
  const box = $('#syncStatusBox');
  if (box) { box.className = `sync-status s-${Sync.status}`; box.textContent = syncStatusText(); }
}
function syncStatusText() {
  switch (Sync.status) {
    case 'syncing': return 'Syncing…';
    case 'ok': return `✓ Synced ${timeAgo(Sync.cfg.lastSync)}`;
    case 'offline': return 'Offline — will sync when you are back online.';
    case 'error': return `⚠ ${Sync.error}`;
    default: return Sync.cfg.lastSync ? `Last sync ${timeAgo(Sync.cfg.lastSync)}` : 'Not synced yet';
  }
}

/* ---------------- Day of the month ---------------- */
function readDay(v) { const d = parseInt(v, 10); return d >= 1 && d <= 31 ? d : null; }

/* ---------------- Pick one date that repeats ---------------- */
/** date in month m on day `day` (cut short in short months) */
const firstDate = (m, day) => `${m}-${pad(Math.min(day || 1, daysInMonth(m)))}`;
/** suggested day for something new starting in month m: today in this month, else the 1st */
const newDay = m => (m === ym() ? +today().slice(8) : 1);
/** one calendar date instead of "month" + "day": the picked date sets the first month and the day each time.
    opts.noDay: label of a "no fixed day" checkbox; opts.optional: may stay empty */
function repeatField(name, label, m, day, opts = {}) {
  const v = opts.value || (m ? firstDate(m, day) : '');
  return `<div class="field repeat-field" data-name="${name}">
    <label class="field-label" for="rf-${name}"><span class="rf-label">${label}</span></label>
    <input type="date" id="rf-${name}" name="${name}" value="${v}" data-orig="${v}" data-day="${day || ''}" ${opts.optional ? '' : 'required'}>
    ${opts.noDay ? `<label class="toggle rf-noday"><input type="checkbox" name="${name}NoDay" ${m && !day ? 'checked' : ''}><span>${opts.noDay}</span></label>` : ''}
    <p class="hint rf-hint"></p>
  </div>`;
}
/** what a repeatField says: { date, m, day } (day null = no fixed day); an unchanged date keeps its old day,
    so e.g. "every 31st" shown as Feb 28 stays the 31st */
function readRepeat(form, name) {
  const inp = form.elements[name], v = inp && inp.value;
  if (!isDate(v)) return null;
  const noDay = form.elements[`${name}NoDay`]?.checked;
  const day = noDay ? null : v === inp.dataset.orig && inp.dataset.day ? +inp.dataset.day : +v.slice(8);
  return { date: v, m: v.slice(0, 7), day };
}
/** "Every month on day 15: 15 Mar, 15 Apr, 15 May …" under a repeatField */
function repeatHint(form, name, every = 1, count = 0) {
  const p = $(`.repeat-field[data-name=${name}] .rf-hint`, form);
  if (!p) return;
  const r = readRepeat(form, name);
  if (!r) { p.textContent = ''; return; }
  if (count === 1) { p.textContent = r.day ? `Once, on ${fullDate(firstDate(r.m, r.day))}.` : `Once, in ${monthLabel(r.m)}.`; return; }
  const ev = every === 1 ? 'Every month' : every === 12 ? 'Every year' : `Every ${every} months`;
  if (!r.day) { p.textContent = `${ev} from ${monthLabel(r.m)}, no fixed day — it counts once you tick it.`; return; }
  const n = count ? Math.min(3, count) : 3;
  const ds = Array.from({ length: n }, (_, i) => dateLabel(firstDate(addMonths(r.m, i * every), r.day)));
  p.textContent = `${ev} on day ${r.day}${r.day > 28 ? ' (or the last day of shorter months)' : ''}: ${ds.join(', ')}${!count || count > n ? ' …' : ''}`;
}
const dayDate = (m, d) => dateLabel(`${m}-${pad(Math.min(d, daysInMonth(m)))}`);

/* ---------------- Fixed-cost groups ---------------- */
const DEFAULT_GROUPS = ['Rent & housing', 'School & education', 'Subscriptions', 'Insurance', 'Other'];
/** group of a fixed cost; items without one get a sensible guess from their name */
function fixedGroup(it) {
  if (it.group && it.group.trim()) return it.group.trim();
  const n = (it.name || '').toLowerCase();
  if (/rent|miete|wohnung|apartment|flat|nebenkosten|housing|hausgeld|mortgage|kredit haus/.test(n)) return 'Rent & housing';
  if (/school|schule|schul|kita|kindergarten|tuition|uni|studium|semester|kurs|course|education|nachhilfe|hort/.test(n)) return 'School & education';
  return 'Other';
}
function allGroups() {
  const used = Store.live('items').filter(i => i.kind === 'fixed').map(fixedGroup);
  return [...new Set([...used, ...DEFAULT_GROUPS])];
}
/** split rows into groups, biggest first, "Other" last */
function groupFixed(list, getItem, getAmount) {
  const map = new Map();
  for (const x of list) {
    const g = fixedGroup(getItem(x));
    if (!map.has(g)) map.set(g, { name: g, rows: [], total: 0 });
    const e = map.get(g);
    e.rows.push(x);
    e.total = r2(e.total + (getAmount(x) || 0));
  }
  return [...map.values()].sort((a, b) => (a.name === 'Other') - (b.name === 'Other') || b.total - a.total);
}
function groupedBody(groups, rowFn, totalLabel = money) {
  if (groups.length <= 1) return groups.map(g => g.rows.map(rowFn).join('')).join('');
  return groups.map(g => `<div class="grp-head"><span>${esc(g.name)}</span><span>${totalLabel(g.total)}</span></div>${g.rows.map(rowFn).join('')}`).join('');
}

/* ---------------- Collapsible cards ---------------- */
// which cards are folded up is a per-device view setting (not synced)
const Collapsed = {
  key: 'mm-collapsed-v1',
  set: new Set((() => { try { return JSON.parse(localStorage.getItem('mm-collapsed-v1')) || []; } catch { return []; } })()),
  has(k) { return this.set.has(k); },
  toggle(k) { if (this.set.has(k)) this.set.delete(k); else this.set.add(k); this.save(); },
  setAll(keys, closed) { keys.forEach(k => (closed ? this.set.add(k) : this.set.delete(k))); this.save(); },
  save() { try { localStorage.setItem(this.key, JSON.stringify([...this.set])); } catch { /* ignore */ } },
};
/* ---------------- Month view layout: which card is where (per device) ---------------- */
const CARD_KEYS = {
  summary: 'month-summary', budgets: 'month-budgets', other: 'month-other', income: 'month-income', fixed: 'month-fixed',
  credits: 'month-credits', wishes: 'month-wishes', savings: 'month-savings', calendar: 'month-calendar', need: 'month-need',
};
const CARD_NAMES = {
  summary: 'Summary', budgets: 'Budgets', other: 'Other spending', income: 'Income', fixed: 'Fixed costs',
  credits: 'Credits & installments', wishes: 'Planned purchases', savings: 'Savings goals', calendar: 'Payment calendar', need: 'Needed until payday',
};
const ZONES = ['top', 'c1', 'c2', 'c3', 'side'];
const MAIN_ZONES = ['top', 'c1', 'c2', 'c3'];
const DEFAULT_LAYOUT = { top: ['summary'], c1: ['budgets', 'other'], c2: ['fixed', 'credits', 'wishes', 'savings'], c3: ['calendar', 'need'], side: ['income'] };
const Layout = {
  key: 'mm-layout-v1',
  data: null,
  get() {
    if (this.data) return this.data;
    let d;
    try { d = JSON.parse(localStorage.getItem(this.key)); } catch { d = null; }
    d = d && typeof d === 'object' ? d : structuredClone(DEFAULT_LAYOUT);
    // every card exactly once; unknown ones dropped, new ones go to the sidebar
    const seen = new Set();
    for (const z of ZONES) d[z] = (Array.isArray(d[z]) ? d[z] : []).filter(id => CARD_KEYS[id] && !seen.has(id) && seen.add(id));
    for (const id of Object.keys(CARD_KEYS)) if (!seen.has(id)) d.side.push(id);
    this.data = d;
    return d;
  },
  save() { try { localStorage.setItem(this.key, JSON.stringify(this.data)); } catch { /* ignore */ } },
  zoneOf(id) { const d = this.get(); return ZONES.find(z => d[z].includes(id)); },
  move(id, zone, index) {
    const d = this.get();
    for (const z of ZONES) d[z] = d[z].filter(x => x !== id);
    const list = d[zone];
    list.splice(Math.max(0, Math.min(index ?? list.length, list.length)), 0, id);
    this.save();
  },
  hide(id) { this.move(id, 'side'); Collapsed.setAll([CARD_KEYS[id]], true); },
  show(id) {
    const d = this.get();
    const target = ['c1', 'c2', 'c3'].reduce((a, b) => (d[b].length < d[a].length ? b : a)); // the emptiest column
    this.move(id, target);
    Collapsed.setAll([CARD_KEYS[id]], false);
  },
  /** move up/down through top → column 1 → column 2 → column 3 */
  step(id, dir) {
    const d = this.get();
    const z = this.zoneOf(id);
    if (!MAIN_ZONES.includes(z)) return;
    const i = d[z].indexOf(id);
    const zi = MAIN_ZONES.indexOf(z);
    if (dir < 0) {
      if (i > 0) this.move(id, z, i - 1);
      else if (zi > 0) this.move(id, MAIN_ZONES[zi - 1]);
    } else if (i < d[z].length - 1) this.move(id, z, i + 1);
    else if (zi < MAIN_ZONES.length - 1) this.move(id, MAIN_ZONES[zi + 1], 0);
  },
  reset() { this.data = structuredClone(DEFAULT_LAYOUT); this.save(); },
};

function cardHead(key, title, total) {
  const closed = Collapsed.has(key);
  return `<button type="button" class="sec-head sec-toggle" data-action="toggle-card" data-key="${key}" aria-expanded="${!closed}" title="${closed ? 'Show' : 'Hide'}">
    <h2><span class="chev" aria-hidden="true"></span>${title}</h2>${total !== '' && total != null ? `<span class="sec-total">${total}</span>` : ''}
  </button>`;
}
/** a card that can be folded up; folded it shows `summary` instead of its content */
function card(key, title, total, inner, summary = '', cls = '', attrs = '') {
  const closed = Collapsed.has(key);
  return `<section class="card ${cls} ${closed ? 'collapsed' : ''}" data-card="${key}" ${attrs}>
    ${cardHead(key, title, total)}
    ${closed ? (summary ? `<p class="sec-summary" data-action="toggle-card" data-key="${key}">${summary}</p>` : '') : inner}
  </section>`;
}
function section(title, total, body, addBtn = '', extraCls = '', key = '', summary = '') {
  const inner = `${body || '<p class="empty">Nothing here yet.</p>'}${addBtn}`;
  if (key) return card(key, title, total, inner, summary, extraCls);
  return `<section class="card ${extraCls}">
    <div class="sec-head"><h2>${title}</h2>${total !== '' ? `<span class="sec-total">${total}</span>` : ''}</div>
    ${inner}
  </section>`;
}
const joinSum = parts => parts.filter(Boolean).map(p => `<span>${p}</span>`).join('<span class="dot-sep">·</span>');

/* ---------------- Month view ---------------- */
const addBtn = (action, label, data = '') => `<button type="button" class="add-row" data-action="${action}" ${data}>+ ${label}</button>`;

function welcomeCard() {
  return `<section class="card welcome">
    <h2>Welcome 👋</h2>
    <p>Set up your month in three steps — after that you only add what you spend.</p>
    <ol>
      <li>Add your monthly <b>income</b> (salary, …)</li>
      <li>Add <b>fixed costs</b> — rent, subscriptions, insurance</li>
      <li>Add <b>budgets</b> for things like food or going out</li>
    </ol>
    <div class="btn-row">
      <button type="button" class="btn primary" data-action="add-item" data-kind="income">Add income</button>
      <button type="button" class="btn" data-action="example-data">Try with example data</button>
    </div>
  </section>`;
}

function summaryCard(S) {
  const t = S.t;
  const carry = Model.carryIn(S.m);
  const total = r2(t.left + carry); // what's left including money from earlier months
  const prevLabel = monthLabel(addMonths(S.m, -1), true);
  const segs = [
    ['fixed', t.fixed, 'Fixed costs'],
    ['credits', t.credits + t.wishes, t.wishes ? 'Credits & planned buys' : 'Credits & installments'],
    ['budgets', t.budgets, S.past ? 'Budgets (spent)' : 'Budgets'],
    ['savings', t.savings, 'Savings goals'],
    ['other', t.other, 'Other spending'],
  ];
  const leftLabel = S.past ? 'Left over' : S.current ? 'Left at the end of this month' : 'Expected left over';
  const carryLine = carry
    ? `<div class="carry-line"><span>${carry > 0 ? `Still left from ${esc(prevLabel)}` : `Overspent until ${esc(prevLabel)}`}</span><b class="${carry < 0 ? 'neg' : 'pos'}">${carry > 0 ? '+' : ''}${money(carry)}</b></div>
       <div class="carry-line muted"><span>${S.past ? 'This month' : 'This month alone'}</span><b>${t.left > 0 ? '+' : ''}${money(t.left)}</b></div>`
    : '';
  let hint = '';
  if (!S.past && t.budgetLeft > 0) hint = `You can still spend <b>${money(t.budgetLeft)}</b> from your budgets — that's already included.`;
  if (t.budgetOver > 0) hint += `${hint ? '<br>' : ''}<span class="neg">You are ${money(t.budgetOver)} over budget.</span>`;
  const key = 'month-summary';
  const sum = joinSum([`income ${money(t.income)}`, `out ${money(t.out)}`, !S.past && t.budgetLeft ? `${money(t.budgetLeft)} budget left` : '', t.budgetOver ? `<b class="neg">${money(t.budgetOver)} over budget</b>` : '']);
  const D = segInfo(S, segs);
  const P = Model.payCycle(S.m), offPeriod = P && !(P.from === `${S.m}-01` && P.to === `${S.m}-${pad(daysInMonth(S.m))}`);
  return card(key, Collapsed.has(key) ? esc(leftLabel) : 'Summary', Collapsed.has(key) ? `<b class="${total < 0 ? 'neg' : ''}">${money(total)}</b>` : '', `
    <div class="sum-top">
      <div>
        <div class="label">${leftLabel}</div>
        <div class="big ${total < 0 ? 'neg' : ''}">${money(total)}</div>
      </div>
      <div class="sum-income"><div class="label">Income</div><div class="pos">${money(t.income)}</div></div>
    </div>
    ${carryLine ? `<div class="carry">${carryLine}</div>` : ''}
    ${D.bar}
    <div class="legend">
      ${segs.filter(s => s[1] > 0 || s[0] !== 'savings').map(s => `<button type="button" class="lg-row" data-seg="${s[0]}"><span class="dot c-${s[0]}"></span>${s[2]}<b>${money(s[1])}</b></button>`).join('')}
      ${t.left > 0 ? `<button type="button" class="lg-row" data-seg="left"><span class="dot c-left"></span>Left over this month<b>${money(t.left)}</b></button>` : ''}
    </div>
    <div class="dn-detail" id="dnDetail">${t.income || t.out ? 'Hover or tap a part of the line or a category to see what\'s in it.' : ''}</div>
    ${!S.past && t.planned ? `<div class="legend-note">Budgets: ${money(t.spent)} spent of ${money(t.planned)} planned</div>` : ''}
    ${hint ? `<p class="hint">${hint}</p>` : ''}
    ${offPeriod ? `<p class="hint">The Summary counts the calendar month (${esc(dateLabel(`${S.m}-01`))} – ${esc(dateLabel(`${S.m}-${pad(daysInMonth(S.m))}`))}). The Fixed costs and Credits cards go from payday to payday (${esc(dateLabel(P.from))} – ${esc(dateLabel(P.to))}), so their totals can differ.</p>` : ''}`, sum, 'summary');
}

/* ---------------- Colour line: where this month's money goes ---------------- */
let donutDetails = {};
function segInfo(S, segs) {
  const t = S.t;
  const slices = segs.filter(s => s[1] > 0).map(([k, v, label]) => ({ k, v, label }));
  if (t.left > 0) slices.push({ k: 'left', v: t.left, label: 'Left over this month' });
  const base = Math.max(t.income, t.out, 1);
  const pct = v => (t.income ? `${Math.round((v / t.income) * 100)}% of income` : '');
  // what is inside each slice (shown on hover / tap)
  const list = rows => rows.filter(r => r[1]).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, v]) => `<span>${esc(n)} <b>${money(v)}</b></span>`).join('');
  const groups = groupFixed(S.fixed.filter(r => r.amount), r => r.it, r => r.amount);
  donutDetails = {
    fixed: list(groups.length > 1 ? groups.map(g => [g.name, g.total]) : S.fixed.map(r => [r.it.name, r.amount])),
    credits: list([...S.credits.map(c => [c.c.name, c.amount]), ...S.wishes.map(w => [`${w.w.name} (planned)`, w.amount])]),
    budgets: list(S.budgets.map(b => [`${b.b.emoji || ''} ${b.b.name}`.trim(), S.past ? b.spent : Math.max(b.available, b.spent, 0)])),
    savings: list(S.savings.map(g => [g.g.name, g.amount])),
    other: list(S.other.map(x => [x.name, x.amount])),
    left: `<span>What stays from this month's income</span>`,
  };
  donutDetails.meta = Object.fromEntries(slices.map(s => [s.k, `<b>${esc(s.label)}</b>: ${money(s.v)}${pct(s.v) ? ` · ${pct(s.v)}` : ''}`]));

  const bar = `<div class="stackbar" role="img" aria-label="${esc(slices.map(s => `${s.label} ${money(s.v)}`).join(', '))}">${
    slices.map(s => `<i class="c-${s.k} bseg" data-seg="${s.k}" style="width:${(Math.min(s.v, base) / base) * 100}%" title="${esc(s.label)}: ${esc(money(s.v))}"></i>`).join('')
    || '<i class="c-empty" style="width:100%"></i>'}</div>`;
  return { bar };
}
function showDonut(k) {
  const box = $('#dnDetail');
  if (!box || !donutDetails.meta || !donutDetails.meta[k]) return;
  box.innerHTML = `<div>${donutDetails.meta[k]}</div>${donutDetails[k] ? `<div class="dn-items">${donutDetails[k]}</div>` : ''}`;
  $$('.stackbar .bseg').forEach(s => s.classList.toggle('dim', s.dataset.seg !== k));
  $$('.lg-row').forEach(r => r.classList.toggle('sel', r.dataset.seg === k));
}
function clearDonut() {
  $$('.stackbar .bseg').forEach(s => s.classList.remove('dim'));
  $$('.lg-row').forEach(r => r.classList.remove('sel'));
}

/** "paid Dec 15" / "still to pay · Jan 1" — for the running pay period */
function payStatus(rec, m, paid, overdue = false) {
  const date = Model.payDay(rec, m), pd = Model.plannedDay(rec, m), usual = pd ? `${m}-${pad(pd)}` : null;
  const when = date ? dateLabel(date) : `${monthOnly(m)}, no day set`;
  if (paid) return `✓ paid ${when}${date && usual && date !== usual ? ` (usually ${dateLabel(usual)})` : ''}`;
  if (overdue) return `was due ${when} · tick it once it's taken`;
  return date && date < today() ? `${when} · not ticked yet` : `still to pay · ${when}`;
}
/** m: the month whose payment (and tick) this row is; status: say whether it's paid */
function itemRow(r, kind, m = UI.month, status = false, overdue = false) {
  const it = r.it;
  const subs = [];
  const date = Model.payDay(it, m), pd = Model.plannedDay(it, m), usual = pd ? `${m}-${pad(pd)}` : null;
  const inM = m === UI.month ? 'this month' : `in ${monthOnly(m)}`;
  if (status && !r.skipped) subs.push(payStatus(it, m, r.paid, overdue));
  else if (date && usual && date !== usual) subs.push(`${kind === 'income' ? 'came in' : 'taken'} ${dateLabel(date)} (usually ${dateLabel(usual)})`);
  else if (date) subs.push(`${kind === 'income' ? 'comes' : 'taken'} ${dateLabel(date)}`);
  if ((it.every || 1) > 1) subs.push(EVERY[it.every]);
  if (r.skipped) subs.push(`skipped ${inM}`);
  else if (r.changed) subs.push(`changed ${inM} (normally ${money(Model.baseAmount(it, m))})`);
  if (it.end === m) subs.push('last time');
  const checkLabel = kind === 'income' ? 'received' : 'paid';
  return `<div class="row ${r.paid ? 'is-paid' : ''} ${r.skipped ? 'is-skipped' : ''}">
    <button type="button" class="check ${r.paid ? 'on' : ''}" data-action="toggle-paid" data-id="${it.id}" data-m="${m}" aria-label="Mark ${checkLabel}" title="Mark ${checkLabel}">✓</button>
    <button type="button" class="row-main" data-action="item-month" data-id="${it.id}" data-m="${m}">
      <span class="name">${esc(it.name)}</span>${subs.length ? `<span class="sub">${esc(subs.join(' · '))}</span>` : ''}
    </button>
    <span class="amt ${kind === 'income' ? 'pos' : ''}">${kind === 'income' ? '+' : ''}${money(r.amount)}</span>
  </div>`;
}

function txRow(tx, showBudget = false) {
  const subs = [dateLabel(tx.date)];
  if (tx.date.slice(0, 7) !== tx.month) subs.push(`paid in ${monthLabel(tx.month, true)}`);
  if (showBudget && tx.budgetId) { const b = Store.get('budgets', tx.budgetId); if (b) subs.push(`${b.emoji || ''} ${b.name}`.trim()); }
  if (isRefund(tx)) {
    return `<div class="row">
      <span class="check refund-mark" aria-hidden="true">↩</span>
      <button type="button" class="row-main" data-action="edit-tx" data-id="${tx.id}">
        <span class="name">${esc(tx.name)}</span><span class="sub">${esc(['refund', ...subs].join(' · '))}</span>
      </button>
      <span class="amt pos">+${money(-tx.amount)}</span>
    </div>`;
  }
  const inc = tx.kind === 'income';
  const pending = !inc && tx.cleared === false;
  const back = inc ? 0 : r2(Model.refundsOf(tx.id).reduce((s, t) => s - t.amount, 0));
  if (back) subs.push(back >= tx.amount ? 'refunded' : `${money(back)} refunded`);
  if (tx.refund) subs.push(`${money(tx.refund.amount)} coming back`);
  if (pending) subs.push('not taken from account yet');
  return `<div class="row ${pending ? 'is-pending' : ''}">
    ${inc ? '' : `<button type="button" class="check ${pending ? '' : 'on'}" data-action="toggle-tx-cleared" data-id="${tx.id}" aria-label="Taken from my account" title="${pending ? 'Tick when your bank has taken it' : 'Taken from your account'}">✓</button>`}
    <button type="button" class="row-main" data-action="edit-tx" data-id="${tx.id}">
      <span class="name">${esc(tx.name)}</span><span class="sub">${esc(subs.join(' · '))}</span>
    </button>
    ${tx.refund ? `<button type="button" class="mini" data-action="refund-arrived" data-id="${tx.id}">Arrived?</button>` : ''}
    <span class="amt ${inc ? 'pos' : ''}">${inc ? '+' : ''}${money(tx.amount)}</span>
  </div>`;
}

function carryText(row) {
  if (!row.b.rollover || !row.carry) return '';
  const last = row.custom ? 'last period' : 'last month';
  return row.carry > 0 ? `incl. ${money(row.carry)} from ${last}` : `${money(-row.carry)} less (overspent ${last})`;
}
/** "Oct 25 – Nov 24" for budgets that don't run from the 1st, plus whether that period is over / still to come */
function periodText(row, withStatus = true) {
  if (!row.custom) return '';
  const st = !withStatus ? '' : row.status === 'past' ? ' · over' : row.status === 'future' ? ` · starts ${whenText(daysUntil(row.from))}` : '';
  return `${dateLabel(row.from)} – ${dateLabel(row.to)}${st}`;
}
/** budget rows to show for month S: in the current month, a budget whose running period belongs to the month
    before/after (e.g. payday to payday) shows that running period, with this month's own period as a note */
function liveBudgetRows(S) {
  return S.budgets.map(r => {
    if (!S.current || !r.custom || r.status === 'now') return { row: r, m: S.m };
    const m2 = addMonths(S.m, r.status === 'future' ? -1 : 1);
    const run = Model.summarize(m2).budgets.find(x => x.b.id === r.b.id && x.status === 'now');
    return run ? { row: run, m: m2, other: r, otherM: S.m } : { row: r, m: S.m };
  });
}
function budgetCard(row, S, m = S.m, other = null, otherM = null) {
  const { b, available, spent } = row;
  const left = r2(available - spent);
  const pct = available > 0 ? Math.max(0, Math.min(100, (spent / available) * 100)) : (spent > 0 ? 100 : 0);
  const state = left < 0 ? 'over' : pct >= 85 ? 'warn' : 'ok';
  let perDay = '';
  if (row.status === 'now' && left > 0) {
    const daysLeft = daysBetween(today(), row.to) + 1;
    perDay = ` · ≈ ${money(left / daysLeft)}/day`;
  }
  const carry = carryText(row);
  const per = periodText(row) + (other ? ' · running now' : '');
  // this month's own period (the next one, or the one that just ended), as a small tappable line
  const note = !other ? '' : other.status === 'future'
    ? `Next: ${periodText(other, false)} · ${money(other.available)} planned${other.spent > 0 ? `, ${money(other.spent)} already in it` : ''}`
    : `Last period ${periodText(other, false)}: ${money(other.spent)} of ${money(other.available)}`;
  return `<div class="budget ${row.custom && row.status !== 'now' ? 'off-period' : ''}" data-action="budget-open" data-id="${b.id}" data-m="${m}" role="button" tabindex="0">
    <div class="b-top">
      <span class="name">${esc(b.emoji || '')} ${esc(b.name)}${b.rollover ? ' <span class="tag" title="Unused money carries over">↻</span>' : ''}${per ? `<small class="b-period">${esc(per)}</small>` : ''}</span>
      <span class="amt">${money(spent)} <span class="muted">/ ${money(available)}</span></span>
    </div>
    <div class="bar ${state}"><i style="width:${pct}%"></i></div>
    <div class="b-bottom">
      <span class="${left < 0 ? 'neg' : 'muted'}">${left < 0 ? `${money(-left)} over budget` : row.custom && row.status === 'past' ? `${money(left)} not spent${b.rollover ? ' → added to the next period' : ''}` : `${money(left)} left${perDay}`}${carry ? `<br><small class="muted">${carry}</small>` : ''}</span>
      <button type="button" class="mini" data-action="add-expense" data-budget="${b.id}">+ Add</button>
    </div>
    ${note ? `<button type="button" class="b-next" data-action="budget-open" data-id="${b.id}" data-m="${otherM}">${esc(note)} ›</button>` : ''}
  </div>`;
}

/** Fixed costs / Credits card content, payday to payday. rowFn(row, status) draws one payment.
    Payments of this calendar month outside the period are folded up below. */
function payPeriodBody(S, X, kind, rowFn, bodyFn) {
  if (!X.P) return X.rows.length ? bodyFn(X.rows, S.current) : '';
  if (!X.rows.length && !X.before.length && !X.after.length) return '';
  const { P } = X, t0 = today();
  const real = X.rows.filter(x => !x.r.skipped), paid = real.filter(x => x.r.paid).length;
  const open = r2(real.filter(x => !x.r.paid && (!x.date || x.date >= t0 || x.overdue)).reduce((s, x) => s + x.r.amount, 0));
  const part = (key, list, label) => {
    if (!list.length) return '';
    const id = `${kind}-${key}`, isOpen = UI.parts.has(id), todo = list.filter(x => !x.r.paid && !x.r.skipped).length;
    const a = list[0].at, b = key === 'before' ? addDays(P.from, -1) : `${S.m}-${pad(daysInMonth(S.m))}`;
    const from = key === 'before' ? `${S.m}-01` : a < addDays(P.to, 1) ? a : addDays(P.to, 1);
    return `<button type="button" class="pay-part" data-action="part-toggle" data-part="${id}" aria-expanded="${isOpen}">
        <span>${isOpen ? '▾' : '▸'} ${label}: <b>${esc(dateLabel(from))} – ${esc(dateLabel(b))}</b> · ${list.length} payment${list.length === 1 ? '' : 's'}${S.future ? '' : todo ? `, ${todo} not ticked` : ' ✓'}</span>
        <span>${money(r2(list.reduce((s, x) => s + x.r.amount, 0)))}</span>
      </button>${isOpen ? list.map(x => rowFn(x, false)).join('') : ''}`;
  };
  return `<div class="pay-head"><span>Pay period <b>${esc(dateLabel(P.from))} – ${esc(dateLabel(P.to))}</b></span>${real.length ? `<span>${S.future && !paid ? '' : `${paid} of ${real.length} paid`}${P.isCurrent ? (open ? ` · <b>${money(open)}</b> still to pay` : ' · nothing more to pay') : ''}</span>` : ''}</div>
    ${X.rows.length ? bodyFn(X.rows, P.isCurrent) : `<p class="empty">Nothing to pay in this pay period.</p>`}
    ${part('before', X.before, 'Pay period before')}${part('after', X.after, 'Next pay period')}`;
}

function viewMonth() {
  const S = Model.summarize(UI.month);
  const t = S.t;
  const empty = COLLS.every(k => Store.live(k).length === 0);

  const incomeBody = S.income.map(r => (r.it ? itemRow(r, 'income') : txRow(r.tx))).join('');
  // payday to payday: each row is one payment with its own tick (without a payday: the calendar month)
  const FX = Model.periodRows(S, 'fixed') || { rows: Model.monthRows(S, 'fixed') };
  const CR = Model.periodRows(S, 'credits') || { rows: Model.monthRows(S, 'credit') };
  const total = X => r2(X.rows.reduce((s, x) => s + x.r.amount, 0));
  const fixedRow = (x, status) => itemRow(x.r, 'fixed', x.m, status, x.overdue);
  const fixedBody = payPeriodBody(S, FX, 'fixed', fixedRow, (rows, status) => groupedBody(groupFixed(rows, x => x.rec, x => x.r.amount), x => fixedRow(x, status)));
  // budgets that run e.g. payday to payday: this month shows the period that's running today
  const liveB = liveBudgetRows(S), shownB = liveB.map(x => x.row);
  const budgetBody = S.budgets.length ? `<div class="budgets">${liveB.map(x => budgetCard(x.row, S, x.m, x.other, x.otherM)).join('')}</div>` : '';
  // card totals follow the periods shown (in the current month: the ones running today)
  const bSum = f => r2(shownB.reduce((s, r) => s + f(r), 0));
  const bt = {
    spent: bSum(r => r.spent), planned: bSum(r => r.available),
    left: bSum(r => (r.status === 'past' ? 0 : Math.max(0, r.available - r.spent))), over: bSum(r => Math.max(0, r.spent - Math.max(0, r.available))),
  };
  const creditRow = ({ r: { c, index, amount, paid }, m, date, overdue }, status) => {
    const after = Model.creditRemainingAfter(c, m), when = status ? payStatus(c, m, paid, overdue) : date ? dateLabel(date) : '';
    return `<div class="row ${paid ? 'is-paid' : ''}">
      <button type="button" class="check ${paid ? 'on' : ''}" data-action="toggle-credit-paid" data-id="${c.id}" data-m="${m}" aria-label="Mark paid" title="Mark paid">✓</button>
      <button type="button" class="row-main" data-action="edit-credit" data-id="${c.id}">
        <span class="name">${esc(c.name)}</span>
        <span class="sub sub-wrap">${when ? `${esc(when)} · ` : ''}Payment ${index + 1} of ${c.payments} · ${after > 0 ? `${money(after)} left after this` : 'last payment 🎉'}</span>
      </button>
      <span class="amt">${money(amount)}</span>
    </div>`;
  };
  const creditBody = payPeriodBody(S, CR, 'credits', creditRow, (rows, status) => rows.map(x => creditRow(x, status)).join(''));
  const otherBody = S.other.map(tx => txRow(tx)).join('');
  const manualRow = ({ g, amount, saved, deposits }) => {
    const need = Model.goalNeed(g, S.m);
    const sub = [
      deposits.length ? `you put in ${money(amount)}` : 'nothing put in yet',
      need && need.still > 0 && saved < g.target ? `suggested ${money(need.still)} more this month` : '',
      `${money(saved)} of ${money(g.target)}`,
    ].filter(Boolean).join(' · ');
    return `<div class="row">
      <button type="button" class="row-main" data-action="goal-add" data-id="${g.id}">
        <span class="name">${esc(g.emoji ? g.emoji + ' ' : '')}${esc(g.name)}</span>
        <span class="sub">${sub}</span>
      </button>
      <button type="button" class="mini" data-action="goal-add" data-id="${g.id}">+ Add</button>
      <span class="amt">${money(amount)}</span>
    </div>`;
  };
  const savingsBody = S.savings.map(r => (r.manual ? manualRow(r) : '')).join('') + Model.monthRows(S, 'savings').map(({ r: { g, amount, saved, paid, changed }, m, date, overdue }) => `<div class="row ${paid ? 'is-paid' : ''}">
      <button type="button" class="check ${paid ? 'on' : ''}" data-action="toggle-goal-paid" data-id="${g.id}" data-m="${m}" aria-label="Mark as put aside" title="Mark as put aside">✓</button>
      <button type="button" class="row-main" data-action="${m === UI.month ? 'goal-month' : 'edit-goal'}" data-id="${g.id}">
        <span class="name">${esc(g.emoji ? g.emoji + ' ' : '')}${esc(g.name)}</span>
        <span class="sub sub-wrap">${overdue ? `was due ${date ? esc(dateLabel(date)) : `${esc(monthOnly(m))}, no day set`} · tick it once it's put aside · ` : date ? `${esc(dateLabel(date))} · ` : m === UI.month ? '' : `${esc(monthOnly(m))} · `}${changed ? 'changed this month · ' : ''}${money(saved)} of ${money(g.target)} saved after this</span>
      </button>
      <span class="amt">${money(amount)}</span>
    </div>`).join('');
  const wishBody = S.wishes.map(({ w, amount, index }) => `<div class="row">
      <button type="button" class="row-main" data-action="edit-wish" data-id="${w.id}">
        <span class="name">${esc(w.name)}</span>
        <span class="sub">${Model.wishDay(w, UI.month) ? `${dayDate(UI.month, Model.wishDay(w, UI.month))} · ` : ''}${w.pay === 'split' && w.payments > 1 ? `Planned · payment ${index + 1} of ${w.payments}` : 'Planned purchase'}</span>
      </button>
      ${index === 0 ? `<button type="button" class="mini" data-action="wish-bought" data-id="${w.id}">Bought it</button>` : ''}
      <span class="amt">${money(amount)}</span>
    </div>`).join('');

  /* ---- one-line summaries shown when a card is folded up ---- */
  const todayD = S.current ? new Date().getDate() : S.past ? 99 : 0;
  const nextOpen = rows => rows
    .map(r => ({ r, d: r.it ? Model.dayOf(r.it, S.m) : null }))
    .filter(x => x.r.it && !x.r.paid && !x.r.skipped && (x.d === null || x.d >= todayD))
    .sort((a, b) => (a.d || 99) - (b.d || 99))[0];
  const recurring = rows => rows.filter(r => r.it && !r.skipped);
  const incRec = recurring(S.income), fixRec = recurring(FX.rows.map(x => x.r));
  const nInc = nextOpen(S.income);
  const nFix = FX.rows.filter(x => !x.r.paid && !x.r.skipped && (!x.date || S.future || x.overdue || x.date >= today())).sort((a, b) => ((a.date || '9') < (b.date || '9') ? -1 : 1))[0];
  const incomeSum = joinSum([
    incRec.length ? `${incRec.filter(r => r.paid).length} of ${incRec.length} received` : '',
    nInc ? `next: ${esc(nInc.r.it.name)}${nInc.d ? ` ${esc(dayDate(S.m, nInc.d))}` : ''}` : incRec.length ? '✓ all in' : '',
    S.income.some(r => r.tx) ? `${S.income.filter(r => r.tx).length} one-time` : '',
  ]);
  const groups = groupFixed(FX.rows.map(x => x.r).filter(r => r.amount), r => r.it, r => r.amount);
  const fixedSum = joinSum([
    fixRec.length ? `${fixRec.filter(r => r.paid).length} of ${fixRec.length} paid` : '',
    nFix ? `next: ${esc(nFix.rec.name)}${nFix.date ? ` ${esc(dateLabel(nFix.date))}` : ''}` : fixRec.length ? '✓ all paid' : '',
    groups.length > 1 ? `${esc(groups[0].name)} ${money(groups[0].total)}` : '',
  ]);
  const creditSum = joinSum([
    CR.rows.length ? `${CR.rows.filter(x => x.r.paid).length} of ${CR.rows.length} paid` : `none ${CR.P ? 'in this pay period' : 'this month'}`,
    CR.rows.length ? `${money(r2([...new Map(CR.rows.map(x => [x.rec.id, x])).values()].reduce((s, x) => s + Model.creditRemainingAfter(x.rec, x.m), 0)))} still owed after` : '',
  ]);
  const wishSum = joinSum(S.wishes.map(x => esc(x.w.name)).slice(0, 3));
  const savingsSum = joinSum(S.savings.length ? S.savings.map(x => `${esc(x.g.name)} ${Math.min(100, Math.round((x.saved / x.g.target) * 100))}%`) : ['nothing this month']);
  const worst = [...shownB].sort((a, b) => (b.spent / Math.max(b.available, 1)) - (a.spent / Math.max(a.available, 1)))[0];
  const budgetSum = joinSum(S.budgets.length ? [
    S.past ? `${money(bt.spent)} spent` : `${money(bt.left)} left`,
    bt.over ? `<b class="neg">${money(bt.over)} over</b>` : '',
    worst && !S.past ? `${esc(worst.b.name)} ${Math.max(0, Math.round((worst.spent / Math.max(worst.available, 1)) * 100))}% used` : '',
  ] : ['no budgets yet']);
  const lastOther = S.other[0];
  const otherSum = joinSum([
    S.other.length ? `${S.other.length} entr${S.other.length === 1 ? 'y' : 'ies'}` : 'nothing yet',
    lastOther ? `last: ${esc(lastOther.name)}` : '',
  ]);
  // past months: only show what has entries (empty cards there are just noise)
  const show = body => !S.past || !!body;
  const pastEmpty = S.past && !incomeBody && !fixedBody && !budgetBody && !creditBody && !otherBody && !savingsBody;
  // every card of the Month view; where each one goes is up to you (Layout)
  const cards = {
    summary: summaryCard(S),
    budgets: show(budgetBody) ? section('Budgets', S.past ? money(bt.spent) : `${money(bt.spent)} / ${money(bt.planned)}`, budgetBody, addBtn('add-budget', 'Budget (food, going out…)'), '', 'month-budgets', budgetSum) : '',
    other: show(otherBody) ? section('Other spending', money(t.other), otherBody, addBtn('add-expense', 'Expense', 'data-budget=""') + addBtn('import-csv', 'Import from bank (CSV)'), '', 'month-other', otherSum) : '',
    income: show(incomeBody) ? section('Income', money(t.income), incomeBody, addBtn('add-item', 'Monthly income', 'data-kind="income"') + addBtn('add-income-tx', 'One-time income'), '', 'month-income', incomeSum) : '',
    fixed: show(fixedBody) ? section('Fixed costs', money(total(FX)), fixedBody, addBtn('add-item', 'Fixed cost (rent, subscription…)', 'data-kind="fixed"'), '', 'month-fixed', fixedSum) : '',
    credits: show(creditBody) ? section('Credits & installments', money(total(CR)), creditBody, addBtn('add-credit', 'Credit / installment plan'), '', 'month-credits', creditSum) : '',
    wishes: S.wishes.length || !S.past ? section('Planned purchases', money(t.wishes), wishBody || '<p class="empty">No planned purchases this month.</p>', addBtn('tab', 'Wishlist', 'data-tab="goals"'), '', 'month-wishes', S.wishes.length ? wishSum : 'none this month') : '',
    savings: show(savingsBody) ? section('Savings goals', money(t.savings), savingsBody, addBtn('add-goal', 'Savings goal'), '', 'month-savings', savingsSum) : '',
    calendar: calendarCard(S),
    need: needCard(S),
  };
  const L = Layout.get();
  const mainIds = [...L.top, ...L.c1, ...L.c2, ...L.c3];
  const allKeys = mainIds.map(id => CARD_KEYS[id]);
  const allClosed = allKeys.length && allKeys.every(k => Collapsed.has(k));
  const sideOpen = UI.side;

  const dc = (id, zone) => {
    let html = cards[id];
    if (zone !== 'side' && !html) return '';
    if (!html) html = section(CARD_NAMES[id], '', '<p class="empty">Nothing to show for this month.</p>', '', '', CARD_KEYS[id], 'nothing to show');
    const tools = zone === 'side'
      ? `<button type="button" class="dc-btn dc-grip" title="Drag into your view" aria-label="Drag ${esc(CARD_NAMES[id])}">⠿</button>
         <button type="button" class="dc-btn dc-add" data-action="card-show" data-cid="${id}" title="Put in your view">＋ Add</button>`
      : `<button type="button" class="dc-btn dc-grip" title="Drag to move" aria-label="Drag ${esc(CARD_NAMES[id])}">⠿</button>
         <button type="button" class="dc-btn dc-arr" data-action="card-up" data-cid="${id}" title="Move up" aria-label="Move up">↑</button>
         <button type="button" class="dc-btn dc-arr" data-action="card-down" data-cid="${id}" title="Move down" aria-label="Move down">↓</button>
         <button type="button" class="dc-btn" data-action="card-hide" data-cid="${id}" title="Move to the sidebar" aria-label="Move to the sidebar">⇤</button>`;
    return `<div class="dcard" data-cid="${id}"><div class="dc-tools">${tools}</div>${html}</div>`;
  };
  const zone = name => `<div class="zone zone-${name}" data-zone="${name}">${L[name].map(id => dc(id, name)).join('')}<div class="zone-empty">Drop cards here</div></div>`;

  return `
  <div class="month-layout ${sideOpen ? 'side-open' : ''} ${UI.arrange ? 'arranging' : ''}">
    <aside class="sidebar" aria-label="Sidebar">
      <div class="side-head"><b>Sidebar</b><button type="button" class="icon-btn" data-action="sidebar-toggle" aria-label="Close sidebar">✕</button></div>
      <p class="hint side-hint">Cards you don't need all the time. Open one to look at it or edit it. Drag it into your view or tap <b>＋ Add</b>. To put a card away, drag it here or tap <b>⇤</b> on it.</p>
      ${zone('side')}
      <button type="button" class="link side-reset" data-action="layout-reset">Reset layout</button>
    </aside>
    <div class="side-backdrop" data-action="sidebar-toggle"></div>
    <div class="month-main">
      <div class="month-nav">
        <button type="button" class="icon-btn" data-action="month-prev" aria-label="Previous month">‹</button>
        <div class="month-title">
          <div>${monthLabel(UI.month)}</div>
          ${S.current ? '<small>This month</small>' : `<button type="button" class="link" data-action="month-today">Back to this month</button>`}
        </div>
        <button type="button" class="icon-btn" data-action="month-next" aria-label="Next month">›</button>
      </div>
      ${empty ? welcomeCard() : ''}
      ${S.current && !empty ? `<div class="top-row ${Model.freeToSpend() ? 'has-free' : ''}">${freeTile()}${balanceTile()}${paydayBanner()}</div>` : ''}
      ${!S.current && !empty && UI.month > ym() ? futureFreeRow(UI.month) : ''}
      ${!empty ? `<div class="dash-tools">
        <button type="button" class="btn small" data-action="sidebar-toggle">☰ Sidebar${L.side.length ? ` <span class="pill-count">${L.side.length}</span>` : ''}</button>
        <span class="spacer"></span>
        <button type="button" class="link" data-action="arrange-toggle">${UI.arrange ? '✓ Done' : '↕ Arrange'}</button>
        ${!pastEmpty ? `<button type="button" class="link" data-action="toggle-all" data-keys="${allKeys.join(',')}" data-close="${allClosed ? '0' : '1'}">${allClosed ? '▾ Expand all' : '▸ Collapse all'}</button>` : ''}
      </div>` : ''}
      ${UI.arrange ? '<p class="hint arrange-hint">Drag cards by ⠿ (on a computer), or use ↑ ↓ to move them. ⇤ puts a card in the sidebar.</p>' : ''}
      ${pastEmpty ? `<section class="card empty-month"><h2>Nothing recorded for ${esc(monthLabel(S.m))}</h2><p class="muted">You weren't using the app yet, or nothing was entered for this month.</p><button type="button" class="btn" data-action="month-today">Back to this month</button></section>` : `
      ${zone('top')}
      <div class="mgrid">${zone('c1')}${zone('c2')}${zone('c3')}</div>`}
    </div>
  </div>`;
}

/* ---------------- Plan view ---------------- */
function viewPlan() {
  const cur = ym();
  const sortActive = arr => [...arr].sort((a, b) => (!!(a.end && a.end < cur)) - (!!(b.end && b.end < cur)));
  const itemRowPlan = it => {
    const ended = it.end && it.end < cur, upcoming = it.start > cur;
    const amt = Model.baseAmount(it, upcoming ? it.start : cur);
    const sub = [EVERY[it.every || 1], upcoming ? `starts ${monthLabel(it.start, true)}` : `since ${monthLabel(it.start, true)}`, it.end ? `${ended ? 'ended' : 'until'} ${monthLabel(it.end, true)}` : ''].filter(Boolean).join(' · ');
    return `<div class="row ${ended ? 'is-ended' : ''}">
      <button type="button" class="row-main" data-action="${it.kind ? 'edit-item' : 'edit-budget'}" data-id="${it.id}">
        <span class="name">${esc(it.emoji ? it.emoji + ' ' : '')}${esc(it.name)}</span><span class="sub">${esc(sub)}</span>
      </button>
      <span class="amt ${it.kind === 'income' ? 'pos' : ''}">${money(amt)}</span>
    </div>`;
  };
  const monthlyEq = arr => r2(arr.filter(it => Model.isActive({ ...it, every: 1 }, cur))
    .reduce((s, it) => s + Model.baseAmount(it, cur) / (it.every || 1), 0));
  const income = sortActive(Store.live('items').filter(i => i.kind === 'income'));
  const fixed = sortActive(Store.live('items').filter(i => i.kind === 'fixed'));
  const budgets = sortActive(Store.live('budgets'));
  const credits = [...Store.live('credits')].sort((a, b) => (Model.creditEnd(a) < cur) - (Model.creditEnd(b) < cur));

  const creditRows = credits.map(c => {
    const left = Model.paymentsLeftFrom(c, cur);
    const owed = Model.creditRemainingAfter(c, addMonths(cur, -1));
    const done = left === 0;
    const sub = done ? `Paid off ${monthLabel(Model.creditEnd(c), true)}`
      : `${money(Model.creditPart(c, 0))}/month · ${left} of ${c.payments} payments left · last ${monthLabel(Model.creditEnd(c), true)}`;
    return `<div class="row ${done ? 'is-ended' : ''}">
      <button type="button" class="row-main" data-action="edit-credit" data-id="${c.id}">
        <span class="name">${esc(c.name)}</span><span class="sub">${esc(sub)}</span>
      </button>
      <span class="amt">${done ? '✓' : money(owed)}</span>
    </div>`;
  }).join('');
  const owedTotal = r2(credits.reduce((s, c) => s + Model.creditRemainingAfter(c, addMonths(cur, -1)), 0));
  const planSum = list => { const active = list.filter(i => !(i.end && i.end < cur)).length; return `${active} active${list.length > active ? `, ${list.length - active} ended` : ''}`; };
  const fixedGroups = groupFixed(fixed, it => it, it => (Model.isActive({ ...it, every: 1 }, cur) ? Model.baseAmount(it, cur) / (it.every || 1) : 0));

  return `
  <h1 class="page-title">Plan</h1>
  <p class="muted page-sub">Everything that repeats. Changes here apply from this month on — to change a single month, tap the item in the Month tab.</p>
  <div class="grid">
    <div class="col">
      ${section('Monthly income', `≈ ${money(monthlyEq(income))}/mo`, income.map(itemRowPlan).join(''), addBtn('add-item', 'Income', 'data-kind="income"'), '', 'plan-income', planSum(income))}
      ${section('Fixed costs', `≈ ${money(monthlyEq(fixed))}/mo`,
        groupedBody(fixedGroups, itemRowPlan, v => `≈ ${money(v)}/mo`),
        addBtn('add-item', 'Fixed cost', 'data-kind="fixed"'), '', 'plan-fixed',
        joinSum([planSum(fixed), ...fixedGroups.slice(0, 2).map(g => `${esc(g.name)} ≈ ${money(g.total)}`)]))}
    </div>
    <div class="col">
      ${section('Budgets', `${money(monthlyEq(budgets))}/mo`, budgets.map(itemRowPlan).join(''), addBtn('add-budget', 'Budget'), '', 'plan-budgets', joinSum([planSum(budgets), ...budgets.slice(0, 3).map(b => esc(`${b.emoji || ''} ${b.name}`.trim()))]))}
      ${section('Credits & installments', owedTotal ? `${money(owedTotal)} to pay` : '', creditRows, addBtn('add-credit', 'Credit / installment plan'), '', 'plan-credits',
        joinSum([`${credits.filter(c => Model.paymentsLeftFrom(c, cur) > 0).length} open`, credits.length ? `last payment ${monthLabel(credits.map(Model.creditEnd.bind(Model)).sort().pop(), true)}` : '']))}
    </div>
  </div>`;
}

/* ---------------- Payment calendar (month) ---------------- */
function calendarCard(S) {
  const C = Model.cycleTimeline(S.m);
  const T = Model.timeline(S.m);
  if (!C.ev.length) return '';
  const m = S.m, t0 = today();
  const kindLabel = e => ({ income: 'Income', fixed: e.group || 'Fixed cost', credit: 'Credit', savings: 'Savings goal', wish: 'Planned purchase' }[e.kind] || '');
  const dated = C.ev.filter(e => e.day);
  const isPast = e => e.kind !== 'wish' && (e.date < t0 || (e.date === t0 && (e.paid || e.actual)));
  const coming = dated.filter(e => !isPast(e)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount));
  const done = dated.filter(isPast).sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : a.amount - b.amount));
  const nextIncomeAfter = date => coming.find(e => e.amount > 0 && e.date > date);
  let info = '';
  if (!C.known && dated.length && !S.past) {
    info = `<form id="calStartForm" class="cal-start" data-m="${ym()}">
      <label for="calStartIn">To see what you'll have each day, enter what was on your account on <b>${esc(dayDate(ym(), 1))}</b> (before rent etc. was taken):</label>
      <div class="cal-start-row"><input id="calStartIn" name="amount" inputmode="decimal" placeholder="0.00" autocomplete="off"><button type="submit" class="btn small primary">Save</button></div>
    </form>`;
  } else if (!S.past && C.low !== null && dated.length) {
    // in the running period: also what it would be without spending the rest of the budgets
    const save = C.now !== null && C.saveLow !== null && C.saveLow - C.low > 0.005;
    const saveLine = `<div class="low-line"><span>If you spend <b>no more</b> of it</span><span><b class="${C.saveLow < 0 ? 'neg' : 'pos'}">${money(C.saveLow)}</b> on ${esc(dateLabel(C.saveDate))}</span></div>`;
    if (C.low < 0) {
      const nx = nextIncomeAfter(C.lowDate);
      info = `<div class="cal-alert bad">⚠ Tight around <b>${esc(dateLabel(C.lowDate))}</b>: you'd be at <b>${money(C.low)}</b>${nx ? ` until ${esc(nx.name)} comes in on ${esc(dateLabel(nx.date))}` : ''}${save ? ', if you spend all your budget money' : ''}.${save ? saveLine : ''}</div>`;
    } else if (save) {
      info = `<div class="cal-alert">Lowest point from today:
        <div class="low-line"><span>If you spend <b>all</b> your budget money</span><span><b>${money(C.low)}</b> on ${esc(dateLabel(C.lowDate))}</span></div>${saveLine}</div>`;
    } else {
      info = `<div class="cal-alert">Lowest point${C.now !== null ? ' from today' : ''}: <b>${money(C.low)}</b> on ${esc(dateLabel(C.lowDate))}.</div>`;
    }
  }
  if (C.known && C.now !== null) info += `<div class="cal-alert">Right now you should have about <b>${money(C.now)}</b> — compare it with your bank account.</div>`;
  const row = e => `<button type="button" class="cal-row ${isPast(e) ? 'is-past' : ''}" data-action="${e.tm === UI.month ? e.action : ({ 'goal-month': 'edit-goal' }[e.action] || e.action)}" data-id="${e.id}" data-m="${e.tm}">
      <span class="cal-day"><b>${+e.date.slice(8)}</b><small>${esc(monthOnly(e.m))}</small></span>
      <span class="row-main"><span class="name">${esc(e.name)}${e.paid ? ' <span class="muted">✓</span>' : ''}</span><span class="sub">${esc(kindLabel(e))}${e.overdue ? ` · was due ${esc(dateLabel(e.due))}, not ticked` : ''}${Model.timeline(e.m).known ? ` · then ${money(e.balance)}` : ''}</span></span>
      <span class="amt ${e.amount > 0 ? 'pos' : ''}">${e.amount > 0 ? '+' : '−'}${money(Math.abs(e.amount))}</span>
    </button>`;
  const rows = (coming.length ? `<div class="cal-sub">Coming up</div>${coming.map(row).join('')}` : `<p class="empty">✓ Nothing more until ${esc(dateLabel(addDays(C.to, 1)))}.</p>`)
    + (done.length ? `<div class="cal-sub done">Already happened</div>${done.map(row).join('')}` : '');
  const undated = T.undated.filter(e => e.kind !== 'wish');
  const upcoming = coming[0];
  const calSum = joinSum([
    upcoming ? `next: ${esc(upcoming.name)} ${upcoming.amount > 0 ? '+' : '−'}${money(Math.abs(upcoming.amount))} on ${esc(dateLabel(upcoming.date))}` : dated.length ? 'nothing more this period' : 'no days set yet',
    C.known && !S.past && C.low !== null ? (C.low < 0 ? `<b class="neg">tight: ${money(C.low)} on ${esc(dateLabel(C.lowDate))}</b>` : `lowest ${money(C.low)}${C.now !== null && C.saveLow - C.low > 0.005 ? ` (${money(C.saveLow)} without more budget spending)` : ''}`) : '',
  ]);
  return card('month-calendar', 'Payment calendar', `${esc(dateLabel(C.from))} – ${esc(dateLabel(C.to))}`, `
    ${C.P ? `<p class="muted small cal-period">From payday to payday${C.start !== null ? ` · started with ${money(C.start)}` : ''}</p>` : ''}
    ${info}
    ${dated.length ? `<div class="cal-list">${rows}</div>` : '<p class="empty">Set the day your money comes in and the day each cost is taken, and you\'ll see here when money comes and goes — and whether it gets tight before payday.</p>'}
    ${undated.length ? `<p class="hint">No day set yet: ${undated.map(e => `<a href="#" data-action="${e.action}" data-id="${e.id}">${esc(e.name)}</a>`).join(', ')} — tap one to set its day.</p>` : ''}
    ${dated.length && C.known ? `<p class="hint">"then" = what you'd have after that day, including your everyday spending${C.budgetLeft ? ` and the budget money still planned, spread over the remaining days` : ''}.</p>` : ''}`, calSum);
}

/* ---------------- Banner: still to pay until payday (top of this month) ---------------- */
function daysUntil(date) {
  const [y, m, d] = date.split('-').map(Number), n = new Date();
  return Math.round((new Date(y, m - 1, d) - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 864e5);
}
const whenText = n => (n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);

function paydayBanner() {
  const P = Model.payCycle(ym());
  if (!P || !P.isCurrent) return '';
  const t = today();
  const still = Model.billsStillToPay(P.to);
  const total = r2(still.reduce((s, b) => s + b.amount, 0));
  const T = Model.timeline(ym());
  const payIn = daysUntil(P.nextPay);
  const payText = `${esc(dateLabel(P.nextPay))}, ${whenText(payIn)}`;
  let cls = 'ok', money2 = '';
  if (T.known && T.now !== null) {
    const free = r2(T.now - total);
    if (free < 0) { cls = 'bad'; money2 = `You have about ${money(T.now)} — that's <b class="short">${money(-free)} too little</b>.`; }
    else money2 = `You have about ${money(T.now)} — <b>${money(free)}</b> left after these bills.`;
  }
  if (!still.length) {
    if (T.known && T.now !== null) money2 = T.now >= 0 ? `You have about <b>${money(T.now)}</b> left for everything else until then.` : `But your account is at about <b class="short">${money(T.now)}</b> until then.`;
    return `<button type="button" class="pay-banner ${cls === 'bad' ? 'bad' : 'done'}" data-action="scroll-need">
      <span class="pb-main"><span class="pb-label">Until payday (${payText})</span><span class="pb-big">✓ All bills paid</span></span>
      ${money2 ? `<span class="pb-sub">${money2}</span>` : ''}
    </button>`;
  }
  const dated = still.filter(b => b.date), undated = still.filter(b => !b.date);
  const next = dated[0];
  const nextText = next ? `Next: <b>${esc(next.name)}</b> ${money(next.amount)} ${next.overdue ? `was due ${esc(dateLabel(next.due))}, not ticked yet` : `on ${esc(dateLabel(next.date))} (${whenText(daysUntil(next.date))})`}` : '';
  const undatedText = undated.length ? `Not ticked yet (no day set): ${undated.map(b => esc(b.name)).join(', ')}` : '';
  return `<button type="button" class="pay-banner ${cls}" data-action="scroll-need">
    <span class="pb-main">
      <span class="pb-label">Still to pay until payday (${payText})</span>
      <span class="pb-big">${money(total)} <small>${still.length} bill${still.length === 1 ? '' : 's'}</small></span>
    </span>
    <span class="pb-sub">${[nextText, undatedText, money2].filter(Boolean).join('<br>')}</span>
  </button>`;
}

/* ---------------- Needed until payday (month) ---------------- */
function needCard(S) {
  const P = Model.payCycle(S.m);
  if (!P) {
    if (!S.income.some(r => r.it)) return '';
    return section('Needed until payday', '', `<p class="empty">Set the day your salary comes in (tap it under Income → "First comes in on") and the day your bills are taken. The app then shows how much has to be on your account so every bill can be paid before the next salary arrives.</p>`, '', '', 'month-need', 'set the day your salary comes in');
  }
  const t = today();
  const keep = r2(P.total + P.spend);
  const payName = P.pay ? P.pay.it.name : 'salary';
  const still = P.isCurrent ? Model.billsStillToPay(P.to) : [];
  const stillTotal = r2(still.reduce((s, b) => s + b.amount, 0));
  let status = '';
  if (P.isCurrent) {
    const T = Model.timeline(ym());
    if (T.known && T.now !== null) {
      const free = r2(T.now - stillTotal);
      if (!still.length) status = T.now >= 0
        ? `<div class="cal-alert">✓ All bills before ${esc(dateLabel(P.nextPay))} are paid. About <b>${money(T.now)}</b> is left for everything else until then.</div>`
        : `<div class="cal-alert bad">✓ All bills before ${esc(dateLabel(P.nextPay))} are paid, but your account is at about <b>${money(T.now)}</b> until your ${esc(payName)} comes.</div>`;
      else status = free >= 0
        ? `<div class="cal-alert">Still to pay before ${esc(dateLabel(P.nextPay))}: <b>${money(stillTotal)}</b>. You have about ${money(T.now)} now, so <b>${money(free)}</b> is left for everything else until then.</div>`
        : `<div class="cal-alert bad">⚠ Still to pay before ${esc(dateLabel(P.nextPay))}: <b>${money(stillTotal)}</b>, but you only have about ${money(T.now)}. You're <b>${money(-free)}</b> short — move money over or plan a bill later.</div>`;
    } else {
      status = `<div class="cal-alert">Still to pay before ${esc(dateLabel(P.nextPay))}: <b>${money(stillTotal)}</b>${still.length ? ` (${still.length} bill${still.length === 1 ? '' : 's'})` : ''}.</div>`;
    }
  }
  const billRow = (b, past) => {
    // data-m: the month the payment (and its tick) belongs to
    const act = b.tm === UI.month ? b.action : ({ 'goal-month': 'edit-goal' }[b.action] || b.action);
    return `<button type="button" class="cal-row ${past ? 'is-past' : ''}" data-action="${act}" data-id="${b.id}" data-m="${b.tm}">
      <span class="cal-day">${b.day ? `<b>${+b.date.slice(8)}</b>` : '<b>–</b>'}<small>${esc(monthOnly(b.m))}</small></span>
      <span class="row-main"><span class="name">${esc(b.name)}${b.paid ? ' <span class="muted">✓</span>' : ''}</span><span class="sub">${esc({ fixed: b.group || 'Fixed cost', credit: 'Credit', savings: 'Savings goal' }[b.kind] || '')}${b.overdue ? ` · was due ${esc(dateLabel(b.due))}, not ticked` : b.day ? '' : b.paid ? ' · no day set' : ' · no day set — tick it once paid'}</span></span>
      <span class="amt">${money(b.amount)}</span>
    </button>`;
  };
  // still to pay first, then what's already paid
  const bkey = b => `${b.id}|${b.tm}`;
  const stillKeys = new Set(still.map(bkey));
  const future = P.from > t, open = P.isCurrent ? still : future ? P.bills : [];
  const paid = P.isCurrent ? P.bills.filter(b => !stillKeys.has(bkey(b))).sort((a, b) => (a.date > b.date ? -1 : 1)) : future ? [] : P.bills;
  const rows = (open.length ? `<div class="cal-sub">Still to pay</div>${open.map(b => billRow(b, false)).join('')}` : P.isCurrent ? `<p class="empty">✓ Everything until ${esc(dateLabel(P.nextPay))} is paid.</p>` : '')
    + (paid.length ? `<div class="cal-sub done">Paid</div>${paid.map(b => billRow(b, true)).join('')}` : '');
  const needSum = joinSum([
    `bills ${money(P.total)}`,
    `keep ${money(keep)} after payday`,
    P.isCurrent ? (still.length ? `<b>${money(stillTotal)} still to pay</b>` : '✓ all paid') : '',
  ]);
  return card('month-need', 'Needed until payday', `${esc(dateLabel(P.from))} – ${esc(dateLabel(P.to))}`, `
    <p class="muted small" style="margin:4px 0 8px">${P.pay ? `Your ${esc(payName)} comes on ${esc(dateLabel(P.from))}; the next one on ${esc(dateLabel(P.nextPay))}.` : `Your next ${esc(payName)} comes on ${esc(dateLabel(P.nextPay))}.`} These bills are taken in between, so the money for them has to be on your account:</p>
    <div class="carry">
      <div class="carry-line"><span>Bills in this period</span><b>${money(P.total)}</b></div>
      <div class="carry-line muted"><span>Everyday spending (your budgets)</span><b>≈ ${money(P.spend)}</b></div>
      <div class="carry-line need-total"><span>Keep at least this after payday</span><b>${money(keep)}</b></div>
    </div>
    ${status}
    ${rows ? `<div class="cal-list">${rows}</div>` : '<p class="empty">No bills in this period.</p>'}`, needSum, '', 'id="needCard"');
}

/* ---------------- Goals view (savings goals + wishlist) ---------------- */
/* Goals have exact dates. Money is put aside once a month on the goal's day (or at the start of the month
   when no day is set), so a date tells us which monthly amounts still count:
   - start date: the first month whose saving day is on/after it
   - target date: the last month whose saving day is on/before it */
const fullDate = d => {
  const [y, mo, da] = d.split('-').map(Number);
  return new Date(y, mo - 1, da).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
};
/** the date to reach the goal by (old goals stored only a month = end of that month) */
function goalDeadlineDate(g) {
  if (isDate(g.deadline)) return g.deadline;
  if (isMonth(g.deadline)) return `${g.deadline}-${pad(daysInMonth(g.deadline))}`;
  return null;
}
function goalSaveDay(day, m) { return day ? Math.min(day, daysInMonth(m)) : 1; }
/** first month that gets a contribution when saving starts on `date` */
function goalFirstMonth(date, day) {
  const m = date.slice(0, 7);
  if (!day) return m; // no fixed day: this month still counts
  return goalSaveDay(day, m) >= +date.slice(8) ? m : addMonths(m, 1);
}
/** last month whose contribution comes in time for `date` */
function goalLastMonth(date, day) {
  const m = date.slice(0, 7);
  return goalSaveDay(day, m) <= +date.slice(8) ? m : addMonths(m, -1);
}
/** "add it myself" goals: how far along, and whether you're keeping up with the date */
function goalManualStatus(g) {
  const cur = ym(), t0 = today();
  const saved = r2((g.initial || 0) + (g.deposits || []).reduce((s, d) => s + (d.date <= t0 ? d.amount : 0), 0));
  if (g.done) return { saved, text: 'Finished.' };
  if (saved >= g.target) return { saved, text: '🎉 Reached!' };
  const togo = r2(g.target - saved);
  const dl = goalDeadlineDate(g);
  if (!dl) return { saved, text: `You add money whenever you like · ${money(togo)} to go.` };
  if (dl < t0) return { saved, text: `Not reached by ${fullDate(dl)} — ${money(togo)} still missing.`, bad: true };
  // where you should be at the start of this month if you saved evenly each month since the start
  // (this month isn't over yet, so it only shows as a suggestion)
  const sm = (g.startDate || `${g.start}-01`).slice(0, 7), dm = dl.slice(0, 7);
  const total = monthDiff(sm, dm) + 1, done = Math.min(total, Math.max(0, monthDiff(sm, cur)));
  const expected = r2((g.initial || 0) + (g.target - (g.initial || 0)) * done / total);
  const before = Model.goalSavedBy(g, addMonths(cur, -1));
  const need = Model.goalNeed(g, cur);
  const pace = need ? `about ${money(need.perMonth)}/month until ${fullDate(dl)}` : '';
  const month = need && need.still > 0 ? ` Still ${money(need.still)} for ${monthLabel(cur)}.` : need ? ` ✓ ${monthLabel(cur)} done.` : '';
  const behind = r2(expected - before);
  if (behind > 0.5) return { saved, text: `${money(behind)} behind — ${pace} gets you there (${money(togo)} to go).${month}`, bad: true };
  return { saved, text: `✓ On track · ${money(togo)} to go, ${pace}.${month}` };
}
function goalStatus(g) {
  if (g.mode === 'manual') return goalManualStatus(g);
  const cur = ym();
  const saved = Model.goalSavedBy(g, cur);
  const plan = Model.goalPlan(g);
  if (g.done) return { saved, text: 'Finished — no more saving planned.' };
  if (saved >= g.target) return { saved, text: '🎉 Reached!' };
  if (!plan.reach) return { saved, text: 'Set a monthly amount to reach it.', bad: true };
  const reachText = g.day ? `on ${fullDate(`${plan.reach}-${pad(goalSaveDay(g.day, plan.reach))}`)}` : `in ${monthLabel(plan.reach)}`;
  let text = `${money(g.monthly)}/month · reached ${reachText}`;
  let bad = false;
  const dl = goalDeadlineDate(g);
  if (dl && plan.reach > goalLastMonth(dl, g.day)) {
    const last = goalLastMonth(dl, g.day);
    const monthsLeft = monthDiff(cur, last); // saving months after this one
    text += monthsLeft > 0
      ? ` — too late for ${fullDate(dl)}. You'd need ${money(Math.ceil(((g.target - saved) / monthsLeft) * 100) / 100)}/month from next month.`
      : ` — not reached by ${fullDate(dl)}.`;
    bad = true;
  }
  return { saved, text, bad };
}

const lastDeposit = g => [...(g.deposits || [])].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
function goalCard(g) {
  const st = goalStatus(g);
  const pct = g.target > 0 ? Math.min(100, (st.saved / g.target) * 100) : 0;
  return `<div class="goal ${g.done ? 'is-ended' : ''}" data-action="edit-goal" data-id="${g.id}" role="button" tabindex="0">
    <div class="b-top">
      <span class="name">${esc(g.emoji ? g.emoji + ' ' : '')}${esc(g.name)}</span>
      <span class="amt">${money(st.saved)} <span class="muted">/ ${money(g.target)}</span></span>
    </div>
    <div class="bar ok"><i style="width:${pct}%"></i></div>
    <div class="sub-wrap ${st.bad ? 'neg' : 'muted'}">${esc(st.text)}${goalDeadlineDate(g) && !st.bad && !g.done && g.mode !== 'manual' ? ` <span class="muted">(goal: ${esc(fullDate(goalDeadlineDate(g)))})</span>` : ''}</div>
    ${g.mode === 'manual' && !g.done ? `<div class="btn-row" style="margin-top:8px"><button type="button" class="btn small primary" data-action="goal-add" data-id="${g.id}">+ Add money</button>${(g.deposits || []).length ? `<span class="muted small">last: ${money(lastDeposit(g).amount)} on ${esc(dateLabel(lastDeposit(g).date))}</span>` : ''}</div>` : ''}
  </div>`;
}

/** plan wish w for month m (null = not decided); an exact date moves along (same day, never before today) */
function setWishMonth(w, m) {
  if (!m) { w.month = null; w.date = null; return; }
  const d = isDate(w.date) ? +w.date.slice(8) : 0;
  let date = d ? `${m}-${pad(Math.min(d, daysInMonth(m)))}` : null;
  if (date && date < today()) date = today();
  w.month = m; w.date = date;
}
const wishWhen = (w, short) => (isDate(w.date) && w.month ? (short ? dateLabel(w.date) : fullDate(w.date)) : monthLabel(w.month, short));

function wishPriceText(w) {
  return w.pay === 'split' && w.payments > 1
    ? `${money(w.price)} · ${w.payments} × ${money(Model.creditPart({ total: w.price, payments: w.payments }, 0))}`
    : money(w.price);
}

function wishCard(w, series) {
  const cur = ym();
  const base = Model.seriesWithout(w, series);
  const months = series.months;
  const best = Model.wishBest(w, base, months);
  const planned = Model.wishPlanned(w);
  const fit = planned ? Model.wishFit(w, w.month, base, months) : null;
  let status, cls = '';
  if (planned && fit) {
    if (fit.ok) { cls = 'ok'; status = `✓ Planned for ${wishWhen(w)} — it fits. Lowest point afterwards: ${money(fit.worst)} in ${monthLabel(fit.worstM, true)}.`; }
    else { cls = 'bad'; status = `⚠ Planned for ${wishWhen(w)} — doesn't fit: you'd go down to ${money(fit.worst)} in ${monthLabel(fit.worstM, true)}.${best ? ` It fits from ${monthLabel(best)}.` : ''}`; }
  } else if (best) {
    cls = 'ok';
    status = `${w.month && w.month < cur ? `Was planned for ${monthLabel(w.month, true)}. ` : ''}${best === cur ? 'Fits this month already.' : `Fits best from ${monthLabel(best)}.`}`;
  } else {
    cls = 'bad';
    status = `Doesn't fit in the next 2 years with your current plan.`;
  }
  const btns = [];
  if (planned) {
    if (w.month === cur) btns.push(`<button type="button" class="btn small" data-action="wish-bought" data-id="${w.id}">Bought it</button>`);
    btns.push(`<button type="button" class="btn small" data-action="wish-plan" data-id="${w.id}" data-m="">Not decided</button>`);
    if (!fit.ok && best) btns.push(`<button type="button" class="btn small primary" data-action="wish-plan" data-id="${w.id}" data-m="${best}">Move to ${esc(monthLabel(best, true))}</button>`);
  } else {
    if (best) btns.push(`<button type="button" class="btn small primary" data-action="wish-plan" data-id="${w.id}" data-m="${best}">Plan for ${esc(monthLabel(best, true))}</button>`);
    btns.push(`<button type="button" class="btn small" data-action="wish-bought" data-id="${w.id}">Bought it</button>`);
  }
  return `<div class="wish">
    <div class="wish-head" data-action="edit-wish" data-id="${w.id}" role="button" tabindex="0">
      <span class="name">${esc(w.name)}</span><span class="amt">${wishPriceText(w)}</span>
    </div>
    <div class="wish-status ${cls}">${esc(status)}</div>
    <div class="btn-row">${btns.join('')}<button type="button" class="btn small" data-action="edit-wish" data-id="${w.id}">${planned ? 'Change date…' : 'Choose month or day…'}</button></div>
  </div>`;
}

function viewGoals() {
  const goals = Store.live('goals');
  const active = goals.filter(g => !g.done), done = goals.filter(g => g.done);
  const wishes = Store.live('wishes');
  const series = Model.balanceSeries(24);
  const s = Store.data.settings;
  const totalSaved = r2(goals.reduce((sum, g) => sum + Model.goalSavedBy(g, ym()), 0));
  const sortedWishes = [...wishes].sort((a, b) => (Model.wishPlanned(b) - Model.wishPlanned(a)) || ((a.date || a.month || '9') < (b.date || b.month || '9') ? -1 : 1));
  return `
  <h1 class="page-title">Goals</h1>
  <p class="muted page-sub">Save up for something, or check if something you're thinking of buying fits into your plan — and when.</p>
  <div class="grid">
    <div class="col">
      ${section('Thinking of buying', '', `
        <form id="cushionForm" class="cushion">
          <label for="cushionIn">Always keep at least</label>
          <input id="cushionIn" name="cushion" inputmode="decimal" value="${s.cushion || 0}" autocomplete="off">
          <button type="submit" class="btn small">Set</button>
        </form>
        ${!series.hasBalance ? `<p class="hint">Tip: enter the money you already have in <a href="#" data-action="tab" data-tab="settings">Settings → Leftover money &amp; savings</a>. Until then only money left over since you started using the app is counted.</p>` : ''}
        ${sortedWishes.length ? `<div class="wishes">${sortedWishes.map(w => wishCard(w, series)).join('')}</div>` : '<p class="empty">Add something you\'re thinking about buying — the app shows if and when it fits.</p>'}`,
        addBtn('add-wish', 'Something I want to buy'), '', 'goals-wishes',
        joinSum(sortedWishes.length ? sortedWishes.slice(0, 3).map(w => {
          const best = Model.wishBest(w, Model.seriesWithout(w, series), series.months);
          return `${esc(w.name)} ${Model.wishPlanned(w) ? `→ ${esc(wishWhen(w, true))}` : best ? `fits ${esc(monthLabel(best, true))}` : `<span class="neg">doesn't fit</span>`}`;
        }) : ['nothing on your list']))}
    </div>
    <div class="col">
      ${section('Savings goals', goals.length ? `${money(totalSaved)} saved` : '', active.length ? `<div class="goals">${active.map(goalCard).join('')}</div>` : '<p class="empty">E.g. "Holiday €1,200 by July" — the app works out how much to put aside each month.</p>', addBtn('add-goal', 'Savings goal'), '', 'goals-goals',
        joinSum(active.length ? active.map(g => `${esc(g.name)} ${Math.min(100, Math.round((Model.goalSavedBy(g, ym()) / g.target) * 100))}%`) : ['no goals yet']))}
      ${done.length ? section('Finished goals', '', `<div class="goals">${done.map(goalCard).join('')}</div>`, '', '', 'goals-done', joinSum(done.map(g => esc(g.name)))) : ''}
    </div>
  </div>`;
}

const EMOJI_CHIPS = (list, form) => {
  $$('.chip', form).forEach(c => (c.onclick = () => { form.elements.emoji.value = c.dataset.emoji; }));
  return list;
};

function goalModal(src) {
  const isNew = !src.id;
  const cur = ym();
  const g = isNew
    ? { id: uid(), name: '', emoji: '', target: '', initial: 0, start: cur, deadline: '', monthly: '', put: {}, paid: {}, done: false, ...(src.prefill || {}) }
    : structuredClone(src);
  const body = `
    <div class="two emoji-row">
      <label class="field"><span>Icon</span><input name="emoji" value="${esc(g.emoji)}" maxlength="8" placeholder="🏖️"></label>
      <label class="field"><span>Saving for</span><input name="name" value="${esc(g.name)}" placeholder="e.g. Holiday, emergency fund" required></label>
    </div>
    <div class="chips">${['🏖️', '🚗', '💻', '🏠', '🎓', '💍', '🛟', '🎁', '📱', '🚲'].map(e => `<button type="button" class="chip" data-emoji="${e}">${e}</button>`).join('')}</div>
    <div class="two">
      <label class="field"><span>Target amount</span><input name="target" inputmode="decimal" value="${g.target}" placeholder="0.00"></label>
      <label class="field"><span>Already saved</span><input name="initial" inputmode="decimal" value="${g.initial || 0}"></label>
    </div>
    <fieldset class="field"><legend>How do you save?</legend>
      ${segRadio('mode', [['auto', 'Same amount every month'], ['manual', 'I add money myself']], g.mode === 'manual' ? 'manual' : 'auto')}
    </fieldset>
    ${repeatField('startDate', g.mode === 'manual' ? 'Start saving on' : 'First put aside on', g.start, isNew ? newDay(cur) : g.day, {
      value: isNew ? today() : g.mode !== 'manual' && g.day ? firstDate(g.start, g.day) : g.startDate || `${g.start}-01`,
      noDay: 'No fixed day — it counts once I tick it' })}
    <label class="field"><span>Reach it by (optional)</span><input type="date" name="deadline" value="${goalDeadlineDate(g) || ''}"></label>
    <label class="field auto-only"><span>Put aside per month</span><input name="monthly" inputmode="decimal" value="${g.monthly}" placeholder="from the date"></label>
    <p class="hint preview"></p>
    <p class="form-error"></p>`;
  openModal(isNew ? 'New savings goal' : 'Edit savings goal', body, {
    submitLabel: isNew ? 'Add' : 'Save',
    extraButtons: isNew ? '' : `<button type="button" class="btn danger" data-m="delete">Delete</button><button type="button" class="btn" data-m="done">${g.done ? 'Continue' : 'Finish'}</button>`,
    onMount(form) {
      const el = form.elements;
      EMOJI_CHIPS(null, form);
      if (isNew) setTimeout(() => el.name.focus(), 50);
      let manual = !isNew && !g.deadline;
      const recalc = fromMonthly => {
        if (fromMonthly) manual = true;
        const target = parseAmount(el.target.value), initial = parseAmount(el.initial.value) || 0;
        const manualMode = form.querySelector('input[name=mode]:checked').value === 'manual';
        $('.rf-label', form).textContent = manualMode ? 'Start saving on' : 'First put aside on';
        $('.rf-noday', form).hidden = manualMode;
        if (manualMode) $('.rf-hint', form).textContent = '';
        else repeatHint(form, 'startDate', 1);
        const day = manualMode ? null : readRepeat(form, 'startDate')?.day || null;
        const sd = el.startDate.value, dl = el.deadline.value;
        const first = isDate(sd) ? goalFirstMonth(sd, day) : null;
        const last = isDate(dl) ? goalLastMonth(dl, day) : null;
        const n = first && last ? monthDiff(first, last) + 1 : 0; // how many monthly amounts fit between the dates
        if (!fromMonthly && !manual && target > 0 && n > 0) {
          el.monthly.value = Math.max(0, Math.ceil(((target - initial) / n) * 100) / 100);
        }
        const monthly = parseAmount(el.monthly.value);
        const p = $('.preview', form);
        $('.auto-only', form).hidden = manualMode;
        if (manualMode) {
          // no fixed amount: show the pace needed to make the date
          const sm = isDate(sd) ? sd.slice(0, 7) : cur, saved = Model.goalSavedBy({ ...g, mode: 'manual', initial }, addMonths(cur, -1));
          const fromM = sm > cur ? sm : cur;
          const n2 = isDate(dl) ? monthDiff(fromM, dl.slice(0, 7)) + 1 : 0;
          p.textContent = !(target > 0) ? '' : saved >= target ? 'Already reached!'
            : isDate(dl) ? (n2 > 0 ? `Nothing is taken automatically. To reach it by ${fullDate(dl)} you'd put in about ${money(Math.ceil(((target - saved) / n2) * 100) / 100)}/month (${n2} month${n2 === 1 ? '' : 's'}) — add money whenever and however much you like.` : 'The "reach it by" date is already over.')
              : 'Nothing is taken automatically — add money whenever you like. Set a "reach it by" date to see how much per month that takes.';
          return;
        }
        if (target > 0 && first) {
          const plan = Model.goalPlan({ ...g, mode: 'auto', target, initial, start: first, day, monthly: monthly || 0, put: g.put || {} });
          const when = m => (day ? fullDate(`${m}-${pad(goalSaveDay(day, m))}`) : monthLabel(m));
          p.textContent = initial >= target ? 'Already reached!'
            : isDate(dl) && n <= 0 ? 'The "reach it by" date is too close — no monthly amount fits in before it.'
              : plan.reach
                ? `${money(monthly)}/month${n > 0 ? ` × ${n}` : ''}, first ${when(first)} → reached ${day ? 'on' : 'in'} ${when(plan.reach)}${isDate(dl) && plan.reach > last ? ` — that's after ${fullDate(dl)}` : ''}.`
                : 'Enter how much to put aside per month (or a date to work it out).';
        } else p.textContent = '';
      };
      el.monthly.addEventListener('input', () => recalc(true));
      ['target', 'initial', 'startDate'].forEach(n => el[n].addEventListener('input', () => recalc(false)));
      el.startDateNoDay.addEventListener('change', () => recalc(false));
      form.querySelectorAll('input[name=mode]').forEach(r => r.addEventListener('change', () => recalc(false)));
      el.deadline.addEventListener('input', () => { manual = false; recalc(false); });
      recalc(false);
      $('[data-m=delete]', form)?.addEventListener('click', () => {
        if (confirm(`Delete goal "${g.name}"?`)) { Store.del('goals', g.id); closeModal(); toast('Deleted'); }
      });
      $('[data-m=done]', form)?.addEventListener('click', () => {
        edit('goals', g.id, r => { r.done = !r.done; });
        closeModal(); toast(g.done ? 'Saving continues' : 'Goal finished — no more saving planned');
      });
    },
    onSubmit(fd, form) {
      const target = parseAmount(fd.target), initial = parseAmount(fd.initial) || 0, monthly = parseAmount(fd.monthly) || 0;
      if (!fd.name.trim()) return formError(form, 'Please enter what you are saving for.');
      if (!(target > 0)) return formError(form, 'Please enter a target amount.');
      if (!isDate(fd.startDate)) return formError(form, 'Please choose the date you start saving.');
      if (fd.deadline && (!isDate(fd.deadline) || fd.deadline < fd.startDate)) return formError(form, 'The "reach it by" date is before the start.');
      const manualMode = fd.mode === 'manual';
      if (!manualMode && monthly <= 0 && initial < target) return formError(form, 'Please enter how much to put aside per month.');
      const day = manualMode ? g.day || null : readRepeat(form, 'startDate').day;
      if (!isNew && manualMode !== (g.mode === 'manual')) switchGoalMode(g, manualMode);
      if (!manualMode) markPastPaid(g, goalFirstMonth(fd.startDate, day), isNew, g.start);
      Object.assign(g, {
        name: fd.name.trim(), emoji: fd.emoji.trim(), target, initial, monthly: manualMode ? (g.monthly || 0) : monthly, day,
        startDate: fd.startDate, start: goalFirstMonth(fd.startDate, day), deadline: fd.deadline || '', mode: manualMode ? 'manual' : 'auto',
      });
      if (manualMode && !g.deposits) g.deposits = [];
      Store.put('goals', g);
      toast(isNew ? 'Goal added' : 'Saved');
    },
  });
}

/** change how a goal is saved without changing what already happened:
    monthly amounts so far become entries you added, entries you added become those months' amounts */
function switchGoalMode(g, toManual) {
  const cur = ym(), t0 = today();
  if (toManual) {
    const deps = [];
    const plan = Model.goalPlan({ ...g, mode: 'auto' }, cur);
    for (const [k, e] of plan.months) {
      if (!e.c) continue;
      const date = `${k}-${pad(goalSaveDay(g.day, k))}`;
      const real = (g.paidOn && g.paidOn[k]) || date;
      // only what was really put aside: ticked, or from before ticks were needed
      if (k < Model.tickFrom() || (g.paid && g.paid[k])) deps.push({ id: uid(), date: real > t0 ? t0 : real, amount: e.c });
    }
    g.deposits = [...(g.deposits || []), ...deps];
  } else {
    const put = {}, paid = { ...(g.paid || {}) };
    for (const d of g.deposits || []) { const k = d.date.slice(0, 7); put[k] = r2((put[k] || 0) + d.amount); paid[k] = true; }
    g.put = { ...(g.put || {}), ...put };
    g.paid = paid;
    if (!(g.monthly > 0)) {
      const need = Model.goalNeed({ ...g, mode: 'manual' }, addMonths(cur, 1));
      g.monthly = need ? need.perMonth : 0;
    }
    g.deposits = [];
  }
}

/** add money to (or take it out of) a goal you fill yourself */
function goalDepositModal(id) {
  const g = Store.get('goals', id);
  if (!g) return;
  const cur = ym();
  const need = Model.goalNeed(g, cur);
  const saved = goalManualStatus(g).saved;
  const deps = [...(g.deposits || [])].sort((a, b) => (a.date < b.date ? 1 : -1));
  const sugg = need && need.still > 0 ? need.still : '';
  const body = `
    <p class="muted">${money(saved)} of ${money(g.target)} saved${need ? ` · suggested this month: ${money(need.perMonth)}${need.inM ? ` (${money(need.inM)} already in)` : ''}` : ''}</p>
    <fieldset class="field"><legend>What did you do?</legend>${segRadio('dir', [['in', 'Put money in'], ['out', 'Took money out']], 'in')}</fieldset>
    <div class="two">
      <label class="field"><span>Amount</span><input name="amount" class="amount-input" inputmode="decimal" value="${sugg}" placeholder="0.00"></label>
      <label class="field"><span>Date</span><input type="date" name="date" value="${today()}"></label>
    </div>
    <p class="form-error"></p>
    ${deps.length ? `<div class="cal-sub">Added so far</div><div class="list dep-list">${deps.map(d => `<div class="row">
        <span class="row-main"><span class="name">${d.amount < 0 ? 'Took out' : 'Put in'}</span><span class="sub">${esc(fullDate(d.date))}</span></span>
        <span class="amt ${d.amount < 0 ? 'neg' : ''}">${d.amount < 0 ? '−' : ''}${money(Math.abs(d.amount))}</span>
        <button type="button" class="mini" data-dep="${d.id}" aria-label="Remove" title="Remove">✕</button>
      </div>`).join('')}</div>` : ''}`;
  openModal(`${esc(g.emoji || '')} ${esc(g.name)}`, body, {
    submitLabel: 'Add',
    extraButtons: '<button type="button" class="btn" data-m="edit">Edit goal…</button>',
    onMount(form) {
      setTimeout(() => form.elements.amount.select(), 50);
      $('[data-m=edit]', form).onclick = () => goalModal(Store.get('goals', id));
      $$('[data-dep]', form).forEach(b => (b.onclick = () => {
        if (!confirm('Remove this entry?')) return;
        edit('goals', id, r => { r.deposits = (r.deposits || []).filter(d => d.id !== b.dataset.dep); });
        goalDepositModal(id);
      }));
    },
    onSubmit(fd, form) {
      const a = parseAmount(fd.amount);
      if (!(a > 0)) return formError(form, 'Please enter an amount.');
      if (!isDate(fd.date)) return formError(form, 'Please pick a date.');
      const amount = fd.dir === 'out' ? -a : a;
      edit('goals', id, r => { r.deposits = [...(r.deposits || []), { id: uid(), date: fd.date, amount }]; });
      const left = r2(g.target - goalManualStatus(Store.get('goals', id)).saved);
      toast(amount > 0 ? (left <= 0 ? '🎉 Goal reached!' : `Added — ${money(left)} to go`) : 'Taken out');
    },
  });
}

function goalMonthModal(id) {
  const g = Store.get('goals', id);
  if (!g) return;
  const m = UI.month, ml = monthLabel(m, true);
  const has = g.put && Object.prototype.hasOwnProperty.call(g.put, m);
  const planned = Model.goalContribution({ ...g, put: Object.fromEntries(Object.entries(g.put || {}).filter(([k]) => k !== m)) }, m);
  const now = Model.goalContribution(g, m);
  const body = `
    <p class="muted">${money(Model.goalSavedBy(g, m))} of ${money(g.target)} saved after ${ml}${has ? ` · normally ${money(planned)}` : ''}</p>
    <label class="field"><span>Put aside in ${monthLabel(m)}</span><input name="amount" class="amount-input" inputmode="decimal" value="${now}"></label>
    <p class="hint">Put less aside in a tight month (or more in a good one). Later months adjust automatically until the goal is reached.</p>
    <div class="btn-row wrap">
      ${has ? '<button type="button" class="btn small" data-m="reset">Back to plan</button>' : ''}
      <button type="button" class="btn small" data-m="edit">Edit goal…</button>
    </div>
    <p class="form-error"></p>`;
  openModal(`${esc(g.emoji || '')} ${esc(g.name)}`, body, {
    onMount(form) {
      $('[data-m=reset]', form)?.addEventListener('click', () => { edit('goals', id, r => { delete r.put[m]; }); closeModal(); toast('Back to plan'); });
      $('[data-m=edit]', form).onclick = () => goalModal(Store.get('goals', id));
    },
    onSubmit(fd, form) {
      const a = parseAmount(fd.amount);
      if (isNaN(a) || a < 0) return formError(form, 'Please enter a valid amount.');
      edit('goals', id, r => { r.put = { ...(r.put || {}) }; if (a === planned) delete r.put[m]; else r.put[m] = a; });
      toast('Saved');
    },
  });
}

function wishModal(src) {
  const isNew = !src.id;
  const cur = ym();
  const w = isNew ? { id: uid(), name: '', price: '', pay: 'once', payments: 3, month: null, date: null } : structuredClone(src);
  const series = Model.balanceSeries(24);
  const base = Model.seriesWithout(isNew ? null : src, series);
  const chipMonths = series.months.slice(0, 12);
  const body = `
    <label class="field"><span>What is it?</span><input name="name" value="${esc(w.name)}" placeholder="e.g. New phone, PlayStation, jacket" required></label>
    <label class="field"><span>Price</span><input name="price" class="amount-input" inputmode="decimal" value="${w.price}" placeholder="0.00"></label>
    <fieldset class="field"><legend>How would you pay?</legend>${segRadio('pay', [['once', 'All at once'], ['split', 'Installments']], w.pay === 'split' ? 'split' : 'once')}</fieldset>
    <label class="field split-only" ${w.pay === 'split' ? '' : 'hidden'}><span>Number of monthly payments</span><input name="payments" type="number" inputmode="numeric" min="2" max="120" value="${w.payments || 3}"></label>
    <fieldset class="field"><legend>When would you buy it?</legend>
      <p class="hint fit-best" style="margin:0 0 8px"></p>
      <div class="month-chips">
        <button type="button" class="mchip ${!w.month || w.month < cur ? 'sel' : ''}" data-mm="">Not decided</button>
        ${chipMonths.map(m => `<button type="button" class="mchip ${w.month === m ? 'sel' : ''}" data-mm="${m}">${esc(monthLabel(m, true))}</button>`).join('')}
      </div>
      <label class="field" style="margin:10px 0 0"><span>Exact day (optional)</span><input type="date" name="date" min="${today()}" value="${isDate(w.date) && w.month >= cur ? w.date : ''}"></label>
      <p class="hint fit-detail"></p>
    </fieldset>
    <input type="hidden" name="month" value="${w.month && w.month >= cur ? w.month : ''}">
    <p class="form-error"></p>`;
  openModal(isNew ? 'Thinking of buying…' : 'Edit wish', body, {
    submitLabel: isNew ? 'Add' : 'Save',
    extraButtons: isNew ? '' : '<button type="button" class="btn danger" data-m="delete">Delete</button>',
    onMount(form) {
      const el = form.elements;
      if (isNew) setTimeout(() => el.name.focus(), 50);
      const cand = () => ({ price: parseAmount(el.price.value), pay: form.querySelector('input[name=pay]:checked').value, payments: parseInt(el.payments.value, 10) || 0 });
      const upd = () => {
        const c = cand();
        $('.split-only', form).hidden = c.pay !== 'split';
        const valid = c.price > 0 && (c.pay === 'once' || c.payments >= 2);
        const best = valid ? Model.wishBest(c, base, series.months) : null;
        $$('.mchip[data-mm]', form).forEach(b => {
          const m = b.dataset.mm;
          b.classList.remove('fit', 'nofit', 'best');
          if (!m || !valid) return;
          const f = Model.wishFit(c, m, base, series.months);
          b.classList.add(f.ok ? 'fit' : 'nofit');
          if (m === best) b.classList.add('best');
        });
        $('.fit-best', form).textContent = !valid ? 'Enter a price to see which months it fits.'
          : best ? `★ Earliest month it fits: ${monthLabel(best)}. Green = fits, red = too tight.` : "It doesn't fit in the next 2 years with your current plan.";
        const sel = el.month.value;
        const when = isDate(el.date.value) ? `on ${fullDate(el.date.value)}` : `in ${monthLabel(sel)}`;
        const d = $('.fit-detail', form);
        if (valid && sel) {
          const f = Model.wishFit(c, sel, base, series.months);
          d.className = `hint fit-detail ${f.ok ? 'pos' : 'neg'}`;
          d.textContent = f.ok ? `Fits ${when}. Your lowest point afterwards: ${money(f.worst)} (${monthLabel(f.worstM, true)}).`
            : `Too tight ${when}: you'd go down to ${money(f.worst)} in ${monthLabel(f.worstM, true)}.`;
        } else d.textContent = '';
      };
      const selChip = m => $$('.mchip', form).forEach(x => x.classList.toggle('sel', x.dataset.mm === m));
      $$('.mchip', form).forEach(b => (b.onclick = () => {
        const tmp = { date: el.date.value };
        setWishMonth(tmp, b.dataset.mm || null);
        el.month.value = b.dataset.mm;
        el.date.value = tmp.date || '';
        selChip(b.dataset.mm);
        upd();
      }));
      // picking a day also picks its month
      el.date.addEventListener('change', () => {
        if (isDate(el.date.value)) { el.month.value = el.date.value.slice(0, 7); selChip(el.month.value); }
      });
      form.addEventListener('input', upd);
      form.addEventListener('change', upd);
      upd();
      $('[data-m=delete]', form)?.addEventListener('click', () => {
        if (confirm(`Remove "${w.name}" from your list?`)) { Store.del('wishes', w.id); closeModal(); toast('Removed'); }
      });
    },
    onSubmit(fd, form) {
      const price = parseAmount(fd.price), n = parseInt(fd.payments, 10);
      if (!fd.name.trim()) return formError(form, 'What is it?');
      if (!(price > 0)) return formError(form, 'Please enter the price.');
      if (fd.pay === 'split' && !(n >= 2 && n <= 120)) return formError(form, 'Number of payments must be between 2 and 120.');
      if (isDate(fd.date) && fd.date < today()) return formError(form, 'That day is already over — pick today or later.');
      const month = isDate(fd.date) ? fd.date.slice(0, 7) : isMonth(fd.month) ? fd.month : null;
      Object.assign(w, { name: fd.name.trim(), price, pay: fd.pay, payments: fd.pay === 'split' ? n : 1, month, date: month && isDate(fd.date) ? fd.date : null });
      Store.put('wishes', w);
      toast(w.month ? `Planned for ${wishWhen(w)}` : (isNew ? 'Added to your list' : 'Saved'));
    },
  });
}

/* ---------------- Past months chart (overview) ---------------- */
const HIST_GROUPS = [['fixed', 'Fixed costs'], ['credits', 'Credits'], ['budgets', 'Budgets'], ['savings', 'Savings'], ['other', 'Other']];
function histData(m) {
  const t = Model.summarize(m).t;
  const vals = { fixed: t.fixed, credits: r2(t.credits + t.wishes), budgets: t.spent, savings: t.savings, other: t.other };
  const out = r2(Object.values(vals).reduce((a, b) => a + b, 0));
  return { m, t, vals, out, left: r2(t.income - out) };
}
function histDetail(d) {
  return `<div class="hd-title"><b>${esc(monthLabel(d.m))}</b>${d.m === ym() ? ' <span class="muted">(so far)</span>' : ''}
      <button type="button" class="link" data-action="goto-month" data-m="${d.m}">Open month ›</button></div>
    <div class="legend">
      <div><span class="dot dot-income"></span>Income<b>${money(d.t.income)}</b></div>
      ${HIST_GROUPS.filter(([k]) => d.vals[k]).map(([k, l]) => `<div><span class="dot c-${k}"></span>${l}<b>${money(d.vals[k])}</b></div>`).join('')}
      <div><span class="dot"></span>${d.left >= 0 ? 'Left over' : 'Overspent'}<b class="${d.left < 0 ? 'neg' : ''}">${money(d.left)}</b></div>
    </div>`;
}
function historyCard() {
  const cur = ym();
  const data = Array.from({ length: 6 }, (_, i) => histData(addMonths(cur, i - 5)));
  if (!data.some(d => d.out || d.t.income)) return '';
  const max = Math.max(1, ...data.map(d => Math.max(d.out, d.t.income)));
  const sel = data.length > 1 && (data[4].out || data[4].t.income) ? data[4] : data[5];
  const cols = data.map(d => `<button type="button" class="hc-col ${d.m === sel.m ? 'sel' : ''}" data-hist="${d.m}" aria-label="${esc(monthLabel(d.m))}">
      <span class="hc-plot">
        <span class="hc-stack">${HIST_GROUPS.filter(([k]) => d.vals[k] > 0).map(([k]) => `<i class="c-${k}" style="height:${(d.vals[k] / max) * 100}%"></i>`).join('')}</span>
        ${d.t.income ? `<span class="hc-income" style="bottom:${(d.t.income / max) * 100}%"></span>` : ''}
      </span>
      <span class="fc-label">${esc(monthOnly(d.m))}</span>
    </button>`).join('');
  const histSum = joinSum(data.slice(3, 5).reverse().filter(d => d.out || d.t.income)
    .map(d => `${esc(monthOnly(d.m))}: ${d.left >= 0 ? `+${money(d.left)} left` : `<span class="neg">${money(d.left)}</span>`}`));
  return card('ov-history', 'Last 6 months', 'spent vs. income', `
    <div class="chart-legend">${HIST_GROUPS.map(([k, l]) => `<span><span class="dot c-${k}"></span>${l}</span>`).join('')}<span><span class="dot dot-income"></span>Income</span></div>
    <div class="hc-chart">${cols}</div>
    <div id="histDetail" class="hist-detail">${histDetail(sel)}</div>`, histSum);
}
function showHist(m) {
  const box = $('#histDetail');
  if (!box) return;
  box.innerHTML = histDetail(histData(m));
  $$('.hc-col').forEach(c => c.classList.toggle('sel', c.dataset.hist === m));
}

/** short amount for chart labels: "€940", "€1.2k" (wide screens) or "940", "1.2k" (phones, less room) */
function shortAmount(v, symbol) {
  const a = Math.abs(v), sign = v < 0 ? '−' : '';
  const s = Store.data.settings;
  if (a >= 1000) {
    const k = (a / 1000).toLocaleString(locale(), { maximumFractionDigits: a >= 10000 ? 0 : 1 });
    return `${sign}${symbol ? money(0).replace(/[\d.,\s ]+/, '').trim() : ''}${k}k`;
  }
  if (!symbol) return sign + Math.round(a).toLocaleString(locale());
  try { return sign + new Intl.NumberFormat(s.locale || undefined, { style: 'currency', currency: s.currency || 'EUR', maximumFractionDigits: 0 }).format(Math.round(a)); }
  catch { return sign + Math.round(a); }
}
function barValue(v, pos) {
  return `<span class="fc-val ${v < 0 ? 'neg' : ''}" style="${pos}"><span class="fv-wide">${esc(shortAmount(v, true))}</span><span class="fv-narrow">${esc(shortAmount(v, false))}</span></span>`;
}

/* ---------------- Forecast view ---------------- */
function viewForecast() {
  const start = ym();
  const months = Array.from({ length: 12 }, (_, i) => addMonths(start, i));
  const bal = Store.data.settings.balance;
  let running = null;
  if (bal && isMonth(bal.month) && bal.month <= start) {
    running = Model.planStart(start); // what's really on the account on the 1st
  } else if (Model.carryOn()) running = Model.carryIn(start);
  const balWord = bal ? 'balance' : 'total left';
  const rows = months.map(m => {
    const S = Model.summarize(m);
    if (running === null && bal && bal.month === m) running = bal.amount;
    if (running !== null) running = r2(running + S.t.left);
    return { m, t: S.t, bal: running, credits: S.credits.length, later: S.other.filter(tx => tx.date.slice(0, 7) < m).length };
  });
  const maxPos = Math.max(0, ...rows.map(r => r.t.left));
  const maxNeg = Math.max(0, ...rows.map(r => -r.t.left));
  const hasNeg = maxNeg > 0;
  // positive and negative areas get height in proportion to their biggest bar
  const posFlex = Math.max(maxPos, (maxPos + maxNeg) * 0.15) || 1;
  const negFlex = Math.max(maxNeg, (maxPos + maxNeg) * 0.15);
  const bars = rows.map(r => {
    const hp = maxPos ? (r.t.left / maxPos) * (maxPos / posFlex) * 100 : 0;
    const hn = maxNeg ? (-r.t.left / maxNeg) * (maxNeg / negFlex) * 100 : 0;
    return `<button type="button" class="fc-col" data-action="goto-month" data-m="${r.m}" title="${esc(monthLabel(r.m))}: ${esc(money(r.t.left))}">
      <span class="fc-pos" style="flex:${posFlex}">${r.t.left >= 0 ? `<i style="height:${hp}%"></i>${barValue(r.t.left, `bottom:calc(${hp}% + 3px)`)}` : ''}</span>
      ${hasNeg ? `<span class="fc-neg" style="flex:${negFlex}">${r.t.left < 0 ? `<i style="height:${hn}%"></i>${barValue(r.t.left, `top:calc(${hn}% + 3px)`)}` : ''}</span>` : ''}
      <span class="fc-label">${esc(monthOnly(r.m))}</span>
    </button>`;
  }).join('');

  const list = rows.map(r => `<button type="button" class="fc-row" data-action="goto-month" data-m="${r.m}">
    <span class="fc-main">
      <span class="name">${monthLabel(r.m)}${r.m === start ? ' <span class="tag">now</span>' : ''}</span>
      <span class="sub">in ${money(r.t.income)} · out ${money(r.t.out)}${r.t.credits ? ` · credits ${money(r.t.credits)}` : ''}${r.later ? ` · ${r.later} bought earlier` : ''}</span>
    </span>
    <span class="fc-right">
      <span class="amt ${r.t.left < 0 ? 'neg' : 'pos'}">${r.t.left >= 0 ? '+' : ''}${money(r.t.left)}</span>
      ${r.bal !== null ? `<span class="sub">${balWord} ${money(r.bal)}</span>` : ''}
    </span>
  </button>`).join('');

  const credits = Store.live('credits').filter(c => Model.creditEnd(c) >= start);
  const owed = r2(credits.reduce((s, c) => s + Model.creditRemainingAfter(c, addMonths(start, -1)), 0));
  const debtFree = credits.length ? credits.map(c => Model.creditEnd(c)).sort().pop() : null;
  const negMonths = rows.filter(r => r.t.left < 0);

  return `
  <h1 class="page-title">Overview</h1>
  <p class="muted page-sub">How the last months went, and what's left each coming month if everything goes as planned — fixed costs, budgets, credits, savings goals, planned purchases and things you bought now but pay later.</p>
  ${negMonths.length ? `<div class="card alert ${running !== null && Math.min(...rows.map(r => r.bal)) >= 0 ? 'soft' : ''}">⚠ You'll spend more than you earn in ${negMonths.map(r => monthLabel(r.m, true)).join(', ')}.${running !== null ? (Math.min(...rows.map(r => r.bal)) >= 0 ? ' Your savings cover it.' : ' Your savings are not enough to cover it.') : ''}</div>` : ''}
  ${historyCard()}
  ${card('ov-chart', 'Coming months: left over', 'tap a bar to open', `<div class="fc-chart ${hasNeg ? 'has-neg' : ''}">${bars}</div>`,
    joinSum([negMonths.length ? `<span class="neg">minus in ${negMonths.map(r => esc(monthOnly(r.m))).join(', ')}</span>` : 'every month positive', `best: ${esc(monthOnly(rows.reduce((a, b) => (b.t.left > a.t.left ? b : a)).m))}`]))}
  <div class="grid">
    <div class="col">
      ${card('ov-list', 'Next 12 months', money(r2(rows.reduce((s, r) => s + r.t.left, 0))), `
        <div class="fc-list">${list}</div>
        ${running === null ? `<p class="hint">Tip: enter the money you already have in <a href="#" data-action="tab" data-tab="settings">Settings → Leftover money &amp; savings</a> to see your running balance.</p>` : ''}`,
        joinSum([`this month ${rows[0].t.left >= 0 ? '+' : ''}${money(rows[0].t.left)}`, rows[11].bal !== null ? `${balWord} in ${esc(monthOnly(rows[11].m))}: ${money(rows[11].bal)}` : '']))}
    </div>
    <div class="col">
      ${card('ov-credits', 'Credits', owed ? money(owed) : '', `
        ${credits.length ? `<p>You still have to pay <b>${money(owed)}</b>. ${debtFree ? `Debt-free after <b>${monthLabel(debtFree)}</b>.` : ''}</p>
          ${credits.map(c => `<div class="row"><button type="button" class="row-main" data-action="edit-credit" data-id="${c.id}"><span class="name">${esc(c.name)}</span><span class="sub">${Model.paymentsLeftFrom(c, start)} payments left · last ${monthLabel(Model.creditEnd(c), true)}</span></button><span class="amt">${money(Model.creditRemainingAfter(c, addMonths(start, -1)))}</span></div>`).join('')}`
        : '<p class="empty">No open credits. 🎉</p>'}
        ${addBtn('add-credit', 'Credit / installment plan')}`,
        credits.length ? joinSum([`${credits.length} open`, debtFree ? `debt-free after ${esc(monthLabel(debtFree, true))}` : '']) : 'no open credits 🎉')}
    </div>
  </div>`;
}

/* ---------------- Settings view ---------------- */
function viewSettings() {
  const s = Store.data.settings;
  const bal = s.balance;
  return `
  <h1 class="page-title">Settings</h1>
  <div class="grid">
  <div class="col">
  <section class="card"><h2>General</h2>
    <form id="genForm">
      <div class="two">
        <label class="field"><span>Currency</span><input name="currency" value="${esc(s.currency)}" list="currencies" maxlength="3" autocapitalize="characters" autocomplete="off"></label>
        <label class="field"><span>Number format</span><select name="locale">${LOCALES.map(([v, l]) => `<option value="${v}" ${v === (s.locale || '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      </div>
      <datalist id="currencies">${CURRENCIES.map(c => `<option value="${c}">`).join('')}</datalist>
      <p class="hint">Looks like: ${money(1234.5)}</p>
      <p class="form-error"></p>
      <button class="btn primary" type="submit">Save</button>
    </form>
  </section>
  <section class="card"><h2>Colors</h2>
    <p class="muted">The color of the buttons and highlights on this device. Light or dark mode still follows your device.</p>
    <div class="theme-opts">${Theme.list.map(([id, name, bg]) => `<button type="button" class="theme-opt" data-action="theme" data-theme-id="${id}" aria-pressed="${id === Theme.get()}"><i style="background:${bg}"></i>${esc(name)}</button>`).join('')}</div>
  </section>
  <section class="card"><h2>Leftover money &amp; savings</h2>
    <label class="toggle"><input type="checkbox" id="carryToggle" ${Model.carryOn() ? 'checked' : ''}><span><b>Carry leftover money to the next month</b> — what you don't spend shows up in the next month as "still left from last month" (and overspending is taken off).</span></label>
    <p class="muted">What was on your account at the start of a month. Used for your current balance, the payment calendar and the Overview. Easiest: tap the balance at the top and enter what your bank shows today.</p>
    <form id="balForm">
      <div class="two">
        <label class="field"><span>Amount</span><input name="amount" inputmode="decimal" value="${bal ? bal.amount : ''}" placeholder="0.00" autocomplete="off"></label>
        <label class="field"><span>At the start of</span><input type="month" name="month" value="${bal ? bal.month : ym()}"></label>
      </div>
      <p class="form-error"></p>
      <div class="btn-row"><button class="btn primary" type="submit">Save</button>${bal ? '<button type="button" class="btn" data-action="clear-balance">Clear</button>' : ''}</div>
    </form>
  </section>
  ${installSection()}
  </div>
  <div class="col">
  ${syncSection()}
  <section class="card"><h2>Import from your bank</h2>
    <p class="muted">Download your transactions as a CSV file in your online banking (often under "Export" or "Download"), then load it here. You check everything before it's added, and transactions you already imported are skipped.</p>
    <button type="button" class="btn primary" data-action="import-csv">Import bank CSV…</button>
  </section>
  ${transferSection()}
  <section class="card"><h2>Danger zone</h2>
    <p class="muted">Removes everything${Sync.enabled() ? ' — on all synced devices' : ''}.</p>
    <button type="button" class="btn danger" data-action="reset">Delete all data</button>
  </section>
  </div>
  </div>
  <p class="footer muted">Your data is stored on this device${Sync.enabled() ? ' and synced through your own private GitHub Gist' : ''}. Nothing is sent anywhere else.</p>
  <p class="footer muted small">App version ${APP_VERSION} — if an update doesn't show up, close the app completely and open it again.</p>`;
}

const TRANSFER_KEY = 'mm-transfer-v1'; // per device: when a file was last saved / loaded
function transferInfo() { try { return JSON.parse(localStorage.getItem(TRANSFER_KEY)) || {}; } catch { return {}; } }
function setTransferInfo(patch) { localStorage.setItem(TRANSFER_KEY, JSON.stringify({ ...transferInfo(), ...patch })); }
function transferFile() {
  const data = { ...Store.data, app: 'money-manager', exportedAt: new Date().toISOString() };
  return new File([JSON.stringify(data, null, 1)], `money-manager-${today()}.json`, { type: 'application/json' });
}
function canShareFiles() {
  try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['{}'], 'x.json', { type: 'application/json' })] })); } catch { return false; }
}

function transferSection() {
  const info = transferInfo();
  return `<section class="card"><h2>Transfer file</h2>
    <p class="muted">Move your data to another device (like your phone), or keep a backup. Save the file here, move it over (USB cable, cloud drive, email to yourself…) and load it on the other device.</p>
    <div class="btn-row">
      <button type="button" class="btn primary" data-action="export">Save transfer file</button>
      ${canShareFiles() ? '<button type="button" class="btn" data-action="share-file">Share…</button>' : ''}
      <button type="button" class="btn" data-action="import-merge">Load transfer file…</button>
    </div>
    <p class="hint">Loading <b>combines</b> the file with what's on this device: for every entry the newest version wins, so changes made on both devices are kept — deletions too. Nothing gets lost by loading an older file.</p>
    <p class="hint">Last saved here: <b>${info.savedAt ? esc(timeAgo(info.savedAt)) : 'never'}</b> · last loaded here: <b>${info.loadedAt ? esc(timeAgo(info.loadedAt)) : 'never'}</b></p>
    <p class="hint">⚠ The file contains all your money data unencrypted. Delete it from shared places (chats, cloud folders) once it's loaded.</p>
    <details class="plan-edit"><summary>Replace everything instead</summary>
      <p class="muted small">Restoring a backup <b>replaces</b> all data on this device with the file — use this to go back to an older state.</p>
      <button type="button" class="btn" data-action="import">Restore backup (replace all)…</button>
    </details>
    <input type="file" id="importFile" accept="application/json,.json" hidden>
  </section>`;
}

/** merge a transfer file into this device; returns number of new/changed entries */
function mergeIn(obj) {
  const local = mergeData(Store.data, null);
  const merged = mergeData(Store.data, normalizeData(obj));
  let changed = 0;
  for (const k of COLLS) {
    const before = new Map(local[k].map(r => [r.id, r.updatedAt || 0]));
    for (const r of merged[k]) if (before.get(r.id) !== (r.updatedAt || 0)) changed++;
  }
  if (merged.settings !== local.settings) changed++;
  if (changed) { Store.data = normalizeData(merged); Store.commit(); }
  return changed;
}

function syncSection() {
  if (!Sync.enabled()) {
    return `<section class="card"><h2>Sync phone &amp; PC</h2>
      <p class="muted">Keeps your data the same on all your devices, using a private GitHub Gist as storage (free, needs a GitHub account).</p>
      <ol class="steps">
        <li>Open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub → new fine-grained token</a>.</li>
        <li>Name it "Money Manager", pick an expiration, and under <b>Permissions → Account</b> set <b>Gists</b> to <b>Read and write</b>. Nothing else.</li>
        <li>Generate it, copy it, paste it below. Use the same token and passphrase on every device.</li>
      </ol>
      <form id="syncForm">
        <label class="field"><span>GitHub token</span><input name="token" type="password" autocomplete="off" placeholder="github_pat_…" required></label>
        <label class="field"><span>Encryption passphrase (recommended)</span><input name="passphrase" type="password" autocomplete="new-password" placeholder="Something only you know"></label>
        <p class="hint">Your data is encrypted with this passphrase before it leaves the device, so even GitHub can't read it. If you forget it, the synced copy can't be opened (data on your devices stays).</p>
        <p class="form-error"></p>
        <button class="btn primary" type="submit">Connect</button>
      </form>
    </section>`;
  }
  return `<section class="card"><h2>Sync phone &amp; PC</h2>
    <div id="syncStatusBox" class="sync-status s-${Sync.status}">${esc(syncStatusText())}</div>
    <p class="muted">Encrypted: <b>${Sync.cfg.passphrase ? 'yes' : 'no'}</b>. Syncs automatically when you change something and when you open the app.</p>
    <div class="btn-row">
      <button type="button" class="btn primary" data-action="sync-now">Sync now</button>
      <button type="button" class="btn" data-action="sync-disconnect">Disconnect this device</button>
    </div>
    <p class="hint">Add another device: open the app there → Settings → connect with the same token and passphrase.</p>
  </section>`;
}

function installSection() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return `<section class="card"><h2>App</h2><p class="muted">✓ Installed as an app on this device.</p></section>`;
  return `<section class="card"><h2>Install as an app</h2>
    ${deferredInstall ? '<p><button type="button" class="btn primary" data-action="install">Install app</button></p>' : ''}
    <ul class="steps">
      <li><b>iPhone / iPad:</b> open in Safari → Share button → <i>Add to Home Screen</i>.</li>
      <li><b>Android:</b> open in Chrome → ⋮ menu → <i>Install app</i> (or <i>Add to Home screen</i>).</li>
      <li><b>PC:</b> in Chrome or Edge click the install icon in the address bar.</li>
    </ul>
  </section>`;
}

/* ---------------- Modal helpers ---------------- */
function openModal(title, bodyHtml, { onSubmit, onMount, submitLabel = 'Save', extraButtons = '', wide = false } = {}) {
  const dlg = $('#modal');
  dlg.classList.toggle('wide', wide);
  dlg.innerHTML = `<form class="modal-form" novalidate autocomplete="off">
    <div class="modal-head"><h3>${title}</h3><button type="button" class="icon-btn" data-close aria-label="Close">✕</button></div>
    <div class="modal-body">${bodyHtml}</div>
    <div class="modal-foot">${extraButtons}<span class="spacer"></span>${onSubmit ? `<button type="submit" class="btn primary">${submitLabel}</button>` : '<button type="button" class="btn" data-close>Close</button>'}</div>
  </form>`;
  const form = $('form', dlg);
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!onSubmit) return;
    const fd = Object.fromEntries(new FormData(form));
    if (onSubmit(fd, form) !== false) closeModal();
  });
  $$('[data-close]', dlg).forEach(b => (b.onclick = closeModal));
  if (!dlg.open) dlg.showModal();
  if (onMount) onMount(form, dlg);
}
function closeModal() { const d = $('#modal'); if (d.open) d.close(); }
function formError(form, msg) { const el = $('.form-error', form); if (el) el.textContent = msg; return false; }
const segRadio = (name, opts, value) => `<div class="seg">${opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" ${v === value ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

function defaultDate() {
  if (UI.month === ym()) return today();
  return `${UI.month}-01`;
}

/* ---------------- Transaction (expense / one-time income) ---------------- */
function txModal(src) {
  const isNew = !src.id;
  const tx = isNew
    ? { id: uid(), kind: src.kind || 'expense', date: src.date || defaultDate(), name: src.name || '', amount: src.amount || '', budgetId: src.budgetId || '' }
    : structuredClone(src);
  const income = tx.kind === 'income';
  const refMonth = isNew ? UI.month : tx.month;
  const budgets = Store.live('budgets').filter(b => Model.isActive(b, refMonth) || b.id === tx.budgetId);
  const names = [...new Set(Store.live('txs').filter(t => t.kind === tx.kind).sort((a, b) => (a.date < b.date ? 1 : -1)).map(t => t.name))].slice(0, 60);

  const payBlock = income ? '' : isNew ? `
    <fieldset class="field"><legend>When do you pay?</legend>
      ${segRadio('pay', [['now', 'Now'], ['next', 'Next month'], ['split', 'Installments']], src.pay || 'now')}
    </fieldset>
    <div class="split-opts" hidden>
      <div class="two">
        <label class="field"><span>Monthly payments</span><input name="payments" type="number" inputmode="numeric" min="2" max="120" value="${src.payments || 3}"></label>
        <label class="field"><span>First payment</span><select name="firstPay"><option value="0">Same month</option><option value="1" selected>Next month</option></select></label>
      </div>
      <p class="hint split-preview"></p>
    </div>`
    : `<label class="field"><span>Paid in month</span><input type="month" name="month" value="${tx.month}"></label>
       <p class="hint">Bought now but paying later (credit card, "pay next month")? Set the month the money actually leaves your account.</p>`;

  const body = `
    <label class="field"><span>Amount</span><input name="amount" class="amount-input" inputmode="decimal" value="${tx.amount === '' ? '' : tx.amount}" placeholder="0.00" required></label>
    <label class="field"><span>${income ? 'From' : 'What for?'}</span><input name="name" value="${esc(tx.name)}" list="tx-names" placeholder="${income ? 'e.g. Bonus, sold bike' : 'e.g. Groceries, cinema'}"></label>
    <datalist id="tx-names">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    ${income ? '' : `<label class="field"><span>Category</span><select name="budgetId">
      <option value="">Other spending</option>
      ${budgets.map(b => `<option value="${b.id}" ${b.id === tx.budgetId ? 'selected' : ''}>${esc(b.emoji || '')} ${esc(b.name)}</option>`).join('')}
    </select></label>`}
    <label class="field"><span>Date</span><input type="date" name="date" value="${tx.date}" required></label>
    ${payBlock}
    ${income ? '' : `<label class="toggle taken-toggle"><input type="checkbox" name="cleared" ${!isNew && tx.cleared !== false ? 'checked' : ''}><span><b>Already taken from my account</b> — leave it unticked until it shows up at your bank, then tick it (here or on the ✓ in the list).</span></label>`}
    <p class="form-error"></p>`;

  openModal(isNew ? (income ? 'One-time income' : 'Add expense') : (income ? 'Edit income' : 'Edit expense'), body, {
    submitLabel: isNew ? 'Add' : 'Save',
    extraButtons: isNew ? '' : `<button type="button" class="btn danger" data-m="delete">Delete</button>${income ? '' : '<button type="button" class="btn" data-m="refund">↩ Refund…</button>'}`,
    onMount(form) {
      const el = form.elements;
      if (isNew) setTimeout(() => el.amount.focus(), 50);
      $('[data-m=delete]', form)?.addEventListener('click', () => {
        const rfs = Model.refundsOf(tx.id);
        if (confirm(`Delete "${tx.name}"?${rfs.length ? '\n\nIts refund is deleted too.' : ''}`)) {
          rfs.forEach(t => Store.del('txs', t.id));
          Store.del('txs', tx.id); closeModal(); toast('Deleted');
        }
      });
      $('[data-m=refund]', form)?.addEventListener('click', () => refundModal(Store.get('txs', tx.id)));
      // pick category automatically from earlier entries with the same name
      el.name.addEventListener('change', () => {
        if (income || !el.budgetId || el.budgetId.value) return;
        const prev = Store.live('txs').filter(t => t.name === el.name.value && t.budgetId).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
        if (prev && [...el.budgetId.options].some(o => o.value === prev.budgetId)) el.budgetId.value = prev.budgetId;
      });
      if (!income && isNew) {
        const split = $('.split-opts', form), preview = $('.split-preview', form);
        const upd = () => {
          const isSplit = form.querySelector('input[name=pay]:checked').value === 'split';
          split.hidden = !isSplit;
          $('.taken-toggle', form).hidden = isSplit; // installments are ticked month by month under Credits
          if (!isSplit) return;
          const amount = parseAmount(el.amount.value), n = parseInt(el.payments.value, 10);
          const date = isDate(el.date.value) ? el.date.value : defaultDate();
          if (amount > 0 && n >= 2) {
            const c = { total: amount, payments: n, start: addMonths(date.slice(0, 7), +el.firstPay.value) };
            preview.textContent = `${n} × ${money(Model.creditPart(c, 0))} from ${monthLabel(c.start, true)} to ${monthLabel(Model.creditEnd(c), true)}. It will show up under Credits & installments.`;
          } else preview.textContent = '';
        };
        form.addEventListener('input', upd);
        form.addEventListener('change', upd);
        upd();
      }
    },
    onSubmit(fd, form) {
      const amount = parseAmount(fd.amount);
      if (!(amount > 0)) return formError(form, 'Please enter an amount greater than 0.');
      if (!isDate(fd.date)) return formError(form, 'Please pick a date.');
      const doneWish = () => { if (src.fromWish && Store.get('wishes', src.fromWish)) Store.del('wishes', src.fromWish); };
      const b = fd.budgetId ? Store.get('budgets', fd.budgetId) : null;
      const name = (fd.name || '').trim() || (income ? 'Extra income' : b ? b.name : 'Expense');
      const dateMonth = fd.date.slice(0, 7);
      if (isNew && fd.pay === 'split') {
        const n = parseInt(fd.payments, 10);
        if (!(n >= 2 && n <= 120)) return formError(form, 'Number of payments must be between 2 and 120.');
        Store.put('credits', { id: uid(), name, total: amount, payments: n, start: addMonths(dateMonth, +fd.firstPay), paid: {}, bought: fd.date });
        doneWish();
        toast(`Added ${name} as ${n} monthly payments`);
        return;
      }
      let month;
      if (income) month = dateMonth;
      else if (isNew) month = addMonths(dateMonth, fd.pay === 'next' ? 1 : 0);
      else if (fd.month === tx.month) month = addMonths(dateMonth, Math.max(0, monthDiff(tx.date.slice(0, 7), tx.month)));
      else month = isMonth(fd.month) ? fd.month : dateMonth;
      const rfs = isNew || income ? [] : Model.refundsOf(tx.id);
      const back = r2(rfs.reduce((s, t) => s - t.amount, 0));
      if (amount < back) return formError(form, `${money(back)} of this was already refunded, so it can't be less than that.`);
      Object.assign(tx, { amount, name, date: fd.date, month, budgetId: income ? null : (fd.budgetId || null) });
      if (tx.refund && tx.refund.amount > r2(amount - back)) tx.refund = { amount: r2(amount - back) };
      // refunds that went back into the budget move along when you change name or category
      rfs.forEach(t => edit('txs', t.id, r => { r.name = name; if (r.budgetId) r.budgetId = tx.budgetId; }));
      let moved = false;
      if (!income) {
        if (!fd.cleared && tx.due && fd.date !== src.date) delete tx.due; // you picked a new date yourself: keep it
        moved = setTaken(tx, !!fd.cleared);
      }
      Store.put('txs', tx);
      if (moved && fd.cleared) { doneWish(); toast(`${isNew ? 'Added' : 'Saved'} — already taken from your account, so it counts today`); return; }
      doneWish();
      const bm = b && !income && b.period ? Model.budgetMonthOf(b, tx) : month;
      toast(isNew ? (bm !== UI.month ? `Added — counts in ${b && b.period ? `the ${dateLabel(Model.budgetPeriod(b, bm).from)} – ${dateLabel(Model.budgetPeriod(b, bm).to)} period (${monthLabel(bm)})` : monthLabel(month)}` : 'Added') : 'Saved');
    },
  });
}

/* ---------------- Recurring item for one month ---------------- */
function itemMonthModal(id, m = UI.month) {
  const it = Store.get('items', id);
  if (!it) return;
  const ml = monthLabel(m, true);
  const skipped = Model.isSkipped(it, m);
  const base = Model.baseAmount(it, m);
  const amount = skipped ? base : Model.amountFor(it, m);
  const income = it.kind === 'income';
  const planned = Model.plannedDay(it, m), plannedDate = planned ? `${m}-${pad(planned)}` : '';
  const realDate = (it.paidOn && it.paidOn[m]) || '';
  const body = `
    <p class="muted">${income ? 'Income' : 'Fixed cost'} · ${EVERY[it.every || 1]}${planned ? ` · usually on day ${it.day}` : ''}${Model.hasOverride(it, m) && !skipped ? ` · normally ${money(base)}` : ''}${skipped ? ' · skipped this month' : ''}</p>
    <label class="field"><span>Amount in ${monthLabel(m)}</span><input name="amount" class="amount-input" inputmode="decimal" value="${amount}"></label>
    <fieldset class="field"><legend>Change applies to</legend>${segRadio('scope', [['month', `Only ${ml}`], ['future', `${ml} and later`]], 'month')}</fieldset>
    ${skipped ? '' : `<label class="field"><span>${income ? 'Came in on' : 'Taken on'} (only ${esc(ml)})</span><input type="date" name="realDate" min="${addMonths(m, -1)}-01" max="${addMonths(m, 1)}-${pad(daysInMonth(addMonths(m, 1)))}" value="${realDate || plannedDate}"></label>
    <p class="hint">${income ? 'Money came in earlier or later than usual? Set the real day — payday, payday-to-payday budgets and "until payday" follow it this month.' : 'Taken on another day than usual? Set the real day for this month.'}${realDate ? ` Usually ${plannedDate ? esc(dateLabel(plannedDate)) : 'no fixed day'}.` : ''}</p>`}
    <div class="btn-row wrap">
      <button type="button" class="btn small" data-m="skip">${skipped ? 'Don\'t skip' : `Skip ${ml}`}</button>
      <button type="button" class="btn small" data-m="end">${it.end === m ? 'Keep going after this' : `${ml} is the last time`}</button>
      <button type="button" class="btn small" data-m="edit">Edit details…</button>
    </div>
    <p class="form-error"></p>`;
  openModal(esc(it.name), body, {
    onMount(form) {
      $('[data-m=skip]', form).onclick = () => {
        edit('items', id, r => { r.overrides = { ...(r.overrides || {}) }; if (skipped) delete r.overrides[m]; else r.overrides[m] = null; });
        closeModal(); toast(skipped ? 'Back on' : `Skipped in ${ml}`);
      };
      $('[data-m=end]', form).onclick = () => {
        edit('items', id, r => { r.end = r.end === m ? null : m; });
        closeModal(); toast(it.end === m ? 'Continues' : `Ends after ${ml}`);
      };
      $('[data-m=edit]', form).onclick = () => itemModal(Store.get('items', id));
    },
    onSubmit(fd, form) {
      const a = parseAmount(fd.amount);
      if (isNaN(a) || a < 0) return formError(form, 'Please enter a valid amount.');
      const rd = fd.realDate || '';
      if (rd && (!isDate(rd) || rd.slice(0, 7) > addMonths(m, 1) || rd.slice(0, 7) < addMonths(m, -1))) return formError(form, `Please pick a day in or close to ${monthLabel(m)}.`);
      if (rd && rd.slice(0, 7) !== m && rd > today()) return formError(form, `A day outside ${monthLabel(m)} only works once it really happened.`);
      edit('items', id, r => {
        if (fd.scope === 'future') Model.setAmountFrom(r, m, a);
        else if (a !== amount || Model.hasOverride(r, m)) Model.setAmountOnly(r, m, a);
        // real day this month: only kept when it differs from the usual day
        if (rd !== (realDate || plannedDate)) {
          r.paidOn = { ...(r.paidOn || {}) };
          if (!rd || rd === plannedDate) delete r.paidOn[m];
          else {
            r.paidOn[m] = rd;
            if (rd <= today()) r.paid = { ...(r.paid || {}), [m]: true }; // it already happened
          }
        }
      });
      toast('Saved');
    },
  });
}

/* ---------------- Recurring item (plan) ---------------- */
/** something entered now that started in earlier months: those payments are already made, not overdue */
function markPastPaid(rec, from, isNew, oldStart) {
  for (let k = from, cur = ym(); k < cur; k = addMonths(k, 1)) if (isNew || k < oldStart) rec.paid = { ...(rec.paid || {}), [k]: true };
}
function itemModal(src) {
  const isNew = !src.id;
  const cur = ym();
  const it = isNew
    ? { id: uid(), kind: src.kind || 'fixed', name: '', every: 1, start: UI.month < cur ? cur : UI.month, end: null, amounts: [], overrides: {}, paid: {} }
    : structuredClone(src);
  const effFrom = isNew ? null : (cur < it.start ? it.start : cur);
  const orig = isNew ? '' : Model.baseAmount(it, effFrom);
  const body = `
    <fieldset class="field"><legend>Type</legend>${segRadio('kind', [['income', 'Income'], ['fixed', 'Fixed cost']], it.kind)}</fieldset>
    <label class="field"><span>Name</span><input name="name" value="${esc(it.name)}" placeholder="e.g. Salary, Rent, Netflix" required></label>
    <div class="field fixed-only" ${it.kind === 'fixed' ? '' : 'hidden'}>
      <label for="grpIn" class="field-label">Group</label>
      <input id="grpIn" name="group" value="${esc(it.kind === 'fixed' && it.name ? fixedGroup(it) : (it.group || ''))}" list="fixed-groups" placeholder="e.g. Rent & housing, School, Other" autocomplete="off">
      <datalist id="fixed-groups">${allGroups().map(g => `<option value="${esc(g)}">`).join('')}</datalist>
      <div class="chips grp-chips">${allGroups().map(g => `<button type="button" class="chip wide-chip" data-grp="${esc(g)}">${esc(g)}</button>`).join('')}</div>
    </div>
    <label class="field"><span>Amount</span><input name="amount" class="amount-input" inputmode="decimal" value="${orig}" placeholder="0.00"></label>
    ${isNew ? '' : `<p class="hint">A new amount applies from ${monthLabel(effFrom)} on — earlier months keep the old amount. To change only one month, tap it in the Month tab.</p>`}
    <label class="field"><span>How often</span><select name="every">${Object.entries(EVERY).map(([v, l]) => `<option value="${v}" ${+v === (it.every || 1) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${repeatField('first', it.kind === 'income' ? 'First comes in on' : 'First taken on', it.start, isNew ? newDay(it.start) : it.day,
      { noDay: 'The day changes — count it once I tick it' })}
    <label class="field"><span>Last time on (optional)</span><input type="date" name="endDate" value="${it.end ? firstDate(it.end, it.day) : ''}"></label>
    <p class="form-error"></p>`;
  openModal(isNew ? (it.kind === 'income' ? 'Add monthly income' : 'Add fixed cost') : 'Edit', body, {
    submitLabel: isNew ? 'Add' : 'Save',
    extraButtons: isNew ? '' : '<button type="button" class="btn danger" data-m="delete">Delete</button>',
    onMount(form) {
      if (isNew) setTimeout(() => form.elements.name.focus(), 50);
      const el = form.elements;
      let groupTouched = !isNew;
      const pickChip = () => $$('.grp-chips .chip', form).forEach(c => c.classList.toggle('sel', c.dataset.grp === el.group.value.trim()));
      $$('.grp-chips .chip', form).forEach(c => (c.onclick = () => { el.group.value = c.dataset.grp; groupTouched = true; pickChip(); }));
      el.group.addEventListener('input', () => { groupTouched = true; pickChip(); });
      el.name.addEventListener('input', () => { if (!groupTouched) { el.group.value = el.name.value.trim() ? fixedGroup({ name: el.name.value }) : ''; pickChip(); } });
      form.addEventListener('change', e => {
        if (e.target.name !== 'kind') return;
        $('.fixed-only', form).hidden = e.target.value !== 'fixed';
        $('.rf-label', form).textContent = e.target.value === 'income' ? 'First comes in on' : 'First taken on';
      });
      const hint = () => repeatHint(form, 'first', +el.every.value || 1);
      form.addEventListener('input', hint);
      form.addEventListener('change', hint);
      hint();
      pickChip();
      $('[data-m=delete]', form)?.addEventListener('click', () => {
        if (confirm(`Delete "${it.name}" completely?\n\nIt also disappears from past months. To stop it from a certain month instead, set a "Last month".`)) {
          Store.del('items', it.id); closeModal(); toast('Deleted');
        }
      });
    },
    onSubmit(fd, form) {
      const amount = parseAmount(fd.amount);
      if (!fd.name.trim()) return formError(form, 'Please enter a name.');
      if (isNaN(amount) || amount < 0) return formError(form, 'Please enter a valid amount.');
      const first = readRepeat(form, 'first');
      if (!first) return formError(form, 'Please pick the first date.');
      if (fd.endDate && !isDate(fd.endDate)) return formError(form, 'The last date looks wrong.');
      if (fd.endDate && fd.endDate < first.date) return formError(form, 'The last date is before the first one.');
      if (fd.kind === 'fixed') markPastPaid(it, first.m, isNew, it.start);
      Object.assign(it, { kind: fd.kind, name: fd.name.trim(), every: +fd.every || 1, start: first.m, end: fd.endDate ? fd.endDate.slice(0, 7) : null, day: first.day });
      if (fd.kind === 'fixed') it.group = (fd.group || '').trim() || fixedGroup({ name: it.name });
      else delete it.group;
      if (isNew) it.amounts = [{ from: it.start, amount }];
      else if (amount !== orig) Model.setAmountFrom(it, effFrom, amount);
      Store.put('items', it);
      toast(isNew ? 'Added' : 'Saved');
    },
  });
}

/* ---------------- Budget ---------------- */
/** stored form of the period choice: null (1st of month), 'pay', or the start day */
function periodValue(kind, day) {
  if (kind === 'pay') return 'pay';
  const d = parseInt(day, 10);
  return kind === 'day' && d >= 2 && d <= 31 ? d : null;
}
/** "from a date" budget form → { period (start day, null if the 1st), start, end (budget months), bad } */
function readBudgetDates(form) {
  const el = form.elements, v = el.periodStart.value, e = el.periodEnd.value;
  if (!isDate(v)) return null;
  // unchanged date keeps its day (a 31st shown as Feb 28 stays the 31st)
  const day = v === el.periodStart.dataset.orig && el.periodStart.dataset.day ? +el.periodStart.dataset.day : +v.slice(8);
  const period = periodValue('day', day);
  const monthOf = d => (period ? Model.budgetMonthOf({ period }, { date: d, month: d.slice(0, 7) }) : d.slice(0, 7));
  const start = monthOf(v), end = isDate(e) ? monthOf(e) : null;
  return { period, start, end, bad: (e && !isDate(e)) || (end && end < start) };
}
function budgetModal(src) {
  const isNew = !src.id;
  const cur = ym();
  const b = isNew
    ? { id: uid(), name: '', emoji: '', every: 1, start: UI.month < cur ? cur : UI.month, end: null, amounts: [], overrides: {} }
    : structuredClone(src);
  const effFrom = isNew ? null : (cur < b.start ? b.start : cur);
  const orig = isNew ? '' : Model.baseAmount(b, effFrom);
  const dayKind = parseInt(b.period, 10) > 1;
  // "from a date" budgets: shown as the date the first period starts and the date the last one ends
  const pStart = dayKind ? Model.budgetPeriod(b, b.start).from : firstDate(b.start, 15);
  const pEnd = dayKind && b.end ? Model.budgetPeriod(b, b.end).to : '';
  const body = `
    <div class="two emoji-row">
      <label class="field"><span>Icon</span><input name="emoji" value="${esc(b.emoji)}" maxlength="8" placeholder="🍔"></label>
      <label class="field"><span>Name</span><input name="name" value="${esc(b.name)}" placeholder="e.g. Food, Going out" required></label>
    </div>
    <div class="chips">${['🍔', '🛒', '🎉', '🚌', '⛽', '🛍️', '💊', '🐶', '🎁', '☕', '🎮', '✈️'].map(e => `<button type="button" class="chip" data-emoji="${e}">${e}</button>`).join('')}</div>
    <label class="field"><span>Planned per month</span><input name="amount" class="amount-input" inputmode="decimal" value="${orig}" placeholder="0.00"></label>
    ${isNew ? '' : `<p class="hint">A new amount applies from ${monthLabel(effFrom)} on. To change only one month, open the budget in the Month tab.</p>`}
    <fieldset class="field"><legend>Each budget period runs</legend>
      ${segRadio('period', [['month', '1st to end of month'], ['pay', 'Payday to payday'], ['day', 'From a date…']], b.period === 'pay' ? 'pay' : dayKind ? 'day' : 'month')}
    </fieldset>
    <div class="two period-date" ${dayKind ? '' : 'hidden'}>
      <label class="field"><span>First period starts on</span><input type="date" name="periodStart" value="${pStart}" data-orig="${pStart}" data-day="${dayKind ? parseInt(b.period, 10) : ''}"></label>
      <label class="field"><span>Last period ends on (optional)</span><input type="date" name="periodEnd" value="${pEnd}"></label>
    </div>
    <div class="two period-month" ${dayKind ? 'hidden' : ''}>
      <label class="field"><span>First month</span><input type="month" name="start" value="${b.start}"></label>
      <label class="field"><span>Last month (optional)</span><input type="month" name="end" value="${dayKind ? '' : b.end || ''}"></label>
    </div>
    <p class="hint period-preview"></p>
    <label class="toggle"><input type="checkbox" name="rollover" ${b.rollover ? 'checked' : ''}><span><b>Carry over</b> — money not spent in one period is added to the next (and overspending is taken off the next).</span></label>
    <p class="form-error"></p>`;
  openModal(isNew ? 'Add budget' : 'Edit budget', body, {
    submitLabel: isNew ? 'Add' : 'Save',
    extraButtons: isNew ? '' : '<button type="button" class="btn danger" data-m="delete">Delete</button>',
    onMount(form) {
      if (isNew) setTimeout(() => form.elements.name.focus(), 50);
      $$('.chip', form).forEach(c => (c.onclick = () => { form.elements.emoji.value = c.dataset.emoji; }));
      // show which dates the period would cover this month
      const updPeriod = () => {
        const kind = form.querySelector('input[name=period]:checked').value;
        $('.period-date', form).hidden = kind !== 'day';
        $('.period-month', form).hidden = kind === 'day';
        if (kind === 'day') {
          const r = readBudgetDates(form);
          const pv = $('.period-preview', form);
          if (!r) { pv.textContent = 'Pick the date your first period starts — every period then starts on that day of the month.'; return; }
          if (!r.period) { pv.textContent = `Starts on the 1st — that's a normal month (${monthLabel(r.start)} on).`; return; }
          const bb = { period: r.period }, p1 = Model.budgetPeriod(bb, r.start), p2 = Model.budgetPeriod(bb, addMonths(r.start, 1));
          pv.textContent = `Every period starts on day ${r.period}${r.period > 28 ? ' (or the last day of shorter months)' : ''}: ${dateLabel(p1.from)} – ${dateLabel(p1.to)}, then ${dateLabel(p2.from)} – ${dateLabel(p2.to)} …`
            + ` The first one counts as the budget for ${monthLabel(r.start)} (a period belongs to the month it covers most of).`
            + (r.end ? ` Last one: ${dateLabel(Model.budgetPeriod(bb, r.end).from)} – ${fullDate(Model.budgetPeriod(bb, r.end).to)}.` : '');
          return;
        }
        const p = Model.budgetPeriod({ period: periodValue(kind) }, UI.month);
        const noPay = kind === 'pay' && !Model.paydayDate(UI.month);
        $('.period-preview', form).textContent = noPay
          ? 'Set the day your salary comes in ("First comes in on" on your income) — until then it runs from the 1st.'
          : `${monthLabel(UI.month)}: ${fullDate(p.from)} – ${fullDate(p.to)}${p.custom ? '. A period belongs to the month it covers most of.' : ''}`;
      };
      form.addEventListener('input', updPeriod);
      form.addEventListener('change', updPeriod);
      updPeriod();
      $('[data-m=delete]', form)?.addEventListener('click', () => {
        if (confirm(`Delete budget "${b.name}"?\n\nSpending in it moves to "Other spending". To stop it from a certain month instead, set a "Last month".`)) {
          Store.del('budgets', b.id); closeModal(); toast('Deleted');
        }
      });
    },
    onSubmit(fd, form) {
      const amount = parseAmount(fd.amount);
      if (!fd.name.trim()) return formError(form, 'Please enter a name.');
      if (isNaN(amount) || amount < 0) return formError(form, 'Please enter a valid amount.');
      let start = fd.start, end = fd.end || null, period = periodValue(fd.period);
      if (fd.period === 'day') {
        const r = readBudgetDates(form);
        if (!r) return formError(form, 'Please pick the date your first period starts.');
        if (r.bad) return formError(form, 'The last period ends before the first one starts.');
        ({ start, end, period } = r);
      } else {
        if (!isMonth(start)) return formError(form, 'Please choose the first month.');
        if (end && (!isMonth(end) || end < start)) return formError(form, 'Last month looks wrong.');
      }
      Object.assign(b, { name: fd.name.trim(), emoji: fd.emoji.trim(), start, end, rollover: !!fd.rollover, period });
      if (isNew) b.amounts = [{ from: b.start, amount }];
      else if (amount !== orig) Model.setAmountFrom(b, effFrom, amount);
      Store.put('budgets', b);
      toast(isNew ? 'Added' : 'Saved');
    },
  });
}

function budgetMonthModal(id, m = UI.month) {
  const ml = monthLabel(m, true);
  const row = Model.summarize(m).budgets.find(x => x.b.id === id);
  if (!row) return;
  const { b, planned, available, spent, txs } = row;
  const left = r2(available - spent);
  const pct = available > 0 ? Math.max(0, Math.min(100, (spent / available) * 100)) : (spent > 0 ? 100 : 0);
  const carry = carryText(row);
  const body = `
    <div class="budget-hero">
      <div><span class="big">${money(spent)}</span> <span class="muted">of ${money(available)}</span></div>
      <div class="bar ${left < 0 ? 'over' : pct >= 85 ? 'warn' : 'ok'}"><i style="width:${pct}%"></i></div>
      <div class="${left < 0 ? 'neg' : 'pos'}">${left < 0 ? `${money(-left)} over budget` : `${money(left)} left`}</div>
      ${carry ? `<div class="muted small">Planned ${money(planned)}, ${carry}</div>` : ''}
      ${row.custom ? `<div class="muted small">Period: ${esc(periodText(row))}</div>` : ''}
    </div>
    <button type="button" class="btn block" data-action="add-expense" data-budget="${b.id}">+ Add spending</button>
    <div class="list">${txs.length ? txs.map(tx => txRow(tx)).join('') : '<p class="empty">No spending in this budget yet.</p>'}</div>
    <details class="plan-edit" ${row.changed ? 'open' : ''}>
      <summary>Change planned amount${row.changed ? ` (normally ${money(Model.baseAmount(b, m))})` : ''}</summary>
      <label class="field"><span>Planned for ${row.custom ? esc(periodText(row, false)) : monthLabel(m)}</span><input name="amount" inputmode="decimal" value="${planned}"></label>
      <fieldset class="field"><legend>Change applies to</legend>${segRadio('scope', row.custom ? [['month', 'Only this period'], ['future', 'This period and later']] : [['month', `Only ${ml}`], ['future', `${ml} and later`]], 'month')}</fieldset>
      <p class="form-error"></p>
      <button type="submit" class="btn primary">Save amount</button>
    </details>`;
  openModal(`${esc(b.emoji || '')} ${esc(b.name)} · ${esc(row.custom ? periodText(row, false) : ml)}`, body, {
    extraButtons: '<button type="button" class="btn" data-m="edit">Edit budget…</button>',
    onSubmit(fd, form) {
      const a = parseAmount(fd.amount);
      if (isNaN(a) || a < 0) return formError(form, 'Please enter a valid amount.');
      if (a === planned && fd.scope === 'month') return;
      edit('budgets', id, r => { if (fd.scope === 'future') Model.setAmountFrom(r, m, a); else Model.setAmountOnly(r, m, a); });
      toast('Saved');
    },
    onMount(form) { $('[data-m=edit]', form).onclick = () => budgetModal(Store.get('budgets', id)); },
  });
  // openModal adds a Close button when there's no onSubmit; here we have a submit inside <details>, so swap footer button
  const foot = $('#modal .modal-foot .btn.primary');
  if (foot) { foot.type = 'button'; foot.textContent = 'Close'; foot.classList.remove('primary'); foot.onclick = closeModal; }
}

/* ---------------- Credit / installments ---------------- */
function creditModal(src) {
  const isNew = !src.id;
  const c = isNew ? { id: uid(), name: '', total: '', payments: 6, start: UI.month, paid: {} } : structuredClone(src);
  const monthly = c.total ? Model.creditPart(c, 0) : '';
  const cur = ym();
  const progress = isNew ? '' : (() => {
    const left = Model.paymentsLeftFrom(c, cur);
    return `<p class="muted">${left ? `${c.payments - left} of ${c.payments} payments done · ${money(Model.creditRemainingAfter(c, addMonths(cur, -1)))} still to pay` : 'Paid off ✓'}${c.bought ? ` · bought ${dateLabel(c.bought)}` : ''}</p>`;
  })();
  const body = `
    ${progress}
    <label class="field"><span>Name</span><input name="name" value="${esc(c.name)}" placeholder="e.g. Phone, Car loan, Sofa" required></label>
    <div class="two">
      <label class="field"><span>Total to pay</span><input name="total" inputmode="decimal" value="${c.total}" placeholder="0.00"></label>
      <label class="field"><span>Number of payments</span><input name="payments" type="number" inputmode="numeric" min="1" max="600" value="${c.payments}"></label>
    </div>
    <div class="two">
      <label class="field"><span>Per month</span><input name="monthly" inputmode="decimal" value="${monthly}" placeholder="0.00"></label>
    </div>
    ${repeatField('first', 'First payment on', c.start, isNew ? newDay(c.start) : c.day, { noDay: 'The day changes — count it once I tick it' })}
    <p class="hint preview"></p>
    ${isNew ? '<p class="hint">Already paying something off? Enter what is <b>still left</b> to pay, the number of payments left, and the next payment date as the first payment.</p>' : ''}
    <p class="form-error"></p>`;
  openModal(isNew ? 'Add credit / installments' : 'Edit credit', body, {
    submitLabel: isNew ? 'Add' : 'Save',
    extraButtons: isNew ? '' : '<button type="button" class="btn danger" data-m="delete">Delete</button>',
    onMount(form) {
      const el = form.elements;
      if (isNew) setTimeout(() => el.name.focus(), 50);
      const preview = () => {
        const total = parseAmount(el.total.value), n = parseInt(el.payments.value, 10);
        const p = $('.preview', form), first = readRepeat(form, 'first');
        repeatHint(form, 'first', 1, n >= 1 ? n : 0);
        if (total > 0 && n >= 1 && first) {
          const cc = { total, payments: n, start: first.m };
          p.textContent = n === 1 ? `One payment of ${money(total)} in ${monthLabel(cc.start)}.`
            : `${n} × ${money(Model.creditPart(cc, 0))}${Model.creditPart(cc, n - 1) !== Model.creditPart(cc, 0) ? ` (last ${money(Model.creditPart(cc, n - 1))})` : ''} · ${monthLabel(cc.start, true)} – ${monthLabel(Model.creditEnd(cc), true)}`;
        } else p.textContent = '';
      };
      const fromTotal = () => {
        const total = parseAmount(el.total.value), n = parseInt(el.payments.value, 10);
        if (total > 0 && n >= 1) el.monthly.value = Model.creditPart({ total, payments: n }, 0);
        preview();
      };
      el.total.addEventListener('input', fromTotal);
      el.payments.addEventListener('input', fromTotal);
      el.first.addEventListener('input', preview);
      el.firstNoDay.addEventListener('change', preview);
      el.monthly.addEventListener('input', () => {
        const mo = parseAmount(el.monthly.value), n = parseInt(el.payments.value, 10);
        if (mo > 0 && n >= 1) el.total.value = r2(mo * n);
        preview();
      });
      preview();
      $('[data-m=delete]', form)?.addEventListener('click', () => {
        if (confirm(`Delete "${c.name}"? It disappears from all months.`)) { Store.del('credits', c.id); closeModal(); toast('Deleted'); }
      });
    },
    onSubmit(fd, form) {
      const total = parseAmount(fd.total), n = parseInt(fd.payments, 10);
      if (!fd.name.trim()) return formError(form, 'Please enter a name.');
      if (!(total > 0)) return formError(form, 'Please enter the total amount.');
      if (!(n >= 1 && n <= 600)) return formError(form, 'Number of payments must be between 1 and 600.');
      const first = readRepeat(form, 'first');
      if (!first) return formError(form, 'Please pick the date of the first payment.');
      markPastPaid(c, first.m, isNew, c.start);
      Object.assign(c, { name: fd.name.trim(), total, payments: n, start: first.m, day: first.day });
      Store.put('credits', c);
      toast(isNew ? 'Added' : 'Saved');
    },
  });
}

/* ---------------- Example data ---------------- */
function loadExample() {
  const cur = ym(), n = Date.now();
  const start = addMonths(cur, -2), prev = addMonths(cur, -1);
  const day = Math.min(new Date().getDate(), daysInMonth(cur));
  const d = (m, dd) => `${m}-${pad(Math.min(dd, m === cur ? day : daysInMonth(m)))}`;
  const item = (kind, name, amount, extra = {}) => ({ id: uid(), kind, name, every: 1, start, end: null, amounts: [{ from: start, amount }], overrides: {}, paid: {}, updatedAt: n, ...extra });
  const salary = item('income', 'Salary', 2400, { day: 25, paid: { [start]: true, [prev]: true } });
  const items = [
    salary,
    item('fixed', 'Rent', 850, { day: 1, group: 'Rent & housing', paid: { [start]: true, [prev]: true, [cur]: true } }),
    item('fixed', 'Electricity & heating', 95, { day: 15, group: 'Rent & housing', paid: { [start]: true, [prev]: true } }),
    item('fixed', 'School lunches', 48, { day: 5, group: 'School & education' }),
    item('fixed', 'School trip savings', 120, { group: 'School & education', every: 6, start: prev, amounts: [{ from: prev, amount: 120 }] }),
    item('fixed', 'Internet', 35, { group: 'Other' }),
    item('fixed', 'Phone plan', 20, { group: 'Other' }),
    item('fixed', 'Netflix', 13.99, { day: 12, group: 'Subscriptions' }),
    item('fixed', 'Spotify', 10.99, { day: 18, group: 'Subscriptions' }),
    item('fixed', 'Gym', 29.9, { day: 3, group: 'Subscriptions' }),
    item('fixed', 'Car insurance', 420, { group: 'Insurance', every: 12, start: addMonths(cur, 2), amounts: [{ from: addMonths(cur, 2), amount: 420 }] }),
  ];
  for (const it of items) if (it.kind === 'fixed') it.paid = { [start]: true, [prev]: true, ...(it.day && it.day < day - 2 ? { [cur]: true } : {}), ...it.paid };
  const bud = (emoji, name, amount) => ({ id: uid(), emoji, name, every: 1, start, end: null, amounts: [{ from: start, amount }], overrides: {}, updatedAt: n });
  const food = bud('🍔', 'Food', 350), fun = bud('🎉', 'Going out', 120), trans = bud('🚌', 'Transport', 80), shop = bud('🛍️', 'Shopping', 100);
  const tx = (m, dd, name, amount, b, payMonth) => ({ id: uid(), kind: 'expense', name, amount, date: d(m, dd), month: payMonth || m, budgetId: b ? b.id : null, updatedAt: n });
  const txs = [
    tx(prev, 3, 'Groceries', 82.4, food), tx(prev, 10, 'Groceries', 96.1, food), tx(prev, 17, 'Groceries', 101.3, food), tx(prev, 25, 'Groceries', 94.6, food),
    tx(prev, 8, 'Concert', 55, fun), tx(prev, 20, 'Bar', 38.5, fun), tx(prev, 1, 'Monthly bus pass', 49, trans), tx(prev, 14, 'Jacket', 79.9, shop),
    tx(cur, 1, 'Monthly bus pass', 49, trans), tx(cur, 2, 'Groceries', 64.2, food), tx(cur, 6, 'Groceries', 48.75, food),
    tx(cur, 8, 'Restaurant', 42, fun), tx(cur, 9, 'Birthday gift for Sam', 35, null), tx(cur, 10, 'Groceries', 71.1, food),
    tx(cur, 12, 'Haircut', 25, null), tx(cur, 13, 'Cinema', 24, fun), tx(cur, 14, 'Sneakers', 89.99, shop),
    tx(cur, 15, 'Groceries', 72.4, food), tx(cur, 18, 'Headphones (pay next month)', 129, null, addMonths(cur, 1)),
  ];
  // the last purchases of this month haven't been taken by the bank yet
  const recent = [...txs].filter(t => t.month === cur).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 2).map(t => t.id);
  txs.forEach(t => { t.cleared = !recent.includes(t.id); });
  const credits = [
    { id: uid(), name: '📱 New phone', total: 720, payments: 12, start: addMonths(cur, -3), paid: { [addMonths(cur, -3)]: true, [addMonths(cur, -2)]: true, [prev]: true }, updatedAt: n },
    { id: uid(), name: '🛋️ Sofa', total: 600, payments: 4, start: addMonths(cur, 1), paid: {}, updatedAt: n },
  ];
  const data = Store.data;
  data.items.push(...items);
  data.budgets.push(food, fun, trans, shop);
  data.txs.push(...txs);
  data.credits.push(...credits);
  Object.assign(food, { rollover: true, start: prev, amounts: [{ from: prev, amount: 350 }] });
  data.goals.push({ id: uid(), name: 'Summer holiday', emoji: '🏖️', target: 1200, initial: 150, start: cur, deadline: addMonths(cur, 7), monthly: 131.25, put: {}, paid: {}, done: false, updatedAt: n });
  data.wishes.push(
    { id: uid(), name: 'Winter jacket', price: 180, pay: 'once', payments: 1, month: addMonths(cur, 1), updatedAt: n },
    { id: uid(), name: 'Game console', price: 549, pay: 'once', payments: 1, month: null, updatedAt: n },
    { id: uid(), name: 'New laptop', price: 1400, pay: 'split', payments: 10, month: null, updatedAt: n },
  );
  if (!data.settings.balance) data.settings = { ...data.settings, balance: { amount: 1500, month: cur }, updatedAt: n };
  Store.commit();
  toast('Example data added — delete it in Settings when you are ready');
}

/* ---------------- Actions ---------------- */
const actions = {
  tab: el => { UI.tab = el.dataset.tab; render(); window.scrollTo(0, 0); },
  'month-prev': () => { UI.month = addMonths(UI.month, -1); render(); },
  'month-next': () => { UI.month = addMonths(UI.month, 1); render(); },
  'month-today': () => { UI.month = ym(); render(); },
  'goto-month': el => { UI.month = el.dataset.m; UI.tab = 'month'; render(); window.scrollTo(0, 0); },
  'add-expense': el => txModal({ kind: 'expense', budgetId: el.dataset.budget || '' }),
  'add-income-tx': () => txModal({ kind: 'income' }),
  'edit-tx': el => {
    const t = Store.get('txs', el.dataset.id);
    if (!t) return;
    if (isRefund(t)) refundModal(Store.get('txs', t.refundOf), t); else txModal(t);
  },
  'refund-arrived': el => { const t = Store.get('txs', el.dataset.id); if (t) refundModal(t, null, 'arrived'); },
  'toggle-paid': el => {
    let early = false;
    edit('items', el.dataset.id, it => { const m = el.dataset.m || UI.month; early = Model.tick(it, m, Model.isOverdue(it, m)); });
    if (early) toast(`Ticked — counted on ${dateLabel(today())}, the day it really ${Store.get('items', el.dataset.id)?.kind === 'income' ? 'came in' : 'was taken'}`);
  },
  'toggle-tx-cleared': el => {
    const tx = Store.get('txs', el.dataset.id);
    if (!tx) return;
    const taken = tx.cleared === false;
    // also update the button right away (it may sit in an open window that doesn't re-render)
    el.classList.toggle('on', taken);
    el.closest('.row')?.classList.toggle('is-pending', !taken);
    let moved = false;
    edit('txs', tx.id, r => { moved = setTaken(r, taken); });
    toast(taken ? (moved ? 'Taken from your account ✓ — counted today instead of later' : 'Taken from your account ✓')
      : moved ? `Not taken yet — back to ${dateLabel(tx.due ? tx.due.date : tx.date)}` : 'Marked as not taken yet');
    if (el.closest('[data-reopen=balance]')) balanceModal(); // refresh the numbers in the balance window
  },
  'toggle-credit-paid': el => {
    let early = false;
    edit('credits', el.dataset.id, c => { const m = el.dataset.m || UI.month; early = Model.tick(c, m, Model.isOverdue(c, m)); });
    if (early) toast(`Ticked — counted on ${dateLabel(today())}, the day it really was taken`);
  },
  // no re-render: keeps what you typed in the other settings
  theme: el => { Theme.set(el.dataset.themeId); $$('.theme-opt').forEach(b => b.setAttribute('aria-pressed', b === el)); },
  'part-toggle': el => { const k = el.dataset.part; if (UI.parts.has(k)) UI.parts.delete(k); else UI.parts.add(k); render(); },
  'item-month': el => itemMonthModal(el.dataset.id, el.dataset.m || UI.month),
  'budget-open': el => budgetMonthModal(el.dataset.id, el.dataset.m || UI.month),
  'add-item': el => itemModal({ kind: el.dataset.kind }),
  'edit-item': el => { const it = Store.get('items', el.dataset.id); if (it) itemModal(it); },
  'add-budget': () => budgetModal({}),
  'edit-budget': el => { const b = Store.get('budgets', el.dataset.id); if (b) budgetModal(b); },
  'add-credit': () => creditModal({}),
  'edit-credit': el => { const c = Store.get('credits', el.dataset.id); if (c) creditModal(c); },
  'balance-edit': balanceModal,
  'free-info': freeModal,
  'free-forecast': el => freeForecastModal(el.dataset.m),
  'sidebar-toggle': () => { UI.side = !UI.side; try { localStorage.setItem('mm-side-open', UI.side ? '1' : '0'); } catch { /* ignore */ } render(); },
  'arrange-toggle': () => { UI.arrange = !UI.arrange; render(); },
  'card-hide': el => { Layout.hide(el.dataset.cid); render(); toast(`${CARD_NAMES[el.dataset.cid]} moved to the sidebar`); },
  'card-show': el => { Layout.show(el.dataset.cid); if (innerWidth < 1100) { UI.side = false; } render(); toast(`${CARD_NAMES[el.dataset.cid]} added to your view`); },
  'card-up': el => { Layout.step(el.dataset.cid, -1); render(); },
  'card-down': el => { Layout.step(el.dataset.cid, 1); render(); },
  'layout-reset': () => { if (confirm('Put all cards back to where they were at the start?')) { Layout.reset(); render(); toast('Layout reset'); } },
  'toggle-card': el => { Collapsed.toggle(el.dataset.key); render(); },
  'toggle-all': el => { Collapsed.setAll(el.dataset.keys.split(','), el.dataset.close === '1'); render(); },
  'scroll-need': () => {
    if (Layout.zoneOf('need') === 'side' && !UI.side) UI.side = true;
    if (Collapsed.has('month-need')) Collapsed.toggle('month-need');
    render();
    const c = $('#needCard'); if (c) window.scrollTo({ top: c.getBoundingClientRect().top + window.scrollY - 70, behavior: 'smooth' }); },
  'add-goal': () => goalModal({}),
  'edit-goal': el => { const g = Store.get('goals', el.dataset.id); if (g) goalModal(g); },
  'goal-month': el => goalMonthModal(el.dataset.id),
  'goal-add': el => goalDepositModal(el.dataset.id),
  'toggle-goal-paid': el => edit('goals', el.dataset.id, g => { const m = el.dataset.m || UI.month; Model.tick(g, m, Model.isOverdue(g, m)); }),
  'add-wish': () => wishModal({}),
  'edit-wish': el => { const w = Store.get('wishes', el.dataset.id); if (w) wishModal(w); },
  'wish-plan': el => {
    const m = el.dataset.m || null;
    let when = '';
    edit('wishes', el.dataset.id, w => { setWishMonth(w, m); when = m ? wishWhen(w) : ''; });
    toast(m ? `Planned for ${when}` : 'Not planned any more');
  },
  'wish-bought': el => {
    const w = Store.get('wishes', el.dataset.id);
    if (!w) return;
    const split = w.pay === 'split' && w.payments > 1;
    txModal({ kind: 'expense', name: w.name, amount: w.price, pay: split ? 'split' : 'now', payments: split ? w.payments : 3, fromWish: w.id, date: today() });
  },
  'example-data': loadExample,
  'clear-balance': () => { Store.setSettings({ balance: null }); toast('Cleared'); },
  'sync-now': () => { if (Sync.enabled()) Sync.run(); else { UI.tab = 'settings'; render(); } },
  'sync-disconnect': () => {
    if (confirm('Disconnect this device from sync? Your data stays on this device.')) { Sync.disconnect(); render(); toast('Disconnected'); }
  },
  install: async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice.catch(() => {});
    deferredInstall = null; render();
  },
  export: () => {
    const file = transferFile();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    setTransferInfo({ savedAt: Date.now() });
    toast('Transfer file saved to your downloads');
    if (UI.tab === 'settings') render();
  },
  'share-file': async () => {
    try {
      await navigator.share({ files: [transferFile()], title: 'Money Manager data' });
      setTransferInfo({ savedAt: Date.now() });
      render();
    } catch (e) { if (e.name !== 'AbortError') toast('Sharing failed: ' + e.message); }
  },
  import: () => { const f = $('#importFile'); f.dataset.mode = 'replace'; f.click(); },
  'import-merge': () => { const f = $('#importFile'); f.dataset.mode = 'merge'; f.click(); },
  reset: () => {
    if (confirm(`Delete ALL data${Sync.enabled() ? ' on all synced devices' : ''}? This can't be undone (download a backup first if unsure).`)) {
      replaceAll(emptyData()); UI.month = ym(); toast('All data deleted');
    }
  },
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (!fn) return;
  e.preventDefault();
  fn(el, e);
});
document.addEventListener('click', e => { const c = e.target.closest('[data-hist]'); if (c) showHist(c.dataset.hist); });
/* ---- drag & drop cards (mouse): grab ⠿, drop into a column, the top area or the sidebar ---- */
(() => {
  let dragId = null, ph = null;
  const cleanup = () => {
    if (ph) ph.remove();
    ph = null; dragId = null;
    $$('.dcard.dragging').forEach(d => d.classList.remove('dragging'));
    $$('.dcard[draggable]').forEach(d => d.removeAttribute('draggable'));
    document.body.classList.remove('is-dragging');
    $$('.zone.drop-over').forEach(z => z.classList.remove('drop-over'));
  };
  // only the ⠿ handle starts a drag, so text and buttons inside cards keep working
  document.addEventListener('mousedown', e => { const g = e.target.closest('.dc-grip'); if (g) g.closest('.dcard').setAttribute('draggable', 'true'); });
  document.addEventListener('mouseup', () => { if (!dragId) $$('.dcard[draggable]').forEach(d => d.removeAttribute('draggable')); });
  document.addEventListener('dragstart', e => {
    const dc = e.target.closest && e.target.closest('.dcard[draggable]');
    if (!dc) return;
    dragId = dc.dataset.cid;
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', dragId); } catch { /* ignore */ }
    setTimeout(() => dc.classList.add('dragging'), 0);
    document.body.classList.add('is-dragging');
    ph = document.createElement('div');
    ph.className = 'drop-ph';
  });
  document.addEventListener('dragover', e => {
    if (!dragId) return;
    const z = e.target.closest('[data-zone]');
    if (!z) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    $$('.zone.drop-over').forEach(x => x !== z && x.classList.remove('drop-over'));
    z.classList.add('drop-over');
    // put the placeholder before the first card whose middle is below the mouse
    const cardsIn = [...z.querySelectorAll(':scope > .dcard:not(.dragging)')];
    const before = cardsIn.find(c => { const r = c.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
    if (before) { if (ph.nextSibling !== before) z.insertBefore(ph, before); }
    else if (ph.parentNode !== z || ph.nextSibling !== z.querySelector(':scope > .zone-empty')) z.insertBefore(ph, z.querySelector(':scope > .zone-empty'));
  });
  document.addEventListener('drop', e => {
    if (!dragId) return;
    const z = e.target.closest('[data-zone]');
    if (!z || !ph || ph.parentNode !== z) { cleanup(); return; }
    e.preventDefault();
    let index = 0;
    for (const child of z.children) { if (child === ph) break; if (child.classList.contains('dcard') && !child.classList.contains('dragging')) index++; }
    const id = dragId, zone = z.dataset.zone, from = Layout.zoneOf(id);
    Layout.move(id, zone, index);
    if (zone === 'side' && from !== 'side') Collapsed.setAll([CARD_KEYS[id]], true);
    if (zone !== 'side' && from === 'side') Collapsed.setAll([CARD_KEYS[id]], false);
    cleanup();
    render();
  });
  document.addEventListener('dragend', cleanup);
})();

// donut: hover (mouse) or tap (phone) a slice / legend row for its details
document.addEventListener('click', e => { const s = e.target.closest('[data-seg]'); if (s) showDonut(s.dataset.seg); });
document.addEventListener('mouseover', e => { const s = e.target.closest('[data-seg]'); if (s) showDonut(s.dataset.seg); });
document.addEventListener('mouseout', e => { const s = e.target.closest('[data-seg]'); if (s && !s.contains(e.relatedTarget)) clearDonut(); });
document.addEventListener('mouseover', e => { const c = e.target.closest('[data-hist]'); if (c && !c.classList.contains('sel')) showHist(c.dataset.hist); });
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button][data-action]')) { e.preventDefault(); e.target.click(); }
});

document.addEventListener('submit', async e => {
  const form = e.target;
  if (!form.id || !$('#view').contains(form)) return;
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(form));
  if (document.activeElement) document.activeElement.blur();
  if (form.id === 'genForm') {
    const currency = (fd.currency || '').trim().toUpperCase();
    try { new Intl.NumberFormat(undefined, { style: 'currency', currency }); } catch { return formError(form, 'Unknown currency code (use 3 letters like EUR, USD, CHF).'); }
    Store.setSettings({ currency, locale: fd.locale });
    toast('Saved');
  } else if (form.id === 'balForm') {
    const amount = parseAmount(fd.amount);
    if (isNaN(amount)) return formError(form, 'Please enter an amount.');
    if (!isMonth(fd.month)) return formError(form, 'Please choose a month.');
    Store.setSettings({ balance: { amount, month: fd.month } });
    toast('Saved');
  } else if (form.id === 'calStartForm') {
    const amount = parseAmount(fd.amount);
    if (isNaN(amount)) { toast('Please enter an amount'); return; }
    Store.setSettings({ balance: { amount, month: form.dataset.m } });
    toast(`Saved — starting with ${money(amount)} on ${dayDate(form.dataset.m, 1)}`);
  } else if (form.id === 'cushionForm') {
    const c = parseAmount(fd.cushion || '0');
    if (isNaN(c) || c < 0) { toast('Please enter a valid amount'); return; }
    Store.setSettings({ cushion: c || 0 });
    toast(c ? `Keeping at least ${money(c)}` : 'No cushion');
  } else if (form.id === 'syncForm') {
    const token = (fd.token || '').trim();
    if (!token) return formError(form, 'Please paste your GitHub token.');
    Sync.connect(token, fd.passphrase || '');
    render();
  }
});

document.addEventListener('change', e => {
  if (e.target.id !== 'carryToggle') return;
  Store.setSettings({ carryOver: e.target.checked });
  toast(e.target.checked ? 'Leftover money now carries to the next month' : 'Each month now starts from zero');
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'importFile' || !e.target.files[0]) return;
  try {
    const obj = JSON.parse(await e.target.files[0].text());
    if (!obj || !COLLS.some(k => Array.isArray(obj[k]))) throw new Error('This is not a Money Manager file.');
    if (e.target.dataset.mode === 'merge') {
      const n = mergeIn(obj);
      setTransferInfo({ loadedAt: Date.now() });
      render();
      toast(n ? `Loaded — ${n} new or changed ${n === 1 ? 'entry' : 'entries'}` : 'Loaded — everything was already up to date');
    } else if (confirm('Replace ALL data on this device with this backup?')) {
      replaceAll(obj); toast('Backup restored');
    }
  } catch (err) { alert('Could not restore: ' + err.message); }
  e.target.value = '';
});

document.addEventListener('focusout', () => setTimeout(() => { if (pendingRender) render(true); }, 0));

// swipe left/right on the month view to change month
(() => {
  let sx = 0, sy = 0, st = 0;
  const main = $('#view');
  main.addEventListener('touchstart', e => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = Date.now(); }, { passive: true });
  main.addEventListener('touchend', e => {
    if (UI.tab !== 'month' || $('#modal').open || (UI.side && innerWidth < 1100)) return;
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 70 && Math.abs(dy) < 50 && Date.now() - st < 600) {
      UI.month = addMonths(UI.month, dx < 0 ? 1 : -1); render();
    }
  }, { passive: true });
})();

window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; if (UI.tab === 'settings') render(); });

// keep "this month" correct if the app stays open over midnight at month end
let lastMonth = ym();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (ym() !== lastMonth) { if (UI.month === lastMonth) UI.month = ym(); lastMonth = ym(); render(); }
});

/* ---------------- Start ---------------- */
Store.load();
Sync.onChange = renderSyncPill;
render();
Sync.init();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW registration failed', err));
}
