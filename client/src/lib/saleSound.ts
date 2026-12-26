const MUTE_KEY = 'elo_admin_sale_sound_muted';
let audio: AudioContext | null = null;

function getAudio(): AudioContext | null {
  if (typeof window === 'undefined' || !window.AudioContext) return null;
  audio ??= new AudioContext();
  return audio;
}

/** Browsers only allow sound after the first interaction with the page. */
export function unlockSaleSound(): void {
  void getAudio()?.resume().catch(() => {});
}

export function isSaleSoundMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSaleSoundMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Preference simply will not persist
  }
}

/** Short three-note chime. */
export function playSaleSound(): void {
  const ctx = getAudio();
  if (!ctx || ctx.state !== 'running') return;
  [880, 1108.73, 1318.51].forEach((frequency, i) => {
    const start = ctx.currentTime + i * 0.16;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.3, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.6);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.65);
  });
}
