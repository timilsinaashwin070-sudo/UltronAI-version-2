import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceLang } from '../lib/firebase';

export type VoiceTone = 'sigma_male' | 'standard';

export const VOICE_TONE_STORAGE_KEY = 'jarvis_voice_tone_v1';

export function loadVoiceTone(): VoiceTone {
  try {
    const val = localStorage.getItem(VOICE_TONE_STORAGE_KEY);
    return val === 'standard' ? 'standard' : 'sigma_male';
  } catch {
    return 'sigma_male';
  }
}

export function saveVoiceTone(tone: VoiceTone): void {
  try {
    localStorage.setItem(VOICE_TONE_STORAGE_KEY, tone);
  } catch {
    // Ignore storage quota errors
  }
}

interface SpeechRecognitionAlternative {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResult {
  isFinal: boolean;
  0: SpeechRecognitionAlternative;
}

interface SpeechRecognitionResultList {
  length: number;
  [index: number]: SpeechRecognitionResult;
}

interface SpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}

interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: Event & { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface UltronNativeVoiceBridge {
  isNativeVoiceAvailable?: () => boolean;
  startNativeListening?: (lang: string, continuous: boolean) => boolean;
  stopNativeListening?: () => void;
  speak?: (text: string, lang: string, sigmaMale: boolean) => void;
  stopSpeaking?: () => void;
}

function getNativeVoiceBridge(): UltronNativeVoiceBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  const native = (window as unknown as { UltronNative?: UltronNativeVoiceBridge }).UltronNative;
  if (native?.startNativeListening && native.isNativeVoiceAvailable?.()) {
    return native;
  }
  return undefined;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchWakePhrase(transcript: string, wakeWord: string): { matched: boolean; remainder: string } {
  const cleanWord = wakeWord.trim().toLowerCase() || 'ultron';
  const wordPattern =
    cleanWord === 'ultron'
      ? '(?:ultron|altron|oltron|eltron)'
      : escapeRegex(cleanWord);
  const regex = new RegExp(`(?:^|\\s)(?:(?:hey|ok|okay|hi|hello|yo)\\s+)?${wordPattern}[,:\\s]*(.*)$`, 'i');
  const match = transcript.match(regex);
  if (!match) {
    return { matched: false, remainder: transcript.trim() };
  }
  return { matched: true, remainder: (match[1] || '').trim() };
}

function pickBestVoice(
  voices: SpeechSynthesisVoice[],
  lang: VoiceLang,
  voiceTone: VoiceTone
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const targetPrefix = lang.split('-')[0].toLowerCase();
  const langVoices = voices.filter((v) => v.lang.toLowerCase().startsWith(targetPrefix));
  const pool = langVoices.length > 0 ? langVoices : voices;

  if (voiceTone !== 'sigma_male') {
    return pool.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) || pool[0] || null;
  }

  const maleHints = [
    'ryan',
    'andrew',
    'brian',
    'guy',
    'christopher',
    'eric',
    'daniel',
    'davis',
    'tony',
    'jason',
    'mark',
    'david',
    'neural',
    'natural',
    'online',
    'male',
    'rishi',
    'roger',
    'steffan',
    'james',
    'george',
    'alex',
    'aaron',
    'baritone',
    'man',
  ];
  const femaleHints = [
    'female',
    'heera',
    'kalpana',
    'swara',
    'neerja',
    'lekha',
    'samantha',
    'victoria',
    'zira',
    'aria',
    'jenny',
    'sonia',
    'libby',
    'hazel',
    'karen',
    'moira',
    'tessa',
    'susan',
    'ava',
    'allison',
    'nisha',
    'aditi',
    'raveena',
    'woman',
  ];

  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -Infinity;

  for (const v of pool) {
    const name = v.name.toLowerCase();
    const vLang = v.lang.toLowerCase();
    let score = 0;
    if (vLang === lang.toLowerCase()) score += 40;
    else if (vLang.startsWith(targetPrefix)) score += 25;

    if (maleHints.some((h) => name.includes(h))) score += 30;
    if (femaleHints.some((h) => name.includes(h))) score -= 20;
    if (v.localService) score += 2;

    if (score > bestScore) {
      bestScore = score;
      best = v;
    }
  }

  return best;
}

