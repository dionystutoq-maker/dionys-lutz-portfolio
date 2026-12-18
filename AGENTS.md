## Project

Multilingual one-page portfolio of Dionys Lutz (RU / EN / ES) on Astro 7 + TypeScript, static output.

## Development

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

Before finishing, run `npm test` (types, production build, link verification of `dist/`).

## Rules of this project

- **One source of data.** Domain, contacts, socials, demo projects and prices live in `src/config/site.ts`. A service's `unit` says whether `priceFrom` is per project or per hour. Never hardcode a price, a Telegram link or a demo URL in components or translations — page descriptions take prices through `{price:<id>}` placeholders filled by `fillPrices()` in `src/lib/links.ts`.
- **Domain and indexing.** The domain is set once in `src/config/site.ts` (`SITE_URL`; a `PUBLIC_SITE_URL` environment variable on the host overrides it). `robots.txt` (`src/pages/robots.txt.ts`), `sitemap-index.xml` (`@astrojs/sitemap` in `astro.config.mjs`), canonical, hreflang and Open Graph URLs are all generated from it — never type the domain anywhere else, and never put the root `/` or `404` into the sitemap. JSON-LD is built in `src/lib/seo.ts` from the config and dictionaries only.
- **Order buttons.** `orderUrl()` in `src/lib/links.ts` is the only place that decides where an order button leads. While `leadsBot.username` is empty it opens Dionys with a draft (`?text=`). A bot from `projects` must never be the leads recipient — `src/config/validate.ts` fails the build on that.
- **Translations.** `src/i18n/{ru,en,es}.ts` must match the `Translation` interface. Adding a service or a project kind in the config without translations in all three languages is a type error. Order drafts use the `{price}` placeholder.
- **Facts only.** Do not invent bot features, reviews, revenue or conversion numbers, and do not add YouTube, TikTok or a Telegram channel without a confirmed address.
- **Project screenshots.** Each entry in `projects` names a PNG in `public/portfolio/` (`screenshot`). These are the owner's real captures: serve them unmodified — no re-encoding, cropping or fixed-aspect frames — and take width and height from `src/lib/portfolio.mjs`, never hardcode them. `src/config/validate.ts` fails the build when a file is missing. The click-to-zoom viewer lives in `src/components/Projects.astro` on a native `<dialog>`.
- **Astro 7 specifics.** HTML whitespace follows JSX rules: put text on one line or use `{' '}` between inline elements. Close every non-void tag. In `<Image>`, `position` takes sharp values (`top`, `right top`, …), not CSS `object-position`. `tsconfig.json` must extend `astro/tsconfigs/strictest` without the `.json` suffix.
- **Language switch.** Section ids are identical across languages; the script in `src/layouts/Base.astro` keeps switcher links in sync with the section on screen. It must not write to the address bar while scrolling — that breaks the browser's own scroll to the anchor.
- **Owner portrait.** `src/assets/portrait.jpg` is generated from the owner's original in the project root by `npm run assets:portrait` (`scripts/prepare-portrait.mjs`); do not edit it by hand. On the page the photo stays uncovered — no captions, badges or cards over the face; colour grading lives in CSS in `src/components/Hero.astro`.
- **Decor (snow, snow caps, puppy).** Markup in `src/components/Decor.astro`, styles in `src/styles/decor.css`, logic in `src/scripts/decor/`. Snow is painted behind the content (the back canvas sits under `main`), never over text. A snow cap is a pseudo-element placed entirely above its host's top edge (`bottom: 100%`) — never inside the button or card. Panel strings come from the `appearance` and `dog` dictionaries through `data-*` attributes; the scripts do not know the page language. Respect `prefers-reduced-motion` (no falling snow, no puppy, static caps) and keep the single `requestAnimationFrame` loop stopped while the tab is hidden. Settings persist in `localStorage` under `dl-decor`.
- **Puppy (3D, Three.js / WebGL).** The puppy is a procedural model — there is no image or model file to regenerate. Markup: `src/components/Puppy3DWidget.astro` (a transparent canvas plus three buttons: silhouette, ball, sound; the server renders only this markup). Logic: `src/scripts/decor/puppy/` — `model.ts` builds the rig with a pivot per animated part (body, chest, head, ears, lids, jaw, tongue, front legs, six tail segments) and paints the markings into canvas textures rather than separate meshes; `pose.ts` applies a `Pose`; `scene.ts` owns the renderer (`alpha`, `antialias`, `devicePixelRatio` capped at 2), the lights and the contact shadow; `voice.ts` synthesises the bark with Web Audio; `controller.ts` is the state machine. Three.js reaches the browser only through `import()` inside `controller.ts` — never import it from an `.astro` frontmatter or a server module (SSR has no `window`). Only the puppy's silhouette (a button whose `clip-path` is computed from the model's geometry), the ball button and the sound button take pointer events; the container and canvas are `pointer-events: none`. Sound is created only inside the click handler on the puppy, at most one bark per click; hovering and the ball game are silent. `BARK_CUES` in `voice.ts` is the single timing source for both the audio and the jaw. The diagnostics object `window.__dlPuppy` exists only when `<html>` carries `data-puppy-debug` (the E2E test injects it). After any change run `npm run build && node scripts/test-puppy.mjs` (Playwright + Chrome/Edge on three viewports and three languages; the test steps the animation itself, so it does not depend on the frame rate of software WebGL).

## Documentation

Full Astro documentation: https://docs.astro.build

Consult these guides before working on related tasks:

- [Adding pages, dynamic routes, or middleware](https://docs.astro.build/en/guides/routing/)
- [Working with Astro components](https://docs.astro.build/en/basics/astro-components/)
- [Adding or managing content](https://docs.astro.build/en/guides/content-collections/)
- [Adding styles or using Tailwind](https://docs.astro.build/en/guides/styling/)
- [Supporting multiple languages](https://docs.astro.build/en/guides/internationalization/)
- [Client-side scripts](https://docs.astro.build/en/guides/client-side-scripts/)
