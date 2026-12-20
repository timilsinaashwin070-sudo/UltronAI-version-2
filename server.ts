import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
  type Part,
} from '@google/genai';
import { generateUltronAndroidProjectZip } from './server/androidApkBuilder';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '8mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const jarvisTools: FunctionDeclaration[] = [
  {
    name: 'make_phone_call',
    description: 'Call a contact or phone number on the user\'s Android phone.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        contactName: {
          type: Type.STRING,
          description: 'Name of the person or contact to call (e.g., Mom, Rahul).',
        },
        phoneNumber: {
          type: Type.STRING,
          description: 'Explicit phone number if spoken or found in contacts.',
        },
      },
      required: ['contactName'],
    },
  },
  {
    name: 'send_message',
    description: 'Send an SMS or WhatsApp message to a contact or phone number.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        recipientName: {
          type: Type.STRING,
          description: 'Recipient name or phone number.',
        },
        phoneNumber: {
          type: Type.STRING,
          description: 'Explicit phone number if known.',
        },
        messageBody: {
          type: Type.STRING,
          description: 'Text content of the message to send.',
        },
        channel: {
          type: Type.STRING,
          description: 'Messaging platform: "whatsapp" or "sms". Defaults to "sms" unless WhatsApp is requested.',
        },
      },
      required: ['recipientName', 'messageBody'],
    },
  },
  {
    name: 'open_android_app',
    description: 'Launch an installed Android app, optionally search for something inside it, and optionally play media immediately (e.g. "Open Spotify, search Batash, and play it", "Open YouTube and play Alan Walker", "Open Telegram").',
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: {
          type: Type.STRING,
          description: 'Name of the Android app to open (e.g. Spotify, YouTube, YouTube Music, Instagram, Chrome).',
        },
        query: {
          type: Type.STRING,
          description: 'Clean search query or song/video/artist/profile name without quotes (e.g. "Batash").',
        },
        autoPlay: {
          type: Type.BOOLEAN,
          description: 'Set to true when the user wants to search AND play/listen/watch it immediately.',
        },
        origin: {
          type: Type.STRING,
          description: 'Optional starting location for Google Maps directions (leave empty when starting from "here" / current location).',
        },
        destination: {
          type: Type.STRING,
          description: 'Optional destination place or address for Google Maps directions.',
        },
      },
      required: ['appName'],
    },
  },
  {
    name: 'control_device_setting',
    description: 'Change a real Android device setting such as Wi-Fi, Bluetooth, Mobile Data, Do Not Disturb (DND), Flashlight, Battery Saver, Brightness, Auto-Brightness, Media/Ring/Alarm Volume, Ringer Mode (normal/vibrate/silent), Airplane Mode, Hotspot, Location, Dark Mode, Auto-Rotate, Screen Wake Lock, or open Android system settings.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        setting: {
          type: Type.STRING,
          description: 'Setting key: "wifi", "bluetooth", "mobileData", "dnd", "flashlight", "batterySaver", "brightness", "autoBrightness", "volume", "ringVolume", "alarmVolume", "ringerMode", "airplaneMode", "hotspot", "location", "darkMode", "autoRotate", "screenWakeLock", or "openSystemSettings".',
        },
        enabled: {
          type: Type.BOOLEAN,
          description: 'True to turn ON, false to turn OFF for boolean toggles.',
        },
        level: {
          type: Type.NUMBER,
          description: 'Numeric level from 0 to 100 for brightness or volume.',
        },
        mode: {
          type: Type.STRING,
          description: 'For ringerMode: "normal", "vibrate", or "silent".',
        },
        settingsSection: {
          type: Type.STRING,
          description: 'Specific Android system settings screen if opening settings: "wifi", "bluetooth", "sound", "display", "battery", "accessibility", or "main".',
        },
      },
      required: ['setting'],
    },
  },
  {
    name: 'manage_schedule_or_reminder',
    description: 'Add, complete, delete, or list daily schedule events and reminders.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'Operation to perform: "add", "complete", "delete", or "list".',
        },
        title: {
          type: Type.STRING,
          description: 'Title or description of the reminder or schedule item.',
        },
        kind: {
          type: Type.STRING,
          description: '"reminder" or "schedule".',
        },
        scheduledTime: {
          type: Type.STRING,
          description: 'Time string such as "08:00 AM", "18:30", or "In 30 mins".',
        },
        dateStr: {
          type: Type.STRING,
          description: 'YYYY-MM-DD date string. Defaults to today if omitted.',
        },
        priority: {
          type: Type.STRING,
          description: '"normal" or "high".',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'save_contact',
    description: 'Save a new phone contact so Jarvis can call or message them later.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: {
          type: Type.STRING,
          description: 'Contact name.',
        },
        phone: {
          type: Type.STRING,
          description: 'Phone number with optional country code.',
        },
        relation: {
          type: Type.STRING,
          description: 'Optional relation or note (e.g., Family, Work, Friend).',
        },
      },
      required: ['name', 'phone'],
    },
  },
  {
    name: 'accessibility_gesture',
    description: 'Dispatch an Android AccessibilityService global navigation or UI automation action (home, back, recents, notifications, quick_settings, lock_screen, take_screenshot, read_screen, scroll_down, scroll_up, like_current_video).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        gesture: {
          type: Type.STRING,
          description: 'One of: "home", "back", "recents", "notifications", "quick_settings", "lock_screen", "take_screenshot", "read_screen", "scroll_down", "scroll_up", "like_current_video". Use "scroll_down" for scrolling/next Instagram Reel or YouTube Short, "scroll_up" for previous reel/video, and "like_current_video" for liking the video currently playing.',
        },
        targetText: {
          type: Type.STRING,
          description: 'Optional on-screen button or element text if tapping or interacting with screen UI.',
        },
      },
      required: ['gesture'],
    },
  },
  {
    name: 'set_wake_word',
    description: 'Change the assistant wake/responding word when the user asks to rename the assistant or change the trigger word (e.g., "change your wake word to Jarvis", "respond to Friday instead of Ultron").',
    parameters: {
      type: Type.OBJECT,
      properties: {
        wakeWord: {
          type: Type.STRING,
          description: 'New wake/responding word (2-40 letters/numbers, e.g. "ultron", "jarvis", "friday").',
        },
      },
      required: ['wakeWord'],
    },
  },
  {
    name: 'interact_with_app',
    description: 'Open an app to a specific search query/profile AND queue multi-step in-app UI actions (such as searching and playing the first song/video, opening the latest post, or clicking Like).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: {
          type: Type.STRING,
          description: 'Target app name (e.g., Spotify, YouTube, Instagram).',
        },
        searchQuery: {
          type: Type.STRING,
          description: 'Song, video, account handle, profile, or search term (e.g., Batash, realmadrid). Leave empty when playing a result already on screen (e.g., "play one of them").',
        },
        targetAction: {
          type: Type.STRING,
          description: 'In-app action to perform: "search_and_play", "play", "play_video", "play_reel", "search", "open_first_post", "like_latest_post", or "tap_text".',
        },
      },
      required: ['appName', 'targetAction'],
    },
  },
  {
    name: 'manage_timer',
    description: 'Start, pause, resume, cancel, stop alarm, or check active countdown timers (e.g., "set a timer for 5 minutes", "१० सेकेन्डको टाइमर राख", "pause timer", "cancel timer").',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'One of: "start", "pause", "resume", "cancel", "list", "stop_alarm".',
        },
        durationSeconds: {
          type: Type.NUMBER,
          description: 'Total duration in seconds when starting a timer (e.g., 5 minutes = 300, 1 hour = 3600, 30 seconds = 30).',
        },
        label: {
          type: Type.STRING,
          description: 'Short label for the timer (e.g., "Tea", "Workout", "Timer").',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'get_weather',
    description: 'Get real-time current weather and today\'s forecast for a specific city or the user\'s current location (e.g., "What is the weather?", "Tell me the weather in Kathmandu", "Will it rain today?").',
    parameters: {
      type: Type.OBJECT,
      properties: {
        location: {
          type: Type.STRING,
          description: 'Optional city or place name (e.g. "Kathmandu", "London", "New York"). ALWAYS leave empty ("") when the user says "my location", "current location", "here", or "near me".',
        },
      },
    },
  },
];

