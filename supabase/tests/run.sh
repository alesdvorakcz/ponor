#!/bin/bash
# usage: supabase/tests/run.sh fresh|upgrade <test.sql>
#
# fresh    database ponor54_fresh in the throwaway container ponor-pg54: shim.sql, then every
#          supabase/migrations/*.sql in name order (each in one transaction), then the test file.
# upgrade  database ponor54_upgrade: shim.sql, files 1–9 as they are on origin/main (PONOR54_BASE
#          to name another ref), the places seed_upgrade.sql writes, then every ```sql block of
#          supabase/README.md's *Applying #54*, in order and as the owner pastes them: a line
#          `-- the whole of migrations/<file> …` becomes that file, the list query gives the
#          existing-places block its time, and two places are taken off the list. Each paste runs
#          twice, and the second must change no row and nothing in the schema. On the way:
#          between_blocks.sql after block 3 (rolled back); before the existing-places block, block 5
#          must refuse to run, and without its guard (rolled back) wrong_order.sql shows why; the
#          existing-places block must refuse three careless pastes, changing nothing. Then
#          check_upgrade.sql, the test file, and the whole section pasted again over the test's
#          places, which must change nothing.
#
# Both modes dump the schema (state.sql) before the test file runs, to
# ${PONOR54_STATE_DIR:-$TMPDIR}/ponor54_<mode>.state; upgrade compares its dump with fresh's
# (run fresh first) and fails if they differ. Stops with a non-zero exit on the first failure.
mode="$1"; test="$2"
dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$dir/../.." && pwd)"
if [ -z "$mode" ] || [ -z "$test" ]; then echo "usage: $0 fresh|upgrade <test.sql>" >&2; exit 2; fi
case "$test" in /*) ;; *) test="$PWD/$test" ;; esac
[ -f "$test" ] || { echo "no such test file: $test" >&2; exit 2; }
case "$mode" in fresh|upgrade) ;; *) echo "unknown mode: $mode" >&2; exit 2 ;; esac
db="ponor54_$mode"
statedir="${PONOR54_STATE_DIR:-${TMPDIR:-/tmp}}"; statedir="${statedir%/}"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
psqlc() { docker exec -i -e PGOPTIONS='-c client_min_messages=warning' ponor-pg54 psql -X -q -U postgres "$@"; }
fail() { echo "FAILED: $1" >&2; [ -n "$2" ] && echo "$2" | sed 's/^/    /' >&2; exit 1; }

psqlc -d postgres -v ON_ERROR_STOP=1 -c "drop database if exists $db with (force)" -c "create database $db" >/dev/null || fail "creating $db"

apply() { # label file flags...
  local label="$1" f="$2"; shift 2
  if ! out=$(psqlc -d "$db" -v ON_ERROR_STOP=1 "$@" -f - < "$f" 2>&1); then fail "$label ($(basename "$f"))" "$out"; fi
  echo "ok   $label"
}
# The schema as text, and with --data every row as a hash per table.
snap() {
  psqlc -d "$db" -At -v ON_ERROR_STOP=1 -f - < "$dir/state.sql" || return 1
  if [ "$1" = --data ]; then psqlc -d "$db" -At -v ON_ERROR_STOP=1 -f - < "$dir/snapshot.sql" || return 1; fi
}

apply "shim" "$dir/shim.sql"

if [ "$mode" = fresh ]; then
  for f in "$root"/supabase/migrations/*.sql; do apply "$(basename "$f")" "$f" -1; done
else
  base="${PONOR54_BASE:-origin/main}"
  files=$(git -C "$root" ls-tree --name-only "$base" supabase/migrations/ | grep '\.sql$' | sort)
  [ -n "$files" ] || fail "no migrations on $base"
  for f in $files; do
    git -C "$root" show "$base:$f" > "$work/base.sql" || fail "reading $f on $base"
    apply "$base: $(basename "$f")" "$work/base.sql" -1
  done
  apply "seed: places from before #54" "$dir/seed_upgrade.sql"

  # The section's ```sql blocks, one file each, a whole-file line replaced by the file.
  awk -v out="$work/block" -v root="$root" '
    /^### Applying #54 / { on = 1; next }
    on && /^##/ { on = 0 }
    !on { next }
    /^```sql$/ { n++; f = sprintf("%s-%02d.sql", out, n); inside = 1; next }
    inside && /^```$/ { inside = 0; close(f); next }
    inside && /^-- the whole of migrations\// {
      file = root "/supabase/" $5
      if ((getline line < file) <= 0) { print "no such file: " file > "/dev/stderr"; exit 1 }
      print line > f; while ((getline line < file) > 0) print line > f
      close(file); next
    }
    inside { print > f }
  ' "$root/supabase/README.md" || fail "reading the sql blocks of *Applying #54*"
  blocks=("$work"/block-*.sql)
  [ -f "${blocks[0]}" ] || fail "no sql blocks in supabase/README.md's *Applying #54*"
  echo "     ${#blocks[@]} sql blocks in *Applying #54*"
  policies=$(grep -l 'create policy dive_sites_select_signed_in' "${blocks[@]}" | head -1)
  [ -n "$policies" ] || fail "no block with the new policies in *Applying #54*"
  policies_name="block $(basename "$policies" .sql | sed 's/block-//')"
  repaste=()

  listed_at=""
  taken_off="'5e540000-0000-0000-0000-000000000105', '5e540000-0000-0000-0000-000000000205'"
  # Runs a paste whose label says what it is, and shows that it fails and changes nothing.
  refused() { # label file
    local before after out
    before=$(snap --data) || fail "snapshot before $1"
    if out=$(psqlc -d "$db" -v ON_ERROR_STOP=1 -f - < "$2" 2>&1); then fail "$1 was not refused"; fi
    after=$(snap --data) || fail "snapshot after $1"
    [ "$before" = "$after" ] || fail "$1 changed something" "$(diff <(echo "$before") <(echo "$after"))"
    echo "ok   refused, and nothing changed: $1 ($(echo "$out" | grep -m1 -o 'ERROR: .*'))"
  }
  # Runs a paste, then the same paste again, which must change no row and nothing in the schema.
  pasted_twice() { # label file
    local before after
    apply "$1" "$2"
    before=$(snap --data) || fail "snapshot before the second paste of $1"
    apply "$1, pasted again" "$2"
    after=$(snap --data) || fail "snapshot after the second paste of $1"
    [ "$before" = "$after" ] || fail "the second paste of $1 changed something" "$(diff <(echo "$before") <(echo "$after"))"
    echo "ok   the second paste changed nothing"
    repaste+=("$2")
  }
  # Runs a file that ends in `rollback;`, and shows it left no row changed.
  rolled_back() { # label file
    local before after
    before=$(snap --data) || fail "snapshot before $1"
    apply "$1" "$2"
    after=$(snap --data) || fail "snapshot after $1"
    [ "$before" = "$after" ] || fail "$1 was not rolled back" "$(diff <(echo "$before") <(echo "$after"))"
  }

  for b in "${blocks[@]}"; do
    name="block $(basename "$b" .sql | sed 's/block-//')"
    if grep -q "'paste listed_at here'" "$b"; then
      [ -n "$listed_at" ] || fail "$name: the existing places come before the list query that times them"
      refused "$policies_name (the policies) before $name (the existing places)" "$policies"
      { echo "begin;"; sed -e '1d' -e '$d' "$policies" | sed '/^do \$\$ begin$/,/^end \$\$;$/d'; cat "$dir/wrong_order.sql"; echo "rollback;"; } > "$work/unguarded.sql"
      grep -q "paste block 4" "$work/unguarded.sql" && fail "$policies_name: its guard was not taken out for the wrong-order run"
      rolled_back "why: $policies_name without its guard, before $name, hides every seeded place (rolled back)" "$work/unguarded.sql"
      refused "$name unedited" "$b"
      sed "s/'paste listed_at here'/'$listed_at'/; s/taken_off constant uuid\[\] := array\[\]::uuid\[\];/taken_off constant uuid[] := array['00000000-0000-0000-0000-00000000dead']::uuid[];/" "$b" > "$work/typo.sql"
      grep -q "00000000dead" "$work/typo.sql" || fail "$name: no taken_off list to edit"
      refused "$name with an id that names no place" "$work/typo.sql"
      sed "s/'paste listed_at here'/'$(psqlc -d "$db" -At -c "select now() + interval '1 day'")'/" "$b" > "$work/future.sql"
      refused "$name with a time later than now" "$work/future.sql"
      sed "s/'paste listed_at here'/'$listed_at'/; s/taken_off constant uuid\[\] := array\[\]::uuid\[\];/taken_off constant uuid[] := array[$taken_off]::uuid[];/" "$b" > "$work/edited.sql"
      grep -q "5e540000-0000-0000-0000-000000000205" "$work/edited.sql" || fail "$name: no taken_off list to edit"
      pasted_twice "$name, the existing places (listed at $listed_at; 105 and 205 taken off)" "$work/edited.sql"
    elif [ "$(grep -vE '^[[:space:]]*(--.*)?$' "$b" | head -1 | cut -d' ' -f1)" = select ]; then
      out=$(psqlc -d "$db" -v ON_ERROR_STOP=1 --csv -f - < "$b" 2>&1) || fail "$name (a query)" "$out"
      if [ "$(echo "$out" | head -1 | cut -d, -f1)" = listed_at ]; then
        listed_at=$(echo "$out" | sed -n 2p | cut -d, -f1)
        [ -n "$listed_at" ] || fail "$name: the list query gave no listed_at"
      fi
      echo "ok   $name, a query:"; echo "$out" | sed 's/^/       /'
    elif [ "$(head -1 "$b")" = "begin;" ] && [ "$(tail -1 "$b")" = "commit;" ]; then
      pasted_twice "$name" "$b"
      if grep -q 'create or replace function public.place_review_status' "$b"; then
        rolled_back "between $name and the existing places: an old build's push (rolled back)" "$dir/between_blocks.sql"
      fi
    else
      fail "$name is neither a query nor one transaction (begin; … commit;)"
    fi
  done
  [ -n "$listed_at" ] || fail "no list query in *Applying #54* (its first column is listed_at)"
fi

snap > "$statedir/$db.state" || fail "dumping the schema"
echo "     schema dumped to $statedir/$db.state"
if [ "$mode" = upgrade ]; then
  if [ -f "$statedir/ponor54_fresh.state" ]; then
    d=$(diff "$statedir/ponor54_fresh.state" "$statedir/$db.state") || fail "the upgraded schema differs from fresh (run fresh again if the files changed)" "$d"
    echo "ok   the upgraded schema is the fresh one ($(wc -l < "$statedir/$db.state" | tr -d ' ') lines)"
  else
    echo "     no fresh dump to compare with: run fresh first"
  fi
  apply "check: the places after the paste" "$dir/check_upgrade.sql"
fi
apply "test: $(basename "$test")" "$test"
if [ "$mode" = upgrade ]; then
  before=$(snap --data) || fail "snapshot before the section's second paste"
  for b in "${repaste[@]}"; do
    out=$(psqlc -d "$db" -v ON_ERROR_STOP=1 -f - < "$b" 2>&1) || fail "the section pasted again: $(basename "$b")" "$out"
  done
  after=$(snap --data) || fail "snapshot after the section's second paste"
  [ "$before" = "$after" ] || fail "the section pasted again over the test's places changed something" "$(diff <(echo "$before") <(echo "$after"))"
  echo "ok   the whole section pasted again over the test's places ($(psqlc -d "$db" -At -c "select count(*) from public.dive_sites") sites) changed nothing"
fi
echo "PASS ($mode)"
