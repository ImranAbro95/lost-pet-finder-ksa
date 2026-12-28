# Launch checklist (PDPL and safety)

## Must do before going live
- [ ] Fill in `config.js`: `operatorName`, `contactEmail` (an inbox you check), `dataRegion` (your Supabase region).
- [ ] Choose a Supabase region in a strong data-protection jurisdiction (for example Frankfurt, EU) and record it in `transfer-assessment.md`.
- [ ] Complete and sign `transfer-assessment.md`.
- [ ] Turn on 2-step verification for Google, GitHub, Supabase and Cloudflare.
- [ ] Run `supabase/schema.sql` and make yourself admin (last lines of the file).
- [ ] Check the daily retention job exists: Supabase → Database → Cron (or `select * from cron.job;`).
- [ ] Have a native Arabic speaker read the Privacy notice and Terms (`legal.js`).
- [ ] Test: sign in, post, edit, download my data, delete post, delete account.
- [ ] Turn on Cloudflare Web Analytics (Pages project → Metrics). It uses no cookies; the Privacy notice already says so.
- [ ] Paste a post link into WhatsApp and check that the photo preview appears.
- [ ] On an Android phone, check that "Install" appears on the home page; on iPhone, Share → Add to Home Screen.

## Ask a Saudi lawyer (open questions)
- v1.48 alerts: is a push address personal data under PDPL / UAE PDPL? Are browser push services (Google, Apple, Mozilla, Microsoft) our processors or the user's own providers, and does sending through them count as a transfer abroad needing its own basis? Is a helper's chosen district location data needing extra care?
1. Must the operator register in SDAIA's National Register of Controllers? (Required today where the main activity is processing personal data or sensitive data is processed; a draft 2026 amendment would require it for any transfer outside the Kingdom.)
2. Is a Data Protection Officer required? (Likely not: no sensitive data and no large-scale systematic monitoring; confirm.)
3. Best transfer safeguard with Supabase: Saudi SCCs or another route.
4. Status of the October 2026 draft amendments (data localisation, registration, 72-hour notice for all breaches).
5. Whether a commercial registration is needed while the service is free and non-commercial.
6. If the operator is not a Saudi entity: use SDAIA's new foreign-entity registration (MOFA authentication) now, or wait for draft Art. 34?
7. If draft Art. 23(2) is adopted as written: is an EU-hosted database still allowed with transfer safeguards, or is a copy in Saudi Arabia needed?
8. Which privacy notice changes does the draft imply (Arabic-first plain language, breach notice without a harm test, "deemed rejected" rights requests)?
9. Pakistan (before any launch there): would a lost-pet site count as a "social media" platform under the PECA 2025 registration plan (announced 24 Nov 2026: registrants must appoint authorised local representatives in Pakistan)?
10. Legal basis for collecting third-party posts from other sites (feature switched off since v1.8; ask before it is ever switched back on).
11. Draft Art. 34 would also require registration for natural persons processing personal data beyond personal or family use: does that apply to the owner running the site as an individual?
12. Is a per-user consent log (purpose, version, time) enough proof of per-post consent, or must each consent be linked to the post? (Finding F20261128184948b.)
13. Do form drafts kept only on the user's device need to be in the privacy notice? (Finding F20261128184949c.)
14. Does SDAIA's foreign-controller registration need a commercial registration? (Clyde & Co, 8 Oct 2026, is unclear.)

Sources for 6-14: Ops Room findings F20261125211802 to F20261125211806 and F20261128184948a. Information to discuss with the lawyer, not legal advice.

## Keep doing after launch
- Reply to privacy emails within 30 days (`rights-requests.md`).
- Review reports in the Moderation page at least daily: the site promises a review within 48 hours (Terms, and the line next to every Report button). Each hide or un-hide is written to the Removal log automatically (since v1.15).
- Photo clean-up runs automatically every day (`retention.md`); glance at `photo_removals` monthly.
- Re-check this pack whenever a feature changes what data is collected.
