import { Check, Copy, Cpu, Download, LogIn, LogOut, Plus, ShieldCheck, Smartphone, Trash2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { UserProfile, VoiceLang } from '../lib/firebase';
import {
  KOTLIN_ACCESSIBILITY_SNIPPET,
  loadCustomApps,
  saveCustomApps,
  type CustomAndroidApp,
} from '../lib/androidAutomation';
import {
  OPEN_SOURCE_MODEL_PRESETS,
  TERMUX_OLLAMA_GUIDE,
  testOpenSourceEndpoint,
  type BrainMode,
  type OpenSourceConfig,
} from '../lib/openSourceBrain';

import type { VoiceTone } from '../hooks/useVoiceAssistant';

interface AndroidBridgeSheetProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  userEmail: string;
  isSignedIn?: boolean;
  voiceTone: VoiceTone;
  onChangeVoiceTone: (tone: VoiceTone) => void;
  openSourceConfig: OpenSourceConfig;
  onSaveOpenSourceConfig: (config: OpenSourceConfig) => void;
  onSaveProfile: (
    updates: Partial<
      Pick<
        UserProfile,
        'displayName' | 'voiceLang' | 'autoSpeak' | 'wakeWordEnabled' | 'wakeWord' | 'bridgeWebhookUrl'
      >
    >
  ) => Promise<void>;
  onSignIn?: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function AndroidBridgeSheet({
  open,
  onClose,
  profile,
  userEmail,
  isSignedIn = false,
  voiceTone,
  onChangeVoiceTone,
  openSourceConfig,
  onSaveOpenSourceConfig,
  onSaveProfile,
  onSignIn,
  onSignOut,
}: AndroidBridgeSheetProps) {
  const [brainMode, setBrainMode] = useState<BrainMode>(openSourceConfig.brainMode);
  const [endpoint, setEndpoint] = useState(openSourceConfig.endpoint);
  const [model, setModel] = useState(openSourceConfig.model);
  const [testingConn, setTestingConn] = useState(false);
  const [connStatus, setConnStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [detectedModels, setDetectedModels] = useState<string[]>([]);

  const safeProfileLang: VoiceLang =
    profile.voiceLang === 'en-IN' || profile.voiceLang === 'en-US' ? profile.voiceLang : 'en-US';
  const [voiceLang, setVoiceLang] = useState<VoiceLang>(safeProfileLang);
  const [localVoiceTone, setLocalVoiceTone] = useState<VoiceTone>(voiceTone);
  const [autoSpeak, setAutoSpeak] = useState(profile.autoSpeak);
  const [wakeWordEnabled, setWakeWordEnabled] = useState(profile.wakeWordEnabled);
  const [wakeWord, setWakeWord] = useState(profile.wakeWord || 'ultron');
  const [bridgeWebhookUrl, setBridgeWebhookUrl] = useState(profile.bridgeWebhookUrl);
  const [customApps, setCustomApps] = useState<CustomAndroidApp[]>(() => loadCustomApps());
  const [newAppLabel, setNewAppLabel] = useState('');
  const [newAppPackage, setNewAppPackage] = useState('');
  const [saving, setSaving] = useState(false);
  const [copiedCode, setCopiedCode] = useState<'kotlin' | 'termux' | null>(null);

  useEffect(() => {
    if (open) {
      setBrainMode(openSourceConfig.brainMode);
      setEndpoint(openSourceConfig.endpoint);
      setModel(openSourceConfig.model);
      setVoiceLang(
        profile.voiceLang === 'en-IN' || profile.voiceLang === 'en-US' ? profile.voiceLang : 'en-US'
      );
      setLocalVoiceTone(voiceTone);
      setAutoSpeak(profile.autoSpeak);
      setWakeWordEnabled(profile.wakeWordEnabled);
      setWakeWord(profile.wakeWord || 'ultron');
      setBridgeWebhookUrl(profile.bridgeWebhookUrl);
      setCustomApps(loadCustomApps());
      setConnStatus(null);
    }
  }, [open, profile, openSourceConfig, voiceTone]);

  if (!open) return null;

  const handleTestConnection = async () => {
    setTestingConn(true);
    setConnStatus(null);
    const result = await testOpenSourceEndpoint(endpoint);
    setTestingConn(false);
    if (result.ok) {
      setDetectedModels(result.models);
      if (result.models.length > 0 && !result.models.includes(model)) {
        setModel(result.models[0]);
      }
      setConnStatus({
        ok: true,
        text:
          result.models.length > 0
            ? `Connected · ${result.models.length} model(s) ready`
            : 'Connected to open-source server',
      });
    } else {
      setConnStatus({ ok: false, text: result.error || 'Connection failed' });
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      onSaveOpenSourceConfig({
        brainMode,
        endpoint: endpoint.trim() || 'http://localhost:11434/v1',
        model: model.trim() || 'qwen2.5:3b',
      });
      onChangeVoiceTone(localVoiceTone);
      await onSaveProfile({
        voiceLang,
        autoSpeak,
        wakeWordEnabled,
        wakeWord: wakeWord.trim() || 'ultron',
        bridgeWebhookUrl,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (kind: 'kotlin' | 'termux', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(kind);
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Jarvis AI Brain, Voice and Android Bridge Settings"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#141821] border border-white/10 p-5 sm:p-6 space-y-5">
        <div className="w-10 h-1.5 bg-slate-700 rounded-full mx-auto sm:hidden" />

        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-white">AI Brain, Voice &amp; Bridge</h2>
            <p className="text-xs text-slate-400 truncate">
              {isSignedIn && userEmail ? userEmail : 'Local device mode · No account needed'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#1B202C] text-slate-300 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          {/* AI Brain Engine Selector */}
          <div className="p-3.5 rounded-xl bg-[#1B202C] border border-white/[0.08] space-y-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
              <Cpu className="w-4 h-4 text-blue-400" />
              <span>Jarvis AI Brain Engine</span>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0B0D12] border border-white/[0.06]">
              <button
                type="button"
                onClick={() => setBrainMode('gemini')}
                className={`flex-1 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  brainMode === 'gemini' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Gemini (Cloud)
              </button>
              <button
                type="button"
                onClick={() => setBrainMode('opensource')}
                className={`flex-1 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  brainMode === 'opensource' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Open-Source (Ollama)
              </button>
            </div>

            {brainMode === 'opensource' && (
              <div className="space-y-3 pt-1">
                <div className="space-y-1">
                  <label className="text-xs text-slate-300 block">
                    OpenAI-Compatible / Ollama Endpoint URL
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={endpoint}
                      onChange={(e) => setEndpoint(e.target.value)}
                      placeholder="http://localhost:11434/v1"
                      className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#0B0D12] border border-white/10 text-xs font-mono text-white focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={handleTestConnection}
                      disabled={testingConn}
                      className="min-h-[44px] px-3 rounded-xl bg-[#141821] hover:bg-blue-600 border border-white/10 text-xs font-medium text-white whitespace-nowrap transition-colors"
                    >
                      {testingConn ? 'Testing...' : 'Test'}
                    </button>
                  </div>
                  {connStatus && (
                    <p className={`text-xs ${connStatus.ok ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {connStatus.text}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-slate-300 block">Open-Source Model</label>
                  <select
                    value={
                      OPEN_SOURCE_MODEL_PRESETS.some((p) => p.id === model) || detectedModels.includes(model)
                        ? model
                        : 'custom'
                    }
                    onChange={(e) => {
                      if (e.target.value !== 'custom') setModel(e.target.value);
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B0D12] border border-white/10 text-xs text-white focus:outline-none focus:border-blue-500"
                  >
                    {detectedModels.map((m) => (
                      <option key={m} value={m}>
                        Detected: {m}
                      </option>
                    ))}
                    {OPEN_SOURCE_MODEL_PRESETS.filter((p) => !detectedModels.includes(p.id)).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                    <option value="custom">Custom model tag...</option>
                  </select>
                  <input
                    type="text"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="e.g., qwen2.5:3b, llama3.2:3b, mistral"
                    className="w-full min-h-[40px] px-3 rounded-xl bg-[#0B0D12] border border-white/10 text-xs font-mono text-slate-200 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="rounded-xl bg-[#0B0D12] border border-white/[0.08] p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-300">
                      Run on Android via Termux + Ollama
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy('termux', TERMUX_OLLAMA_GUIDE)}
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#1B202C] text-xs text-slate-200 flex items-center gap-1 whitespace-nowrap"
                    >
                      {copiedCode === 'termux' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedCode === 'termux' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <pre className="text-[11px] font-mono text-slate-400 overflow-x-auto leading-relaxed">
                    {TERMUX_OLLAMA_GUIDE}
                  </pre>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300 block">Voice &amp; Reply Language</label>
              <select
                value={voiceLang}
                onChange={(e) => setVoiceLang(e.target.value as VoiceLang)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0B0D12] border border-white/10 text-sm text-white focus:outline-none focus:border-blue-500"
              >
                <option value="en-US">English (US · en-US)</option>
                <option value="en-IN">English (India · en-IN)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300 block">Ultron Voice Sound</label>
              <select
                value={localVoiceTone}
                onChange={(e) => setLocalVoiceTone(e.target.value as VoiceTone)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0B0D12] border border-white/10 text-sm text-white focus:outline-none focus:border-blue-500"
              >
                <option value="sigma_male">Sharp Sigma Male (Crisp Authority)</option>
                <option value="standard">Standard Voice</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#1B202C] border border-white/[0.06]">
            <div>
              <p className="text-sm font-medium text-slate-100">Spoken Voice Replies</p>
              <p className="text-xs text-slate-400">Jarvis reads answers and confirmations aloud</p>
            </div>
            <input
              type="checkbox"
              checked={autoSpeak}
              onChange={(e) => setAutoSpeak(e.target.checked)}
              className="w-5 h-5 accent-blue-600 cursor-pointer"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-[#1B202C] border border-white/[0.06] space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-slate-100">
                  Hands-Free &ldquo;{wakeWord.trim() || 'ultron'}&rdquo; Wake Mode
                </p>
                <p className="text-xs text-slate-400">
                  Responds when you say &ldquo;{wakeWord.trim() || 'ultron'}&rdquo;
                </p>
              </div>
              <input
                type="checkbox"
                checked={wakeWordEnabled}
                onChange={(e) => setWakeWordEnabled(e.target.checked)}
                className="w-5 h-5 accent-blue-600 cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-slate-300 block">
                Responding / Wake Word
              </label>
              <input
                type="text"
                minLength={2}
                maxLength={40}
                value={wakeWord}
                onChange={(e) => setWakeWord(e.target.value)}
                placeholder="ultron"
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#0B0D12] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5 text-blue-400" />
              Optional Android Bridge Webhook (MacroDroid / Tasker / Local APK)
            </label>
            <input
              type="url"
              maxLength={300}
              value={bridgeWebhookUrl}
              onChange={(e) => setBridgeWebhookUrl(e.target.value)}
              placeholder="http://localhost:8080/jarvis or https://trigger.macrodroid.com/..."
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0D12] border border-white/10 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-[#1B202C] border border-white/[0.06] space-y-2.5">
            <div>
              <p className="text-xs font-medium text-slate-200">Custom Device Apps</p>
              <p className="text-[11px] text-slate-400">
                Add any extra app on your phone by name and Android package ID.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newAppLabel}
                onChange={(e) => setNewAppLabel(e.target.value)}
                placeholder="App name (e.g. BGMI)"
                className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#0B0D12] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
              <input
                type="text"
                value={newAppPackage}
                onChange={(e) => setNewAppPackage(e.target.value)}
                placeholder="Package (e.g. com.pubg.imobile)"
                className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#0B0D12] border border-white/10 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => {
                  const label = newAppLabel.trim();
                  const pkg = newAppPackage.trim();
                  if (!label || !pkg) return;
                  const key = label.toLowerCase().replace(/[^a-z0-9]+/g, '_');
                  const next = [
                    ...customApps.filter((a) => a.key !== key),
                    { key, label, packageName: pkg },
                  ];
                  setCustomApps(next);
                  saveCustomApps(next);
                  setNewAppLabel('');
                  setNewAppPackage('');
                }}
                className="min-h-[40px] px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
            {customApps.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {customApps.map((app) => (
                  <div
                    key={app.key}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#0B0D12] border border-white/[0.06] text-xs"
                  >
                    <div className="min-w-0 truncate">
                      <span className="text-slate-200 font-medium">{app.label}</span>
                      <span className="text-slate-500 font-mono ml-2">{app.packageName}</span>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${app.label}`}
                      onClick={() => {
                        const next = customApps.filter((a) => a.key !== app.key);
                        setCustomApps(next);
                        saveCustomApps(next);
                      }}
                      className="text-slate-400 hover:text-rose-400 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#0F172A] border border-sky-400/25 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Smartphone className="w-4 h-4 text-sky-400" />
                  Ultron Native Android APK (Always-On &ldquo;{wakeWord.trim() || 'ultron'}&rdquo; Wake)
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                  Browser PWAs cannot listen when closed. Download this ready Android project to build your APK with background &ldquo;{wakeWord.trim() || 'ultron'}&rdquo; wake-word and Default Digital Assistant support (like Siri / Google Assistant).
                </p>
              </div>
              <a
                href={`/api/android-project.zip?wakeWord=${encodeURIComponent(wakeWord.trim() || 'ultron')}&appUrl=${encodeURIComponent(typeof window !== 'undefined' ? window.location.origin : '')}`}
                download="ultron-android-apk.zip"
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Download APK Project (.ZIP)
              </a>
            </div>
            <ol className="text-[11px] text-slate-300 space-y-1 list-decimal list-inside">
              <li>Build the APK in Android Studio (Build &rarr; Build APK) or push to GitHub Actions (workflow included).</li>
              <li>Install on Android &amp; allow Microphone, Camera, Phone, and Display Over Other Apps.</li>
              <li>Optional: Settings &rarr; Apps &rarr; Default apps &rarr; Digital assistant app &rarr; select <strong>Ultron</strong>.</li>
            </ol>
          </div>

          <div className="rounded-xl bg-[#0B0D12] border border-white/[0.08] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Android AccessibilityService Companion (Kotlin)
              </span>
              <button
                type="button"
                onClick={() => handleCopy('kotlin', KOTLIN_ACCESSIBILITY_SNIPPET)}
                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#1B202C] hover:bg-[#232A3A] text-xs text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
              >
                {copiedCode === 'kotlin' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedCode === 'kotlin' ? 'Copied' : 'Copy Code'}
              </button>
            </div>
            <pre className="text-[11px] font-mono text-slate-400 overflow-x-auto max-h-36 leading-relaxed">
              {KOTLIN_ACCESSIBILITY_SNIPPET}
            </pre>
          </div>

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-medium text-white transition-colors"
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
            {isSignedIn ? (
              <button
                type="button"
                onClick={onSignOut}
                className="min-h-[44px] px-4 rounded-xl bg-[#1B202C] hover:bg-rose-500/15 text-sm font-medium text-slate-300 hover:text-rose-300 flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            ) : onSignIn ? (
              <button
                type="button"
                onClick={onSignIn}
                className="min-h-[44px] px-4 rounded-xl bg-[#1B202C] hover:bg-sky-500/15 text-sm font-medium text-slate-300 hover:text-sky-200 flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                Cloud Sync
              </button>
            ) : null}
          </div>
        </form>
      </div>
    </div>
  );
}
