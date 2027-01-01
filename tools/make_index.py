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
# every area's wall flags (west, north, east, south) from the whole list: a wall only where no other area carries on
def covered(x, z): return any(q['cell'][0] <= x <= q['cell'][2] and q['cell'][1] <= z <= q['cell'][3] for q in regs)
def outer(c):
    x0, z0, x1, z1 = c; st = lambda a, b: [a + (b - a) * k / 20 for k in range(21)]
    side = lambda pts: 0 if any(covered(x, z) for x, z in pts) else 1
    return [side([(x0 - 5, z) for z in st(z0, z1)]), side([(x, z0 - 5) for x in st(x0, x1)]), side([(x1 + 5, z) for z in st(z0, z1)]), side([(x, z1 + 5) for x in st(x0, x1)])]
fix = {}
for r in regs:
    p = os.path.join(dst, '%s.json' % r['id']); d = json.load(open(p)); o = outer(r['cell'])
    if d['region']['outer'] != o: d['region']['outer'] = o; json.dump(d, open(p, 'w'), separators=(',', ':'), ensure_ascii=False); fix[r['id']] = ''.join(map(str, o))
json.dump([{'id': r['id'], 'name': r['name'], 'cell': r['cell']} for r in regs], open(os.path.join(dst, 'index.json'), 'w'), separators=(',', ':'))
print('copied', len(copy), 'areas into', os.path.normpath(dst), '| wall flags changed:', fix)
