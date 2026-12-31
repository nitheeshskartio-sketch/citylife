#!/bin/bash
cd "$(dirname "$0")"
ids=$(python3 -c "import json;print(' '.join(r['id'] for r in json.load(open('work/areas/plan.json'))))")
echo $ids | tr ' ' '\n' | xargs -P 4 -n 1 python3 -I run_region.py
echo ALL-BUILT
