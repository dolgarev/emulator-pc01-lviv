import { Emulator } from './emulator.js';
import { AudioSink } from './audioSink.js';

document.addEventListener('DOMContentLoaded', async () => {
  const emulator = new Emulator();
  await emulator.initAsync();
  emulator.run();

  // Modern browsers require user interaction to resume audio. The activator
  // removes both listeners on the first gesture so it cannot run twice.
  const audioActivator = function () {
    document.removeEventListener('click', audioActivator);
    document.removeEventListener('keydown', audioActivator);

    const context = AudioSink.activate();
    if (context?.state === 'suspended') {
      context.resume().catch((error) => {
        console.error('MAIN: AudioContext resume failed', error);
      });
    }
  };

  document.addEventListener('click', audioActivator, { once: true });
  document.addEventListener('keydown', audioActivator, { once: true });
});
