# Writes the area index the game reads (regions/index.json) and copies newly built areas into the game (../regions).
# City areas (plan.json) are copied only with --city: the released city files get later touches (town names and the like)
# that a plain rebuild in work/areas does not have. Areas along roads beyond the city (plan_<name>.json) are always copied,
# and the city areas they join lose their wall on that side (patched in place in ../regions).
import json, os, shutil, glob, sys
here = os.path.dirname(os.path.abspath(__file__)); os.chdir(here)
city = json.load(open('work/areas/plan.json')); extra = []; fix = {}
for f in sorted(glob.glob('work/areas/plan_*.json')):
    pl = json.load(open(f)); extra += pl['regs']; fix.update(pl.get('cityOuter', {}))
regs = city + extra
dst = os.path.join(here, '..', 'regions'); os.makedirs(dst, exist_ok=True)
copy = regs if '--city' in sys.argv else extra
missing = [r['id'] for r in copy if not os.path.exists('work/areas/%s.json' % r['id'])]
assert not missing, 'not built yet: ' + ' '.join(missing)
for r in copy: shutil.copy('work/areas/%s.json' % r['id'], os.path.join(dst, '%s.json' % r['id']))
for rid, o in fix.items():
    p = os.path.join(dst, '%s.json' % rid); d = json.load(open(p)); o = [int(c) for c in o]
    if d['region']['outer'] != o: d['region']['outer'] = o; json.dump(d, open(p, 'w'), separators=(',', ':'), ensure_ascii=False)
json.dump([{'id': r['id'], 'name': r['name'], 'cell': r['cell']} for r in regs], open(os.path.join(dst, 'index.json'), 'w'), separators=(',', ':'))
print('copied', len(copy), 'areas into', os.path.normpath(dst), '| opened city edges:', fix)
