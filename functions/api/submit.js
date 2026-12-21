// POST /api/submit — saves a parent's submission as a NEW, UNPUBLISHED player in GitHub (one commit:
// the player file + photos + schedule file). You review it in Pages CMS and tick "Published".
import { json, codeOk, gh } from "../../lib/form-lib.js";

const MAX_PHOTOS = 16, MAX_FILE = 6 * 1024 * 1024;   // per file, after the browser has resized photos

const str = (v, max = 300) => String(v ?? "").replace(/\s+$/g, "").slice(0, max);
const line = (v, max = 200) => str(v, max).replace(/[\r\n]+/g, " ").trim();
const num = v => (v === "" || v == null || isNaN(+v)) ? undefined : +v;
const url = v => /^https?:\/\/\S+$/i.test(String(v || "").trim()) ? String(v).trim().slice(0, 500) : "";
const pick = (v, allowed, dflt = "") => allowed.includes(v) ? v : dflt;
const list = (a, max) => (Array.isArray(a) ? a : []).slice(0, max);
const slugify = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const fileName = (s, ext) => (slugify(String(s || "").replace(/\.[^.]+$/, "")) || "file").slice(0, 40) + ext;
const b64size = b => Math.floor(String(b || "").length * 3 / 4);

// Only fields the profile uses are kept; everything is trimmed and length-limited.
function buildPlayer(d, slug) {
  const P = d.player || {}, M = d.measurables || {}, A = d.academics || {}, S = d.schedule || {}, C = d.contact || {};
  const statLine = (r, goalie) => {
    const base = { season: line(r.season, 20), type: pick(r.type, ["season", "playoffs", "provincials", "other"], "season"), typeOther: line(r.typeOther, 60), team: line(r.team, 120), gp: num(r.gp) };
    return goalie ? { ...base, w: num(r.w), l: num(r.l), gaa: line(r.gaa, 10), svp: line(r.svp, 10), so: num(r.so) }
                  : { ...base, g: num(r.g), a: num(r.a), pim: num(r.pim), plusMinus: num(r.plusMinus) };
  };
  const goalie = P.position === "Goalie";
  return {
    address: slug,
    published: false,
    accentColor: "",
    shareImage: "",
    seasonLabel: line(d.seasonLabel, 20),
    player: {
      firstName: line(P.firstName, 60), lastName: line(P.lastName, 60), number: line(P.number, 4),
      position: pick(P.position, ["Goalie", "Defence", "Forward"]), nickname: line(P.nickname, 40),
      team: line(P.team, 120), teamLogo: "", league: line(P.league, 120), gradYear: line(P.gradYear, 4),
      hometown: line(P.hometown, 80), eliteProspects: /eliteprospects\.com\//i.test(P.eliteProspects || "") ? url(P.eliteProspects) : "",
      headshot: "", commitment: line(P.commitment, 120),
    },
    measurables: { height: line(M.height, 12), weight: line(M.weight, 12), hand: pick(M.hand, ["Left", "Right"]), birthYear: line(M.birthYear, 4) },
    interview: { title: line(d.interview?.title, 120), youtube: url(d.interview?.youtube), length: line(d.interview?.length, 10) },
    highlights: list(d.highlights, 20).map(h => ({ title: line(h.title, 120), youtube: url(h.youtube), length: line(h.length, 10) })).filter(h => h.youtube),
    stats: goalie ? { goalie: list(d.stats, 30).map(r => statLine(r, true)).filter(r => r.season), skater: [] }
                  : { goalie: [], skater: list(d.stats, 30).map(r => statLine(r, false)).filter(r => r.season) },
    schedule: { fullScheduleUrl: url(S.fullScheduleUrl), importFile: "", paste: str(S.paste, 8000), games: [] },
    gallery: [],
    bio: str(d.bio, 6000),
    academics: { school: line(A.school, 120), gradeType: pick(A.gradeType, ["GPA", "Average"], "GPA"), gpa: line(A.gpa, 20), gradYear: line(A.gradYear, 4), notes: str(A.notes, 2000), transcriptUrl: url(A.transcriptUrl) },
    athletics: str(d.athletics, 2000),
    answers: Object.fromEntries(["goals", "style", "model", "team", "fit"].map(k => [k, str(d.answers?.[k], 1500).trim()])),
    coaches: list(d.coaches, 12).map(c => ({ name: line(c.name, 80), role: line(c.role, 120), years: line(c.years, 30), bio: str(c.bio, 1200), email: line(c.email, 120), phone: line(c.phone, 30) })).filter(c => c.name),
    contact: { headline: "Get in touch", message: `Coaches and scouts: send a message about ${line(P.firstName, 60)} using the form and get a reply within 24 hours.`, formKey: "", socials: list(C.socials, 6).map(s => ({ label: line(s.label, 30), url: url(s.url) })).filter(s => s.url) },
  };
}

