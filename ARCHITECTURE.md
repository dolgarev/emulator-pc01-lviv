# Architecture

How the emulator is put together: the module map, the machine lifecycle, the timing model, the
audio pipeline and the headless core API. The backlog and the rationale behind individual
decisions live in [`CODE_REVIEW.md`](CODE_REVIEW.md); the day-to-day commands are in
[`CONTRIBUTING.md`](CONTRIBUTING.md).

## Shape of the project

A single-page app built with Vite. Plain ES modules, **no framework, no TypeScript**. The same
code runs in the browser and headlessly in Node.

The central rule is the split between a **DOM-free core** and a **browser shell**:

- The core (`i8080`, `memory`, `io`, `clock`, `beeper`, `contention`, `screen`, `storage`,
  `traps`, `rom`, `dump`, `config`, `settings`) never touches the DOM, audio hardware or the
  File API. It can be built and driven from a unit test or a Node script.
- The shell (`main`, `emulator`, `computer`, `computerProfile`, `computerProfileBuilder`,
  `uiBinding`, `keyboardBinding`, `viewport`, `audioSink`, `dnd`, `notify`, `ticker`,
  `domResolver`) owns the DOM, the canvas, Web Audio, file dialogs and the frame timer.

Keep new core code DOM-free and testable without a browser. Browser-only behaviour (canvas
paint, `AudioContext`) is checked by the scripts in `scripts/`, not by unit tests.

## Module map

```
index.html                    single page: canvas + UI controls
src/
  main.js                     entry point
  core.js                     public headless API (createCore, boot, load)
  emulator.js                 top-level wiring
  computer.js                 machine lifecycle
  computerProfile.js          main loop, snapshots, UI coordination
  computerProfileBuilder.js   dependency-injection builder
  config.js settings.js       configuration; settings.js holds the tunables
  clock.js                    shared CPU cycle counter
  i8080.js                    PC-01 wrapper around the Intel 8080 core
  vendor/i8080-js.js          vendored upstream Intel 8080 core (unmodified)
  memory.js io.js             memory paging and I/O ports
  contention.js               video/RAM wait states
  rom.js dump.js              ROM images and bundled dumps
  storage.js traps.js         snapshots and BLOAD/CLOAD traps; tapeEntry.js
  tapeEntry.js                holds the entry state a trap starts from
  screen.js viewport.js       pixel buffer and the canvas view
  beeper.js audioSink.js      the 1-bit emitter and the Web Audio output
  keyboard.js                 the PC-01 key matrix and its
  keyboardBinding.js          DOM binding
  uiBinding.js                the toolbar controls
  ticker.js                   frame timer over requestAnimationFrame
  tape.js dnd.js              file loading
  domResolver.js notify.js    DOM lookup and the notification bar
  utils/                      assertions, file formats, screenshots
public/data/                  ROM and dump binaries (.bin)
test/                         Vitest suites + helpers.js (headless core)
scripts/                      standalone Node .mjs tools
```

## Lifecycle

1. `main.js` creates the emulator and binds the DOM.
2. `emulator.js` and `computer.js` own the machine: ROM/dump loading is async and
   order-sensitive, and initialization is a single awaited chain (`Emulator.initAsync` →
   `Computer.initAsync` → `ComputerProfile.initAsync`). There is no loading screen - nothing
   renders until the chain resolves.
3. `computerProfileBuilder.buildStandard()` constructs the whole machine. Components are passed
   in, not imported as singletons, so a test can substitute a fake sink or a different clock.
4. `computerProfile.js` runs the main loop, coordinates snapshots and the UI, and tears the
   machine down in `terminate()`.
5. Switching the **Machine** selector rebuilds the profile from scratch and boots the chosen
   model into its ROM. The attached dump is not replayed, because a dump names the machine it
   was taken from.

Two conventions keep the wiring safe:

