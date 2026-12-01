// Χτίζει στατικές σελίδες «Περιοχή σε αριθμούς» για τον Χάρτη (SEO):
//   xartis/perioxes/index.html            ευρετήριο (13 περιφέρειες, 52 περιφερειακές ενότητες)
//   xartis/perioxes/<slug>/index.html     μία σελίδα ανά περιοχή, με όλους τους δείκτες της
// Τα στοιχεία έρχονται από τα ίδια JSON με τον χάρτη (xartis/data/). Καμία εξάρτηση από npm.
//
// Ξανατρέξε το μετά από κάθε ενημέρωση δεδομένων του χάρτη (νέος δείκτης ή νέα χρονιά):
//   node workflow/build_xartis_regions.mjs
// Γράφει και τις διευθύνσεις στο sitemap.xml (ανάμεσα στα σχόλια xartis-regions).
// Δεν σβήνει ποτέ αρχεία: αν μια περιοχή αλλάξει όνομα, η παλιά σελίδα μένει (μετακίνησέ τη σε archive/ αν χρειάζεται).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const X = join(ROOT, "xartis");
const SITE = "https://tools.statistikosatlantas.com";
const BASE = `${SITE}/xartis/perioxes`;
const read = (p) => JSON.parse(readFileSync(join(X, p), "utf8"));

const manifest = read("data/manifest.json");
const R = read("data/geo/regions.json");
const checked = String(manifest.checkedAt ?? new Date().toISOString()).slice(0, 10);
const IND = new Map(manifest.indicators.map((e) => [e.id, e]));
const load = (id) => read(IND.get(id).file);
const pop = load("population");

// --- βοηθητικά ---------------------------------------------------------------
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const nf = (v, d = 0) => v.toLocaleString("el-GR", { minimumFractionDigits: d, maximumFractionDigits: d });
const MINUS = "−";
const signed = (s, v) => (v < 0 ? MINUS + s.replace("-", "") : s);

