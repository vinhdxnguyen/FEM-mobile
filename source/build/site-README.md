# FEM Mobile

A touch app for simple finite element analysis of 2D frames. Sketch members with a finger, add supports and loads, press Solve, and see the original shape together with the deformed one, coloured by movement or by stress. Press Modes to see the natural frequencies and watch each vibration mode. A ready-made 3D model of a floating wind turbine platform can be turned, loaded and solved in the same way. Eight 3D examples of plates, shells and solids can be opened from the menu.

It is one web page with no server behind it. Sketches are kept on the device that drew them and are sent nowhere.

## Files

- `index.html`: the whole app.
- `sw.js`, `manifest.webmanifest`, `fem-sketch-180.png`, `fem-sketch-192.png`, `fem-sketch-512.png`, `fem-sketch-icon.svg`, `fem-sketch-32.png`: let a phone save the app and open it with no connection.
- `femcore-basic.js`: the calculation core for older browsers, which load it by themselves.
- `femmesh.wasm`: the mesher, read when a shape is meshed.
- `ml-plate.json`, `ml-floater.json`, `ml-floater-normal.json`: the trained models of the ML Plate and ML Floater examples. Those of ML Floater, one for the Fine mesh and one for Normal, are loaded when that example is first opened.
- `reference.html`: the Reference part of the menu, read when it is first opened.
- `full3d/` and `photo3d/`: the full 3D object from a photo, a page of its own that Photo opens, and the calculation it uses. Without these two folders Photo still makes flat parts.

Keep all these files and the two folders together at the top level of the repository.

## Put it on GitHub Pages

1. On GitHub, create a new repository. On a free account it has to be **Public** for GitHub Pages to work.
2. On the repository page, choose **Add file**, then **Upload files**. Add the files above (and this README if you like) and commit them to the main branch.
3. Open **Settings**, then **Pages**. Under **Build and deployment**, set **Source** to **Deploy from a branch**, pick the **main** branch and the **/ (root)** folder, and press **Save**.
4. GitHub says publishing can take up to 10 minutes. The app is then at:

   `https://YOUR-USERNAME.github.io/REPOSITORY-NAME/`

To update the app later, upload the new files over the old ones. A phone that has saved the app loads the new version the next time it is opened with a connection.

## Who can open it

- The link above opens the running app, in any phone or computer browser. This is the link to give a colleague.
- The repository link (`github.com/YOUR-USERNAME/REPOSITORY-NAME`) shows only the list of files and this page, not the running app.
- A GitHub Pages site is public on the internet. Anyone who has the link can open the app, and a public repository can be found and read by anyone.
- Each person's sketches stay on their own phone. Nobody sees anyone else's.

## Save it on a phone and use it offline

- **iPhone or iPad:** open the link in Safari, tap **Share**, then **Add to Home Screen**. Open the app once from its new icon while you still have a connection.
- **Android:** open the link in Chrome, open the menu, then **Install app** or **Add to Home screen**.

In the app, the menu has a box called **Use it offline** that says whether a copy has been saved on that device.

Status: the saving logic was checked in an automated test, but the app has not yet been opened on a real phone, so treat offline use as untested until you have tried it once in flight mode.

## How to use it

1. **Draw:** drag a finger to draw a member. The app offers to straighten a rough line, fit a rough circle or arc, or square up a shape with straight sides. Ends snap to the grid and to nearby ends and members. Two fingers zoom and move the view. The strip under the drawing, **Hide controls**, puts the options away so the drawing gets more of the screen, on every screen of the app; tap it again to bring them back. After a solve the list that picks what the colours show stays, and for a mode its stepper, so the colour bar is never left unexplained. The app remembers the choice.
2. **Support:** pick a type, then tap a point on the structure. *Fixed (pin)* holds the point but lets it rotate. *Clamp* also stops rotation. *Roller* holds it vertically only, *Side roller* horizontally only.
3. **Load:** tap a point for a point load (kN) or a moment (kN·m). Choose *Surface*, then tap a member, for a load spread evenly along it (kN/m). Tap the same member again to flip a load that acts square to it.
4. **Solve:** shows the original shape in grey and the deformed shape in colour, the largest displacement, and the support reactions under **Details**. The list at the left of the result row picks what the colour shows: **Movement**, or a stress in each member's own axes (x along it, y across it): **von Mises**, **σxx** at the highest and lowest fibre of a section and its **axial** N/A and **bending** M/W parts, the **shear τxy** V/A, and the **principal stresses σ1** and **σ3**, all in MPa. **σyy**, **σzz**, **τyz** and **τzx** are in the list too; they are zero in a 2D frame, and picking one says why instead of showing an empty picture. Tap the deformed shape to read the value at that point. **Range** opens a row to choose the unit (mm or m for movement; MPa, kPa or Pa for stress) and the values at the two ends of the colour bar, to look closely at one part of the results. Type the two values and press **Apply**, or the Go key on the keyboard. Values beyond an end take that end's colour, and the legend marks the end with ≤ or ≥. **Full range** goes back to the whole spread. The unit also applies to the tap readout and **Details**, and is kept for the next visit.
5. **Modes:** shows the lowest natural frequencies, 20 of them until you pick another number, and each vibration mode moving over the original shape. The list beside **Parameters** in the row under the picture sets how many, from 1 to 30, and so does **Number of modes** in **Parameters**; the number is kept for the next visit. A large sketch gives fewer, and the app says so. The arrows step through the modes, **size** makes the movement larger or smaller, **Pause** holds it at full swing, and **All modes** lists frequency, period, peak and modal mass. The color bar runs from 0 to the peak: the largest movement of the shape once it is scaled to unit modal mass, in 1/√kg. Modal mass is 1/peak², given as a share of the total mass. It needs supports only if you want them: a sketch with no supports gives the modes of the structure floating free. Loads are ignored. A frequency marked ≈ could not be worked out exactly, and the app says why.

