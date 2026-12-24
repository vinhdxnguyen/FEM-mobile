# Outline from a photo, and a solid from the outline

`outline.js` finds the objects in a picture and fits each outline with straight sides and arcs. It takes pixels and gives data. It knows nothing of the page or the app, and runs the same in a browser and in Node.

```js
var scan = FEMPhoto.scan({ data, width, height });   // RGBA pixels, as getImageData gives them
scan.objects[0].outline                               // { pts: [[x, y], ...], sweep: [...] }
```

## The outline

`pts` are the corners in picture pixels (x to the right, y down). Side `k` runs from `pts[k]` to `pts[k + 1]`, and the last side runs back to `pts[0]`. `sweep[k]` is 0 for a straight side. Any other value is the angle in radians that an arc turns through from the start of the side to its end, positive when the angle about its centre grows. A full circle is two points with two half-turn arcs.

`scan` returns `{ version: 1, unit: 'px', width, height, objects }`. Each object has `id`, `area`, `box` (`[x0, y0, x1, y1]`), `cut` (the edge of the picture cuts it), `holes` (how many holes were seen; they are not in the outline), `rings` (the outline of each of those holes, in the same form; not listed when the object is printed or saved), `tol` (the fitting tolerance in pixels), `contour` (the traced edge) and `outline`. Whole objects come first, then by size, eight at most.

## The other calls

- `at(scan, x, y)`: the object under a point, or, when none is there, a search from that spot (`grow`, then `part`).
- `grow(scan, x, y)`: the object round a touched spot. Where one closed edge stands all the way round the spot, seen from the frame of the picture inward, it is all that lies inside that edge, whatever its colours. Otherwise it is the evenly coloured piece round the spot, bounded by the strong edges about it. It needs no plain background. The find is added to `scan.objects`.
- `wider(scan, object, dir)`: the next wider (`dir` 1) or narrower (`dir` -1) find at the spot of an object that `grow` found, or `null`. The evenly coloured pieces come first and the whole object inside its closed edge last.
- `join(scan, a, b)`: two objects as one. They must touch, or face each other, one above the other or side by side, no further apart than a tenth of the picture; that gap is filled straight across and the result has `bridged` set. A part joined later against one side of such a gap widens the fill. The new object takes their place in the list. `null` when they lie further apart.
- `part(scan, x, y)`: the piece that has the colour under the point. It parts two touching objects of different colours.
- `cutout(scan, m, w, h)`: the object that a rough cut-out shows. `m` holds `w` x `h` numbers from 0 (ground) to 1 (object) over the whole picture, as a trained network gives them. It is laid onto the edges of the photo with a guided filter, from far to near, and traced. Where the search found the same object by itself, the small holes that it saw are taken over. The object comes first in `scan.objects`. `null` when the cut-out is empty or covers everything.
- `fit(contour, tol, fine)`: fits a traced edge again, coarser or finer.
- `hole(scan, outline, x, y)`: the outline of a hole round a touched spot inside an outline, or `null` where the picture shows no closed edge there. It leaves `scan.objects` as it is.
- `square(outline)`: turns an outline that lies a little askew and sets nearly level or plumb sides exactly so. The result has `turn: { by, about }`, the turn that was made.
- `turn(outline, by, about)`: an outline turned by an angle about a point.
- `sample(outline, perTurn)`: the outline as a run of points, for drawing or measuring.
- `toMetres(outline, metresPerPixel)`: the outline in metres with y up and its lower left corner at the origin: `{ version: 1, unit: 'm', pts, sweep }`, with the sweeps turned to match.

## How it looks for an object

The picture is made small (400 pixels on its long side) and smoothed. The background is taken from a band along the picture's edge: one smooth surface for each colour when it is plain, or two to three colour groups with the uneven light divided out when it is patterned. Pixels that differ from the background form pieces. Small pieces, and pieces that run across the whole picture, are dropped. A shadow is peeled off where the colour is the background's own, only darker. Holes are filled and counted, the edge is traced and smoothed, and corners, lines and arcs are fitted to it.

