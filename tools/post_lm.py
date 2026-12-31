# Adds real OpenStreetMap outlines of the famous places to data.json (key 'lm2') and removes the generic blocks standing on them.
import json, math, sys
raw, zoo, src, dst = sys.argv[1:5]
lat0, lon0 = 8.4935, 76.949
KX = 111320 * math.cos(math.radians(lat0)); KZ = 110574
P = lambda g: [round((g['lon'] - lon0) * KX, 1), round(-(g['lat'] - lat0) * KZ, 1)]
W = {}
for f in (raw, zoo):
    for e in json.load(open(f))['elements']:
        if e['type'] == 'way' and e.get('geometry'): W[e['id']] = [P(g) for g in e['geometry']]
        if e['type'] == 'node' and e.get('tags', {}).get('attraction') == 'animal': W['cat'] = [P(e)]
ids = {'station': 478308341, 'terminal': 737539200, 'napier': 28188229, 'kanakakunnu': 136626524, 'kuthira': 798605964,
       'zoo': 315280240, 'zooLake': 87384815, 'reptile': 391348619, 'assembly': 28189770, 'nishagandhi': 382858370, 'natHist': 391325244, 'museumPark': 383976862}
lm2 = {k: W[v] for k, v in ids.items() if v in W}
if 'cat' in W: lm2['catFamily'] = W['cat'][0]
D = json.load(open(src))
bx0, bz0, bx1, bz1 = D['box']
lm2 = {k: v for k, v in lm2.items() if all(bx0 + 5 < q[0] < bx1 - 5 and bz0 + 5 < q[1] < bz1 - 5 for q in (v if isinstance(v[0], list) else [v]))}
D['lm2'] = lm2
def pip(x, z, p):
    ins = False; j = len(p) - 1
    for i in range(len(p)):
        xi, zi = p[i]; xj, zj = p[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: ins = not ins
        j = i
    return ins
solid = [lm2[k] for k in ('station', 'terminal', 'napier', 'kanakakunnu', 'kuthira', 'reptile', 'assembly', 'natHist') if k in lm2]
keep = []
for b in D['buildings']:
    f = b[3]; cx = sum(f[0::2]) / (len(f) // 2); cz = sum(f[1::2]) / (len(f) // 2)
    pts = list(zip(f[0::2], f[1::2]))
    if any(pip(cx, cz, p) or sum(pip(x, z, p) for x, z in pts) >= .4 * len(pts) for p in solid): continue
    if 'gopuram' in D.get('lm', {}) and -458 < cx < -416 and 1150 < cz < 1212: continue  # the open ground between the east gopuram and the Padmatheertham tank
    keep.append(b)
print('removed', len(D['buildings']) - len(keep), 'generic blocks; landmarks', list(lm2))
D['buildings'] = keep
json.dump(D, open(dst, 'w'), separators=(',', ':'))
