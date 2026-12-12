# Putting it online

The app is a folder of static files (`npm run build` writes it to `dist/`). It works from any
address, including a sub-folder, because every path in it is relative. The avatar service is a
separate small program (see `server/README.md`).

The pages carry a "noindex" tag, so search engines are asked not to list them. That is not
access control: anyone who has the link can open it.

## Where the app can live

| Option | Repository can stay private | Notes |
|---|---|---|
| Cloudflare Pages, Netlify or Vercel | Yes | Connect the repository, build command `npm run build`, output folder `dist` |
| GitHub Pages | Only on a paid GitHub plan | On a free plan the repository has to be public |
| Your own server or an existing site | Yes | Upload `dist/` to a folder or a subdomain |

### GitHub Pages

This repository is published this way, at <https://runpatrick23.github.io/3d-view/>.

The built site is kept on the `gh-pages` branch (the contents of `dist/` plus an empty
`.nojekyll` file). To switch it on: repository **Settings**, **Pages**, source **Deploy from a
branch**, branch `gh-pages`, folder `/ (root)`, **Save**. GitHub then shows the address on that
same screen. The site is public even when the repository is private, and a private repository
needs a paid GitHub plan for Pages.

To publish a newer build, replace the contents of that branch:

```sh
npm run build
git worktree add ../3d-view-pages gh-pages
rsync -a --delete --exclude .git dist/ ../3d-view-pages/
touch ../3d-view-pages/.nojekyll
git -C ../3d-view-pages add -A
git -C ../3d-view-pages commit -m "Publish build"
git -C ../3d-view-pages push origin gh-pages
```

For a proof of concept sent to one person, an address that is hard to guess plus the access
code on the avatar service is usually enough. If the viewer itself must be private, put it
behind the host's password or access feature.

## Where the service can live

- Cloudflare Workers (`server/wrangler.example.toml`), or
- any host that runs Node 22.18 or newer.

After it is up: put its address in `public/config.json`, add the app's address to
`ALLOWED_ORIGINS`, and set `ACCESS_CODE`.

## Checklist before sending the link

- The link opens the right scan (`?a=…`), on mobile data, in under ten seconds.
- iPhone Safari and Android Chrome: turn, pinch, double-tap, both finishes, face view.
- "Add to home screen" works, and the scan opens again in flight mode.
- With the service on: one full run from four photos to an avatar.
