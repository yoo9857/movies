#!/bin/bash
# run.sh <name> <command...>: keeps the whole log in <name>.log, prints what matters,
# and puts what failed on the run's page, where it can be read without the log.
set -uo pipefail
name=$1; shift
"$@" > "$name.log" 2>&1
code=$?
grep -E "warning: .*CinePixo|Test Case .*(passed|failed)|Test run with|\\*\\* [A-Z ]+ \\*\\*" "$name.log" | sort -u | tail -40
if [ $code -ne 0 ]; then
  problems=$(grep -E "error: |✘|failed: " "$name.log" | sed "s#$PWD/##g" | sort -u | head -60)
  [ -n "$problems" ] || problems=$(tail -40 "$name.log")
  echo "$problems"
  problems=${problems//'%'/'%25'}; problems=${problems//$'\r'/}; problems=${problems//$'\n'/'%0A'}
  echo "::error title=$name::$problems"
fi
exit $code