- **One shared `Clock`.** `I8080` and `Beeper` share an injected `Clock` (`src/clock.js`)
  instead of static cycle counters. Do not reintroduce cross-module mutable static state.
- **Profile listeners die with the profile; page listeners do not.** `KeyboardBinding` and
  `UiBinding` group their listeners in an `AbortController` and the DnD handlers are removed
  manually, all in `terminate()`. The listeners `emulator.js` attaches to `document` live as
  long as the page, which is fine for an emulator created once; the exception is the audio
  activator in `main.js`, which removes itself after the first gesture (`lviv-42h`).

## Timing model

The machine is an Intel 8080 at the documented **2.2 MHz**, driven by a **20 MHz** oscillator.
The video circuit produces a frame of 409600 oscillator ticks, i.e. 45056 CPU cycles — a
**20.48 ms / 48.83 Hz** frame.

The emulator defaults to a **20 ms / 50 Hz** frame, the approximation it has always used. It runs
2.4 % fast and its tones are 1.8 % sharp. `cpu.frame` in `src/settings.js` also takes
`'48.83hz'`; `Config.set_frame()` switches it at runtime, because the frame length belongs to
the running profile rather than to the machine. The faithful frame is not the default because it
slows every program by 2.4 %, drops its pitch by 1.8 % and makes some of them click audibly
(see P2.20 in `CODE_REVIEW.md`).

Two speed models exist and must not be combined:

- **`cpu.wait_states`** (default on) charges the video/RAM contention on every RAM access. The
  repeating pattern is 2,2,2,3,2,2,3 cycles, +1 for a write (3/4 averaged, see P2.18), +1 for
  I/O. Contention is charged **twice**: once on the shared `Clock` (so the beeper sees the real
  timeline and a frame still holds its cycle budget) and once on the instruction's own cycle
  count, via `Contention.attach()`. ROM is *not* contended, so ROM code keeps the nominal speed
  and pitch while RAM code loses ~40 % and its notes drop with it. That is faithful, not a bug.
- **`cpu.speed_factor`** is the crude alternative: one uniform multiplier, `1.0` by default. It
  also lowers the pitch of every tone.

## Audio pipeline

The path is fixed: `CPU OUT → IO → Beeper.process(level)` records every level change with a cycle
offset; once per emulated frame `Beeper.play()` turns the segments into PCM and hands them to an
injected sink (`AudioSink` = Web Audio; `Beeper` itself stays DOM-free).

Non-obvious invariants:

- **Exactly one PCM buffer per emulated frame, even when the level did not change** (the held
  level is continued). This keeps the stream gapless and the audio queue fed; do not make
  `play()` conditional on a change.
- **Phase persists across frames.** `Beeper` carries the wave level and the fractional sample
  remainder between frames; only `restart()` clears them. Clearing them per frame makes the wave
  jump 50×/s.
- **Cycles → samples uses `config.cpu.effective_clock_speed`**, so a slowed CPU also lowers the
  pitch (intended).
- **`AudioSink` schedules on the audio clock, not on `requestAnimationFrame`:** buffers are
  queued via `source.start(next_start_time)` inside a lead window (0.05 s … 0.5 s). When the
  queue runs ahead, the buffer is **dropped and the schedule left untouched** — rewinding
  `next_start_time` piles audio on audio (the P3.10 overlap bug).
- `AudioContext` is created on the first user gesture (`AudioSink.activate`); a suspended
  context is resumed in `play()` and buffers are skipped until it is `running`.
- The filter chain is built once: `flat` (raw 1-bit wave, default) or `piezo` (ЗП-1: highpass
  700 Hz, peaking 3.5 kHz +5 dB/Q0.8, lowpass 8 kHz — P3.11). The low cut sits well below the
  rated 3–5 kHz band on purpose.

## Video

