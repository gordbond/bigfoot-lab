// Square-wave beeps for the 8-bit feel. The audio context must be created from
// a tap. (iPhones mute Web Audio when the silent switch is on.)
export interface Beeper {
  beep(freq: number, ms?: number): void;
  /** Tones one after another. */
  melody(freqs: number[], stepMs?: number): void;
  close(): void;
}

export function createBeeper(): Beeper {
  const context = new AudioContext();
  void context.resume();
  const beep = (freq: number, ms = 70, delayMs = 0): void => {
    const start = context.currentTime + delayMs / 1000;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'square';
    oscillator.frequency.value = freq;
    gain.gain.setValueAtTime(0.12, start);
    gain.gain.setValueAtTime(0, start + ms / 1000);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + ms / 1000 + 0.02);
  };
  return {
    beep: (freq, ms) => beep(freq, ms),
    melody: (freqs, stepMs = 110) => freqs.forEach((f, i) => beep(f, stepMs - 15, i * stepMs)),
    close: () => void context.close(),
  };
}
