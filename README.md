# CityLife

A free-roam 3D drive through Thiruvananthapuram, built from real map data
(© OpenStreetMap contributors, ODbL · Google Open Buildings, CC BY 4.0).

North of Nedumangad the road carries on through Vithura and Kallar and up the
ghat road to Ponmudi: real heights, 21 numbered hairpins, dense forest and hill mist
that is thickest at dawn and in the evening, with passing showers.
The forest has wild elephants, gaur, sambar, spotted deer, wild boar, bonnet macaques
and peafowl. Elephant herds sometimes cross the road or stand on it: traffic stops and
waits, and so should you. A horn or a bump near an elephant earns a trumpet and a short charge.

East of the city the road runs on from Kattakada to Neyyar Dam and its reservoir, and from
Kallikkad into the hills at Amboori. North-west, the coast road leaves Kazhakkoottam and
follows the shore through Perumathura, Anchuthengu and Kadakkavoor to Varkala, with its
red cliffs, the beach below them and the Arabian Sea.

The roads have their own life. About 150 places where a side road crosses the railway have
level-crossing gates: a gatekeeper's hut, a bell, and booms that come down well before the
trains running through on the lines other than the station's. Traffic queues at them, and so
should you. Long straight roads may have roadworks: a trench, drums, a JCB, a flagman and a crew
on weekdays, with traffic squeezing past. In the evenings (and early mornings) a temple procession
with chenda drummers, caparisoned elephants, umbrellas and lamps may fill the road near a temple.
The Season button switches to Onam: pookalams at gates, strings of lights and arches over the
main roads, and afternoon processions with Maveli, pulikali tigers and a float.
Cars park on the verges of side streets and inside house gates, autos wait at the stands by
busy junctions, and each place has vehicles of its own: tourist jeeps, fish vans at the coast,
a double-decker city tour bus, tech-park shuttles, Ambassadors, bullock carts, elephant lorries and
trailer lorries. Fishing villages have boats, nets and fish drying on the sand; hill and rural
houses have rubber sheets and firewood; markets have handcarts and porters. Every mapped shore
has a beach and breaking surf, and the sea carries on past the edge of the map. The minimap and
the big map show the sea, backwaters, lakes, reservoirs and rivers. The road along the top of
Neyyar Dam runs on the dam wall itself.

Your money is always shown under the clock, and it goes with you everywhere, teleports included.
For extra money you can pick up passengers. Switch to the autorickshaw or the taxi (a white car
with a roof sign and yellow plates; your own car never takes fares) and turn on the taxi service
with J or in the pause menu under Driving (turning it on in the bus or your own car takes the taxi). Now and then a request comes in from near where you are, most often from someone just off a bus or a train at a bus stop, a bus stand or a railway station:
where the passenger is waiting, where they are going, about how far, and the fare. The passenger waves you down as you come near. Accept it (Y) and
the route takes you to them. Stop beside them and they get in, and the route switches to their
destination. Stop there and they get out and pay. Fares follow the road distance: an auto is ₹30
plus ₹15 a km (at least ₹40), a taxi is ₹50 plus ₹20 a km (at least ₹70). Change vehicle mid-ride
and the booking is cancelled. A ride carries on across areas. Turn the service off any time; nothing
else about the drive changes.

Every vehicle sits on springs: the nose dives when you brake, the tail squats when you pull away,
the body leans out in a bend and bounces over humps and kerbs. Gravity works on slopes and flyover
ramps (let go of the brake on a slope and you roll), and fast over a crest or a hump the wheels leave
the road, with no grip until you land. Push past the tyres' grip or pull the handbrake and they slide,
leaving marks on the road with smoke and a screech.

The game remembers where you were: your place, vehicle, its damage, fares, the clock and the
camera are saved in the browser every few seconds, and reopening the game carries on from there.
**Start over** in the menu (tap it twice) clears that and starts again at East Fort.

The city is cut into 113 areas. Drive (or walk) out of one and the next is built around you without
reloading the page, behind a short loading screen, so the sound, your vehicle and the settings carry on;
if that ever fails, the page reloads and carries on from the same place.

