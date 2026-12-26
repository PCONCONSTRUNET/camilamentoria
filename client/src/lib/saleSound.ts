const MUTE_KEY = 'elo_admin_sale_sound_muted';
let audio: AudioContext | null = null;

function getAudio(): AudioContext | null {
  if (typeof window === 'undefined' || !window.AudioContext) return null;
  audio ??= new AudioContext();
  return audio;
}

/** Browsers only allow sound after an interaction with the page. Resolves to whether it is allowed. */
export async function unlockSaleSound(): Promise<boolean> {
  const ctx = getAudio();
  if (!ctx) return false;
  if (ctx.state !== 'running') {
    // Without a prior interaction resume() may stay pending forever
    await Promise.race([
      ctx.resume().catch(() => {}),
      new Promise((resolve) => window.setTimeout(resolve, 400)),
    ]);
  }
  return (ctx.state as string) === 'running';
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

/** Three-note chime played twice. Resolves to false when the browser blocked it. */
export async function playSaleSound(): Promise<boolean> {
  const ctx = getAudio();
  if (!ctx || !(await unlockSaleSound())) return false;
  const notes = [880, 1108.73, 1318.51];
  for (let i = 0; i < notes.length * 2; i += 1) {
    const start = ctx.currentTime + 0.05 + i * 0.17 + (i >= notes.length ? 0.45 : 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = notes[i % notes.length];
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.8, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.6);
  }
  return true;
}
