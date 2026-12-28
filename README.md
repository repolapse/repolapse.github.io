# repolapse-site

The repolapse website. It has two parts:

1. **A static site** (`npm run build` → `docs/`): a home page with a curated gallery, one page per story (`/s/<slug>/`), and the arcade pages and web player they embed. `docs/` is published as-is to `https://repolapse.github.io/`. The published home page has a live **Replay a repo** form backed by a cloud API (Phase B, see below).
2. **A local generator** (`npm start`): a small Node server that serves `docs/` and does the same on your own computer. Enter any public GitHub repository (`owner/repo`) and it clones it, exports its history, builds the arcade page, and shows it at `/r/<owner>/<repo>/`, with the same page as a curated story.

No npm dependencies. Node 20 or later (developed on Node 26).

## Requirements

- `bin/repolapse`: the repolapse program (builds arcade pages and exports histories).
- `play/`: the web player (`index.html`, `player.js`, `repolapse.wasm`, ...). Without it everything works except Terminal mode.
- `../repolapse-gallery/gallery/`: `index.json` and the 16 `*.json.gz` histories.
- `src/thumbs/`: the 16 story thumbnails (800×420 `.jpg`, committed). Override the folder with `--thumbs DIR`.
- `git` on the PATH (used by the program to clone).

## Use

```sh
npm run build                 # builds docs/
npm start                     # http://127.0.0.1:4173/   (PORT=5000 npm start, or --port 5000)
npm test                      # unit tests
```

Build options: `node scripts/build.mjs [--force] [--base-url URL] [--api-base URL] [--gallery DIR] [--thumbs DIR]`.

- Arcade pages are slow to make, so existing ones that are newer than their history and than `bin/repolapse` are kept. `--force` remakes them all.
- `--api-base` (default `https://d3fvrhzepx09lq.cloudfront.net`) is the cloud replay service the published home page and `/r/` talk to. `npm start` ignores it: the local server always uses its own `/api/*`.
- The build never deletes `docs/r/<owner>/<repo>/`: those pages are committed by the cloud generator after each online replay. It only rewrites `docs/r/index.html`.
- `--base-url` (default `https://repolapse.github.io`) is used only for Open Graph, canonical and share addresses. Every link inside the site is root-relative, so a local preview works unchanged.

## Layout

```
server.mjs            local server: static files, /r/<owner>/<repo>/, /api/*
scripts/build.mjs     static builder
lib/validate.mjs      owner/repo parsing and validation (also shipped to the browser)
lib/html.mjs          escaping and Open Graph tags
lib/render.mjs        page templates, shared by the builder and the server
src/assets/           CSS and browser scripts (instant-repo.js drives /r/?repo=owner/repo), copied to docs/assets/
test/                 node --test
src/thumbs/           story thumbnails
docs/                 generated and committed: GitHub Pages serves main -> /docs
bin/ play/ cache/ .tmp/  local only, git-ignored (docs/play/ is the committed copy of the player)
```

## The local generator

| Endpoint | |
|---|---|
| `POST /api/generate` | Body `{"repo": "owner/repo"}` (max 4 KB, JSON only). Returns `200 {status:"done", cached:true, url, meta}` if already generated, else `202 {jobId, status, step, owner, repo}`. Add `"force": true` to regenerate. |
| `GET /api/jobs/:id` | `{status: queued\|exporting\|building_arcade\|done\|error, elapsedMs, error?, url?, meta?}` |
| `GET /api/recent` | `{recent: [meta + url, ...]}`, newest first, at most 20 |
| `GET /r/<owner>/<repo>/` | The replay page, or a page that starts the generation |
| `GET /cache/<owner>/<repo>/{history.json.gz,arcade.html}` | The generated files |

Safety: the input is reduced to `owner/repo` and checked against GitHub's own rules (`lib/validate.mjs`) before it touches a path or a process. The program is started with `execFile` and an argument list, never a shell, with `GIT_TERMINAL_PROMPT=0`. Jobs for the same repository share one run, at most two run at once, each has a 120 s process timeout, and a history over 25 MB is refused. `POST` requests must come from the same site (Host and Origin are checked). The server listens on `127.0.0.1` only.

Results are written to `cache/<owner>/<repo>/` (lowercase) with a `meta.json`, atomically.

`.json.gz` files are served as `application/gzip` with no `Content-Encoding`, as GitHub Pages does: the player decompresses them itself.

## Pages

- **Home**: hero, **Replay a repo**, "Recent creations" (or "Recently replayed on this Mac" with the local generator), gallery with search and sort.
- **Story** (`/s/<slug>/`): Arcade (default) or Terminal in one iframe. The address holds the state: `?mode=terminal&style=treemap` (the older `?mode=city` is still read). Arcade options may be given as query or `#hash` (`#style=sediments`). On `repolapse-ended` from either player, a YouTube-style end card (Up next with Watch next / Replay on stories, Replay / Replay another repo on repo pages) appears over the stage; the page never navigates by itself. The standalone and share links follow `repolapse-options` messages.

## Publishing

GitHub Pages publishes `main` → `/docs` directly, with no workflow. Run `node scripts/build.mjs` and commit `docs/`.

### Online replay (Phase B, live)

The published home page has a working **Replay a repo** form. It sends `POST <api-base>/api/generate` (`{repo, showInRecent}`) and polls `GET <api-base>/api/jobs/<id>` while the cloud generator clones the repository, exports its history and builds the arcade page. A "Show in recent creations" checkbox (public repos with 10+ stars) adds the replay to the "Recent creations" strip, read from `GET <api-base>/api/recent`.

- The replay files (`arcade.html`, `history.json.gz`, `meta.json`) are served from the CDN at `<api-base>/r/<owner>/<repo>/`.
- As soon as the replay is ready the visitor is sent to `/r/<owner>/<repo>/` if GitHub Pages already serves that share page, else to `/r/?repo=<owner>/<repo>` (the instant-play page, `docs/r/index.html`), which plays the replay from the CDN at once with the same stage and controls. Its Share buttons turn on when the share page goes live, about 30 seconds later.
- The share page of each repository (`docs/r/<owner>/<repo>/index.html`) is committed to this repository by the cloud generator.
- The Arcade runs on the CDN origin inside an iframe. `story.js` accepts its `repolapse-options` and `repolapse-ended` messages from that origin and from the page's own origin, and from no other.

Local generator (`npm start`): the page is rendered with `data-live="true"` and talks to the same-origin `/api/*` instead.

## License

MIT. See `LICENSE`.
