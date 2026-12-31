import json, sys, subprocess
regs = json.load(open('work/areas/plan.json'))
for rid in sys.argv[1:]:
    r = next(q for q in regs if q['id'] == rid)
    out = 'work/areas/%s.json' % rid
    a = subprocess.run(['python3', '-I', 'build_region.py', out + '.tmp', ','.join(map(str, r['ll'])), ','.join(map(str, r['cell'])), r['outer'], r['name'], 'work/areas/raw/%s.json' % rid], capture_output=True, text=True)
    if a.returncode: print(rid, 'FAILED', a.stderr[-1500:]); continue
    b = subprocess.run(['python3', '-I', 'post_lm.py', 'work/areas/raw/%s.json' % rid, 'zoo/zoo.json', out + '.tmp', out], capture_output=True, text=True)
    if b.returncode: print(rid, 'LM FAILED', b.stderr[-800:]); continue
    print(rid, r['name'], a.stdout.strip().splitlines()[-1], '|', b.stdout.strip())
