# Icons

The app and the website share one set of icons. Each one is drawn in Figma,
exported as an SVG, and rendered into every size by `npm run icons`.

The icons live in `apps/website/public/` and are served from the site root
(`/favicon.v7.svg`). The app runs at `/app/` on the same origin, so its page
and its web app manifest link to the same root files; it has no copies of
its own. The app's service worker doesn't precache them, which is fine: the
operating system keeps the installed app's icon, and browsers cache favicons.

## Sources

The sources live in `packages/brand/icons/`:

| Source              | Produces                                          | Used for                                         |
|---------------------|---------------------------------------------------|--------------------------------------------------|
| `favicon.svg`       | `favicon.vN.svg`, `favicon.vN.ico` (16–64 px)     | Browser tabs and bookmarks                       |
| `app-icon.svg`      | `apple-touch-icon-180x180.vN.png`, `pwa-64x64.vN.png`, `pwa-192x192.vN.png`, `pwa-512x512.vN.png` | iPhone Home Screen, installed app on desktop and Android |
| `maskable-icon.svg` | `maskable-icon-512x512.vN.png`                    | Android launchers that crop icons to a shape     |

## Exporting from Figma

- **favicon.svg**: the icon as it appears in a browser tab, with its own
  rounded corners. Keep it simple: the `.ico` goes down to 16 px.
- **app-icon.svg**: a 512×512 frame filled edge to edge, with no rounded
  corners or transparency. iPhone and Android round the corners themselves,
  and iPhone fills transparent areas with black.
- **maskable-icon.svg**: the same 512×512 frame and background as
  `app-icon.svg`, with the marks drawn smaller (about 81%). Launchers crop
  maskable icons to circles, squircles and other shapes. Keep everything
  important inside the central circle, 410 px across (80% of the icon).
  The background must still fill the whole frame.

Each SVG needs a plain number in its `width` attribute (for example
`width="512"`), which Figma exports by default. Gradients are fine.

## Generating

One-time setup:

```bash
brew install imagemagick
```

After exporting new SVGs over the sources:

```bash
npm run icons
```

The script (`scripts/icons.mjs`):

1. Renders every file with ImageMagick from the SVGs.
2. Raises `ICON_ASSETS_VERSION` in `packages/brand/icons.js` and puts the
   version in every file name (`favicon.v8.svg`). Browsers and installed apps
   cache icons hard, so a new name is what makes them fetch the new icon.
3. Writes the files into `apps/website/public/` and removes the previous
   version's files.
4. Also writes plain `favicon.ico` and `apple-touch-icon.png` there for
   clients that request those addresses without reading the page.

The app's `vite.config.ts` and the website's `BaseLayout.astro` read the
version from `@compio/brand/icons`, so the page links and the app's
manifest pick up the new names without further edits.

Each run raises the version, so run it once per icon change. To regenerate
a version that hasn't been deployed yet, set `ICON_ASSETS_VERSION` back by
one before running.

## Checking

- Open the generated PNGs and check them at small sizes, especially
  `favicon.vN.ico` and `pwa-64x64.vN.png`.
- Check the maskable icon at [maskable.app](https://maskable.app/editor):
  the marks should stay clear of the edges in every shape.
- Commit the sources, `packages/brand/icons.js`, and the generated files in
  `apps/website/public/` together.
- In development, open the address `npm run dev` prints (the website's dev
  server). The app's own dev server alone doesn't serve the icons.
