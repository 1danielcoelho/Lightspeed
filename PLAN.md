# Lightspeed: development plan

A first-person walk around a tiny low-poly village where you choose the speed of light. It's a static page on GitHub Pages: three.js, one canvas, a small HUD.

## 1. The core idea

What a camera sees at an instant is fully determined by three things: where it is, its velocity, and the set of events whose light is reaching it right now (its past light cone). Acceleration history doesn't matter, so this is exact for a player who starts, stops and turns freely.

For every vertex, the vertex shader does this:

1. **Find when the light left.** Solve `|X(t) - camera| = c * (now - t)` for the emission time `t`, where `X(t)` is the vertex's path through the village. For static objects the answer is trivial.
2. **Boost into the camera's frame.** Apply a Lorentz transform with the player's velocity to that event.
3. **Project as usual.** The result is an ordinary 3D position, so the normal projection matrix, depth buffer and clipping all still work.

The mapping isn't affine (straight edges become curves), so no matrix can express it. But it is a cheap function per vertex. The price is that meshes must be subdivided finely enough for the curves to look smooth.

The fragment shader then handles colour and brightness from a single number per pixel, the Doppler factor `D`.

**Alternative considered:** render a cubemap and warp it in screen space. It needs no subdivision, but costs up to six scene renders, blurs whatever gets magnified, and still needs the vertex work for moving objects.

## 2. Effects

| Effect | What you see | Implementation |
|---|---|---|
| Length contraction | Things squash along the direction of relative motion | Vertex shader |
| Light travel delay | You see distant or moving things as they were in the past | Vertex shader, emission-time solve |
| Aberration | While running, the view crowds forward and things behind you swing into view | Comes from the two above |
| Terrell-Penrose rotation | Fast objects look rotated and sheared rather than squashed | Comes from the two above |
| Doppler shift | Blue ahead, red behind | Fragment shader, lookup texture |
| Beaming (searchlight) | Bright ahead, dark behind | Fragment shader, power of `D` |
| Time dilation | Moving clocks run slow, including yours | CPU clocks and animation phase |
| Relativity of simultaneity | Clocks in different places disagree | Part of the boost. Clock faces make it visible |

### Toggles

Aberration and Terrell rotation are not separate mechanisms. Both are what length contraction and light delay look like together, for your motion and for an object's motion respectively. So there are five switches:

- Length contraction
- Light travel delay
- Doppler shift
- Beaming
- Time dilation

This makes a good demo. Contraction alone gives the textbook squashed village. Adding light delay turns it into the stretched, rotated view you would really see. A "true view" button turns everything on.

With some switches off, the image is a teaching aid rather than something physically possible.

### Geometry with switches off

- **Light delay off:** use the event that is simultaneous with "now" in the camera's frame, instead of the light-cone event, then boost it.
- **Contraction off:** skip the shortening along the motion, keep the delay.
- **Both off:** the ordinary three.js view.

Colour always uses the true light-cone direction, so the colour switches don't depend on the geometry ones.

### Doppler colour: precomputed spectral rendering

RGB can't be shifted, because it says nothing about the light outside the visible range. So nothing in the scene has an RGB colour. There are about 15 materials, and each has a full reflectance curve from ultraviolet to infrared.

What a surface sends out is a sum of three parts, each with a known spectrum:

- reflected sunlight
- reflected sky light
- its own heat glow at about 300 K

For each part, material and Doppler factor `D`, we shift the whole spectrum, integrate it against the eye's response curves and store the resulting colour. That gives one small texture: materials down, `D` across. It's computed once at startup, and each pixel then needs only a few texture reads. Lighting and blends between materials stay exact because light adds linearly.

So this is true spectral rendering, limited only by how good the input curves are. Sources to use: USGS and ECOSTRESS measured reflectances, and the ASTM G173 solar spectrum. Paints may need approximated curves.

Things this should show that an RGB shift can't:

- **Grass and trees light up when you run at them.** Leaves reflect far more near-infrared than green light.
- **Things behind you go properly dark.** They shift in from the ultraviolet, where the ozone layer has already removed most sunlight.
- **Heat becomes visible.** At `D` = 20, a surface at 300 K looks like one at 6000 K.

### Beaming

