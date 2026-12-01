/* Jackpot-Statistik – Eurojackpot-Archiv, Statistik und Tipp-Generator. Läuft komplett auf dem Gerät. */
"use strict";

const APP_VERSION = "1.1 (01.12.2026)";
const KEY = "ej.v1";
const RULES_2022 = "2022-03-25";      // seitdem Eurozahlen 2 aus 12, Ziehung Di + Fr
const EURO10 = "2014-10-10";          // 2 aus 10 (vorher 2 aus 8)
const CLASSES = [[5,2],[5,1],[5,0],[4,2],[4,1],[3,2],[4,0],[2,2],[3,1],[3,0],[1,2],[2,1]];

const $ = (s) => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const fmtInt = (n) => n.toLocaleString("de-DE");
const WD = ["So","Mo","Di","Mi","Do","Fr","Sa"];
const parseISO = (s) => { const [y,m,d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const fmtDate = (s, long) => { const d = parseISO(s); return (long ? WD[d.getDay()] + ", " : "") + d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }); };
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
const nums = (s) => (String(s).match(/\d+/g) || []).map(Number);
const euroMax = (iso) => iso >= RULES_2022 ? 12 : iso >= EURO10 ? 10 : 8;
const C = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return Math.round(r); };

/* ------------------------------------------------------------ Speicher */
const DEFAULTS = {
  manual: [], tips: [], official: null,
  settings: { strategy: "mix", window: "all", strength: 1, count: 5, unpopular: true, sum: true, oddeven: true,
              lowhigh: false, runs: true, decades: true, nohistory: true, fixMain: [], exMain: [], fixEuro: [], exEuro: [] },
  ui: { stWindow: "all", stMode: "freq" },
};
let db = load();
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null");
    if (raw) return { ...DEFAULTS, ...raw, settings: { ...DEFAULTS.settings, ...raw.settings }, ui: { ...DEFAULTS.ui, ...raw.ui } };
  } catch (e) { /* leer */ }
  return JSON.parse(JSON.stringify(DEFAULTS));
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { toast("Speichern nicht möglich"); } }

function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove("show"), 2600); }

/* ------------------------------------------------------------ Daten */
let DRAWS = [];   // aufsteigend: {d, n:[5], e:[2], manual?}
function mergeDraws() {
  const map = new Map();
  for (const m of db.manual) map.set(m.d, { ...m, manual: true });
  for (const o of (db.official?.draws || [])) map.set(o.d, o);
  DRAWS = [...map.values()].sort((a, b) => a.d < b.d ? -1 : 1);
  // Handeinträge, die jetzt offiziell vorliegen, aufräumen
  const off = new Set((db.official?.draws || []).map((x) => x.d));
  const before = db.manual.length;
  db.manual = db.manual.filter((m) => !off.has(m.d));
  if (db.manual.length !== before) save();
}

async function refresh(manual) {
  const btn = $("#refresh"); btn.classList.add("spin");
  try {
    const r = await fetch("data/draws.json?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const data = await r.json();
    const oldLast = DRAWS.length ? DRAWS[DRAWS.length - 1].d : null;
    refresh.at = new Date();
    db.official = data; save(); mergeDraws(); renderAll();
    const newLast = DRAWS.length ? DRAWS[DRAWS.length - 1].d : null;
    if (manual) toast(newLast && newLast !== oldLast ? "Neue Ziehung vom " + fmtDate(newLast) + " geladen" : "Alles aktuell");
  } catch (e) {
    if (manual) toast("Keine Verbindung – zeige gespeicherte Daten");
  } finally { btn.classList.remove("spin"); }
}

/* ------------------------------------------------------------ Statistik */
function windowDraws(w) {
  if (w === "all") return DRAWS;
  if (w === "since22") return DRAWS.filter((x) => x.d >= RULES_2022);
  return DRAWS.slice(-Number(w));
}
function stats(list, euro) {
  const max = euro ? 12 : 50, k = euro ? 2 : 5;
  const src = euro ? list.filter((x) => x.d >= RULES_2022) : list;
  const freq = Array(max + 1).fill(0), gap = Array(max + 1).fill(src.length);
  src.forEach((x, i) => { for (const v of (euro ? x.e : x.n)) { freq[v]++; gap[v] = src.length - 1 - i; } });
  return { freq, gap, n: src.length, expected: src.length * k / max, expGap: max / k, max };
}
function pairStats(list) {
  const m = new Map();
  for (const x of list) for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) { const key = x.n[i] * 100 + x.n[j]; m.set(key, (m.get(key) || 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, c]) => [Math.floor(k / 100), k % 100, c]);
}
function sumRange(list) {
  const s = list.map((x) => x.n.reduce((a, b) => a + b, 0)).sort((a, b) => a - b);
  if (s.length < 20) return [80, 175];
  return [s[Math.floor(s.length * 0.1)], s[Math.ceil(s.length * 0.9) - 1]];
}

