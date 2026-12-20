import {
  BatteryCharging,
  Bluetooth,
  Calculator,
  Camera,
  Clock,
  ExternalLink,
  Flashlight,
  Globe,
  Mail,
  MapPin,
  MessageCircle,
  Moon,
  Music,
  Phone,
  Play,
  Settings,
  Signal,
  Smartphone,
  Sun,
  Volume2,
  Wifi,
  Search,
} from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { DeviceState } from '../lib/firebase';
import {
  SYSTEM_SETTINGS_INTENTS,
  getAllAndroidApps,
  getRealNativeDeviceState,
  openNativeAccessibilitySettings,
  openNativeDndSettings,
  openNativeWriteSettings,
  setNativeSystemSettingReal,
  toggleHardwareTorchDetailed,
  triggerUriActionDetailed,
  type ExecutedIntentCard,
  type RealNativeDeviceState,
  type TriggerUriResult,
} from '../lib/androidAutomation';

interface ControlsDeckProps {
  deviceState: DeviceState;
  wakeLockActive: boolean;
  onUpdateSetting: (updates: Partial<Omit<DeviceState, 'ownerId'>>) => Promise<void>;
  onToggleWakeLock: (enable: boolean) => Promise<void>;
  onOpenAppAction: (appName: string, result: TriggerUriResult) => void;
  onOpenCamera?: () => void;
  onOpenCalculator?: () => void;
  onFlashlightError?: (msg: string) => void;
}

const APP_ICON_MAP: Record<string, ReactNode> = {
  whatsapp: <MessageCircle className="w-5 h-5 text-emerald-400" />,
  youtube: <Play className="w-5 h-5 text-rose-400" />,
  maps: <MapPin className="w-5 h-5 text-blue-400" />,
  spotify: <Music className="w-5 h-5 text-emerald-400" />,
  gmail: <Mail className="w-5 h-5 text-amber-400" />,
  instagram: <Camera className="w-5 h-5 text-pink-400" />,
  camera: <Camera className="w-5 h-5 text-slate-200" />,
  phone: <Phone className="w-5 h-5 text-blue-400" />,
  clock: <Clock className="w-5 h-5 text-sky-400" />,
  calculator: <Calculator className="w-5 h-5 text-indigo-400" />,
  chrome: <Globe className="w-5 h-5 text-blue-300" />,
  settings: <Settings className="w-5 h-5 text-slate-300" />,
};

