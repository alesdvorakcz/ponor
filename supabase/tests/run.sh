#!/bin/bash
# usage: supabase/tests/run.sh fresh|upgrade <test.sql>
#
# SECTION (default 181b, the newest section) names the issue whose *Applying #<SECTION>* the upgrade
# pastes; the databases are ponor<SECTION>_fresh and ponor<SECTION>_upgrade, in the throwaway
# container named by PONOR_PG_CONTAINER (default ponor-pg14, the one supabase/tests/README.md's
# Setup starts).
#
# fresh    database ponor<SECTION>_fresh: shim.sql, then every supabase/migrations/*.sql in name
#          order (each in one transaction), then the test file.
# upgrade  database ponor<SECTION>_upgrade. For any SECTION but 54: shim.sql, the migration files
#          as they are on origin/main (PONOR_BASE to name another ref; they are the files present
#          there), seed_upgrade_<SECTION>.sql if it exists, then every ```sql block of
#          supabase/README.md's *Applying #<SECTION>*, each pasted twice (the snapshot compared
#          after the second), then the schema dump compared with fresh's, then the test file. Before
#          that, the section's queries (its checks) run once more on ponor<SECTION>_partial, built
#          the same way but with the section pasted partially — the files it pastes whole that the
#          base has left out, or nothing pasted at all when every file is new — and must answer
#          otherwise.
#          For SECTION=54 only, the #54 steps below are added: files 1–9 on the base, the places
#          seed_upgrade.sql writes, then the blocks of *Applying #54*, in order and as the owner pastes them: a line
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
# ${PONOR_STATE_DIR:-$TMPDIR}/ponor<SECTION>_<mode>.state; upgrade compares its dump with fresh's
# (run fresh first) and fails if they differ. Stops with a non-zero exit on the first failure.
mode="$1"; test="$2"
dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$dir/../.." && pwd)"
if [ -z "$mode" ] || [ -z "$test" ]; then echo "usage: $0 fresh|upgrade <test.sql>" >&2; exit 2; fi
case "$test" in /*) ;; *) test="$PWD/$test" ;; esac
[ -f "$test" ] || { echo "no such test file: $test" >&2; exit 2; }
case "$mode" in fresh|upgrade) ;; *) echo "unknown mode: $mode" >&2; exit 2 ;; esac
section="${SECTION:-181b}"
container="${PONOR_PG_CONTAINER:-ponor-pg14}"
db="ponor${section}_$mode"
statedir="${PONOR_STATE_DIR:-${TMPDIR:-/tmp}}"; statedir="${statedir%/}"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
psqlc() { docker exec -i -e PGOPTIONS='-c client_min_messages=warning' "$container" psql -X -q -U postgres "$@"; }
fail() { echo "FAILED: $1" >&2; [ -n "$2" ] && echo "$2" | sed 's/^/    /' >&2; exit 1; }

fresh_db() { psqlc -d postgres -v ON_ERROR_STOP=1 -c "drop database if exists $db with (force)" -c "create database $db" >/dev/null || fail "creating $db"; }
fresh_db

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
  base="${PONOR_BASE:-origin/main}"
  files=$(git -C "$root" ls-tree --name-only "$base" supabase/migrations/ | grep '\.sql$' | sort)
  [ -n "$files" ] || fail "no migrations on $base"
  # The project as it stands before the section: the base's files and the seed, on $db.
  build_base() {
    for f in $files; do
      git -C "$root" show "$base:$f" > "$work/base.sql" || fail "reading $f on $base"
      apply "$base: $(basename "$f")" "$work/base.sql" -1
    done
    if [ "$section" = 54 ]; then
      apply "seed: places from before #54" "$dir/seed_upgrade.sql"
    elif [ -f "$dir/seed_upgrade_$section.sql" ]; then
      apply "seed: from before #$section" "$dir/seed_upgrade_$section.sql"
    fi
  }
  build_base

  # The section's ```sql blocks, one file each, a whole-file line replaced by the file — or, for a
  # file named in `leave` (space-separated, as `migrations/<file>`), by nothing.
  cut_blocks() { # out leave
    awk -v out="$1" -v leave=" $2 " -v root="$root" '
      /^### Applying #'"$section"' / { on = 1; next }
      on && /^##/ { on = 0 }
      !on { next }
      /^```sql$/ { n++; f = sprintf("%s-%02d.sql", out, n); printf "" > f; inside = 1; next }
      inside && /^```$/ { inside = 0; close(f); next }
      inside && /^-- the whole of migrations\// {
        if (index(leave, " " $5 " ") > 0) next
        file = root "/supabase/" $5
        if ((getline line < file) <= 0) { print "no such file: " file > "/dev/stderr"; exit 1 }
        print line > f; while ((getline line < file) > 0) print line > f
        close(file); next
      }
      inside { print > f }
    ' "$root/supabase/README.md"
  }
  cut_blocks "$work/block" "" || fail "reading the sql blocks of *Applying #$section*"
  blocks=("$work"/block-*.sql)
  [ -f "${blocks[0]}" ] || fail "no sql blocks in supabase/README.md's *Applying #$section*"
  echo "     ${#blocks[@]} sql blocks in *Applying #$section*"
  repaste=()
  queries=()
  if [ "$section" = 54 ]; then
    policies=$(grep -l 'create policy dive_sites_select_signed_in' "${blocks[@]}" | head -1)
    [ -n "$policies" ] || fail "no block with the new policies in *Applying #54*"
    policies_name="block $(basename "$policies" .sql | sed 's/block-//')"
  fi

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
    if [ "$section" != 54 ]; then
      # Any other section: a query is run and shown, anything else is one transaction pasted twice.
      if [ "$(grep -vE '^[[:space:]]*(--.*)?$' "$b" | head -1 | cut -d' ' -f1)" = select ]; then
        out=$(psqlc -d "$db" -v ON_ERROR_STOP=1 --csv -f - < "$b" 2>&1) || fail "$name (a query)" "$out"
        echo "ok   $name, a query:"; echo "$out" | sed 's/^/       /'
        queries+=("$b")
      elif [ "$(head -1 "$b")" = "begin;" ] && [ "$(tail -1 "$b")" = "commit;" ]; then
        pasted_twice "$name" "$b"
      else
        fail "$name is neither a query nor one transaction (begin; … commit;)"
      fi
    elif grep -q "'paste listed_at here'" "$b"; then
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
  if [ "$section" = 54 ]; then
    [ -n "$listed_at" ] || fail "no list query in *Applying #54* (its first column is listed_at)"
  elif [ ${#queries[@]} -gt 0 ]; then
    # The checks must see a partial paste: on a database built as this one was, the section pasted
    # without the files it pastes whole that the base has (a file new in the section stays, as if
    # pasted alone) must answer them otherwise than the whole section does. A database of its own,
    # because putting a file back as the base has it cannot undo what the section revoked (#60).
    # A section whose every whole file is new (#181) has no such paste: then nothing of it is pasted,
    # and the checks must tell the project before it from the project after it.
    wholes=$(awk '/^### Applying #'"$section"' /{on=1;next} on&&/^##/{on=0} on&&/^-- the whole of migrations\//{print $5}' "$root/supabase/README.md")
    left_out=()
    for f in $wholes; do
      if git -C "$root" cat-file -e "$base:supabase/$f" 2>/dev/null; then left_out+=("$f"); fi
    done
    whole=$(cat "${queries[@]}" | psqlc -d "$db" -v ON_ERROR_STOP=1 --csv -f - 2>&1) || fail "the checks after the whole section" "$whole"
    upgraded="$db"; db="ponor${section}_partial"
    if [ ${#left_out[@]} -gt 0 ]; then without="${left_out[*]} left out"; else without="nothing of it pasted"; fi
    echo "     a partial paste, on $db: *Applying #$section*, $without"
    fresh_db
    apply "shim" "$dir/shim.sql"
    build_base
    cut_blocks "$work/partial" "${left_out[*]}" || fail "reading the sql blocks of *Applying #$section* for a partial paste"
    for b in "${blocks[@]}"; do
      p="$work/partial-${b##*/block-}"
      if [ ${#left_out[@]} -eq 0 ] || printf '%s\n' "${queries[@]}" | grep -qxF "$b"; then continue; fi
      apply "block $(basename "$b" .sql | sed 's/block-//'), partially" "$p"
    done
    partial=$(cat "${queries[@]}" | psqlc -d "$db" -v ON_ERROR_STOP=1 --csv -f - 2>&1) || fail "the checks after a partial paste" "$partial"
    psqlc -d postgres -c "drop database $db with (force)" >/dev/null
    db="$upgraded"
    [ "$whole" != "$partial" ] || fail "the checks of *Applying #$section* answer a partial paste as they answer the whole one"
    echo "ok   the checks see a partial paste ($without):"
    diff <(echo "$whole") <(echo "$partial") | grep '^[<>]' | sed -e 's/^</       whole  /' -e 's/^>/       partial/'
  fi
fi

snap > "$statedir/$db.state" || fail "dumping the schema"
echo "     schema dumped to $statedir/$db.state"
if [ "$mode" = upgrade ]; then
  if [ -f "$statedir/ponor${section}_fresh.state" ]; then
    d=$(diff "$statedir/ponor${section}_fresh.state" "$statedir/$db.state") || fail "the upgraded schema differs from fresh (run fresh again if the files changed)" "$d"
    echo "ok   the upgraded schema is the fresh one ($(wc -l < "$statedir/$db.state" | tr -d ' ') lines)"
  else
    echo "     no fresh dump to compare with: run fresh first"
  fi
  if [ "$section" = 54 ]; then apply "check: the places after the paste" "$dir/check_upgrade.sql"; fi
fi
apply "test: $(basename "$test")" "$test"
if [ "$mode" = upgrade ] && [ "$section" = 54 ]; then
  before=$(snap --data) || fail "snapshot before the section's second paste"
  for b in "${repaste[@]}"; do
    out=$(psqlc -d "$db" -v ON_ERROR_STOP=1 -f - < "$b" 2>&1) || fail "the section pasted again: $(basename "$b")" "$out"
  done
  after=$(snap --data) || fail "snapshot after the section's second paste"
  [ "$before" = "$after" ] || fail "the section pasted again over the test's places changed something" "$(diff <(echo "$before") <(echo "$after"))"
  echo "ok   the whole section pasted again over the test's places ($(psqlc -d "$db" -At -c "select count(*) from public.dive_sites") sites) changed nothing"
fi
echo "PASS ($mode)"