/* ------------------------------------------------------------ Generator */
function weights(st, strategy, strength, unpopular, isEuro) {
  const w = Array(st.max + 1).fill(0);
  const k = [0, 0.8, 1.6, 2.6][strength];
  for (let i = 1; i <= st.max; i++) {
    const hot = st.n ? (st.freq[i] + 1) / (st.expected + 1) : 1;
    const due = st.n ? (st.gap[i] + 1) / (st.expGap + 1) : 1;
    let v = 1;
    if (strategy === "hot") v = Math.pow(hot, k * 2);
    else if (strategy === "cold") v = Math.pow(1 / hot, k * 2);
    else if (strategy === "overdue") v = Math.pow(due, k * 0.8);
    else if (strategy === "mix") v = Math.pow(hot, k) * Math.pow(due, k * 0.4);
    if (unpopular && !isEuro && i > 31) v *= 1.6;
    if (unpopular && !isEuro && (i === 7 || i === 3 || i === 11 || i === 13 || i === 19)) v *= 0.8;
    w[i] = Math.max(v, 1e-6);
  }
  return w;
}
function pickWeighted(w, count, fixed, excluded) {
  const out = [...fixed];
  const pool = [];
  for (let i = 1; i < w.length; i++) if (!fixed.includes(i) && !excluded.includes(i)) pool.push(i);
  while (out.length < count && pool.length) {
    const total = pool.reduce((a, i) => a + w[i], 0);
    let r = Math.random() * total, idx = 0;
    for (; idx < pool.length - 1; idx++) { r -= w[pool[idx]]; if (r <= 0) break; }
    out.push(pool.splice(idx, 1)[0]);
  }
  return out.sort((a, b) => a - b);
}
function checks(n, s, range, histSet) {
  const sum = n.reduce((a, b) => a + b, 0);
  const odd = n.filter((x) => x % 2).length, low = n.filter((x) => x <= 25).length;
  let run = 1, maxRun = 1; for (let i = 1; i < 5; i++) { run = n[i] === n[i - 1] + 1 ? run + 1 : 1; maxRun = Math.max(maxRun, run); }
  const dec = {}; n.forEach((x) => { const d = Math.floor((x - 1) / 10); dec[d] = (dec[d] || 0) + 1; });
  const diffs = n.slice(1).map((x, i) => x - n[i]);
  const arith = diffs.every((d) => d === diffs[0]);
  const fails = [];
  if (s.sum && (sum < range[0] || sum > range[1])) fails.push("sum");
  if (s.oddeven && (odd < 2 || odd > 3)) fails.push("oddeven");
  if (s.lowhigh && (low < 2 || low > 3)) fails.push("lowhigh");
  if (s.runs && maxRun > 2) fails.push("runs");
  if (s.decades && Math.max(...Object.values(dec)) > 2) fails.push("decades");
  if (s.unpopular && (arith || n.filter((x) => x <= 31).length === 5)) fails.push("unpopular");
  return { fails, sum, odd, low, maxRun };
}
function generate() {
  const s = db.settings;
  if (!DRAWS.length && s.strategy !== "random") toast("Noch keine Ziehungen geladen – nutze reinen Zufall");
  const list = windowDraws(s.window);
  const stM = stats(list, false), stE = stats(DRAWS, true);
  const wM = weights(stM, s.strategy, s.strength, s.unpopular, false);
  const wE = weights(stE, s.strategy, s.strength, false, true);
  const range = sumRange(DRAWS);
  const hist = new Set(DRAWS.map((x) => x.n.join(",") + "|" + x.e.join(",")));
  if (s.fixMain.length > 5 || s.fixEuro.length > 2) { toast("Zu viele feste Zahlen"); return []; }
  if (50 - s.exMain.length < 5 || 12 - s.exEuro.length < 2) { toast("Zu viele Zahlen ausgeschlossen"); return []; }
  const tips = [], seen = new Set();
  for (let t = 0; t < s.count; t++) {
    let best = null;
    for (let tries = 0; tries < 6000; tries++) {
      const n = pickWeighted(wM, 5, s.fixMain, s.exMain);
      const e = pickWeighted(wE, 2, s.fixEuro, s.exEuro);
      const key = n.join(",") + "|" + e.join(",");
      if (seen.has(key)) continue;
      const c = checks(n, s, range, hist);
      if (s.nohistory && hist.has(key)) c.fails.push("history");
      if (!best || c.fails.length < best.c.fails.length) best = { n, e, c, key };
      if (!c.fails.length) break;
    }
    if (best) { seen.add(best.key); tips.push(best); }
  }
  return tips.map((t) => ({ ...t, stM, stE, range }));
}

