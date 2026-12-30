#!/bin/sh
# Lo ejecuta tests/mutation/run.sh dentro de un contenedor, sobre una copia. Qué se cambia está en worker/pyproject.toml.
set -eu
pip install --quiet --root-user-action=ignore --disable-pip-version-check uv==0.13.15
cd worker
uv sync --quiet --locked --group mutation
if ! uv run --group mutation mutmut run > /tmp/run.log 2>&1; then
  tail -n 40 /tmp/run.log
  exit 1
fi
uv run --group mutation mutmut results
uv run --group mutation mutmut export-cicd-stats > /dev/null
awk -F '[:,]' '
  /"killed"/ { killed = $2 }
  /"total"/ { total = $2 }
  END {
    if (total == 0) { print "worker: no mutants were tried"; exit 1 }
    score = 100 * killed / total
    printf "worker: %d of %d mutants killed, %.1f %%\n", killed, total, score
    exit score < 70
  }' mutants/mutmut-cicd-stats.json