**Erase** removes one line, circle, support or load at each tap. To empty the whole sketch, tap **Clear all** on the Erase row, then tap again to confirm. **Undo** brings it back. The menu has the same button under **Start again**.

To remove many loads and supports at once, choose **Box** on the Erase row and drag a box round them, or press **On the selection** to take what sits on the points, members, spans, edges or faces picked with Select. Pick **Loads**, **Supports** or **Both**: the button then shows how many will go, such as **Remove 12 loads and 3 supports**, and nothing is removed until you press it. **Undo** in the message brings them back. This works the same on the 2D sketch, the plates, shells and solids, and the 3D floater. On the floater, a single tap in Erase and **Remove all** can now be taken back with **Undo** as well.

Undo, redo, three examples and the material settings are in the top bar and the menu.

**The status box** is the small box under the picture, on every screen but Photo. Its first line gives the time of the last run, the most memory the solver took and the speed of its arithmetic; they move while a run goes. Its second line is the mesh the next solve works on: shells, beams and solid cells, nodes and unknowns, there before the first solve and up to date with every change of the mesh, the parts, the supports or the sketch. Tap the box to hide it and give its room to the picture; the small button at the right end of **Hide controls** brings it back, and so does the switch in the menu. The app remembers the choice. The menu says what each figure covers.

## Start from a photo

**Photo**, beside **2D** and **3D** at the top left, turns a picture of an object, taken on the spot or from the library, into a 3D model or a 2D sketch. Press **Add photo**. A small trained network finds the object; the first photo downloads it with the library that runs it, about 20 MB, once. Where that network does not run, the app says so and looks for the outline by its colours alone, which can miss parts; **Try again** starts the network once more. If the wrong object is marked, go **Back** and tap yours. If a part is missing, press **Correct the outline**, then **Brush: add**, and paint it in with a finger; **Brush: erase** rubs out what does not belong to it. What is grey is left out of a full 3D object. Then tap what to build.