/* ------------------------------------------------------------ Gewinnprüfung */
function match(tip, draw) {
  const k = tip.n.filter((x) => draw.n.includes(x)).length, j = tip.e.filter((x) => draw.e.includes(x)).length;
  const cls = CLASSES.findIndex(([a, b]) => a === k && b === j);
  return { k, j, cls: cls >= 0 ? cls + 1 : 0 };
}
function history(tip, from) {
  const res = Array(13).fill(0); let last = null;
  for (const d of DRAWS) { if (from && d.d < from) continue; const m = match(tip, d); if (m.cls) { res[m.cls]++; last = { d: d.d, ...m }; } }
  return { res, last };
}

/* ------------------------------------------------------------ Darstellung: Bausteine */
function ballsHTML(n, e, draw, small) {
  const c = small ? " sm" : "";
  const b = (v, eu) => {
    let x = "";
    if (draw) x = (eu ? draw.e : draw.n).includes(v) ? " hit" : "";
    return `<span class="ball${eu ? " e" : ""}${c}${x}">${v}</span>`;
  };
  return `<div class="balls">${n.map((v) => b(v, false)).join("")}<span class="sep"></span>${e.map((v) => b(v, true)).join("")}</div>`;
}
function nextDraw(now = new Date()) {
  // Ziehung Di und Fr; Ergebnisse ca. 21 Uhr deutscher Zeit
  for (let i = 0; i < 8; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, 21, 0, 0);
    if ((d.getDay() === 2 || d.getDay() === 5) && d > now) return d;
  }
}

