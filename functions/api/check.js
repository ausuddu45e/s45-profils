// POST /api/check  { code }  →  { ok: true } if the family code is right (used before showing the form)
import { json, codeOk } from "../../lib/form-lib.js";

export async function onRequestPost({ request, env }) {
  let body = {};
  try { body = await request.json(); } catch (e) {}
  if (!env.FAMILY_CODE || !env.GITHUB_TOKEN) return json({ ok: false, error: "not_configured" }, 503);
  await new Promise(r => setTimeout(r, 400));          // slows down code guessing
  return codeOk(env, body.code) ? json({ ok: true }) : json({ ok: false, error: "bad_code" }, 401);
}
