# Lightspeed

Walk around a small village where you choose the speed of light. See [PLAN.md](PLAN.md) for the physics and the roadmap.

- Run: `npm start`, then open <http://localhost:8000>. There is no build step and nothing to install.
- Test: `npm test`
- Check the picture against a reference ray tracer: `npm run compare` (needs Chrome and a GPU)
- Deploy: push to `main`. The workflow publishes to <https://1danielcoelho.github.io/Lightspeed/>.

`src/spectra-data.js` is generated from public measurements by `tools/make-spectra.py`, which lists the sources.

`src/shapes-data.js` holds the shapes that turning solids take. After changing the carousel, the cube or the wheels, or how fast they turn, run `node tools/make-shapes.mjs`.

MIT licensed, see [LICENSE](LICENSE).

`vendor/three.min.js` is three.js 0.188.0 ([its license](vendor/three.LICENSE.txt)), made from the npm package with
`bun build build/three.module.js --minify --outfile three.min.js`.
