// PC-01 "Lviv" CPU wrapper around the vendored Intel 8080 core.
//
// The opcode implementation lives in `src/vendor/i8080-js.js`; its body is kept
// unmodified (apart from a provenance header and the ESM export) so it can be updated
// from upstream by replacing the file.
// Everything machine-specific lives here: dependency injection, the trap-aware opcode
// fetch, the shared Clock accounting, the halted/idle states and the snapshot host API.
//
// Intel 8080 (KR580VM80A) core: https://github.com/begoon/i8080-js
// Copyright (C) 2012 Alexander Demin <alexander@demin.ws>
// Copyright (C) 2014 Oleg Dolgaryov <o.dolgarev@gmail.com>
//
// This program is free software; you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3, or (at your option)
// any later version.

import { Config } from './config.js';
import { Memory } from './memory.js';
import { IO } from './io.js';
import { Traps } from './traps.js';
import { Clock } from './clock.js';
import { assertInstance } from './utils/assert.js';
import { I8080 as CoreI8080 } from './vendor/i8080-js.js';

const NOPE_OPTCODE = 0x00;
const UNDEF_OPTCODE = 0x100;

export function I8080(config, memory, io, traps, clock) {
  assertInstance(config, Config, 'CPU: Invalid CONFIG object');
  assertInstance(memory, Memory, 'CPU: Invalid MEMORY object');
  assertInstance(io, IO, 'CPU: Invalid IO object');
  assertInstance(traps, Traps, 'CPU: Invalid TRAPS object');
  assertInstance(clock, Clock, 'CPU: Invalid CLOCK object');

  CoreI8080.call(this, memory, io);

  this.config = config;
  this.traps = traps;
  this.clock = clock;

  // The upstream core allocates a normal array; a typed array masks the register writes
  // and keeps the register file compact.
  this.regs = new Uint8Array(8);

  // These are own properties of the upstream core. Overwrite the ones that must go
  // through the PC-01 implementation; deleting them would put the hot CPU object into
  // V8 dictionary mode and make every property access an order of magnitude slower.
  // The core's execute() resolves them through `this`, so the replacements are used.
  this.memory_read_byte = I8080.prototype.memory_read_byte;
  this.memory_write_byte = I8080.prototype.memory_write_byte;
  this.memory_read_word = I8080.prototype.memory_read_word;
  this.memory_write_word = I8080.prototype.memory_write_word;
  this.instruction = I8080.prototype.instruction;
  this.jump = I8080.prototype.jump;

  const core_execute = this.execute.bind(this);

  this.execute = function (opcode) {
    if (!Number.isInteger(opcode) || opcode < 0 || opcode > 0xff) {
      const hex = Number.isInteger(opcode) ? opcode.toString(16) : String(opcode);
      throw new Error(`I8080: Oops! Unhandled opcode ${hex}`);
    }

    const cpu_cycles = core_execute(opcode);

    if (opcode === 0x76) {
      this.halt(true);
    }

    this.clock.addCycles(cpu_cycles);
    return cpu_cycles;
  };

  this.init();
}

I8080.prototype.init = function () {
  this.restart();
};

I8080.prototype.restart = function () {
  this.sp = 0;
  this.pc = 0;
  this.iff = 0;

  this.sf = 0;
  this.pf = 0;
  this.hf = 0;
  this.zf = 0;
  this.cf = 0;

  this.regs.fill(0);

  this.halt(false);
  this.idle(false);

  this.clock.restart();
};

I8080.prototype.get_af = function () {
  return (this.a() << 8) + this.store_flags();
};

I8080.prototype.get_sp = function () {
  return this.rp(6);
};

I8080.prototype.get_pc = function () {
  return this.pc;
};

I8080.prototype.get_optcode = function () {
  let opcode = UNDEF_OPTCODE;

  if (this.traps.has(this.pc)) {
    // If a trap is defined for the current program counter, execute it.
    const dummy_opcode = this.traps.handle(this.pc);
    if (Number.isInteger(dummy_opcode)) {
      opcode = dummy_opcode;
    }
  }

  // If the opcode is still undefined (either no trap or trap returned UNDEF_OPTCODE),
  // then read the byte directly from memory at the current program counter.
  if (opcode === UNDEF_OPTCODE) {
    opcode = this.memory_read_byte(this.pc);
  }

  // Increment the program counter for the next instruction.
  this.pc = ++this.pc & 0xffff;
  return opcode;
};

I8080.prototype.get_state = function () {
  return {
    BC: this.bc(),
    DE: this.de(),
    HL: this.hl(),
    AF: this.get_af(),
    PC: this.get_pc(),
    SP: this.get_sp(),
    IFF: this.iff,
  };
};

I8080.prototype.set_state = function (regs) {
  if ('B' in regs) {
    this.set_b(regs.B);
  }

  if ('C' in regs) {
    this.set_c(regs.C);
  }

  if ('D' in regs) {
    this.set_d(regs.D);
  }

  if ('E' in regs) {
    this.set_e(regs.E);
  }

  if ('H' in regs) {
    this.set_h(regs.H);
  }

  if ('L' in regs) {
    this.set_l(regs.L);
  }

  if ('A' in regs) {
    this.set_a(regs.A);
  }

  if ('F' in regs) {
    this.retrieve_flags(regs.F);
  }

  if ('PC' in regs) {
    this.pc = regs.PC & 0xffff;
  }

  if ('SP' in regs) {
    this.sp = regs.SP & 0xffff;
  }

  if ('IFF' in regs) {
    this.iff = regs.IFF & 0xff;
  }
};

I8080.prototype.memory_read_byte = function (addr) {
  return this.memory.read(addr);
};

I8080.prototype.memory_write_byte = function (addr, w8) {
  this.memory.write(addr, w8);
};

I8080.prototype.memory_read_word = function (addr) {
  return this.memory_read_byte(addr) | (this.memory_read_byte(addr + 1) << 8);
};

I8080.prototype.memory_write_word = function (addr, w16) {
  this.memory_write_byte(addr, w16);
  this.memory_write_byte(addr + 1, w16 >> 8);
};

I8080.prototype.instruction = function () {
  return this.execute(this.is_idle || this.is_halted ? 0x00 : this.get_optcode());
};

I8080.prototype.jump = function (addr) {
  this.pc = addr & 0xffff;
};

I8080.prototype.run = function (frame_cycles) {
  this.clock.startFrame();

  let cycles = 0;
  while (cycles < frame_cycles) {
    cycles += this.instruction();
  }

  return cycles;
};

I8080.prototype.gosub = function (addr) {
  let cycles = 0;
  const ret_pc = this.pc;

  this.call(addr & 0xffff);

  do {
    cycles += this.execute(this.get_optcode());
  } while (this.pc !== ret_pc);

  return cycles;
};

I8080.prototype.halt = function (state = !this.is_halted) {
  this.is_halted = state;
};

I8080.prototype.idle = function (state = !this.is_idle) {
  this.is_idle = state;
};

I8080.prototype.getNopeOptcode = function () {
  return NOPE_OPTCODE;
};

I8080.prototype.getUndefOptcode = function () {
  return UNDEF_OPTCODE;
};
