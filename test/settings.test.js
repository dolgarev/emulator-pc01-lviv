import { describe, it, expect } from 'vitest';
import { Settings } from '../src/settings.js';

// The freeze split is the decided contract (lviv-egc): the top level is frozen,
// nested sections stay mutable because runtime tweaks and Config.set_frame() use them.
describe('Settings freeze contract', () => {
  it('freezes the top level', () => {
    const settings = new Settings('standard');

    expect(Object.isFrozen(settings)).toBe(true);
    expect(() => {
      settings.cpu = {};
    }).toThrow(TypeError);
    expect(() => {
      settings.extra_section = {};
    }).toThrow(TypeError);
  });

  it('keeps nested sections mutable by design', () => {
    const settings = new Settings('standard');

    settings.cpu.speed_factor = 0.5;
    settings.beeper.speaker_model = 'piezo';

    expect(settings.cpu.speed_factor).toBe(0.5);
    expect(settings.beeper.speaker_model).toBe('piezo');
  });

  it('does not leak nested mutations into other instances', () => {
    const first = new Settings('standard');
    const second = new Settings('standard');

    first.cpu.speed_factor = 0.5;

    expect(second.cpu.speed_factor).toBe(1.0);
  });
});
