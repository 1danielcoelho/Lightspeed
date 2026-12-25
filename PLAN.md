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

RGB can't be shifted, because it says nothing about the light outside the visible range. So nothing in the scene has an RGB colour. Every material has a full reflectance curve from ultraviolet to infrared.

What a surface sends out is a sum of three parts, each with a known spectrum:

- reflected sunlight
- reflected sky light
- its own heat glow at about 300 K

For each part, material and Doppler factor `D`, we shift the whole spectrum, integrate it against the eye's response curves and store the resulting colour. That gives one small texture: materials down, `D` across. It's computed once at startup, and each pixel then needs only a few texture reads. Lighting and blends between materials stay exact because light adds linearly.

So this is true spectral rendering, limited only by how good the input curves are:

- **Reflectances** are measured ones from the USGS spectral library, version 7. Skin and glass are drawn by hand.
- **Sunlight and sky light** on the ground are the ASTM G173 reference spectra.
- **The sky** itself is that sunlight scattered by air and haze, plus a faint heat glow.

`tools/make-spectra.py` turns the downloads into `src/spectra-data.js` and lists the exact sources.

Things this shows that an RGB shift can't:

- **Grass and trees light up when you run at them.** Leaves reflect far more near-infrared than green light.
- **Things behind you go properly dark.** They shift in from the ultraviolet, where the ozone layer has already removed most sunlight.
- **Coloured rings ahead of you from about 0.75c.** Water vapour in the air removes bands of infrared sunlight. At speed those gaps move through the visible range, one after the other. With the sunlight from above the atmosphere the rings disappear and only blue is left.
- **Heat becomes visible.** At `D` = 20, a surface at 300 K looks like one at 6000 K.

### Beaming

Total brightness scales as `D^4`. Straight ahead that is about 9x at 0.5c, 80x at 0.8c, 360x at 0.9c and 160,000x at 0.995c, with the inverse behind you. No screen can show that range, and that is part of the effect: running makes the view ahead blindingly bright and leaves black behind you. Nothing compensates for it. Tone mapping at the end of the shader only makes bright colours fade to white instead of clipping. A brightness slider works like a camera's exposure setting, for looking into the darkness behind you.

The two colour switches split the effect cleanly: Doppler alone shifts the spectrum but keeps its total power, and beaming alone applies the `D^4`.

### Clocks

The clock you *see* doesn't simply run slow. Run towards a tower and its hands speed up by the Doppler factor, because you meet its light early. Run away and they crawl. Time dilation itself shows up here:

- **A clock on the carousel rim** next to a fixed one. It falls further behind every lap, even while you stand still.
- **Identical towers at different distances.** With slow light, the far ones visibly show an earlier time.

The clocks are not ordinary ones, because a real second hand is too slow to compare rates by eye. The long red hand goes around once per second, and the short black one makes one mark per turn of the red hand.

The hands are solid and unbreakable, so they can't outrun light. A regulator holds the red hand at one turn per second for as long as the motor can keep up. The motor has a fixed strength: it can give the tip twice the momentum it normally needs, as `gamma * v`. Near light speed more momentum hardly adds speed, so with slow light the hand falls behind, and its tip creeps towards c without reaching it (0.998c on the central tower at c = 1 m/s). The clock then fails as a clock. Time does not slow down.

Each clock fails at its own point, because a longer hand has a faster tip: below c = 10.3 m/s for the central tower, 7.4 m/s for the other towers, and 3.8 m/s for the trams and the carousel. So clocks of different sizes disagree at low c even when nothing moves. Comparing them shows time dilation alone only above 10.3 m/s, or between clocks of the same size.

The hands also get narrower towards the tip, by length contraction across their width. Unlike a whole spinning wheel, a thin hand is free to do that. Real materials would bend and break long before any of this.

With slow light the red hand bends, because the light from its different parts left at different times. The hands have no geometry of their own. Each pixel of a dial works out where the hands were when its light left, which for a flat hand on the dial gives the exact picture, including the hand's own Doppler shift and beaming.

On a tram the dial is in sync for its passengers, so seen from the village its front lags behind its back by `v L / c²` over a length `L`. That is the relativity of simultaneity.

