# Copies the built areas into the game (../regions) and writes the area index the game reads (regions/index.json).
import json, os, shutil
here = os.path.dirname(os.path.abspath(__file__)); os.chdir(here)
regs = json.load(open('work/areas/plan.json'))
dst = os.path.join(here, '..', 'regions'); os.makedirs(dst, exist_ok=True)
missing = [r['id'] for r in regs if not os.path.exists('work/areas/%s.json' % r['id'])]
assert not missing, 'not built yet: ' + ' '.join(missing)
for r in regs: shutil.copy('work/areas/%s.json' % r['id'], os.path.join(dst, '%s.json' % r['id']))
json.dump([{'id': r['id'], 'name': r['name'], 'cell': r['cell']} for r in regs], open(os.path.join(dst, 'index.json'), 'w'), separators=(',', ':'))
print('copied', len(regs), 'areas into', os.path.normpath(dst))