export function ControlsDeck({
  deviceState,
  wakeLockActive,
  onUpdateSetting,
  onToggleWakeLock,
  onOpenAppAction,
  onOpenCamera,
  onOpenCalculator,
  onFlashlightError,
}: ControlsDeckProps) {
  const [appSearch, setAppSearch] = useState('');
  const [showAllApps, setShowAllApps] = useState(false);
  const [flashlightNotice, setFlashlightNotice] = useState<{
    message: string;
    reason?: string;
  } | null>(null);
  const [controlNotice, setControlNotice] = useState<{
    message: string;
    actionKind?: ExecutedIntentCard['actionKind'];
  } | null>(null);
  const [realState, setRealState] = useState<RealNativeDeviceState | null>(null);

  const syncRealState = useCallback(() => {
    const live = getRealNativeDeviceState();
    if (!live) return;
    setRealState(live);
    const updates: Partial<Omit<DeviceState, 'ownerId'>> = {};
    if (typeof live.volume === 'number' && live.volume !== deviceState.volume) {
      updates.volume = live.volume;
    }
    if (typeof live.brightness === 'number' && live.brightness !== deviceState.brightness) {
      updates.brightness = live.brightness;
    }
    if (typeof live.wifi === 'boolean' && live.wifi !== deviceState.wifi) {
      updates.wifi = live.wifi;
    }
    if (typeof live.bluetooth === 'boolean' && live.bluetooth !== deviceState.bluetooth) {
      updates.bluetooth = live.bluetooth;
    }
    if (typeof live.mobileData === 'boolean' && live.mobileData !== deviceState.mobileData) {
      updates.mobileData = live.mobileData;
    }
    if (typeof live.dnd === 'boolean' && live.dnd !== deviceState.dnd) {
      updates.dnd = live.dnd;
    }
    if (typeof live.batterySaver === 'boolean' && live.batterySaver !== deviceState.batterySaver) {
      updates.batterySaver = live.batterySaver;
    }
    if (Object.keys(updates).length > 0) {
      void onUpdateSetting(updates);
    }
  }, [deviceState, onUpdateSetting]);

  useEffect(() => {
    syncRealState();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        syncRealState();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const allApps = getAllAndroidApps();
  const filteredApps = appSearch.trim()
    ? allApps.filter((a) => {
        const q = appSearch.trim().toLowerCase();
        return (
          a.label.toLowerCase().includes(q) ||
          a.key.toLowerCase().includes(q) ||
          (a.aliases || []).some((al) => al.toLowerCase().includes(q))
        );
      })
    : showAllApps
    ? allApps
    : allApps.slice(0, 12);
  const quickToggles: Array<{
    key: keyof Pick<DeviceState, 'wifi' | 'bluetooth' | 'mobileData' | 'dnd' | 'flashlight' | 'batterySaver'>;
    label: string;
    active: boolean;
    icon: ReactNode;
  }> = [
    { key: 'wifi', label: 'Wi-Fi', active: realState?.wifi ?? deviceState.wifi, icon: <Wifi className="w-5 h-5" /> },
    { key: 'bluetooth', label: 'Bluetooth', active: realState?.bluetooth ?? deviceState.bluetooth, icon: <Bluetooth className="w-5 h-5" /> },
    { key: 'mobileData', label: 'Mobile Data', active: realState?.mobileData ?? deviceState.mobileData, icon: <Signal className="w-5 h-5" /> },
    { key: 'dnd', label: 'Do Not Disturb', active: realState?.dnd ?? deviceState.dnd, icon: <Moon className="w-5 h-5" /> },
    { key: 'flashlight', label: 'Flashlight', active: deviceState.flashlight, icon: <Flashlight className="w-5 h-5" /> },
    { key: 'batterySaver', label: 'Battery Saver', active: realState?.batterySaver ?? deviceState.batterySaver, icon: <BatteryCharging className="w-5 h-5" /> },
  ];

  const handleToggle = async (
    key: keyof Pick<DeviceState, 'wifi' | 'bluetooth' | 'mobileData' | 'dnd' | 'flashlight' | 'batterySaver'>,
    current: boolean
  ) => {
    const next = !current;
    setControlNotice(null);
    if (key === 'flashlight') {
      setFlashlightNotice(null);
      const torchRes = await toggleHardwareTorchDetailed(next);
      if (next && !torchRes.ok) {
        const msg = torchRes.error || 'Camera permission is needed for flashlight.';
        setFlashlightNotice({ message: msg, reason: torchRes.reason });
        onFlashlightError?.(msg);
        await onUpdateSetting({ flashlight: false });
        return;
      }
      await onUpdateSetting({ flashlight: next });
      return;
    }

    const nativeRes = setNativeSystemSettingReal(key, { enabled: next });
    if (nativeRes) {
      if (nativeRes.realState) setRealState(nativeRes.realState);
      if (nativeRes.status !== 'applied') {
        setControlNotice({ message: nativeRes.message, actionKind: nativeRes.actionKind });
      }
      if (nativeRes.ok) {
        await onUpdateSetting({ [key]: next });
      }
      return;
    }
    setControlNotice({
      message: `Install the updated Ultron APK to toggle real ${key} on your phone.`,
    });
  };

  const handleExtraToggle = (setting: string, label: string, current: boolean) => {
    setControlNotice(null);
    const nativeRes = setNativeSystemSettingReal(setting, { enabled: !current });
    if (nativeRes) {
      if (nativeRes.realState) setRealState(nativeRes.realState);
      if (nativeRes.status !== 'applied') {
        setControlNotice({ message: nativeRes.message, actionKind: nativeRes.actionKind });
      }
      return;
    }
    setControlNotice({
      message: `Install the updated Ultron APK to control ${label} on your phone.`,
    });
  };

  const handleRingerMode = (mode: 'normal' | 'vibrate' | 'silent') => {
    setControlNotice(null);
    const nativeRes = setNativeSystemSettingReal('ringerMode', { mode });
    if (nativeRes) {
      if (nativeRes.realState) setRealState(nativeRes.realState);
      if (nativeRes.status !== 'applied') {
        setControlNotice({ message: nativeRes.message, actionKind: nativeRes.actionKind });
      }
      return;
    }
    setControlNotice({
      message: `Install the updated Ultron APK to switch your phone to ${mode} mode.`,
    });
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-[#141821] border border-white/[0.08] p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white">Device Controls</h2>
            <p className="text-xs text-slate-400">Quick toggles · Synced with voice commands</p>
          </div>
          <button
            type="button"
            onClick={() => onToggleWakeLock(!wakeLockActive)}
            className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
              wakeLockActive
                ? 'bg-blue-600/20 border-blue-500/50 text-blue-300'
                : 'bg-[#1B202C] border-white/10 text-slate-300 hover:text-white'
            }`}
          >
            <Smartphone className="w-4 h-4" />
            {wakeLockActive ? 'Screen Awake: On' : 'Keep Screen On'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {quickToggles.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => handleToggle(item.key, item.active)}
              aria-pressed={item.active}
              className={`min-h-[56px] p-3 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                item.active
                  ? 'bg-blue-600 border-blue-500 text-white'
                  : 'bg-[#1B202C] border-white/[0.07] text-slate-300 hover:border-white/20'
              }`}
            >
              <span className="shrink-0">{item.icon}</span>
              <span className="min-w-0">
                <span className="block text-sm font-medium truncate">{item.label}</span>
                <span className={`block text-xs ${item.active ? 'text-blue-100' : 'text-slate-400'}`}>
                  {item.active ? 'On' : 'Off'}
                </span>
              </span>
            </button>
          ))}
        </div>

        {flashlightNotice && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs text-amber-100">
            <span className="flex-1 min-w-[180px]">{flashlightNotice.message}</span>
            {flashlightNotice.reason === 'iframe_blocked' && typeof window !== 'undefined' ? (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap"
              >
                <span>Open Full Mode</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : (
              <button
                type="button"
                onClick={() => handleToggle('flashlight', false)}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950 whitespace-nowrap"
              >
                Allow Flash &amp; Turn On
              </button>
            )}
          </div>
        )}

        {controlNotice && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs text-amber-100">
            <span className="flex-1 min-w-[180px]">{controlNotice.message}</span>
            {controlNotice.actionKind === 'open_write_settings' && (
              <button
                type="button"
                onClick={() => openNativeWriteSettings()}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950 whitespace-nowrap"
              >
                Allow System Settings
              </button>
            )}
            {controlNotice.actionKind === 'open_dnd_settings' && (
              <button
                type="button"
                onClick={() => openNativeDndSettings()}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950 whitespace-nowrap"
              >
                Allow DND Access
              </button>
            )}
            {controlNotice.actionKind === 'open_accessibility_settings' && (
              <button
                type="button"
                onClick={() => openNativeAccessibilitySettings()}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950 whitespace-nowrap"
              >
                Enable Accessibility
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/[0.06]">
          <label className="space-y-2 block">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-slate-300 font-medium">
                <Sun className="w-4 h-4 text-amber-400" />
                Brightness
              </span>
              <span className="font-mono tabular-nums text-slate-200">{deviceState.brightness}%</span>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              value={deviceState.brightness}
              onChange={(e) => onUpdateSetting({ brightness: Number(e.target.value) })}
              className="w-full accent-blue-500 h-2 bg-[#0B0D12] rounded-lg cursor-pointer"
            />
          </label>

          <label className="space-y-2 block">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-slate-300 font-medium">
                <Volume2 className="w-4 h-4 text-blue-400" />
                Media Volume
              </span>
              <span className="font-mono tabular-nums text-slate-200">{deviceState.volume}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={deviceState.volume}
              onChange={(e) => onUpdateSetting({ volume: Number(e.target.value) })}
              className="w-full accent-blue-500 h-2 bg-[#0B0D12] rounded-lg cursor-pointer"
            />
          </label>
        </div>

        <div className="pt-2 border-t border-white/[0.06] space-y-2.5">
          <p className="text-xs text-slate-400">Ringer Mode &amp; Phone Activity</p>
          <div className="flex flex-wrap gap-2">
            {(['normal', 'vibrate', 'silent'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => handleRingerMode(mode)}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium capitalize transition-colors ${
                  realState?.ringerMode === mode
                    ? 'bg-blue-600 border-blue-500 text-white'
                    : 'bg-[#1B202C] hover:bg-[#232A3A] border-white/[0.08] text-slate-200'
                }`}
              >
                {mode}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleExtraToggle('autoRotate', 'Auto-Rotate', Boolean(realState?.autoRotate))}
              className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                realState?.autoRotate
                  ? 'bg-blue-600 border-blue-500 text-white'
                  : 'bg-[#1B202C] hover:bg-[#232A3A] border-white/[0.08] text-slate-200'
              }`}
            >
              Auto-Rotate
            </button>
            <button
              type="button"
              onClick={() => handleExtraToggle('airplaneMode', 'Airplane Mode', Boolean(realState?.airplaneMode))}
              className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                realState?.airplaneMode
                  ? 'bg-blue-600 border-blue-500 text-white'
                  : 'bg-[#1B202C] hover:bg-[#232A3A] border-white/[0.08] text-slate-200'
              }`}
            >
              Airplane
            </button>
            <button
              type="button"
              onClick={() => handleExtraToggle('hotspot', 'Hotspot', false)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border bg-[#1B202C] hover:bg-[#232A3A] border-white/[0.08] text-xs font-medium text-slate-200 transition-colors"
            >
              Hotspot
            </button>
            <button
              type="button"
              onClick={() => handleExtraToggle('location', 'Location', Boolean(realState?.locationEnabled))}
              className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                realState?.locationEnabled
                  ? 'bg-blue-600 border-blue-500 text-white'
                  : 'bg-[#1B202C] hover:bg-[#232A3A] border-white/[0.08] text-slate-200'
              }`}
            >
              Location
            </button>
            <button
              type="button"
              onClick={() => handleExtraToggle('darkMode', 'Dark Mode', false)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border bg-[#1B202C] hover:bg-[#232A3A] border-white/[0.08] text-xs font-medium text-slate-200 transition-colors"
            >
              Dark Mode
            </button>
          </div>
        </div>

        <div className="pt-2 border-t border-white/[0.06]">
          <p className="text-xs text-slate-400 mb-2.5">Open Android System Settings</p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(SYSTEM_SETTINGS_INTENTS).map(([key, item]) => (
              <button
                key={key}
                type="button"
                onClick={() => triggerUriActionDetailed(`intent:#Intent;action=${item.action};end`)}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#1B202C] hover:bg-[#232A3A] border border-white/[0.08] text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <span>{item.label}</span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="rounded-2xl bg-[#141821] border border-white/[0.08] p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">App Launcher</h2>
            <p className="text-xs text-slate-400">
              {allApps.length} Android apps ready · Tap or say &ldquo;Open Telegram&rdquo;
            </p>
          </div>
          {!appSearch.trim() && (
            <button
              type="button"
              onClick={() => setShowAllApps((prev) => !prev)}
              className="min-h-[36px] px-3 rounded-lg bg-[#1B202C] hover:bg-[#232A3A] text-xs font-medium text-sky-300 whitespace-nowrap"
            >
              {showAllApps ? 'Show Top 12' : `All (${allApps.length})`}
            </button>
          )}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={appSearch}
            onChange={(e) => setAppSearch(e.target.value)}
            placeholder="Search any app (Telegram, Netflix, Paytm, Camera...)"
            aria-label="Search Android apps"
            className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-[#0B0D12] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
          {filteredApps.map((app) => (
            <button
              key={app.key}
              type="button"
              onClick={() => {
                const res = triggerUriActionDetailed(app.intentUri(), app.webUrl || undefined);
                if (!res.opened && app.key === 'camera' && onOpenCamera) {
                  onOpenCamera();
                  onOpenAppAction(app.label, { opened: true, via: 'web_fallback' });
                  return;
                }
                if (!res.opened && app.key === 'calculator' && onOpenCalculator) {
                  onOpenCalculator();
                  onOpenAppAction(app.label, { opened: true, via: 'web_fallback' });
                  return;
                }
                onOpenAppAction(app.label, res);
              }}
              className="min-h-[72px] p-3 rounded-xl bg-[#1B202C] hover:bg-[#232A3A] border border-white/[0.07] flex flex-col items-center justify-center gap-2 transition-colors"
            >
              {APP_ICON_MAP[app.key] || <Smartphone className="w-5 h-5 text-blue-400" />}
              <span className="text-xs font-medium text-slate-200 truncate max-w-full">{app.label}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
