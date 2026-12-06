#!/bin/bash
# usage: supabase/tests/run.sh fresh|upgrade <test.sql>
# Builds database ponor54_<mode> in the throwaway container ponor-pg54, applies shim.sql and
# every supabase/migrations/*.sql in name order (each in one transaction), then the test file.
# Stops with a non-zero exit on the first failure and says which file failed.
mode="$1"; test="$2"
dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$dir/../.." && pwd)"
if [ -z "$mode" ] || [ -z "$test" ]; then echo "usage: $0 fresh|upgrade <test.sql>" >&2; exit 2; fi
case "$test" in /*) ;; *) test="$PWD/$test" ;; esac
[ -f "$test" ] || { echo "no such test file: $test" >&2; exit 2; }
db="ponor54_$mode"
psqlc() { docker exec -i -e PGOPTIONS='-c client_min_messages=warning' ponor-pg54 psql -X -q -U postgres "$@"; }

case "$mode" in
  fresh) ;;
  upgrade) echo "upgrade mode is not implemented until Task 8" >&2; exit 2 ;;
  *) echo "unknown mode: $mode" >&2; exit 2 ;;
esac

psqlc -d postgres -v ON_ERROR_STOP=1 -c "drop database if exists $db with (force)" -c "create database $db" >/dev/null || { echo "FAILED: creating $db" >&2; exit 1; }

apply() { # label file flags...
  local label="$1" f="$2"; shift 2
  if ! out=$(psqlc -d "$db" -v ON_ERROR_STOP=1 "$@" -f - < "$f" 2>&1); then
    echo "FAILED: $label ($(basename "$f"))" >&2; echo "$out" | sed 's/^/    /' >&2; exit 1
  fi
  echo "ok   $label"
}

apply "shim" "$dir/shim.sql"
for f in "$root"/supabase/migrations/*.sql; do apply "$(basename "$f")" "$f" -1; done
apply "test: $(basename "$test")" "$test"
echo "PASS ($mode)"
