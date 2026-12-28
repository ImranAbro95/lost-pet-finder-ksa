# Retention and destruction schedule

| Data | Kept for | How it is destroyed |
| --- | --- | --- |
| Open post | 120 days, then automatically closed | Daily database job (`lpf-retention`) |
| Partner invite not used (since v1.47) | 7 days | Deleted when the owner next creates an invite (`create_partner_invite`) |
| Partner status record after it ends (since v1.47) | 365 days | Cleared by `end_partner` |
| Push subscriptions, match alerts and helper alerts (since v1.48) | 90 days, or until turned off, post closed/deleted, push address gone (404/410) or account deleted | Daily job (`lpf-alerts-retention`) + cascade + removed when the push service says the address is gone |
| Neighbour helper choices (since v1.48) | 90 days unless renewed, or until turned off or account deleted | Daily job (`lpf-alerts-retention`) + cascade |
| Alert logs (`match_alerts`, `helper_alerts`, `alert_runs`, since v1.48) | With the post, or 90 days | Daily job + cascade |
| Closed, reunited or hidden post (with fingerprints and marks) | Deleted 365 days after it was created | Daily database job; its photo files go with it (see below) |
| Private messages | 365 days | Daily database job |
| Reports (flags) | 365 days | Daily database job |
| Removal log (posts hidden or shown again by a moderator: date, post id, action, report reasons; no person ids) | 365 days | Daily database job (`lpf-removal-log-retention`, 03:27, since v1.15) |
| "I saw this pet" sightings (area, time, note, optional map point; since v1.17) | Deleted with the post, with the sender's account, or 365 days after sending | Database cascade (post or account deleted) and daily database job (`lpf-sightings-retention`, 03:37). The sender can delete a sighting at any time; the post owner can hide it |
| Daily limit counters on the profile (number of posts and sightings created today + the date; since v1.17) | Replaced every day | Overwritten on the next day's first post or sighting; deleted with the account |
| Pet care requests (since v1.18) | Open until the end date; then closed automatically; done, closed or hidden requests deleted 365 days after closing (`closed_at`) | Daily database job (`lpf-more-retention`, 03:57); offers and chat go with the request (cascade) |
| Care offers (since v1.18) | With their request | Database cascade; on account deletion |
| Adoption listings (since v1.18) | Open 120 days, then closed automatically; adopted, closed or hidden listings deleted 365 days after closing | Daily database job (`lpf-more-retention`); applications and chat go with the listing; photo files by the daily photo clean-up |
| Adoption applications (since v1.18) | With their listing | Database cascade; on account deletion |
| Care and adoption chats, including any shared map point (since v1.18) | 365 days after sending, or with the request/listing | Daily database job (`lpf-more-retention`) and cascade |
| Reports about care, adoption, chats and ratings (since v1.18) | 365 days | Daily database job (`lpf-more-retention`) |
| Vet ratings (since v1.18) | Until the person changes or deletes it, or deletes the account | User action; cascade on account deletion |
| Suggested places (since v1.18) | Pending: until reviewed (deleted on account deletion); rejected: 365 days after review; approved: kept as public business information without the suggester's id | Daily database job (`lpf-more-retention`); `delete_my_account()` |
| Monthly adoption-listing counter on the profile (since v1.18) | Replaced each month | Overwritten by the next month's first listing; deleted with the account |
| Help chat questions, vets-page location (since v1.18) | Not stored | Stay in the browser; nothing to destroy |
| Account, profile, consents | Until the user deletes the account | "Delete my account" removes everything linked to it, photo files first |
| Privacy action log | 5 years | Daily database job |
| Post photos (files) | With the post | Daily photo clean-up (`lpf-photo-cleanup`, 03:47, since v1.14): removes the files of every deleted post (by the user, a moderator, account deletion or the daily job), photos taken off a post while editing, and uploads no post uses after 2 days. A file a post still uses is never removed. |

**Photo clean-up (automatic since v1.14):** deleting a post puts its photo files on a removal list in the database (`photo_removals`, `schema.sql` section 15). Database code cannot delete storage files, so the Edge Function `supabase/functions/lpf-photo-cleanup` removes them through the Storage API once a day; files it could not remove stay on the list and are tried again the next day. Check: Supabase → Table Editor → `photo_removals` should be empty or only hold today's entries.

In short: everything new in v1.18 is deleted 365 days after closing (care requests, adoption listings) or after sending (chats, reports).

Backups: Supabase free plan keeps short-term backups; deleted data disappears from them when they roll over. State this if anyone asks.
