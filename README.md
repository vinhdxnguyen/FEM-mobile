# FEM Mobile

A touch app for simple finite element analysis of 2D frames. Sketch members with a finger, add supports and loads, press Solve, and see the original shape together with the deformed one, coloured by movement or by stress. Press Modes to see the natural frequencies and watch each vibration mode. Switch on water to load the members with waves and current, and press In time to watch the structure answer a load or a passing wave step by step. A ready-made 3D model of a floating wind turbine platform can be turned, loaded and solved in the same way. Eight 3D examples of plates, shells and solids can be opened from the menu.

This version keeps the screens and features of FEM Sketch and moves the number crunching into a WebAssembly core written in Rust, so the same models solve several times faster and much larger meshes fit in a phone's memory. It is one web page with no server behind it. Sketches are kept on the device that drew them and are sent nowhere.

## Open the app

`https://vinhdxnguyen.github.io/FEM-mobile/`

That link runs the app in any phone or computer browser. This repository page shows only the files, not the running app.

Anyone who has the link can open the app. Each person's sketches stay on their own phone. Nobody sees anyone else's.

## Save it on a phone and use it offline

- **iPhone or iPad:** open the link in Safari, tap **Share**, then **Add to Home Screen**. Open the app once from its new icon while you still have a connection.
- **Android:** open the link in Chrome, open the menu, then **Install app** or **Add to Home screen**.

In the app, the menu has a box called **Use it offline** that says whether a copy has been saved on that device.

Status: the saving logic was checked in an automated test, but the app has not yet been opened on a real phone, so treat offline use as untested until you have tried it once in flight mode.

## How to use it

1. **Draw:** drag a finger to draw a member. The app offers to straighten a rough line, fit a rough circle or arc, or square up a shape with straight sides. Ends snap to the grid and to nearby ends and members. Two fingers zoom and move the view. The strip under the drawing, **Hide controls**, puts the options away so the drawing gets more of the screen, on every screen of the app; tap it again to bring them back. After a solve the list that picks what the colours show stays, and for a mode its stepper, so the colour bar is never left unexplained. The app remembers the choice.
2. **Support:** pick a type, then tap a point on the structure. *Fixed (pin)* holds the point but lets it rotate. *Clamp* also stops rotation. *Roller* holds it vertically only, *Side roller* horizontally only.
3. **Load:** tap a point for a point load (kN) or a moment (kN·m). Choose *Surface*, then tap a member, for a load spread evenly along it (kN/m). Tap the same member again to flip a load that acts square to it. Choose *Temperature*, type a change in °C (minus to cool), then tap a member or press **All members**: a member that cannot grow or shrink freely is squeezed or pulled, and one that can simply moves.
4. **Solve:** shows the original shape in grey and the deformed shape in colour, the largest displacement, and the support reactions under **Details**. The list at the left of the result row picks what the colour shows: **Movement**, or a stress in each member's own axes (x along it, y across it): **von Mises**, **σxx** at the highest and lowest fibre of a section and its **axial** N/A and **bending** M/W parts, the **shear τxy** V/A, and the **principal stresses σ1** and **σ3**, all in MPa. **σyy**, **σzz**, **τyz** and **τzx** are in the list too; they are zero in a 2D frame, and picking one says why instead of showing an empty picture. Results that can be negative are coloured from blue (compression) through 0 to red (tension). Tap the deformed shape to read the value at that point; for a stress the bubble also gives the axial force, shear force and bending moment there. **Details** lists the largest value of every stress and where it is. **Range** opens a row to choose the unit (mm or m for movement; MPa, kPa or Pa for stress) and the values at the two ends of the colour bar, to look closely at one part of the results. Type the two values and press **Apply**, or the Go key on the keyboard. Values beyond an end take that end's colour, and the legend marks the end with ≤ or ≥. **Full range** goes back to the whole spread. The unit also applies to the tap readout and **Details**, and is kept for the next visit.
5. **Modes:** shows up to 20 of the lowest natural frequencies (fewer for a large sketch, and the app says so) and each vibration mode moving over the original shape. The arrows step through the modes, **size** makes the movement larger or smaller, **Pause** holds it at full swing, and **All modes** lists frequency, period, peak and modal mass. The color bar runs from 0 to the peak: the largest movement of the shape once it is scaled to unit modal mass, in 1/√kg. Modal mass is 1/peak², given as a share of the total mass. It needs supports only if you want them: a sketch with no supports gives the modes of the structure floating free. Loads are ignored. A frequency marked ≈ could not be worked out exactly, and the app says why.

6. **Water and waves:** in the menu, **Water and waves (offshore)** puts the sketch in the sea. Set the still water level and the sea bed (as heights y in the sketch), the wave height and period, a current, the way the wave travels, and for the members their outer diameter, marine growth and the drag and inertia coefficients. Solve then adds the wave and current load on every member under water, at the instant of the wave that pushes hardest sideways, and Details gives the total load and its moment about the sea bed. The picture shows the water, the wave at that instant and the sea bed. The example **Pile in waves** is a steel pile in 20 m of water.
7. **In time:** after Solve, **In time** on the result row follows the structure through time. Without water, choose how the loads come on: at once, rising, as one pulse, or swinging back and forth. With water, the wave passes through, crest after crest. Set how long to follow and the damping, then **Run**. The bar under the picture has **Play**, a slider through the run, **Peak** for the state of the largest movement, **Chart** for the largest movement against time with the resting answer as a line, and **Close** to get the resting answer back. While a run is going the same button reads **Stop**. The same button is on the plates, shells and solids screen.

**Select** comes before Support and Load, and is optional. It works on the 2D sketch, on the plates and solids, and on the 3D floater. Pick what to select: Point, Member or Span on the sketch; Node, Edge or Face on plates and solids; Point, Member or Hull face on the floater. Then tap items one by one, or choose **Box** and drag a box round them. A box takes only what lies fully inside it, and a second tap drops an item. Press **Put on** in Support or Load to place the chosen support or load on all of them. On faces, **Pressure** pushes square to each face (p × area), and **Wind** pushes only on the faces that look into the wind, p · max(0, −n·d), with a wind speed box that sets p = ½ · 1.225 · V².

