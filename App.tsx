import {
  Bell,
  Calendar,
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  MessageSquare,
  Mic,
  Pause,
  Phone,
  Play,
  Plus,
  ScanEye,
  Send,
  Settings,
  Sliders,
  Smartphone,
  Timer,
  Trash2,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addContactInDb,
  addMessageInDb,
  addReminderInDb,
  auth,
  clearAllMessagesInDb,
  deleteContactInDb,
  deleteMessageInDb,
  deleteReminderInDb,
  ensureUserSetup,
  logoutUser,
  signInWithGoogle,
  subscribeContacts,
  subscribeDeviceState,
  subscribeMessages,
  subscribeReminders,
  subscribeUserProfile,
  testConnection,
  toggleContactFavoriteInDb,
  toggleReminderInDb,
  updateDeviceStateInDb,
  updateUserProfile,
  type ChatMessageRecord,
  type ContactItem,
  type DeviceState,
  type ReminderItem,
  type UserProfile,
} from './lib/firebase';
import {
  createLocalContact,
  createLocalMessage,
  createLocalReminder,
  loadLocalContacts,
  loadLocalDeviceState,
  loadLocalMessages,
  loadLocalProfile,
  loadLocalReminders,
  saveLocalContacts,
  saveLocalDeviceState,
  saveLocalMessages,
  saveLocalProfile,
  saveLocalReminders,
} from './lib/localStore';
import {
  executeJarvisAction,
  getCameraPermissionStatus,
  importDeviceContacts,
  isAndroidBrowser,
  openNativeAccessibilitySettings,
  openNativeDndSettings,
  openNativeWriteSettings,
  requestCameraPermissionOnly,
  setNativeBrightness,
  setNativeSystemSettingReal,
  setNativeVolume,
  toggleHardwareTorchDetailed,
  triggerUriActionDetailed,
  tryBuildInstantClientPlan,
  trySyncFastCommand,
  trySyncFlashlightIntent,
  type ExecutedIntentCard,
  type ProposedAction,
  type TimerActionInput,
  type TimerActionResult,
  type TorchToggleResult,
} from './lib/androidAutomation';
import {
  formatTimerClock,
  formatTimerWords,
  getTimerRemainingSeconds,
  loadTimers,
  saveTimers,
  startTimerRingtoneLoop,
  stopTimerRingtoneLoop,
  unlockTimerAudioContext,
  type JarvisTimer,
} from './lib/timers';
import {
  askAboutScreen,
  captureWebScreenFrame,
  compressImageFileToScreenContext,
  getNativeCapturedScreen,
  isNativeScreenBridgeAvailable,
  isNativeScreenServiceActive,
  isScreenQuestionCommand,
  isWebDisplayCaptureSupported,
  triggerNativeScreenCapture,
  type CapturedScreenContext,
} from './lib/screenReader';
import {
  callLocalOpenSourceBrain,
  isLocalEndpoint,
  loadOpenSourceConfig,
  saveOpenSourceConfig,
  type OpenSourceConfig,
} from './lib/openSourceBrain';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import {
  loadVoiceTone,
  playUltronWakeTone,
  saveVoiceTone,
  useVoiceAssistant,
  type VoiceTone,
} from './hooks/useVoiceAssistant';
import { AndroidApkModal } from './components/AndroidApkModal';
import { AndroidBridgeSheet } from './components/AndroidBridgeSheet';
import { CalculatorModal } from './components/CalculatorModal';
import { CameraModal } from './components/CameraModal';
import { ContactsPanel } from './components/ContactsPanel';
import { ControlsDeck } from './components/ControlsDeck';
import { ScheduleManager } from './components/ScheduleManager';
import { VoiceOrb } from './components/VoiceOrb';

type MobileTab = 'assistant' | 'controls' | 'schedule' | 'contacts';
type DesktopRightTab = 'controls' | 'schedule' | 'contacts';

interface LocalMessageExtra {
  cards?: ExecutedIntentCard[];
  sources?: Array<{ title: string; uri: string }>;
}

const DEFAULT_DEVICE_STATE: DeviceState = {
  ownerId: '',
  wifi: true,
  bluetooth: false,
  mobileData: true,
  dnd: false,
  flashlight: false,
  batterySaver: false,
  brightness: 85,
  volume: 65,
};

const DEFAULT_PROFILE: UserProfile = {
  ownerId: '',
  displayName: 'User',
  voiceLang: 'en-US',
  autoSpeak: true,
  wakeWordEnabled: true,
  wakeWord: 'ultron',
  bridgeWebhookUrl: '',
};

