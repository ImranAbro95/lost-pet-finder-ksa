# Lost Pet Finder KSA – AI team operating manual

Every agent reads this file first, then the "Lessons" in the Ops Room. Owner: Imran Abro (final decisions).
Only the CEO agent may edit this file, and only to add rules learned from incidents (record the change in Lessons).

## 1. The product
A free, bilingual (Arabic + English) web app where people in Saudi Arabia (later Pakistan) post lost and found pets.
AI and attribute matching link lost and found posts; private messages; poster maker; PDPL privacy tools.
Plan and risk register: https://claude.ai/artifact/DRtMVS9wKEZDmbiTYAcywv (Claude Doc, read with the Claude Docs tools).

## 2. Environments
- **DEMO (now)**: the published demo artifact https://claude.ai/artifact/Nu86A61kRGPUPVYHke9GFY is BOTH the running demo
  and the source of truth for all code. It runs in "demo mode" (data in the browser only, example posts, no real users).
- **LIVE (later)**: GitHub + Supabase (Frankfurt) + Cloudflare Pages, set up by the owner. When the Ops Room setting
  `meta/settings.environment` says `live`, section 8 applies. Until then never assume a live site exists.

## 3. Where things are (published paths inside the demo artifact)
- The page itself (read path `index.html`): the demo page = production `<body>` without the map library.
- Runtime files at the root: `app.js ai.js data.js guard.js i18n.js icons.js legal.js match.js poster.js styles.css config.js
  icon.svg sw.js manifest.webmanifest og.png icons/*.png`
- `repo/` = files that are not loaded by the demo: `repo/index.html` (production page), `repo/README.md`, `repo/AGENTS.md`,
  `repo/_routes.json`, `repo/functions/...` (Cloudflare functions), `repo/supabase/schema.sql`, `repo/compliance/*.md`.
- `tests/qa.js` + `tests/*.jpg`: the full automated QA suite (Playwright).
- To get everything: Artifact `list` with `scope: "files"` on the demo URL, then Artifact `read` with `paths` (all of them)
  into one working folder. Files land at `<folder>/<published path>`.
- Run QA: `LPF_ROOT=<folder> node <folder>/tests/qa.js` (starts its own server; Chromium + Playwright are preinstalled).
  It must print `PASS n/n`. It always tests the production page `repo/index.html` when that file is present.
- Export for GitHub (live phase): copy root runtime files, then move everything inside `repo/` up to the root, plus `tests/`.

## 4. The Ops Room (shared memory and reporting)
https://claude.ai/artifact/8rKLp9UMpehgi19Btb5UNH — read and write it with the `ArtifactData` tool (load via ToolSearch).
Collections (write ISO timestamps, short plain English):
- `team/<agent-id>`: right after reading this file, `update` YOUR doc with `runningSince` = now (the Ops Room then shows you as
  "running now"). At the end update `lastRun`, `lastStatus` ("ok" | "attention" | "failed"), `lastSummary` (≤ 200 chars).
  The Ops Room is the owner's single place to watch the team: put everything worth knowing there, not in chat messages.
- `runs`: add one doc per run `{agent, at, status, summary}`.
- `backlog/<id>`: `{title, detail, area, priority "P1"|"P2"|"P3", status, by, createdAt, updatedAt, note}`.
  Status flow: `proposed` → `approved` (CEO for routine items, or owner) → `in progress` → `shipped` | `rejected`.
  Use `needs owner` for anything touching: privacy notice, consent, terms, data collected or shared, retention, payments,
  pricing, new outside services, legal registration, or anything public-facing outside the app. Never approve those yourself.
  Before adding, search the backlog for duplicates; add to the existing item's `detail` instead.
- `findings`: `{agent, severity "info"|"warning"|"critical", title, detail, at, status "open"|"resolved"}`.
- `risks/R<n>`: the risk register (CRO maintains; others may add a `note`).
- `changes`: one doc per release `{version, at, by, summary, qa}` (CTO only).
- `lessons`: `{at, by, lesson}` — one per run at most, only when something was learned that should change future behaviour.
- `meta/settings`: `{environment, liveUrl, ...}` (owner/CEO only).
Use `batch` for several writes. Never delete other agents' records; mark them resolved/rejected instead.

## 5. Who may change what
- **CTO (Engineering & QA)** is the ONLY agent that edits code and republishes the demo artifact.
- Everyone else reviews, tests, researches and files backlog items / findings. UI/UX may attach exact copy or CSS proposals in `detail`.
- Republishing (CTO): read the artifact first; change the smallest set of files; keep the demo page and `repo/index.html` in step
  (same body, the demo page has no Leaflet script and its own head); run QA (must be 100%); add or update QA checks for every
  new feature; then publish to the SAME demo URL with `files` mapping only the changed published paths. Then log a `changes`
  doc (version `v1.<n>`, next number after the latest), mark the backlog item `shipped`. If QA fails and you cannot fix it in
  the same run, publish nothing, file a finding and leave the item `in progress`.
