// build.js — runs on Cloudflare Pages on every save (Build command: node build.js · Output directory: dist)
//
// Reads every player file in players/*.json and the shared design player.html, then writes:
//   dist/<slug>/index.html   one page per player   →  https://profils.s-45.ca/<slug>
//   dist/index.html          the roster of all published players (or a redirect to s-45.ca)
//   dist/404.html            "profile not found" page
//   dist/images/...          the photos
// Each player page gets its link-preview tags and its data baked in, so texts, social media and Google
// show the right player. No packages needed.

const fs = require("fs");
const path = require("path");

const OUT = "dist";
const RESERVED = new Set(["images", "players", "content", "dist", "index", "404", "admin", "formulaire", "api", "schedules", "templates", "functions", "lib", "public"]);

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slugify = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const readJSON = (f, fallback) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { if (fallback === undefined) throw new Error(`${f}: ${e.message}`); return fallback; } };
const inlineJSON = o => JSON.stringify(o).replace(/</g, "\\u003c");

const site = readJSON("content/site.json", {});
const base = (site.baseUrl || process.env.CF_PAGES_URL || "").replace(/\/+$/, "");
const abs = p => !p ? "" : /^https?:\/\//.test(p) ? p : base ? `${base}/${String(p).replace(/^\/+/, "")}` : "";
const isPhoto = p => /\.(jpe?g|png|webp)$/i.test(p || "");
const siteName = site.siteName || "Au sud du 45e";
const HEX = /^#[0-9a-f]{6}$/i;
const siteColor = site.accentColor === "other" ? site.customColor : site.accentColor;
const accent = HEX.test(siteColor || "") ? siteColor : "#C9993A";


