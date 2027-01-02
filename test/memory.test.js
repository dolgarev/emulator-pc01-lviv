import { describe, it, expect, vi } from 'vitest';
import { createCore } from './helpers.js';

describe('Memory', () => {
  it('reads back what was written to RAM', () => {
    const { memory } = createCore();

    memory.write(0x1234, 0xab);

    expect(memory.read(0x1234)).toBe(0xab);
  });

  it('keeps the RAM pages independent', () => {
    const { memory } = createCore();

    memory.write(0x0100, 0x11); // page 0
    memory.write(0x4100, 0x22); // page 1
    memory.write(0x8100, 0x33); // page 2

    expect(memory.read(0x0100)).toBe(0x11);
    expect(memory.read(0x4100)).toBe(0x22);
    expect(memory.read(0x8100)).toBe(0x33);
  });

  it('does not write into the ROM page', () => {
    const { memory } = createCore();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    memory.write(0xc000, 0x11);

    expect(memory.read(0xc000)).toBe(0x00);
    log.mockRestore();
  });

  it('peek() and poke() are non-contending debugger accesses (B5)', () => {
    const { memory, clock, contention } = createCore(undefined, { wait_states: true });

    memory.write(0x1234, 0xab);
    const pending = contention.pending;
    const cycles = clock.totalCycles;

    expect(memory.peek(0x1234)).toBe(0xab);
    expect(memory.poke(0x1234, 0xcd)).toBe(true);
    expect(memory.peek(0x1234)).toBe(0xcd);

    // Neither the read nor the write charged the wait-state arbiter or the clock.
    expect(contention.pending).toBe(pending);
    expect(clock.totalCycles).toBe(cycles);
  });

  it('poke() reports a rejected write to the read-only ROM page (B15)', () => {
    const { memory, contention } = createCore(undefined, { wait_states: true });
    const pending = contention.pending;

    expect(memory.poke(0xc000, 0x5a)).toBe(false);
    expect(memory.peek(0xc000)).toBe(0x00);
    expect(contention.pending).toBe(pending);
  });

  it('restart() clears the RAM pages', () => {
    const { memory } = createCore();
    memory.write(0x0100, 0x55);

    memory.restart();

    expect(memory.read(0x0100)).toBe(0x00);
  });

  it('maps the ROM into all four banks until the first I/O write (P2.17)', () => {
    const { io, memory } = createCore();
    const rom = memory.get_rom_page();
    const banks = [0x0000, 0x4000, 0x8000, 0xc000];
    const read = () => banks.map((addr) => memory.read(addr));

    rom.burn(0x0000, 0xc3); // the reset vector of rom-1990.bin
    io.restart(); // RESET arms the initial-reset flip-flop

    expect(read()).toEqual([0xc3, 0xc3, 0xc3, 0xc3]);

    // A write is lost in that state: the ROM is mapped and the EPROM is not writable.
    memory.write(0x0000, 0x11);

    // The ROM's own first instruction: a dummy write to a port that selects no device.
    io.output(0x00, 0x00);

    expect(read()).toEqual([0x00, 0x00, 0x00, 0xc3]);
  });

  it('boots from the reset vector instead of running through empty RAM (P2.17)', () => {
    const { io, memory, cpu } = createCore();
    const rom = memory.get_rom_page();

    // rom-1990.bin: 0x0000 is `JMP 0xE000`, and 0xE000 (ROM offset 0x2000) is `OUT 00H`.
    rom.burn(0x0000, 0xc3);
    rom.burn(0x0001, 0x00);
    rom.burn(0x0002, 0xe0);
    rom.burn(0x2000, 0xd3);
    rom.burn(0x2001, 0x00);

    io.restart();
    cpu.restart();

    cpu.instruction(); // JMP 0xE000 - a low address answers the ROM, not empty RAM
    expect(cpu.pc).toBe(0xe000);

    cpu.instruction(); // the dummy OUT clears the flip-flop on its own

    expect(io.initial_rom_mapping).toBe(false);
    expect(memory.read(0x0000)).toBe(0x00); // the RAM is back
  });

  it('transfer() copies an Array and returns the new offset', () => {
    const { memory } = createCore();

    const offset = memory.transfer(0x0100, 0x0102, [1, 2, 3], 0);

    expect(offset).toBe(3);
    expect([memory.read(0x0100), memory.read(0x0101), memory.read(0x0102)]).toEqual([1, 2, 3]);
  });

  it('transfer() copies a DataView honouring the offset', () => {
    const { memory } = createCore();
    const data = new DataView(new Uint8Array([9, 8, 7, 6]).buffer);

    const offset = memory.transfer(0x0200, 0x0201, data, 1);

    expect(offset).toBe(3);
    expect([memory.read(0x0200), memory.read(0x0201)]).toEqual([8, 7]);
  });

  it('transfer() throws a TypeError for an unsupported data type', () => {
    const { memory } = createCore();

    expect(() => memory.transfer(0x0100, 0x0101, 'nope')).toThrow(TypeError);
  });

  it('transfer() throws a RangeError on bad bounds or overflow', () => {
    const { memory } = createCore();

    expect(() => memory.transfer(0x0200, 0x0100, [1])).toThrow(RangeError);
    expect(() =>
      memory.transfer(0x0100, 0x01ff, new DataView(new Uint8Array(4).buffer), 0)
    ).toThrow(RangeError);
  });

  it('get_state() dumps RAM plus video memory', () => {
    const { memory } = createCore();

    expect(memory.get_state()).toHaveLength(0x10000 + 0x4000);
    expect(memory.get_extended_page_count()).toBe(0);
  });

  it('get_state() appends the extended pages on the PK-02 map', () => {
    const { memory } = createCore('standard_extended');

    expect(memory.get_state()).toHaveLength(0x10000 + 0x4000 + 0x10000);
    expect(memory.get_extended_page_count()).toBe(4);
  });

  it('exposes a writable video-memory page', () => {
    const { memory } = createCore();
    const vram = memory.get_vram_page();

    vram.write(0x4000, 0x5a);

    expect(vram.read(0x4000)).toBe(0x5a);
  });

  it('builds the page layout for every supported memory map', () => {
    const { memory } = createCore();

    // Three RAM banks + ROM + video RAM; extended maps add four pages per bank.
    expect(memory.createMemoryPages(80)).toHaveLength(5);
    expect(memory.createMemoryPages(144)).toHaveLength(9);
    expect(memory.createMemoryPages(256)).toHaveLength(21);

    // Legacy aliases resolve to the standard map.
    expect(memory.createMemoryPages('default')).toHaveLength(5);
    expect(memory.createMemoryPages('standard')).toHaveLength(5);

    expect(() => memory.createMemoryPages(42)).toThrow();
  });

  it('switches the four extended pages through port 0xF0 in standard_extended (P2.27)', () => {
    const { io, memory } = createCore('standard_extended');

    expect(memory.mem_map).toBe(144);
    expect(memory.pages).toHaveLength(9);

    // With the extended-memory bit clear, the top window is still the ROM.
    expect(memory.poke(0xc000, 0xaa)).toBe(false);

    // Values 4-7 enable the extended bank and pick one of its four 16 KiB pages.
    const pages = [0x11, 0x22, 0x33, 0x44];
    pages.forEach((value, index) => {
      io.output(io.EXTENDED_MODE_PORT, 4 + index);
      expect(memory.poke(0xc000, value)).toBe(true);
    });

    pages.forEach((value, index) => {
      io.output(io.EXTENDED_MODE_PORT, 4 + index);
      expect(memory.read(0xc000)).toBe(value);
    });
  });

  it('ignores port 0xF0 in the serial profiles (P2.27)', () => {
    for (const profile of ['standard', 'standard_fixed']) {
      const { io, memory } = createCore(profile);

      expect(memory.mem_map).toBe(80);
      expect(memory.pages).toHaveLength(5);

      io.output(io.EXTENDED_MODE_PORT, 4);
      expect(memory.poke(0xc000, 0xaa)).toBe(false);
    }
  });
});
