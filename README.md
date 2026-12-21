# S-45 player profiles — profils.s-45.ca

One project for every player. One shared design. Each player is one entry in the editing form and gets
their own page at `profils.s-45.ca/<web-address>`. Change the design once and every profile updates.

```
player.html          the shared design for every profile (change it once, all players update)
players/*.json       one file per player (edited through the form, never by hand)
content/site.json    site settings: organization name, crest, main website, player list on/off
images/              all photos (uploaded through the form)
build.js             builds the pages on Cloudflare: one per player + the player list + link previews
.pages.yml           turns the files above into the editing form (Pages CMS)
```

---

## One-time setup

1. **GitHub:** create a new repository `s45-profils` (Public or Private). Upload everything in this folder.
   `.pages.yml` is usually skipped by drag-and-drop: create it with **Add file → Create new file**, name `.pages.yml`, paste its contents.
2. **Cloudflare:** Workers & Pages → Create application → the **Pages** route (Deploy a site from your account → GitHub) → pick `s45-profils`.
   - Framework preset: **None**
   - Build command: `node build.js`
   - Build output directory: `dist`
3. **Address:** in the Cloudflare project → **Custom domains → Set up a custom domain** → `profils.s-45.ca` → **Begin CNAME setup**.
   Then in **GoDaddy DNS** for s-45.ca → **Add New Record**: Type `CNAME`, Name `profils`, Value `<your-project>.pages.dev` (copy it from Cloudflare).
4. **Editing form:** app.pagescms.org → open `s45-profils`.
   In **Site settings**, upload the S-45 crest (square PNG) and check the texts.

## Adding a player (about 10 minutes, all in the form)

1. app.pagescms.org → `s45-profils` → **Players** → **New entry** (or duplicate an existing player).
2. **Web address**: `firstname-lastname` (lowercase, dashes, no accents) → becomes `profils.s-45.ca/firstname-lastname`.
3. Fill in the sections, upload photos, paste YouTube links → **Save**.
4. About a minute later the profile is live and appears in the player list.

To take a profile offline without deleting it, untick **Published**.

## Changing the design for everyone

Edit `player.html` (or ask for a change and upload the new file). Every profile is rebuilt with it on the next deploy.
Tip: check the result on one profile before telling families.

## Optional: an s-45.ca/firstname-lastname address

`www.s-45.ca` belongs to systeme.io. For a player who should also have `s-45.ca/jordan-reyes`, create a blank systeme.io page,
set its URL path to `jordan-reyes`, and add a Raw HTML element containing:

```html
<iframe src="https://profils.s-45.ca/jordan-reyes/" style="position:fixed;inset:0;width:100%;height:100%;border:0" title="Jordan Reyes"></iframe>
```

Set that page's title, description and picture in systeme.io's SEO settings so shared links look right.

## Contact form (Web3Forms)

Messages from a profile go to the player's own **Contact form key** if one is set, otherwise to the
**S-45 contact form key** in Site settings. Create a free key at web3forms.com with the email that should
receive messages. No email address is shown on the profiles.

## Schedule: three ways to enter games

1. **Upload Excel schedule** — download the template (link under the field), one game per row, upload. Re-upload when it changes.
2. **Paste games** — one per line: `2027-01-07 | 6:00 PM | away | Opponent | Rink | Address` (rows copied from Excel also work).
3. **Games entered one by one** — for small corrections.

Duplicates (same date + opponent) are merged; past games hide automatically. Lines that can't be read
are listed in the Cloudflare build log. Profiles show the next game + 4 more, then "Show all upcoming games".

## Parent form (profils.s-45.ca/formulaire)

Families fill in a bilingual (FR/EN) form behind a family code. Each submission is saved straight into GitHub
as a NEW, UNPUBLISHED player (with photos and schedule) in one commit, and you get an email (via the S-45
Web3Forms key in Site settings) with the parent's contact details. Review it in Pages CMS → Players, fix what's
needed, tick Published. Existing players are never overwritten (a second "Jane Doe" becomes jane-doe-2).

Files: `public/formulaire/index.html` (the form), `functions/api/check.js` + `functions/api/submit.js`
(Cloudflare runs these), `lib/form-lib.js` (shared code).

Cloudflare → s45-profils → Settings → Variables and Secrets (type: Secret):
- `FAMILY_CODE` — the code you give to families (change it any time, then redeploy)
- `GITHUB_TOKEN` — fine-grained GitHub token, only the s45-profils repository, "Contents: Read and write"

Tip: make the GitHub repository Private so unpublished submissions aren't visible there.

## Photos are optimized automatically

On every build, photos larger than 1600 px or 350 KB are resized (longest side 1600 px) and compressed,
keeping the same file name. Phone/camera photos can be uploaded as they are. The originals stay in GitHub;
only the copies on the website are smaller. The build log lists each photo and how much was saved.
This uses `package.json` (the `sharp` image tool, installed by Cloudflare). If it can't be installed,
photos are simply copied unchanged.

## Photos and link previews

- JPEG, about 1600 px on the long side, under 500 KB. Hero photo: tall portrait, face in the top third.
- Link previews (texts, social media) use the **Link preview picture** if set (1200×630 JPEG), otherwise the hero photo — JPEG or PNG only.
- Videos: upload to YouTube as **Unlisted** and paste the link.

## Privacy for minors

Publish a parent email, not the player's phone, address or school timetable. Only list a coach's email or phone with their permission.

## Families who want to edit their own profile

Give them a separate copy on their own domain (one-player version of this project) instead of access to this one —
access here would let them edit every player.

## Costs

Hosting (Cloudflare Pages), editing (Pages CMS), GitHub, YouTube: free. The subdomain uses your existing s-45.ca.
