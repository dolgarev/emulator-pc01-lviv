# Contributing

## Requirements

- **Node.js 22+** (vitest 5 no longer accepts 20).
- A modern Chrome if you want to run the browser smoke check.

## Commands

| Command | Use |
| --- | --- |
| `npm install` | install dependencies |
| `npm run dev` | Vite dev server at <http://localhost:3000> |
| `npm run build` / `npm run preview` | production bundle into `dist/`, then preview it |
| `npm test` | Vitest, headless (default) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run lint` | ESLint over `src test scripts` |
| `npm run format` / `npm run format:check` | Prettier |
| `npm run check` | browser smoke check in headless Chrome (needs `dist/`) |
| `npm run audio:response`, `npm run audio:melody -- --app <tape>.lvt` | measurement tools; print numbers for a human (`audio:melody` needs a tape image) |

A change is done when `npm run lint && npm test` pass, and `npm run format:check` is clean.
Husky + lint-staged run Prettier and ESLint on staged `{src,test}/**/*.js` at commit time.

## Testing

- **Vitest, headless.** Unit tests build the core with `createCore()` from `src/core.js` and never
  open a browser (`test/helpers.js` only re-exports the core API for compatibility).
  `createCore('standard', { wait_states: true })` turns the contention on; CPU tests assert exact
  cycle counts with it **off**.
- Browser-only behaviour (canvas paint, `AudioContext`) is checked by the scripts in `scripts/`,
  not by unit tests. `npm run check` is the smoke test.
- `load(memory, bytes, origin)` from `src/core.js` writes a byte sequence into memory, for
  CPU/opcode tests.
- The scripts are documented in [`scripts/README.md`](scripts/README.md).

## CI

`.github/workflows/ci.yml` runs `npm ci`, `format:check`, `lint`, `test`, `build` and `check` on
Node 22. It is triggered **manually** (`workflow_dispatch`), not on push, so run the same steps
locally before opening a pull request.

## Commits

- **Conventional Commits, scoped, referencing a backlog item** — `fix(P2.10): …`,
  `docs(P3.11): …`, `chore(P2.10): …`, `feat(tape): …`.
- Imperative subject; the body explains the *why*.
- Update the item's status in `CODE_REVIEW.md` in the same change that completes it.

## Backlog

`CODE_REVIEW.md` is the **authoritative backlog and roadmap**. Items carry an ID (`P0.1`,
`P2.11`, `P3.8`), a priority (`P0` critical … `P3` polish) and a status (✅ done / ⏳ pending);
finished items are moved to the *Completed* section at the bottom.

In this workspace, the local `bd` (beads, prefix `lviv-`) database is the operational issue tracker:
each open P-item has a bead carrying the P-ID, claimed before work and closed when the item is done.
`bd` is machine-local and not committed, so a fresh checkout works from `CODE_REVIEW.md` alone.

- Find the matching item before starting; if none exists, add one rather than making an
  untracked change. When a bead exists, claim it and close it in the same change that completes
  the item.
- `P3.8` and `P3.9` are candidate lists, not single tasks.

## Documentation map

- `README.md` — user-facing: what the machine is, controls, key mapping, file formats, build.
- `ARCHITECTURE.md` — module map, lifecycle, timing model, audio pipeline, headless API.
- `CODE_REVIEW.md` — roadmap, backlog, architecture rationale, historical decisions.
- `scripts/README.md` — what every measurement tool does.
- `AGENTS.md` — local notes for AI agents (not committed).
- `docs/` — local design notes: hardware notes, tape refactor plan, wav→lvt converter plan (not
  committed).
- Computer documentation lives in a separate repo: `~/dev/github.com/dolgarev/lvov`
  (`docs/`, `datasheets/`, `sch/` schematics, `roms/`, `img/`, `orig/`, `repair/`). Consult it
  for hardware behaviour; do not add computer documentation to this repo.

## Gotchas

- **DOM-free core.** `i8080`, `memory`, `io`, `clock`, `beeper`, `contention`, `screen`,
  `storage`, `traps`, `rom`, `dump`, `config` and `settings` never touch the DOM. Keep it that way;
  browser wiring belongs in `ComputerProfileBuilder`.
- **One shared `Clock`.** `I8080` and `Beeper` share an injected `Clock`; do not reintroduce
  cross-module mutable static state.
- **Listeners** are grouped with an `AbortController` and removed in `terminate()`.
- **Tunables** live in `src/settings.js` (`DEFAULT_SETTINGS`), documented together with the
  `CODE_REVIEW.md` item they come from.
- **CPU speed model:** use `cpu.wait_states` or `cpu.speed_factor`, not both.
- **The Intel 8080 core is third-party:** `src/vendor/i8080-js.js` is upstream begoon/i8080-js kept
  unmodified apart from a provenance header and the ESM export; replace it from upstream rather than
  editing it. `src/i8080.js` is the PC-01 wrapper around it — keep its behaviour byte-exact.
- **`AudioContext` needs a user gesture**; do not assume sound plays before interaction.
- **ROM/dump loading is async and order-sensitive**; initialization is a single awaited chain
  (`Emulator.initAsync` → `Computer.initAsync` → `ComputerProfile.initAsync`) with no loading screen.
- The 256×256 framebuffer has non-square pixels; `screen.aspect_ratio: '4:3'` is the faithful
  default, not 1:1.
