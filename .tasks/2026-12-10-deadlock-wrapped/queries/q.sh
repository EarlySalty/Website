#!/bin/bash
# usage: q.sh DB  (SQL on stdin) - strictly read-only
DB=$1; shift
{ echo "BEGIN READ ONLY; SET LOCAL statement_timeout='60s'; SET LOCAL TIME ZONE 'Europe/Berlin';"; cat; echo; echo "ROLLBACK;"; } | psql -X -w -q -v ON_ERROR_STOP=1 -d "$DB" -P pager=off "$@"