Total brightness scales as `D^4`. Straight ahead that is about 9x at 0.5c, 80x at 0.8c, 360x at 0.9c and 160,000x at 0.995c, with the inverse behind you. This needs tone mapping, done at the end of the same shader to avoid an extra pass, plus an exposure control so the view stays readable.

The two colour switches split the effect cleanly: Doppler alone shifts the spectrum but keeps its total power, and beaming alone applies the `D^4`.

### Clocks

The clock you *see* doesn't simply run slow. Run towards a tower and its hands speed up by the Doppler factor, because you meet its light early. Run away and they crawl. Three things separate that from time dilation:

- **Your own watch** on the HUD, next to the village time. Run a lap and come back: your watch is behind.
- **A clock on the carousel rim** next to a fixed one. It falls further behind every lap, even while you stand still.
- **Identical towers at different distances.** With slow light, the far ones visibly show an earlier time.

All clocks start at your local time and run at normal speed, so you know what a second should look like.

### Moving objects

All motion is an explicit function of time, so the shader can evaluate any past position without storing history:

- **Straight lines** (tram): closed-form solution.
- **Circles and rotation** (windmill, carousel, villagers): numerical solve. Plain Newton iteration diverges for fast rotation. Five bisection steps and four of the Illinois method stay within 4 mm on the real meshes at c = 1 m/s.

### Approximations we accept

- Lighting is a fixed sun. Static shadows are baked into a depth map once at startup and looked up by a surface's position in the village, so distortion can't detach them.
- Moving things cast a shadow on the ground only, as if sunlight arrived instantly. They don't shade each other or the houses.
- Rotating objects follow their village-frame paths and aren't contracted, since a rigid spinning body isn't well defined in relativity.
- Gravity is a plain downward acceleration. Sound is ordinary.

## 3. Scene

A village square about 60 m across, with each piece there to show something:

- **Houses with regular windows and a tiled ground:** straight lines and grids make distortion obvious.
- **Eight clock towers:** delay, dilation and simultaneity.
- **Two trams running straight through, between two tunnels:** contraction and Terrell rotation while you stand still.
- **A windmill and a carousel:** bent spokes from light delay.
- **A few blocky villagers** walking loops, plus trees and lamp posts.
- **Hills with pines** beyond the player's reach, for a horizon.
- **Sky** drawn per pixel, so it gets aberration, Doppler and beaming with no mesh.

Budget: under about 150k triangles. Buildings get edges of at most 0.5 m, towers and villagers 0.25 m. The flat ground has no mesh: it's computed per pixel together with the sky, which is exact at any speed. three.js frustum culling is switched off, because it would use the undistorted positions.

## 4. Movement and controls

- **Desktop:** WASD, drag to look, Space to jump, Shift to sprint. The cursor is never captured, so the sliders stay usable while moving.
- **Mobile:** left thumb joystick (push to the edge to sprint), right thumb look, jump button.
- **Never reaching c:** the game sets a target `w`, and the real speed is `w / sqrt(1 + w²/c²)`. Walk is `w` = 3 m/s and sprint is 10 m/s. The same rule applies to falling and to every moving object.
- **Smooth acceleration:** the image depends on velocity, so instant starts would make it snap.
- **Collision:** player box against axis-aligned boxes, in the village frame. Villagers and trams aren't solid.

| Speed of light | Sprint speed |
|---|---|
| 30 m/s | 0.32c |
| 10 m/s | 0.71c |
| 5 m/s | 0.89c |
| 3 m/s | 0.96c |
| 1 m/s | 0.995c |

The slider is roughly logarithmic, from 1 m/s (walking 0.95c, sprinting 0.995c) up to the real value. It never reaches 0: nothing could move and no light would ever arrive.

**HUD:** current speed in m/s and as a percentage of c, speed of light, gamma, your clock against the village clock, and one line of instructions.

**Options:** speed of light, field of view, the five switches, exposure, mouse sensitivity, crosshair, sound.

**Crosshair:** a small fixed dot, on by default, as a visual anchor against motion sickness.

**Sound:** short synthesised noise bursts for steps, jump and landing. No audio files.

## 5. Checking that it's right

The demo moves vertices. The reference works the opposite way round, so the two can't share the same mistake:

1. **Reference ray tracer** (Node, offline, slow). For each pixel, take the view ray in the camera's frame, transform it into the village frame, and follow it back in time until it hits something. Moving objects are tested in their own rest frame, where they are ordinary boxes and spheres. No vertices, no subdivision, no emission-time solver, and colour is integrated over the full spectrum per pixel. This is the definition of what a camera records.
2. **Image comparison.** A script renders the same viewpoint in the real page and in the ray tracer, then reports the difference per pixel. Several poses and speeds, standing and running, with the tram passing. What should remain is thin differences along edges, shrinking as the mesh gets finer.
3. **Known results from the literature,** in case both renderers share a wrong assumption:
   - a sphere always has a circular outline, at any speed
   - angles follow the aberration formula, and `D` the Doppler formula
   - a 300 K black body seen at `D` stays a black body at `D` x 300 K
   - a cube passing at right angles looks rotated by `asin(v/c)`
   - a round trip leaves your watch behind by exactly gamma
   - at `D` = 1 the image matches the ordinary renderer
4. **Side by side** with published relativistic renders and MIT's OpenRelativity, by eye only.

The unit tests run on every deploy. The image comparison (`npm run compare`) runs locally, since it needs a GPU. Instead of colours it compares which point of which object each pixel sees, so errors come out in pixels.

Results at 400 x 225: every case up to 0.89c, standing or moving, is within half a pixel for 99 % of the image. At 0.995c looking forward most of the image is exact, with small errors at the sides. At 0.995c looking backward the shapes agree but about a third of the image is off by over a pixel, because flat triangles stand in for strongly magnified curves.

Not covered: shadows of moving things, and moving objects with contraction switched off.

This checks the physics of the image. The accuracy of the colours still depends on the material curves, and the accepted approximations above are outside its scope.

## 6. Tech and hosting

- Plain ES modules with no build step. three.js is pinned and stored in the repo.
- `WebGLRenderer` with one shared custom shader. No post-processing passes.
- Pixel ratio capped on mobile.
- Hosted like uassets: this repo's own GitHub Action publishes every push to `main` at `1danielcoelho.github.io/Lightspeed/`. The blog repo isn't involved, apart from a post linking to the page.

```
index.html         page, HUD and menu
vendor/            three.js
src/
  main.js          input and main loop
  player.js        movement and collision
  village.js       materials and geometry
  mesh.js          subdivided mesh builder
  movers.js        everything that moves
  view.js          three.js setup, shadow bake, drawing
  shader.js        vertex and fragment code
  ui.js            HUD and options
  spectrum.js      (phase 3) material spectra and lookup texture
  audio.js         (phase 5)
test/              Node tests
  reference/       reference ray tracer and image comparison
```

## 7. Phases

Each phase ends with something that runs.

1. **Walkable village.** Built and published. Page, scene, desktop controls, collisions, HUD, crosshair, deploy workflow, landscape, shadows, and the moving objects from phase 4 without relativity.
2. **Static distortion.** Built. Boost in the vertex shader, contraction and delay switches, sky aberration, reference ray tracer. *Done when:* the page matches the reference at 0.5c, 0.9c and 0.995c, and edges look smooth.
3. **Colour.** Material spectra, lookup texture, beaming, tone mapping, exposure. *Done when:* colours match the reference's full spectral integration and the view stays readable at 0.9c.
4. **Relativistic motion.** Built together with phase 2, since the light delay switch needs it. Light delay and contraction for everything that moves, moving clocks, time dilation, your own watch. *Done when:* they match the reference and nothing jitters near c.
5. **Mobile and polish.** Touch controls, sound, performance pass on a real phone.
6. **Blog post,** with screenshots of the finished thing.

Phase 2 comes early because it carries the most risk.

## 8. Risks

| Risk | Mitigation |
|---|---|
| Visible kinks or cracks near the camera | Finer mesh there, walls extended below ground |
| Solver precision on mobile GPUs | `highp` floats, camera-relative coordinates and times |
| Extreme brightness range near c | Exposure control, optional reduced beaming strength |
| Motion sickness | Smooth acceleration, no head bob, FOV setting |
| Fullscreen gaps on phones | Touch controls that don't need it |