A busy picture has no background to take. There the search starts from a touched spot. Each pixel gets a cost: how steep the picture is there (the largest change over red, green and blue), or how far its colour lies from the colour at the spot, whichever is more, with brightness counting less where the colour is strong. The piece spreads from the spot over the cheapest pixels first. Where it stays nearly the same size over a range of costs and then bursts out, it has reached an edge, and the piece just before the burst is a find. The search runs once more, held to the colour range of that first find, so that shading across one surface does not stop it. Thin tails are cut off, and the piece is traced and fitted like any other.

Before that search, another is tried from the other side. The steepness of the picture is spread inward from its frame, cheapest pixels first, so each pixel gets the lowest wall that must be crossed to reach it from outside. Round the touched spot, the piece that is not reached is looked at for rising walls. Where it keeps the same size over a long run, one closed edge stands all the way round it, and what lies inside is taken as the whole object, whatever its colours. A cluttered picture has no such run, and the search from the spot is used.

The rim of a hole is set anew once it is found. What shows through a hole mostly lies in the shadow of the object, so the edge is put half way between the colour in the hole and the colour of the object round it.

## The solid

`solid.js` (`FEMSolid`) gives an outline with its holes a depth. It is as free of the page as `outline.js`. A part is data only: `{ v: 1, kind: 'extrude', unit: 'm', o, holes, depth }`, with `depth` `null` until it is typed.

- `fromPhoto(outline, holes, metresPerPixel)`: the part, with y up and the lower left corner of the outline at the origin.
- `lean(outline)`: how far an outline leans, taken from the way of most of its straight sides.
- `sizes(part)`: every size that can be changed, each with a `key`, a `name`, what it belongs to (`of`) and its value.
- `change(part, key, value, keep)`: `{ part }` with that size changed, or `{ why }` when it cannot be. What lies before the changed length stays, what lies beyond moves along, the straight parts take up the change, and arcs and holes keep their size. With `keep` the whole outline is scaled.
- `surface(part)`: the closed surface as triangles, `{ X, tri, face, faces }`: three coordinates a point (x to the right, y into the depth, z up), three points a triangle, anticlockwise seen from outside, and for each triangle the face it lies on. A mesh starts from this, and a surface from anywhere else can take its place.
- `measure(surface)`: `{ volume, area, closed }` of any such surface.
- `volume(part)`, `area(part)`, `check(part)`, `read(data)`: the exact volume and area, what is wrong with a part (an empty text when it is sound), and a part from what was saved.

## The object finder

In the app the object is found by U²-Net in its small form (`u2netp`, 4.6 MB, Apache 2.0). `full3d/cut.js` runs it in a worker and gives the cut-out that `cutout` takes. It knows what the object is and only roughly where it ends; `cutout` finds the edge, but never gives up a whole part that the network saw. That outline is for the flat part and for the brush. A full 3D object gets the picture with the finder's soft answer as it is (`cutOut` in `source/src/uiphoto.js`), changed only where a hand changed it. `paint` adds and rubs out with strokes of a brush, and `whitecup.js` draws a cup with a white lid in front of a white wall for the tests of both. `try.html`, opened in a browser on the published site, runs the real network on the drawn pictures of this folder, or with `?pic=` on any picture whose site allows it, and holds the outlines against the true ones. `compare.html` takes the same picture through the test page `photo3d/` and through the app, as published, and says what the network gets to see in each and, with `&build`, how far the two shapes are apart.

## Tests

The tools come from `source/build` (`npm install` there once).

- `node make-pictures.js` draws the 18 test pictures in `pictures/` and writes `pictures/truth.json` with the true outlines. The pictures are drawn by the script. None is a real photo. `room.jpg` is a busy scene with a shaded mug of three colours, for the search from a touched spot, and `flange.jpg` a plate with four holes.
- `node test-outline.js` checks the fit on exact shapes and on every picture: how many objects, how far the outline lies from the true one, sides, arcs, holes, cut flags, picking by a point, the search from a touched spot, joining parts, the outlines of holes, rough cut-outs laid onto the edges, and the change to metres.
- `node test-solid.js` checks the solid against shapes with a known volume, the rule for a changed size, what is refused, that every surface is closed, and the models of nine pictures against the true drawings.