export function playUltronWakeTone(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.14);

    sub.type = 'triangle';
    sub.frequency.setValueAtTime(160, now);
    sub.frequency.exponentialRampToValueAtTime(240, now + 0.14);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1900, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    sub.start(now);
    osc.stop(now + 0.19);
    sub.stop(now + 0.19);
    setTimeout(() => ctx.close().catch(() => {}), 350);
  } catch {
    // Ignore audio context restriction errors
  }
}

export type MicPermissionState = 'granted' | 'prompt' | 'denied' | 'unknown';

export function useVoiceAssistant(options: {
  voiceLang: VoiceLang;
  voiceTone?: VoiceTone;
  autoSpeak: boolean;
  wakeWordEnabled: boolean;
  wakeWord: string;
  onWakeDetected?: () => void;
  onFinalTranscript: (text: string) => void;
}) {
  const {
    voiceLang,
    voiceTone = 'sigma_male',
    autoSpeak,
    wakeWordEnabled,
    wakeWord,
    onWakeDetected,
    onFinalTranscript,
  } = options;
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isWakeArmed, setIsWakeArmed] = useState(false);
  const [isManuallyMuted, setIsManuallyMuted] = useState(false);
  const [micPermState, setMicPermState] = useState<MicPermissionState>('unknown');
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const callbackRef = useRef(onFinalTranscript);
  const wakeDetectedRef = useRef(onWakeDetected);
  const wakeWordEnabledRef = useRef(wakeWordEnabled);
  const wakeWordRef = useRef(wakeWord);
  const wakeArmedUntilRef = useRef<number>(0);
  const manualStopRef = useRef(false);
  const permBlockedRef = useRef(false);
  const continuousModeRef = useRef(true);
  const isListeningRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const restartTimerRef = useRef<number | null>(null);
  const speakWatchdogRef = useRef<number | null>(null);
  const finishSpeakingRef = useRef<(() => void) | null>(null);
  const startListeningRef = useRef<((continuous?: boolean, silent?: boolean, arm?: boolean) => void) | null>(null);
  const handleTranscriptRef = useRef<((text: string, isFinal: boolean, continuousMode: boolean) => void) | null>(null);
  const sttLangOverrideRef = useRef<string | null>(null);

  callbackRef.current = onFinalTranscript;
  wakeDetectedRef.current = onWakeDetected;
  wakeWordEnabledRef.current = wakeWordEnabled;
  wakeWordRef.current = wakeWord || 'ultron';

  useEffect(() => {
    sttLangOverrideRef.current = null;
  }, [voiceLang]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return;
    let active = true;
    let permObj: PermissionStatus | null = null;
    const syncState = () => {
      if (!active || !permObj) return;
      const state = permObj.state;
      if (state === 'granted' || state === 'prompt' || state === 'denied') {
        setMicPermState(state);
        if (state === 'granted') {
          permBlockedRef.current = false;
        }
      }
    };
    navigator.permissions
      .query({ name: 'microphone' as PermissionName })
      .then((res) => {
        if (!active) return;
        permObj = res;
        syncState();
        res.onchange = syncState;
      })
      .catch(() => {});

    return () => {
      active = false;
      if (permObj) permObj.onchange = null;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const syncVoices = () => {
      const list = window.speechSynthesis.getVoices();
      if (list.length > 0) setVoices(list);
    };
    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
    };
  }, []);

  const nativeVoiceSupported = typeof window !== 'undefined' && !!getNativeVoiceBridge();
  const speechSupported = nativeVoiceSupported || (typeof window !== 'undefined' && !!getSpeechRecognitionCtor());

  const armForCommand = useCallback((durationMs = 15000) => {
    wakeArmedUntilRef.current = Date.now() + durationMs;
    setIsWakeArmed(true);
  }, []);

  const clearArm = useCallback(() => {
    wakeArmedUntilRef.current = 0;
    setIsWakeArmed(false);
  }, []);

  const clearSpeakWatchdog = useCallback(() => {
    if (speakWatchdogRef.current !== null) {
      window.clearTimeout(speakWatchdogRef.current);
      speakWatchdogRef.current = null;
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    clearSpeakWatchdog();
    if (typeof window !== 'undefined') {
      const native = (
        window as unknown as { UltronNative?: { stopSpeaking?: () => void } }
      ).UltronNative;
      native?.stopSpeaking?.();
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    }
    isSpeakingRef.current = false;
    setIsSpeaking(false);
  }, [clearSpeakWatchdog]);

  const speak = useCallback(
    (text: string) => {
      if (!autoSpeak || typeof window === 'undefined') {
        return;
      }
      const cleaned = text.replace(/[*_`#]/g, '').trim();
      if (!cleaned) return;

      clearSpeakWatchdog();

      const finishSpeaking = () => {
        clearSpeakWatchdog();
        finishSpeakingRef.current = null;
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        if (
          continuousModeRef.current &&
          !manualStopRef.current &&
          !permBlockedRef.current &&
          !isListeningRef.current &&
          restartTimerRef.current === null
        ) {
          restartTimerRef.current = window.setTimeout(() => {
            restartTimerRef.current = null;
            if (!manualStopRef.current && !permBlockedRef.current && !isListeningRef.current && !isSpeakingRef.current) {
              startListeningRef.current?.(true, true, false);
            }
          }, 220);
        }
      };
      finishSpeakingRef.current = finishSpeaking;

      const native = (
        window as unknown as {
          UltronNative?: { speak?: (t: string, l: string, sigma: boolean) => void };
        }
      ).UltronNative;
      if (native?.speak) {
        native.speak(cleaned, voiceLang, voiceTone === 'sigma_male');
        isSpeakingRef.current = true;
        setIsSpeaking(true);
        const estMs = Math.max(4000, Math.min(18000, cleaned.length * 110));
        speakWatchdogRef.current = window.setTimeout(finishSpeaking, estMs);
        return;
      }

      if (!('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();

      const availableVoices = voices.length > 0 ? voices : window.speechSynthesis.getVoices();
      const chosenVoice = pickBestVoice(availableVoices, voiceLang, voiceTone);

      const utterance = new SpeechSynthesisUtterance(cleaned);
      utterance.lang = chosenVoice?.lang || voiceLang;
      if (chosenVoice) {
        utterance.voice = chosenVoice;
      }
      if (voiceTone === 'sigma_male') {
        utterance.pitch = 0.72;
        utterance.rate = 1.08;
      } else {
        utterance.pitch = 1.0;
        utterance.rate = 1.06;
      }

      const maxDurationMs = Math.max(4500, Math.min(20000, cleaned.length * 130));
      isSpeakingRef.current = true;
      setIsSpeaking(true);
      speakWatchdogRef.current = window.setTimeout(finishSpeaking, maxDurationMs);

      utterance.onstart = () => {
        isSpeakingRef.current = true;
        setIsSpeaking(true);
      };
      utterance.onend = finishSpeaking;
      utterance.onerror = finishSpeaking;
      window.speechSynthesis.speak(utterance);
    },
    [autoSpeak, clearSpeakWatchdog, voiceLang, voiceTone, voices]
  );

  const stopListening = useCallback(() => {
    manualStopRef.current = true;
    setIsManuallyMuted(true);
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    clearArm();
    getNativeVoiceBridge()?.stopNativeListening?.();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if already inactive
      }
    }
    isListeningRef.current = false;
    setIsListening(false);
    setInterimText('');
  }, [clearArm]);

  handleTranscriptRef.current = (transcript: string, isFinal: boolean, continuousMode: boolean) => {
    if (isSpeakingRef.current) return;
    if (!isFinal) {
      setInterimText(transcript.trim());
      return;
    }
    const trimmedFinal = transcript.trim();
    if (!trimmedFinal) return;

    const { matched, remainder } = matchWakePhrase(trimmedFinal, wakeWordRef.current);

    if (continuousMode && wakeWordEnabledRef.current) {
      const armedNow = Date.now() < wakeArmedUntilRef.current;

      if (matched) {
        if (remainder) {
          clearArm();
          setInterimText('');
          callbackRef.current(remainder);
        } else {
          armForCommand(15000);
          setInterimText('');
          playUltronWakeTone();
          wakeDetectedRef.current?.();
        }
      } else if (armedNow) {
        clearArm();
        setInterimText('');
        callbackRef.current(trimmedFinal);
      }
    } else if (continuousMode) {
      clearArm();
      setInterimText('');
      callbackRef.current(matched && remainder ? remainder : trimmedFinal);
    } else {
      clearArm();
      setInterimText('');
      isListeningRef.current = false;
      setIsListening(false);
      getNativeVoiceBridge()?.stopNativeListening?.();
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      callbackRef.current(matched && remainder ? remainder : trimmedFinal);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const win = window as unknown as {
      __ultronNativeSpeechResult?: (text: string, isFinal: boolean) => void;
      __ultronNativeSpeechState?: (listening: boolean) => void;
      __ultronNativeSpeechError?: (err: string) => void;
      __ultronNativeTtsDone?: () => void;
    };
    win.__ultronNativeSpeechResult = (text: string, isFinal: boolean) => {
      handleTranscriptRef.current?.(text, isFinal, continuousModeRef.current);
    };
    win.__ultronNativeSpeechState = (listening: boolean) => {
      isListeningRef.current = listening;
      setIsListening(listening);
      if (!listening) {
        setInterimText('');
        if (Date.now() >= wakeArmedUntilRef.current) {
          setIsWakeArmed(false);
        }
      } else {
        permBlockedRef.current = false;
        setMicPermState('granted');
      }
    };
    win.__ultronNativeSpeechError = (err: string) => {
      if (err === 'language-not-supported' && sttLangOverrideRef.current !== 'en-IN') {
        sttLangOverrideRef.current = 'en-IN';
      } else if (err === 'not-allowed' || err === 'service-not-allowed') {
        permBlockedRef.current = true;
        setMicPermState('prompt');
      }
    };
    win.__ultronNativeTtsDone = () => {
      finishSpeakingRef.current?.();
    };
    return () => {
      delete win.__ultronNativeSpeechResult;
      delete win.__ultronNativeSpeechState;
      delete win.__ultronNativeSpeechError;
      delete win.__ultronNativeTtsDone;
    };
  }, []);

  const startListening = useCallback(
    (continuousMode = true, silentPermissionFail = false, armImmediately = false) => {
      const nativeBridge = getNativeVoiceBridge();
      const Ctor = getSpeechRecognitionCtor();
      if (!nativeBridge && !Ctor) {
        if (!silentPermissionFail) {
          setVoiceError('Voice input requires Chrome or Edge on Android/Desktop.');
        }
        return;
      }

      if (silentPermissionFail && (isListeningRef.current || permBlockedRef.current)) {
        return;
      }

      if (!silentPermissionFail) {
        stopSpeaking();
        permBlockedRef.current = false;
      }
      setVoiceError(null);
      manualStopRef.current = false;
      setIsManuallyMuted(false);
      continuousModeRef.current = continuousMode;

      if (armImmediately) {
        armForCommand(15000);
      }

      if (nativeBridge?.startNativeListening) {
        const started = nativeBridge.startNativeListening(
          sttLangOverrideRef.current || voiceLang,
          continuousMode
        );
        if (started) {
          isListeningRef.current = true;
          permBlockedRef.current = false;
          setMicPermState('granted');
          setIsListening(true);
        }
        return;
      }

      if (!Ctor) return;

      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }

      const recognition = new Ctor();
      recognition.lang = sttLangOverrideRef.current || voiceLang;
      recognition.continuous = continuousMode;
      recognition.interimResults = true;

      recognition.onresult = (event) => {
        if (isSpeakingRef.current) return;

        let interim = '';
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const res = event.results[i];
          const text = res[0]?.transcript || '';
          if (res.isFinal) {
            finalChunk += text;
          } else {
            interim += text;
          }
        }
        if (interim.trim()) {
          handleTranscriptRef.current?.(interim.trim(), false, continuousMode);
        } else {
          setInterimText('');
        }
        if (finalChunk.trim()) {
          handleTranscriptRef.current?.(finalChunk.trim(), true, continuousMode);
        }
      };

      recognition.onerror = (event) => {
        if (event.error === 'language-not-supported' && sttLangOverrideRef.current !== 'en-IN') {
          sttLangOverrideRef.current = 'en-IN';
          isListeningRef.current = false;
          setIsListening(false);
          return;
        }
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          permBlockedRef.current = true;
          setMicPermState((prev) => (prev === 'granted' ? prev : 'prompt'));
          if (!silentPermissionFail) {
            setVoiceError('Microphone permission is required. Tap "Allow Mic" below for hands-free voice.');
          }
        } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
          setVoiceError(`Voice recognition error: ${event.error}`);
        }
        isListeningRef.current = false;
        setIsListening(false);
      };

      recognition.onend = () => {
        isListeningRef.current = false;
        setIsListening(false);
        setInterimText('');
        if (Date.now() >= wakeArmedUntilRef.current) {
          setIsWakeArmed(false);
        }
        if (!manualStopRef.current && !permBlockedRef.current && continuousModeRef.current) {
          const scheduleRestart = () => {
            if (manualStopRef.current || permBlockedRef.current || !continuousModeRef.current) return;
            if (isSpeakingRef.current) {
              restartTimerRef.current = window.setTimeout(scheduleRestart, 350);
              return;
            }
            startListening(true, true, false);
          };
          restartTimerRef.current = window.setTimeout(scheduleRestart, 300);
        }
      };

      recognitionRef.current = recognition;
      try {
        recognition.start();
        isListeningRef.current = true;
        permBlockedRef.current = false;
        setIsListening(true);
      } catch {
        isListeningRef.current = false;
        setIsListening(false);
      }
    },
    [armForCommand, clearArm, stopSpeaking, voiceLang]
  );

  startListeningRef.current = startListening;

  const requestMicPermission = useCallback(async (): Promise<{
    ok: boolean;
    iframeBlocked?: boolean;
    error?: string;
  }> => {
    if (getNativeVoiceBridge()) {
      permBlockedRef.current = false;
      manualStopRef.current = false;
      setIsManuallyMuted(false);
      setMicPermState('granted');
      setVoiceError(null);
      startListening(true, false, false);
      return { ok: true };
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      startListening(true, false, false);
      return { ok: true };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      permBlockedRef.current = false;
      manualStopRef.current = false;
      setIsManuallyMuted(false);
      setMicPermState('granted');
      setVoiceError(null);
      startListening(true, false, false);
      return { ok: true };
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      const msg = err instanceof Error ? err.message : '';
      const inIframe = typeof window !== 'undefined' && window.self !== window.top;
      if (inIframe && (name === 'NotAllowedError' || msg.toLowerCase().includes('policy'))) {
        setMicPermState('denied');
        return {
          ok: false,
          iframeBlocked: true,
          error: 'Microphone is blocked inside this preview frame. Open Full Mode to enable hands-free voice.',
        };
      }
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setMicPermState('denied');
        return {
          ok: false,
          error: 'Microphone permission denied. Allow mic access in browser site settings.',
        };
      }
      return { ok: false, error: msg || 'Could not access microphone.' };
    }
  }, [startListening]);

  const tryGestureUnlock = useCallback(() => {
    if (manualStopRef.current || isListeningRef.current || isSpeakingRef.current) {
      return;
    }
    if (micPermState === 'denied') {
      return;
    }
    permBlockedRef.current = false;
    startListening(true, true, false);
  }, [micPermState, startListening]);

  useEffect(() => {
    return () => {
      manualStopRef.current = true;
      clearSpeakWatchdog();
      if (restartTimerRef.current !== null) {
        window.clearTimeout(restartTimerRef.current);
      }
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
      stopSpeaking();
    };
  }, [clearSpeakWatchdog, stopSpeaking]);

  return {
    speechSupported,
    isListening,
    isSpeaking,
    isWakeArmed,
    isManuallyMuted,
    micPermState,
    interimText,
    voiceError,
    startListening,
    stopListening,
    tryGestureUnlock,
    requestMicPermission,
    armForCommand,
    speak,
    stopSpeaking,
  };
}