**Erase** removes one line, circle, support or load at each tap. To empty the whole sketch, tap **Clear all** on the Erase row, then tap again to confirm. **Undo** brings it back. The menu has the same button under **Start again**.

To remove many loads and supports at once, choose **Box** on the Erase row and drag a box round them, or press **On the selection** to take what sits on the points, members, spans, edges or faces picked with Select. Pick **Loads**, **Supports** or **Both**: the button then shows how many will go, such as **Remove 12 loads and 3 supports**, and nothing is removed until you press it. **Undo** in the message brings them back. This works the same on the 2D sketch, the plates, shells and solids, and the 3D floater. On the floater, a single tap in Erase and **Remove all** can now be taken back with **Undo** as well.

Undo, redo, four examples and the material settings are in the top bar and the menu.

## The 3D floater

The app also holds a ready-made 3D model: a coarse beam model of the UMaine VolturnUS-S semi-submersible, the reference floater for the IEA 15 MW wind turbine. Tap **3D** in the top bar, or open the link with `#floater` at its end. **2D sketch** goes back to the sketch, which is kept as it was.

- **View:** drag with one finger to turn the model. Two fingers move and zoom it. **Beam model** shows the lines and joints that the calculation uses. **Section** cuts the model open with a plane across X, Y or Z. A slider moves the plane and **Flip** shows the other half; the minus and plus buttons move it 0.25 m. The section stays on in results and modes. There the cut edge moves with the deformed hull, while the dashed frame marks where the plane sits.
- **Support** and **Load:** pick a type, then tap a joint on the model. The supports are *Fixed (pin)*, *Clamp*, *Roller*, *Sideways hold* and *Water spring*. The loads are a force (MN), a moment (MN·m) and a line load along a member (kN/m), each along X, Y or Z, and the own weight of the structure.
- **Solve:** shows the original shape in grey and the deformed shape in colour. The list above the picture colours the hull by movement or by the stress in the member walls: von Mises, σxx along the member (from the axial force and bending), the shear τ round the wall (from shear force and twisting), and the principal stresses σ1 and σ3. σyy, σzz and τyz are zero in beam theory, so picking one shows a short note why. **Details** lists the member forces and stresses, the support reactions and how far the hull moved as a whole. **Bending only** takes out that whole movement, fitted over the columns and pontoons with each point counted by the length of hull it stands for. The struts are left out of that fit since Dec 13, 2026, so the figure no longer depends on how they are modelled. For the ready-made thrust case the largest bending of the columns and pontoons is now about 31 mm, where earlier versions showed 27.4 mm. **Range** sets the unit and the colour range the same way as in 2D.
- **Modes:** shows the 20 lowest vibration modes of the hull structure hanging free in air, with no water around it. The color scale runs to the same peak value as in 2D, and the list can be tapped to pick a mode.
- **Cases and values:** three ready-made cases (rotor thrust while afloat, dry on keel blocks, and no supports or loads) and the values of the members. For the centre column, the outer columns, the pontoons and the struts you can set the wall thickness and the material: steel, aluminium or your own values. Columns and pontoons also take stiffeners along the wall (how many, and the area of each) and bulkheads across (how many, and how thick). The struts can work as beams, work as bars with pinned ends, or be left out. A list says which values are published and which are assumed.

The model is four columns, three pontoons and three struts, each a line of beam elements with bending, shear, axial and twisting stiffness. Inside a column, the ends of the pontoons and struts are tied to the column axis by rigid links. The outer shape comes from the published definition of the floater (NREL report TP-5000-76773). That report gives no plate thicknesses and no internal structure, so the 50 mm hull wall and the 25 mm strut wall are assumed values, and both can be changed in the app.

At the start the hull is empty inside, and the 50 mm wall stands for plates and stiffeners together. Stiffeners that you add count in the area and the bending stiffness of a member as if spread evenly round its wall, but not in its twisting or shear stiffness. Bulkheads add mass only. The inside is drawn as a sketch. **Example stiffeners and bulkheads** fills in a made-up layout: a 30 mm wall, 24 stiffeners of 200 cm² and 4 bulkheads of 24 mm in every column and pontoon. It was chosen so that the mass comes close to the published hull steel mass of 3,914 t. It is not the real layout of the floater, and its members bend about a sixth more easily and twist about 40% more easily than with the plain 50 mm wall. Switch on **Section** to look at it.

It shows how the hull works as a frame: which members carry a load, how the forces split between pontoons and struts, and how much the whole hull bends. It cannot show plate stresses, the local work of stiffeners and bulkheads, joint details, buckling of plates, wave loads, ballast or motions in waves, and the tilt on the water springs is rough.

## Plates, shells and solids

Twelve more 3D examples are in the menu under **Plates, shells and solids (3D)**. The menu at the top right of every screen (2D sketch, 3D floater, and plates, shells and solids) lists all seventeen examples; a 2D example picked from a 3D screen opens on the 2D sketch and replaces the sketch there, and **Undo** brings that sketch back. Each also opens from a link ending in `#plate`, `#panel`, `#roof`, `#tank`, `#box`, `#blade`, `#tower`, `#rotor`, `#turbine`, `#beam`, `#hole` or `#pipe`. **Erase** on this screen removes the load or the support of the named edge or face you tap, and **Clear all** on its row, tapped twice, removes every support and load and the own weight while the mesh, thickness and material stay. The message that follows has an **Undo**; **Back to the starting set-up** in the menu brings the textbook case back.

- **Plates and shells:** a square plate, a stiffened panel, a barrel roof under its own weight, a water tank, a box girder, a turbine blade, a tower with a nacelle, and a turbine rotor.
- **Solids:** a solid cantilever, a plate with a hole pulled along its length, and a thick pipe with pressure inside.