// ---------- schedule import: pasted lines + uploaded Excel (.xlsx) / .csv ----------
const zlib = require("zlib");
function unzip(buf) {                       // minimal .xlsx (zip) reader, no packages needed
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not a valid .xlsx file");
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16); const files = {};
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString();
    const ds = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), raw = buf.slice(ds, ds + size);
    files[name] = method === 8 ? zlib.inflateRawSync(raw) : raw;
    p += 46 + nl + xl + cl;
  }
  return files;
}
const xmlText = s => s.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&amp;/g, "&");
function readXlsx(buf) {
  const z = unzip(buf), get = f => (z[f] || Buffer.alloc(0)).toString("utf8");
  const shared = [...get("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => xmlText(m[1]));
  // first sheet in workbook order
  const wb = get("xl/workbook.xml"), rels = get("xl/_rels/workbook.xml.rels");
  const rid = (wb.match(/<sheet [^>]*r:id="([^"]+)"/) || [])[1];
  let target = rid && (rels.match(new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`)) || rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${rid}"`)) || [])[1];
  const sheet = get(target ? "xl/" + target.replace(/^\/?xl\//, "") : "xl/worksheets/sheet1.xml");
  const col = r => r.replace(/\d+/g, "").split("").reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;
  return [...sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map(row => {
    const out = [];
    for (const c of row[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = c[1], inner = c[2] || "", ref = (a.match(/r="([A-Z]+)\d+"/) || [])[1], t = (a.match(/t="(\w+)"/) || [])[1];
      const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let val = t === "s" ? shared[+v] : t === "inlineStr" ? xmlText((inner.match(/<is>([\s\S]*?)<\/is>/) || [, ""])[1]) : v != null ? xmlText(v) : "";
      if (t !== "s" && t !== "inlineStr" && t !== "str" && t !== "b" && v != null && v !== "") val = { num: +v };
      if (ref) out[col(ref)] = val;
    }
    return out;
  });
}
function readCsv(text) {
  const sep = (text.split("\n")[0].match(/;/g) || []).length > (text.split("\n")[0].match(/,/g) || []).length ? ";" : ",";
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === sep) { row.push(cur); cur = ""; }
    else if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; } else if (ch !== "\r") cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
const pad = n => String(n).padStart(2, "0");
function normDate(v) {
  if (v && typeof v === "object") { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v.num) * 864e5); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; }
  const m = String(v || "").trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  return m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : "";
}
function normTime(v) {
  if (v && typeof v === "object") { const mins = Math.round((v.num % 1) * 1440); v = `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`; }
  const s = String(v || "").trim(); if (!s) return "";
  const m = s.match(/^(\d{1,2})\s*[:hH]\s*(\d{2})?\s*([AaPp]\.?\s*[Mm]\.?)?$/);
  if (!m) return s;
  let h = +m[1]; const min = m[2] || "00", ap = m[3] ? m[3][0].toUpperCase() : "";
  if (ap) return `${h}:${min} ${ap}M`;
  if (h === 0) return `12:${min} AM`;
  if (h < 12) return /^0\d/.test(s) ? `${h}:${min} AM` : s;      // "7:15" without AM/PM: keep as typed (don't guess)
  return `${h === 12 ? 12 : h - 12}:${min} PM`;                   // 24-hour times: 18:00 / 18h00 → 6:00 PM
}
const normHome = v => /^(h|home|dom|domicile|vs|local)/i.test(String(v || "").trim()) ? "home" : /^(a|away|vis|visiteur|@|ext)/i.test(String(v || "").trim()) ? "away" : "";
function rowsToGames(rows, where, problems) {
  const games = [];
  rows.forEach((r, i) => {
    const cells = (r || []).map(c => c && typeof c === "object" ? c : String(c ?? "").trim());
    if (!cells.some(c => c && (typeof c === "object" || c))) return;                 // empty row
    if (i === 0 && /date/i.test(String(cells[0]))) return;                            // header row
    const [d, t, ha, opp, rink, addr] = cells;
    const date = normDate(d);
    if (!date || !opp) { problems.push(`${where} line ${i + 1}: skipped (needs a date like 2027-01-07 and an opponent)`); return; }
    games.push({ date, time: normTime(t), home: normHome(ha) || "home", opponent: String(opp), venue: String(rink || ""), address: String(addr || "") });
  });
  return games;
}
function collectGames(D, file, problems) {
  const S = D.schedule || {};
  let games = (S.games || []).filter(g => g && g.date);
  if (S.paste) games = games.concat(rowsToGames(S.paste.split(/\r?\n/).map(l => l.includes("\t") ? l.split("\t") : l.split(/\s*[|;]\s*/)), `${file} pasted games`, problems));
  if (S.importFile) {
    const f = String(S.importFile).replace(/^\/+/, "");
    try {
      const buf = fs.readFileSync(f);
      const rows = /\.xlsx$/i.test(f) ? readXlsx(buf) : readCsv(buf.toString("utf8").replace(/^\uFEFF/, ""));
      games = games.concat(rowsToGames(rows, `${file} ${path.basename(f)}`, problems));
    } catch (e) { problems.push(`${file}: could not read ${f} (${e.message})`); }
  }
  const seen = new Set();
  return games.filter(g => { const k = `${g.date}|${String(g.opponent).toLowerCase()}`; if (seen.has(k)) return false; seen.add(k); return true; })
              .sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
// photos are copied by optimizeImages() at the end (resized/compressed when the image tool is available)
if (fs.existsSync("templates")) fs.cpSync("templates", OUT, { recursive: true });
if (fs.existsSync("public")) fs.cpSync("public", OUT, { recursive: true });       // e.g. /formulaire/ (parent form)   // e.g. /schedule-template.xlsx

const design = fs.readFileSync("player.html", "utf8");
const players = [];
const seen = new Set();
const problems = [];

for (const file of fs.readdirSync("players").filter(f => f.endsWith(".json")).sort()) {
  let D;
  try { D = readJSON(path.join("players", file)); } catch (e) { problems.push(e.message); continue; }
  const slug = slugify(D.address || D.slug || path.basename(file, ".json"));
  if (!slug || RESERVED.has(slug)) { problems.push(`${file}: web address "${slug}" is empty or reserved`); continue; }
  if (seen.has(slug)) { problems.push(`${file}: web address "${slug}" is already used by another player`); continue; }
  seen.add(slug);
  if (D.published === false) { console.log(`  hidden: ${slug}`); continue; }

  if (D.schedule) {
    const games = collectGames(D, file, problems);
    D.schedule = { fullScheduleUrl: D.schedule.fullScheduleUrl || "", games };
    if (games.length) console.log(`  schedule: ${slug}  ${games.length} game(s)`);
  }
  const P = D.player || {};
  const name = `${P.firstName || ""} ${P.lastName || ""}`.trim() || "Player";
  const pos = P.position || "Player";
  const tag = [P.number ? `#${P.number}` : "", pos].filter(Boolean).join(" ");
  const bits = [P.gradYear && `Class of ${P.gradYear}`, pos.toLowerCase(), P.team && `for ${P.team}`].filter(Boolean).join(" ");
  const desc = `${name}${bits ? ", " + bits : ""}${P.league ? ` (${P.league})` : ""}. Highlights, stats, schedule and contact.`;
  const pic = [D.shareImage, P.headshot].find(isPhoto);
  const url = base ? `${base}/${slug}/` : "";

  const tags = [
    `<meta name="description" content="${esc(desc)}">`,
    `<meta property="og:type" content="profile">`,
    `<meta property="og:site_name" content="${esc(siteName)}">`,
    `<meta property="og:title" content="${esc(`${name} · ${tag}`)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    url && `<meta property="og:url" content="${esc(url)}">`,
    url && `<link rel="canonical" href="${esc(url)}">`,
    pic && `<meta property="og:image" content="${esc(abs(pic))}">`,
    `<meta name="twitter:card" content="${pic ? "summary_large_image" : "summary"}">`,
  ].filter(Boolean).join("\n");

  const cfg = { base: "../", siteName, homeUrl: site.homeUrl || "https://www.s-45.ca", logo: site.logo || "", accentColor: accent, rosterLink: site.showRoster !== false, formKey: site.formKey || "" };
  let html = design
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(`${name} · ${tag} · Recruiting Profile`)}</title>`)
    .replace(/(<!-- SHARE:START[^>]*-->)[\s\S]*?(<!-- SHARE:END -->)/, `$1\n${tags}\n$2`)
    .replace("<!-- PLAYER:DATA -->", `<script>window.SITE=${inlineJSON(cfg)}</script>\n<script id="player-data" type="application/json">${inlineJSON(D)}</script>`);

  fs.mkdirSync(path.join(OUT, slug), { recursive: true });
  fs.writeFileSync(path.join(OUT, slug, "index.html"), html);
  players.push({ slug, name, P, pic });
  console.log(`  built: /${slug}/  ${name}${pic ? "" : "  (no JPEG/PNG for link previews yet)"}`);
}

// ---------- roster homepage ----------
const shell = (title, body, extraHead = "") => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>${extraHead}
<meta name="theme-color" content="#0D1B2A">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
:root{--bg:#0D1B2A;--card:#132538;--line:#253C53;--slate:#4A5E72;--ink:#F4F4F0;--mute:#9DAAB8;--accent:${esc(accent)};color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 Inter,system-ui,sans-serif}
a{color:inherit}
.wrap{max-width:1180px;margin:0 auto;padding:0 20px}
header{padding:64px 0 36px;border-bottom:1px solid var(--line);background:radial-gradient(ellipse at 20% 0%,#1B3450,transparent 60%)}
.brand{display:inline-flex;align-items:center;gap:10px;color:var(--accent);text-decoration:none;font-weight:600;font-size:15px}
.brand img{width:44px;height:44px;object-fit:contain}
.top{display:flex;justify-content:space-between;align-items:center;gap:12px}
.lang{display:flex;border:1px solid var(--line);border-radius:999px;overflow:hidden;flex:none}
.lang button{min-height:38px;padding:0 14px;border:0;background:none;color:var(--mute);font:600 14px Inter,sans-serif;cursor:pointer}
.lang button[aria-pressed=true]{background:var(--accent);color:var(--bg)}
.lang button:focus-visible{outline:2px solid var(--ink);outline-offset:-2px}
h1{font:400 clamp(52px,9vw,104px)/1 "Bebas Neue",Impact,sans-serif;letter-spacing:.02em;margin:18px 0 10px}
header p{max-width:62ch;color:#C9D2DC;margin:0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(250px,100%),1fr));gap:16px;padding:40px 0}
.card{display:block;text-decoration:none;background:var(--card);border:1px solid var(--line);border-radius:18px;overflow:hidden;transition:border-color .2s,transform .2s}
.card:hover,.card:focus-visible{border-color:var(--accent);transform:translateY(-3px)}
.card:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
.ph{aspect-ratio:4/5;background:#0A1622}
.ph img{width:100%;height:100%;object-fit:cover;object-position:center 20%;display:block}
.tx{padding:16px 18px 18px}
.tx h2{font:400 32px/1 "Bebas Neue",Impact,sans-serif;letter-spacing:.02em;margin:0 0 6px}
.tx .p{color:var(--accent);font-weight:600;font-size:15px}
.tx .t{color:var(--mute);font-size:14px}
.empty{padding:60px 0;color:var(--mute)}
footer{border-top:1px solid var(--line);padding:32px 0 48px;color:var(--mute);font-size:14px}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
</style></head><body>${body}</body></html>`;

const homeUrl = site.homeUrl || "https://www.s-45.ca";
const brand = `<a class="brand" href="${esc(homeUrl)}">${site.logo ? `<img src="${esc(site.logo)}" alt="">` : ""}${esc(siteName)}</a>`;

if (site.showRoster === false) {
  fs.writeFileSync(path.join(OUT, "index.html"), shell(siteName, `<p class="wrap" style="padding:40px 20px">Redirecting to <a href="${esc(homeUrl)}">${esc(homeUrl)}</a>…</p>`, `\n<meta http-equiv="refresh" content="0; url=${esc(homeUrl)}">\n<meta name="robots" content="noindex">`));
} else {
  const sorted = players.slice().sort((a, b) => String(a.P.gradYear || "").localeCompare(String(b.P.gradYear || "")) || a.name.localeCompare(b.name));
  // FR / EN: the page is built with both texts; a small script switches them (choice remembered, shared with the parent form)
  const POS_FR = { Goalie: "Gardien", Defence: "Défenseur", Forward: "Attaquant" };
  const bi = (fr, en, tag = "span", cls = "") => `<${tag}${cls ? ` class="${cls}"` : ""} data-fr="${esc(fr)}" data-en="${esc(en)}">${esc(fr)}</${tag}>`;
  const cards = sorted.map(({ slug, name, P }) => {
    const num = P.number ? `#${P.number}` : "";
    const en = [num, P.position, P.gradYear ? `Class of ${P.gradYear}` : ""].filter(Boolean).join(" · ");
    const fr = [num, POS_FR[P.position] || P.position, P.gradYear ? `Promotion ${P.gradYear}` : ""].filter(Boolean).join(" · ");
    return `
  <a class="card" href="${slug}/"><div class="ph">${P.headshot ? `<img src="${esc(P.headshot)}" alt="" loading="lazy">` : ""}</div>
  <div class="tx"><h2>${esc(name)}</h2>${bi(fr, en, "div", "p")}<div class="t">${esc([P.team, P.league].filter(Boolean).join(" · "))}</div></div></a>`;
  }).join("");
  const tFr = site.rosterTitle || "Profils de joueurs", tEn = site.rosterTitleEn || site.rosterTitle || "Player profiles";
  const iFr = site.rosterIntro || "", iEn = site.rosterIntroEn || site.rosterIntro || "";
  const rTitle = tEn;
  const toggle = `<div class="lang" role="group" aria-label="Langue / Language"><button type="button" data-lang="fr" aria-pressed="true">FR</button><button type="button" data-lang="en" aria-pressed="false">EN</button></div>`;
  const body = `<header><div class="wrap"><div class="top">${brand}${toggle}</div>${bi(tFr, tEn, "h1")}${iFr || iEn ? bi(iFr, iEn, "p") : ""}</div></header>
<main class="wrap">${cards ? `<div class="grid">${cards}</div>` : `<p class="empty">${bi("Aucun profil publié pour l'instant.", "No player profiles published yet.")}</p>`}</main>
<footer><div class="wrap">© ${new Date().getFullYear()} ${esc(siteName)} · <a href="${esc(homeUrl)}">${esc(homeUrl.replace(/^https?:\/\//, ""))}</a></div></footer>
<script>{
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const T = { fr: ${JSON.stringify(`${tFr} · ${siteName}`).replace(/</g, "\\u003c")}, en: ${JSON.stringify(`${tEn} · ${siteName}`).replace(/</g, "\\u003c")} };
  const apply = l => {
    document.documentElement.lang = l; document.title = T[l]; set("s45lang", l);
    document.querySelectorAll("[data-fr]").forEach(el => { el.textContent = el.getAttribute("data-" + l); });
    document.querySelectorAll(".lang button").forEach(b => b.setAttribute("aria-pressed", b.dataset.lang === l));
  };
  document.querySelectorAll(".lang button").forEach(b => b.onclick = () => apply(b.dataset.lang));
  apply(get("s45lang") || (/^fr/i.test(navigator.language) ? "fr" : "en"));
}</script>`;
  const head = `\n<meta name="description" content="${esc(iEn || iFr || rTitle)}">\n<meta property="og:title" content="${esc(`${rTitle} · ${siteName}`)}">\n<meta property="og:site_name" content="${esc(siteName)}">${base ? `\n<link rel="canonical" href="${esc(base + "/")}">` : ""}`;
  fs.writeFileSync(path.join(OUT, "index.html"), shell(`${rTitle} · ${siteName}`, body, head));
}

// ---------- 404 ----------
fs.writeFileSync(path.join(OUT, "404.html"), shell(`Profile not found · ${siteName}`,
  `<header><div class="wrap">${brand}<h1>Profile not found</h1><p>This player profile doesn't exist or is no longer published.</p><p style="margin-top:18px"><a class="brand" href="/">See all player profiles →</a></p></div></header>`,
  `\n<meta name="robots" content="noindex">`));

console.log(`build.js: ${players.length} player page(s) built${site.showRoster === false ? ", roster hidden" : " + roster"}.`);
if (problems.length) { console.log("Problems:\n  " + problems.join("\n  ")); }

// ---------- photos: resize & compress oversized uploads (same file names, so nothing else changes) ----------
async function optimizeImages() {
  const SRC = "images", DST = path.join(OUT, "images");
  if (!fs.existsSync(SRC)) return;
  let sharp = null;
  try { sharp = require("sharp"); } catch (e) { console.log("photos: image tool not installed, copying photos unchanged"); }
  const MAX = 1600;                      // longest side, in pixels
  const LIMIT = 350 * 1024;              // files above this are recompressed even if small in pixels
  let saved = 0, done = 0;
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of walk(SRC)) {
    const out = path.join(DST, path.relative(SRC, f));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const size = fs.statSync(f).size, ext = path.extname(f).toLowerCase();
    if (!sharp || ![".jpg", ".jpeg", ".png", ".webp"].includes(ext)) { fs.copyFileSync(f, out); continue; }
    try {
      const img = sharp(f, { failOn: "none" }).rotate();          // apply the camera's orientation
      const meta = await img.metadata();
      const big = Math.max(meta.width || 0, meta.height || 0) > MAX;
      if (!big && size <= LIMIT) { fs.copyFileSync(f, out); continue; }
      let pipe = img.resize({ width: MAX, height: MAX, fit: "inside", withoutEnlargement: true });
      pipe = ext === ".png" ? pipe.png({ compressionLevel: 9, palette: !meta.hasAlpha ? false : true, quality: 90 })
           : ext === ".webp" ? pipe.webp({ quality: 80 })
           : pipe.jpeg({ quality: 80, mozjpeg: true });
      const buf = await pipe.toBuffer();
      if (buf.length < size) { fs.writeFileSync(out, buf); saved += size - buf.length; done++; console.log(`  photo: ${path.relative(SRC, f)}  ${Math.round(size / 1024)} KB → ${Math.round(buf.length / 1024)} KB`); }
      else fs.copyFileSync(f, out);
    } catch (e) { console.log(`  photo: ${f} could not be processed (${e.message}), copied as is`); fs.copyFileSync(f, out); }
  }
  if (sharp) console.log(`photos: ${done} resized/compressed, ${Math.round(saved / 1048576 * 10) / 10} MB saved`);
}
optimizeImages().catch(e => { console.log("photos: " + e.message); });
