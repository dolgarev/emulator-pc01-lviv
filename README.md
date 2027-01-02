# Emulator PC-01 Lviv

An emulator of the Soviet-era Ukrainian home computer **PC-01 "Lviv"** (ПК-01 «Львов»),
written in JavaScript and HTML5.

> **This is the new version (2.0).**
> The original release was a Chrome Packaged App (Manifest V2), which modern browsers no
> longer support. Version 2.0 has been migrated to a single-page web application built with
> [Vite](https://vitejs.dev/) and runs in any modern browser (Chrome, Edge, Firefox, Safari).

## About the computer

The PC-01 "Lviv" was produced in Ukraine in the 1980s. It was the first Ukrainian home
computer — and, as the story goes, you did not need the KGB's permission to buy one.

📖 **Documentation for the computer: <https://github.com/codepainters/lvov>**

The project began in 2014 as the author's first step into the world of Open Source.

## Features

- Intel 8080 (КР580ВМ80А) CPU core
- Paged memory with RAM / ROM / VRAM (an 80 KiB map on the serial profiles and a 144 KiB map on
  the PK-02 upgraded profile, 16 KiB of each being ROM; the memory core also supports a 256 KiB map)
- i8255A programmable peripheral interface (I/O ports, partial address decoding)
- Video output to `<canvas>` (256×256, color and grayscale modes, switchable palettes), plus the
  512×256 mode and the screen blanking of the PK-02 upgrade
- Sound via the Web Audio API: the beeper as a raw 1-bit square wave, with an optional model of the
  built-in ЗП-1 piezo emitter
- Keyboard input, drag & drop, and file loading
- Snapshot loading (saving snapshots is available through the headless core API, for the 80 KiB
  memory map; the extended RAM of the PK-02 profile is not saved yet - see P3.33 in
  [`CODE_REVIEW.md`](CODE_REVIEW.md))

## Getting started

Requires [Node.js](https://nodejs.org/) 22 or newer (vitest 5 no longer accepts 20).

```bash
npm install
npm run dev       # start the dev server at http://localhost:3000
```

Production build:

```bash
npm run build     # outputs a static site to dist/
npm run preview   # preview the production build locally
```

## Controls

Keyboard shortcuts (the same list is available in the in-app **HELP** dialog):

| Shortcut | Action |
| --- | --- |
| `Ctrl` + `P` | Pause |
| `Ctrl` + `R` | Reset |
| `Ctrl` + `L` | Load a tape or dump |
| `Ctrl` + `H` | Show help and keyboard shortcuts |
| `Ctrl` + `A` | Switch the aspect ratio |
| `Ctrl` + `F` | Toggle fit to window |
| `Ctrl` + `G` | Turn grayscale mode on / off |
| `Ctrl` + `S` | Take a screenshot |
| `Ctrl` + `+` | Increment palette |
| `Ctrl` + `-` | Decrement palette |

The toolbar tooltips name the matching shortcut: **LOAD** (`Ctrl` + `L`), **HELP** (`Ctrl` + `H`),
**SNAP** (`Ctrl` + `S`), the aspect button (`Ctrl` + `A`) and the fit button (`Ctrl` + `F`).

The PC-01 keyboard has several keys that a modern keyboard does not. They are mapped to `Alt`
combinations:

| Modern keyboard | PC-01 key |
| --- | --- |
| `Alt` + `0` | `<F0>` |
| `Alt` + `1` … `Alt` + `5` | `<F1>` … `<F5>` |
| `Alt` + `6` | `<ДИН>` |
| `Alt` + `7` | `<CD>` |
| `Alt` + `8` | `<ПЧ>` |
| `Alt` + `9` | `<П/Д>` |
| `Alt` + `-` | `_` |
| `Alt` + `+` | `<ГТ>` |
| `Alt` + `C` | `<СТР>` |
| `Alt` + `G` | `<G>` |
| `Alt` + `B` | `<B>` |
| `Alt` + `R` | `<R>` |
| `Alt` + `L` | `<ЛАТ>` |
| `Alt` + `U` | `<РУС>` |
| `Alt` + `H` | `<ДИА>` |
| `Alt` + `Shift` | `<ВР>` |
| `Alt` + `Enter` | `<ПС>` |
| `Esc` | `<СУ>` |

## Loading programs

Use the **LOAD** button or drag & drop a file onto the window.

If a running program asks for another tape file, the notification bar tells you to click **LOAD**;
choose the file there and the program continues from where it stopped.

Supported file extensions:

- `.lvt`, `.lvr`, `.lv0` … `.lv99` — tape / snapshot files
- `.sav` — snapshots
- `.e3` — Emulator 3000 snapshots

Bundled software:

- **Aerocobra** — courtesy of Andrey Chistyakov
- **Moon Tracker**

## Machines

The **Machine** selector chooses the computer to emulate:

- **PC-01 Lviv** (`standard`) — the serial machine, the default.
- **PC-01 Lviv fixed** (`standard_fixed`) — the same machine with RAM bank 0 reachable; the only
  difference from `standard`.
- **PC-01 with upgrades** (`standard_extended`) — the serial machine with the PK-02 add-on board,
  whose latch on port `0xF0` enables the 512×256 video mode, the screen blanking and one 64 KiB
  extended RAM bank (the 144 KiB memory map).

Switching rebuilds the emulator from scratch and boots the chosen model into its ROM: the attached
dump is not replayed, because a dump names the machine it was taken from. The bundled dumps were
saved on the serial machine.

## Development

```bash
npm test          # unit tests (Vitest, headless)
npm run lint      # ESLint
npm run build     # production bundle
```

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — module map, machine lifecycle, timing, audio pipeline and
  the headless core API.
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — commands, testing, CI and commit conventions.
- [`CODE_REVIEW.md`](CODE_REVIEW.md) — roadmap, backlog and the rationale behind past decisions.
- [`scripts/README.md`](scripts/README.md) — measurement and verification tools.

## Credits

- Emulator author: Oleg Dolgaryov
- i8080 core based on [Alexander Demin's i8080-js](https://github.com/begoon/i8080-js) Intel 8080
  model. Thanks to Viacheslav Slavinsky, Dmitry Tselikov, Ian Bartholomew, and Frank Cringle.
- "Aerocobra" game — Andrey Chistyakov.
- Drag & drop handling inspired by Eric Bidelman's HTML5Rocks article *Reading files in JavaScript using the File APIs*.

### Third-party assets

- `public/assets/fontello/` — icon font generated with [Fontello](https://fontello.com) from Font Awesome
  (Copyright (C) 2012 Dave Gandy, SIL OFL 1.1) and other icon sets; the full list is in
  [`public/assets/fontello/LICENSE.txt`](public/assets/fontello/LICENSE.txt).

## License

Copyright (C) 2014–2026 Oleg Dolgaryov <o.dolgarev@gmail.com>

GNU General Public License v3.0 **or later** (`GPL-3.0-or-later`) — see [`LICENSE`](LICENSE).
This program is distributed in the hope that it will be useful, but **without any warranty**; without
even the implied warranty of merchantability or fitness for a particular purpose. See the GNU General
Public License for more details.

`src/vendor/i8080-js.js` is the upstream Intel 8080 core by Alexander Demin (see Credits), kept
unmodified apart from a provenance header and the ESM export. It is pinned to upstream commit
`3871483` and keeps its own copyright and GPL-2.0-or-later notice. `src/i8080.js` is the PC-01
wrapper around it: dependency injection, the trap-aware opcode fetch, shared-clock accounting, the
halted/idle states and the snapshot host API.

## Links

- Repository: <https://github.com/dolgarev/emulator-pc01-lviv>
- Issues: <https://github.com/dolgarev/emulator-pc01-lviv/issues>
- PC-01 Lviv documentation: <https://github.com/codepainters/lvov>
- Legacy Chrome Web Store release (obsolete): <http://goo.gl/iqoj80>
