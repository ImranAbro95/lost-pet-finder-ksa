#!/bin/bash
# Lost Pet Finder KSA – encrypted database export (backlog B009).
# Supabase Free has NO automatic backups, so this export is the only backup until a paid plan.
#
# What it saves: every row of every table in the `public` schema (posts, messages, reports, consents, privacy log,
# profiles, marks, fingerprints) plus the sign-in accounts (auth.users, auth.identities), so a restore keeps each
# post linked to its owner. It does NOT save the photo files in Storage (see README "Backups").
#
# The export is encrypted with age (https://age-encryption.org) for ONE public key before anything reaches the disk.
# The matching private key never sits on the machine that runs this script, so a stolen export cannot be read.
#
# Needs: bash, pg_dump and psql (same major version as the database or newer), gzip, age, sha256sum.
# Settings (environment variables; never commit them):
#   LPF_DB_URL             the database connection string (Supabase > Connect > Session pooler). It holds the
#                          database password: keep it in a secret store, never in the repository or the Ops Room.
#   LPF_BACKUP_RECIPIENT   the age public key that may read the export (starts with "age1").
#   LPF_BACKUP_DIR         where to write the export (default ./backups). Must not be inside a public repository.
#   LPF_BACKUP_KEEP        optional: keep only the newest N exports in LPF_BACKUP_DIR and delete older ones.
#                          Unset = delete nothing. How long exports are kept is an owner decision (B20261127123207).
# Output: <dir>/lpf-db-<UTC time>.sql.gz.age and <same>.sha256. Prints "BACKUP OK <file> <rows> rows".
set -euo pipefail
umask 077

fail() { echo "BACKUP FAILED: $*" >&2; exit 1; }
for t in pg_dump psql gzip age sha256sum; do command -v "$t" >/dev/null || fail "missing tool: $t"; done
[ -n "${LPF_DB_URL:-}" ] || fail "LPF_DB_URL is not set"
[ -n "${LPF_BACKUP_RECIPIENT:-}" ] || fail "LPF_BACKUP_RECIPIENT is not set (an age public key, age1...)"
[[ "$LPF_BACKUP_RECIPIENT" =~ ^age1[0-9a-z]{58}$ ]] || fail "LPF_BACKUP_RECIPIENT is not an age public key"
KEEP="${LPF_BACKUP_KEEP:-}"
[ -z "$KEEP" ] || [[ "$KEEP" =~ ^[1-9][0-9]*$ ]] || fail "LPF_BACKUP_KEEP must be a whole number of exports"

DIR="${LPF_BACKUP_DIR:-./backups}"
mkdir -p "$DIR"
TS=$(date -u +%Y%m%dT%H%M%SZ)
OUT="$DIR/lpf-db-$TS.sql.gz.age"
PART="$OUT.part"
trap 'rm -f "$PART"' EXIT

# One plain-SQL, data-only dump. Tables listed explicitly: all of public, plus the two sign-in tables.
# The stream goes straight into age; no unencrypted copy is ever written.
{
  echo "-- Lost Pet Finder KSA database export, $TS UTC, data only."
  echo "-- Restore with scripts/db-restore.sh into a project where supabase/schema.sql has been run."
  pg_dump "$LPF_DB_URL" --data-only --no-owner --no-privileges --quote-all-identifiers \
    --table='public.*' --table='auth.users' --table='auth.identities'
} | gzip -9 | age --encrypt --recipient "$LPF_BACKUP_RECIPIENT" --output "$PART"

head -c 21 "$PART" | grep -q '^age-encryption.org/v1' || fail "output is not an age file"
mv "$PART" "$OUT"
( cd "$DIR" && sha256sum "$(basename "$OUT")" > "$(basename "$OUT").sha256" )

ROWS=$(psql "$LPF_DB_URL" -X -A -t -v ON_ERROR_STOP=1 -c "select coalesce(sum(n_live_tup),0) from pg_stat_user_tables where schemaname = 'public'" 2>/dev/null || echo "?")

if [ -n "$KEEP" ]; then
  ls -1 "$DIR"/lpf-db-*.sql.gz.age 2>/dev/null | sort -r | tail -n +"$((KEEP + 1))" | while read -r old; do
    rm -f "$old" "$old.sha256"
  done
fi
echo "BACKUP OK $OUT ~$ROWS rows"
