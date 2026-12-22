# Ivan Kuper – Portfolio

My personal portfolio site. The main page is a small 3D snowboarding run: scroll (or swipe) to ride down the
mountain, steer with the arrow keys to catch stars, and stop at a checkpoint for each project. With "reduce motion" turned on, the page stays still and shows the same content.

**Live:** https://ivankuper.github.io

![Portfolio start screen](assets/img/og.jpg)

## Pages
- `index.html` + `snow/` – the 3D run (three.js from a CDN, plain JavaScript and CSS, no build step).
  Without WebGL, or if three.js cannot load, the same content shows as normal cards.
- `classic.html` – my earlier one-page portfolio (HTML, CSS, Bootstrap).
- `cases/` – one case-study page per main project (BiziK, StoRM, Greece, TV show search, the games) and one about AI features.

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
and the 3D ride itself. The same tests run on every pull request.

```
npm ci
npx playwright install chromium
npm run test:e2e
```
