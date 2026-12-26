import type { StoryTone } from '../engine/types';

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playToneFeedback(
  tone: StoryTone,
  kind: 'start' | 'action' | 'success' | 'blocked' | 'hint',
  muted: boolean
): void {
  if (muted) return;
  try {
    const ctx = getCtx();
    if (!ctx) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    const baseByTone: Record<StoryTone, number> = {
      horror: 118,
      detective: 240,
      comedy: 420,
    };
    const base = baseByTone[tone];
    const now = ctx.currentTime;

    osc.type =
      tone === 'horror' ? 'sawtooth' : tone === 'detective' ? 'triangle' : 'sine';

    if (kind === 'blocked') {
      osc.frequency.setValueAtTime(base * 0.72, now);
      osc.frequency.exponentialRampToValueAtTime(base * 0.5, now + 0.16);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.2);
      return;
    }

    if (kind === 'success' || kind === 'start') {
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.4, now + 0.14);
    } else if (kind === 'hint') {
      osc.frequency.setValueAtTime(base * 1.25, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.55, now + 0.12);
    } else {
      osc.frequency.setValueAtTime(base * 1.05, now);
    }

    gain.gain.setValueAtTime(tone === 'horror' ? 0.025 : 0.035, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  } catch {
    // ignore Web Audio autoplay errors
  }
}