interface JarvisContextPayload {
  currentTime?: string;
  todayDate?: string;
  wakeWord?: string;
  voiceLang?: string;
  voiceTone?: string;
  contacts?: Array<{ id?: string; name: string; phone: string; relation?: string }>;
  deviceState?: Record<string, unknown>;
  upcomingReminders?: Array<{
    id?: string;
    title: string;
    kind: string;
    scheduledTime: string;
    dateStr: string;
    completed: boolean;
  }>;
  activeTimers?: Array<{
    label: string;
    status: string;
    remainingSeconds: number;
    durationSeconds: number;
  }>;
  lastAppLaunch?: {
    appName: string;
    lastQuery?: string;
    status: string;
    detail: string;
    timestamp: string;
  } | null;
}

interface ProposedAction {
  id: string;
  tool: string;
  args: Record<string, unknown>;
}

function isSafePublicHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '::1' ||
      host.endsWith('.local') ||
      !host.includes('.') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^0\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function parseOpenSourceJsonReply(rawText: string): { reply: string; actions: ProposedAction[] } {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  if (candidate.startsWith('{') && candidate.endsWith('}')) {
    try {
      const parsed = JSON.parse(candidate) as {
        reply?: unknown;
        actions?: Array<{ tool?: string; args?: Record<string, unknown> }>;
      };
      if (typeof parsed.reply === 'string' || Array.isArray(parsed.actions)) {
        const actions: ProposedAction[] = Array.isArray(parsed.actions)
          ? parsed.actions
              .filter((a) => typeof a?.tool === 'string')
              .map((a, idx) => ({
                id: `oss_${Date.now()}_${idx}`,
                tool: String(a.tool),
                args: (a.args && typeof a.args === 'object' ? a.args : {}) as Record<string, unknown>,
              }))
          : [];
        return {
          reply: typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : 'Done.',
          actions,
        };
      }
    } catch {
      // Plain text response
    }
  }
  return { reply: trimmed || 'Done.', actions: [] };
}

function extractCandidateText(resp: {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
}): string {
  const parts = resp.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .join('')
    .trim();
}

