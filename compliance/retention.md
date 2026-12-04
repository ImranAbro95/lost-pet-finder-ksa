# Retention and destruction schedule

| Data | Kept for | How it is destroyed |
| --- | --- | --- |
| Open post | 120 days, then automatically closed | Daily database job (`lpf-retention`) |
| Closed, reunited or hidden post (with fingerprints and marks) | Deleted 365 days after it was created | Daily database job; its photo files go with it (see below) |
| Private messages | 365 days | Daily database job |
| Reports (flags) | 365 days | Daily database job |
| Removal log (posts hidden or shown again by a moderator: date, post id, action, report reasons; no person ids) | 365 days | Daily database job (`lpf-removal-log-retention`, 03:27, since v1.15) |
| Account, profile, consents | Until the user deletes the account | "Delete my account" removes everything linked to it, photo files first |
| Privacy action log | 5 years | Daily database job |
| Post photos (files) | With the post | Daily photo clean-up (`lpf-photo-cleanup`, 03:47, since v1.14): removes the files of every deleted post (by the user, a moderator, account deletion or the daily job), photos taken off a post while editing, and uploads no post uses after 2 days. A file a post still uses is never removed. |

**Photo clean-up (automatic since v1.14):** deleting a post puts its photo files on a removal list in the database (`photo_removals`, `schema.sql` section 15). Database code cannot delete storage files, so the Edge Function `supabase/functions/lpf-photo-cleanup` removes them through the Storage API once a day; files it could not remove stay on the list and are tried again the next day. Check: Supabase → Table Editor → `photo_removals` should be empty or only hold today's entries.

Backups: Supabase free plan keeps short-term backups; deleted data disappears from them when they roll over. State this if anyone asks.