The **turbine blade** is a simple hollow blade, not a real one. The app builds its shape and mesh: the outline of a NACA 4418 section, the same from root to tip, with the chord narrowing from 2.4 m at the root to 0.8 m at the tip over a span of 20 m, 12 degrees of twist at the root and none at the tip, and one shear web at 30% of the chord. Skin and web are 12 mm of a glass-fibre laminate taken as the same in every direction (E = 25 GPa); a real blade has thicker, layered walls that differ along and across the span. The root starts built in and a 2 kN force pushes the tip down. You can hold the **Root**, load the **Tip** with a force, put a pressure on the **Upper skin** or the **Lower skin**, and switch on the own weight. The coarse mesh has 224 elements, the normal one 1,080 and the fine one 2,016. The drop of the tip is compared with beam theory that uses the bending stiffness of each thin-walled section; the shell model moves about 6% more on the coarse mesh and 1 to 2% more on the other two. Heat starts with the values of a glass-fibre laminate (it conducts heat poorly, 0.4 W/m·K). On the coarse blade the temperature can dip under the fluid temperature by about 1% of the range next to a strongly heated root, because its elements are long and narrow; the normal and fine meshes do not. Checked in `test-blade.js`.

The **tower with nacelle** is a steel tube 40 m tall, 2.4 m across with a 24 mm wall. Its lower 12 m are meshed in shell elements. The 28 m above are a beam with the same tube as its section, joined to the top ring of the mesh by a rigid joint, as a flange would. A mass of 30 t on the top stands for the nacelle. The beam is drawn as the tube it stands for, not as a line, and its colour is the stress along its wall; the joint shows as thin spokes and the mass as a dark block. The base starts built in and 50 kN pushes the top sideways. You can hold the **Base**, put a force on the **Lower wall** or the **Upper tube**, change the wall and material of either, and switch on the own weight. The coarse model has 128 shell elements and 4 beams, the normal one 336 and 8, the fine one 640 and 12. The movement of the top is within 2% of beam theory on the coarse mesh and within 0.5% on the fine one, the moment that goes through the joint is the push times the height above it, and the first vibration mode, the sway of the whole tower at 0.85 Hz, is within 1% of the hand value. **Details** lists the forces in the parts. Heat and a run in time do not take beams yet: Heat says so on this example, and In time is not offered. Checked in `test-tower.js`.

The **turbine rotor** is three of the blades, 120 degrees apart, on a solid steel hub. The hub is a three-sided block 0.8 m long, meshed in solid cells: 24 on the coarse mesh, 192 on the normal one and 450 on the fine one. Each blade sits on a short root fitting of 40 mm steel plate that widens from the blade's outline to one whole side of the hub. The blades and fittings are shell elements and the hub is solid cells, all worked out in one model. A solid cell moves its nodes and does not turn them, so the rim of each fitting shares the nodes round its side of the hub and stiff links tie it to the cells beside it; without them the fitting would hinge on the hub. The picture shows the hub with its cell edges, coloured by its own stresses, and **Details** gives the largest stress in the solid cells. The rotor turns about y. The whole back of the hub starts held and 2 kN pushes each tip along y. You can hold the **Hub back**, load each **Tip**, put a wind pressure on each **Blade**, change the wall and material of skins, webs and fittings, and switch on the own weight; the steel of the hub is fixed. The tips move about 7% more than beam theory for one blade on a root that does not give on the coarse mesh and about 3% more on the other two, because fitting and hub do give a little. The first three vibration modes are the three blades flapping at 0.90 Hz, a little below the single blade. It is a simple rotor, not a real one. Heat and a run in time do not take this model yet. Checked in `test-rotor.js`.

The **wind turbine** puts the parts together at the size of a 15 MW machine, each part in its own kind of element. The blades are plates: the blade above grown to 117 m, with a 35 mm wall. The hub is solid cells. The shaft is a beam from the hub to the top of the tower, and the nacelle sits there as a mass of 630 t. The tower is a steel tube 130 m tall, 10 m wide at the foot and 6.5 m at the top, with a wall from 60 mm down to 30 mm. **Parts** in the menu lists the parts with their kind of element, and offers the tower two ways: as beams, drawn as the tube they stand for, or as solid cells, one cell through the wall (384, 960 and 1,920 cells on the three meshes). The foot of the tower is held, the rotor stands upwind and the wind blows along y. The model is checked against beam theory twice: the movement of the tower top under the thrust, within 0.2% with beams and 0.7% with solid cells on the normal mesh, and the movement of the blade tips against the hub, within 2.3%. It is a simple turbine, not a real one. Its blades are hollow shells without the thick root and the stiff spar of a real blade, so they bend far more and swing far slower than real ones: the first blade modes are near 0.06 Hz, where a real blade of this size is near 0.5 Hz, and the tower with its rotor follows at 0.22 Hz. The hub is a block where a real one is a hollow casting, and nothing turns. As solid cells the tower has the wall it is drawn with; a wall typed for it counts again when it is beams.

Turn and zoom them as the floater. **Support** and **Load** work on named edges and faces: tap one, then choose how it is held or type the size of the load. The menu (**Examples and values**) sets the thickness and the material. **Solve** shows the deformed shape colored by movement or by stress, picked from a list: **von Mises**, the six components **σxx**, **σyy**, **σzz**, **τxy**, **τyz** and **τzx** in the x, y and z axes of the picture, or the largest and smallest **principal stresses σ1** and **σ3**. For a plate or shell the components are read on its top or outer face, its middle or its bottom or inner face, picked beside the list. A component that cannot arise, such as σzz in a flat plate in x-y (a thin plate carries no stress square to its faces), says why instead of showing an empty picture. **Details** lists the lowest and highest value of every component, and compares the result with the textbook answer where one exists. **Range** sets the unit and the colour range the same way as in 2D. **Modes** shows 10 vibration modes, or 20 after **Work out 20 modes** in its list, with the same color bar peak and modal mass as in 2D and the floater.

The plates and shells use a flat four-node element that bends, shears and stretches (MITC4). The solids use an eight-node brick with extra bending shapes, so one layer of bricks can bend. The meshes in the first eight examples are the same as in FEM Sketch; the WebAssembly core solves them three to four times faster. All twelve agree with textbook answers to within about 1 to 3% on the normal mesh. The results are linear and elastic: no buckling, yielding, large sag or fatigue. Stresses are smoothed from the element centres, so a sharp peak at a corner or a built-in edge is rounded off. The Section button cuts these examples with a plane too, as in the floater: a cut solid shows its cut faces in the result colours, and a shell is opened so you can see inside.