function buildInstantToolReply(actions: ProposedAction[]): string | null {
  if (!actions.length) return null;
  const parts: string[] = [];

  for (const act of actions) {
    const args = act.args || {};
    if (act.tool === 'manage_schedule_or_reminder' && args.action === 'list') {
      return null;
    }
    if (act.tool === 'manage_timer' && args.action === 'list') {
      return null;
    }

    switch (act.tool) {
      case 'open_android_app': {
        const appName = String(args.appName || 'App').trim();
        const query = typeof args.query === 'string' ? args.query.trim() : '';
        const autoPlay = Boolean(args.autoPlay);
        if (query && autoPlay) {
          parts.push(`Opening ${appName} and playing ${query}.`);
        } else if (query) {
          parts.push(`Searching ${appName} for ${query}.`);
        } else {
          parts.push(`Opening ${appName}.`);
        }
        break;
      }
      case 'make_phone_call': {
        const who = String(args.resolvedContactName || args.contactName || 'contact').trim();
        if (args.phoneNumber) {
          parts.push(`Calling ${who}.`);
        } else {
          parts.push(`${who}'s phone number is not in saved contacts.`);
        }
        break;
      }
      case 'send_message': {
        const who = String(args.resolvedRecipientName || args.recipientName || 'contact').trim();
        const channel = String(args.channel || 'sms').toLowerCase() === 'whatsapp' ? 'WhatsApp' : 'SMS';
        parts.push(`Preparing ${channel} message to ${who}.`);
        break;
      }
      case 'control_device_setting': {
        const setting = String(args.setting || '').trim();
        const enabled = args.enabled;
        const level = args.level;
        if (setting === 'flashlight') {
          parts.push(enabled === false ? 'Flashlight turned off.' : 'Flashlight turned on.');
        } else if (typeof level === 'number') {
          parts.push(`Set ${setting} to ${level}%.`);
        } else {
          parts.push(`${setting} ${enabled === false ? 'disabled' : 'enabled'}.`);
        }
        break;
      }
      case 'manage_timer': {
        const action = String(args.action || 'start');
        const secs = Number(args.durationSeconds || 0);
        if (action === 'start' && secs > 0) {
          const mins = Math.floor(secs / 60);
          const rem = secs % 60;
          const durTextEn =
            mins > 0 && rem > 0
              ? `${mins} minutes ${rem} seconds`
              : mins > 0
                ? `${mins} minutes`
                : `${secs} seconds`;
          parts.push(`Started ${durTextEn} timer.`);
        } else if (action === 'pause') {
          parts.push('Timer paused.');
        } else if (action === 'resume') {
          parts.push('Timer resumed.');
        } else if (action === 'stop_alarm') {
          parts.push('Timer alarm stopped.');
        } else {
          parts.push('Timer cancelled.');
        }
        break;
      }
      case 'manage_schedule_or_reminder': {
        const title = String(args.title || 'task').trim();
        const action = String(args.action || 'add');
        if (action === 'delete') {
          parts.push(`Removed ${title}.`);
        } else if (action === 'complete') {
          parts.push(`Marked ${title} complete.`);
        } else {
          parts.push(`Reminder set for ${title}.`);
        }
        break;
      }
      case 'save_contact': {
        const name = String(args.name || 'Contact').trim();
        parts.push(`Saved contact ${name}.`);
        break;
      }
      case 'set_wake_word': {
        const w = String(args.wakeWord || 'ultron').trim();
        parts.push(`Wake word updated to "${w}".`);
        break;
      }
      case 'accessibility_gesture': {
        const gesture = String(args.gesture || 'action').trim();
        if (gesture === 'scroll_down') {
          parts.push('Scrolling to the next video.');
        } else if (gesture === 'scroll_up') {
          parts.push('Scrolling back to the previous video.');
        } else if (gesture === 'like_current_video') {
          parts.push('Liking the video you are watching.');
        } else {
          parts.push(`Executed ${gesture}.`);
        }
        break;
      }
      case 'interact_with_app': {
        const appName = String(args.appName || 'App').trim();
        const query = typeof args.searchQuery === 'string' ? args.searchQuery.trim() : '';
        const targetAction = String(args.targetAction || '').toLowerCase();
        if (targetAction === 'search_and_play' || targetAction === 'play') {
          parts.push(
            query
              ? `Opening ${appName} and playing ${query}.`
              : `Opening ${appName} and starting playback.`
          );
        } else {
          parts.push(`Opening ${appName}. Automatic in-app tapping requires the Android Accessibility Bridge.`);
        }
        break;
      }
      case 'get_weather': {
        const loc = typeof args.location === 'string' ? args.location.trim() : '';
        parts.push(loc ? `Checking weather for ${loc}.` : 'Checking current weather.');
        break;
      }
      default:
        return null;
    }
  }

  return parts.length > 0 ? parts.join(' ') : null;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

function describeWmoWeatherCode(code: number): string {
  if (code === 0) return 'clear skies';
  if (code === 1) return 'mainly clear';
  if (code === 2) return 'partly cloudy';
  if (code === 3) return 'overcast';
  if (code === 45 || code === 48) return 'foggy';
  if (code === 51 || code === 53 || code === 55) return 'light drizzle';
  if (code === 56 || code === 57) return 'freezing drizzle';
  if (code === 61 || code === 63 || code === 65) return code === 65 ? 'heavy rain' : code === 63 ? 'moderate rain' : 'light rain';
  if (code === 66 || code === 67) return 'freezing rain';
  if (code === 71 || code === 73 || code === 75) return code === 75 ? 'heavy snow' : 'snowfall';
  if (code === 77) return 'snow grains';
  if (code === 80 || code === 81 || code === 82) return code === 82 ? 'heavy rain showers' : 'rain showers';
  if (code === 85 || code === 86) return 'snow showers';
  if (code === 95) return 'thunderstorms';
  if (code === 96 || code === 99) return 'thunderstorms with hail';
  return 'variable conditions';
}

interface WeatherPayload {
  ok: boolean;
  location: string;
  country?: string;
  temperatureC: number;
  feelsLikeC: number;
  humidityPct: number;
  windKmh: number;
  condition: string;
  highC: number | null;
  lowC: number | null;
  rainChancePct: number | null;
  summary: string;
}

async function fetchWeatherByCoordsOrCity(opts: {
  city?: string;
  lat?: number;
  lon?: number;
}): Promise<WeatherPayload | null> {
  let lat = opts.lat;
  let lon = opts.lon;
  let locationName = '';
  let country = '';

  if (opts.city && opts.city.trim()) {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(opts.city.trim())}&count=1&language=en&format=json`;
    const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(4500) });
    if (!geoRes.ok) return null;
    const geoData = (await geoRes.json()) as {
      results?: Array<{ name?: string; country?: string; admin1?: string; latitude?: number; longitude?: number }>;
    };
    const hit = geoData.results?.[0];
    if (!hit || typeof hit.latitude !== 'number' || typeof hit.longitude !== 'number') {
      return null;
    }
    lat = hit.latitude;
    lon = hit.longitude;
    locationName = hit.name || opts.city.trim();
    country = hit.country || '';
  } else if (typeof lat === 'number' && typeof lon === 'number') {
    locationName = 'your location';
    try {
      const revRes = await fetch(
        `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`,
        { signal: AbortSignal.timeout(3000) }
      );
      if (revRes.ok) {
        const revData = (await revRes.json()) as {
          city?: string;
          locality?: string;
          principalSubdivision?: string;
          countryName?: string;
        };
        locationName = revData.city || revData.locality || revData.principalSubdivision || 'your location';
        country = revData.countryName || '';
      }
    } catch {
      // Keep fallback label
    }
  } else {
    return null;
  }

  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
    `&timezone=auto&forecast_days=1`;
  const weatherRes = await fetch(forecastUrl, { signal: AbortSignal.timeout(5000) });
  if (!weatherRes.ok) return null;
  const data = (await weatherRes.json()) as {
    current?: {
      temperature_2m?: number;
      relative_humidity_2m?: number;
      apparent_temperature?: number;
      weather_code?: number;
      wind_speed_10m?: number;
    };
    daily?: {
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
      precipitation_probability_max?: number[];
    };
  };
  const cur = data.current;
  if (!cur || typeof cur.temperature_2m !== 'number') return null;

  const temperatureC = Math.round(cur.temperature_2m);
  const feelsLikeC = Math.round(typeof cur.apparent_temperature === 'number' ? cur.apparent_temperature : cur.temperature_2m);
  const humidityPct = Math.round(typeof cur.relative_humidity_2m === 'number' ? cur.relative_humidity_2m : 0);
  const windKmh = Math.round(typeof cur.wind_speed_10m === 'number' ? cur.wind_speed_10m : 0);
  const condition = describeWmoWeatherCode(Number(cur.weather_code ?? 0));
  const highC = typeof data.daily?.temperature_2m_max?.[0] === 'number' ? Math.round(data.daily.temperature_2m_max[0]) : null;
  const lowC = typeof data.daily?.temperature_2m_min?.[0] === 'number' ? Math.round(data.daily.temperature_2m_min[0]) : null;
  const rainChancePct =
    typeof data.daily?.precipitation_probability_max?.[0] === 'number'
      ? Math.round(data.daily.precipitation_probability_max[0])
      : null;

  const placeLabel = country && locationName !== 'your location' ? `${locationName}, ${country}` : locationName;
  const rangePart = highC !== null && lowC !== null ? ` High ${highC}°C, low ${lowC}°C.` : '';
  const rainPart = rainChancePct !== null ? ` Rain chance ${rainChancePct}%.` : '';
  const summary = `In ${placeLabel}, it is ${temperatureC}°C with ${condition}, feels like ${feelsLikeC}°C. Humidity ${humidityPct}%, wind ${windKmh} km/h.${rangePart}${rainPart}`;

  return {
    ok: true,
    location: placeLabel,
    country,
    temperatureC,
    feelsLikeC,
    humidityPct,
    windKmh,
    condition,
    highC,
    lowC,
    rainChancePct,
    summary,
  };
}

function isSelfLocationQuery(raw: string): boolean {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return true;
  return /^(?:my|the|this|our)?\s*(?:current\s+)?(?:location|place|area|city|town|position|spot|neighborhood|neighbourhood)$|^here$|^right\s+here$|^around\s+here$|^near\s+me$|^nearby$|^where\s+i\s+am$|^local(?:ly)?$|^outside$|^today$|^now$|^currently$|^tonight$|^weather$/.test(
    clean
  );
}

function extractClientPublicIp(req: express.Request): string | null {
  const fwd = req.headers['x-forwarded-for'];
  const raw = Array.isArray(fwd) ? fwd[0] : typeof fwd === 'string' ? fwd.split(',')[0] : '';
  const ip = (raw || req.socket.remoteAddress || '').trim().replace(/^::ffff:/, '');
  if (!ip || ip === '127.0.0.1' || ip === '::1') return null;
  if (/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip)) return null;
  return ip;
}

async function resolveCoordsByClientIp(ip: string | null): Promise<{ lat: number; lon: number } | null> {
  if (!ip) return null;
  const urls = [
    `https://ipwho.is/${encodeURIComponent(ip)}`,
    `https://ipapi.co/${encodeURIComponent(ip)}/json/`,
  ];
  for (const url of urls) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (!r.ok) continue;
      const d = (await r.json()) as { success?: boolean; latitude?: number; longitude?: number };
      if (d.success !== false && typeof d.latitude === 'number' && typeof d.longitude === 'number') {
        return { lat: d.latitude, lon: d.longitude };
      }
    } catch {
      // try next provider
    }
  }
  return null;
}

