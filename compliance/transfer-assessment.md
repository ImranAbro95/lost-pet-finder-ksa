# Transfer risk assessment: data stored outside Saudi Arabia

Version 2026-12-28 (v1.48: browser push services for alerts; v1.31: UAE and Pakistan added). Complete before launch and keep with this pack.

**What is transferred:** account email and ID, post content (pet photos, area, optional WhatsApp number), private messages, consent records. No sensitive data, no credit data, no children's data.

**Where:** Supabase (database, storage, authentication), region: [region chosen]. Google (sign-in). Cloudflare (website hosting; serves the site, does not store the database). OpenStreetMap Foundation (Nominatim address search, UK/EU servers): only when a user searches for an address or taps the map, their browser sends the typed words or the map point, never name, email or account ID. Device location: read in the browser only after the user presses "Use my location" and allows it; only the pin the user publishes leaves the device (to Supabase, as part of the post). Browser push services, chosen by the user's browser, not by us: Google Firebase Cloud Messaging (Chrome, Android), Apple Push Notification service (Safari, iPhone Home Screen app), Mozilla Push Service (Firefox), Microsoft Windows Push Notification Services (Edge). They receive the push address and an encrypted message (RFC 8291); they cannot read the content. Servers mainly in the USA (since v1.48, only for people who turn alerts on).

**Why it is needed:** the service is free and has no Saudi-hosted option on free plans. Only the minimum data needed to run the service is transferred (data minimisation).

**PDPL route (to confirm with a lawyer):**
- Transfers are allowed for listed purposes, including providing a service or benefit to the data subject, if they do not harm national security or vital interests, and data is minimised.
- SDAIA has not published an adequacy list; prefer a region in a jurisdiction with strong data protection (for example the EU, such as Frankfurt), and record why.
- Safeguards: Saudi Standard Contractual Clauses (SCCs) published with the updated Transfer Regulations, or the processor's own data processing agreement plus this assessment. Check whether Supabase will sign the Saudi SCCs; if not, record the processor's DPA and security commitments.
- Keep this risk assessment: purpose, data, safeguards, recipient country, minimisation.

**Risks and mitigations**
| Risk | Mitigation |
| --- | --- |
| Foreign access to data | EU region; minimal data; no sensitive data |
| Address text sent to Nominatim | Only typed words or a map point, no identity; one search per press of "Find"; users are told in the privacy notice |
| Processor breach | Supabase security commitments; breach runbook |
| Push service sees that an alert was sent to a device (v1.48) | Encrypted payload with no phone, exact place or photo; opt-in; 90-day expiry; user can block in browser |
| Law change: draft 2026 amendment (Art. 23) proposes storing personal data inside the Kingdom; draft Art. 34 proposes registration for offshore transfers | Track the amendments; if adopted, move to a Saudi-hosted database (e.g. Google Cloud Dammam or Oracle Jeddah/Riyadh) and register with SDAIA if required |

## UAE and Pakistan users (since v1.24)

**UAE and Pakistan (since v1.24): waiting for lawyer review (backlog B20261205184501).**

The same data goes to the same processors and region for every country; nothing extra is collected.

| Country | Transfer | Basis stated in the notice | To confirm with a lawyer |
| --- | --- | --- | --- |
| United Arab Emirates | Out of the UAE to the Supabase region [region] | The user's consent, data minimised, with the safeguards the UAE law requires for transfers abroad | Whether consent is enough or the region needs an adequacy decision or contract clauses; which authority supervises; any registration |
| Pakistan | Out of Pakistan to the Supabase region [region] | The user's consent | Whether a data protection law has passed by launch, and any localisation or registration rule it sets |

Decision: [approve / revise], date, signed by [operator].