const TR = { α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "th", ι: "i", κ: "k", λ: "l", μ: "m", ν: "n", ξ: "x", ο: "o", π: "p", ρ: "r", σ: "s", ς: "s", τ: "t", υ: "y", φ: "f", χ: "ch", ψ: "ps", ω: "o" };
const slugify = (name) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/([αε])υ(?=[αεηιουωβγδζλμνρ])/g, (m, v) => (v === "α" ? "av" : "ev")).replace(/([αε])υ/g, (m, v) => (v === "α" ? "af" : "ef"))
  .replace(/ου/g, "ou").replace(/αι/g, "ai").replace(/ει/g, "ei").replace(/οι/g, "oi").replace(/μπ/g, "b").replace(/ντ/g, "nt")
  .split("").map((c) => TR[c] ?? c).join("").replace(/&/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Περιοχές
const regions = [];
for (const [code, name] of Object.entries(R.nuts2)) regions.push({ code, name, level: "nuts2", type: "Περιφέρεια" });
for (const [code, name] of Object.entries(R.nuts3)) regions.push({ code, name, level: "nuts3", type: "Περιφερειακή ενότητα", parent: code.slice(0, 4) });
const used = new Set();
for (const r of regions) {
  let s = slugify(r.name);
  if (used.has(s)) s = `${s}-${r.level === "nuts2" ? "perifereia" : "pe"}`;
  used.add(s); r.slug = s;
}
const byCode = new Map(regions.map((r) => [r.code, r]));
const peersOf = (r) => regions.filter((x) => x.level === r.level);

// --- τιμές δεικτών --------------------------------------------------------------
// Ίδιοι κανόνες με τον χάρτη: level = η τιμή όπως είναι, ratio = αριθμητής/παρονομαστής × κλίμακα,
// count με rate = ανά 1.000 κατοίκους (πληθυσμός της ίδιας χρονιάς), count χωρίς rate = ο αριθμός.
function spec(d) {
  if (d.kind === "level") return { mode: "level" };
  if (d.kind === "ratio") return { mode: "ratio" };
  if ((d.kind === "count" || d.kind === "balance") && d.rate) return { mode: "rate" };
  return { mode: "count" };
}
function valueAt(d, level, year, code) {
  const y = String(year);
  const num = d.levels?.[level]?.[y]?.[code];
  if (num == null) return null;
  const { mode } = spec(d);
  if (mode === "level" || mode === "count") return num;
  if (mode === "ratio") {
    const den = d.denominator?.levels?.[level]?.[y]?.[code];
    return den ? (num / den) * d.ratio.scale : null;
  }
  const p = meanPop(pop.levels?.[level], year, code);
  return p ? (num / p) * (d.rate.per ?? 1000) : null;
}
// Όπως ο χάρτης: μέσος πληθυσμός του έτους = μέσος όρος 1ης Ιανουαρίου του έτους και του επόμενου.
function meanPop(byYear, year, code) {
  const a = byYear?.[String(year)]?.[code], b = byYear?.[String(year + 1)]?.[code];
  return a != null && b != null ? (a + b) / 2 : null;
}
function nationalAt(d, year) {
  const y = String(year);
  const num = d.national?.all?.[y];
  if (num == null) return null;
  const { mode } = spec(d);
  if (mode === "level" || mode === "count") return num;
  if (mode === "ratio") { const den = d.denominator?.national?.all?.[y]; return den ? (num / den) * d.ratio.scale : null; }
  const a = pop.national?.all?.[y], b = pop.national?.all?.[String(year + 1)];
  return a != null && b != null ? (num / ((a + b) / 2)) * (d.rate.per ?? 1000) : null;
}
function fmtVal(d, v) {
  const { mode } = spec(d);
  if (mode === "count") return { main: nf(Math.round(v)), unit: d.unit };
  if (mode === "rate") return { main: signed(nf(v, 1), v), unit: d.rate.label ?? "ανά 1.000 κατοίκους" };
  const dec = d.ratio?.decimals ?? 1;
  const suffix = d.ratio?.suffix ?? "";
  const short = suffix.trim().startsWith("%") ? "%" : "";
  return { main: nf(v, dec) + short, unit: short ? (d.ratio?.of ?? "") : `${suffix.trim()} ${d.ratio?.of ?? ""}`.trim() };
}
const periodOf = (d, y) => (d.window ? `${y - d.window.years + 1}–${y}` : String(y));
function flagNote(d, year, code) {
  const f = d.flags?.[String(year)]?.[code];
  if (!f) return "";
  return [...f].filter((c) => c !== "b").map((c) => d.flagLabels?.[c]).filter(Boolean).join(", ");
}

// Όλοι οι ορατοί δείκτες, με τη σειρά των θεματικών του χάρτη
const visible = new Set(manifest.indicators.filter((i) => !i.hidden).map((i) => i.id));
const STORIES = manifest.stories.map((s) => ({ ...s, indicators: s.indicators.filter((id) => visible.has(id)) })).filter((s) => s.indicators.length);
const DATA = new Map();
for (const s of STORIES) for (const id of s.indicators) if (!DATA.has(id)) DATA.set(id, load(id));

function rowFor(r, story, id) {
  const d = DATA.get(id);
  if (!d.levels?.[r.level]) return null;
  const years = Object.keys(d.levels[r.level]).map(Number).sort((a, b) => a - b);
  const last = [...years].reverse().find((y) => valueAt(d, r.level, y, r.code) != null);
  if (last == null) return null;
  const v = valueAt(d, r.level, last, r.code);
  const peers = peersOf(r).map((p) => ({ code: p.code, v: valueAt(d, r.level, last, p.code) })).filter((p) => p.v != null);
  const sorted = [...peers].sort((a, b) => b.v - a.v);
  const rank = sorted.findIndex((p) => p.code === r.code) + 1;
  const series = years.map((y) => [y, valueAt(d, r.level, y, r.code)]).filter(([, x]) => x != null);
  return { id, story, d, year: last, v, nat: nationalAt(d, last), peers, rank, n: peers.length, series, flag: flagNote(d, last, r.code), source: d.source };
}

// --- μικρά γραφήματα (inline SVG, χωρίς JS) --------------------------------------------
function strip(row) {
  const W = 160, H = 18, vals = row.peers.map((p) => p.v);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const showNat = row.nat != null && spec(row.d).mode !== "count"; // σύνολο χώρας ≠ περιοχή για απόλυτους αριθμούς
  if (showNat) { lo = Math.min(lo, row.nat); hi = Math.max(hi, row.nat); }
  const x = (v) => (hi === lo ? W / 2 : 5 + ((v - lo) / (hi - lo)) * (W - 10));
  const dots = row.peers.filter((p) => p.code !== row.self).map((p) => `<circle cx="${x(p.v).toFixed(1)}" cy="9" r="2.6"/>`).join("");
  const nat = showNat ? `<line class="nat" x1="${x(row.nat).toFixed(1)}" x2="${x(row.nat).toFixed(1)}" y1="2" y2="16"/>` : "";
  return `<svg class="strip" viewBox="0 0 ${W} ${H}" role="img" aria-label="Θέση ανάμεσα σε ${row.n} περιοχές"><line class="axis" x1="5" x2="${W - 5}" y1="9" y2="9"/>${dots}${nat}<circle class="me" cx="${x(row.v).toFixed(1)}" cy="9" r="4.4"/></svg>`;
}
function spark(row) {
  if (row.series.length < 3) return "";
  const W = 120, H = 28, ys = row.series.map(([, v]) => v), xs = row.series.map(([y]) => y);
  const lo = Math.min(...ys), hi = Math.max(...ys), x0 = xs[0], x1 = xs[xs.length - 1];
  const px = (y) => 2 + ((y - x0) / (x1 - x0 || 1)) * (W - 4), py = (v) => H - 3 - ((v - lo) / (hi - lo || 1)) * (H - 6);
  const pts = row.series.map(([y, v]) => `${px(y).toFixed(1)},${py(v).toFixed(1)}`).join(" ");
  const [ly, lv] = row.series[row.series.length - 1];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="Πορεία ${xs[0]}–${x1}"><polyline points="${pts}"/><circle cx="${px(ly).toFixed(1)}" cy="${py(lv).toFixed(1)}" r="2.4"/></svg><span class="span">${periodOf(row.d, x0)}–${x1}</span>`;
}

// --- κοινό πλαίσιο σελίδας --------------------------------------------------------
const CSS = `
:root{--bg:#f2f5f5;--surface:#fbfcfc;--ink:#13201f;--ink-2:#475553;--muted:#6f7c7a;--rule:#d3dad8;--hair:rgba(19,32,31,.12);--accent:#1c5cab;--dot:#9aa6a4;--me:#2a78d6;
--font-display:"GFS Didot","Didot","Bodoni 72",Georgia,serif;--font-body:"Commissioner",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0f1514;--surface:#151c1b;--ink:#edf2f1;--ink-2:#b5c0be;--muted:#8a9795;--rule:#29312f;--hair:rgba(237,242,241,.12);--accent:#86b6ef;--dot:#4f5c5a;--me:#5d9de8;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#0f1514;--surface:#151c1b;--ink:#edf2f1;--ink-2:#b5c0be;--muted:#8a9795;--rule:#29312f;--hair:rgba(237,242,241,.12);--accent:#86b6ef;--dot:#4f5c5a;--me:#5d9de8;color-scheme:dark}
@font-face{font-family:"GFS Didot";src:url(../../fonts/GFSDidot-GrLat.woff2) format("woff2");font-display:swap}
@font-face{font-family:"Commissioner";src:url(../../fonts/Commissioner-GrLat.woff2) format("woff2");font-weight:100 900;font-display:swap}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--font-body);font-size:.9375rem;line-height:1.55}
a{color:var(--accent)}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.hdr{background:var(--surface);border-bottom:1px solid var(--rule)}
.hdr-in{max-width:1100px;margin:0 auto;padding:11px max(16px,env(safe-area-inset-right,0px)) 11px max(16px,env(safe-area-inset-left,0px));display:flex;align-items:center;justify-content:space-between;gap:16px}
.brand{display:inline-flex;align-items:center;gap:10px;text-decoration:none;color:var(--ink);font-weight:800;font-size:1.08rem}
.brand span{color:var(--accent)}.brand img{width:34px;height:34px;display:block}
.hdr nav{display:flex;gap:18px;flex-wrap:wrap}.hdr nav a{color:var(--ink-2);text-decoration:none;font-size:.93rem;font-weight:500}
.hdr nav a[aria-current]{color:var(--accent);font-weight:700}
@media (max-width:760px){.hdr nav a:not(.keep){display:none}}
.page{max-width:1100px;margin:0 auto;padding:22px max(16px,env(safe-area-inset-right,0px)) 48px max(16px,env(safe-area-inset-left,0px));display:grid;gap:26px}
.crumbs{font-size:.8125rem;color:var(--muted);display:flex;gap:6px;flex-wrap:wrap}.crumbs a{color:inherit}
h1,h2{font-family:var(--font-display);font-weight:400;margin:0;text-wrap:balance;line-height:1.12}
h1{font-size:clamp(1.9rem,1.2rem + 2.6vw,2.9rem)}h2{font-size:1.5rem}
.dek{color:var(--ink-2);font-size:1.0625rem;max-width:44rem;margin:10px 0 0}
.cta{display:inline-flex;align-items:center;gap:8px;margin-top:14px;padding:9px 16px;border-radius:999px;background:var(--ink);color:var(--surface);text-decoration:none;font-weight:600;font-size:.9rem}
.hl{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin:0;padding:0;list-style:none}
.hl li{background:var(--surface);border:1px solid var(--hair);border-radius:12px;padding:12px 14px;display:grid;gap:2px}
.hl b{font-size:1.35rem;font-variant-numeric:tabular-nums}.hl span{color:var(--ink-2);font-size:.85rem}
section{display:grid;gap:10px}
.sec-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap;border-bottom:1px solid var(--rule);padding-bottom:6px}
.sec-head a{font-size:.85rem}
.tbl{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:.9rem;min-width:640px}
th{font-size:.72rem;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);font-weight:600;text-align:left;padding:6px 8px}
td{padding:9px 8px;border-top:1px solid var(--rule);vertical-align:middle}
td.v{font-variant-numeric:tabular-nums;white-space:nowrap}td.v b{font-size:1.05rem}td.v small,td small{display:block;color:var(--muted);font-size:.78rem;white-space:normal}
td.n{font-variant-numeric:tabular-nums;color:var(--ink-2);white-space:nowrap}
td.name a{color:var(--ink);text-decoration:none;font-weight:600}td.name a:hover{color:var(--accent);text-decoration:underline}
.strip{width:160px;height:18px;display:block}.strip .axis{stroke:var(--rule)}.strip circle{fill:var(--dot)}.strip .me{fill:var(--me);stroke:var(--surface);stroke-width:1.5}.strip .nat{stroke:var(--ink-2);stroke-dasharray:2 2}
.spark{width:120px;height:28px;display:block}.spark polyline{fill:none;stroke:var(--ink);stroke-width:1.5;vector-effect:non-scaling-stroke}.spark circle{fill:var(--me)}
.span{font-size:.7rem;color:var(--muted)}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.chips a{display:inline-block;padding:6px 12px;border:1px solid var(--rule);border-radius:999px;background:var(--surface);text-decoration:none;color:var(--ink);font-size:.88rem}
.chips a:hover{border-color:var(--accent);color:var(--accent)}
.notes{font-size:.8125rem;color:var(--ink-2);display:grid;gap:6px;border-top:1px solid var(--rule);padding-top:14px}
.notes ul{margin:0;padding-left:1.1rem}
.key{display:flex;gap:14px;flex-wrap:wrap;font-size:.78rem;color:var(--muted);align-items:center}
.key i{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--me);margin-right:5px;vertical-align:-1px}
.key i.o{background:var(--dot)}.key i.l{width:12px;height:0;border-top:1px dashed var(--ink-2);border-radius:0}
:root.app{--bg:#0B1628;--surface:#0F1F38;--ink:#E8EEF7;--ink-2:#B9C6D8;--muted:#8FA3BF;--rule:#1E3150;--hair:rgba(232,238,247,.10);--accent:#F2B450;--dot:#4A6286;--me:#F2B450;color-scheme:dark}
.app-back{display:none}
.app .hdr{background:#0D1B31;border-color:rgba(255,255,255,.08);position:sticky;top:0;z-index:10;padding-top:env(safe-area-inset-top,0px)}
.app .hdr nav,.app .brand{display:none}
.app .app-back{display:inline-flex;align-items:center;gap:8px;color:#F2B450;text-decoration:none;font-weight:600;min-height:38px;padding:0 14px;border:1px solid rgba(242,180,80,.45);border-radius:999px;background:rgba(242,180,80,.12)}
.app .app-title{display:block}
.app-title{display:none;font-family:var(--font-display);font-size:1.15rem;color:var(--ink)}
.app .cta{background:#F2B450;color:#0B1628}
.groups{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px}
.group{background:var(--surface);border:1px solid var(--hair);border-radius:12px;padding:14px 16px;display:grid;gap:8px;align-content:start}
.group h2{font-size:1.25rem}.group h2 a{color:var(--ink);text-decoration:none}.group h2 a:hover{color:var(--accent)}
.group ul{margin:0;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:4px 12px;font-size:.88rem}
`;

const header = (depth) => `<header class="hdr"><div class="hdr-in">
<a class="app-back" href="${depth}">← Χάρτης</a><span class="app-title">Στατιστικός Χάρτης</span>
<a class="brand" href="https://statistikosatlantas.com/"><img src="${depth}icon-art-68.webp" alt="" width="34" height="34">Στατιστικός <span>Άτλαντας</span></a>
<nav aria-label="Κύριο μενού"><a class="keep" href="${SITE}/xartis/" aria-current="page">Χάρτης</a><a href="${SITE}/">Εργαλεία</a><a href="https://statistikosatlantas.com/category/arthra/">Άρθρα</a><a href="https://statistikosatlantas.com/category/evrimata/">Ευρήματα</a><a href="https://statistikosatlantas.com/about/">Σχετικά</a></nav>
</div></header>`;

function head({ title, desc, url, depth, jsonld }) {
  return `<!doctype html>
<html lang="el">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0E2746">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Στατιστικός Άτλαντας">
<meta property="og:locale" content="el_GR">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${SITE}/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${depth}icon.svg?v=2" type="image/svg+xml">
<link rel="preload" href="${depth}fonts/GFSDidot-GrLat.woff2" as="font" type="font/woff2" crossorigin>
<script>(function(){var a=/[?&]app=1(&|$)/.test(location.search)||matchMedia("(display-mode: standalone)").matches;try{if(sessionStorage.getItem("xartis_app")==="1")a=true}catch(e){}if(!a)return;document.documentElement.classList.add("app");try{sessionStorage.setItem("xartis_app","1")}catch(e){}document.addEventListener("click",function(e){var l=e.target.closest&&e.target.closest("a[href]");if(l&&l.origin!==location.origin){l.target="_blank";l.rel="noopener"}},true)})();</script>
<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>
<style>${CSS.trim()}</style>
</head>
<body>
${header(depth)}`;
}

const ORG = { "@type": "Organization", name: "Στατιστικός Άτλαντας", url: "https://statistikosatlantas.com/about/" };

// --- σελίδα περιοχής ----------------------------------------------------------------
function regionPage(r) {
  const url = `${BASE}/${r.slug}/`;
  const sections = STORIES.map((s) => ({ s, rows: s.indicators.map((id) => rowFor(r, s, id)).filter(Boolean).map((row) => ({ ...row, self: r.code })) })).filter((x) => x.rows.length);
  const all = sections.flatMap((x) => x.rows);
  const peerWord = r.level === "nuts2" ? "περιφέρειες" : "περιφερειακές ενότητες";
  const parent = r.parent ? byCode.get(r.parent) : null;

  const census = all.find((x) => x.id === "census");
  const intro = [
    census ? `${r.type}${parent ? ` της Περιφέρειας ${parent.name}` : ""} με ${nf(census.v)} κατοίκους (απογραφή ${census.year}).` : `${r.type}${parent ? ` της Περιφέρειας ${parent.name}` : ""}.`,
    `Εδώ θα βρεις ${all.length} δείκτες της ΕΛΣΤΑΤ και της Eurostat για την περιοχή, με την πιο πρόσφατη τιμή, τη σύγκριση με τη χώρα και τη θέση της ανάμεσα στις ${all[0]?.n ?? ""} ${peerWord}.`,
  ].join(" ");

  // Ξεχωριστά: όπου η περιοχή είναι πρώτη ή τελευταία (ουδέτερα: υψηλότερη / χαμηλότερη), όχι πληθυσμός/μεγέθη
  const extremes = all.filter((x) => x.n >= 10 && spec(x.d).mode !== "count" && (x.rank === 1 || x.rank === x.n)).slice(0, 4);
  const pick = ["unemployment", "household_income", "life_expectancy", "births", "ageing", "tertiary_census"];
  const keyRows = (extremes.length >= 3 ? extremes : [...extremes, ...pick.map((id) => all.find((x) => x.id === id)).filter((x) => x && !extremes.includes(x))]).slice(0, 4);
  const hl = keyRows.map((x) => {
    const f = fmtVal(x.d, x.v);
    const pos = x.rank === 1 ? `η υψηλότερη από τις ${x.n} ${peerWord}` : x.rank === x.n ? `η χαμηλότερη από τις ${x.n} ${peerWord}` : `${x.rank}η από τις ${x.n} ${peerWord}`;
    return `<li><span>${esc(x.d.short ?? x.d.title)} · ${periodOf(x.d, x.year)}</span><b>${esc(f.main)}</b><span>${esc(f.unit)}${f.unit ? " · " : ""}${pos}</span></li>`;
  }).join("");

  const descBits = [];
  if (census) descBits.push(`${nf(census.v)} κάτοικοι (${census.year})`);
  for (const id of ["unemployment", "life_expectancy", "births", "ageing"]) {
    const x = all.find((y) => y.id === id); if (!x || descBits.length >= 3) continue;
    const f = fmtVal(x.d, x.v); descBits.push(`${(x.d.short ?? x.d.title).toLowerCase()} ${f.main}${f.main.endsWith("%") ? "" : ` ${f.unit}`} (${periodOf(x.d, x.year)})`);
  }
  let desc = `${r.name} σε αριθμούς: ${descBits.join(", ")}. ${all.length} δείκτες από ΕΛΣΤΑΤ και Eurostat.`;
  if (desc.length > 158) desc = `${r.name} σε αριθμούς: ${descBits.slice(0, 2).join(", ")}. ${all.length} δείκτες από ΕΛΣΤΑΤ και Eurostat.`;
  const title = `${r.name} σε αριθμούς: στατιστικά στοιχεία · Άτλαντας`;

  const table = (rows) => `<div class="tbl"><table>
<thead><tr><th>Δείκτης</th><th>Τιμή</th><th>Ελλάδα</th><th>Θέση</th><th>Ανάμεσα στις ${esc(peerWord)}</th><th>Πορεία</th></tr></thead><tbody>
${rows.map((x) => {
    const f = fmtVal(x.d, x.v), nat = x.nat != null ? fmtVal(x.d, x.nat).main : "–";
    const link = `../../#${x.story.id}/${x.id}/${r.code}`;
    return `<tr><td class="name"><a href="${link}">${esc(x.d.title)}</a><small>${periodOf(x.d, x.year)}${x.flag ? ` · ${esc(x.flag)}` : ""}</small></td>
<td class="v"><b>${esc(f.main)}</b><small>${esc(f.unit)}</small></td><td class="n">${esc(nat)}</td><td class="n">${x.rank}η / ${x.n}</td><td>${strip(x)}</td><td>${spark(x)}</td></tr>`;
  }).join("\n")}
</tbody></table></div>`;

  const body = sections.map(({ s, rows }) => `<section aria-labelledby="s-${s.id}">
<div class="sec-head"><h2 id="s-${s.id}">${esc(s.title)}</h2><a href="../../#${s.id}/${rows[0].id}/${r.code}">Στον χάρτη →</a></div>
${table(rows)}
</section>`).join("\n");

  // Συνδέσεις: παιδιά (για περιφέρειες), αδέλφια και γονέας (για Π.Ε.), οι υπόλοιπες περιφέρειες
  const children = r.level === "nuts2" ? regions.filter((x) => x.parent === r.code) : [];
  const siblings = r.level === "nuts3" ? regions.filter((x) => x.parent === r.parent && x.code !== r.code) : regions.filter((x) => x.level === "nuts2" && x.code !== r.code);
  const chips = (list) => `<ul class="chips">${list.map((x) => `<li><a href="../${x.slug}/">${esc(x.name)}</a></li>`).join("")}</ul>`;
  const links = [
    children.length ? `<section><div class="sec-head"><h2>Οι περιφερειακές ενότητες της περιοχής</h2></div>${chips(children)}</section>` : "",
    parent ? `<section><div class="sec-head"><h2>Περισσότεροι δείκτες για την Περιφέρεια ${esc(parent.name)}</h2></div><p>Η ανεργία, το εισόδημα, η υγεία και άλλοι δείκτες μετριούνται μόνο ανά περιφέρεια.</p><ul class="chips"><li><a href="../${parent.slug}/">${esc(parent.name)} σε αριθμούς</a></li></ul></section>` : "",
    siblings.length ? `<section><div class="sec-head"><h2>${r.level === "nuts3" ? "Οι άλλες περιφερειακές ενότητες της περιφέρειας" : "Οι άλλες περιφέρειες"}</h2><a href="../">Όλες οι περιοχές →</a></div>${chips(siblings)}</section>` : "",
  ].join("\n");

  const sources = [...new Map(all.filter((x) => x.source).map((x) => [x.source.table ?? x.source.org, x.source])).values()];
  const years = all.map((x) => x.year);
  const jsonld = { "@context": "https://schema.org", "@graph": [
    { "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Χάρτης", item: `${SITE}/xartis/` },
      { "@type": "ListItem", position: 2, name: "Περιοχές", item: `${BASE}/` },
      ...(parent ? [{ "@type": "ListItem", position: 3, name: parent.name, item: `${BASE}/${parent.slug}/` }] : []),
      { "@type": "ListItem", position: parent ? 4 : 3, name: r.name, item: url },
    ] },
    { "@type": "Dataset", name: `${r.name} σε αριθμούς`, description: desc, url, inLanguage: "el", isAccessibleForFree: true,
      license: "https://creativecommons.org/licenses/by/4.0/", creator: ORG, publisher: ORG,
      spatialCoverage: { "@type": "Place", name: `${r.name}, Ελλάδα`, identifier: r.code },
      temporalCoverage: `${Math.min(...all.flatMap((x) => x.series.map(([y]) => y)))}/${Math.max(...years)}`,
      variableMeasured: all.map((x) => x.d.title), isBasedOn: ["https://www.statistics.gr/", "https://ec.europa.eu/eurostat"], dateModified: checked },
  ] };

  return `${head({ title, desc, url, depth: "../../", jsonld })}
<main class="page">
<nav class="crumbs" aria-label="Διαδρομή"><a href="../../">Χάρτης</a><span>›</span><a href="../">Περιοχές</a>${parent ? `<span>›</span><a href="../${parent.slug}/">${esc(parent.name)}</a>` : ""}<span>›</span><span aria-current="page">${esc(r.name)}</span></nav>
<header>
<h1>${esc(r.name)} σε αριθμούς</h1>
<p class="dek">${esc(intro)}</p>
<a class="cta" href="../../#${(all.find((x) => x.id === "census") ?? all[0]).story.id}/${(all.find((x) => x.id === "census") ?? all[0]).id}/${r.code}">Δες την περιοχή στον χάρτη</a>
</header>
<ul class="hl" aria-label="Με μια ματιά">${hl}</ul>
<p class="key"><span><i></i>${esc(r.name)}</span><span><i class="o"></i>Οι άλλες ${esc(peerWord)}</span><span><i class="l"></i>Ελλάδα</span><span>Θέση: 1η = η υψηλότερη τιμή.</span></p>
${body}
${links}
<footer class="notes">
<p><b>Πηγές.</b> ${sources.map((s) => `<a href="${esc(s.page ?? "#")}" rel="noopener">${esc(s.org)}${s.table ? ` (${esc(s.table.split(" ")[0])})` : ""}</a>`).join(", ")}.</p>
<p>Κάθε τιμή είναι η πιο πρόσφατη που υπάρχει για την περιοχή. Οι δείκτες «ανά 1.000 κατοίκους» υπολογίζονται με τον μέσο πληθυσμό της χρονιάς (μέσος όρος 1ης Ιανουαρίου της χρονιάς και της επόμενης), όπως στον χάρτη. Οι ορισμοί, οι αλλαγές μεθόδου και οι σημειώσεις κάθε δείκτη είναι στον <a href="../../">χάρτη</a>.</p>
<p>Τελευταίος έλεγχος για νέα στοιχεία: ${checked.split("-").reverse().join("/")}. Άδεια CC BY 4.0.</p>
</footer>
</main>
</body>
</html>
`;
}

// --- ευρετήριο ----------------------------------------------------------------------
function indexPage() {
  const url = `${BASE}/`;
  const title = "Οι περιοχές της Ελλάδας σε αριθμούς · Άτλαντας";
  const desc = "Στατιστικά στοιχεία για κάθε περιφέρεια και νομό της Ελλάδας: πληθυσμός, γεννήσεις, ανεργία, εισόδημα, υγεία, εκπαίδευση. ΕΛΣΤΑΤ και Eurostat.";
  const jsonld = { "@context": "https://schema.org", "@type": "CollectionPage", name: "Οι περιοχές της Ελλάδας σε αριθμούς", description: desc, url, inLanguage: "el", publisher: ORG,
    hasPart: regions.map((r) => ({ "@type": "Dataset", name: `${r.name} σε αριθμούς`, url: `${BASE}/${r.slug}/` })) };
  const groups = regions.filter((r) => r.level === "nuts2").map((p) => `<div class="group"><h2><a href="${p.slug}/">${esc(p.name)}</a></h2>
<ul>${regions.filter((r) => r.parent === p.code).map((r) => `<li><a href="${r.slug}/">${esc(r.name)}</a></li>`).join("")}</ul></div>`).join("\n");
  return `${head({ title, desc, url, depth: "../", jsonld }).replaceAll("../../fonts/", "../fonts/")}
<main class="page">
<nav class="crumbs" aria-label="Διαδρομή"><a href="../">Χάρτης</a><span>›</span><span aria-current="page">Περιοχές</span></nav>
<header><h1>Οι περιοχές της Ελλάδας σε αριθμούς</h1>
<p class="dek">Μία σελίδα για κάθε περιφέρεια (13) και περιφερειακή ενότητα (52), με όλους τους δείκτες του χάρτη: την πιο πρόσφατη τιμή, τη σύγκριση με τη χώρα και την πορεία στον χρόνο.</p>
<a class="cta" href="../">Άνοιξε τον χάρτη</a></header>
<div class="groups">${groups}</div>
<footer class="notes"><p>Στοιχεία ΕΛΣΤΑΤ και Eurostat. Τελευταίος έλεγχος: ${checked.split("-").reverse().join("/")}.</p></footer>
</main>
</body>
</html>
`;
}

// --- εγγραφή -------------------------------------------------------------------------
const outDir = join(X, "perioxes");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "index.html"), indexPage());
for (const r of regions) {
  mkdirSync(join(outDir, r.slug), { recursive: true });
  writeFileSync(join(outDir, r.slug, "index.html"), regionPage(r));
}
// slug ανά κωδικό, για τους συνδέσμους από τον χάρτη
writeFileSync(join(X, "data", "region-pages.json"), JSON.stringify(Object.fromEntries(regions.map((r) => [r.code, r.slug]))) + "\n");

// sitemap: αντικαθιστά μόνο το μπλοκ ανάμεσα στα σχόλια xartis-regions (το προσθέτει την πρώτη φορά)
const smPath = join(ROOT, "sitemap.xml");
if (existsSync(smPath)) {
  let sm = readFileSync(smPath, "utf8");
  const block = `  <!-- xartis-regions -->\n` + [`${BASE}/`, ...regions.map((r) => `${BASE}/${r.slug}/`)]
    .map((u) => `  <url><loc>${u}</loc><lastmod>${checked}</lastmod></url>`).join("\n") + `\n  <!-- /xartis-regions -->`;
  const re = /  <!-- xartis-regions -->[\s\S]*?<!-- \/xartis-regions -->/;
  sm = re.test(sm) ? sm.replace(re, block) : sm.replace("</urlset>", `${block}\n</urlset>`);
  writeFileSync(smPath, sm);
}
console.log(`OK: ${regions.length} σελίδες περιοχών + ευρετήριο στο xartis/perioxes/, sitemap ενημερώθηκε (lastmod ${checked}).`);
