# Midway E2E

Regression flows for Midway in a real browser (Playwright): full two-player
matches against the dev stack.

## Run

```bash
make e2e            # from the repo root
# or, inside this folder:
npm install         # once (Playwright + browsers)
npx playwright install chromium   # once, if the browser is missing
npm test
```

`playwright.config.ts` declares a `webServer` running `make dev`, but with
`reuseExistingServer: true`: if your own `make dev` is already listening on
port 5173 it is reused as-is (Vite HMR included).

## Layout

- `flows/happy-path.spec.ts` — a player sinks the whole enemy fleet and wins.
- `flows/helpers.ts` — shared two-player choreography: create/join via the
  invite link, deterministic fleet placement, turn-gated shooting. Board
  clicks derive pixels from the canvas box (logical size from the canvas
  `width` attribute, play area after the `GUTTER` imported from the app's
  renderer), never hardcoded.

Everything runs against `http://localhost:5173` (secure context). Flows run
sequentially (`workers: 1`) because they all share the single dev stack.
Rooms live only in the server's memory, so aborted runs leave nothing behind.
