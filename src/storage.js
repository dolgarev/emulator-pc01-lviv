import { assertInstance } from './utils/assert.js';
import {
  BLOAD_HEADER_SIZE,
  CLOAD_HEADER_SIZE,
  E3_SNAPSHOT_SIZE,
  SNAPSHOT_SIZE,
} from './utils/fileFormat.js';
import { Memory } from './memory.js';
import { IO } from './io.js';
import { I8080 } from './i8080.js';

export class Storage {
  constructor(cpu, memory, io) {
    assertInstance(cpu, I8080, 'STORAGE: Invalid CPU object');
    assertInstance(memory, Memory, 'STORAGE: Invalid MEMORY object');
    assertInstance(io, IO, 'STORAGE: Invalid IO object');

    this.cpu = cpu;
    this.memory = memory;
    this.io = io;
  }

  bload(data) {
    assertInstance(data, DataView, 'STORAGE: Param DATA is not DataView');

    if (data.byteLength < BLOAD_HEADER_SIZE || data.getUint8(0x09) !== 0xd0) {
      return false;
    }

    const offset = this.cpu.memory_read_word(0xbeab),
      begin = data.getUint16(0x10, true) + offset,
      end = data.getUint16(0x12, true) + offset,
      start = data.getUint16(0x14, true);

    // Reject a body that does not cover the declared address range before the header of
    // the system variables is written, so a bad file leaves the machine untouched
    // (CODE_REVIEW.md P2.21).
    if (begin > end || end > 0xffff) {
      return false;
    }
    if (data.byteLength < BLOAD_HEADER_SIZE + (end - begin + 1)) {
      return false;
    }

    try {
      this.memory.transfer(0xbe92, 0xbe97, data, 0x0a);
      this.cpu.memory_write_word(0xbea4, begin);
      this.cpu.memory_write_word(0xbea6, end);
      this.cpu.memory_write_word(0xbea9, start);
      // FILE_TYPE = 0xD0 (code file), as the ROM BLOAD entry does (DD94/DD96).
      this.cpu.memory_write_byte(0xbe87, 0xd0);
      // Guard against AUTOSTART set with no run address (AS = 0): the ROM
      // tail (DD20) unconditionally does PCHL CODFL_RUN when AUTOSTART is
      // non-zero, which would jump to 0. Clear it so control returns to BASIC.
      // (AUTOSTART itself is set by the command parser / snapshot; we only
      // remove it here when it would crash, never force it on.)
      if (start === 0 && this.cpu.memory_read_byte(0xbea3) !== 0) {
        this.cpu.memory_write_byte(0xbea3, 0x00);
      }
      this.memory.transfer(begin, end, data, BLOAD_HEADER_SIZE);
    } catch {
      return false;
    }
    return true;
  }

  cload(data) {
    assertInstance(data, DataView, 'STORAGE: Param DATA is not DataView');

    if (data.byteLength < CLOAD_HEADER_SIZE || data.getUint8(0x09) !== 0xd3) {
      return false;
    }

    const begin = this.cpu.memory_read_word(0x0243),
      end = begin + data.byteLength - CLOAD_HEADER_SIZE;

    if (end > 0xffff || end < begin) {
      return false;
    }

    try {
      this.memory.transfer(0xbe92, 0xbe97, data, 0x0a);
      this.cpu.memory_write_word(0x0245, end);
      // FILE_TYPE = 0xD3 (BASIC file), as the ROM CLOAD entry does (E535/E537).
      this.cpu.memory_write_byte(0xbe87, 0xd3);
      // BASFL_ORG / BASFL_END, as the ROM CLOAD entry does (E53D / E543).
      this.cpu.memory_write_word(0xbe88, begin);
      this.cpu.memory_write_word(0xbe8a, end);
      this.memory.transfer(begin, end, data, 0x10);
    } catch {
      return false;
    }
    return true;
  }

