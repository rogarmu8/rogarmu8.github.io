# Rómulo García — portfolio

Minimal file-explorer style portfolio built with [Astro](https://astro.build), deployed to GitHub Pages by GitHub Actions.

## Develop

```bash
npm install
npm run dev
```

## Build and deploy

```bash
npm run build
```

The build goes to `docs/`, which is not committed. Every push to `main` runs `.github/workflows/deploy.yml`, which builds the site and publishes it to romg.site.

## Content

Edit Markdown under `content/`:

- `content/about/about-me.md`
- `content/projects/<slug>.md` and `content/experience/<slug>.md`, with `title`, `description` and `order` (sort position) in the front matter
- images and other files in `content/media/projects/<slug>/` or `content/media/experience/<slug>/`, linked from the page by file name (`![Cover](cover.jpg)`)

`npm run build` copies the media into `public/` first (`scripts/sync-assets.mjs`), so there is nothing to copy by hand.

The content can also be edited in Folio, in a space bound to the `content/` folder of this repository. Folio commits each edit and pushes it to `main`, and the workflow above publishes it.
