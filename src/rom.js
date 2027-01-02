import { Config } from './config.js';
import { assertInstance } from './utils/assert.js';

export class Rom {
  constructor(config, memory) {
    assertInstance(config, Config, 'ROM: Invalid CONFIG object');
    this.config = config;

    if (typeof memory?.get_rom_page !== 'function') {
      throw new Error('ROM: Invalid memory instance');
    }
    this.rom_page = memory.get_rom_page();

    this.prev_short_name = void 0;
  }

  async init() {
    await this.set(this.config.rom.image);
  }

  async restart() {
    await this.set(this.prev_short_name);
  }

  async set(short_name) {
    if (!(short_name in this.images)) {
      throw new Error('ROM: Selected invalid ROM image');
    }

    // Load binary if not loaded yet
    if (!this.images[short_name].data) {
      try {
        // Resolved against the deployed base so subpath hosting works (lviv-jsa);
        // BASE_URL defaults to '/' and carries a trailing slash.
        const response = await fetch(`${import.meta.env.BASE_URL}data/rom-${short_name}.bin`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        const buffer = await response.arrayBuffer();
        this.images[short_name].data = new Uint8Array(buffer);
      } catch (e) {
        console.error('Failed to load ROM image:', e);
        throw new Error(`ROM: Failed to load image ${short_name}`, { cause: e });
      }
    }

    this.prev_short_name = short_name;

    const rom_image = this.images[short_name].data,
      rom_page = this.rom_page;

    for (let i = 0, l = rom_image.length; i < l; i++) {
      rom_page.burn(i, rom_image[i]);
    }
  }

  images = {
    1990: {
      full_name: '1990',
      description: 'Стандартное ПЗУ образца 1990 года.',
      version: 1,
      data: null, // Will be loaded dynamically
    },
  };
}