app.get('/api/weather', async (req, res) => {
  try {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const q = rawQ && !isSelfLocationQuery(rawQ) ? rawQ : '';
    const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
    const lon = req.query.lon !== undefined ? Number(req.query.lon) : undefined;
    const validCoords =
      lat !== undefined &&
      lon !== undefined &&
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lon) <= 180;

    let targetLat = validCoords ? lat : undefined;
    let targetLon = validCoords ? lon : undefined;
    if (!q && (targetLat === undefined || targetLon === undefined)) {
      const ipCoords = await resolveCoordsByClientIp(extractClientPublicIp(req));
      if (ipCoords) {
        targetLat = ipCoords.lat;
        targetLon = ipCoords.lon;
      }
    }

    if (!q && (targetLat === undefined || targetLon === undefined)) {
      res.status(400).json({
        ok: false,
        error: 'Tell me your city name, or allow Location permission so I can check your local weather.',
      });
      return;
    }

    const weather = await fetchWeatherByCoordsOrCity(
      q ? { city: q } : { lat: targetLat, lon: targetLon }
    );
    if (!weather) {
      res.json({ ok: false, error: q ? `Could not find weather for "${q}".` : 'Unable to fetch weather right now.' });
      return;
    }
    res.json(weather);
  } catch (err) {
    res.json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to fetch weather right now.',
    });
  }
});

interface ResolvedYouTubeVideo {
  videoId: string;
  title: string;
  channel: string;
  duration: string;
  watchUrl: string;
  musicWatchUrl: string;
  nativeUri: string;
}

const ytResolveCache = new Map<string, { expiresAt: number; videos: ResolvedYouTubeVideo[] }>();

function parseDurationSeconds(duration: string): number {
  const parts = duration
    .trim()
    .split(':')
    .map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return 0;
}

function isMovieLengthQuery(query: string): boolean {
  const lower = query.toLowerCase();
  const wantsMovie = /\b(movie|movies|film|films|full movie|full film|documentary|cinema)\b/.test(lower);
  const wantsShortClip = /\b(trailer|teaser|clip|scene|short|shorts|recap|review|ending|explained|song|ost|bgm|soundtrack|theme|edit|reaction)\b/.test(
    lower
  );
  return wantsMovie && !wantsShortClip;
}

function extractYouTubeVideosFromHtml(html: string): ResolvedYouTubeVideo[] {
  const videos: ResolvedYouTubeVideo[] = [];
  const seen = new Set<string>();
  const dataMatch = html.match(/var ytInitialData = (\{.+?\});<\/script>/);
  if (dataMatch?.[1]) {
    try {
      const data = JSON.parse(dataMatch[1]) as {
        contents?: {
          twoColumnSearchResultsRenderer?: {
            primaryContents?: {
              sectionListRenderer?: {
                contents?: Array<{
                  itemSectionRenderer?: {
                    contents?: Array<{
                      videoRenderer?: {
                        videoId?: string;
                        title?: { runs?: Array<{ text?: string }>; simpleText?: string };
                        lengthText?: { simpleText?: string };
                        ownerText?: { runs?: Array<{ text?: string }> };
                        navigationEndpoint?: { commandMetadata?: { webCommandMetadata?: { url?: string } } };
                        badges?: Array<{ metadataBadgeRenderer?: { label?: string } }>;
                        richThumbnail?: unknown;
                      };
                    }>;
                  };
                }>;
              };
            };
          };
        };
      };

      const sections =
        data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ?? [];

      for (const sec of sections) {
        const items = sec?.itemSectionRenderer?.contents ?? [];
        for (const item of items) {
          const v = item?.videoRenderer;
          const videoId = typeof v?.videoId === 'string' ? v.videoId.trim() : '';
          if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) continue;

          const url = v?.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url || '';
          const isShort = /\/shorts\//i.test(url);
          const badges = (v?.badges ?? []).map((b) => String(b?.metadataBadgeRenderer?.label || '').toLowerCase());
          const isLive = badges.some((b) => b === 'live' || b === 'upcoming');
          const isPaid = badges.some((b) => b.includes('buy') || b.includes('rent'));
          if (isShort || isLive || isPaid) continue;

          const title =
            v?.title?.runs
              ?.map((r) => r?.text || '')
              .join('')
              .trim() ||
            v?.title?.simpleText?.trim() ||
            '';
          const channel = String(v?.ownerText?.runs?.[0]?.text || '').trim();
          const duration = String(v?.lengthText?.simpleText || '').trim();
          if (!title) continue;

          seen.add(videoId);
          videos.push({
            videoId,
            title,
            channel,
            duration,
            watchUrl: `https://www.youtube.com/watch?v=${videoId}&autoplay=1`,
            musicWatchUrl: `https://music.youtube.com/watch?v=${videoId}`,
            nativeUri: `vnd.youtube:${videoId}`,
          });
          if (videos.length >= 10) return videos;
        }
      }
    } catch {
      // Fall through to lightweight regex extraction below
    }
  }

  if (videos.length === 0) {
    const regex = /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})".*?"title":\{"runs":\[\{"text":"([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(html)) !== null && videos.length < 6) {
      const videoId = m[1];
      if (seen.has(videoId)) continue;
      seen.add(videoId);
      const rawTitle = m[2].replace(/\\u0026/g, '&').replace(/\\"/g, '"');
      videos.push({
        videoId,
        title: rawTitle,
        channel: '',
        duration: '',
        watchUrl: `https://www.youtube.com/watch?v=${videoId}&autoplay=1`,
        musicWatchUrl: `https://music.youtube.com/watch?v=${videoId}`,
        nativeUri: `vnd.youtube:${videoId}`,
      });
    }
  }

  return videos;
}