- **Flat part**, for a bracket or a plate, photographed straight on. Check the outline of straight sides and arcs and its holes by hand, and give one length you know. **3D model** then asks for the depth, which a photo cannot show, and gives a solid that you turn with a finger and whose sizes you can type: width, height and depth, or those of a side or a hole you tap. The straight parts take up a change; round corners and holes keep their size. The model is solid all through, so a hollow object comes out as a full block. **2D sketch** adds the outline to the sketch instead, as a closed frame of members along its edge, not a filled plate, without holes.
- **Full 3D object**, for a chair, a car or a cup, photographed from a corner and a little above. It opens on a page of its own, `full3d/`, and builds the whole shape on the device with [TripoSR](https://github.com/VAST-AI-Research/TripoSR), a trained network of about 490 MB that is downloaded once and kept; the page says so and asks first. **Build it the slow way** does the whole calculation on the processor and takes some minutes on a phone. If the phone closes the page meanwhile, **Build it the lighter way** is offered: the same calculation from the beginning in smaller parts, which needs less memory and goes on from the last finished part when it is cut short. The shape is rougher than a flat part: one photo cannot show how deep a thing is, and on objects of known size the depth was up to 30% off, more when seen straight from the front. So type one length you know, measure the depth, and set it. Sliders change the sizes, one part of the shape, or its upright position; **Mirror** copies the good side, **Round** makes a cup or a bottle truly round with a wall of a typed thickness, **Clean up** smooths and fills, and **Undo** takes any change back. **Save as STL** writes the shape in millimetres.

The last model of each kind is kept on the device under **My 3D model**, where **Open** goes on with it and **Remove** takes it off the device, with **Undo** for a few seconds. **Mesh**, there and on the open model, fills either kind with cells on the 3D screen, in its real size, as **Your own shape** does with an STL file: it stands on its lowest faces and is made of steel until you change that, and **Solve** and **Modes** work as on any shape there. **Photo** leads back to the model, which stays as it was. The picture stays on the device; the networks come from Hugging Face and jsDelivr, which see the device's address as any website does, and never the photo. On an iPhone the app on the Home Screen keeps its own files, so it may need the large download again even when Safari has it.

## The 3D floater

The app also holds a ready-made 3D model: a coarse beam model of the UMaine VolturnUS-S semi-submersible, the reference floater for the IEA 15 MW wind turbine. Tap **3D** at the top left, or open the link with `#floater` at its end. **2D** goes back to the sketch, which is kept as it was. Once another 3D example has been opened, **3D** leads back to the one seen last.

- **View:** drag with one finger to turn the model. Two fingers move and zoom it. **Beam model** shows the lines and joints that the calculation uses. **Section** cuts the model open with a plane across X, Y or Z. A slider moves the plane and **Flip** shows the other half; the minus and plus buttons move it 0.25 m. The section stays on in results and modes. There the cut edge moves with the deformed hull, while the dashed frame marks where the plane sits.
- **Support** and **Load:** pick a type, then tap a joint on the model. The supports are *Fixed (pin)*, *Clamp*, *Roller*, *Sideways hold* and *Water spring*. The loads are a force (MN), a moment (MN·m) and a line load along a member (kN/m), each along X, Y or Z, and the own weight of the structure.
- **Solve:** shows the original shape in grey and the deformed shape in colour. The list above the picture colours the hull by movement or by the stress in the member walls: von Mises, σxx along the member (from the axial force and bending), the shear τ round the wall (from shear force and twisting), and the principal stresses σ1 and σ3. σyy, σzz and τyz are zero in beam theory, so picking one shows a short note why. **Details** lists the member forces and stresses, the support reactions and how far the hull moved as a whole. **Bending only** takes out that whole movement, fitted over the columns and pontoons with each point counted by the length of hull it stands for. The struts are left out of that fit since Dec 13, 2026, so the figure no longer depends on how they are modelled. For the ready-made thrust case the largest bending of the columns and pontoons is now about 31 mm, where earlier versions showed 27.4 mm. **Range** sets the unit and the colour range the same way as in 2D.
- **Modes:** shows the lowest vibration modes of the hull structure hanging free in air, with no water around it: 20 until you pick another number, from 1 to 30, in the same way as in 2D. The six free motions of the whole hull are left out and do not count. The color scale runs to the same peak value as in 2D, and the list can be tapped to pick a mode.
- **Parameters:** three ready-made cases (rotor thrust while afloat, dry on keel blocks, and no supports or loads) and the values of the members. For the centre column, the outer columns, the pontoons and the struts you can set the wall thickness and the material: steel, aluminium or your own values. Columns and pontoons also take stiffeners along the wall (how many, and the area of each) and bulkheads across (how many, and how thick). The struts can work as beams, work as bars with pinned ends, or be left out. A list says which values are published and which are assumed.

The model is four columns, three pontoons and three struts, each a line of beam elements with bending, shear, axial and twisting stiffness. Inside a column, the ends of the pontoons and struts are tied to the column axis by rigid links. The outer shape comes from the published definition of the floater (NREL report TP-5000-76773). That report gives no plate thicknesses and no internal structure, so the 50 mm hull wall and the 25 mm strut wall are assumed values, and both can be changed in the app.

At the start the hull is empty inside, and the 50 mm wall stands for plates and stiffeners together. Stiffeners that you add count in the area and the bending stiffness of a member as if spread evenly round its wall, but not in its twisting or shear stiffness. Bulkheads add mass only. The inside is drawn as a sketch. **Example stiffeners and bulkheads** fills in a made-up layout: a 30 mm wall, 24 stiffeners of 200 cm² and 4 bulkheads of 24 mm in every column and pontoon. It was chosen so that the mass comes close to the published hull steel mass of 3,914 t. It is not the real layout of the floater, and its members bend about a sixth more easily and twist about 40% more easily than with the plain 50 mm wall. Switch on **Section** to look at it.

It shows how the hull works as a frame: which members carry a load, how the forces split between pontoons and struts, and how much the whole hull bends. It cannot show plate stresses, the local work of stiffeners and bulkheads, joint details, buckling of plates, wave loads, ballast or motions in waves, and the tilt on the water springs is rough.

## Plates, shells and solids

Eight more 3D examples are in the menu under **Plates, shells and solids (3D)**. The menu at the top right of every screen (2D sketch, Photo, 3D floater, and plates, shells and solids) lists all twelve examples; a 2D example picked from a 3D screen opens on the 2D sketch and replaces the sketch there, and **Undo** brings that sketch back. Each also opens from a link ending in `#plate`, `#panel`, `#roof`, `#tank`, `#box`, `#beam`, `#hole` or `#pipe`. **Erase** on this screen removes the load or the support of the named edge or face you tap, and **Clear all** on its row, tapped twice, removes every support and load and the own weight while the mesh, thickness and material stay. The message that follows has an **Undo**; **Back to the starting set-up** in the menu brings the textbook case back.

- **Plates and shells:** a square plate, a stiffened panel, a barrel roof under its own weight, a water tank, and a box girder.
- **Solids:** a solid cantilever, a plate with a hole pulled along its length, and a thick pipe with pressure inside.

Turn and zoom them as the floater. **Support** and **Load** work on named edges and faces: tap one, then choose how it is held or type the size of the load. **Parameters** sets the thickness and the material. **Solve** shows the deformed shape colored by movement or by stress, picked from a list: **von Mises**, the six components **σxx**, **σyy**, **σzz**, **τxy**, **τyz** and **τzx** in the x, y and z axes of the picture, or the largest and smallest **principal stresses σ1** and **σ3**. For a plate or shell the components are read on its top or outer face, its middle or its bottom or inner face, picked beside the list. A component that cannot arise, such as σzz in a flat plate in x-y (a thin plate carries no stress square to its faces), says why instead of showing an empty picture. **Details** lists the lowest and highest value of every component, and compares the result with the textbook answer where one exists. **Range** sets the unit and the colour range the same way as in 2D. **Modes** shows 10 vibration modes until you pick another number, from 1 to 30, in the same way as in 2D, with the same color bar peak and modal mass as in 2D and the floater. Every way the model can still move without bending is left out and does not count. A floating model that stands on water and mooring springs has six slow modes of the whole body first, its drifts, turns and tilts, and they do count, so ask for more there: the structure itself bends from about the seventh on. Fewer than are in hand show at once; for more the work is done again, and the list in hand stays until the longer one is ready. High modes bend in short waves and need a fine mesh: against theory the thirtieth mode of the square plate is 15 % too high on the normal mesh and 6 % on the finest, and the tenth 7 % and 3 %.

The plates and shells use a flat four-node element that bends, shears and stretches (MITC4). The solids use an eight-node brick with extra bending shapes, so one layer of bricks can bend. The meshes in the examples are the same as in FEM Sketch; a WebAssembly core solves them three to four times faster. All eight agree with textbook answers to within about 1 to 3%. The results are linear and elastic: no buckling, yielding, large sag or fatigue. Stresses are smoothed from the element centres, so a sharp peak at a corner or a built-in edge is rounded off. The Section button cuts these examples with a plane too, as in the floater: a cut solid shows its cut faces in the result colours, and a shell is opened so you can see inside.

## What the 2D model assumes

- Every line, arc and circle is a beam that can stretch and bend (a 2D frame). Curves are made of short straight pieces. Pieces are joined rigidly wherever they touch or cross.
- One material and one cross-section for all members. The default is steel, E = 210 GPa, with a section like an IPE 200 (A = 28.5 cm², I = 1943 cm⁴). The menu has a few other presets and takes your own values. Density is 7850 kg/m³ for steel and is used only by Modes.
- Lengths in metres, loads in kN, kN/m and kN·m, displacements in mm.
- Small displacements and elastic material. Shear deformation, buckling and self-weight are not included.
- The deformed shape is drawn enlarged so it can be seen. The scale is shown and can be changed.
- Vibration modes count only the members' own mass (density times area), spread along each member. They move in the plane of the sketch only. Slender-beam theory is used, with no shear deformation or rotary inertia, so short, deep members and the higher modes come out too high; the list marks such modes with * (likely more than 3 % too high) or ** (more than 20 %). A mode has no size of its own: the drawn swing is for looking at its shape, and the peak on the color bar belongs to unit modal mass and is not a deflection.

It is a sketching and learning tool. Check anything that matters with your usual design software.
