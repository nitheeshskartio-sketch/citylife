import json, sys, subprocess, glob, os
# the city areas (plan.json) and the areas along roads beyond it (plan_<name>.json, from plan_extra.py)
regs = json.load(open('work/areas/plan.json')); extra = {}
for f in sorted(glob.glob('work/areas/plan_*.json')):
    pl = json.load(open(f)); nm = f[len('work/areas/plan_'):-5]
    for r in pl['regs']: r['extra'] = nm; regs.append(r)
for rid in sys.argv[1:]:
    r = next(q for q in regs if q['id'] == rid)
    out = 'work/areas/%s.json' % rid
    env = dict(os.environ)
    if r.get('extra'): env['WATERF'] = os.path.abspath('work/osm_%s/water.json' % {'ponmudi': 'pon'}.get(r['extra'], r['extra']))
    a = subprocess.run(['python3', '-I', 'build_region.py', out + '.tmp', ','.join(map(str, r['ll'])), ','.join(map(str, r['cell'])), r['outer'], r['name'], 'work/areas/raw/%s.json' % rid], capture_output=True, text=True, env=env)
    if a.returncode: print(rid, 'FAILED', a.stderr[-1500:]); continue
    b = subprocess.run(['python3', '-I', 'post_lm.py', 'work/areas/raw/%s.json' % rid, 'zoo/zoo.json', out + '.tmp', out], capture_output=True, text=True)
    if b.returncode: print(rid, 'LM FAILED', b.stderr[-800:]); continue
    if r.get('terr'):  # ground heights for the hills
        d = json.load(open(out)); d['terr'] = r['terr']; json.dump(d, open(out, 'w'), separators=(',', ':'), ensure_ascii=False)
    print(rid, r['name'], a.stdout.strip().splitlines()[-1], '|', b.stdout.strip())