## Waves, current and the response in time

**Wave and current loads (2D sketch).** The wave is a regular linear (Airy) wave in water of any depth, with a uniform current added along its way. Above the still water level the wave motion is taken by Wheeler stretching, which can be switched off. Each member under water gets the Morison load square to its axis: drag ½ ρ C_D D |u| u and inertia ρ C_M (πD²/4) du/dt, with the marine growth added to the diameter, worked out at four points of each element and put on as an even load that keeps the total. The start values are C_D 0.65 and C_M 1.6, sea water of 1025 kg/m³. Left out: the member's own movement in the drag, forces along a member and on its ends, buoyancy and own weight, slamming, and anything a breaking or steep wave does that linear theory cannot describe (the menu warns when the wave would break).

**The response in time.** The equations of motion M a + C v + K u = F(t) are stepped with Newmark's average-acceleration rule, which is stable for any step and adds no damping of its own. Damping is of the Rayleigh kind, set as a share of critical at the first own period and at five times its frequency (2 % to start with). The step is a twentieth of the shortest period that matters, and the stiffness with the mass and damping is factored once for the whole run, so a step costs one back-substitution. With a wave, the load of the resting answer is followed through the wave period as a mean and six harmonics, eased in over the first period, and the water that moves with a member is added to its mass, (C_M − 1) ρ πD²/4 for each metre under water. On plates, shells and solids the first own period is estimated from the resting shape; it only sets the step and the damping.

The time-stepping sits in `source/core-rs/src/transient.rs` behind one small interface (multiply by the mass, set up and solve the stepping matrix), so a first-order problem can use the same plumbing: the heat runs below step through it too.

