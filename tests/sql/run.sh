#!/bin/bash
# Database behaviour checks on a local PostgreSQL 16 with stubbed Supabase auth/storage/pgvector/pg_cron/pg_net (needs root + a running cluster).
# Example: bash tests/sql/run.sh repo/supabase/schema.sql repo/supabase/migrations/<file>.sql   -> prints CHECK PASS/FAIL lines.
# Usage: run.sh <schema.sql> <migration.sql>
set -u
D=$(cd "$(dirname "$0")" && pwd)
SCHEMA="$1"; MIG="$2"
sed -e 's/^create extension if not exists vector with schema extensions;/-- (vector stubbed)/' \
    -e 's/^create extension if not exists pg_cron;/-- (pg_cron stubbed)/' \
    -e 's/^create extension if not exists pg_net[^;]*;/-- (pg_net stubbed)/' "$SCHEMA" > /tmp/lpf_schema_local.sql
sed -e 's/^create extension if not exists pg_net[^;]*;/-- (pg_net stubbed)/' "$MIG" > /tmp/lpf_mig.sql; cp "$D/stubs.sql" "$D/checks.sql" /tmp/
chmod 644 /tmp/lpf_schema_local.sql /tmp/lpf_mig.sql /tmp/stubs.sql /tmp/checks.sql
su postgres -c "dropdb --if-exists lpftest; createdb lpftest"
P="psql -X -q -v ON_ERROR_STOP=1 -d lpftest"
su postgres -c "$P -f /tmp/stubs.sql" >/dev/null || { echo "STUBS FAILED"; exit 1; }
su postgres -c "$P -f /tmp/lpf_schema_local.sql" >/dev/null 2>/tmp/lpf_err || { echo "SCHEMA FAILED"; cat /tmp/lpf_err; exit 1; }
su postgres -c "$P -f /tmp/lpf_schema_local.sql" >/dev/null 2>/tmp/lpf_err || { echo "SCHEMA RE-RUN FAILED"; cat /tmp/lpf_err; exit 1; }
su postgres -c "$P -f /tmp/lpf_mig.sql" >/dev/null 2>/tmp/lpf_err || { echo "MIGRATION FAILED"; cat /tmp/lpf_err; exit 1; }
su postgres -c "$P -f /tmp/lpf_mig.sql" >/dev/null 2>/tmp/lpf_err || { echo "MIGRATION RE-RUN FAILED"; cat /tmp/lpf_err; exit 1; }
echo "schema x2 + migration x2: no error"
# v1.28 (B20261207043300): also replay EVERY migration file in filename order, twice, so a later file can never silently
# undo an earlier one (the checks below then run on the replayed database).
MD="$(dirname "$MIG")"
for pass in 1 2; do for m in $(ls "$MD"/*.sql | sort); do
  sed -e 's/^create extension if not exists pg_net[^;]*;/-- (pg_net stubbed)/' "$m" > /tmp/lpf_replay.sql; chmod 644 /tmp/lpf_replay.sql
  su postgres -c "$P -f /tmp/lpf_replay.sql" >/dev/null 2>/tmp/lpf_err || { echo "REPLAY FAILED $(basename "$m")"; cat /tmp/lpf_err; exit 1; }
done; done
echo "all migrations replayed x2 in filename order: no error"
# v1.40: "drop constraint if exists X" is allowed ONLY when the same migration adds constraint X again (a check is replaced,
# no data is removed); any other DROP fails, and a dropped constraint that is not re-added fails.
NODROP=$(grep -v '^[[:space:]]*--' "$MIG" | grep -vi 'drop constraint if exists [a-z_]*;')
BADC=""; for c in $(grep -v '^[[:space:]]*--' "$MIG" | grep -oi 'drop constraint if exists [a-z_]*' | awk '{print $5}'); do
  grep -qi "add constraint $c\b" "$MIG" || BADC="$BADC $c"; done
{ echo "$NODROP" | grep -qi '\bdrop\b' || [ -n "$BADC" ]; } && echo "CHECK FAIL migration contains DROP$BADC" || echo "CHECK PASS migration has no DROP (a replaced check constraint is re-added)"
su postgres -c "psql -X -d lpftest -f /tmp/checks.sql" 2>&1 | grep -o 'CHECK .*'
