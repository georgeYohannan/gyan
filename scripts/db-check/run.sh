#!/bin/sh
#
# Checks the database rules on a THROWAWAY copy of Postgres, on your own computer.
#
#   npm run check:db
#
# Why this exists: the other database tests read the SQL as text and check what it says.
# This one actually builds the database, signs people in, and tries to break the rules.
# It is the difference between reading a lock and turning the handle.
#
# It never touches the real test project and never needs a key. It needs Docker running.
# When it finishes, it throws the whole database away.
set -e

HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
NAME=gyan-db-check
PORT=${GYAN_DB_CHECK_PORT:-55432}

if ! docker info >/dev/null 2>&1; then
  echo "Docker is not running. Start Docker Desktop and try again."
  echo "(This check is extra. npm run check does not need it.)"
  exit 1
fi

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

cleanup
echo "Starting a throwaway Postgres 17..."
# pgvector/pgvector, not plain postgres. Since 2026-12-10 the migrations enable the `vector`
# extension for the chunks table, and a stock postgres image does not ship it -- so with the old
# image the very first migration fails and not one of these checks runs. Same Postgres 17,
# built by the pgvector project with its extension already installed.
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=check -p "$PORT":5432 pgvector/pgvector:pg17 >/dev/null

i=0
until docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -gt 60 ]; then echo "Postgres did not start."; exit 1; fi
  sleep 1
done

psql_run() { docker exec -i "$NAME" psql -U postgres -d gyan -v ON_ERROR_STOP=1 -q; }

docker exec "$NAME" psql -U postgres -q -c 'create database gyan;' >/dev/null
psql_run < "$HERE/01-supabase-stand-ins.sql"

echo ""
echo "Applying every database file, in order:"
for f in "$ROOT"/supabase/migrations/*.sql; do
  if psql_run < "$f" 2>/tmp/gyan-db-check-err; then
    echo "  OK   $(basename "$f")"
  else
    echo "  FAIL $(basename "$f")"
    cat /tmp/gyan-db-check-err
    exit 1
  fi
done

echo ""
echo "Trying to break the rules:"
# `|| true` matters more than it looks. The checks run with ON_ERROR_STOP, so one bad line makes
# psql exit non-zero -- and with `set -e` on, that used to kill this script while OUT was still
# being assigned, which threw away every line psql had printed. The result was "Trying to break
# the rules:" followed by nothing at all, with no clue which line was wrong. Keep the output,
# then decide.
OUT=$(docker exec -i "$NAME" psql -U postgres -d gyan -q < "$HERE/02-behaviour-checks.sql" 2>&1 || true)
echo "$OUT" | grep -E '^---|PASS|FAIL|ERROR|^psql:' | sed 's/^NOTICE:  //' | sed 's/^/  /'

PASSED=$(echo "$OUT" | grep -c 'PASS' || true)
FAILED=$(echo "$OUT" | grep -cE 'FAIL|ERROR|^psql:' || true)

echo ""
if [ "$FAILED" -gt 0 ]; then
  echo "$FAILED checks FAILED, $PASSED passed."
  exit 1
fi
echo "All $PASSED checks passed. Throwing the database away."
