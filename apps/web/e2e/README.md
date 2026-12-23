# Capture browser check

This check files synthetic images into a **temporary** backend. It verifies that a batch upload
creates separate documents, the camera picker appends two pages to one receipt, entered details
appear on the document, editing saves invoice facts, and a single upload can be filled in before
filing. It runs at phone width. Do not point it at the deployed backend.

From the repo root, after `npm run build`, use a free local port (3048 in this example):

```sh
MONETA_DATA_DIR="$(mktemp -d)" MONETA_WEB_ROOT="$PWD/apps/web/dist" \
  PORT=3048 HOST=127.0.0.1 node backend/dist/index.js
```

In another terminal, with the Playwright image and a matching `playwright` installation:

```sh
docker run --rm --network host -v "$PWD":/work \
  -v "$HOME/projects/apps/atlas/node_modules":/work/node_modules:ro -w /work \
  mcr.microsoft.com/playwright:v1.61.1-noble node apps/web/e2e/capture.mjs
```

The test expects an empty database and uses filenames and document facts prefixed with `Test`.

`apps/web/e2e/delete.mjs` uses the same temporary backend and Playwright command, replacing
`capture.mjs` with `delete.mjs`. It checks delete confirmation, undo, deleting a selection, Restore
and Delete now through Settings › Recently deleted.

`browse.mjs` checks Recent source, date, order and month controls, then merges two shops. After
`npm run build`, set `moneta_verify_dir=$(mktemp -d)`, run
`MONETA_DATA_DIR="$moneta_verify_dir" node apps/web/e2e/browse-seed.mjs`, and start the backend with
that same directory and `PORT=3051`. Then use the Playwright command above with
`browse.mjs`. The seeded database is temporary and must not be a live archive.

`update.mjs` checks the APK download link and the reload prompt for a changed web deployment. Build
with `VITE_MONETA_GIT_SHA=moneta-harness-a npm run build`, then set `GIT_SHA=moneta-harness-a` when
starting the temporary backend. Use the Playwright command above with `update.mjs`.