**Checked against known answers** (`test-sea.js`, `test-dyn.js`, `test-ui-time.js`, and the core's own tests):

- Wave number, particle speeds and accelerations against the dispersion relation and the Airy formulas, in shallow, middle and deep water.
- Drag-only and inertia-only force and overturning moment on a pile standing on the sea bed against the closed forms in Dean and Dalrymple, *Water Wave Mechanics for Engineers and Scientists*, section 8.3: the forces agree to twelve digits and the moments to within 0.1 % (each element carries its load as an even one). Wheeler stretching, current, marine growth, a sloping member and a horizontal brace against direct sums of the Morison formula (DNV-RP-C205 sections 3.5 and 6.2; Wheeler 1970; coefficients as in API RP 2A).
- One mass on a spring, in the core's own tests: free swinging keeps its energy, a load put on at once doubles the resting answer, a damped mass driven at a given frequency settles at the textbook size, and free swinging dies away as the damping ratio says (Chopra, *Dynamics of Structures*, chapters 3 to 5).
- A clamped beam: first own period equal to 2πL²/3.516 √(ρA/EI) to seven digits; a load put on at once gives 1.98 times the resting answer (2 for one mass); rising over half a period 1.62 (1.64); a half-sine pulse half a period long 1.52 (π/2 = 1.57); with 5 % damping the first overshoot is 0.82 (0.85); driven at its own frequency with 5 % damping 9.7 (10). The small differences are the beam's higher modes. Without damping the late peaks stay within 0.1 % of the first.
- A pile fully under water swings slower by √(1 + added mass / own mass), to fifteen digits. A stiff pile in a wave follows the static answer (peak 1.05 times the worst instant), and a soft one near the wave period swings eleven times further.
- Plates and solids: the same peak from all four solvers to seven digits, a load put on at once gives 2.07 times the resting answer on a plate and 1.84 on a block, heavy damping settles on the static answer, and the worker gives the same numbers as the page.

**What a run costs** (one run of 100 steps after a load put on at once; Node on a four-core cloud machine, not measured on a phone):

| Model | Unknowns | Setting up | Each step | Memory of the stepping matrices |
|---|---|---|---|---|
| Pile in waves, 2D | 96 | under 0.01 s | 0.01 ms | small |
| Square plate, 96 × 96 shells | 54,150 | 1.3 s | 54 ms | 96 MB |
| Square plate, 150 × 150 shells | 133,206 | 4.5 s | 137 ms | 275 MB |
| Solid block, 20 × 20 × 20 bricks | 26,460 | 0.4 s | 245 ms | 24 MB |
| Solid block, 30 × 30 × 30 bricks | 86,490 | 2.4 s | 2.1 s | 79 MB |

Shells are factored once and then step fast, at the price of memory. Large solids are stepped with conjugate gradients, which is light but slow: a faster preconditioner for solids would speed these runs up the most. The kept states take at most 32 MB more.

## Heat, and temperatures as a load

On the plates, shells and solids screen the **Heat** button in the View row opens the heat set-up. Tap a named edge or face and choose how it is heated or cooled:

- **Temperature:** held at a value in °C.
- **Heat flow:** so many watts in (or, with a minus, out), spread evenly over the face or edge.
- **Fluid:** cooled or warmed by a fluid such as air or sea water, with a film coefficient in W/m²K and the fluid's temperature.

**Heat values** sets the conductivity, the heat capacity, the thermal expansion, heat made inside the material, the temperature at the start and the stress-free temperature. They start from typical values for the material of the example (steel: 45 W/m·K, 480 J/kg·K, 12 × 10⁻⁶ per K).

- **Solve heat** gives the temperatures at rest, drawn on the model with a scale in °C. A tap on the model reads the temperature there, and **Details** lists where the heat goes in and out.
- **In time** follows the model as it warms or cools from an even start. The sheet proposes a length (five settling times) and 200 steps, and offers two rules: backward Euler, which never ripples, and the trapezoidal rule, which is finer. The bar under the picture plays the run, and its chart shows the hottest, the coldest and the tapped point against time.
- **Stress from this** solves the stresses with the temperatures as a load, together with the supports and loads already set. **Stress now** in the bar of a run does it for the instant on show. **Use in Solve** keeps the heat in every later Solve.

The set-up is kept with the example on the device. Long solves run on the second thread like the others, so the screen stays free and **Stop** ends a run.

**What is solved.** At rest: conduction k ∇²T + q = 0 with held temperatures, a given heat flow and Newton cooling h (T − T_fluid) on named faces and edges. In time: ρc ∂T/∂t = k ∇²T + q, stepped with the one-parameter rule through the same interface as the response in time (`HeatOp` in `source/core-rs/src/heat.rs` is the heat counterpart of the stepping matrix there). The heat that a node stores and the film on a face are gathered at the nodes, so the backward rule never leaves the range between the start and the surroundings. Temperatures use the mesh of the stress model with one unknown per node, against six for a shell and three for a solid, which keeps the heat solve light. The load on the stress solve is the strain α (T − T_ref) that the material would take if free: a free body grows without stress, and a held one pushes back.

**Fast and light.** The heat matrix is factored once (sparse Cholesky, nested dissection) while that is cheap, and solved by conjugate gradients otherwise. Plates and shells are factored. A solid at rest goes to conjugate gradients beyond a small size, where a factor is heavy. A run on a solid starts with conjugate gradients and counts the rounds of its third step: with many rounds (a thin or finely meshed solid) it moves to the factor if that pays back within thirty steps. The choice counts multiplications and never the clock, so a run takes the same turn on the page and in the background. Kept states are stored in single precision.

**Checked against known answers** (the core's own tests in `heat.rs`, `test-heat.js` and `test-ui-heat.js`):

- A wall between two held temperatures: a straight line and the heat flow k A ΔT / L, to nine digits with both solvers. A wall cooled by a fluid on one face: the two resistances in a row. Heat made inside a wall: the parabola (Incropera and DeWitt, *Fundamentals of Heat and Mass Transfer*, chapter 3).
- A plate of shells heated along one edge, and the same plate as a cooling fin with an insulated tip (Incropera, section 3.6).
- A thick pipe wall: the logarithm, and the heat flow 2πk ΔT / ln(b/a).
- A model with nothing that sets its level is told so, not solved.
- In time: a sine of temperature in a wall dies away as exp(−t/τ) (Carslaw and Jaeger, *Conduction of Heat in Solids*, chapter 3), within 0.6 % with backward Euler and 0.06 % with the trapezoidal rule at 200 steps. A wall suddenly held hot on one face follows the error function, within 0.25 °C of an 80 °C step. A small hot body in a fluid cools as the exponential of lumped capacitance (Incropera, section 5.1).
- Temperatures as a load: a free block warmed evenly or along a slope grows by α ΔT with no stress (Boley and Weiner, *Theory of Thermal Stresses*, section 3.3). A bar kept from growing takes σ = −E α ΔT (Timoshenko and Goodier, *Theory of Elasticity*, article 148). A plate of shells warmed evenly grows free, and held at two ends it takes −E t α ΔT per width. A thick pipe that is hot inside takes the hoop, radial and axial stresses of article 151, within 2 %.
- All nine examples without beams: the temperatures stay between the fluid and the held values, the heat that goes in equals the heat that leaves, a run in time ends on the resting answer, and the worker gives the same numbers as the page. The screen is checked tap by tap in `test-ui-heat.js`.

**What it costs** (`node time-heat.js`; uneven heating, so not the special cases that solve in a few rounds; Node on a four-core cloud machine, not measured on a phone, and the times move by a third from run to run):

| Model | Temperatures | At rest | Run in time: setting up | each step | Memory of the heat solve | Temperature load | Stress unknowns |
|---|---|---|---|---|---|---|---|
| Square plate, 96 × 96 shells | 9,384 | 0.15 s | 0.08 s | 3 ms | 4 MB | 0.03 s | 54,150 |
| Square plate, 150 × 150 shells | 22,763 | 0.2 s | 0.2 s | 6 ms | 12 MB | 0.03 s | 133,206 |
| Solid block, 20 × 20 × 20 bricks | 9,212 | 0.06 s | 0.03 s | 3 to 4 ms | 4 MB | 0.1 s | 26,460 |
| Solid block, 30 × 30 × 30 bricks | 29,691 | 0.3 s | 0.1 s | 16 to 19 ms | 11 MB | 0.4 to 0.6 s | 86,490 |

So the heat solve is a small part of a coupled answer: the stress solve that follows costs what it costs without heat (see Speed and memory below). On the examples at their finest mesh a heat solve takes under 0.1 s and a run of 200 steps 0.03 to 1 s.

**Limits.** Heat is on the plates, shells and solids screen only, not on the 2D sketch or the 3D floater. A shell has one temperature through its thickness, so a hot face and a cold face (thermal bending) cannot be shown, and a fluid cools one face. Heating and cooling stay constant during a run and are put on at once from an even start. No radiation, and the heat values do not change with temperature. The stresses are linear and elastic as elsewhere. **In time** for vibration is not offered on a result that carries a temperature load.

## The WebAssembly core

All the heavy arithmetic runs in one small WebAssembly module (about 335 KB) built from the Rust code in `source/core-rs/`. It has no outside libraries. The screens stay in JavaScript and call the core through a thin loader (`source/src/femcore.js`), so the app is still one page that works offline.

- **Same answers:** for every model the old app could solve, the core does the same arithmetic in the same order, so the displacements, stresses and frequencies agree with FEM Sketch to the last digit. This was checked on all 2D examples and sketches, the eight plate, shell and solid examples at every mesh level, and the floater set-ups.
- **2D frames** (`band.rs`): the banded stiffness and mass matrices live in the core, which factors them and runs the mode search.
- **3D floater** (`frame3d.rs`): the dense factorisation, the eigen solver and the subspace iteration for the modes.
- **Plates, shells and solids** (`element.rs`, `elem3s.rs`, `model3s.rs`): element stiffness and mass, assembly, the solve and the modes. The solver is picked by size:
  - small and medium models use the profile (skyline) factor of FEM Sketch, so they give exactly its answers;
  - larger shells use a sparse factor kept in single precision, ordered by minimum degree or nested dissection (whichever needs less work), as a preconditioner for conjugate gradients. It needs about a third of the memory of the full profile and converges in three or four steps;
  - larger solids (a profile of more than 32 MB, which a compact block reaches at about 7,000 unknowns and a long or pierced part at about 10,000) use conjugate gradients with a multigrid preconditioner (`amg.rs`). The model is solved on a few coarser copies of itself, built from the matrix and the six rigid movements of a body, so the number of steps hardly grows with the model: 16 for a cube of 26,000 unknowns and 17 for one of 148,000, where the block Jacobi preconditioner used before took 144 and 259. Only half of the symmetric matrix is stored and the coarser copies are kept in single precision, so the whole solve takes less memory than the old one. Thin walls made of flat bricks get their own treatment: the nodes through the thickness are solved together, which keeps a thin plate of bricks at 130 to 190 steps where it took 45,000. Long thin bricks (8 to 1) also take about 130 steps. If memory is too tight for the coarser copies the same sweeps are used alone, and if the steps do not settle the profile solver takes over when it can. The eight examples in the app are all below the limit, even at the finest mesh, so they still use the profile solver and give FEM Sketch's answers to the last digit;
  - a model that would need more than about 1.2 GB is refused with a message instead of stalling the phone.
- **Vibration modes** work on all the trial shapes together: one pass over the factor solves for every shape, the mass is applied once a round, and three work arrays are kept instead of four. The shapes are stored in the factor's own order, so nothing is renumbered or copied in a round.
- **Profile factor:** the sums over a row are taken four columns at a time. Each sum still adds its terms in the old order, so the answers do not change by a single bit, but the processor works on four sums at once instead of waiting on one.
- **Static solve:** for models up to 16 MB of element matrices (all the examples in the app), the matrices worked out for the assembly are kept for the residual and the reactions instead of being worked out a second time. Larger models work them out twice, as before, to save the memory.

### Speed and memory

Measured in Node on a laptop; a recent phone is roughly two to four times slower.

| Model | Unknowns | FEM Sketch (JavaScript) | FEM Mobile | Memory |
|---|---|---|---|---|
| Plate with a hole, finest mesh | 9,936 | 1.4 s | 0.43 s | same as before |
| Water tank, finest mesh | 10,656 | 1.1 s | 0.29 s | same as before |
| Square plate, 96 × 96 shells | 54,150 | 20 s, 248 MB | 1.0 s | 73 MB |
| Square plate, 150 × 150 shells | 133,206 | too large | 3.8 s | 198 MB |
| Solid cube, 20 × 20 × 20 bricks | 26,460 | 49 s | 1.3 s | 19 MB |
| Solid cube, 30 × 30 × 30 bricks | 86,490 | too large | 8.6 s | 62 MB |
| Floater, 20 modes | 294 | 0.19 s | 0.04 s | small |

Larger solid models, static solve with the block Jacobi solver used before and with the multigrid solver used now (Node on a four-core cloud machine, the WebAssembly build as the phone runs it, not a phone; the two answers agree to seven digits or better):

| Model | Unknowns | Before | Steps | Memory | Now | Steps | Memory |
|---|---|---|---|---|---|---|---|
| Solid cube, 20 × 20 × 20 bricks | 26,460 | 2.1 s | 144 | 22 MB | 0.6 s | 16 | 19 MB |
| Solid cube, 30 × 30 × 30 bricks | 86,490 | 9.3 s | 216 | 72 MB | 1.9 s | 16 | 61 MB |
| Solid cube, 36 × 36 × 36 bricks | 147,852 | 18.3 s | 259 | 125 MB | 3.4 s | 17 | 104 MB |
| Solid bar, 56 × 14 × 14 bricks | 37,800 | 7.0 s | 502 | 32 MB | 0.8 s | 28 | 26 MB |
| Solid bar, 80 × 20 × 20 bricks | 105,840 | 28.6 s | 744 | 87 MB | 3.6 s | 48 | 71 MB |
| Quarter of a thick curved pipe | 71,820 | 72 s | 3,026 | 62 MB | 4.3 s | 106 | 51 MB |
| Long beam of 8 : 1 : 1 bricks | 86,490 | 67 s | 2,226 | 72 MB | 6.7 s | 129 | 61 MB |
| Thin plate, 60 × 60 × 3 flat bricks | 43,920 | 536 s | 45,514 | 33 MB | 1.9 s | 132 | 27 MB |
| Thin plate, 90 × 90 × 3 flat bricks | 98,280 | not run | | | 9.1 s | 189 | 59 MB |

The stiffness of a brick is also worked out about three times faster for these models, and the block Jacobi solver, which can still be asked for by name, multiplies about twice as fast.

Ten vibration modes and the static solve of the app's largest examples, before and after the changes listed above (Node on a four-core cloud machine, the WebAssembly build; static answers are the same to the last bit, frequencies agree to about 14 digits):

| Model | Unknowns | Static before | Static now | Ten modes before | Ten modes now |
|---|---|---|---|---|---|
| Water tank, finest mesh | 10,368 | 0.28 s | 0.17 s | 1.59 s | 0.95 s |
| Plate with a hole, finest mesh | 9,783 | 0.42 s | 0.24 s | 1.29 s | 0.72 s |
| Stiffened panel, finest mesh | 6,423 | 0.15 s | 0.09 s | 0.81 s | 0.48 s |
| Thick pipe, finest mesh | 4,420 | 0.14 s | 0.08 s | 0.64 s | 0.37 s |
| Square plate, 60 × 60 shells | 20,886 | 0.39 s | 0.39 s | 2.9 s | 1.8 s |
| Square plate, 96 × 96 shells | 54,150 | 1.2 s | 1.3 s | 11.3 s | 4.0 s |
| Square plate, 150 × 150 shells | 133,206 | 4.2 s | 4.1 s | 37 s | 13.6 s |

The page itself was 898 KB to store (290 KB over the network with gzip) and came down to 671 KB (250 KB): the scripts are stripped of comments and spaces and the names inside functions are shortened when the page is built, and the compiled core gets a second size pass.

With wave loads and the response in time added, the page is 753 KB to store (280 KB with gzip): 28 KB more core and the rest the new screens and their code. Heat and temperatures as a load bring it to 857 KB (317 KB with gzip): the core is 47 KB larger and the rest is the heat screens. The multigrid solver for larger solids brings it to 961 KB (357 KB with gzip), all of it core.

### Solving in the background

On the plates, shells and solids screen, the solve and the vibration modes run on a second thread (a web worker), and so do the floater's vibration modes. The screen keeps answering touch while the core works: the message at the bottom shows how far it is, with a Stop button, and changing the model ends the job at once. The numbers are the same to the last bit as a solve on the page.

- The worker is made from the scripts already on the page and gets the compiled core handed over, so nothing more is downloaded and the app still works with no connection.
- Large arrays are handed over, not copied: the model's arrays go to the worker only when the mesh changes, and the answers come back as the same blocks of memory the core filled.
- The memory a large solve needs is taken in the worker, not on the page. The worker is ended after a job that took more than 32 MB, after a minute without work, and when the app goes to the background, which gives that memory back to the phone. Before, the page kept it until it was closed.
- Stop ends the worker in the middle of the job. A new one starts with the next solve.
- A browser that will not start the worker gets the solve on the page, as before.
- The 2D sketch solves on the page: its models solve in a few thousandths of a second.
- A run in time on plates, shells and solids goes on the worker too. Each state it keeps is handed to the page as it is reached, so the picture moves while the run goes and the states are in memory once. A run on the 2D sketch goes on the page in pieces of about 45 ms.

The longest time the page could not answer during a job, with and without the worker (Node on a four-core cloud machine, with a second thread standing in for the browser's worker; not measured on a phone):

| Model | Unknowns | Longest pause before | Longest pause now | Memory the solve takes, now off the page |
|---|---|---|---|---|
| Square plate, 60 × 60 shells | 20,886 | 0.39 s | 0.012 s | 28 MB |
| Square plate, 96 × 96 shells | 54,150 | 1.2 s | 0.015 s | 75 MB |
| Square plate, 150 × 150 shells | 133,206 | 4.1 s | 0.016 s | 201 MB |
| Floater, vibration modes | 294 | 0.18 s | 0.05 s | small |

Handing a job to the worker and back costs about a tenth of a second at these sizes.

The mesh levels in the app are those of FEM Sketch for now. Finer levels are the next step.

### Adding to the core

The core is written so that new parts slot in beside the old ones:

- **A new element:** implement the `Element` trait in `element.rs` (stiffness, mass, stresses at a point) and register it in `by_kind`; assembly, solvers and modes then work for it unchanged.
- **A new solver or preconditioner:** a preconditioner implements the `Precond` trait in `bcsr.rs` and plugs into the same conjugate gradient routine; a new direct solver adds a method number in `model3s.rs` next to profile, sparse, CG and mixed.
- **A new ordering:** add it in `order.rs`; `model3s.rs` already compares orderings by their predicted work and keeps the cheaper one.
- **A new call from the page:** add an `extern "C"` function in `abi.rs` and call it through `FEMW` in `femcore.js`.

## Build it from source

Everything used is free and open source.

1. Install Rust (`https://rustup.rs`) and the WebAssembly target: `rustup target add wasm32-unknown-unknown`.
2. Install Node.js.
3. In `source/build/`, run `npm install` once. It brings the build and test tools: terser (makes the page's scripts smaller), binaryen (its `wasm-opt` makes the compiled core smaller), and jsdom and @napi-rs/canvas for the icons and the screen tests.
4. Still in `source/build/`, run `node wasm.js` to build the core into `source/src/femcore-wasm.js`, then `node build.js` to build the app into `source/build/dist/`. Copy the files in `dist/pwa/` to the top of the repository to publish them. `FEM_PLAIN=1 node build.js` leaves the scripts as written, which is easier to read when debugging the built page.
5. Run the tests with `node test-ui.js` and the other `test-*.js` files. `source/core-rs/examples/` has three small timing tools for the native build: `cargo run --release --example modes plate 96` times a static solve and ten modes, `--example phases` the steps of the sparse solver, and `--example solids block 30` a solid model with each solver (`bar`, `beam`, `pipe` and `slab` are the other shapes). `node time-heat.js` in `source/build/` times the heat solve, a heat run and the temperature load at medium size.

## What the 2D model assumes

- Every line, arc and circle is a beam that can stretch and bend (a 2D frame). Curves are made of short straight pieces. Pieces are joined rigidly wherever they touch or cross.
- One material and one cross-section for all members. The default is steel, E = 210 GPa, with a section like an IPE 200 (A = 28.5 cm², I = 1943 cm⁴, depth 20 cm). The menu has a few other presets and takes your own values. Density is 7850 kg/m³ for steel and is used only by Modes. The section depth is used only by the stresses.
- Stresses are beam stresses. The section is taken as the same above and below its centre, so its outer fibres are half the depth h from the centre and its section modulus is W = 2I/h. σxx is the axial force over the area plus or minus the bending moment over W; highest and lowest are its two outer-fibre values, plus in tension. The shear τxy is the shear force spread evenly over the whole area, so the real peak in an I-beam web is higher. Von Mises combines the larger outer-fibre σxx with that shear stress as √(σxx² + 3τxy²); the two peak at different heights in a real section, so this errs on the high side. Beam theory has no stress across the member, so the principal stresses are σxx and 0 at an outer fibre, where the shear is zero, and come from the axial stress and the shear at the centre line; σ1 and σ3 are the largest and smallest of these. Peaks at joints, holes and load points are not shown. The inner forces come from the end forces of each element and the loads along it, so for these elements they are exact.
- Lengths in metres, loads in kN, kN/m and kN·m, displacements in mm.
- A change of temperature is the same along a whole member and through its depth, so it stretches or shortens the member and does not bend it by itself. A member grows by its thermal expansion (12 millionths per °C for steel, set with the material in the menu) times the change, and a fully held member carries a stress of E × expansion × change. It is a resting load: a run in time leaves it out. Checked against hand results in `test-temp.js`.
- Small displacements and elastic material. Shear deformation, buckling and self-weight are not included.
- Water, when switched on, loads every member below the surface as a slender round tube of one diameter. See *Waves, current and the response in time* for what is and is not in that load.
- The deformed shape is drawn enlarged so it can be seen. The scale is shown and can be changed.
- Vibration modes count only the members' own mass (density times area), spread along each member. They move in the plane of the sketch only. Slender-beam theory is used, with no shear deformation or rotary inertia, so short, deep members and the higher modes come out too high; the list marks such modes with * (likely more than 3 % too high) or ** (more than 20 %). A mode has no size of its own: the drawn swing is for looking at its shape, and the peak on the color bar belongs to unit modal mass and is not a deflection.

It is a sketching and learning tool. Check anything that matters with your usual design software.

## Files

- `index.html`: the whole app.
- `sw.js`, `manifest.webmanifest`, `fem-sketch-180.png`, `fem-sketch-192.png`, `fem-sketch-512.png`, `fem-sketch-icon.svg`, `fem-sketch-32.png`: let a phone save the app and open it with no connection.
- `source/src/`: the screens and the loader of the WebAssembly core. `bg.js` runs the core on a second thread. `sea.js` holds the wave and current loads, `dyn.js` drives the time-stepping, and `uitime.js` is the In time sheet, bar and chart. `heat.js` calls the heat part of the core and `uiheat.js` is the Heat row, its sheets and the bar of a heat run.
- `source/core-rs/`: the Rust code of the WebAssembly core. A shell or solid model can also carry parts between two of its nodes: beams, rods, springs and stiff links (`model.lines` in `core3s.js`, checked against beam, truss and spring formulas in `test-lines.js`). A node can also carry a mass, and springs to the ground that hold the model as supports do (`model.points`, checked in `test-points.js`). All of these take part in static runs and in the vibration modes, where beams, rods and point masses bring their mass (`test-partmodes.js` checks the modes against closed forms and against the 3D beam solver). A joint ties one node, such as the end of a beam, to a ring or a patch of shell nodes with stiff links, so that a beam can carry on from a meshed tube or stand on a plate (`joint` in `core3s.js`; `test-joints.js` checks a tube joined to a beam against one continuous beam and against the tube all in shells). The plates, shells and solids screen draws these parts in the picture (`partSkin`, `skinMotion` and `skinStress` in `core3s.js`): a beam or rod as the tube or box it stands for, coloured by the stress along its wall, a link as a thin spoke and a mass as a block. The tower example uses them. Runs in time and heat turn such a model away for now. Shells and bricks can also share one model (`join` in `core3s.js`, kind `joined`; the element `Joined8` in `element.rs`): every node has six unknowns, a brick moves its nodes without turning them, and the turns that no shell, beam or link reaches are held. Where a shell meets bricks, sharing nodes alone leaves a hinge, so `seam` ties each node of the shell's edge to the brick nodes under its thickness with stiff links. For the sparse solvers the core splits every node of such a model into a block of movements and a block of turns, so its bricks cost what they cost in a solid model. `test-joined.js` checks that bricks alone and shells alone give the numbers of the solid and the shell model, that a plate carried on from a solid block bends and vibrates as one beam, and that a beam stands on a solid through a joint. A shell model can also carry bricks beside its own mesh (`model.solids`); the core then gets the two as one joined model, and the screen draws the bricks by their outside faces as it draws the other parts (`partSkin`, `skinSolid`). The turbine rotor example uses this for its hub, and the wind turbine example for its hub and, where chosen, its tower (`test-turbine.js`). Runs in time and heat turn such a model away. A shell element whose four corners do not lie in one plane is worked out flat, on the corners dropped onto its plane, and each real corner carries its dropped one on a rigid arm (`arms_k` in `elem3s.rs`); without the arms such an element resists being turned as a whole, as if it were tied to the ground, which the root fittings of the rotor showed once the rotor stood on a tower. The search for the vibration modes sets its first shift from the stiffest parts of the model; where that lies far above the wanted modes, as with thin solid cells in a tall tower, it moves the shift down to them after two rounds and carries on (`refactor` in `model3s.rs`). An example made of several parts can offer a choice for a part (`opts` in `models3s.js`, the **Parts** list in the menu).
- `source/build/`: the build script and the automated tests. The 2D inner forces and stresses are checked against hand formulas for a cantilever, a simply supported beam, a bar, a load along a member and the portal frame (`test-core.js`), and the result picker on the screen in `test-ui-stress.js`. The vibration modes are checked against closed-form beam, rod and ring results (`test-modes.js`) and against a separately written solver (`xcheck.py`, `xhard.py`). The 3D beam model is checked against hand formulas and the published volume of the floater (`test-core3d.js`), including the stress in a tube and a box wall from bending, shear, twisting and pull, and its screen in `test-ui3d.js`. The plate, shell and solid elements are checked against textbook results and a separately written reference (`test-core3s.js`, `oracle-elems.json`), and their screen in `test-ui3s.js`. The stress components are checked there too: turned into x, y and z they give back the von Mises stress at every point, and they match the textbook plate, the Lamé pipe and the stress at the hole. `test-results-all.js` solves every example, a set of drawn 2D sketches, every support choice of the plate, shell and solid examples and eight floater set-ups, and checks that every result in the picker gives finite values or a short reason why it cannot arise, and that the colour range and the unit work for each: every unit in the readout, the boxes and Details, a range set by hand with Apply and with the keyboard's Go key, its end marks, a wrong-way range or a box without a number refused, and Full range. `test-solvers.js` checks that the profile, sparse, mixed, conjugate gradient and multigrid solvers give the same answers, on a thin plate of flat bricks, with little memory and under a temperature load too, that the right one is picked for each size, that a model too large is refused and that a solve can be stopped. `test-ui-range.js` checks that values beyond a range take the end colours, that a tap reads in the chosen unit, and that the units are kept for the next visit. `test-bg.js` runs the page with a second thread standing in for the browser's worker (`fake-worker.js`): every example solved and its modes found in the background match the page's own to the last bit, Stop and a change of the model end the job, the page stays free during a plate of 54,150 unknowns, a solid large enough for the multigrid solver gives the same numbers on both threads, the worker is ended after a large job, and a browser with no worker falls back to solving on the page.

The six files of the app stay together at the top level of the repository, because GitHub Pages serves the site from there. A change pushed to the `main` branch is published again by GitHub, which can take a few minutes. A phone that has saved the app loads the new version the next time it is opened with a connection.