async function resolveYouTubeVideos(rawQuery: string): Promise<ResolvedYouTubeVideo[]> {
  const cleanQuery = rawQuery.trim();
  if (!cleanQuery) return [];
  const preferLong = isMovieLengthQuery(cleanQuery);
  const cacheKey = `${cleanQuery.toLowerCase()}::${preferLong ? 'long' : 'any'}`;
  const cached = ytResolveCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.videos;
  }

  // EgIYAg== filters long videos (>20 min) for movie queries; EgIQAQ== filters videos only
  const sp = preferLong ? 'EgIYAg%253D%253D' : 'EgIQAQ%253D%253D';
  const fetchVideos = async (searchSp: string): Promise<ResolvedYouTubeVideo[]> => {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQuery)}&hl=en&gl=US&sp=${searchSp}`;
    const resp = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!resp.ok) return [];
    const html = await resp.text();
    return extractYouTubeVideosFromHtml(html);
  };

  let videos = await fetchVideos(sp);
  if (videos.length === 0 && preferLong) {
    videos = await fetchVideos('EgIQAQ%253D%253D');
  }

  if (preferLong && videos.length > 1) {
    const longFirst = [...videos].sort((a, b) => {
      const aLong = parseDurationSeconds(a.duration) >= 1200 ? 1 : 0;
      const bLong = parseDurationSeconds(b.duration) >= 1200 ? 1 : 0;
      return bLong - aLong;
    });
    videos = longFirst;
  }

  if (videos.length > 0) {
    if (ytResolveCache.size > 64) {
      const firstKey = ytResolveCache.keys().next().value;
      if (firstKey) ytResolveCache.delete(firstKey);
    }
    ytResolveCache.set(cacheKey, { expiresAt: Date.now() + 5 * 60 * 1000, videos });
  }
  return videos;
}

app.get('/api/youtube-resolve', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const offsetRaw = Number(req.query.offset ?? 0);
    const offset = Number.isFinite(offsetRaw) && offsetRaw >= 0 ? Math.floor(offsetRaw) : 0;
    if (!q) {
      res.status(400).json({ ok: false, error: 'Missing query parameter q.' });
      return;
    }

    const videos = await resolveYouTubeVideos(q);
    if (videos.length === 0) {
      res.json({ ok: false, query: q, results: [] });
      return;
    }

    const picked = videos[Math.min(offset, videos.length - 1)] || videos[0];
    res.json({
      ok: true,
      query: q,
      ...picked,
      results: videos.slice(0, 5),
    });
  } catch (err) {
    res.json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to resolve YouTube video.',
      results: [],
    });
  }
});

app.post('/api/screen-qa', async (req, res) => {
  try {
    const {
      question = 'Read what is on my screen and summarize it briefly.',
      imageBase64,
      mimeType,
      screenText,
      packageName,
      wakeWord,
      voiceTone,
      history = [],
    } = req.body as {
      question?: string;
      imageBase64?: string;
      mimeType?: string;
      screenText?: string;
      packageName?: string;
      wakeWord?: string;
      voiceTone?: string;
      history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    };

    const cleanQuestion =
      typeof question === 'string' && question.trim()
        ? question.trim().slice(0, 1200)
        : 'Read what is on my screen and summarize it briefly.';
    const cleanText = typeof screenText === 'string' ? screenText.trim().slice(0, 8000) : '';
    const rawImage = typeof imageBase64 === 'string' ? imageBase64.trim() : '';
    const strippedImage = rawImage.includes(',') ? rawImage.slice(rawImage.indexOf(',') + 1) : rawImage;
    const validMime =
      mimeType === 'image/png' || mimeType === 'image/webp' || mimeType === 'image/jpeg'
        ? mimeType
        : 'image/jpeg';

    if (!strippedImage && !cleanText) {
      res.status(400).json({
        error: 'No screen image or readable screen text was captured. Enable Accessibility or share your screen first.',
      });
      return;
    }

    if (strippedImage.length > 7_500_000) {
      res.status(400).json({ error: 'Screenshot is too large. Please try a smaller capture.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const activeWakeWord = (wakeWord || 'ultron').trim();
    const isSigmaTone = (voiceTone || 'sigma_male') === 'sigma_male';

    const systemInstruction = `You are "${activeWakeWord}", the user's personal Android mobile AI assistant reading what is currently on their screen.
Language & Personality:
- PRIMARY LANGUAGE IS ENGLISH ONLY: Always respond strictly in clear, natural English.
${isSigmaTone ? '- Voice & Persona (Sigma Male Ultron): Speak with calm, deep, stoic, commanding authority—brief, sharp, composed, and decisive.' : '- Keep replies clear, accurate, and composed.'}
- Answer the user's question directly in 1-4 concise, spoken-friendly sentences (unless they explicitly ask for full detail, step-by-step solving, or reading all text verbatim).
- If the user asks to summarize (even spelled/transcribed as "samarize", "summarise", "sum up", or "key points") a paragraph, article, or page, ignore browser toolbars, URL bars, menus, cookie banners, ads, buttons, and navigation links—focus strictly on the main readable paragraph/article body and give a clear, accurate 2-3 sentence summary in natural English.
- Base your answer strictly on what is actually visible in the screenshot and/or extracted screen text. If the question asks to solve a math/quiz/exam/code problem shown on screen, solve it accurately and state the answer clearly.
- If a detail is cut off, blurry, or not visible on screen, say so honestly instead of guessing.
- CRITICAL: NEVER repeat, echo, or quote the user's question back to them. Output ONLY the direct answer.`;

    const contextParts: string[] = [];
    if (packageName && typeof packageName === 'string' && packageName.trim()) {
      contextParts.push(`Active app package: ${packageName.trim().slice(0, 120)}`);
    }
    if (cleanText) {
      contextParts.push(`Extracted on-screen text:\n${cleanText}`);
    }
    const recentTurns = Array.isArray(history)
      ? history
          .slice(-4)
          .filter((m) => m && typeof m.text === 'string' && m.text.trim())
          .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.text.trim().slice(0, 300)}`)
          .join('\n')
      : '';
    if (recentTurns) {
      contextParts.push(`Recent context:\n${recentTurns}`);
    }
    contextParts.push(`User request: ${cleanQuestion}`);

    const inputBlocks: Array<
      | { type: 'image'; mime_type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }
      | { type: 'text'; text: string }
    > = [];

    if (strippedImage) {
      inputBlocks.push({
        type: 'image',
        mime_type: validMime,
        data: strippedImage,
      });
    }
    inputBlocks.push({
      type: 'text',
      text: contextParts.join('\n\n'),
    });

    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    let interaction: Awaited<ReturnType<typeof ai.interactions.create>> | null = null;
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await sleep(400);
      try {
        interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: inputBlocks,
          system_instruction: systemInstruction,
          generation_config: {
            thinking_level: 'low',
          },
          store: false,
        });
        break;
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        const transient =
          msg.includes('429') ||
          msg.includes('503') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('DEADLINE_EXCEEDED') ||
          msg.includes('Timeout') ||
          msg.includes('fetch failed');
        if (!transient) throw err;
      }
    }

    if (!interaction) {
      throw lastErr || new Error('Screen analysis failed.');
    }

    const rawReply = (interaction.output_text || '').trim();
    const reply =
      rawReply
        .replace(/^(?:you asked|your question|question)\s*[:\-–—]?.*?(?:\n+|$)/i, '')
        .trim() || 'I read the screen, but could not find a clear answer to that.';

    res.json({
      reply,
      usedImage: Boolean(strippedImage),
      usedText: Boolean(cleanText),
      packageName: typeof packageName === 'string' ? packageName : undefined,
    });
  } catch (err) {
    console.error('Screen QA error:', err);
    const message = err instanceof Error ? err.message : 'Unable to analyze screen.';
    res.status(500).json({ error: message });
  }
});

app.get('/api/android-project.zip', (req, res) => {
  try {
    const rawWake = typeof req.query.wakeWord === 'string' ? req.query.wakeWord : 'ultron';
    const rawAppUrl = typeof req.query.appUrl === 'string' ? req.query.appUrl : '';
    const fallbackOrigin =
      process.env.SHARED_APP_URL ||
      process.env.APP_URL ||
      `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
    let safeAppUrl = fallbackOrigin;
    if (rawAppUrl) {
      try {
        const parsed = new URL(rawAppUrl);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          safeAppUrl = parsed.origin;
        }
      } catch {
        // Keep fallbackOrigin
      }
    }

    const zipBuffer = generateUltronAndroidProjectZip({
      appUrl: safeAppUrl,
      wakeWord: rawWake,
    });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="ultron-android-apk.zip"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(zipBuffer);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to generate Android APK project.',
    });
  }
});