### Moving objects

All motion is an explicit function of time, so the shader can evaluate any past position without storing history:

- **Straight lines** (tram): closed-form solution.
- **Circles and rotation** (windmill, carousel, villagers): numerical solve. Plain Newton iteration diverges for fast rotation. Five bisection steps and four of the Illinois method stay within 4 mm on the real meshes at c = 1 m/s.

The windmill's sails are made of thin slats, each fixed to the spar at one point and otherwise free to get shorter. That has an exact solution: each small piece of a slat has its normal length in the frame it is momentarily at rest in. Added up, this gives an elliptic integral, and the shader uses its inverse. At c = 1 m/s the 1.2 m slats at the tips shrink to 0.34 m. The spars keep their length, because they move at right angles to it.

### Turning solids

A turning disc is Ehrenfest's paradox: its rim moves along itself and should get shorter, but the radius shouldn't. In a solid piece both can't happen, so the rim acts like a tightening hoop. How far it gets depends on what resists it, which is why there are two wheels in the village:

- **The one on spokes** shrinks to 78 % at c = 1 m/s. Nothing but thin spokes stop its rim, and with no resistance at all it would be 73 %.
- **The solid disc** shrinks to 84 %. All of its inside has to be squeezed as well.

All solids here are infinitely rigid: every small piece tries to keep its normal lengths in the frame it is momentarily at rest in, and where they can't all have that, the solid takes the shape with the least strain (the squared distance from being unstrained, added up over its volume). At low speeds this makes the disc shrink by (v/c)²/8, which is what Eddington found in 1922.

**This is an idealisation that relativity itself rules out.** In such a material a push would travel faster than light. In the stiffest one possible, where sound travels at c, the centrifugal force can't be ignored, and according to Hill (1946) it just cancels the shrinking. Any real disc would expand and break long before. So the shapes show the effect of length contraction alone, and nobody could ever see them.

`tools/solve-shape.mjs` finds that shape with Newton's method, as a polynomial in the position within the solid. `tools/make-shapes.mjs` does so for each solid at nine speeds and writes `src/shapes-data.js`. The page interpolates between them for the current speed of light, and the shader evaluates the polynomial for each vertex. Nothing is tuned: the only input is the solid's geometry.

What has to be said besides "rigid" is what holds a solid in place. Left completely free, a disc would avoid most of its strain by buckling into a saddle, and the cube by leaning to one side. So:

- discs stay flat, as if between guides
- the cube keeps its symmetry and turns about its diagonal, and the rim on spokes stays round (between them it would bulge by up to 6 mm)
- the carousel's pillar and poles hold its platform and roof at their heights
- horses and their clock are fixed to their poles, but can otherwise change shape freely

At c = 1 m/s the carousel's platform shrinks from 3 m to 2.59 m, with its rim at 0.76c. The cube turns more slowly and mostly bends: its corners move in by 4 %.

### Approximations we accept

- Lighting is a fixed sun. Static shadows are baked into a depth map once at startup and looked up by a surface's position in the village, so distortion can't detach them.
- Moving things cast a shadow on the ground only, as if sunlight arrived instantly. They don't shade each other or the houses.
- The villagers aren't contracted by their own walking, which would be 6 % at most.
- Moving things are lit as if they were at rest.
- Sky light counts double, to stand in for light bouncing between surfaces.
- A bounce reverses the ball's speed instantly. A real one would squash for a moment.
- The sun's disc is drawn about 1000 times too dim, since a screen can't show it anyway.
- Gravity is a plain downward acceleration.

## 3. Scene

A village square about 60 m across, with each piece there to show something:

- **Houses with regular windows and a tiled ground:** straight lines and grids make distortion obvious.
- **Eight clock towers:** delay, dilation and simultaneity.
- **Two trams running straight through, between two tunnels:** contraction and Terrell rotation while you stand still.
- **A windmill and a carousel:** bent spokes from light delay.
- **A wheel on spokes next to a solid disc:** what contraction does to things that turn.
- **A cube turning on its corner and a bouncing striped ball** in the square: simple shapes that are easy to compare with textbook pictures. A sphere should always have a round outline. When the ball bounces, you see its nearest part turn around first, so for a moment it seems to turn inside out.
- **A few blocky villagers** walking loops, plus trees and lamp posts.
- **Hills with pines** beyond the player's reach, for a horizon.
- **Sky** drawn per pixel, so it gets aberration, Doppler and beaming with no mesh.