const QUICK_PROMPTS = [
  'Open Spotify, search Batash, and play it',
  'Open Telegram',
  'Set a 5 minute timer',
  'Turn on flashlight',
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [setupReady, setSetupReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [profile, setProfile] = useState<UserProfile>(() => loadLocalProfile(DEFAULT_PROFILE));
  const [deviceState, setDeviceState] = useState<DeviceState>(() =>
    loadLocalDeviceState(DEFAULT_DEVICE_STATE)
  );
  const [reminders, setReminders] = useState<ReminderItem[]>(() => loadLocalReminders());
  const [contacts, setContacts] = useState<ContactItem[]>(() => loadLocalContacts());
  const [messages, setMessages] = useState<ChatMessageRecord[]>(() => loadLocalMessages());
  const [messageExtras, setMessageExtras] = useState<Record<string, LocalMessageExtra>>({});
  const [timers, setTimers] = useState<JarvisTimer[]>(() => loadTimers());
  const [timerNowMs, setTimerNowMs] = useState(() => Date.now());
  const [lastAppLaunch, setLastAppLaunch] = useState<{
    appName: string;
    lastQuery?: string;
    status: string;
    detail: string;
    timestamp: string;
  } | null>(null);

  const [mobileTab, setMobileTab] = useState<MobileTab>('assistant');
  const [desktopRightTab, setDesktopRightTab] = useState<DesktopRightTab>('controls');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [apkModalOpen, setApkModalOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [openSourceConfig, setOpenSourceConfig] = useState<OpenSourceConfig>(() => loadOpenSourceConfig());

  const [inputValue, setInputValue] = useState('');
  const [attachedScreen, setAttachedScreen] = useState<CapturedScreenContext | null>(null);
  const [capturingScreen, setCapturingScreen] = useState(false);
  const [editingWakeWord, setEditingWakeWord] = useState(false);
  const [wakeWordDraft, setWakeWordDraft] = useState('ultron');
  const [isProcessing, setIsProcessing] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [cameraPermState, setCameraPermState] = useState<'granted' | 'prompt' | 'denied' | 'unknown'>('unknown');
  const [cameraBannerDismissed, setCameraBannerDismissed] = useState(false);
  const [cameraPromptNeedsFullMode, setCameraPromptNeedsFullMode] = useState(false);
  const [requestingCameraPerm, setRequestingCameraPerm] = useState(false);
  const [micBannerDismissed, setMicBannerDismissed] = useState(false);
  const [micPromptNeedsFullMode, setMicPromptNeedsFullMode] = useState(false);
  const [requestingMicPerm, setRequestingMicPerm] = useState(false);
  const [voiceTone, setVoiceTone] = useState<VoiceTone>(() => loadVoiceTone());
  const [showChat, setShowChat] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('ultron_show_chat');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [deletingChat, setDeletingChat] = useState(false);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );

  const wakeLockSentinelRef = useRef<{ release: () => Promise<void> } | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const screenFileInputRef = useRef<HTMLInputElement | null>(null);
  const conversationHistoryRef = useRef<Array<{ role: 'user' | 'assistant'; text: string }>>([]);
  const timersRef = useRef<JarvisTimer[]>(timers);
  timersRef.current = timers;
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();

  useEffect(() => {
    testConnection();
    getCameraPermissionStatus().then(setCameraPermState).catch(() => {});
    const timer = setInterval(() => {
      setClockText(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 30000);

    const nav = navigator as unknown as {
      getBattery?: () => Promise<{ level: number; addEventListener: (e: string, cb: () => void) => void }>;
    };
    if (nav.getBattery) {
      nav
        .getBattery()
        .then((bat) => {
          setBatteryLevel(Math.round(bat.level * 100));
          bat.addEventListener('levelchange', () => setBatteryLevel(Math.round(bat.level * 100)));
        })
        .catch(() => {});
    }

    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setSetupReady(false);
      setUser(nextUser);
      if (nextUser) {
        try {
          await ensureUserSetup(nextUser);
          setSetupReady(true);
        } catch (err) {
          setApiError(err instanceof Error ? err.message : 'Unable to initialize cloud sync.');
        }
      } else {
        setProfile(loadLocalProfile(DEFAULT_PROFILE));
        setDeviceState(loadLocalDeviceState(DEFAULT_DEVICE_STATE));
        setReminders(loadLocalReminders());
        setContacts(loadLocalContacts());
        setMessages(loadLocalMessages());
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !setupReady || !user?.uid) return;
    const uid = user.uid;
    const onErr = (err: Error) => setApiError(err.message);

    const unsubProfile = subscribeUserProfile(
      uid,
      (p) => {
        if (p) setProfile(p);
      },
      onErr
    );
    const unsubDevice = subscribeDeviceState(
      uid,
      (d) => {
        if (d) setDeviceState(d);
      },
      onErr
    );
    const unsubReminders = subscribeReminders(uid, setReminders, onErr);
    const unsubContacts = subscribeContacts(uid, setContacts, onErr);
    const unsubMessages = subscribeMessages(uid, setMessages, onErr);

    return () => {
      unsubProfile();
      unsubDevice();
      unsubReminders();
      unsubContacts();
      unsubMessages();
    };
  }, [authReady, setupReady, user?.uid]);

  useEffect(() => {
    if (!profile.ownerId) return;
    if (profile.voiceLang !== 'en-US' && profile.voiceLang !== 'en-IN') {
      if (authReady && setupReady && user?.uid) {
        updateUserProfile(user.uid, { voiceLang: 'en-US' }).catch(() => {});
      } else {
        setProfile((prev) => {
          const next = { ...prev, voiceLang: 'en-US' as const };
          saveLocalProfile(next);
          return next;
        });
      }
    }
  }, [authReady, setupReady, user?.uid, profile.ownerId, profile.voiceLang]);

  const toggleShowChat = useCallback(() => {
    setShowChat((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ultron_show_chat', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const saveMessage = useCallback(
    async (input: { role: 'user' | 'assistant'; text: string; actionSummary?: string }) => {
      if (user?.uid && setupReady) {
        await addMessageInDb(user.uid, input);
        return;
      }
      const nextMsg = createLocalMessage(input);
      setMessages((prev) => {
        const next = [...prev, nextMsg].slice(-120);
        saveLocalMessages(next);
        return next;
      });
    },
    [user?.uid, setupReady]
  );

  const handleDeleteMessage = useCallback(
    async (messageId: string) => {
      if (!messageId || deletingMessageId) return;
      setApiError(null);
      setDeletingMessageId(messageId);
      try {
        if (user?.uid && setupReady) {
          await deleteMessageInDb(user.uid, messageId);
        } else {
          setMessages((prev) => {
            const next = prev.filter((m) => m.id !== messageId);
            saveLocalMessages(next);
            return next;
          });
        }
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Could not delete message.');
      } finally {
        setDeletingMessageId(null);
      }
    },
    [user?.uid, setupReady, deletingMessageId]
  );

  const handleClearChat = useCallback(async () => {
    if (deletingChat) return;
    setApiError(null);
    setDeletingChat(true);
    try {
      if (user?.uid && setupReady) {
        await clearAllMessagesInDb(user.uid);
      } else {
        setMessages([]);
        saveLocalMessages([]);
      }
      conversationHistoryRef.current = [];
      setMessageExtras({});
      setConfirmClearChat(false);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Could not delete chats.');
    } finally {
      setDeletingChat(false);
    }
  }, [user?.uid, setupReady, deletingChat]);

  useEffect(() => {
    if (messages.length === 0 && confirmClearChat) {
      setConfirmClearChat(false);
    }
  }, [messages.length, confirmClearChat]);

  useEffect(() => {
    if (showChat && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages.length, isProcessing, showChat]);

  const handleToggleWakeLock = useCallback(async (enable: boolean) => {
    const nativeRes = setNativeSystemSettingReal('screenWakeLock', { enabled: enable });
    try {
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      if (enable && nav.wakeLock) {
        wakeLockSentinelRef.current = await nav.wakeLock.request('screen');
        setWakeLockActive(true);
      } else if (!enable) {
        if (wakeLockSentinelRef.current) {
          await wakeLockSentinelRef.current.release();
          wakeLockSentinelRef.current = null;
        }
        setWakeLockActive(false);
      } else if (nativeRes?.ok) {
        setWakeLockActive(true);
      } else {
        setWakeLockActive(false);
      }
    } catch {
      setWakeLockActive(Boolean(enable && nativeRes?.ok));
    }
  }, []);

  const handleUpdateProfile = useCallback(
    async (
      updates: Partial<
        Pick<
          UserProfile,
          'displayName' | 'voiceLang' | 'autoSpeak' | 'wakeWordEnabled' | 'wakeWord' | 'bridgeWebhookUrl'
        >
      >
    ) => {
      if (user?.uid && setupReady) {
        await updateUserProfile(user.uid, updates);
        return;
      }
      setProfile((prev) => {
        const next = { ...prev, ...updates, ownerId: 'local' };
        saveLocalProfile(next);
        return next;
      });
    },
    [user?.uid, setupReady]
  );

  const handleUpdateDeviceState = useCallback(
    async (updates: Partial<Omit<DeviceState, 'ownerId'>>) => {
      if (typeof updates.volume === 'number') {
        setNativeVolume(updates.volume);
      }
      if (typeof updates.brightness === 'number') {
        setNativeBrightness(updates.brightness);
      }
      if (user?.uid && setupReady) {
        await updateDeviceStateInDb(user.uid, updates);
        return;
      }
      setDeviceState((prev) => {
        const next = { ...prev, ...updates, ownerId: 'local' };
        saveLocalDeviceState(next);
        return next;
      });
    },
    [user?.uid, setupReady]
  );

  const handleAddReminder = useCallback(
    async (input: {
      title: string;
      kind: 'reminder' | 'schedule';
      scheduledTime: string;
      dateStr: string;
      priority: 'normal' | 'high';
    }) => {
      if (user?.uid && setupReady) {
        return addReminderInDb(user.uid, input);
      }
      const item = createLocalReminder(input);
      setReminders((prev) => {
        const next = [item, ...prev];
        saveLocalReminders(next);
        return next;
      });
      return item.id;
    },
    [user?.uid, setupReady]
  );

  const handleToggleReminder = useCallback(
    async (id: string, completed: boolean) => {
      if (user?.uid && setupReady) {
        await toggleReminderInDb(user.uid, id, completed);
        return;
      }
      setReminders((prev) => {
        const next = prev.map((r) => (r.id === id ? { ...r, completed } : r));
        saveLocalReminders(next);
        return next;
      });
    },
    [user?.uid, setupReady]
  );

  const handleDeleteReminder = useCallback(
    async (id: string) => {
      if (user?.uid && setupReady) {
        await deleteReminderInDb(user.uid, id);
        return;
      }
      setReminders((prev) => {
        const next = prev.filter((r) => r.id !== id);
        saveLocalReminders(next);
        return next;
      });
    },
    [user?.uid, setupReady]
  );

  const handleAddContact = useCallback(
    async (input: { name: string; phone: string; relation?: string; favorite?: boolean }) => {
      if (user?.uid && setupReady) {
        return addContactInDb(user.uid, input);
      }
      const item = createLocalContact(input);
      setContacts((prev) => {
        const next = [item, ...prev];
        saveLocalContacts(next);
        return next;
      });
      return item.id;
    },
    [user?.uid, setupReady]
  );

  const handleToggleContactFav = useCallback(
    async (id: string, favorite: boolean) => {
      if (user?.uid && setupReady) {
        await toggleContactFavoriteInDb(user.uid, id, favorite);
        return;
      }
      setContacts((prev) => {
        const next = prev.map((c) => (c.id === id ? { ...c, favorite } : c));
        saveLocalContacts(next);
        return next;
      });
    },
    [user?.uid, setupReady]
  );

  const handleDeleteContact = useCallback(
    async (id: string) => {
      if (user?.uid && setupReady) {
        await deleteContactInDb(user.uid, id);
        return;
      }
      setContacts((prev) => {
        const next = prev.filter((c) => c.id !== id);
        saveLocalContacts(next);
        return next;
      });
    },
    [user?.uid, setupReady]
  );

  const handleSetWakeWord = useCallback(
    async (nextWord: string) => {
      await handleUpdateProfile({ wakeWord: nextWord });
      try {
        const win = window as unknown as { UltronNative?: { setWakeWord?: (w: string) => void } };
        win.UltronNative?.setWakeWord?.(nextWord);
      } catch {
        // Ignore bridge errors
      }
    },
    [handleUpdateProfile]
  );

  const speakRef = useRef<(text: string) => void>(() => {});

  useEffect(() => {
    saveTimers(timers);
  }, [timers]);

  const hasActiveOrRingingTimer = timers.some((t) => t.status === 'running' || t.status === 'ringing');
  const ringingTimerLabels = timers
    .filter((t) => t.status === 'ringing')
    .map((t) => t.label)
    .join(', ');
  const hasRingingTimer = Boolean(ringingTimerLabels);

  useEffect(() => {
    if (!hasRingingTimer) {
      stopTimerRingtoneLoop();
      return;
    }
    startTimerRingtoneLoop(ringingTimerLabels);
  }, [hasRingingTimer, ringingTimerLabels]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const win = window as unknown as {
      __ultronNativeTimerStopped?: () => void;
    };
    win.__ultronNativeTimerStopped = () => {
      stopTimerRingtoneLoop();
      setTimers((prev) => prev.filter((t) => t.status !== 'ringing'));
    };
    return () => {
      delete win.__ultronNativeTimerStopped;
    };
  }, []);

  useEffect(() => {
    return () => {
      stopTimerRingtoneLoop();
    };
  }, []);

  useEffect(() => {
    if (!hasActiveOrRingingTimer) return;
    const interval = setInterval(() => {
      const now = Date.now();
      setTimerNowMs(now);
      let completedLabels: string[] = [];
      setTimers((prev) => {
        let changed = false;
        const next = prev.map((t) => {
          if (t.status === 'running' && t.endsAtMs !== null && t.endsAtMs <= now) {
            changed = true;
            completedLabels.push(t.label);
            return { ...t, remainingSeconds: 0, endsAtMs: null, status: 'ringing' as const };
          }
          return t;
        });
        return changed ? next : prev;
      });
      if (completedLabels.length > 0) {
        const labelStr = completedLabels.join(', ');
        startTimerRingtoneLoop(labelStr);
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          navigator.vibrate([300, 150, 300, 150, 500]);
        }
        const msg = `Time is up for ${labelStr}.`;
        try {
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification('Ultron Timer', { body: msg });
          }
        } catch {
          // Ignore notification errors in restricted contexts
        }
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [hasActiveOrRingingTimer]);

  const handleManageTimer = useCallback((input: TimerActionInput): TimerActionResult => {
    const now = Date.now();
    const current = timersRef.current;
    const native = (
      window as unknown as {
        UltronNative?: {
          scheduleNativeTimer?: (id: string, durationSeconds: number, label: string) => boolean;
          cancelNativeTimer?: (id: string) => boolean;
          cancelAllNativeTimers?: () => boolean;
          stopTimerAlarm?: () => boolean;
        };
      }
    ).UltronNative;

    if (input.action === 'start') {
      unlockTimerAudioContext();
      const duration = Math.max(1, Math.round(input.durationSeconds || 60));
      const label = (input.label || 'Timer').trim() || 'Timer';
      const newTimer: JarvisTimer = {
        id: `timer_${now}_${Math.random().toString(36).slice(2, 6)}`,
        label,
        durationSeconds: duration,
        remainingSeconds: duration,
        endsAtMs: now + duration * 1000,
        status: 'running',
        createdAtMs: now,
      };
      setTimers((prev) => [newTimer, ...prev].slice(0, 10));
      setTimerNowMs(now);
      native?.scheduleNativeTimer?.(newTimer.id, duration, label);
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
          Notification.requestPermission().catch(() => {});
        }
      } catch {
        // Ignore notification permission errors
      }
      return {
        title: `Timer Started: ${label}`,
        detail: `Counting down ${formatTimerWords(duration)}`,
      };
    }

    if (input.action === 'pause') {
      const target =
        (input.label
          ? current.find(
              (t) =>
                t.status === 'running' &&
                t.label.toLowerCase().includes(input.label!.toLowerCase())
            )
          : undefined) || current.find((t) => t.status === 'running');
      if (!target) {
        return { title: 'No Running Timer', detail: 'No active timer to pause.' };
      }
      native?.cancelNativeTimer?.(target.id);
      const left = getTimerRemainingSeconds(target, now);
      setTimers((prev) =>
        prev.map((t) =>
          t.id === target.id ? { ...t, status: 'paused', remainingSeconds: left, endsAtMs: null } : t
        )
      );
      return {
        title: `Paused: ${target.label}`,
        detail: `${formatTimerWords(left)} remaining`,
      };
    }

    if (input.action === 'resume') {
      unlockTimerAudioContext();
      const target =
        (input.label
          ? current.find(
              (t) =>
                t.status === 'paused' &&
                t.label.toLowerCase().includes(input.label!.toLowerCase())
            )
          : undefined) || current.find((t) => t.status === 'paused');
      if (!target) {
        return { title: 'No Paused Timer', detail: 'No paused timer to resume.' };
      }
      const rem = Math.max(1, target.remainingSeconds);
      native?.scheduleNativeTimer?.(target.id, rem, target.label);
      setTimers((prev) =>
        prev.map((t) =>
          t.id === target.id
            ? { ...t, status: 'running', endsAtMs: now + rem * 1000 }
            : t
        )
      );
      return {
        title: `Resumed: ${target.label}`,
        detail: `${formatTimerWords(target.remainingSeconds)} remaining`,
      };
    }

    if (input.action === 'stop_alarm') {
      const ringingCount = current.filter((t) => t.status === 'ringing').length;
      stopTimerRingtoneLoop();
      native?.stopTimerAlarm?.();
      setTimers((prev) => prev.filter((t) => t.status !== 'ringing'));
      return {
        title: ringingCount > 0 ? 'Timer Alarm Stopped' : 'No Ringing Timers',
        detail: ringingCount > 0 ? 'Dismissed finished timer alarm.' : 'All clear.',
      };
    }

    if (input.action === 'cancel') {
      if (input.label) {
        const lowerLabel = input.label.toLowerCase();
        const removed = current.filter((t) => t.label.toLowerCase().includes(lowerLabel));
        removed.forEach((t) => native?.cancelNativeTimer?.(t.id));
        const remaining = current.filter((t) => !t.label.toLowerCase().includes(lowerLabel));
        if (!remaining.some((t) => t.status === 'ringing')) {
          stopTimerRingtoneLoop();
        }
        setTimers(remaining);
        return {
          title: `Cancelled Timer: ${input.label}`,
          detail: `${remaining.length} active timer(s) left`,
        };
      }
      stopTimerRingtoneLoop();
      native?.cancelAllNativeTimers?.();
      setTimers([]);
      return { title: 'All Timers Cancelled', detail: 'Cleared all active timers.' };
    }

    const active = current.filter((t) => t.status !== 'completed');
    return {
      title: `${active.length} Active Timer${active.length === 1 ? '' : 's'}`,
      detail:
        active.length > 0
          ? active.map((t) => `${t.label}: ${formatTimerClock(getTimerRemainingSeconds(t, now))}`).join(' · ')
          : 'No active timers.',
    };
  }, []);

  const processCommand = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || isProcessing) return;

      unlockTimerAudioContext();
      const syncFast = trySyncFastCommand(trimmed, contacts);
      const syncFlashTarget = trySyncFlashlightIntent(trimmed);
      const preTorchPromise: Promise<TorchToggleResult> | null =
        syncFlashTarget !== null ? toggleHardwareTorchDetailed(syncFlashTarget) : null;
      const nowSnap = Date.now();
      const activeTimersContext = timersRef.current.map((t) => ({
        label: t.label,
        status: t.status,
        remainingSeconds: getTimerRemainingSeconds(t, nowSnap),
        durationSeconds: t.durationSeconds,
      }));

      setApiError(null);
      setIsProcessing(true);
      setInputValue('');

      saveMessage({
        role: 'user',
        text: trimmed,
      }).catch(() => {});

      try {
        const recentHistory =
          conversationHistoryRef.current.length > 0
            ? conversationHistoryRef.current.slice(-6)
            : messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));

        let reply = 'Done.';
        let actions: ProposedAction[] = [];
        let sources: Array<{ title: string; uri: string }> | undefined;

        const instantPlan = tryBuildInstantClientPlan(
          trimmed,
          lastAppLaunch,
          hasRingingTimer,
          deviceState
        );
        const shouldAnswerFromScreen =
          Boolean(attachedScreen) || (!instantPlan && isScreenQuestionCommand(trimmed));

        if (shouldAnswerFromScreen) {
          let screenContext: CapturedScreenContext | null = attachedScreen;

          if (!screenContext && isNativeScreenBridgeAvailable()) {
            if (!isNativeScreenServiceActive()) {
              const enableCard: ExecutedIntentCard = {
                id: `screen_a11y_${Date.now()}`,
                title: 'Enable Accessibility to Read Screen',
                detail:
                  'Turn ON Ultron Accessibility Service in Android Settings so Ultron can read the app you are watching.',
                category: 'accessibility',
                actionButtonLabel: 'Enable Accessibility',
                actionKind: 'open_accessibility_settings',
                accessibilityPayload: {
                  action: 'READ_ACTIVE_WINDOW_TREE',
                  params: {},
                  timestamp: new Date().toISOString(),
                },
                bridgeDispatched: false,
                autoLaunched: false,
              };
              const msg =
                'Turn on Ultron Accessibility Service in Android Settings so I can read what is on your screen.';
              setMessageExtras((prev) => ({
                ...prev,
                [msg.slice(0, 120)]: { cards: [enableCard] },
              }));
              speakRef.current(msg);
              await saveMessage({
                role: 'assistant',
                text: msg,
                actionSummary: enableCard.title,
              });
              return;
            }

            screenContext = getNativeCapturedScreen(150_000);
            if (!screenContext?.ok) {
              triggerNativeScreenCapture();
              await new Promise((resolve) => setTimeout(resolve, 480));
              screenContext = getNativeCapturedScreen(150_000);
            }
          }

          if (!screenContext?.ok && !isNativeScreenBridgeAvailable() && isWebDisplayCaptureSupported()) {
            try {
              screenContext = await captureWebScreenFrame();
            } catch {
              screenContext = null;
            }
          }

          if (screenContext?.ok) {
            const screenAns = await askAboutScreen({
              question: trimmed,
              screen: screenContext,
              wakeWord: profile.wakeWord || 'ultron',
              voiceTone,
              history: recentHistory,
            });
            setAttachedScreen(null);
            reply = screenAns.reply;
            conversationHistoryRef.current = [
              ...conversationHistoryRef.current,
              { role: 'user' as const, text: trimmed },
              { role: 'assistant' as const, text: reply },
            ].slice(-12);
            speakRef.current(reply);
            await saveMessage({
              role: 'assistant',
              text: reply,
              actionSummary: screenAns.usedImage
                ? 'Answered from screen image'
                : 'Answered from screen text',
            });
            return;
          }

          const noScreenMsg = isNativeScreenBridgeAvailable()
            ? 'I could not capture the previous screen yet. While watching another app, say "Ultron" followed by your question.'
            : 'Tap the Screen icon next to the input bar to share your screen or attach a screenshot, then ask your question.';
          speakRef.current(noScreenMsg);
          await saveMessage({
            role: 'assistant',
            text: noScreenMsg,
            actionSummary: 'Screen capture needed',
          });
          return;
        }

        if (instantPlan) {
          reply = instantPlan.reply;
          actions = instantPlan.actions;
        } else if (
          openSourceConfig.brainMode === 'opensource' &&
          isLocalEndpoint(openSourceConfig.endpoint)
        ) {
          const ossResult = await callLocalOpenSourceBrain({
            config: openSourceConfig,
            command: trimmed,
            history: recentHistory,
            contacts,
            deviceState,
            reminders,
            activeTimers: activeTimersContext,
            lastAppLaunch,
          });
          reply = ossResult.reply;
          actions = ossResult.actions;
        } else {
          const res = await fetch('/api/jarvis', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              command: trimmed,
              history: recentHistory,
              brainMode: openSourceConfig.brainMode,
              openSourceEndpoint:
                openSourceConfig.brainMode === 'opensource' ? openSourceConfig.endpoint : undefined,
              openSourceModel:
                openSourceConfig.brainMode === 'opensource' ? openSourceConfig.model : undefined,
              context: {
                currentTime: new Date().toLocaleString(),
                todayDate: new Date().toISOString().slice(0, 10),
                wakeWord: profile.wakeWord || 'ultron',
                voiceLang: profile.voiceLang || 'en-US',
                voiceTone,
                contacts: contacts.map((c) => ({ name: c.name, phone: c.phone, relation: c.relation })),
                deviceState,
                upcomingReminders: reminders.slice(0, 20).map((r) => ({
                  id: r.id,
                  title: r.title,
                  kind: r.kind,
                  scheduledTime: r.scheduledTime,
                  dateStr: r.dateStr,
                  completed: r.completed,
                })),
                activeTimers: activeTimersContext,
                lastAppLaunch,
              },
            }),
          });

          const data = (await res.json()) as {
            reply?: string;
            actions?: ProposedAction[];
            sources?: Array<{ title: string; uri: string }>;
            error?: string;
          };

          if (!res.ok || data.error) {
            throw new Error(data.error || `Jarvis server error (${res.status})`);
          }

          reply = (data.reply || 'Done.').trim();
          actions = Array.isArray(data.actions) ? data.actions : [];
          sources = data.sources;
        }

        const preTorchResult = preTorchPromise ? await preTorchPromise : null;
        if (preTorchResult) {
          if (preTorchResult.ok && syncFlashTarget === true) {
            setCameraPermState('granted');
          } else {
            getCameraPermissionStatus().then(setCameraPermState).catch(() => {});
          }
        }

        const executedCards: ExecutedIntentCard[] = [];

        for (const act of actions) {
          const isFlashlightAction =
            act.tool === 'control_device_setting' && act.args?.setting === 'flashlight';
          const card = await executeJarvisAction(
            act,
            {
              contacts,
              reminders,
              deviceState,
              bridgeWebhookUrl: profile.bridgeWebhookUrl,
              onUpdateDeviceState: handleUpdateDeviceState,
              onAddReminder: handleAddReminder,
              onToggleReminder: handleToggleReminder,
              onDeleteReminder: handleDeleteReminder,
              onAddContact: handleAddContact,
              onToggleWakeLock: handleToggleWakeLock,
              onSetWakeWord: handleSetWakeWord,
              onManageTimer: handleManageTimer,
              onOpenCamera: () => setCameraOpen(true),
              onOpenCalculator: () => setCalculatorOpen(true),
            },
            syncFast,
            isFlashlightAction ? preTorchResult : null
          );
          executedCards.push(card);
        }

        const failedFlashlightCard = executedCards.find(
          (c) =>
            c.category === 'setting' &&
            !c.autoLaunched &&
            c.accessibilityPayload?.params?.setting === 'flashlight'
        );
        if (failedFlashlightCard) {
          reply = failedFlashlightCard.detail;
        }

        const weatherCard = [...executedCards].reverse().find((c) => c.category === 'weather');
        if (weatherCard) {
          reply = weatherCard.detail;
        }

        const screenshotCard = [...executedCards]
          .reverse()
          .find(
            (c) =>
              c.category === 'accessibility' &&
              c.accessibilityPayload?.action === 'GLOBAL_ACTION_TAKE_SCREENSHOT'
          );
        if (screenshotCard) {
          reply = screenshotCard.detail;
        }

        const brightnessPermCard = executedCards.find(
          (c) => c.actionKind === 'open_write_settings' || c.actionKind === 'open_dnd_settings'
        );
        if (brightnessPermCard && !failedFlashlightCard) {
          reply = brightnessPermCard.detail;
        }

        const callCard = [...executedCards].reverse().find((c) => c.category === 'call');
        if (callCard) {
          const contactLabel = callCard.appLabel || 'that contact';
          if (!callCard.intentUri && !callCard.bridgeDispatched) {
            reply = `${contactLabel} is not in your saved Voice Contacts yet. ${callCard.detail}`;
          } else if (callCard.launchStatus === 'blocked') {
            reply = `Could not auto-dial ${contactLabel}: ${callCard.detail}`;
          } else if (callCard.launchStatus === 'native_intent' || callCard.launchStatus === 'bridged') {
            reply = `${reply}\n\n(Status: Calling ${contactLabel} — ${callCard.detail})`;
          }
        }

        const appCard = [...executedCards]
          .reverse()
          .find((c) => c.launchStatus && (c.category === 'app' || c.category === 'accessibility'));

        if (appCard) {
          const launchSnapshot = {
            appName: appCard.appLabel || appCard.title,
            lastQuery:
              appCard.searchQuery ||
              (appCard.appLabel === lastAppLaunch?.appName ? lastAppLaunch?.lastQuery : undefined),
            status: appCard.launchStatus || 'unknown',
            detail: appCard.detail,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          };
          setLastAppLaunch(launchSnapshot);

          if (appCard.launchStatus === 'blocked') {
            reply = `Could not auto-open ${launchSnapshot.appName}: ${appCard.detail}`;
          } else if (appCard.launchStatus === 'unknown_app') {
            reply = `${launchSnapshot.appName} is not in my built-in Android package list, so it did not launch directly. I opened Play Store search instead—you can add its package ID in Bridge & Voice settings or connect the Android Bridge to open any installed app.`;
          } else if (appCard.actionKind === 'open_accessibility_settings') {
            reply = appCard.detail;
          } else if (appCard.category === 'accessibility' && !appCard.autoLaunched) {
            reply = appCard.detail;
          } else if (appCard.resolvedTitle && appCard.launchStatus === 'web_fallback') {
            reply = `Playing "${appCard.resolvedTitle}" on ${launchSnapshot.appName}.`;
          } else if (appCard.resolvedTitle && (appCard.launchStatus === 'native_intent' || appCard.launchStatus === 'bridged')) {
            reply = `Playing "${appCard.resolvedTitle}" in ${launchSnapshot.appName}.`;
          } else if (appCard.launchStatus === 'web_fallback') {
            reply = `${reply}\n\n(Status: ${appCard.detail})`;
          } else if (appCard.launchStatus === 'native_intent' || appCard.launchStatus === 'bridged') {
            reply = `${reply}\n\n(Status: ${launchSnapshot.appName} opened on your device.)`;
          }
        }

        conversationHistoryRef.current = [
          ...conversationHistoryRef.current,
          { role: 'user' as const, text: trimmed },
          { role: 'assistant' as const, text: reply },
        ].slice(-12);

        if (executedCards.length > 0 || (sources && sources.length > 0)) {
          const key = reply.slice(0, 120);
          setMessageExtras((prev) => ({
            ...prev,
            [key]: { cards: executedCards, sources },
          }));
        }

        speakRef.current(reply);

        const actionSummary = executedCards.map((c) => c.title).join(' · ').slice(0, 280);
        saveMessage({
          role: 'assistant',
          text: reply,
          actionSummary,
        }).catch((dbErr) => {
          setApiError(dbErr instanceof Error ? dbErr.message : 'Unable to save reply.');
        });
      } catch (err) {
        const isAbort =
          err instanceof Error &&
          (err.name === 'AbortError' ||
            err.name === 'TimeoutError' ||
            err.message.includes('This operation was aborted'));
        setApiError(
          isAbort
            ? 'Ultron timed out waiting for the AI model. Please try again.'
            : err instanceof Error
              ? err.message
              : 'Unable to reach Jarvis.'
        );
      } finally {
        setIsProcessing(false);
      }
    },
    [
      saveMessage,
      isProcessing,
      messages,
      contacts,
      deviceState,
      reminders,
      openSourceConfig,
      profile.bridgeWebhookUrl,
      profile.wakeWord,
      profile.voiceLang,
      voiceTone,
      lastAppLaunch,
      handleUpdateDeviceState,
      handleAddReminder,
      handleToggleReminder,
      handleDeleteReminder,
      handleAddContact,
      handleToggleWakeLock,
      handleSetWakeWord,
      handleManageTimer,
      attachedScreen,
    ]
  );

  const handleCaptureScreen = useCallback(async () => {
    setApiError(null);
    if (isNativeScreenBridgeAvailable()) {
      if (!isNativeScreenServiceActive()) {
        openNativeAccessibilitySettings();
        return;
      }
      setCapturingScreen(true);
      try {
        triggerNativeScreenCapture();
        await new Promise((resolve) => setTimeout(resolve, 450));
        const captured = getNativeCapturedScreen(180_000);
        if (captured?.ok) {
          setAttachedScreen(captured);
        } else {
          setApiError('Switch to the app you want to read, or say "Ultron" while watching it.');
        }
      } finally {
        setCapturingScreen(false);
      }
      return;
    }

    if (isWebDisplayCaptureSupported()) {
      setCapturingScreen(true);
      try {
        const captured = await captureWebScreenFrame();
        setAttachedScreen(captured);
      } catch (err) {
        if (screenFileInputRef.current) {
          screenFileInputRef.current.click();
        } else {
          setApiError(err instanceof Error ? err.message : 'Unable to capture screen.');
        }
      } finally {
        setCapturingScreen(false);
      }
      return;
    }

    screenFileInputRef.current?.click();
  }, []);

  const handleScreenFileChange = useCallback(async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCapturingScreen(true);
    setApiError(null);
    try {
      const captured = await compressImageFileToScreenContext(file);
      setAttachedScreen(captured);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Could not read that screenshot.');
    } finally {
      setCapturingScreen(false);
    }
  }, []);

  const {
    speechSupported,
    isListening,
    isSpeaking,
    isWakeArmed,
    isManuallyMuted,
    micPermState,
    voiceError,
    startListening,
    stopListening,
    tryGestureUnlock,
    requestMicPermission,
    armForCommand,
    speak,
    stopSpeaking,
  } = useVoiceAssistant({
    voiceLang: profile.voiceLang,
    voiceTone,
    autoSpeak: profile.autoSpeak,
    wakeWordEnabled: profile.wakeWordEnabled,
    wakeWord: profile.wakeWord || 'ultron',
    onWakeDetected: () => {
      speakRef.current('Yes?');
    },
    onFinalTranscript: processCommand,
  });

  speakRef.current = speak;

  // Hands-free auto-start: never force touching the core to speak
  useEffect(() => {
    if (
      !speechSupported ||
      isManuallyMuted ||
      isListening ||
      isSpeaking ||
      isProcessing
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      startListening(true, true, false);
    }, 380);
    return () => window.clearTimeout(timer);
  }, [
    speechSupported,
    isManuallyMuted,
    isListening,
    isSpeaking,
    isProcessing,
    profile.wakeWordEnabled,
    startListening,
  ]);

  // Any interaction anywhere on the page or returning to the tab immediately arms hands-free listening
  useEffect(() => {
    if (!speechSupported) return;
    const ensureHandsFree = () => {
      if (!isManuallyMuted && !isListening && !isSpeaking && !isProcessing) {
        tryGestureUnlock();
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        ensureHandsFree();
      }
    };
    window.addEventListener('pointerdown', ensureHandsFree, { passive: true });
    window.addEventListener('keydown', ensureHandsFree, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pointerdown', ensureHandsFree);
      window.removeEventListener('keydown', ensureHandsFree);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [speechSupported, isManuallyMuted, isListening, isSpeaking, isProcessing, tryGestureUnlock]);

  const voiceCmdHandledRef = useRef(false);
  useEffect(() => {

    const triggerNativeWake = (cmd: string, armed: boolean) => {
      const cleanCmd = cmd.trim();
      if (cleanCmd) {
        processCommand(cleanCmd);
      } else if (armed) {
        playUltronWakeTone();
        armForCommand(15000);
        startListening(true, true, true);
      }
    };

    const win = window as unknown as {
      __ultronNativeWake?: (cmd: string, armed: boolean) => string;
      UltronNative?: { consumePendingNativeWake?: () => string };
    };
    win.__ultronNativeWake = (cmd: string, armed: boolean) => {
      triggerNativeWake(cmd, armed);
      return 'handled';
    };

    if (!voiceCmdHandledRef.current) {
      voiceCmdHandledRef.current = true;
      try {
        const rawNativeWake = win.UltronNative?.consumePendingNativeWake?.();
        if (rawNativeWake) {
          const parsed = JSON.parse(rawNativeWake) as { command?: string; armed?: boolean };
          if (parsed.command?.trim() || parsed.armed) {
            triggerNativeWake(parsed.command || '', Boolean(parsed.armed));
          }
        }
      } catch {
        // Ignore bridge parse errors
      }

      try {
        const params = new URLSearchParams(window.location.search);
        const pendingCmd = params.get('voiceCommand')?.trim();
        const wakeArmed = params.get('wakeArmed') === '1';
        if (pendingCmd || wakeArmed) {
          params.delete('voiceCommand');
          params.delete('wakeArmed');
          const nextQuery = params.toString();
          const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
          window.history.replaceState({}, '', nextUrl);
          triggerNativeWake(pendingCmd || '', wakeArmed);
        }
      } catch {
        // Ignore URL parsing errors
      }
    }

    return () => {
      delete win.__ultronNativeWake;
    };
  }, [processCommand, armForCommand, startListening]);

  const handleToggleListen = () => {
    if (!isListening) {
      startListening(true, false, profile.wakeWordEnabled);
    } else if (profile.wakeWordEnabled && !isWakeArmed) {
      armForCommand(15000);
      speakRef.current('Yes?');
    } else {
      stopListening();
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!inputValue.trim()) return;
    processCommand(inputValue);
  };

  const handleSignIn = async () => {
    setApiError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Sign-in cancelled or failed.');
    }
  };

  const assistantMessages = messages.filter((m) => m.role === 'assistant');
  const brightnessOverlayOpacity = Math.max(0, Math.min(0.55, (100 - deviceState.brightness) * 0.0055));

  return (
    <div className="min-h-screen bg-[#0B0D12] text-[#F3F5F8] flex flex-col">
      {brightnessOverlayOpacity > 0 && (
        <div
          aria-hidden="true"
          style={{ opacity: brightnessOverlayOpacity }}
          className="fixed inset-0 bg-black pointer-events-none z-40 transition-opacity duration-200"
        />
      )}

      {/* Top Bar: strict 3-zone contract, <= 56px on mobile */}
      <header className="sticky top-0 z-30 h-14 bg-[#0B0D12]/90 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setMobileTab('assistant');
            }}
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Jarvis
          </a>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-400">
            <button
              type="button"
              onClick={() => setDesktopRightTab('controls')}
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                desktopRightTab === 'controls' ? 'text-white underline underline-offset-8 decoration-blue-500' : ''
              }`}
            >
              Device Controls
            </button>
            <button
              type="button"
              onClick={() => setDesktopRightTab('controls')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Apps
            </button>
            <button
              type="button"
              onClick={() => setDesktopRightTab('schedule')}
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                desktopRightTab === 'schedule' ? 'text-white underline underline-offset-8 decoration-blue-500' : ''
              }`}
            >
              Schedule
            </button>
            <button
              type="button"
              onClick={() => setDesktopRightTab('contacts')}
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                desktopRightTab === 'contacts' ? 'text-white underline underline-offset-8 decoration-blue-500' : ''
              }`}
            >
              Contacts
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setApkModalOpen(true)}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-sky-600/20 hover:bg-sky-600/30 border border-sky-400/30 text-xs font-medium text-sky-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Smartphone className="w-4 h-4 text-sky-400" />
              <span>Android APK</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#141821] hover:bg-[#1B202C] border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              <Settings className="w-4 h-4 text-blue-400" />
              <span>Bridge &amp; Voice</span>
            </button>
          </div>
        </div>
      </header>

      {!isOnline && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2 text-xs text-amber-200 flex items-center justify-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>Offline Mode · Cached schedule and device controls remain available.</span>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4 pb-24 lg:pb-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Assistant Console: visible on desktop always, or on mobile when tab === 'assistant' */}
        <section
          className={`lg:col-span-7 rounded-3xl bg-[#141821] border border-white/[0.08] flex flex-col overflow-hidden ${
            mobileTab === 'assistant' ? 'flex' : 'hidden lg:flex'
          } min-h-[calc(100vh-11rem)] lg:h-[calc(100vh-6.5rem)]`}
        >
          {/* Console Header Strip */}
          <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-white truncate">
                Hi {profile.displayName}
              </h1>
              <p className="text-xs text-slate-400 font-mono tabular-nums">
                {clockText}
                {batteryLevel !== null ? ` · Battery ${batteryLevel}%` : ''}
                {` · ${reminders.filter((r) => !r.completed).length} pending`}
                {` · ${
                  openSourceConfig.brainMode === 'opensource'
                    ? `Brain: ${openSourceConfig.model}`
                    : 'Brain: Gemini'
                }`}
              </p>
            </div>

            {!isInstalled && (
              <div className="flex items-center gap-2 shrink-0">
                {isAndroidBrowser() && typeof window !== 'undefined' && window.self !== window.top && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open outside preview frame to launch native Android apps directly"
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#141B29] hover:bg-[#1B2436] border border-sky-400/25 text-xs font-medium text-sky-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Full Mode
                  </a>
                )}
                {(isInstallable || isIOS) && (
                  <button
                    type="button"
                    onClick={() => (isInstallable ? install() : setShowIOSGuide(true))}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Install App
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Voice Core */}
          <div className="px-4 py-4 border-b border-white/[0.06] bg-[#0B101B]">
            <VoiceOrb
              isListening={isListening}
              isProcessing={isProcessing}
              isSpeaking={isSpeaking}
              isWakeArmed={isWakeArmed}
              isManuallyMuted={isManuallyMuted}
              micPermState={micPermState}
              wakeWord={profile.wakeWord || 'ultron'}
              wakeWordEnabled={profile.wakeWordEnabled}
              speechSupported={speechSupported}
              onToggleListen={handleToggleListen}
              onStopSpeaking={stopSpeaking}
            />

            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-3 text-xs text-slate-400">
              {editingWakeWord ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await handleSetWakeWord(wakeWordDraft);
                    setEditingWakeWord(false);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    minLength={2}
                    maxLength={40}
                    value={wakeWordDraft}
                    onChange={(e) => setWakeWordDraft(e.target.value)}
                    placeholder="ultron"
                    aria-label="Wake word"
                    className="w-36 min-h-[36px] px-2.5 rounded-lg bg-[#070A10] border border-sky-400/35 text-xs text-white focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="submit"
                    className="min-h-[36px] px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white transition-colors whitespace-nowrap"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingWakeWord(false)}
                    className="min-h-[36px] px-2.5 rounded-lg bg-[#141B29] text-xs text-slate-300 hover:text-white transition-colors whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <span>
                    Responding word:{' '}
                    <strong className="text-sky-300 font-medium">{profile.wakeWord || 'ultron'}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setWakeWordDraft(profile.wakeWord || 'ultron');
                      setEditingWakeWord(true);
                    }}
                    className="text-sky-400 hover:text-sky-300 underline underline-offset-4 transition-colors whitespace-nowrap"
                  >
                    Change word
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      handleUpdateProfile({ wakeWordEnabled: !profile.wakeWordEnabled }).catch(() => {});
                    }}
                    className="text-slate-300 hover:text-white underline underline-offset-4 transition-colors whitespace-nowrap"
                  >
                    Wake mode: {profile.wakeWordEnabled ? 'On' : 'Off'}
                  </button>
                  {isListening ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={stopListening}
                        className="text-slate-400 hover:text-rose-300 underline underline-offset-4 transition-colors whitespace-nowrap"
                      >
                        Mute mic
                      </button>
                    </>
                  ) : isManuallyMuted && speechSupported ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => startListening(true, false, false)}
                        className="text-sky-400 hover:text-sky-300 underline underline-offset-4 transition-colors whitespace-nowrap"
                      >
                        Resume hands-free
                      </button>
                    </>
                  ) : null}
                  {speechSupported && micPermState !== 'granted' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={async () => {
                          setApiError(null);
                          const res = await requestMicPermission();
                          if (!res.ok) {
                            if (res.iframeBlocked) setMicPromptNeedsFullMode(true);
                            setApiError(res.error || 'Could not enable microphone.');
                          }
                        }}
                        className="text-sky-300 hover:text-sky-200 underline underline-offset-4 transition-colors whitespace-nowrap"
                      >
                        Allow mic
                      </button>
                    </>
                  )}
                  {cameraPermState !== 'granted' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={async () => {
                          setApiError(null);
                          const res = await toggleHardwareTorchDetailed(true);
                          if (res.ok) {
                            setCameraPermState('granted');
                            await handleUpdateDeviceState({ flashlight: true });
                            speakRef.current('Flashlight permission enabled and flash turned on.');
                          } else {
                            getCameraPermissionStatus().then(setCameraPermState).catch(() => {});
                            setApiError(res.error || 'Could not enable flash permission.');
                          }
                        }}
                        className="text-amber-300 hover:text-amber-200 underline underline-offset-4 transition-colors whitespace-nowrap"
                      >
                        Allow flash
                      </button>
                    </>
                  )}
                </>
              )}
            </div>

            {speechSupported && micPermState !== 'granted' && !micBannerDismissed && (
              <div className="mt-3 rounded-xl bg-sky-500/10 border border-sky-400/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Mic className="w-4 h-4 text-sky-300 shrink-0" />
                  <p className="text-xs text-sky-100 leading-snug">
                    {micPromptNeedsFullMode
                      ? 'Microphone is blocked inside this preview frame. Open Full Mode for hands-free voice.'
                      : 'Allow Microphone once so Ultron listens automatically without touching the core.'}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {micPromptNeedsFullMode && typeof window !== 'undefined' ? (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <span>Open Full Mode</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled={requestingMicPerm}
                      onClick={async () => {
                        setApiError(null);
                        setRequestingMicPerm(true);
                        try {
                          const res = await requestMicPermission();
                          if (res.ok) {
                            setMicPromptNeedsFullMode(false);
                            speakRef.current('Hands-free microphone enabled. You can speak anytime.');
                          } else {
                            if (res.iframeBlocked) setMicPromptNeedsFullMode(true);
                            setApiError(res.error || 'Microphone permission was not granted.');
                          }
                        } finally {
                          setRequestingMicPerm(false);
                        }
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-xs font-semibold text-slate-950 whitespace-nowrap transition-colors"
                    >
                      {requestingMicPerm ? 'Enabling...' : 'Allow Mic'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMicBannerDismissed(true)}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300 whitespace-nowrap transition-colors"
                  >
                    Later
                  </button>
                </div>
              </div>
            )}

            {cameraPermState !== 'granted' && !cameraBannerDismissed && (
              <div className="mt-3 rounded-xl bg-amber-500/10 border border-amber-400/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Camera className="w-4 h-4 text-amber-300 shrink-0" />
                  <p className="text-xs text-amber-100 leading-snug">
                    {cameraPromptNeedsFullMode
                      ? 'Camera permission is blocked inside this preview frame. Open Full Mode to grant permission.'
                      : 'Ultron asks for Camera access so flashlight and camera work hands-free.'}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {cameraPromptNeedsFullMode && typeof window !== 'undefined' ? (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <span>Open Full Mode</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled={requestingCameraPerm}
                      onClick={async () => {
                        setApiError(null);
                        setRequestingCameraPerm(true);
                        try {
                          const res = await requestCameraPermissionOnly();
                          if (res.ok) {
                            setCameraPermState('granted');
                            setCameraPromptNeedsFullMode(false);
                            speakRef.current('Camera permission granted.');
                          } else {
                            if (res.reason === 'iframe_blocked') {
                              setCameraPromptNeedsFullMode(true);
                            }
                            getCameraPermissionStatus().then(setCameraPermState).catch(() => {});
                            setApiError(res.error || 'Camera permission was not granted.');
                          }
                        } finally {
                          setRequestingCameraPerm(false);
                        }
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-xs font-semibold text-slate-950 whitespace-nowrap transition-colors"
                    >
                      {requestingCameraPerm ? 'Requesting...' : 'Allow Camera'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCameraBannerDismissed(true)}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300 whitespace-nowrap transition-colors"
                  >
                    Later
                  </button>
                </div>
              </div>
            )}

            {(voiceError || apiError) && (
              <p className="mt-2 text-center text-xs text-rose-400 px-4">
                {voiceError || apiError}
              </p>
            )}

            {assistantMessages.length === 0 && (
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => processCommand(q)}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#131B2B] hover:bg-[#192438] border border-sky-400/15 text-xs text-slate-200 transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>

          {timers.length > 0 && (
            <div className="px-4 py-2.5 border-b border-white/[0.06] bg-[#0F1624] flex flex-wrap items-center gap-2">
              {timers.map((t) => {
                const leftSec = getTimerRemainingSeconds(t, timerNowMs);
                const ringing = t.status === 'ringing';
                return (
                  <div
                    key={t.id}
                    className={`flex items-center gap-2.5 px-3 py-1.5 rounded-xl border text-xs ${
                      ringing
                        ? 'bg-rose-500/20 border-rose-400/60 text-rose-100 animate-pulse'
                        : 'bg-[#141D2F] border-sky-400/25 text-slate-100'
                    }`}
                  >
                    <Timer className={`w-3.5 h-3.5 shrink-0 ${ringing ? 'text-rose-300' : 'text-sky-400'}`} />
                    <span className="font-medium truncate max-w-[110px]">{t.label}</span>
                    <span className="font-mono tabular-nums font-semibold text-sky-300">
                      {ringing ? '00:00' : formatTimerClock(leftSec)}
                    </span>
                    {!ringing && (
                      <>
                        <button
                          type="button"
                          aria-label={t.status === 'running' ? `Pause ${t.label}` : `Resume ${t.label}`}
                          onClick={() =>
                            handleManageTimer({
                              action: t.status === 'running' ? 'pause' : 'resume',
                              label: t.label,
                            })
                          }
                          className="p-1 rounded-md bg-white/5 hover:bg-white/15 text-slate-200"
                        >
                          {t.status === 'running' ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          aria-label={`Add 1 minute to ${t.label}`}
                          onClick={() => {
                            const now = Date.now();
                            setTimers((prev) =>
                              prev.map((item) =>
                                item.id === t.id
                                  ? item.status === 'running' && item.endsAtMs
                                    ? { ...item, durationSeconds: item.durationSeconds + 60, endsAtMs: item.endsAtMs + 60000 }
                                    : { ...item, durationSeconds: item.durationSeconds + 60, remainingSeconds: item.remainingSeconds + 60 }
                                  : item
                              )
                            );
                            setTimerNowMs(now);
                          }}
                          className="px-1.5 py-0.5 rounded-md bg-white/5 hover:bg-white/15 text-[11px] font-mono text-sky-300 flex items-center"
                        >
                          <Plus className="w-2.5 h-2.5 mr-0.5" />1m
                        </button>
                      </>
                    )}
                    {ringing ? (
                      <button
                        type="button"
                        onClick={() => handleManageTimer({ action: 'stop_alarm' })}
                        className="px-2 py-0.5 rounded-md bg-rose-500 hover:bg-rose-400 text-[11px] font-semibold text-white flex items-center gap-1 transition-colors"
                      >
                        <Bell className="w-3 h-3" />
                        Stop
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Cancel ${t.label}`}
                        onClick={() =>
                          handleManageTimer({
                            action: 'cancel',
                            label: t.label,
                          })
                        }
                        className="p-1 rounded-md bg-white/5 hover:bg-rose-500/30 text-slate-300 hover:text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Chat Visibility & Delete Bar */}
          <div className="px-4 sm:px-5 py-2 border-b border-white/[0.06] bg-[#0D131F] flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-400 truncate">
              Chat
              {!showChat && messages.length > 0 ? ` · ${messages.length} hidden` : ''}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {messages.length > 0 && (
                confirmClearChat ? (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-rose-300 hidden sm:inline">Delete all?</span>
                    <button
                      type="button"
                      disabled={deletingChat}
                      onClick={handleClearChat}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                    >
                      {deletingChat ? 'Deleting...' : 'Delete'}
                    </button>
                    <button
                      type="button"
                      disabled={deletingChat}
                      onClick={() => setConfirmClearChat(false)}
                      className="min-h-[34px] px-2 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs text-slate-300 transition-colors whitespace-nowrap"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearChat(true)}
                    aria-label="Delete all chats"
                    title="Delete all chats"
                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-rose-500/15 border border-white/[0.08] hover:border-rose-400/35 text-xs font-medium text-slate-300 hover:text-rose-200 flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                )
              )}
              <button
                type="button"
                onClick={toggleShowChat}
                aria-label={showChat ? 'Hide chat' : 'Show chat'}
                title={showChat ? 'Hide chat' : 'Show chat'}
                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                {showChat ? (
                  <>
                    <Eye className="w-4 h-4 text-sky-400" />
                    <span>Showing</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-4 h-4 text-slate-400" />
                    <span>Hidden</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Conversation Feed */}
          {showChat ? (
          <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {messages.length === 0 ? (
              <div className="py-6 text-center space-y-2">
                <p className="text-sm text-slate-300">
                  J.A.R.V.I.S. is ready. Speak a command or type below.
                </p>
                <p className="text-xs text-slate-500">
                  Example: &ldquo;Open YouTube&rdquo; · &ldquo;Call Mom&rdquo; · &ldquo;Volume 80%&rdquo;
                </p>
              </div>
            ) : (
              messages.map((msg, idx) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg.id || idx} className="group flex items-center justify-end gap-1.5">
                      {msg.id && (
                        <button
                          type="button"
                          disabled={deletingMessageId === msg.id}
                          onClick={() => handleDeleteMessage(msg.id)}
                          aria-label="Delete message"
                          title="Delete message"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-300 hover:bg-rose-500/15 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all shrink-0 disabled:opacity-30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <div className="max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed bg-sky-600/25 border border-sky-400/30 text-sky-50">
                        <p className="whitespace-pre-wrap">{msg.text}</p>
                      </div>
                    </div>
                  );
                }
                const extraKey = msg.text.slice(0, 120);
                const extra = extraKey ? messageExtras[extraKey] : undefined;
                return (
                  <div key={msg.id || idx} className="group flex flex-col items-start gap-2">
                    <div className="flex items-start gap-1.5 max-w-full">
                      <div className="max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed bg-[#141B29] border border-sky-400/15 text-slate-100">
                        <p className="whitespace-pre-wrap">{msg.text}</p>
                        {msg.actionSummary && !extra?.cards?.length && (
                          <p className="mt-2 pt-2 border-t border-white/[0.08] text-xs text-sky-300 flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{msg.actionSummary}</span>
                          </p>
                        )}
                      </div>
                      {msg.id && (
                        <button
                          type="button"
                          disabled={deletingMessageId === msg.id}
                          onClick={() => handleDeleteMessage(msg.id)}
                          aria-label="Delete message"
                          title="Delete message"
                          className="mt-1 p-1.5 rounded-lg text-slate-500 hover:text-rose-300 hover:bg-rose-500/15 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all shrink-0 disabled:opacity-30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {extra?.cards && extra.cards.length > 0 && (
                      <div className="w-full max-w-[88%] space-y-2">
                        {extra.cards.map((card) => (
                          <div
                            key={card.id}
                            className="rounded-xl bg-[#0B0D12] border border-white/10 p-3 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                                {card.autoLaunched && (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                )}
                                <span className="truncate">{card.title}</span>
                              </p>
                              <p className="text-xs text-slate-400 truncate">
                                {card.detail}
                                {card.bridgeDispatched ? ' · Bridge synced' : ''}
                              </p>
                            </div>
                            {!card.autoLaunched && card.actionKind === 'grant_flashlight' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  setApiError(null);
                                  const res = await toggleHardwareTorchDetailed(true);
                                  if (res.ok) {
                                    setCameraPermState('granted');
                                    await handleUpdateDeviceState({ flashlight: true });
                                    speakRef.current('Flashlight turned on.');
                                    await saveMessage({
                                      role: 'assistant',
                                      text: 'Flashlight turned ON.',
                                      actionSummary: 'Flashlight turned ON',
                                    });
                                  } else {
                                    getCameraPermissionStatus().then(setCameraPermState).catch(() => {});
                                    setApiError(res.error || 'Could not turn on flashlight.');
                                  }
                                }}
                                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                              >
                                <span>{card.actionButtonLabel || 'Allow Flash & Turn On'}</span>
                              </button>
                            )}
                            {!card.autoLaunched && card.actionKind === 'open_full_mode' && typeof window !== 'undefined' && (
                              <a
                                href={window.location.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                              >
                                <span>{card.actionButtonLabel || 'Open Full Mode'}</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                            {!card.autoLaunched && card.actionKind === 'import_contacts' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  setApiError(null);
                                  const res = await importDeviceContacts(contacts, handleAddContact);
                                  if (res.ok && res.importedCount > 0) {
                                    const msg = `Imported ${res.importedCount} phone contact${res.importedCount === 1 ? '' : 's'}. You can now ask Ultron to call them.`;
                                    speakRef.current(msg);
                                    await saveMessage({
                                      role: 'assistant',
                                      text: msg,
                                      actionSummary: `Imported ${res.importedCount} contacts`,
                                    });
                                  } else if (!res.ok) {
                                    setApiError(res.error || 'Could not import phone contacts.');
                                  }
                                }}
                                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                              >
                                <span>{card.actionButtonLabel || 'Import Phone Contacts'}</span>
                              </button>
                            )}
                            {!card.autoLaunched && card.actionKind === 'open_accessibility_settings' && (
                              <button
                                type="button"
                                onClick={() => {
                                  openNativeAccessibilitySettings();
                                }}
                                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                              >
                                <span>{card.actionButtonLabel || 'Enable Accessibility'}</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {card.actionKind === 'open_write_settings' && (
                              <button
                                type="button"
                                onClick={() => {
                                  openNativeWriteSettings();
                                }}
                                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                              >
                                <span>{card.actionButtonLabel || 'Allow System Brightness'}</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {card.actionKind === 'open_dnd_settings' && (
                              <button
                                type="button"
                                onClick={() => {
                                  openNativeDndSettings();
                                }}
                                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                              >
                                <span>{card.actionButtonLabel || 'Allow DND Access'}</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {!card.autoLaunched && !card.actionKind && card.intentUri && card.actionButtonLabel && (
                              <button
                                type="button"
                                onClick={() => {
                                  const params = card.accessibilityPayload?.params || {};
                                  triggerUriActionDetailed(card.intentUri!, card.fallbackUrl, {
                                    packageName:
                                      typeof params.packageName === 'string'
                                        ? params.packageName
                                        : undefined,
                                    query:
                                      typeof params.query === 'string'
                                        ? params.query
                                        : typeof params.searchQuery === 'string'
                                        ? params.searchQuery
                                        : undefined,
                                    autoPlay: Boolean(params.autoPlay),
                                    targetAction:
                                      typeof params.targetAction === 'string'
                                        ? params.targetAction
                                        : undefined,
                                  });
                                }}
                                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                              >
                                <span>{card.actionButtonLabel}</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {extra?.sources && extra.sources.length > 0 && (
                      <div className="max-w-[88%] flex flex-wrap gap-2">
                        {extra.sources.map((src) => (
                          <a
                            key={src.uri}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-blue-400 hover:text-blue-300 underline underline-offset-4 flex items-center gap-1"
                          >
                            <span>{src.title}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {isProcessing && (
              <div className="flex items-start">
                <div className="rounded-2xl px-4 py-3 bg-[#1B202C] border border-white/[0.08] text-xs text-slate-300">
                  Jarvis is processing...
                </div>
              </div>
            )}
          </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center">
                <EyeOff className="w-5 h-5 text-slate-400" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-200">Chat is hidden</p>
                <p className="text-xs text-slate-500">
                  {isProcessing
                    ? 'Processing your command...'
                    : 'Voice commands and replies keep working normally.'}
                </p>
              </div>
              <button
                type="button"
                onClick={toggleShowChat}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-medium text-sky-300 flex items-center gap-1.5 transition-colors"
              >
                <Eye className="w-4 h-4" />
                <span>Show chat</span>
              </button>
            </div>
          )}

          {/* Attached Screen Preview Bar */}
          {attachedScreen && (
            <div className="px-3 sm:px-4 py-2 border-t border-white/[0.06] bg-[#0E131D] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {attachedScreen.previewDataUrl ? (
                  <img
                    src={attachedScreen.previewDataUrl}
                    alt="Captured screen preview"
                    className="w-10 h-10 rounded-lg object-cover border border-sky-400/30 shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-lg bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
                    <ScanEye className="w-4 h-4 text-sky-300" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-medium text-sky-200 truncate">
                    Screen ready{attachedScreen.packageName ? ` · ${attachedScreen.packageName.split('.').pop()}` : ''}
                  </p>
                  <p className="text-[11px] text-slate-400 truncate">
                    Ask anything about what is on this screen
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Remove attached screen"
                onClick={() => setAttachedScreen(null)}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white shrink-0 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Command Input Bar */}
          <form
            onSubmit={handleFormSubmit}
            className="p-3 sm:p-4 border-t border-white/[0.06] bg-[#11151D] flex items-center gap-2"
          >
            <input
              ref={screenFileInputRef}
              type="file"
              accept="image/*"
              onChange={handleScreenFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={handleCaptureScreen}
              disabled={capturingScreen || isProcessing}
              aria-label="Read screen or attach screenshot"
              title="Read screen or attach screenshot"
              className={`min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center transition-colors shrink-0 disabled:opacity-40 ${
                attachedScreen
                  ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                  : 'bg-[#0B0D12] border-white/10 text-slate-300 hover:text-white hover:border-sky-400/40'
              }`}
            >
              <ScanEye className="w-4 h-4" />
            </button>
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={
                attachedScreen
                  ? 'Ask a question about this screen...'
                  : 'Ask anything or give an Android command...'
              }
              className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[#0B0D12] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={!inputValue.trim() || isProcessing}
              aria-label="Send command"
              className="min-w-[44px] min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>

        {/* Right Side Cockpit (Desktop Tabs + Mobile View Switch) */}
        <div className={`lg:col-span-5 space-y-4 ${mobileTab === 'assistant' ? 'hidden lg:block' : 'block'}`}>
          <div className="hidden lg:flex items-center gap-1 p-1 rounded-xl bg-[#141821] border border-white/[0.08]">
            {(
              [
                { key: 'controls', label: 'Controls & Apps' },
                { key: 'schedule', label: 'Schedule' },
                { key: 'contacts', label: 'Contacts' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setDesktopRightTab(tab.key)}
                className={`flex-1 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  desktopRightTab === tab.key
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className={`${mobileTab === 'controls' ? 'block' : 'hidden'} ${desktopRightTab === 'controls' ? 'lg:block' : 'lg:hidden'}`}>
            <ControlsDeck
              deviceState={deviceState}
              wakeLockActive={wakeLockActive}
              onUpdateSetting={handleUpdateDeviceState}
              onToggleWakeLock={handleToggleWakeLock}
              onOpenCamera={() => setCameraOpen(true)}
              onOpenCalculator={() => setCalculatorOpen(true)}
              onFlashlightError={(msg) => setApiError(msg)}
              onOpenAppAction={(appName, result) => {
                const detail =
                  result.via === 'blocked'
                    ? 'Blocked in preview frame — use Full Mode to open native Android system apps.'
                    : result.via === 'web_fallback'
                    ? 'Opened via browser / in-app mode (use Full Mode for native app).'
                    : 'Launched natively on your device.';
                setLastAppLaunch({
                  appName,
                  status: result.via,
                  detail,
                  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                });
                saveMessage({
                  role: 'assistant',
                  text: result.opened
                    ? `Opened ${appName}. ${result.via === 'web_fallback' ? '(Browser / In-App mode)' : ''}`
                    : `Could not open ${appName}. ${detail}`,
                  actionSummary: `${result.opened ? 'Opened' : 'Blocked'}: ${appName}`,
                }).catch(() => {});
              }}
            />
          </div>

          <div className={`${mobileTab === 'schedule' ? 'block' : 'hidden'} ${desktopRightTab === 'schedule' ? 'lg:block' : 'lg:hidden'}`}>
            <ScheduleManager
              items={reminders}
              onAdd={handleAddReminder}
              onToggle={handleToggleReminder}
              onDelete={handleDeleteReminder}
            />
          </div>

          <div className={`${mobileTab === 'contacts' ? 'block' : 'hidden'} ${desktopRightTab === 'contacts' ? 'lg:block' : 'lg:hidden'}`}>
            <ContactsPanel
              contacts={contacts}
              onAdd={handleAddContact}
              onToggleFavorite={handleToggleContactFav}
              onDelete={handleDeleteContact}
            />
          </div>
        </div>
      </main>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar (64px) */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-30 lg:hidden bg-[#0B0D12]/95 backdrop-blur-md border-t border-white/[0.08] pb-safe"
      >
        <div className="grid grid-cols-4 h-16 items-center">
          {(
            [
              { key: 'assistant', label: 'Assistant', icon: MessageSquare },
              { key: 'controls', label: 'Controls', icon: Sliders },
              { key: 'schedule', label: 'Schedule', icon: Calendar },
              { key: 'contacts', label: 'Contacts', icon: Users },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = mobileTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setMobileTab(item.key)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-colors ${
                  active ? 'text-blue-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-medium tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <CameraModal open={cameraOpen} onClose={() => setCameraOpen(false)} />
      <CalculatorModal open={calculatorOpen} onClose={() => setCalculatorOpen(false)} />
      <AndroidApkModal
        open={apkModalOpen}
        onClose={() => setApkModalOpen(false)}
        wakeWord={profile.wakeWord || 'ultron'}
      />

      <AndroidBridgeSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        profile={profile}
        voiceTone={voiceTone}
        onChangeVoiceTone={(tone) => {
          setVoiceTone(tone);
          saveVoiceTone(tone);
        }}
        userEmail={user?.email || ''}
        isSignedIn={Boolean(user)}
        openSourceConfig={openSourceConfig}
        onSaveOpenSourceConfig={(nextCfg) => {
          setOpenSourceConfig(nextCfg);
          saveOpenSourceConfig(nextCfg);
        }}
        onSaveProfile={handleUpdateProfile}
        onSignIn={handleSignIn}
        onSignOut={async () => {
          setSettingsOpen(false);
          await logoutUser();
        }}
      />

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#141821] border border-white/10 p-6 space-y-4">
            <h3 className="text-lg font-semibold text-white">Install on iPhone / iPad</h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              1. Tap the <strong>Share</strong> button in Safari toolbar.<br />
              2. Scroll down and tap <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-blue-600 text-sm font-medium text-white"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
