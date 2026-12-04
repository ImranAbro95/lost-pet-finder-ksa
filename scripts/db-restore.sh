#!/bin/bash
# Lost Pet Finder KSA – restore an encrypted export made by scripts/db-backup.sh (backlog B009).
#
# Usage: LPF_TARGET_DB_URL=<connection string> bash scripts/db-restore.sh <lpf-db-....sql.gz.age> <age private key file>
#
# The target must be an EMPTY project where supabase/schema.sql (and nothing else) has already been run: the script
# refuses to write into a database that already holds posts, accounts or profiles, so it can never overwrite live data.
# Steps it takes:
#   1. checks the export against its .sha256 file (if present) and that the key can decrypt it;
#   2. loads all rows in ONE transaction with triggers paused (session_replication_role = replica), so the original
#      dates, ids and counters come back unchanged and the daily limits do not block the reload;
#   3. compares the row count of every table with the export and prints "RESTORE OK" or "RESTORE FAILED".
# If anything fails, the transaction is rolled back and the target stays empty.
#
# Needs: bash, psql, gzip, age, sha256sum, awk.
set -euo pipefail
umask 077

fail() { echo "RESTORE FAILED: $*" >&2; exit 1; }
[ $# -eq 2 ] || fail "usage: LPF_TARGET_DB_URL=... db-restore.sh <export.sql.gz.age> <age key file>"
FILE="$1"; KEY="$2"
for t in psql gzip age sha256sum awk; do command -v "$t" >/dev/null || fail "missing tool: $t"; done
[ -n "${LPF_TARGET_DB_URL:-}" ] || fail "LPF_TARGET_DB_URL is not set"
[ -f "$FILE" ] || fail "export not found: $FILE"
[ -f "$KEY" ] || fail "key file not found: $KEY"
P=(psql "$LPF_TARGET_DB_URL" -X -q -A -t -v ON_ERROR_STOP=1)

# 1. Integrity and key.
if [ -f "$FILE.sha256" ]; then
  ( cd "$(dirname "$FILE")" && sha256sum --status -c "$(basename "$FILE").sha256" ) || fail "checksum does not match: the export is damaged or was changed"
fi
age --decrypt --identity "$KEY" "$FILE" | gzip -t 2>/dev/null || fail "cannot decrypt with this key, or the export is damaged"

# 2. Target must be set up (schema.sql run) and empty.
READY=$("${P[@]}" -c "select to_regclass('public.cases') is not null and to_regclass('public.profiles') is not null" 2>/dev/null) || fail "cannot connect to the target database"
[ "$READY" = "t" ] || fail "target is not set up: run supabase/schema.sql there first"
USED=$("${P[@]}" -c "select (select count(*) from public.cases) + (select count(*) from public.profiles) + (select count(*) from auth.users)")
[ "$USED" = "0" ] || fail "target already holds data ($USED rows in cases/profiles/auth.users); refusing to overwrite it"

# 3. Load everything in one transaction, triggers paused, then switch them back on.
{
  echo "set session_replication_role = replica;"
  age --decrypt --identity "$KEY" "$FILE" | gunzip
  echo "set session_replication_role = origin;"
} | "${P[@]}" --single-transaction >/dev/null || fail "load failed; nothing was written (rolled back)"

# 4. Compare row counts: rows in each COPY block of the export vs rows now in the target.
EXPECTED=$(age --decrypt --identity "$KEY" "$FILE" | gunzip | awk '
  /^COPY / { t=$2; n=0; inblock=1; next }
  inblock && /^\\\.$/ { print t, n; inblock=0; next }
  inblock { n++ }')
BAD=0; TOTAL=0
while read -r T N; do
  [ -n "$T" ] || continue
  GOT=$("${P[@]}" -c "select count(*) from $T")
  TOTAL=$((TOTAL + GOT))
  if [ "$GOT" != "$N" ]; then echo "count differs: $T export $N, restored $GOT"; BAD=1; fi
done <<< "$EXPECTED"
[ "$BAD" = "0" ] || fail "row counts differ (see above)"
echo "RESTORE OK $(echo "$EXPECTED" | grep -c .) tables, $TOTAL rows"