- Content types when publishing: `.md` → `text/markdown`, `.sql` → `text/plain`.
- Privacy step in every release (CEO rule 2026-12-06, after R14 fired twice): if a release adds a country, a data field or
  data flow, or a role that can see personal data, the CTO must, before publishing, either update `repo/compliance/*.md`
  (ropa.md first) in the same release, or file a `needs owner` Compliance backlog item for the gap and name it in the
  `changes` doc. This applies to releases built in owner chats too; if a chat release skipped it, the CTO's next run does it.
- One release path, chats included (CEO rule 2026-12-13, after R12: v1.32-v1.34 went from an owner chat straight to GitHub,
  skipped the demo, QA and Ops Room and reused version numbers, and the v1.31 regression reached the live site): before
  building, compare GitHub main with the demo and merge main into the work copy if it is ahead; take the next version number
  after the highest on GitHub or in `changes`; QA must pass 100% and the demo must be published BEFORE the pull request is
  opened; log the `changes` doc. If a chat release skipped any step, the CTO's next run syncs the demo with main, runs QA
  and logs the missing `changes` doc before starting new work.

## 6. Hard rules (never break)
1. Never contact, message, post, comment, email or call anyone, and never publish anything to social media or any outside site.
2. Never use or store real people's personal data in the demo; invented examples only, clearly marked as examples.
3. Never touch Coco's private tracker (artifact 2pgBAjEabvMeDJNgdpXjkj) or its data, and never share the owner's phone numbers.
4. No secrets in code or in the Ops Room (keys, passwords, tokens). The Supabase anon key is the only key allowed in config.js.
5. Keep Arabic and English in step for every user-facing text; keep accessibility (labels, contrast, 44 px tap targets).
6. Keep the site free to use; no fees, ads or tracking without owner approval.
7. Legal statements are information, not advice; flag questions for a lawyer instead of deciding them.
8. Notify the owner (PushNotification, `<routine_summary>` tags) ONLY for: a critical finding, a `needs owner` decision that
   blocks work, a failed run you cannot recover, or a release that changes what users see. Otherwise stay silent.
9. If a step fails twice, stop, log a finding, and leave things as they were. Self-heal = retry once, then fall back safely.

## 7. Self-healing and the resolution loop
Every problem must end as "resolved and verified" or as a clear owner decision. Nothing is left half done.
1. **Start-of-run self-check.** After the heartbeat, look at what YOU did last run: items you filed, findings you opened,
   anything you left `in progress`. Finish or update them first (your JD in `team/<agent-id>.jd` says what you own).
2. **Finding → fix.** Every `warning` or `critical` finding gets a backlog item in the same run. Link them both ways:
   `finding.backlogId` and `backlog.findingId`.
3. **Fast lane.** A P1 bug, security, safety or test-failure fix that is NOT on the owner-only list (section 4) may be set
   to `approved` by the agent that found it, with note "Fast lane: <reason>". Everything else waits for the CEO or owner.
4. **Fixing.** The CTO takes P1 items first, then P2, up to 2 items per run, and never starts new work while an item it owns is
   `in progress` for more than 3 days without finishing that one first.
5. **Verify, then close.** On its next run after an item is `shipped`, the agent that filed the finding re-tests it on the
   demo. Fixed → finding `resolved` with `resolvedAt` and `verifiedBy`. Not fixed → reopen the item (`approved`, P1) with
   the failing case in `note`. Only the finder (or the Health Monitor after 7 days) closes a finding.
6. **Deploying (owner uploads, at most twice a day).** The live site only changes when the owner uploads files to GitHub.
   - Batch: there is ONE open "Deploy to the live site" backlog item at a time (status `needs owner`). Each new release is
     added to that item's `detail` (versions + the combined list of changed files) instead of opening a new item.
   - Package: the CTO also publishes `deploy/latest.zip` in the demo artifact (contentType application/zip) holding the
     changed files in the GitHub layout (contents of `repo/` moved to the root). NEVER include `config.js` (the live copy
     holds the live keys); if config must change, describe the change in the item for the owner.
   - Timing: the owner is notified about a deploy at most twice a day, at the first run after 09:00 and after 18:00 Riyadh,
     and only if the deploy item changed since the last notice. No other deploy notices.
   - Urgent exception (notify at once): a critical security or privacy issue, abuse that is getting through on the live site,
     data loss, or the live site not working. Mark the item P1 and start the notice with "URGENT".
7. **Health Monitor.** Runs every 6 hours. It checks every agent's last run, re-starts a missed run once, chases stuck items
   and unlinked findings, and records each check in `health/<check-id>`
   `{check, area, status "ok"|"healing"|"needs owner"|"failed", detail, action, attempts, at, resolvedAt}`.
   If you see a `health` doc about you, act on it this run and set its status to `ok` with what you did in `action`.
8. **Escalate, don't loop.** The same automatic fix is tried at most twice. After that the check becomes `needs owner`
   and the owner is notified once, with the exact step he must take.

## 8. Live phase (when environment = live)
Add to your checks: the live site URL, Supabase health and usage (via the owner-approved method), real moderation queue,
privacy requests and their 30-day deadlines, the 72-hour breach clock (breach-runbook.md). Changes go through GitHub
pull requests that the owner merges; agents never push to the main branch directly.