The framebuffer is 256×256 with non-square pixels; `screen.aspect_ratio: '4:3'` is the faithful
default, not 1:1. Video memory stores 4 pixels per byte → 64 bytes per row. Color and grayscale
modes share the same buffer and switch palettes. The PK-02 upgrade adds the 512×256 mode and
screen blanking through the latch on port `0xF0` (P2.13, P2.14). The same latch selects one 64 KiB
extended RAM bank, giving the upgraded profile the 144 KiB memory map (P2.27).

`Screen.draw()` scans all video-memory bytes every frame, but a per-byte cache skips the unchanged
ones and returns `null` when nothing changed. When any byte did change, it updates the pixel buffer
and the viewport repaints the whole frame with `putImageData`; dirty-rectangle tracking is P3.7. The
framebuffer is 65,536 pixels in 256×256 mode and 131,072 pixels in 512×256 mode.

## Snapshots and tape

- Formats: `.lvt`, `.lvr`, `.lv0`…`.lv99`, `.sav`, `.e3` (Emulator 3000).
- `storage.js` reads and writes LVOV snapshots, reads Emulator 3000 snapshots and parses
  BLOAD/CLOAD images; `traps.js` intercepts the ROM entry points (`0xDD94`, `0xE50B`, `0xE55E`),
  suspends the CPU, loads the file asynchronously and resumes from the entry state in
  `tapeEntry.js`.
- ROM/dump loading is async and order-sensitive; initialization is a single awaited chain with
  no loading screen (see Lifecycle).
- `AudioContext` needs a user gesture to start; do not assume sound plays before interaction.

## Headless core API

The public entry point is [`src/core.js`](src/core.js). It builds the same machine the browser
shell wires, minus the DOM/audio/tape layers:

```js
import { createCore } from './src/core.js';

// the hardware-faithful machine: video/RAM contention + the 48.83 Hz frame
const core = createCore('standard', { wait_states: true, frame: '48.83hz' });
core.storage.set_snapshot(new DataView(snapshotBytes));
core.io.keyboard.press('Enter', true);
core.cpu.run(2_500_000);
const value = core.memory.read(0xaf10);
```

`createCore(profile, { wait_states, frame })` takes the profile name (`standard`,
`standard_fixed`, `standard_extended`) and two independent knobs that both default to the
test-friendly approximation: `wait_states: false` (no contention) and `frame: '50hz'` (20 ms).
Set `wait_states: true` for the video/RAM contention and `frame: '48.83hz'` for the frame the
video circuit actually produces; together they give the hardware-faithful machine. The returned
components (`cpu`, `memory`, `io`, `keyboard`, `screen`, …) are documented in the file.
Snapshots include the extended RAM pages when the profile has them, appended after the legacy
80 KiB image (CODE_REVIEW.md P3.33); older snapshots still load on any profile, with the
extended pages zeroed. `get_snapshot()` returns a `Uint8Array` that `set_snapshot()` accepts
directly, as are the `DataView`s file loading produces.

## Configuration and tunables

Tunables live in `src/settings.js` (`DEFAULT_SETTINGS`), documented inline together with the
`CODE_REVIEW.md` item they come from. `Settings` deep-clones each instance and freezes the
instance itself; the nested sections stay mutable, which the `Config`/`set_frame()` machinery
relies on. That split is the decided contract (`lviv-egc`), pinned by `test/settings.test.js`.
`Config` layers a named hardware profile on top.

## Third-party code

`src/vendor/i8080-js.js` is Alexander Demin's i8080-js Intel 8080 model (begoon/i8080-js, pinned at
upstream commit `3871483`, see Credits in `README.md`), kept unmodified apart from a provenance
header and the appended ESM export; it keeps its own copyright and GPL notice. `src/i8080.js` is the
PC-01 wrapper around it: dependency injection, the trap-aware opcode fetch, shared-clock
accounting, the halted/idle states and the snapshot host API. Treat the vendored core as
third-party: replace it from upstream rather than editing it, and keep the wrapper's behaviour
byte-exact.
