# Outline from a photo

`outline.js` finds the objects in a picture and fits each outline with straight sides and arcs. It takes pixels and gives data. It knows nothing of the page or the app, and runs the same in a browser and in Node.

```js
var scan = FEMPhoto.scan({ data, width, height });   // RGBA pixels, as getImageData gives them
scan.objects[0].outline                               // { pts: [[x, y], ...], sweep: [...] }
```

## The outline

`pts` are the corners in picture pixels (x to the right, y down). Side `k` runs from `pts[k]` to `pts[k + 1]`, and the last side runs back to `pts[0]`. `sweep[k]` is 0 for a straight side. Any other value is the angle in radians that an arc turns through from the start of the side to its end, positive when the angle about its centre grows. A full circle is two points with two half-turn arcs.

`scan` returns `{ version: 1, unit: 'px', width, height, objects }`. Each object has `id`, `area`, `box` (`[x0, y0, x1, y1]`), `cut` (the edge of the picture cuts it), `holes` (how many holes were seen; they are not in the outline), `tol` (the fitting tolerance in pixels), `contour` (the traced edge) and `outline`. Whole objects come first, then by size, eight at most.

## The other calls

- `at(scan, x, y)`: the object under a point, or, when none is there, a search from that spot (`part`).
- `part(scan, x, y)`: the piece that has the colour under the point. It parts two touching objects of different colours.
- `fit(contour, tol, fine)`: fits a traced edge again, coarser or finer.
- `square(outline)`: turns an outline that lies a little askew and sets nearly level or plumb sides exactly so.
- `sample(outline, perTurn)`: the outline as a run of points, for drawing or measuring.
- `toMetres(outline, metresPerPixel)`: the outline in metres with y up and its lower left corner at the origin: `{ version: 1, unit: 'm', pts, sweep }`, with the sweeps turned to match.

## How it looks for an object

The picture is made small (400 pixels on its long side) and smoothed. The background is taken from a band along the picture's edge: one smooth surface for each colour when it is plain, or two to three colour groups with the uneven light divided out when it is patterned. Pixels that differ from the background form pieces. Small pieces, and pieces that run across the whole picture, are dropped. A shadow is peeled off where the colour is the background's own, only darker. Holes are filled and counted, the edge is traced and smoothed, and corners, lines and arcs are fitted to it.

## Tests

The tools come from `source/build` (`npm install` there once).

- `node make-pictures.js` draws the 16 test pictures in `pictures/` and writes `pictures/truth.json` with the true outlines. The pictures are drawn by the script. None is a real photo.
- `node test-outline.js` checks the fit on exact shapes and on every picture: how many objects, how far the outline lies from the true one, sides, arcs, holes, cut flags, picking by a point and the change to metres.
