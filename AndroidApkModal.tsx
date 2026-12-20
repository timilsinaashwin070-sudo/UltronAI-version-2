import { CheckCircle2, Download, Mic, Shield, Smartphone, X } from 'lucide-react';

interface AndroidApkModalProps {
  open: boolean;
  onClose: () => void;
  wakeWord: string;
}

export function AndroidApkModal({ open, onClose, wakeWord }: AndroidApkModalProps) {
  if (!open) return null;

  const cleanWake = wakeWord.trim() || 'ultron';
  const appOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const downloadHref = `/api/android-project.zip?wakeWord=${encodeURIComponent(cleanWake)}&appUrl=${encodeURIComponent(appOrigin)}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ultron Native Android App"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#141821] border border-sky-400/20 p-5 sm:p-6 space-y-5">
        <div className="w-10 h-1.5 bg-slate-700 rounded-full mx-auto sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">Ultron Native Android App</h2>
              <p className="text-xs text-slate-400">
                Always-on &ldquo;{cleanWake}&rdquo; wake word &amp; system assistant APK
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Android App modal"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#1B202C] text-slate-300 hover:text-white shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-xl bg-[#0B101B] border border-white/[0.08] p-4 space-y-2.5 text-xs text-slate-300">
          <p className="font-semibold text-white flex items-center gap-2">
            <Mic className="w-4 h-4 text-sky-400 shrink-0" />
            What this Native Android App unlocks
          </p>
          <ul className="space-y-1.5 text-slate-300">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
              <span>
                <strong>Always-On Wake Service:</strong> Say &ldquo;{cleanWake}&rdquo; from your home screen, inside other apps, or on lock screen to launch Ultron.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
              <span>
                <strong>Default Digital Assistant:</strong> Set Ultron instead of Google Assistant in Android Default Apps.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
              <span>
                <strong>Native Hardware Bridge:</strong> Direct LED flashlight, auto-dialing, all installed apps, and native English Sigma Male TTS.
              </span>
            </li>
          </ul>
        </div>

        <a
          href={downloadHref}
          download="ultron-android-apk.zip"
          className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-sm font-semibold text-white flex items-center justify-center gap-2 transition-colors"
        >
          <Download className="w-4 h-4" />
          Download Ultron Android Project (.ZIP)
        </a>

        <div className="rounded-xl bg-[#1B202C] border border-white/[0.06] p-4 space-y-2 text-xs text-slate-300">
          <p className="font-semibold text-white flex items-center gap-2">
            <Shield className="w-4 h-4 text-amber-300 shrink-0" />
            Build &amp; Install APK on Your Phone (No PC Required)
          </p>
          <ol className="space-y-1.5 list-decimal list-inside leading-relaxed text-slate-300">
            <li>Download and extract the ZIP file above.</li>
            <li>
              Upload the extracted files to a new GitHub repository, open the{' '}
              <strong>Actions</strong> tab, and run <strong>Build Ultron Android APK</strong> to download{' '}
              <code className="text-sky-300">app-debug.apk</code> (or open the folder in Android Studio &rarr; Build APK).
            </li>
            <li>
              Install <code className="text-sky-300">app-debug.apk</code> on Android, allow{' '}
              <strong>Microphone, Camera, Phone, Display Over Other Apps</strong>, and set{' '}
              <strong>Battery</strong> to <strong>Unrestricted</strong> so &ldquo;{cleanWake}&rdquo; stays listening when closed.
            </li>
            <li>
              Enable <strong>Ultron Device Control Bridge</strong> in Android{' '}
              <em>Accessibility</em> settings for in-app actions, and optionally select{' '}
              <strong>Ultron</strong> as your <em>Default digital assistant app</em>.
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
}
