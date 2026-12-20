import { motion } from 'motion/react';

interface VoiceOrbProps {
  isListening: boolean;
  isProcessing: boolean;
  isSpeaking: boolean;
  isWakeArmed?: boolean;
  isManuallyMuted?: boolean;
  micPermState?: 'granted' | 'prompt' | 'denied' | 'unknown';
  wakeWord?: string;
  wakeWordEnabled?: boolean;
  speechSupported: boolean;
  onToggleListen: () => void;
  onStopSpeaking: () => void;
}

interface ReactorRingsProps {
  active: boolean;
  listening: boolean;
  processing: boolean;
  speaking: boolean;
  sizeClass?: string;
}

export function JarvisReactorRings({
  active,
  listening,
  processing,
  speaking,
  sizeClass = 'w-44 h-44 sm:w-48 sm:h-48',
}: ReactorRingsProps) {
  const accentColor = speaking
    ? '#34D399'
    : processing
    ? '#F59E0B'
    : '#38BDF8';
  const secondaryColor = processing ? '#38BDF8' : '#0EA5E9';

  return (
    <svg
      viewBox="0 0 220 220"
      aria-hidden="true"
      className={`${sizeClass} pointer-events-none select-none overflow-visible`}
    >
      <defs>
        <radialGradient id="jarvisCoreGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={accentColor} stopOpacity={active ? '0.45' : '0.24'} />
          <stop offset="55%" stopColor={secondaryColor} stopOpacity={active ? '0.16' : '0.08'} />
          <stop offset="100%" stopColor="#0B0D12" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Ambient radial energy halo */}
      <circle cx="110" cy="110" r="102" fill="url(#jarvisCoreGlow)" />

      {/* Outer segmented calibration ring */}
      <g className={active ? 'jarvis-spin-fast' : 'jarvis-spin-slow'}>
        <circle
          cx="110"
          cy="110"
          r="98"
          fill="none"
          stroke={accentColor}
          strokeOpacity={active ? 0.55 : 0.28}
          strokeWidth="1.25"
          strokeDasharray="44 18 14 22 64 26"
        />
        <circle
          cx="110"
          cy="110"
          r="94"
          fill="none"
          stroke="#94A3B8"
          strokeOpacity="0.2"
          strokeWidth="0.75"
          strokeDasharray="6 14"
        />
      </g>

      {/* Counter-rotating precision degree ticks */}
      <g className={active ? 'jarvis-spin-fast-ccw' : 'jarvis-spin-slow-ccw'}>
        <circle
          cx="110"
          cy="110"
          r="84"
          fill="none"
          stroke={accentColor}
          strokeOpacity={active ? 0.65 : 0.35}
          strokeWidth="3.2"
          strokeDasharray="1.5 8.5"
        />
        <path
          d="M 110 20 A 90 90 0 0 1 178 52"
          fill="none"
          stroke={accentColor}
          strokeOpacity="0.85"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M 110 200 A 90 90 0 0 1 42 168"
          fill="none"
          stroke={secondaryColor}
          strokeOpacity="0.7"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </g>

      {/* Middle orbital HUD arcs */}
      <g className={active ? 'jarvis-spin-fast' : 'jarvis-spin-med'}>
        <circle
          cx="110"
          cy="110"
          r="70"
          fill="none"
          stroke={accentColor}
          strokeOpacity={active ? 0.75 : 0.42}
          strokeWidth="1.75"
          strokeDasharray="34 20 8 16 42 24"
        />
        <path
          d="M 52 72 A 68 68 0 0 1 148 54"
          fill="none"
          stroke={processing ? '#FBBF24' : '#7DD3FC'}
          strokeOpacity="0.85"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M 168 148 A 68 68 0 0 1 72 166"
          fill="none"
          stroke={accentColor}
          strokeOpacity="0.7"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </g>

      {/* Inner harmonic aperture ring */}
      <g className={active ? 'jarvis-spin-fast-ccw' : 'jarvis-spin-slow-ccw'}>
        <circle
          cx="110"
          cy="110"
          r="56"
          fill="none"
          stroke={accentColor}
          strokeOpacity={active ? 0.8 : 0.45}
          strokeWidth="1.5"
          strokeDasharray="16 10 4 10"
        />
        {/* 8 radial reactor fins */}
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
          <line
            key={deg}
            x1="110"
            y1="48"
            x2="110"
            y2="55"
            stroke={accentColor}
            strokeOpacity={listening || speaking ? 0.9 : 0.55}
            strokeWidth="2"
            strokeLinecap="round"
            transform={`rotate(${deg} 110 110)`}
          />
        ))}
      </g>

      {/* Subtle crosshairs */}
      <g stroke={accentColor} strokeOpacity="0.22" strokeWidth="1">
        <line x1="110" y1="6" x2="110" y2="16" />
        <line x1="110" y1="204" x2="110" y2="214" />
        <line x1="6" y1="110" x2="16" y2="110" />
        <line x1="204" y1="110" x2="214" y2="110" />
      </g>
    </svg>
  );
}

