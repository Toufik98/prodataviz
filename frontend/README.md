# ProDataViz, the site

Next.js 16 (App Router), in French and English. To run it, see the [main README](../README.md).

- `app/[locale]/`: the pages. Their data comes from the API; `docs/api-chiffres.md` says what each figure means.
- `lib/useApi.js`: one call, with its loading, its error and its retry.
- `lib/useQueryState.js`: the choices kept in the address.
- `lib/progress.js`: the solved challenges and lessons, kept in the browser.
- `messages/`: the texts of the interface.
- `e2e/`: the browser tests. They need the built site on port 3000 and the API on port 8000, then `npm test`. `e2e/proxy.mjs` joins the two under the public paths.
