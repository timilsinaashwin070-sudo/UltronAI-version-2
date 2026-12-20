export type TimerStatus = 'running' | 'paused' | 'ringing' | 'completed';

export interface JarvisTimer {
  id: string;
  label: string;
  durationSeconds: number;
  remainingSeconds: number;
  endsAtMs: number | null;
  status: TimerStatus;
  createdAtMs: number;
}

const TIMERS_STORAGE_KEY = 'jarvis_timers_v1';

export function loadTimers(): JarvisTimer[] {
  try {
    const raw = localStorage.getItem(TIMERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed
      .filter((t): t is JarvisTimer => Boolean(t && typeof t.id === 'string' && typeof t.durationSeconds === 'number'))
      .map((t) => {
        if (t.status === 'running' && typeof t.endsAtMs === 'number') {
          const left = Math.max(0, Math.ceil((t.endsAtMs - now) / 1000));
          if (left <= 0) {
            return { ...t, remainingSeconds: 0, endsAtMs: null, status: 'ringing' as const };
          }
          return { ...t, remainingSeconds: left };
        }
        return t;
      });
  } catch {
    return [];
  }
}

export function saveTimers(timers: JarvisTimer[]): void {
  try {
    localStorage.setItem(TIMERS_STORAGE_KEY, JSON.stringify(timers.slice(0, 12)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getTimerRemainingSeconds(timer: JarvisTimer, nowMs = Date.now()): number {
  if (timer.status === 'running' && timer.endsAtMs !== null) {
    return Math.max(0, Math.ceil((timer.endsAtMs - nowMs) / 1000));
  }
  return Math.max(0, Math.round(timer.remainingSeconds));
}

export function formatTimerClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTimerWords(totalSeconds: number): string {
  const clamped = Math.max(1, Math.round(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const parts: string[] = [];
  if (hrs > 0) parts.push(`${hrs} ${hrs === 1 ? 'hour' : 'hours'}`);
  if (mins > 0) parts.push(`${mins} ${mins === 1 ? 'minute' : 'minutes'}`);
  if (secs > 0 || parts.length === 0) parts.push(`${secs} ${secs === 1 ? 'second' : 'seconds'}`);
  return parts.join(' ');
}

let sharedAudioCtx: AudioContext | null = null;
let ringtoneLoopTimer: number | null = null;
let ringtoneAutoStopTimer: number | null = null;

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export function unlockTimerAudioContext(): void {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.01);
  } catch {
    // Ignore audio context restriction errors
  }
}

export function playTimerAlarmChime(): void {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const notes = [880, 1174.66, 880, 1174.66, 1567.98];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.14;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.42, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.13);
    });
  } catch {
    // Ignore audio context errors if blocked
  }
}

export function startTimerRingtoneLoop(label = 'Timer'): void {
  if (typeof window === 'undefined') return;
  const native = (
    window as unknown as {
      UltronNative?: { playTimerRingtone?: (lbl: string) => boolean };
    }
  ).UltronNative;

  if (native?.playTimerRingtone) {
    native.playTimerRingtone(label);
    return;
  }

  if (ringtoneLoopTimer !== null) return;
  playTimerAlarmChime();
  ringtoneLoopTimer = window.setInterval(() => {
    playTimerAlarmChime();
  }, 1250);

  if (ringtoneAutoStopTimer !== null) {
    window.clearTimeout(ringtoneAutoStopTimer);
  }
  ringtoneAutoStopTimer = window.setTimeout(() => {
    stopTimerRingtoneLoop();
  }, 60000);
}

export function stopTimerRingtoneLoop(): void {
  if (typeof window === 'undefined') return;
  if (ringtoneLoopTimer !== null) {
    window.clearInterval(ringtoneLoopTimer);
    ringtoneLoopTimer = null;
  }
  if (ringtoneAutoStopTimer !== null) {
    window.clearTimeout(ringtoneAutoStopTimer);
    ringtoneAutoStopTimer = null;
  }
  const native = (
    window as unknown as {
      UltronNative?: { stopTimerAlarm?: () => boolean };
    }
  ).UltronNative;
  native?.stopTimerAlarm?.();
}