export function VoiceOrb({
  isListening,
  isProcessing,
  isSpeaking,
  isWakeArmed = false,
  isManuallyMuted = false,
  micPermState = 'unknown',
  wakeWord = 'ultron',
  wakeWordEnabled = true,
  speechSupported,
  onToggleListen,
  onStopSpeaking,
}: VoiceOrbProps) {
  const isActive = isListening || isProcessing || isSpeaking || isWakeArmed;

  const handleClick = () => {
    if (isSpeaking) {
      onStopSpeaking();
      return;
    }
    onToggleListen();
  };

  return (
    <div className="flex flex-col items-center gap-3 py-2">
      <div className="relative flex items-center justify-center w-44 h-44 sm:w-48 sm:h-48">
        <JarvisReactorRings
          active={isActive}
          listening={isListening}
          processing={isProcessing}
          speaking={isSpeaking}
          sizeClass="w-44 h-44 sm:w-48 sm:h-48"
        />

        {isActive && (
          <motion.div
            aria-hidden="true"
            initial={{ scale: 0.85, opacity: 0.4 }}
            animate={{ scale: [0.88, 1.08, 0.88], opacity: [0.45, 0.15, 0.45] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute w-28 h-28 rounded-full border border-sky-400/50 pointer-events-none"
          />
        )}

        <motion.button
          type="button"
          onClick={handleClick}
          disabled={!speechSupported && !isSpeaking}
          whileTap={{ scale: 0.94 }}
          aria-label={
            isListening
              ? 'Mute microphone'
              : isSpeaking
              ? 'Stop speaking'
              : 'Resume hands-free voice'
          }
          className={`absolute z-10 w-24 h-24 rounded-full flex items-center justify-center border transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-400 ${
            isListening
              ? 'bg-sky-500/20 border-sky-400/90 shadow-lg shadow-sky-500/25'
              : isProcessing
              ? 'bg-amber-500/15 border-amber-400/80 shadow-lg shadow-amber-500/20'
              : isSpeaking
              ? 'bg-emerald-500/20 border-emerald-400/90 shadow-lg shadow-emerald-500/25'
              : 'bg-[#0C121D]/90 border-sky-400/45 hover:border-sky-300/80 hover:bg-[#101A2B]'
          }`}
        >
          {/* Futuristic Stark inner energy core (replaces microphone icon) */}
          <div className="relative flex items-center justify-center w-16 h-16 rounded-full border border-sky-400/35 bg-[#070B12]/90">
            <div
              className={`absolute inset-1.5 rounded-full border border-dashed ${
                isProcessing
                  ? 'border-amber-400/60 jarvis-spin-fast'
                  : isSpeaking
                  ? 'border-emerald-400/70 jarvis-spin-fast'
                  : 'border-sky-400/55 jarvis-spin-med'
              }`}
            />

            {isListening || isSpeaking || isProcessing ? (
              <div className="relative z-10 flex items-center justify-center gap-1 h-6">
                {[0, 0.14, 0.28, 0.14, 0].map((delay, idx) => (
                  <span
                    key={idx}
                    style={{ animationDelay: `${delay}s` }}
                    className={`w-1 rounded-full jarvis-wave ${
                      idx === 2 ? 'h-6' : idx === 1 || idx === 3 ? 'h-4' : 'h-2.5'
                    } ${
                      isSpeaking
                        ? 'bg-emerald-400'
                        : isProcessing
                        ? 'bg-amber-400'
                        : 'bg-sky-300'
                    }`}
                  />
                ))}
              </div>
            ) : (
              <div className="relative z-10 flex items-center justify-center">
                <span className="w-7 h-7 rounded-full border-2 border-sky-300/80 flex items-center justify-center">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.9)]" />
                </span>
              </div>
            )}
          </div>
        </motion.button>
      </div>

      <div className="text-center space-y-0.5">
        <p className="text-sm font-medium tracking-wide text-slate-100">
          {isSpeaking
            ? 'Speaking · Tap to stop'
            : isWakeArmed
            ? 'Yes, listening · Speak your command'
            : isListening
            ? wakeWordEnabled
              ? `Hands-free active · Say "${wakeWord}" + command`
              : 'Hands-free active · Speak anytime'
            : isProcessing
            ? 'Analyzing request'
            : !speechSupported
            ? 'Type a command below'
            : isManuallyMuted
            ? 'Mic muted · Tap to resume'
            : micPermState === 'denied' || micPermState === 'prompt'
            ? 'Allow mic below for hands-free voice'
            : wakeWordEnabled
            ? `Hands-free ready · Say "${wakeWord}" anytime`
            : 'Hands-free ready · Speak anytime'}
        </p>
        <p className="text-xs text-sky-300/75 font-mono tabular-nums">
          {isWakeArmed
            ? 'Ready for Command'
            : isListening
            ? 'Hands-Free Active'
            : isProcessing
            ? 'Processing'
            : isSpeaking
            ? 'Audio Output'
            : isManuallyMuted
            ? 'Muted'
            : 'Auto-Standby'}
        </p>
      </div>
    </div>
  );
}
