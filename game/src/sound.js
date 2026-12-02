// Tiny WebAudio blips, generated in code — no sound files, nothing loaded.
// The context is created on the first user gesture (unlock), and every effect
// is a short oscillator sweep. If WebAudio is missing or blocked, the game
// simply stays silent.

export function createSound() {
  let context = null;

  function unlock() {
    if (context) {
      if (context.state === 'suspended') context.resume();
      return;
    }
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (AudioCtor) context = new AudioCtor();
    } catch {
      context = null;
    }
  }

  function blip(from, to, seconds, type, gain) {
    if (!context) return;
    const t = context.currentTime;
    const osc = context.createOscillator();
    const amp = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + seconds);
    amp.gain.setValueAtTime(gain, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(amp);
    amp.connect(context.destination);
    osc.start(t);
    osc.stop(t + seconds);
  }

  return {
    unlock,
    /** A soft tick when a power-up lands. */
    power() { blip(660, 990, 0.14, 'triangle', 0.12); },
    /** A bright ping on a graze — the risk that pays. */
    graze() { blip(1180, 1560, 0.07, 'sine', 0.07); },
    /** A low thud when the ship is hit. */
    hit() { blip(180, 60, 0.25, 'sawtooth', 0.16); },
    /** A falling sweep at game over. */
    over() { blip(520, 90, 0.7, 'triangle', 0.14); },
  };
}