  set_e3_snapshot(data) {
    assertInstance(data, DataView, 'PROFILE: Param DATA is not DataView');

    if (data.byteLength < E3_SNAPSHOT_SIZE) {
      throw new RangeError(
        `STORAGE: Emulator 3000 snapshot is truncated (${data.byteLength} of ${E3_SNAPSHOT_SIZE} bytes)`
      );
    }

    let offset = 0x240;

    this.io.restart();
    // A snapshot is a machine that has already performed I/O writes, so the initial ROM
    // mapping of RESET is not armed and the memory restored below is RAM (P2.17).
    this.io.initial_rom_mapping = false;
    offset = this.memory.transfer(0x0000, 0xbfff, data, offset);
    offset = this.memory.transfer(0xc000, 0xffff, data, offset, this.memory.get_rom_page(), 'burn');
    offset = this.memory.transfer(0x4000, 0x7fff, data, offset + 0x29, this.memory.get_vram_page());

    //PPI1
    this.io.ports[0xc0] = data.getUint8(offset + 0x22);
    this.io.ports[0xc1] = data.getUint8(offset + 0x26);
    this.io.ports[0xc2] = data.getUint8(offset + 0x2a);
    // The i8255A CWR is write-only.
    //this.io.ports[0xC3] = data.getUint8(offset + 0x34);

    //PPI2
    this.io.ports[0xd0] = data.getUint8(offset + 0x44);
    this.io.ports[0xd1] = data.getUint8(offset + 0x48);
    this.io.ports[0xd2] = data.getUint8(offset + 0x4c);
    // The i8255A CWR is write-only.
    //this.io.ports[0xD3] = data.getUint8(offset + 0x56);

    // The ports above are written raw (an .e3 image has no decoded replay), so the level of
    // the emitter line has to be published before the beeper starts over: otherwise it would
    // keep the level of the RESET ports and swallow the first change of the restored machine
    // (CODE_REVIEW.md P3.25).
    this.io.updateSound();

    this.cpu.restart();
    // See set_snapshot(): the shared Clock is back at zero, so the beeper has to follow.
    this.io.beeper.restart();
    this.cpu.set_state({
      A: data.getUint8(0x1ba),
      F: data.getUint8(0x1be),
      B: data.getUint8(0x1c2),
      C: data.getUint8(0x1c6),
      D: data.getUint8(0x1ca),
      E: data.getUint8(0x1ce),
      H: data.getUint8(0x1d2),
      L: data.getUint8(0x1d6),
      SP: data.getUint16(0x1db, true),
      PC: data.getUint16(0x1e1, true),
    });
  }