/* ------------------------------------------------------------ Aktuell */
function renderHome() {
  const L = DRAWS[DRAWS.length - 1];
  const box = $("#home-latest");
  if (!L) {
    box.innerHTML = `<h2>Letzte Ziehung</h2><div class="empty">Noch keine Ziehungen geladen.<br>Oben auf ⟳ tippen oder unter „Mehr“ von Hand eintragen.</div>`;
  } else {
    const upd = db.official?.updated ? new Date(db.official.updated).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "–";
    box.innerHTML = `<h2>Letzte Ziehung</h2><div class="big-date">${fmtDate(L.d, true)}${L.manual ? ' <span class="badge">von Hand</span>' : ""}</div>
      ${ballsHTML(L.n, L.e)}<p class="small muted">Summe ${L.n.reduce((a, b) => a + b, 0)} · Archiv: ${fmtInt(DRAWS.length)} Ziehungen · Stand ${upd}</p>`;
  }
  const nd = nextDraw();
  const tick = () => {
    const ms = nd - new Date();
    if (ms <= 0) { renderHome(); return; }
    const h = Math.floor(ms / 3.6e6), m = Math.floor(ms % 3.6e6 / 6e4), s = Math.floor(ms % 6e4 / 1000);
    const t = $("#cd"); if (t) t.textContent = (h >= 24 ? Math.floor(h / 24) + " T " + (h % 24) + " h " : h + " h ") + String(m).padStart(2, "0") + " min" + (h < 1 ? " " + String(s).padStart(2, "0") + " s" : "");
  };
  $("#home-next").innerHTML = `<h2>Nächste Ziehung</h2><div class="big-date">${WD[nd.getDay()]}, ${nd.toLocaleDateString("de-DE")} · ca. 21 Uhr</div>
    <div class="countdown" id="cd"></div><p class="small muted">Annahmeschluss meist 19 Uhr (je nach Bundesland). Die Zahlen werden etwa 30–90 Minuten nach der Ziehung automatisch ins Archiv übernommen.</p>`;
  tick(); clearInterval(renderHome.t); renderHome.t = setInterval(tick, 1000);

  const mt = $("#home-mytips");
  if (!db.tips.length || !L) { mt.style.display = "none"; return; }
  mt.style.display = "";
  mt.innerHTML = `<h2>Meine Tipps – letzte Ziehung</h2>` + db.tips.map((t) => {
    const m = match(t, L);
    return `<div class="tip">${t.label ? `<b class="small">${esc(t.label)}</b>` : ""}${ballsHTML(t.n, t.e, L, true)}
      <div class="tip-meta"><span class="chip ${m.cls ? "ok" : ""}">${m.k} + ${m.j} richtig${m.cls ? " · Gewinnklasse " + m.cls : ""}</span></div></div>`;
  }).join("");
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ------------------------------------------------------------ Tipps */
const STRENGTH = ["aus (gleich verteilt)", "sanft", "mittel", "stark"];
function bindSettings() {
  const s = db.settings;
  const map = { strategy: "#s-strategy", window: "#s-window", strength: "#s-strength", count: "#s-count" };
  for (const [k, sel] of Object.entries(map)) {
    const e = $(sel); e.value = s[k];
    e.addEventListener("input", () => { s[k] = k === "strength" || k === "count" ? Math.max(Number(e.min) || 0, Math.min(Number(e.max), Number(e.value) || 1)) : e.value; save(); $("#s-strength-l").textContent = STRENGTH[s.strength]; });
  }
  $("#s-strength-l").textContent = STRENGTH[s.strength];
  for (const k of ["unpopular", "sum", "oddeven", "lowhigh", "runs", "decades", "nohistory"]) {
    const e = $("#s-" + k); e.checked = !!s[k]; e.addEventListener("change", () => { s[k] = e.checked; save(); });
  }
  renderPick();
  $("#pick-reset").addEventListener("click", () => { s.fixMain = []; s.exMain = []; s.fixEuro = []; s.exEuro = []; save(); renderPick(); });
  $("#gen").addEventListener("click", () => renderGen(generate()));
}
function renderPick() {
  const s = db.settings;
  const build = (box, max, fix, ex, limit) => {
    box.innerHTML = "";
    for (let i = 1; i <= max; i++) {
      const b = el("button", fix.includes(i) ? "fix" : ex.includes(i) ? "ex" : "", i);
      b.addEventListener("click", () => {
        if (fix.includes(i)) { fix.splice(fix.indexOf(i), 1); ex.push(i); }
        else if (ex.includes(i)) ex.splice(ex.indexOf(i), 1);
        else { if (fix.length >= limit) { toast(`Höchstens ${limit} feste Zahlen`); return; } fix.push(i); }
        save(); renderPick();
      });
      box.appendChild(b);
    }
  };
  build($("#pick-main"), 50, s.fixMain, s.exMain, 4);
  $("#pick-euro").classList.add("euro");
  build($("#pick-euro"), 12, s.fixEuro, s.exEuro, 1);
}
const FAIL_TXT = { sum: "Summe außerhalb", oddeven: "Gerade/Ungerade", lowhigh: "Klein/Groß", runs: "Zahlenfolge", decades: "Zehnerbereich", unpopular: "beliebtes Muster", history: "schon gezogen" };
function renderGen(tips) {
  const out = $("#gen-out");
  if (!tips.length) { out.innerHTML = ""; return; }
  const s = db.settings;
  const card = el("div", "card");
  card.innerHTML = `<h2>Deine Tipps</h2><p class="small muted">Strategie: ${$("#s-strategy").selectedOptions[0].text}, Zeitraum: ${$("#s-window").selectedOptions[0].text}, Gewichtung ${STRENGTH[s.strength]}. Typische Summe: ${tips[0].range[0]}–${tips[0].range[1]}.</p>`;
  tips.forEach((t) => {
    const row = el("div", "tip");
    const hotN = t.n.filter((v) => t.stM.n && t.stM.freq[v] > t.stM.expected).length;
    const dueN = t.n.filter((v) => t.stM.n && t.stM.gap[v] >= 15).length;
    row.innerHTML = ballsHTML(t.n, t.e) + `<div class="tip-meta">
      <span class="chip">Summe ${t.c.sum}</span><span class="chip">${t.c.odd} ungerade / ${5 - t.c.odd} gerade</span>
      <span class="chip">${t.c.low} klein / ${5 - t.c.low} groß</span>
      ${t.stM.n ? `<span class="chip">${hotN} von 5 öfter als Schnitt</span><span class="chip">${dueN} lange nicht gezogen</span>` : ""}
      ${t.c.fails.map((f) => `<span class="chip bad">${FAIL_TXT[f]}</span>`).join("")}</div>`;
    const acts = el("div", "tip-actions");
    const sv = el("button", "btn ghost small", "☆ Speichern");
    sv.addEventListener("click", () => { addTip(t.n, t.e, ""); sv.textContent = "★ Gespeichert"; sv.disabled = true; });
    const bt = el("button", "btn ghost small", "Rückblick");
    bt.addEventListener("click", () => { const h = history(t); bt.replaceWith(el("div", "small muted", backtestText(h))); });
    acts.append(sv, bt); row.appendChild(acts); card.appendChild(row);
  });
  const all = el("button", "btn ghost wide", "Alle als Text kopieren");
  all.addEventListener("click", async () => {
    const txt = tips.map((t, i) => `Tipp ${i + 1}: ${t.n.join(" ")} | Euro ${t.e.join(" ")}`).join("\n");
    try { await navigator.clipboard.writeText(txt); toast("Kopiert"); } catch (e) { prompt("Zum Kopieren:", txt); }
  });
  card.appendChild(all);
  card.appendChild(el("p", "small muted", "Hinweis: Diese Auswahl macht einen Gewinn nicht wahrscheinlicher – jede Kombination hat dieselbe Chance. Sie hilft nur, überlegter zu tippen und bei „Beliebte Zahlen meiden“ seltener teilen zu müssen."));
  out.innerHTML = ""; out.appendChild(card);
  card.scrollIntoView({ behavior: "smooth", block: "start" });
}
function backtestText(h) {
  const wins = h.res.reduce((a, b) => a + b, 0);
  if (!DRAWS.length) return "Keine Ziehungen im Archiv.";
  const best = h.res.findIndex((x, i) => i > 0 && x > 0);
  return `In ${fmtInt(DRAWS.length)} bisherigen Ziehungen ${wins}× gewonnen` + (best > 0 ? `, beste Klasse ${best}` : "") + (h.last ? ` (zuletzt ${fmtDate(h.last.d)}: ${h.last.k}+${h.last.j})` : "") + ".";
}

/* ------------------------------------------------------------ Statistik-Ansicht */
function seqColor(t) {
  // t in [0,1] -> Farbe zwischen --seq0 und --seq1 (ein Farbton, hell -> dunkel)
  const cs = getComputedStyle(document.documentElement);
  const a = hex(cs.getPropertyValue("--seq0")), b = hex(cs.getPropertyValue("--seq1"));
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const lum = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
  return { bg: `rgb(${c.join(",")})`, fg: lum > 0.55 ? "#1b2233" : "#ffffff" };
}
const hex = (h) => { h = h.trim().replace("#", ""); return [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16)); };
function renderStats() {
  const w = db.ui.stWindow, mode = db.ui.stMode;
  document.querySelectorAll("#st-window button").forEach((b) => b.classList.toggle("on", b.dataset.w === w));
  document.querySelectorAll("#st-mode button").forEach((b) => b.classList.toggle("on", b.dataset.m === mode));
  const list = windowDraws(w);
  if (!list.length) { $("#st-info").textContent = "Noch keine Ziehungen geladen."; ["#st-main","#st-euro","#st-top","#st-pairs","#st-dist"].forEach((s) => $(s).innerHTML = ""); return; }
  $("#st-info").textContent = `${fmtInt(list.length)} Ziehungen vom ${fmtDate(list[0].d)} bis ${fmtDate(list[list.length - 1].d)}. Erwartet je Zahl: ${(list.length / 10).toLocaleString("de-DE", { maximumFractionDigits: 1 })}×.`;
  const sM = stats(list, false), sE = stats(list, true);
  heat($("#st-main"), sM, mode, false);
  heat($("#st-euro"), sE, mode, true);
  $("#st-main-legend").innerHTML = mode === "freq" ? `<span>selten</span><span class="bar"></span><span>häufig</span>` : `<span>kürzlich</span><span class="bar"></span><span>lange nicht</span>`;

  const order = (arr, dir) => arr.map((v, i) => [i, v]).slice(1).sort((a, b) => dir * (b[1] - a[1]) || a[0] - b[0]);
  const col = (title, items, label) => `<div><h3>${title}</h3><div class="balls">${items.slice(0, 6).map(([i, v]) => `<span title="${label(v)}" class="ball sm">${i}</span>`).join("")}</div><div class="small muted">${items.slice(0, 6).map(([, v]) => label(v)).join(" · ")}</div></div>`;
  $("#st-top").innerHTML = `<div class="cols">${col("Am häufigsten", order(sM.freq, 1), (v) => v + "×")}${col("Am seltensten", order(sM.freq, -1), (v) => v + "×")}${col("Am längsten nicht", order(sM.gap, 1), (v) => v)}</div>
    <p class="small muted">Rechts: Anzahl Ziehungen seit dem letzten Erscheinen.</p>`;

  const pairs = pairStats(list);
  const pmax = pairs[0]?.[2] || 1;
  $("#st-pairs").innerHTML = `<div class="bars">${pairs.map(([a, b, c]) => `<span>${a} + ${b}</span><div class="track"><div class="fill" style="width:${c / pmax * 100}%"></div></div><span class="v">${c}×</span>`).join("")}</div>`;

  const sums = {}; const odd = Array(6).fill(0); const low = Array(6).fill(0);
  for (const x of list) {
    const s = x.n.reduce((a, b) => a + b, 0); const bin = Math.min(220, Math.floor(s / 20) * 20); sums[bin] = (sums[bin] || 0) + 1;
    odd[x.n.filter((v) => v % 2).length]++; low[x.n.filter((v) => v <= 25).length]++;
  }
  const bars = (rows) => { const m = Math.max(...rows.map((r) => r[1]), 1); return `<div class="bars">${rows.map(([l, v]) => `<span>${l}</span><div class="track"><div class="fill" style="width:${v / m * 100}%"></div></div><span class="v">${(v / list.length * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} %</span>`).join("")}</div>`; };
  const sr = sumRange(list);
  $("#st-dist").innerHTML = `<h3 class="small">Summe der 5 Gewinnzahlen (typisch ${sr[0]}–${sr[1]})</h3>` +
    bars(Object.keys(sums).map(Number).sort((a, b) => a - b).map((b) => [`${b}–${b + 19}`, sums[b]])) +
    `<h3 class="small">Ungerade Zahlen pro Ziehung</h3>` + bars(odd.map((v, i) => [`${i} ungerade`, v])) +
    `<h3 class="small">Kleine Zahlen (1–25) pro Ziehung</h3>` + bars(low.map((v, i) => [`${i} klein`, v]));
}
function heat(box, st, mode, euro) {
  box.innerHTML = "";
  const vals = st.freq.slice(1).map((f, i) => mode === "freq" ? f : st.gap[i + 1]);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  for (let i = 1; i <= st.max; i++) {
    const v = vals[i - 1], t = hi > lo ? (v - lo) / (hi - lo) : 0.5;
    const c = seqColor(t);
    const b = el("button", "", `<b>${i}</b><i>${v}${mode === "freq" ? "×" : ""}</i>`);
    b.style.background = c.bg; b.style.color = c.fg;
    b.setAttribute("aria-label", `Zahl ${i}: ${st.freq[i]}× gezogen, seit ${st.gap[i]} Ziehungen nicht`);
    b.addEventListener("click", () => {
      box.querySelectorAll(".sel").forEach((x) => x.classList.remove("sel")); b.classList.add("sel");
      const dev = st.expected ? Math.round((st.freq[i] / st.expected - 1) * 100) : 0;
      const tgt = euro ? $("#st-tip") : $("#st-tip");
      tgt.innerHTML = `<b>${euro ? "Eurozahl" : "Zahl"} ${i}:</b> ${st.freq[i]}× gezogen (${dev >= 0 ? "+" : ""}${dev} % ggü. Erwartung), zuletzt vor ${st.gap[i]} Ziehung${st.gap[i] === 1 ? "" : "en"}.`;
    });
    box.appendChild(b);
  }
}

/* ------------------------------------------------------------ Archiv */
let arLimit = 60;
function renderArchive() {
  const q = $("#ar-q").value.trim();
  let list = DRAWS.slice().reverse();
  if (q) {
    const year = q.match(/^(19|20)\d{2}$/);
    const date = q.match(/^(\d{1,2})\.(\d{1,2})\.?(\d{2,4})?$/);
    if (year) list = list.filter((x) => x.d.startsWith(q));
    else if (date) list = list.filter((x) => { const [y, m, d] = x.d.split("-").map(Number); return d === +date[1] && m === +date[2] && (!date[3] || String(y).endsWith(date[3])); });
    else { const ns = nums(q).filter((v) => v >= 1 && v <= 50); list = list.filter((x) => ns.every((v) => x.n.includes(v))); }
  }
  $("#ar-info").textContent = q ? `${fmtInt(list.length)} Treffer` : `${fmtInt(DRAWS.length)} Ziehungen im Archiv`;
  const box = $("#ar-list"); box.innerHTML = "";
  if (!list.length) box.innerHTML = `<div class="empty">Keine Ziehungen gefunden.</div>`;
  const hl = q && !/[.]/.test(q) && !/^(19|20)\d{2}$/.test(q) ? nums(q) : [];
  for (const x of list.slice(0, arLimit)) {
    const it = el("div", "item");
    const balls = `<div class="balls">${x.n.map((v) => `<span class="ball sm${hl.length && !hl.includes(v) ? " dim" : ""}">${v}</span>`).join("")}<span class="sep"></span>${x.e.map((v) => `<span class="ball e sm">${v}</span>`).join("")}</div>`;
    it.innerHTML = `<div class="d">${fmtDate(x.d)}<small>${WD[parseISO(x.d).getDay()]}${x.manual ? " · von Hand" : ""}</small></div>${balls}`;
    box.appendChild(it);
  }
  $("#ar-more").style.display = list.length > arLimit ? "" : "none";
}

/* ------------------------------------------------------------ Mehr */
function addTip(n, e, label) { db.tips.push({ id: Date.now() + Math.random(), n, e, label, from: todayISO() }); save(); renderMore(); renderHome(); toast("Tipp gespeichert"); }
function readNums(sel, count, max) {
  const v = nums($(sel).value);
  if (v.length !== count || new Set(v).size !== count || v.some((x) => x < 1 || x > max)) return null;
  return v.sort((a, b) => a - b);
}
function renderMore() {
  const box = $("#my-tips");
  if (!db.tips.length) box.innerHTML = `<p class="small muted">Noch keine Tipps gespeichert. Im Tipp-Generator auf „☆ Speichern“ tippen oder unten selbst eintragen.</p>`;
  else {
    box.innerHTML = "";
    for (const t of db.tips) {
      const since = history(t, t.from), all = history(t);
      const row = el("div", "tip");
      const sinceWins = since.res.reduce((a, b) => a + b, 0);
      row.innerHTML = `${t.label ? `<b class="small">${esc(t.label)}</b>` : ""}${ballsHTML(t.n, t.e, null, true)}
        <div class="small muted">Gespeichert am ${fmtDate(t.from)} · seitdem ${sinceWins ? sinceWins + "× gewonnen" + (since.last ? ` (zuletzt ${fmtDate(since.last.d)}: Klasse ${since.last.cls})` : "") : "noch kein Gewinn"}.<br>${backtestText(all)}</div>`;
      const del = el("button", "btn ghost small", "Löschen");
      del.addEventListener("click", () => { if (confirm("Tipp löschen?")) { db.tips = db.tips.filter((x) => x.id !== t.id); save(); renderMore(); renderHome(); } });
      const acts = el("div", "tip-actions"); acts.appendChild(del); row.appendChild(acts);
      box.appendChild(row);
    }
  }
  $("#md-list").innerHTML = db.manual.length ? "Von Hand eingetragen: " + db.manual.map((m) => `${fmtDate(m.d)} (${m.n.join(" ")} | ${m.e.join(" ")})`).join(", ") : "";
  const off = db.official;
  $("#data-info").textContent = off ? `${fmtInt(off.count || off.draws.length)} offizielle Ziehungen, Stand ${new Date(off.updated).toLocaleString("de-DE")}.` : "Noch keine Daten geladen.";
  $("#ver").textContent = "Version " + APP_VERSION;
  renderUpdInfo();

  // Gewinnklassen mit exakten Wahrscheinlichkeiten
  const total = C(50, 5) * C(12, 2);
  let sum = 0;
  const rows = CLASSES.map(([k, j], i) => { const p = C(5, k) * C(45, 5 - k) * C(2, j) * C(10, 2 - j); sum += p; return `<tr><td>${i + 1}</td><td>${k} + ${j}</td><td class="r">1 : ${fmtInt(Math.round(total / p))}</td></tr>`; });
  $("#odds").innerHTML = `<table><tr><th>Klasse</th><th>Richtige</th><th class="r">Chance je Tipp</th></tr>${rows.join("")}</table>
    <p class="small muted">Irgendein Gewinn: etwa 1 : ${Math.round(total / sum)}. Ausgeschüttet werden rund 50 % der Einsätze, d. h. im Schnitt fließt pro 2 € Einsatz etwa 1 € zurück.</p>`;
}
function renderUpdInfo() {
  const L = DRAWS[DRAWS.length - 1];
  const off = db.official;
  const nd = nextDraw();
  const auto = new Date(nd.getTime() + 60 * 60000); // erster Abruf ca. 21:50 Uhr
  const stale = L && (Date.now() - parseISO(L.d).getTime()) > 5 * 864e5;
  $("#upd-info").innerHTML =
    `Letzte Ziehung im Archiv: <b>${L ? fmtDate(L.d, true) : "–"}</b><br>` +
    `Zuletzt geprüft: ${refresh.at ? refresh.at.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "–"}` +
    (off?.updated ? ` · Daten vom ${new Date(off.updated).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}` : "") + `<br>` +
    `Nächste Ziehung ${WD[nd.getDay()]}, ${nd.toLocaleDateString("de-DE")} – in der App ab ca. ${String(auto.getHours()).padStart(2, "0")}:${String(auto.getMinutes()).padStart(2, "0")} Uhr, spätestens am nächsten Morgen.` +
    (stale ? `<br><span style="color:var(--bad)">Achtung: Die letzte Ziehung ist älter als 5 Tage – die automatische Aktualisierung hängt evtl. Bitte Bescheid geben.</span>` : "");
}
function bindMore() {
  $("#upd-now").addEventListener("click", () => refresh(true));
  $("#mt-add").addEventListener("click", () => {
    const n = readNums("#mt-n", 5, 50), e = readNums("#mt-e", 2, 12);
    if (!n || !e) { toast("Bitte 5 verschiedene Zahlen (1–50) und 2 Eurozahlen (1–12)"); return; }
    addTip(n, e, $("#mt-label").value.trim().slice(0, 40)); $("#mt-n").value = $("#mt-e").value = $("#mt-label").value = "";
  });
  $("#md-d").value = DRAWS.length ? "" : todayISO();
  $("#md-add").addEventListener("click", () => {
    const d = $("#md-d").value; const n = readNums("#md-n", 5, 50); const e = d && readNums("#md-e", 2, euroMax(d));
    const wd = d ? parseISO(d).getDay() : -1;
    if (!d || !n || !e) { toast("Bitte Datum, 5 Gewinnzahlen und 2 Eurozahlen eingeben"); return; }
    if (wd !== 5 && !(wd === 2 && d >= RULES_2022)) { toast("Ziehungen sind nur dienstags und freitags"); return; }
    if ((db.official?.draws || []).some((x) => x.d === d)) { toast("Diese Ziehung ist bereits offiziell im Archiv"); return; }
    db.manual = db.manual.filter((x) => x.d !== d); db.manual.push({ d, n, e }); save(); mergeDraws(); renderAll(); toast("Ziehung gespeichert");
    $("#md-n").value = $("#md-e").value = "";
  });
  $("#exp").addEventListener("click", () => download("jackpot-sicherung-" + todayISO() + ".json", JSON.stringify({ tips: db.tips, manual: db.manual, settings: db.settings }, null, 1), "application/json"));
  $("#imp").addEventListener("change", async (ev) => {
    const f = ev.target.files[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!Array.isArray(d.tips)) throw 0;
      db.tips = d.tips; db.manual = d.manual || []; if (d.settings) db.settings = { ...DEFAULTS.settings, ...d.settings };
      save(); location.reload();
    } catch (e) { toast("Datei ist keine gültige Sicherung"); }
  });
  $("#csv").addEventListener("click", () => download("eurojackpot-archiv.csv", "datum;z1;z2;z3;z4;z5;euro1;euro2\n" + DRAWS.map((x) => [x.d, ...x.n, ...x.e].join(";")).join("\n"), "text/csv"));
}
function download(name, content, type) {
  const a = el("a"); a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* ------------------------------------------------------------ Navigation & Start */
const TITLES = { home: "Aktuell", tips: "Tipp-Generator", stats: "Statistik", archive: "Archiv", more: "Mehr" };
function show(v) {
  document.querySelectorAll(".view").forEach((s) => s.classList.toggle("active", s.id === "v-" + v));
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.v === v));
  $("#title").textContent = TITLES[v]; window.scrollTo(0, 0);
  if (v === "stats") renderStats();
  if (v === "archive") renderArchive();
}
function renderAll() { renderHome(); renderMore(); if ($("#v-stats").classList.contains("active")) renderStats(); if ($("#v-archive").classList.contains("active")) renderArchive(); }

document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => show(b.dataset.v)));
document.querySelectorAll("#st-window button").forEach((b) => b.addEventListener("click", () => { db.ui.stWindow = b.dataset.w; save(); renderStats(); }));
document.querySelectorAll("#st-mode button").forEach((b) => b.addEventListener("click", () => { db.ui.stMode = b.dataset.m; save(); renderStats(); }));
$("#refresh").addEventListener("click", () => refresh(true));
$("#ar-q").addEventListener("input", () => { arLimit = 60; renderArchive(); });
$("#ar-more").addEventListener("click", () => { arLimit += 100; renderArchive(); });

mergeDraws();
bindSettings();
bindMore();
renderAll();
refresh(false);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(false); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