**Graphics** in the menu (Display) picks Auto, High, Medium or Low: Auto lowers and raises the quality by
itself as the frame rate changes; the others hold one level. **Performance readout** (or the <kbd>`</kbd> key)
shows the frame rate, frame time, how long the game's work and the drawing take, memory, draw calls,
triangles, and how much traffic and how many people are about.

You can also get out and walk. Press F and you step out by the driver's door; the vehicle stays
where you left it, and traffic waits behind it. On foot, W A S D walk in the direction the camera
faces, the mouse turns the camera (click the view to capture the mouse, Esc to let it go; on a touch
screen, drag), Shift runs and Space jumps. Running uses stamina, shown by the small bar at the
bottom: it lasts about seven seconds, then you're out of breath and can only walk until it comes
back (quicker standing still). You can't walk through buildings, walls, trees, vehicles or people,
and there's no swimming. Press F by any vehicle standing still: your own, a parked car or auto, or
one stopped in traffic (its driver gets out and walks off). You walk to the door and get in, and
from there you drive it as usual.

## Run it

### Easiest: the single file (no server)

Run `python3 build_single.py`, then double-click **`CityLife.html`**, which it writes next to this folder.
It holds the game and all 113 map areas, and opens in Chrome, Edge or Firefox.
It needs the internet once, to load Three.js and the Malayalam font.

### From this folder (for development)

The browser won't load the map files from `file://`, so serve the folder:

```bash
python3 -m http.server 5500   # from this folder
```

Then open <http://localhost:5500/index.html>.
VS Code's Live Server (port 5500) works too.

After changing `game.js` or the map files, bump `BUILD` near the top of `game.js`
and the `?v=` tag on the `game.js` script in `index.html`, so browsers don't use old cached copies.
If the page still looks old, hard-refresh with Ctrl+Shift+R.

### On the web (GitHub Pages)

In the repository on GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**,
pick branch `main` and folder `/ (root)`, and save. After a minute or two the game is at
`https://<user>.github.io/<repository>/`.

## Smooth on slower machines

If the frame rate drops, the game cuts back by itself, one step at a time: first distant traffic and walkers
(they leave only out of sight), then far-off parked vehicles and animals, then shadow updates, the glow, the
tilt-shift blur, and last a little sharpness. When it runs smoothly again for a while, it all comes back.

## Controls

| Key | What it does |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake, then reverse |
| A D / ← → | Steer |
| Space | Hand brake (turn with it to slide the back out) |
| H | Horn |
| E | Open / close the door |
| R | Repair and put the bus back on the nearest road |
| C, 1–7 | Camera views |
| P | Autopilot |
| N | Move the clock forward |
| K | Weather (clear, cloudy, monsoon) |
| L | Headlights: on, bright, off |
| O | Place labels |
| U | Sound on / off |
| V | Change vehicle: bus, car, taxi, SUV, autorickshaw, bike, lorry |
| J | Taxi service on / off (autorickshaw or taxi only) |
| F | Get out and walk / get into the vehicle beside you |
| Shift, Space | On foot: run, jump (W A S D walk, mouse looks) |
| Y / X | Accept / turn down a ride request |
| M (or G) | Map of the whole city: search or tap a place, then Directions or Teleport |
| Esc / Tab | Pause menu; closes the map |

On a phone, use the on-screen pedals and steering.

## Files

- `index.html`: the page, the menu and the on-screen controls
- `game.js`: the whole game
- `regions/`: one map file per area of the city, plus `index.json`
- `build_single.py`: makes the single-file version
- `tools/`: download the map data and build the area files (see `tools/README.md`).
  The raw downloads go to `tools/work/`, which is not in the repository (too big for GitHub).

## Credits

Map data © OpenStreetMap contributors, under the ODbL; the area files in `regions/` are a derived database under the same licence.
Building outlines from Google Open Buildings, CC BY 4.0. Hill heights from the Terrain Tiles on AWS (Tilezen; SRTM and other public elevation data). 3D engine: Three.js.