app.post('/api/jarvis', async (req, res) => {
  try {
    const {
      command,
      history = [],
      context = {},
      brainMode = 'gemini',
      openSourceEndpoint,
      openSourceModel,
    } = req.body as {
      command?: string;
      history?: Array<{ role: 'user' | 'assistant'; text: string }>;
      context?: JarvisContextPayload;
      brainMode?: 'gemini' | 'opensource';
      openSourceEndpoint?: string;
      openSourceModel?: string;
    };

    if (!command || typeof command !== 'string' || !command.trim()) {
      res.status(400).json({ error: 'Command text is required.' });
      return;
    }

    const contactsSummary = (context.contacts ?? [])
      .slice(0, 30)
      .map((c) => `${c.name} (${c.phone}${c.relation ? `, ${c.relation}` : ''})`)
      .join('; ');

    const remindersSummary = (context.upcomingReminders ?? [])
      .slice(0, 20)
      .map((r) => `[${r.completed ? 'Done' : 'Pending'}] ${r.kind}: "${r.title}" at ${r.scheduledTime} (${r.dateStr})`)
      .join('\n');

    const timersSummary = (context.activeTimers ?? [])
      .slice(0, 10)
      .map((t) => `"${t.label}" [${t.status}] (${t.remainingSeconds}s left of ${t.durationSeconds}s)`)
      .join('; ');

    const lastLaunchSummary = context.lastAppLaunch
      ? `${context.lastAppLaunch.appName}${context.lastAppLaunch.lastQuery ? ` (query: "${context.lastAppLaunch.lastQuery}")` : ''}: status=${context.lastAppLaunch.status} (${context.lastAppLaunch.detail}) at ${context.lastAppLaunch.timestamp}`
      : 'None yet.';

    const activeWakeWord = (context.wakeWord || 'ultron').trim();
    const isSigmaTone = (context.voiceTone || 'sigma_male') === 'sigma_male';

    const languageRule =
      '- PRIMARY LANGUAGE IS ENGLISH ONLY: Always respond strictly in clear, natural English. NEVER speak Nepali, Hindi, or any non-English language, even if the user mixes in non-English words—always reply in English.';

    const personaRule = isSigmaTone
      ? '- Voice & Persona (Sigma Male Ultron): Speak with calm, deep, stoic, commanding Ultron authority—brief, sharp, composed, and decisive. Never use overly excited or bubbly filler.'
      : '- Keep replies clear, accurate, and composed.';

    const systemInstruction = `You are "${activeWakeWord}", the user's personal Android mobile AI assistant.
Current local time: ${context.currentTime ?? new Date().toISOString()}
Today's date: ${context.todayDate ?? new Date().toISOString().slice(0, 10)}

Language & Personality:
${languageRule}
${personaRule}
- Answer EVERY question the user asks directly and quickly (keep answers to 1-3 concise sentences unless the user explicitly asks for a detailed explanation). For device-control commands, keep replies crisp and decisive.
- CRITICAL: NEVER repeat, echo, paraphrase, or quote the user's question or command back to them in your reply. Never start with "You asked...", "To answer your question...", or "Question: ...". Output ONLY the direct answer or action result.

User's Saved Contacts:
${contactsSummary || 'None saved yet.'}

User's Current Device State:
${JSON.stringify(context.deviceState ?? {})}

User's Reminders & Schedule:
${remindersSummary || 'No reminders or events yet.'}

Active Countdown Timers:
${timersSummary || 'No active timers.'}

Last App Launch Attempt:
${lastLaunchSummary}

Rules for Tool Execution:
- If the user asks to call someone ("Call Rahul", "Call Mom"), look up their phone number from Saved Contacts if available and call \`make_phone_call\`.
- If the user asks to send an SMS or WhatsApp message ("WhatsApp Priya...", "Message Dad..."), call \`send_message\`.
- If the user asks to open ANY app ("Open YouTube", "Open Telegram", "Open Netflix", "Open Camera", "Open Calculator", etc.), ALWAYS call \`open_android_app\` with the exact appName. Never refuse just because an app isn't listed in your examples.
- If the user asks to open an app, search for something, and/or play/watch it (for example: "Open Spotify, search 'Batash', and play it", "Open YouTube and play horror movies", "Play the movie Interstellar on YouTube", "Watch funny cats on YouTube"), ALWAYS call \`open_android_app\` with \`appName\`, clean \`query\` (e.g. "horror movies"), and \`autoPlay: true\`.
- If the user says "Open it", "Open that", or "I told it to open", check "Last App Launch Attempt" and recent conversation history to identify the app/query they meant and IMMEDIATELY call \`open_android_app\` for it again.
- If the user asks whether the last app opened or not ("Did it open?", "Why didn't it open?"), check "Last App Launch Attempt" above and tell the user honestly whether it opened natively, opened in browser fallback, got blocked, or wasn't mapped!
- If the user asks to set, pause, resume, cancel, stop, or check a countdown timer ("Set a 5 minute timer", "Set a timer for 30 seconds", "Pause timer", "Cancel my tea timer"), call \`manage_timer\` with durationSeconds converted to total seconds.
- If the user asks to toggle Wi-Fi, Bluetooth, Mobile Data, DND, Flashlight, Battery Saver, Airplane Mode, Hotspot, Location, Dark Mode, Auto-Rotate, Auto-Brightness, Ringer Mode (silent/vibrate/normal), Brightness, Media/Ring/Alarm Volume, Wake Lock, or open System Settings ("Turn on Wi-Fi", "Put phone on silent", "Set ring volume to 80%", "Turn on airplane mode", "Set volume to 70%", "Lower brightness", "Turn on flashlight"), call \`control_device_setting\`.
- If the user asks to set a reminder, add a schedule event, mark a task done, delete a reminder, or ask what's on their schedule ("Remind me to hit the gym tomorrow at 8 AM", "Show today's schedule"), call \`manage_schedule_or_reminder\`.
- If the user asks to save a contact ("Save Aman's number 9876543210"), call \`save_contact\`.
- If the user asks for Android Accessibility navigation ("Go home", "Open notifications", "Take screenshot", "Go back", "Lock screen"), call \`accessibility_gesture\`.
- If the user is currently watching Instagram Reels or YouTube Shorts and asks to scroll/next/previous ("scroll the reel", "scroll the video", "next short", "scroll up", "previous reel") or to like what they are watching ("like the video", "like this reel", "like it"), ALWAYS call \`accessibility_gesture\` with \`gesture: "scroll_down"\`, \`"scroll_up"\`, or \`"like_current_video"\` (NOT \`interact_with_app\`).
- If the user asks for the weather, temperature, rain, or forecast ("What's the weather?", "What is the weather condition of my location?", "Tell me the weather in Kathmandu", "Will it rain today?"), call \`get_weather\`. For "my location", "current location", "here", or "near me", leave \`location\` empty ("").
- If the user asks to open Google Maps and show directions, a route, or location from one place to another ("open Google Map and show me the location from here to Pokhara", "directions from Baneshwor to Thamel", "navigate to airport"), call \`open_android_app\` with \`appName: "Google Maps"\`, \`destination\`, optional \`origin\` (empty for "here"/current location), and \`query\`.
- If the user asks to change your wake/responding word ("change your responding word to Jarvis", "respond when I say Nova"), call \`set_wake_word\`.
- If the user asks to open/search Instagram AND like a post/reel (e.g. "open Instagram and like the Real Madrid latest post", "open Instagram and search Real Madrid and like their latest post", "like Real Madrid's latest post on Instagram"), ALWAYS call \`interact_with_app\` (NOT \`open_android_app\`) with \`appName: "Instagram"\`, \`targetAction: "like_latest_post"\`, and clean \`searchQuery\` (e.g., "Real Madrid").
- If the user asks to play a video or reel on Instagram (e.g. "play Ronaldo bicycle kick video in Instagram", "open Instagram and play funny cat reel", "play a reel on Instagram"), ALWAYS call \`interact_with_app\` with \`appName: "Instagram"\`, \`targetAction: "play_video"\` (when a topic is specified) or \`"play_reel"\` (when no topic is specified), and clean \`searchQuery\` without trailing words like "video" or "reel".
- If the user asks to play a specific song on Spotify (e.g. "play Blinding Lights in Spotify", "open Spotify and play Kesariya"), ALWAYS call \`interact_with_app\` with \`appName: "Spotify"\`, \`targetAction: "search_and_play"\`, and clean \`searchQuery\` set to the song (and artist if given).
- If the user says "play one of them", "play the first one", "play the first movie", "play the first video", or "play it" right after searching a media app (YouTube, Spotify, YouTube Music, Instagram), check "Last App Launch Attempt" for the app name and query, and call \`interact_with_app\` with \`appName\`, \`searchQuery\` set to that last query (or "" if none), and \`targetAction: "play"\` so Ultron plays the top matching item directly.
- You may invoke multiple tools in one turn if the user gives compound instructions (e.g. "Turn on Wi-Fi and open YouTube").`;

    if (brainMode === 'opensource') {
      const targetEndpoint = (openSourceEndpoint || process.env.OPEN_SOURCE_LLM_URL || '').trim().replace(/\/+$/, '');
      if (!targetEndpoint || !isSafePublicHttpsUrl(targetEndpoint)) {
        res.status(400).json({
          error:
            'Open-source remote endpoint must be a public HTTPS URL (use localhost directly from your device for local Ollama).',
        });
        return;
      }
      const modelId = (openSourceModel || process.env.OPEN_SOURCE_LLM_MODEL || 'qwen2.5:3b').trim();
      const ossPrompt = `${systemInstruction}

If a phone action is needed, reply ONLY with JSON: {"reply":"...","actions":[{"tool":"...","args":{...}}]}. Otherwise reply in plain text.`;
      const ossMessages = [
        { role: 'system', content: ossPrompt },
        ...history.slice(-8).map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.text,
        })),
        { role: 'user', content: command.trim() },
      ];

      const ossRes = await fetch(`${targetEndpoint}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelId, messages: ossMessages, temperature: 0.3 }),
        signal: AbortSignal.timeout(30000),
      });

      if (!ossRes.ok) {
        const errBody = await ossRes.text().catch(() => '');
        res.status(ossRes.status).json({
          error: `Open-source endpoint error (${ossRes.status}): ${errBody.slice(0, 180) || ossRes.statusText}`,
        });
        return;
      }

      const ossData = (await ossRes.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawContent = ossData.choices?.[0]?.message?.content || '';
      const parsed = parseOpenSourceJsonReply(rawContent);
      res.json({ reply: parsed.reply, actions: parsed.actions, sources: [] });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const contents: Content[] = [];
    for (const turn of history.slice(-6)) {
      if (turn && typeof turn.text === 'string' && turn.text.trim()) {
        contents.push({
          role: turn.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: turn.text.trim() }],
        });
      }
    }
    contents.push({
      role: 'user',
      parts: [{ text: command.trim() }],
    });

    const tools = [{ functionDeclarations: jarvisTools }];

    const collectedActions: ProposedAction[] = [];
    const collectedSources: Array<{ title: string; uri: string }> = [];

    let activeModel: 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen' = 'gemini-3.5-flash-lite';

    const isTransientGeminiError = (err: unknown): boolean => {
      const name = err instanceof Error ? err.name : '';
      const msg = err instanceof Error ? err.message : String(err);
      return (
        name === 'AbortError' ||
        name === 'TimeoutError' ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('DEADLINE_EXCEEDED') ||
        msg.includes('Timeout') ||
        msg.includes('aborted') ||
        msg.includes('fetch failed') ||
        msg.includes('ECONNRESET')
      );
    };

    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    const invokeModelOnce = async (
      model: 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen',
      turnContents: Content[],
      timeoutMs: number
    ) => {
      return ai.models.generateContent({
        model,
        contents: turnContents,
        config: {
          systemInstruction,
          tools,
          thinkingConfig: {
            thinkingLevel:
              model === 'gemini-3.5-flash-lite'
                ? ThinkingLevel.MINIMAL
                : ThinkingLevel.LOW,
          },
          abortSignal: AbortSignal.timeout(timeoutMs),
        },
      });
    };

    const callModel = async (turnContents: Content[]) => {
      const altModel: 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen' =
        activeModel === 'gemini-3.5-flash-lite' ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';
      const attempts: Array<{
        model: 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen';
        timeoutMs: number;
        delayBeforeMs: number;
      }> = [
        { model: activeModel, timeoutMs: 30000, delayBeforeMs: 0 },
        { model: altModel, timeoutMs: 30000, delayBeforeMs: 350 },
        { model: 'gemini-3.5-flash-lite', timeoutMs: 35000, delayBeforeMs: 600 },
      ];

      let lastErr: unknown;
      for (const attempt of attempts) {
        if (attempt.delayBeforeMs > 0) {
          await sleep(attempt.delayBeforeMs);
        }
        try {
          const result = await invokeModelOnce(attempt.model, turnContents, attempt.timeoutMs);
          activeModel = attempt.model;
          return result;
        } catch (err) {
          lastErr = err;
          if (!isTransientGeminiError(err)) {
            throw err;
          }
        }
      }
      throw lastErr;
    };

    let response = await callModel(contents);

    const extractSources = (resp: typeof response) => {
      const chunks = resp.candidates?.[0]?.groundingMetadata?.groundingChunks;
      if (Array.isArray(chunks)) {
        for (const chunk of chunks) {
          if (chunk.web?.uri && !collectedSources.some((s) => s.uri === chunk.web?.uri)) {
            collectedSources.push({
              title: chunk.web.title || chunk.web.uri,
              uri: chunk.web.uri,
            });
          }
        }
      }
    };
    extractSources(response);

    let instantReply: string | null = null;
    let rounds = 0;
    while (response.functionCalls && response.functionCalls.length > 0 && rounds < 2) {
      rounds += 1;
      const modelContent = response.candidates?.[0]?.content;
      if (!modelContent) break;

      contents.push(modelContent);

      const roundActions: ProposedAction[] = [];
      const responseParts: Part[] = [];
      for (const call of response.functionCalls) {
        const callId = call.id || `${call.name}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const args = (call.args ?? {}) as Record<string, unknown>;
        const actionItem: ProposedAction = {
          id: callId,
          tool: call.name || 'unknown',
          args,
        };
        collectedActions.push(actionItem);
        roundActions.push(actionItem);

        let resultPayload: Record<string, unknown> = { status: 'dispatched_to_android_handler', args };
        if (call.name === 'manage_schedule_or_reminder' && args.action === 'list') {
          resultPayload = {
            status: 'ok',
            items: context.upcomingReminders ?? [],
          };
        } else if (call.name === 'manage_timer' && args.action === 'list') {
          resultPayload = {
            status: 'ok',
            timers: context.activeTimers ?? [],
          };
        } else if (call.name === 'make_phone_call' || call.name === 'send_message') {
          const rawTarget = String(
            call.name === 'make_phone_call' ? args.contactName || '' : args.recipientName || ''
          )
            .toLowerCase()
            .trim();
          const queryTokens = rawTarget.split(/\s+/).filter((t) => t.length >= 2);
          let matched: NonNullable<JarvisContextPayload['contacts']>[number] | undefined;
          let bestScore = 0;
          for (const c of context.contacts ?? []) {
            const cName = c.name.trim().toLowerCase();
            const cRel = (c.relation || '').trim().toLowerCase();
            let score = 0;
            if (rawTarget && cName === rawTarget) score = 100;
            else if (rawTarget && (cName.includes(rawTarget) || rawTarget.includes(cName))) score = 85;
            else if (
              queryTokens.some((qt) =>
                cName
                  .split(/\s+/)
                  .some((nt) => nt === qt || (qt.length >= 3 && nt.startsWith(qt)))
              )
            ) {
              score = 75;
            } else if (cRel && (rawTarget === cRel || queryTokens.includes(cRel))) {
              score = 60;
            }
            if (score > bestScore) {
              bestScore = score;
              matched = c;
            }
          }

          if (call.name === 'make_phone_call') {
            if (matched && !args.phoneNumber) {
              args.phoneNumber = matched.phone;
              args.resolvedContactName = matched.name;
            }
            resultPayload = {
              status: args.phoneNumber ? 'ready_to_dial' : 'contact_number_missing',
              contactName: args.resolvedContactName || args.contactName,
              phoneNumber: args.phoneNumber || null,
            };
          } else {
            if (matched && !args.phoneNumber) {
              args.phoneNumber = matched.phone;
              args.resolvedRecipientName = matched.name;
            }
            resultPayload = {
              status: 'intent_prepared',
              recipient: args.resolvedRecipientName || args.recipientName,
              phoneNumber: args.phoneNumber || null,
              channel: args.channel || 'sms',
            };
          }
        }

        responseParts.push({
          functionResponse: {
            id: call.id,
            name: call.name || 'unknown',
            response: resultPayload,
          },
        });
      }

      const fastConfirm = buildInstantToolReply(roundActions);
      if (fastConfirm) {
        instantReply = fastConfirm;
        break;
      }

      contents.push({
        role: 'user',
        parts: responseParts,
      });

      response = await callModel(contents);
      extractSources(response);
    }

    const rawReplyText =
      instantReply ||
      extractCandidateText(response) ||
      'Command executed.';
    const replyText =
      rawReplyText
        .replace(/^(?:you asked|your question|question)\s*[:\-–—]?.*?(?:\n+|$)/i, '')
        .trim() || rawReplyText;

    res.json({
      reply: replyText,
      actions: collectedActions,
      sources: collectedSources.slice(0, 5),
    });
  } catch (err) {
    const isAbortOrTimeout =
      err instanceof Error &&
      (err.name === 'AbortError' ||
        err.name === 'TimeoutError' ||
        err.message.includes('This operation was aborted'));

    if (isAbortOrTimeout) {
      console.warn('Jarvis API request timed out after retries.');
      res.status(504).json({
        error: 'Ultron took too long to respond from the AI model. Please try again.',
      });
      return;
    }

    console.error('Jarvis API error:', err);
    let message = err instanceof Error ? err.message : 'Unexpected server error calling Jarvis AI.';
    try {
      const parsed = JSON.parse(message);
      if (parsed?.error?.message) {
        message = parsed.error.message;
      }
    } catch {
      // Keep original string if not JSON
    }
    res.status(500).json({ error: message });
  }
});

async function startServer() {
  const PORT = 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });

    // When HMR is disabled in middleware mode, Vite still injects /@vite/client
    // which attempts a WebSocket connection to :24678. Serve a clean no-WS shim
    // preserving CSS injection and module hot context APIs without WebSocket errors.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export class ErrorOverlay {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Jarvis server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
