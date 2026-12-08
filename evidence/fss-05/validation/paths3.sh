#!/usr/bin/env bash
# FSS-05 addendum II path validation through the browser UI. Each argument: tag|env|strategy-json
# Per run: fresh server, playtest, then (only with a record written DURING this run) leak audit, offline verify, passive waits.
set -u
R=$(cd "$(dirname "$0")/../../.." && pwd); O=$1; shift; mkdir -p $O; cd $R
for line in "$@"; do
  IFS='|' read tag envs strat <<< "$line"
  pkill -f "[n]ode app/server.js"; sleep 1
  env $envs nohup node app/server.js > $O/server-$tag.log 2>&1 &
  sleep 3; t0=$(date +%s); touch $O/.t0-$tag
  env $envs node scripts/playtest.js $O/$tag "$strat" > $O/$tag.log 2>&1; rc=$?
  f=$(find evidence/fss-05/playtest -name 'run-*.json' -newer $O/.t0-$tag 2>/dev/null | head -1)
  if [ -n "$f" ]; then
    cp "$f" $O/$tag-record.json
    node scripts/leak-audit.js $O/$tag "$f" > $O/$tag-leak.json 2>&1; la=$?
    node scripts/verify-offline.js "$f" > $O/$tag-verify.txt 2>&1; vo=$?
    node design/fss-05/timing/passive.js "$f" $O/$tag/actions.json > $O/$tag-passive.json 2>&1
  else la=na; vo=na; f=none; fi
  echo "$tag exit=$rc leak=$la verify=$vo wall=$(( $(date +%s) - t0 ))s record=$f" | tee -a $O/runs.txt
done
echo ALLDONE >> $O/runs.txt