  set_snapshot(data) {
    // Files arrive as a DataView and `get_snapshot()` returns a Uint8Array; accept both (and a
    // bare ArrayBuffer) so a round-trip needs no manual wrapping (P3.33, lviv-4y4).
    if (ArrayBuffer.isView(data) && !(data instanceof DataView)) {
      data = new DataView(data.buffer, data.byteOffset, data.byteLength);
    } else if (data instanceof ArrayBuffer) {
      data = new DataView(data);
    }

    assertInstance(data, DataView, 'STORAGE: Param DATA is not DataView or Uint8Array');

    if (data.byteLength < SNAPSHOT_SIZE) {
      throw new RangeError(
        `STORAGE: Snapshot is truncated (${data.byteLength} of ${SNAPSHOT_SIZE} bytes)`
      );
    }

    // Extended RAM pages are appended after the legacy image (P3.33, lviv-4y4). Their count
    // must match this machine exactly: more pages than the machine has would be lost silently,
    // and a mismatched count means the image is not the layout it claims to be. Checked before
    // the machine is touched, like the truncation above. A tail shorter than one page is not
    // extended RAM - the bundled .sav dumps carry a few trailing bytes the old loader ignored,
    // and still does.
    const extended_bytes = data.byteLength - SNAPSHOT_SIZE;
    const machine_extended_bytes = this.memory.get_extended_page_count() * 0x4000;
    const has_extended = extended_bytes === machine_extended_bytes && extended_bytes > 0;

    if (extended_bytes >= 0x4000 && !has_extended) {
      throw new RangeError(
        `STORAGE: Snapshot carries ${extended_bytes} bytes of extended RAM, this machine has ${machine_extended_bytes}`
      );
    }

    let offset = 0x11;

    this.io.restart();
    // A snapshot is a machine that has already performed I/O writes, so the initial ROM
    // mapping of RESET is not armed and the memory restored below is RAM (P2.17).
    this.io.initial_rom_mapping = false;
    offset = this.memory.transfer(0x0000, 0xbfff, data, offset);
    offset = this.memory.transfer(0xc000, 0xffff, data, offset, this.memory.get_rom_page(), 'burn');
    offset = this.memory.transfer(0x4000, 0x7fff, data, offset, this.memory.get_vram_page());

    // The extended pages follow the legacy image (see the size check above). A legacy
    // snapshot carries none, and its machine had no such RAM - zero the pages rather than
    // leaving whatever the live machine happened to hold (P3.33, lviv-4y4).
    if (has_extended) {
      this.memory.restore_extended_pages(data, SNAPSHOT_SIZE);
    } else {
      this.memory.clear_extended_pages();
    }

    // Every address that selects no device (0x00..0xBF, 0xE0..0xEF) is dropped by the
    // decoding, so this replays exactly the state of the devices the machine has -
    // including the port 0xF0 latch of the PK-02 board, which the old address mask used
    // to fold onto the keyboard PPI (P2.14). The raw access is deliberate: a replay is not
    // a CPU I/O cycle, so it must not deadlock the machine on the ports below 0xC0 (P2.19).
    for (let port = 0x00; port <= 0xff; port++) {
      this.io.write_port(port, data.getUint8(offset++));
    }

    // Palette fix: because port 0xC1 is write-only by default, the snapshot
    // stores 0xFF instead of the real palette value. Set the default palette
    // to work around this.
    if (this.io.read_port(this.io.PALETTE_PORT) === 0xff) {
      this.io.write_port(this.io.PALETTE_PORT, 0x8f);
    }

    this.cpu.restart();
    // The CPU restart resets the shared Clock, so the beeper starts over after it and
    // measures its segments from the new frame boundary; it takes the level the replayed
    // ports hold, which IO has just published (CODE_REVIEW.md P3.18, P3.25).
    this.io.beeper.restart();
    this.cpu.set_state({
      B: data.getUint8(offset + 0x00),
      C: data.getUint8(offset + 0x01),
      D: data.getUint8(offset + 0x02),
      E: data.getUint8(offset + 0x03),
      H: data.getUint8(offset + 0x04),
      L: data.getUint8(offset + 0x05),
      A: data.getUint8(offset + 0x06),
      F: data.getUint8(offset + 0x07),
      SP: data.getUint16(offset + 0x08, true),
      PC: data.getUint16(offset + 0x0a, true),
    });
  }

  get_snapshot() {
    // Header of the form: LVOV/DUMP/2.0/H+\0. The legacy layout (header, 64 KiB window,
    // video RAM, ports, CPU) keeps its historical offsets; the extended RAM pages of the
    // PK-02 map are appended after the CPU state, so an older loader can still read the
    // base machine out of an extended snapshot (P3.33, lviv-4y4).
    const header = [
      0x4c, 0x56, 0x4f, 0x56, 0x2f, 0x44, 0x55, 0x4d, 0x50, 0x2f, 0x32, 0x2e, 0x30, 0x2f, 0x48,
      0x2b, 0x00,
    ];
    const memory = this.memory.get_state();
    const extended = memory.subarray(0x14000);
    const data = new Uint8Array(SNAPSHOT_SIZE + extended.byteLength);

    data.set(header, 0);
    data.set(memory.subarray(0, 0x14000), header.length);

    let offset = header.length + 0x14000;
    data.set(this.io.get_state(), offset);
    offset += 0x100;

    const cpu_state = this.cpu.get_state();

    data[offset++] = (cpu_state.BC & 0xff00) >> 8; //B
    data[offset++] = cpu_state.BC & 0x00ff; //C
    data[offset++] = (cpu_state.DE & 0xff00) >> 8; //D
    data[offset++] = cpu_state.DE & 0x00ff; //E
    data[offset++] = (cpu_state.HL & 0xff00) >> 8; //H
    data[offset++] = cpu_state.HL & 0x00ff; //L
    data[offset++] = (cpu_state.AF & 0xff00) >> 8; //A
    data[offset++] = cpu_state.AF & 0x00ff; //F
    data[offset++] = cpu_state.SP & 0x00ff; //SP
    data[offset++] = (cpu_state.SP & 0xff00) >> 8;
    data[offset++] = cpu_state.PC & 0x00ff; //PC
    data[offset++] = (cpu_state.PC & 0xff00) >> 8;

    data.set(extended, offset);
    return data;
  }
}
