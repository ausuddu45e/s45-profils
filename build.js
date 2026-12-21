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
const RESERVED = new Set(["images", "players", "content", "dist", "index", "404", "admin"]);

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

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
if (fs.existsSync("images")) fs.cpSync("images", path.join(OUT, "images"), { recursive: true });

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

  const cfg = { base: "../", siteName, homeUrl: site.homeUrl || "https://www.s-45.ca", logo: site.logo || "", accentColor: accent, rosterLink: site.showRoster !== false };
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
  const cards = sorted.map(({ slug, name, P }) => `
  <a class="card" href="${slug}/"><div class="ph">${P.headshot ? `<img src="${esc(P.headshot)}" alt="" loading="lazy">` : ""}</div>
  <div class="tx"><h2>${esc(name)}</h2><div class="p">${esc([P.number ? `#${P.number}` : "", P.position, P.gradYear ? `Class of ${P.gradYear}` : ""].filter(Boolean).join(" · "))}</div><div class="t">${esc([P.team, P.league].filter(Boolean).join(" · "))}</div></div></a>`).join("");
  const rTitle = site.rosterTitle || "Player profiles";
  const body = `<header><div class="wrap">${brand}<h1>${esc(rTitle)}</h1>${site.rosterIntro ? `<p>${esc(site.rosterIntro)}</p>` : ""}</div></header>
<main class="wrap">${cards ? `<div class="grid">${cards}</div>` : `<p class="empty">No player profiles published yet.</p>`}</main>
<footer><div class="wrap">© ${new Date().getFullYear()} ${esc(siteName)} · <a href="${esc(homeUrl)}">${esc(homeUrl.replace(/^https?:\/\//, ""))}</a></div></footer>`;
  const head = `\n<meta name="description" content="${esc(site.rosterIntro || rTitle)}">\n<meta property="og:title" content="${esc(`${rTitle} · ${siteName}`)}">\n<meta property="og:site_name" content="${esc(siteName)}">${base ? `\n<link rel="canonical" href="${esc(base + "/")}">` : ""}`;
  fs.writeFileSync(path.join(OUT, "index.html"), shell(`${rTitle} · ${siteName}`, body, head));
}

// ---------- 404 ----------
fs.writeFileSync(path.join(OUT, "404.html"), shell(`Profile not found · ${siteName}`,
  `<header><div class="wrap">${brand}<h1>Profile not found</h1><p>This player profile doesn't exist or is no longer published.</p><p style="margin-top:18px"><a class="brand" href="/">See all player profiles →</a></p></div></header>`,
  `\n<meta name="robots" content="noindex">`));

console.log(`build.js: ${players.length} player page(s) built${site.showRoster === false ? ", roster hidden" : " + roster"}.`);
if (problems.length) { console.log("Problems:\n  " + problems.join("\n  ")); }
