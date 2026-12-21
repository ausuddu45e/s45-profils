// Shared helpers for the parent form (Cloudflare Pages Functions).
// Settings (Cloudflare → s45-profils → Settings → Variables and secrets):
//   FAMILY_CODE   the code you give to families (Secret)
//   GITHUB_TOKEN  fine-grained GitHub token: only the s45-profils repository, "Contents: Read and write" (Secret)
//   GITHUB_REPO   ausuddu45e/s45-profils  (plain text; optional, this is the default)
//   GITHUB_BRANCH main                    (plain text; optional, this is the default)

export const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export function codeOk(env, code) {
  const want = String(env.FAMILY_CODE || "");
  const got = String(code || "").trim();
  if (!want || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

export function gh(env) {
  const repo = env.GITHUB_REPO || "ausuddu45e/s45-profils";
  const branch = env.GITHUB_BRANCH || "main";
  const call = async (method, path, body) => {
    const r = await fetch(`https://api.github.com/repos/${repo}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${env.GITHUB_TOKEN}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "s45-profils-form",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 404 && method === "GET") return null;
    if (!r.ok) throw new Error(`GitHub ${method} ${path.split("?")[0]} → ${r.status} ${(await r.text()).slice(0, 200)}`);
    return r.json();
  };
  return { call, repo, branch };
}
