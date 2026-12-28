# repolapse-site

The repolapse website. It has two parts:

1. **A static site** (`npm run build` → `docs/`): a home page with a curated gallery, one page per story (`/s/<slug>/`), and the arcade pages and web player they embed. `docs/` can be published as-is to `https://repolapse.github.io/`.
2. **A local generator** (`npm start`): a small Node server that serves `docs/` and adds **Replay a repo**. Enter any public GitHub repository (`owner/repo`) and it clones it, exports its history, builds the arcade page, and shows it at `/r/<owner>/<repo>/`, with the same page as a curated story.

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

Build options: `node scripts/build.mjs [--force] [--base-url URL] [--gallery DIR] [--thumbs DIR]`.

- Arcade pages are slow to make, so existing ones that are newer than their history and than `bin/repolapse` are kept. `--force` remakes them all.
- `--base-url` (default `https://repolapse.github.io`) is used only for Open Graph, canonical and share addresses. Every link inside the site is root-relative, so a local preview works unchanged.

## Layout

```
server.mjs            local server: static files, /r/<owner>/<repo>/, /api/*
scripts/build.mjs     static builder
lib/validate.mjs      owner/repo parsing and validation (also shipped to the browser)
lib/html.mjs          escaping and Open Graph tags
lib/render.mjs        page templates, shared by the builder and the server
src/assets/           CSS and browser scripts, copied to docs/assets/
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

- **Home**: hero, **Replay a repo**, "Recently replayed on this Mac" (local generator only), gallery with search and sort.
- **Story** (`/s/<slug>/`): Arcade (default) or Terminal in one iframe. The address holds the state: `?mode=terminal&style=treemap` (the older `?mode=city` is still read). Arcade options may be given as query or `#hash` (`#style=sediments`). On `repolapse-ended` from either player, a YouTube-style end card (Up next with Watch next / Replay on stories, Replay / Replay another repo on repo pages) appears over the stage; the page never navigates by itself. The standalone and share links follow `repolapse-options` messages.

## Publishing (Phase A)

GitHub Pages publishes `main` → `/docs` directly, with no workflow. Run `node scripts/build.mjs --force` and commit `docs/`.

The published pages are static, so **Replay a repo** shows a "Coming soon" badge, a disabled form, and a "Run it locally today" block with the command `repolapse arcade https://github.com/owner/repo` and a Copy button. The page makes no `/api/*` request. `npm start` renders the home page on the fly (`<body data-live="true">`) with the working form and the "Recently replayed" strip.

## License

MIT. See `LICENSE`.