Phones get edges of at most 0.5 m on buildings and 0.25 m on towers and villagers. Desktops get half that, about 620k triangles. The flat ground has no mesh: it's computed per pixel together with the sky, which is exact at any speed. three.js frustum culling is switched off, because it would use the undistorted positions.

## 4. Movement and controls

- **Desktop:** WASD, drag to look, Space to jump, Shift to sprint. The cursor is never captured, so the sliders stay usable while moving.
- **Mobile:** fixed joystick in the left corner (push further out to sprint), which only reacts to touches that start on it. Any other touch looks around. Jump button. They appear at the first touch.
- **Never reaching c:** the game sets a target `w`, and the real speed is `w / sqrt(1 + w²/c²)`. Walk is `w` = 3 m/s and sprint is 10 m/s. The same rule applies to falling and to every moving object.
- **Smooth acceleration:** the image depends on velocity, so instant starts would make it snap. Running speeds up evenly in rapidity, the eyes follow the feet through a spring when jumping and landing, and below c = 8 m/s jumps get lower but take as long.
- **Collision:** player box against axis-aligned boxes, in the village frame. Villagers and trams aren't solid.

| Speed of light | Sprint speed |
|---|---|
| 30 m/s | 0.32c |
| 10 m/s | 0.71c |
| 5 m/s | 0.89c |
| 3 m/s | 0.96c |
| 1 m/s | 0.995c |

The slider is roughly logarithmic, from 1 m/s (walking 0.95c, sprinting 0.995c) up to the real value. It never reaches 0: nothing could move and no light would ever arrive.

**HUD:** current speed in m/s and as a fraction of c, gamma, the light speed slider, and one line of instructions. Everything else is in the collapsible options. Next to those, "What is this?" links to the blog post. The trams show their own speed on their sides.

On phones the panel fills the width, and touching the village closes the options, since they cover the controls.

**Options:** field of view, the five switches, brightness, mouse sensitivity, crosshair, sound.

**Crosshair:** a small fixed dot, on by default, as a visual anchor against motion sickness.

**Sound:** everything is synthesised, with no audio files: your own steps and jumps, other people's steps, the ball, the trams and some wind. Volume drops quickly with distance.

Real sound is far slower than light, but with light at 5 m/s that can't be kept up: nothing may arrive before the light does. So sound here travels *with* the light. You hear a bounce exactly when you see it, people you run towards seem to step faster, and the rumble of a passing tram shifts by the Doppler factor.

## 5. Checking that it's right

The demo moves vertices. The reference works the opposite way round, so the two can't share the same mistake:

1. **Reference ray tracer** (Node, offline, slow). For each pixel, take the view ray in the camera's frame, transform it into the village frame, and follow it back in time until it hits something. Moving objects are tested in their own rest frame, where they are ordinary boxes and spheres. No vertices, no subdivision, no emission-time solver. This is the definition of what a camera records.
2. **Image comparison.** A script renders the same viewpoint in the real page and in the ray tracer, then reports the difference per pixel. Several poses and speeds, standing and running, with the tram passing. Turning solids get their contracted shape from the same table in both, so that table has its own checks below. What should remain is thin differences along edges, shrinking as the mesh gets finer.
3. **Known results from the literature,** in case both renderers share a wrong assumption:
   - a sphere always has a circular outline, at any speed
   - angles follow the aberration formula, and `D` the Doppler formula
   - a 300 K black body seen at `D` stays a black body at `D` x 300 K
   - a cube passing at right angles looks rotated by `asin(v/c)`
   - village time runs ahead of the player's by exactly gamma
   - both wheels satisfy their force balance, solved separately by a different method, and at low speeds the disc matches Eddington's result
   - a thin pole on the carousel gets narrower by gamma
   - at `D` = 1 the image matches the ordinary renderer