export async function onRequestPost({ request, env }) {
  if (!env.FAMILY_CODE || !env.GITHUB_TOKEN) return json({ ok: false, error: "not_configured" }, 503);
  const len = +request.headers.get("content-length") || 0;
  if (len > 60 * 1024 * 1024) return json({ ok: false, error: "too_big" }, 413);
  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: "bad_request" }, 400); }
  if (!codeOk(env, body.code)) return json({ ok: false, error: "bad_code" }, 401);
  if (body.website) return json({ ok: true, slug: "" });                     // spam trap (hidden field)
  const d = body.data || {};
  if (!d.consent) return json({ ok: false, error: "no_consent" }, 400);
  const first = line(d.player?.firstName, 60), last = line(d.player?.lastName, 60);
  if (!first || !last) return json({ ok: false, error: "missing_name" }, 400);

  const { call, branch } = gh(env);
  try {
    // web address: firstname-lastname, or -2, -3… if that player already exists (never overwrite)
    const base = slugify(`${first} ${last}`) || "player";
    let slug = base;
    for (let n = 2; await call("GET", `/contents/players/${slug}.json?ref=${branch}`); n++) slug = `${base}-${n}`;

    const player = buildPlayer(d, slug);
    const files = [];                                                            // { path, b64 }
    const photos = list(body.photos, MAX_PHOTOS + 2);
    let galleryN = 0;
    for (const p of photos) {
      if (!p || !p.b64 || b64size(p.b64) > MAX_FILE) continue;
      const ext = /png/i.test(p.type) ? ".png" : ".jpg";
      if (p.role === "headshot") { const path = `images/${slug}/headshot${ext}`; files.push({ path, b64: p.b64 }); player.player.headshot = path; }
      else if (p.role === "teamLogo") { const path = `images/${slug}/team-logo${ext}`; files.push({ path, b64: p.b64 }); player.player.teamLogo = path; }
      else if (p.role === "gallery" && galleryN < MAX_PHOTOS) {
        const path = `images/${slug}/gallery-${String(++galleryN).padStart(2, "0")}-${fileName(p.name, ext)}`;
        files.push({ path, b64: p.b64 }); player.gallery.push({ src: path, caption: line(p.caption, 120) });
      }
    }
    const sf = body.scheduleFile;
    if (sf && sf.b64 && b64size(sf.b64) <= MAX_FILE && /\.(xlsx|csv)$/i.test(sf.name || "")) {
      const path = `schedules/${slug}${/\.csv$/i.test(sf.name) ? ".csv" : ".xlsx"}`;
      files.push({ path, b64: sf.b64 }); player.schedule.importFile = path;
    }
    files.push({ path: `players/${slug}.json`, b64: btoa(unescape(encodeURIComponent(JSON.stringify(player, null, 2) + "\n"))) });

    // one commit for everything (so Cloudflare rebuilds once)
    const ref = await call("GET", `/git/ref/heads/${branch}`);
    const head = await call("GET", `/git/commits/${ref.object.sha}`);
    const tree = [];
    for (const f of files) {
      const blob = await call("POST", "/git/blobs", { content: f.b64, encoding: "base64" });
      tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    const newTree = await call("POST", "/git/trees", { base_tree: head.tree.sha, tree });
    const commit = await call("POST", "/git/commits", { message: `New profile submitted by family: ${first} ${last} (unpublished)`, tree: newTree.sha, parents: [ref.object.sha] });
    await call("PATCH", `/git/refs/heads/${branch}`, { sha: commit.sha });

    // the S-45 Web3Forms key (public by design) lets the page send you the notification email
    let notifyKey = "";
    try { const s = await call("GET", `/contents/content/site.json?ref=${branch}`); notifyKey = JSON.parse(decodeURIComponent(escape(atob(s.content.replace(/\n/g, ""))))).formKey || ""; } catch (e) {}
    return json({ ok: true, slug, name: `${first} ${last}`, photos: player.gallery.length + (player.player.headshot ? 1 : 0), notifyKey });
  } catch (e) {
    console.log(e.message);
    return json({ ok: false, error: "save_failed" }, 502);
  }
}
