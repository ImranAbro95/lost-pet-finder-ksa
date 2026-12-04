#!/bin/bash
# Backup and restore test (B009) on a local PostgreSQL 16 with stubbed Supabase (needs root + a running cluster, and age).
# It fills a source database with the invented example rows from checks.sql, exports it with scripts/db-backup.sh,
# restores it into a fresh database with scripts/db-restore.sh, and compares. Prints CHECK PASS/FAIL lines.
# Usage: bash tests/sql/backup-test.sh <schema.sql> <scripts folder>   e.g. repo/supabase/schema.sql repo/scripts
set -u
D=$(cd "$(dirname "$0")" && pwd)
SCHEMA="$1"; SCRIPTS=$(cd "$2" && pwd)
W=$(mktemp -d /tmp/lpfbak.XXXXXX); chmod 755 "$W"; mkdir -p "$W/out"; chown postgres "$W/out"; chmod 700 "$W/out"
sed -e 's/^create extension if not exists vector with schema extensions;/-- (vector stubbed)/' \
    -e 's/^create extension if not exists pg_cron;/-- (pg_cron stubbed)/' \
    -e 's/^create extension if not exists pg_net;/-- (pg_net stubbed)/' "$SCHEMA" > "$W/schema.sql"
cp "$D/stubs.sql" "$D/checks.sql" "$SCRIPTS/db-backup.sh" "$SCRIPTS/db-restore.sh" "$W/"; chmod 644 "$W"/*.sql "$W"/*.sh
age-keygen -o "$W/key.txt" 2>/dev/null; age-keygen -o "$W/other.txt" 2>/dev/null; chown postgres "$W/key.txt" "$W/other.txt"; chmod 600 "$W/key.txt" "$W/other.txt"
PUB=$(grep -o 'age1[0-9a-z]*' "$W/key.txt" | head -1)
pg() { su postgres -c "$1"; }
ok() { if [ "$2" = "0" ]; then echo "CHECK PASS $1"; else echo "CHECK FAIL $1 ${3:-}"; fi; }
SRC="postgresql:///lpfbak_src?host=/var/run/postgresql"; DST="postgresql:///lpfbak_dst?host=/var/run/postgresql"
for db in lpfbak_src lpfbak_dst; do
  pg "dropdb --if-exists $db; createdb $db"
  pg "psql -X -q -v ON_ERROR_STOP=1 -d $db -f $W/stubs.sql" >/dev/null || { echo "STUBS FAILED"; exit 1; }
  pg "psql -X -q -v ON_ERROR_STOP=1 -d $db -f $W/schema.sql" >/dev/null 2>"$W/err" || { echo "SCHEMA FAILED"; cat "$W/err"; exit 1; }
done
# Invented example people, posts, messages, reports, consents and fingerprints (the database rule checks write them).
pg "psql -X -q -d lpfbak_src -f $W/checks.sql" >/dev/null 2>&1
pg "psql -X -q -d lpfbak_src -c \"insert into public.photo_vectors (case_id,kind,species,photo_index,crop,model,v) select id,kind,species,0,'full','basic-colour-v1','{0.1,0.2,0.3}' from public.cases limit 2 on conflict do nothing\"" >/dev/null 2>&1
SUM="select md5(string_agg(t, '|' order by t)) from (select format('%s %s %s %s %s', id, owner_id, status, created_at, coalesce(public_whatsapp,'')) t from public.cases union all select format('%s %s %s', id, body, created_at) from public.messages union all select format('%s %s %s %s', id, user_id, purpose, given_at) from public.consents union all select format('%s %s', id, email) from auth.users) x"
SRC_SUM=$(pg "psql -X -A -t -d lpfbak_src -c \"$SUM\"")
SRC_N=$(pg "psql -X -A -t -d lpfbak_src -c 'select count(*) from public.cases'")
[ "${SRC_N:-0}" -gt 0 ] && echo "source has $SRC_N example posts" || { echo "CHECK FAIL source database has example rows"; }

B="cd $W && LPF_DB_URL='$SRC' LPF_BACKUP_DIR=$W/out"
pg "$B bash $W/db-backup.sh" >/dev/null 2>&1; ok "export refused without a public key" $([ $? -ne 0 ] && [ -z "$(ls $W/out)" ] && echo 0 || echo 1)
pg "$B LPF_BACKUP_RECIPIENT=not-a-key bash $W/db-backup.sh" >/dev/null 2>&1; ok "export refused with a bad public key" $([ $? -ne 0 ] && [ -z "$(ls $W/out)" ] && echo 0 || echo 1)
OUTP=$(pg "$B LPF_BACKUP_RECIPIENT=$PUB bash $W/db-backup.sh" 2>&1); RC=$?
ok "export runs and reports BACKUP OK" $([ $RC -eq 0 ] && echo "$OUTP" | grep -q '^BACKUP OK' && echo 0 || echo 1) "$OUTP"
F=$(ls "$W"/out/lpf-db-*.sql.gz.age 2>/dev/null | head -1)
ok "export is one age-encrypted file with a .sha256" $([ -n "$F" ] && [ -f "$F.sha256" ] && head -c 21 "$F" | grep -q '^age-encryption.org/v1' && echo 0 || echo 1)
ok "no unencrypted or partial file is left behind" $([ "$(ls $W/out | grep -v -e '\.age$' -e '\.age\.sha256$' | wc -l)" = "0" ] && echo 0 || echo 1)
ok "export file is readable only by its owner" $([ "$(stat -c %a "$F")" = "600" ] && echo 0 || echo 1)
ok "example email is not readable in the file without the key" $(zcat -f "$F" 2>/dev/null | grep -aq 'a@example.test' && echo 1 || echo 0)
ok "with the key the export holds the posts and accounts" $(age -d -i "$W/key.txt" "$F" | gunzip | grep -q 'a@example.test' && age -d -i "$W/key.txt" "$F" | gunzip | grep -q '^COPY "public"."cases"' && echo 0 || echo 1)

R="cd $W && LPF_TARGET_DB_URL='$DST'"
pg "$R bash $W/db-restore.sh $F $W/other.txt" >/dev/null 2>&1; ok "restore refused with the wrong key" $([ $? -ne 0 ] && echo 0 || echo 1)
pg "psql -X -q -d lpfbak_dst -c 'select 1'" >/dev/null
cp "$F" "$W/tampered.age"; cp "$F.sha256" "$W/tampered.age.sha256"; sed -i "s/$(basename "$F")/tampered.age/" "$W/tampered.age.sha256"
printf 'x' | dd of="$W/tampered.age" bs=1 seek=200 conv=notrunc 2>/dev/null; chmod 644 "$W/tampered.age" "$W/tampered.age.sha256"
pg "$R bash $W/db-restore.sh $W/tampered.age $W/key.txt" >/dev/null 2>&1; ok "restore refused for a changed export (checksum)" $([ $? -ne 0 ] && echo 0 || echo 1)
OUTR=$(pg "$R bash $W/db-restore.sh $F $W/key.txt" 2>&1); RC=$?
ok "restore into an empty project reports RESTORE OK with equal row counts" $([ $RC -eq 0 ] && echo "$OUTR" | grep -q '^RESTORE OK' && echo 0 || echo 1) "$OUTR"
DST_SUM=$(pg "psql -X -A -t -d lpfbak_dst -c \"$SUM\"")
ok "restored posts, messages, consents and accounts are identical, with original dates" $([ -n "$SRC_SUM" ] && [ "$SRC_SUM" = "$DST_SUM" ] && echo 0 || echo 1)
CMP="select string_agg(format('%s=%s', relname, n), ',' order by relname) from (select c.relname, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', c.relname), false, true, '')))[1]::text::int n from pg_class c join pg_namespace s on s.oid=c.relnamespace where s.nspname='public' and c.relkind='r') z"
ok "every public table has the same number of rows" $([ "$(pg "psql -X -A -t -d lpfbak_src -c \"$CMP\"")" = "$(pg "psql -X -A -t -d lpfbak_dst -c \"$CMP\"")" ] && echo 0 || echo 1)
pg "psql -X -q -d lpfbak_dst -c \"insert into public.consents (user_id,purpose,version) select id,'terms','t' from auth.users limit 1\"" >/dev/null 2>&1
ok "counters restored: a new consent row gets a fresh id" $?
pg "psql -X -q -d lpfbak_dst -c \"insert into public.cases (owner_id,kind,species,colors,city,event_date,description) select id,'lost','cat','white','riyadh',current_date,'call 0551234567' from auth.users limit 1\"" >/dev/null 2>&1
ok "database rules are back on after restore (phone in text refused)" $([ $? -ne 0 ] && echo 0 || echo 1)
pg "$R bash $W/db-restore.sh $F $W/key.txt" >/dev/null 2>&1; ok "restore refused into a project that already holds data" $([ $? -ne 0 ] && echo 0 || echo 1)
OUTK=""; for i in 1 2 3; do sleep 1.1; OUTK=$(pg "$B LPF_BACKUP_RECIPIENT=$PUB LPF_BACKUP_KEEP=2 bash $W/db-backup.sh" 2>&1); done
ok "optional LPF_BACKUP_KEEP=2 keeps only the newest 2 exports" $([ "$(ls $W/out/*.sql.gz.age | wc -l)" = "2" ] && [ "$(ls $W/out/*.sha256 | wc -l)" = "2" ] && echo 0 || echo 1) "$OUTK"
for db in lpfbak_src lpfbak_dst; do pg "dropdb --if-exists $db"; done
rm -rf "$W"
