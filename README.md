# goonhub-node

A small service that wraps communication with BYOND game servers. It runs on
Cloudflare Workers (free plan).

## Endpoints

| Route | What it does |
| --- | --- |
| `GET /status?server=<id>` or `?ip=<host>&port=<port>` | Server status, cached for 60 seconds |
| `GET /banner?name=<name>&add=<host>&port=<port>` | PNG status banner |
| `GET /hub` | Live SS13 games from the BYOND hub, refreshed every minute |
| `GET /wiz/relay?server=<id>&data=<topic>` | Send any topic to a configured server (basic auth) |

## How it runs

```
request ──> Worker (src/index.js)            CORS, rate limit, auth, routing
               │
               ▼
            ByondLink Durable Object         one global instance
            (src/byond-link.js)              TCP to game servers and the hub,
               ▲                             cache and stored data in SQLite
               │
cron, every minute ──> runScheduledTasks()   status warm-up, banner pre-render,
                                             hub fetch, cache cleanup
```

- **Game server queries** use TCP sockets (`cloudflare:sockets`). Concurrent
  identical queries share one connection, and replies and failures are cached
  for 60 seconds in the Durable Object's SQLite storage.
- **Banners** are drawn without a native canvas. Glyphs from the Play font are
  pre-rendered into `src/banners/atlas-data.js` and composited onto the base
  image at request time. Regenerate the atlas with `npm run build-banner-atlas`
  if the fonts, base images or text styles in `tools/banner-atlas/build.js`
  change. `canvas` is only a dependency of that folder, not of the Worker.
- **Rate limit**: 60 requests per minute per IP, counted per Cloudflare location.
- **Configured servers** (the old `servers.conf`) live in `GAME_SERVERS` in
  `wrangler.jsonc`. Redeploy to change them.

## Private files

These can't be in the repository. Put them in `bin/hub-client/`:

- `hubclient.js`: the BYOND hub client
- `illegal.txt`: hub entries containing any of these lines are hidden
- `adult.txt`: hub entries containing any of these lines get `meta.adult`

`npm run dev`, `npm test` and `npm run deploy` run `scripts/prepare-private.js`
first. It bundles the files into `src/generated/private.js` (gitignored). If
they're missing, the Worker still runs, but `/hub` has no data.

## Development

```bash
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

To trigger the cron locally, open `http://localhost:8787/__scheduled`.

To run the tests, which use a fake BYOND server on port 47123:

```bash
npm test
```

## Deploying

From your machine, with the private files in place:

```bash
npx wrangler login
npx wrangler secret put API_PRIVATE_USER
npx wrangler secret put API_PRIVATE_PASS
npm run deploy
```

Or run the **Deploy** GitHub Action by hand. It needs the repository secrets
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, plus the private files.
The hub client is stored as single-line base64 and the word lists as plain text:

```bash
base64 -w0 bin/hub-client/hubclient.js | gh secret set HUBCLIENT_JS
gh secret set HUB_ILLEGAL_TXT < bin/hub-client/illegal.txt
gh secret set HUB_ADULT_TXT < bin/hub-client/adult.txt
```

On macOS, use `base64 -i <file>` instead of `base64 -w0 <file>`.

## Free plan limits

Normal traffic is about 21k requests a day, well inside the free plan.

| Limit | Free plan | Notes |
| --- | --- | --- |
| Worker requests | 100k a day | Banner views count too |
| Worker CPU | 10 ms a request | The Worker only routes; heavy work runs in the Durable Object |
| Durable Object requests | 100k a day | About one per Worker request, plus one per minute for the cron |
| Simultaneous connections | 6 per invocation | The cron opens about 6 |
