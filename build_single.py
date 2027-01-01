# Makes "Trivandrum bus ride.html": one file with the game and every area of the map inside (compressed), that opens with a double-click (no server needed).
import os, json, gzip, base64
here = os.path.dirname(os.path.abspath(__file__))
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()
html, game = rd('index.html'), rd('game.js')
index = json.loads(rd('regions/index.json'))
data = {r['id']: base64.b64encode(gzip.compress(rd('regions/%s.json' % r['id']).encode('utf-8'), 9)).decode('ascii') for r in index}
blob = json.dumps({'index': index, 'data': data, 'city': json.loads(rd('regions/city.json'))}, separators=(',', ':'), ensure_ascii=False)
import re
tag = re.search(r'<script type="module" src="game\.js(\?v=[^"]*)?"></script>', html).group(0)
assert tag in html and '</script' not in game and '</script' not in blob
html = html.replace(tag, '<script>window.TRIV_REGIONS = ' + blob + ';</script>\n<script type="module">\n' + game + '\n</script>')
out = os.path.join(os.path.dirname(here), 'Trivandrum bus ride.html')
open(out, 'w', encoding='utf-8').write(html)
print('wrote', out, round(len(html) / 1e6, 1), 'MB,', len(index), 'areas')
