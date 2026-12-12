# Putting it online

The app is a folder of static files (`npm run build` writes it to `dist/`). It works from any
address, including a sub-folder, because every path in it is relative. The avatar service is a
separate small program (see `server/README.md`).

The pages carry a "noindex" tag, so search engines are asked not to list them. That is not
access control: anyone who has the link can open it.

## Where the app can live

| Option | Repository can stay private | Notes |
|---|---|---|
| Cloudflare Pages, Netlify or Vercel | Yes | Free tiers are enough. Connect the repository, build command `npm run build`, output folder `dist` |
| GitHub Pages | Only on a paid GitHub plan | On a free plan the repository has to be public |
| Your own server or an existing site | Yes | Upload `dist/` to a folder or a subdomain |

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
