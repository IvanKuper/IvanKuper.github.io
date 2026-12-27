# Ivan Kuper – Portfolio

My personal portfolio site. The main page is a small 3D snowboarding game on a mountain. The ride takes one day:
sunrise in apricot and blue at the top, a crisp morning, a white noon under a deep sky, a honey afternoon, golden hour,
a rose sunset, the blue hour, and a navy night with amber lamps at the lodge. There are two ways to ride it:

- **Tour** – scroll (or swipe) and the rider carries you down past a checkpoint for each project. Nothing to learn.
  At every stop he waits in his own way: he waves at the top, looks back over his shoulder, brushes the snow off,
  sits down with the board across the slope, sets his goggles right, and throws both arms up at the lodge.
- **Free ride** – steer with the arrow keys or WASD, a thumb on a phone, or a gamepad: ramps, rails, tricks with a
  combo score, stars, flag gates, and a personal best kept in the browser. Carves linked from edge to edge pay and
  carry a combo toward the next ramp, a trick is named over the rider while it is still being turned, a landing with
  the board level is worth half as much again, and a combo grows by variety. A fall costs nothing but the combo.

On the way down there are three moments to remember: first light at the top (the sun low in the valley, balloons drifting
over it), one big ramp at golden hour where the rider hangs against the sky, and the lamps of the lower run coming on
one after another as the evening begins.

Email, resume, GitHub and LinkedIn stay in the top bar in both modes, and the "Projects" menu lists every section.
With "reduce motion" turned on, the page stays still and shows the same content.

**Live:** https://ivankuper.github.io

![Portfolio start screen](assets/img/og.jpg)

## Pages
- `index.html` + `snow/` – the 3D run (three.js from a CDN, pinned to one version and to the hash of its files; plain
  JavaScript modules and CSS, no build step).
  Without WebGL, or if three.js cannot load, the same content shows as normal cards.
- `classic.html` – my earlier one-page portfolio (HTML, CSS, Bootstrap).
- `cases/` – one case-study page per main project (BiziK, StoRM, Greece, TV show search, the games) and one about AI features.

## How the 3D run is put together
`snow/app.js` is the page itself (rail, menu, progress bar) and works without 3D. It loads `snow/game.js`, which builds the
scene from small modules:

| File | What it does |
| --- | --- |
| `core.js` | the line of the run, the shape of the mountain (the piste, the bank beside it, the drifts), the colours of each hour, shared shader pieces |
| `terrain.js` | the snow. Under the run: corduroy, the seams of the grooming machine, the tracks and piles a day of riding leaves, wind ridges and lumps in the deep snow, each ridge with its own small shadow, sparkle. The mountains: ribs, gullies that keep their snow, layered rock. The small relief is drawn once by the graphics card into three pictures that repeat without a seam |
| `sky.js` | sky, clouds, stars, aurora, sun and moon, light from the sky on every surface |
| `scenery.js`, `props.js`, `life.js` | firs with a pillow of snow on every bough (three weights of the same tree: fine beside the rider, plain further on), boulders, cabins and the lodge; gates, project boards, ramps, rails, stars, lamps; chairlift, riders, deer, birds, smoke |
| `rider.js` | the snowboarder: clothes are soft tubes rebuilt on every frame around a small skeleton, hips and hands hang on springs; eight ways of waiting at a stop |
| `ride.js`, `play.js` | how the rider moves in Tour and in Free ride; carves, landings, score, combo, personal best, touch and gamepad |
| `fx.js`, `post.js` | snow spray and the carved track; soft shadows, fog, light shafts, depth of field, motion blur, bloom, film tone |
| `sound.js` | music and effects made in code, off until asked for |

The picture has five quality tiers. The page starts high on a computer and two steps lower on a phone, steps down by
itself when frames get slow, and remembers that for the next visit. For a look at one tier add `?tier=0` … `?tier=4` to
the address; `?debug` prints shader errors to the console.

## Built with
HTML, CSS, JavaScript, three.js. Fonts (Bricolage Grotesque, Inter) are served from the repo.

A GitHub Actions workflow (`keep-demos-awake.yml`) pings the free Render demos during working hours so they open fast.

## Run locally
Serve the folder with any static server (the page uses JavaScript modules), for example:

```
python -m http.server 5173
```

then open http://localhost:5173.

## Tests
Playwright opens the real pages in Chromium: links, form, menu, keyboard use, automatic accessibility checks (axe)
and the 3D ride itself, also at the sizes a phone browser really shows with its own bars (390x664, 375x553).
The same tests run on every pull request.

```
npm ci
npx playwright install chromium
npm run test:e2e
```