4. **Side by side** with published relativistic renders and MIT's OpenRelativity, by eye only.

The unit tests run on every deploy. The image comparison (`npm run compare`) runs locally, since it needs a GPU. It compares which point of which object each pixel sees, so errors come out in pixels, and the Doppler factor there. Colour follows from those two through the lookup texture, which the unit tests compare with a full integration over the spectrum.

Results at 400 x 225, with the desktop mesh: at most 0.85 % of the image is off by more than a pixel in any case, and that worst case is looking backward at 0.995c. The Doppler factor is within 0.21 % for 99 % of the pixels in every case.

That worst case also shows that the remaining error is the mesh and not the physics, because it vanishes as the mesh gets finer:

| Mesh | Typical error | Off by over a pixel |
|---|---|---|
| 1x (phones) | 0.53 px | 30 % |
| 2x (desktop) | 0.12 px | 0.85 % |
| 3x | 0.05 px | 0.39 % |

Not covered: shadows of moving things, and moving objects with contraction switched off.

This checks the physics of the image. The accuracy of the colours still depends on the material curves, and the accepted approximations above are outside its scope.

## 6. Tech and hosting

- Plain ES modules with no build step. three.js is pinned and stored in the repo.
- `WebGLRenderer` with one shared custom shader. No post-processing passes.
- Pixel ratio of at most 2. It drops further, to no less than 1, if the frame rate is below 45 and dropping it helps. Phones also get a coarser mesh and a smaller shadow map.
- Hosted like uassets: this repo's own GitHub Action publishes every push to `main` at `1danielcoelho.github.io/Lightspeed/`. The blog repo isn't involved, apart from a post linking to the page.

```
index.html         page, HUD and menu
vendor/            three.js
src/
  main.js          input and main loop
  format.js        how speeds are written
  player.js        movement and collision
  village.js       materials and geometry
  mesh.js          subdivided mesh builder
  movers.js        everything that moves
  view.js          three.js setup, shadow bake, drawing
  shader.js        vertex and fragment code
  ui.js            HUD and options
  spectrum.js      what every material looks like at every Doppler shift
  spectra-data.js  measured spectra, generated
  shapes.js        how turning solids contract
  shapes-data.js   the shapes they take, generated
  input.js         keys, mouse and touch
  ambience.js      what can be heard, when, and from where
  audio.js         makes the sounds
  resolution.js    fewer pixels when the frame rate is poor
tools/             make spectra-data.js and shapes-data.js
test/              Node tests
  reference/       reference ray tracer and image comparison
```

## 7. Phases

Each phase ends with something that runs.

1. **Walkable village.** Built and published. Page, scene, desktop controls, collisions, HUD, crosshair, deploy workflow, landscape, shadows, and the moving objects from phase 4 without relativity.
2. **Static distortion.** Built. Boost in the vertex shader, contraction and delay switches, sky aberration, reference ray tracer. *Done when:* the page matches the reference at 0.5c, 0.9c and 0.995c, and edges look smooth.
3. **Colour.** Built. Material spectra, lookup texture, beaming, tone mapping. *Done when:* the lookup matches a full integration over the spectrum.
4. **Relativistic motion.** Built together with phase 2, since the light delay switch needs it. Light delay and contraction for everything that moves, moving clocks, time dilation. *Done when:* they match the reference and nothing jitters near c.
5. **Mobile and polish.** Built, and tried on a real phone. Touch controls, sound, performance pass on a real phone.
6. **Blog post,** with screenshots of the finished thing.

Phase 2 comes early because it carries the most risk.

## 8. Risks

| Risk | Mitigation |
|---|---|
| Visible kinks or cracks near the camera | Finer mesh there, walls extended below ground |
| Solver precision on mobile GPUs | `highp` floats, camera-relative coordinates and times |
| Extreme brightness range near c | Tone mapping, brightness slider |
| Motion sickness | Smooth acceleration, no head bob, FOV setting |
| Fullscreen gaps on phones | Touch controls that don't need it |
