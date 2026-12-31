# PDPL compliance pack – Lost Pet Finder KSA

Version 2026-12-09 (v1.31: UAE and Pakistan added; v1.22 administrator dashboard is ROPA row 23). These documents show how the site meets Saudi Arabia's Personal Data Protection Law (PDPL) and its Implementing Regulations. They are written to be kept up to date by the operator and, later, by the Compliance agent.

**This is not legal advice.** It was prepared from secondary legal sources (law-firm and compliance-firm summaries) because the official texts could not all be read online during preparation. Have a Saudi-qualified lawyer review it before a wide public launch.

| File | What it is |
| --- | --- |
| `ropa.md` | Record of processing activities (what data, why, legal basis, recipients, retention, transfers) |
| `retention.md` | How long each kind of data is kept and how it is destroyed |
| `rights-requests.md` | How requests for access, copy, correction, deletion and consent withdrawal are handled (30 days) |
| `breach-runbook.md` | What to do in the first 72 hours after a data breach |
| `transfer-assessment.md` | Risk assessment for storing data on servers outside Saudi Arabia |
| `launch-checklist.md` | What must be done before going live, including open legal questions |
| `ai-policy.md` | AI policy and impact assessment for photo matching (v1.54) |

## Countries covered (since v1.24)

The site serves Saudi Arabia, the United Arab Emirates and Pakistan. The visitor's country is guessed from the device time zone inside the browser and kept only in the browser; the privacy notice and terms show that country's version (`legal.js`).

| Country | Law the notice refers to | Supervising authority named in the notice | Status |
| --- | --- | --- | --- |
| Saudi Arabia | Personal Data Protection Law (PDPL) and its regulations | Saudi Data and AI Authority (SDAIA) | This pack, written for PDPL |
| United Arab Emirates | Federal Decree-Law No. 45 of 2021 on the Protection of Personal Data | "The competent UAE data protection authority" (neutral wording since v1.31: which body supervises private-sector processing is not clearly settled) | **UAE and Pakistan (since v1.24): waiting for lawyer review (backlog B20261205184501).** |
| Pakistan | No general personal data protection law in force; Prevention of Electronic Crimes Act 2016 | None named ("the relevant authorities in Pakistan") | **UAE and Pakistan (since v1.24): waiting for lawyer review (backlog B20261205184501).** |

Until a lawyer advises otherwise, people in the UAE and Pakistan get the same protections, rights tools and deadlines as people in Saudi Arabia. Open gap: consent records do not yet show which country's notice was accepted (backlog B20261128184948, approved 2026-12-09).

## How the site itself complies (built in)

| PDPL requirement | Where it is in the site |
| --- | --- |
| Notice before collection, plain language, Arabic and English | `legal.js` (Privacy notice), shown on sign-in and before first post |
| Consent: informed, per purpose, provable, withdrawable | Consent screen + `consents` table (purpose, version, time); separate tick for public WhatsApp; per-post consent; withdraw by deleting or closing a post (a closed or reunited post loses its WhatsApp number), "Remove my WhatsApp number" in My account (sets `consents.withdrawn_at`, v1.11), or deleting the account |
| Right to be informed | Privacy notice page |
| Right of access and copy | My account → Download my data (JSON) |
| Right to correction | Edit post |
| Right to destruction | Delete post; Delete my account (removes photos, posts, messages, marks, fingerprints, profile) |
| Data minimisation | Only Google email kept for sign-in, never shown; no names, no tracking or advertising cookies |
| Retention | Daily database job (`schema.sql` section 8) and daily photo clean-up (section 15, `supabase/functions/lpf-photo-cleanup`) |
| Security | Database row-level security, admin-only moderation, blocking, encrypted connections |
| Accountability | `privacy_log` table (accept, export, delete actions), this pack |
| Minors | 18+ confirmation; under-18s asked to have a parent post |
