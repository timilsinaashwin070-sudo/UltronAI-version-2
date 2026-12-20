import type { ContactItem, DeviceState, ReminderItem } from './firebase';
import type { ProposedAction } from './androidAutomation';

export type BrainMode = 'gemini' | 'opensource';

export interface OpenSourceConfig {
  brainMode: BrainMode;
  endpoint: string;
  model: string;
}

export const OPEN_SOURCE_STORAGE_KEY = 'jarvis_open_source_brain_v1';

export const DEFAULT_OPEN_SOURCE_CONFIG: OpenSourceConfig = {
  brainMode: 'gemini',
  endpoint: 'http://localhost:11434/v1',
  model: 'qwen2.5:3b',
};

export const OPEN_SOURCE_MODEL_PRESETS = [
  { id: 'qwen2.5:3b', label: 'Qwen 2.5 (3B) — Fast English & Tools' },
  { id: 'llama3.2:3b', label: 'Llama 3.2 (3B) — Meta Open-Source' },
  { id: 'gemma2:2b', label: 'Gemma 2 (2B) — Lightweight Mobile' },
  { id: 'mistral:7b', label: 'Mistral (7B) — Reasoning' },
];

export const TERMUX_OLLAMA_GUIDE = `# Run Open-Source AI Brain on Android via Termux
pkg update && pkg install ollama -y
OLLAMA_ORIGINS="*" ollama serve &
ollama pull qwen2.5:3b`;

export function loadOpenSourceConfig(): OpenSourceConfig {
  try {
    const raw = localStorage.getItem(OPEN_SOURCE_STORAGE_KEY);
    if (!raw) return DEFAULT_OPEN_SOURCE_CONFIG;
    const parsed = JSON.parse(raw) as Partial<OpenSourceConfig>;
    return {
      brainMode: parsed.brainMode === 'opensource' ? 'opensource' : 'gemini',
      endpoint:
        typeof parsed.endpoint === 'string' && parsed.endpoint.trim()
          ? parsed.endpoint.trim()
          : DEFAULT_OPEN_SOURCE_CONFIG.endpoint,
      model:
        typeof parsed.model === 'string' && parsed.model.trim()
          ? parsed.model.trim()
          : DEFAULT_OPEN_SOURCE_CONFIG.model,
    };
  } catch {
    return DEFAULT_OPEN_SOURCE_CONFIG;
  }
}

export function saveOpenSourceConfig(config: OpenSourceConfig): void {
  try {
    localStorage.setItem(OPEN_SOURCE_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function isLocalEndpoint(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

export async function testOpenSourceEndpoint(
  endpoint: string
): Promise<{ ok: boolean; models: string[]; error?: string }> {
  const clean = endpoint.trim().replace(/\/+$/, '');
  try {
    const res = await fetch(`${clean}/models`, { method: 'GET' });
    if (!res.ok) {
      return { ok: false, models: [], error: `Server returned HTTP ${res.status}` };
    }
    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    const models = Array.isArray(json.data)
      ? json.data.map((m) => m.id).filter((id): id is string => Boolean(id))
      : [];
    return { ok: true, models };
  } catch {
    return {
      ok: false,
      models: [],
      error:
        'Could not reach open-source server. Start Ollama with OLLAMA_ORIGINS="*" or verify the URL.',
    };
  }
}

export function buildOpenSourceSystemPrompt(params: {
  currentTime: string;
  todayDate: string;
  contacts: Array<{ name: string; phone: string; relation?: string }>;
  deviceState: Record<string, unknown>;
  upcomingReminders: Array<{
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
}): string {
  const contactsSummary = params.contacts
    .slice(0, 30)
    .map((c) => `${c.name} (${c.phone}${c.relation ? `, ${c.relation}` : ''})`)
    .join('; ');

  const remindersSummary = params.upcomingReminders
    .slice(0, 20)
    .map(
      (r) =>
        `[${r.completed ? 'Done' : 'Pending'}] ${r.kind}: "${r.title}" at ${r.scheduledTime} (${r.dateStr})`
    )
    .join('\n');

  const timersSummary = (params.activeTimers ?? [])
    .slice(0, 10)
    .map((t) => `"${t.label}" [${t.status}] (${t.remainingSeconds}s left of ${t.durationSeconds}s)`)
    .join('; ');

  const lastLaunchSummary = params.lastAppLaunch
    ? `${params.lastAppLaunch.appName}${params.lastAppLaunch.lastQuery ? ` (query: "${params.lastAppLaunch.lastQuery}")` : ''}: status=${params.lastAppLaunch.status} (${params.lastAppLaunch.detail})`
    : 'None yet.';

  return `You are Jarvis, an open-source personal Android mobile AI assistant.
Current local time: ${params.currentTime}
Today's date: ${params.todayDate}

Saved Contacts: ${contactsSummary || 'None'}
Current Device State: ${JSON.stringify(params.deviceState)}
Reminders & Schedule:
${remindersSummary || 'None'}
Active Timers: ${timersSummary || 'None'}
Last App Launch Attempt: ${lastLaunchSummary}

Instructions:
1. Respond strictly in clear, natural English. Never use Nepali, Hindi, or any other language. Keep the tone calm, composed, and decisive like Ultron.
2. Answer general questions directly without repeating, echoing, or quoting the user's question back (never say "You asked..."). If asked whether an app opened, answer honestly using Last App Launch Attempt.
3. If the user asks to control the phone, call, message, open an app, set/manage a timer, change settings, or manage reminders/contacts, respond ONLY with valid JSON matching:
{
  "reply": "Short confirmation message in English",
  "actions": [
    {
      "tool": "make_phone_call | send_message | open_android_app | manage_timer | control_device_setting | manage_schedule_or_reminder | save_contact | accessibility_gesture | set_wake_word | interact_with_app",
      "args": { ... }
    }
  ]
}

Tool args reference:
- make_phone_call: { "contactName": string, "phoneNumber"?: string }
- send_message: { "recipientName": string, "phoneNumber"?: string, "messageBody": string, "channel": "sms" | "whatsapp" }
- open_android_app: { "appName": string, "query"?: string, "autoPlay"?: boolean, "origin"?: string, "destination"?: string }
- manage_timer: { "action": "start"|"pause"|"resume"|"cancel"|"list"|"stop_alarm", "durationSeconds"?: number, "label"?: string }
- control_device_setting: { "setting": "wifi"|"bluetooth"|"mobileData"|"dnd"|"flashlight"|"batterySaver"|"brightness"|"autoBrightness"|"volume"|"ringVolume"|"alarmVolume"|"ringerMode"|"airplaneMode"|"hotspot"|"location"|"darkMode"|"autoRotate"|"screenWakeLock"|"openSystemSettings", "enabled"?: boolean, "level"?: number, "mode"?: "normal"|"vibrate"|"silent", "settingsSection"?: string }
- manage_schedule_or_reminder: { "action": "add"|"complete"|"delete"|"list", "title"?: string, "kind"?: "reminder"|"schedule", "scheduledTime"?: string, "dateStr"?: string, "priority"?: "normal"|"high" }
- save_contact: { "name": string, "phone": string, "relation"?: string }
- accessibility_gesture: { "gesture": "home"|"back"|"recents"|"notifications"|"quick_settings"|"lock_screen"|"take_screenshot"|"read_screen"|"scroll_down"|"scroll_up"|"like_current_video" }
- set_wake_word: { "wakeWord": string }
- interact_with_app: { "appName": string, "searchQuery"?: string, "targetAction": "search_and_play"|"play"|"search"|"open_first_post"|"like_latest_post"|"tap_text" } (use targetAction="play" with empty searchQuery for follow-ups like "play one of them")

If no phone action is needed (for example, a general knowledge or math question), reply in plain text without JSON.`;
}

export function parseOpenSourceOutput(rawText: string): {
  reply: string;
  actions: ProposedAction[];
} {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;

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
                args: (a.args && typeof a.args === 'object' ? a.args : {}) as Record<
                  string,
                  unknown
                >,
              }))
          : [];
        return {
          reply: typeof parsed.reply === 'string' && parsed.reply.trim()
            ? parsed.reply.trim()
            : 'Done.',
          actions,
        };
      }
    } catch {
      // Treat as plain text response if JSON parsing fails
    }
  }

  return { reply: trimmed || 'Done.', actions: [] };
}

export async function callLocalOpenSourceBrain(params: {
  config: OpenSourceConfig;
  command: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  contacts: ContactItem[];
  deviceState: DeviceState;
  reminders: ReminderItem[];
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
}): Promise<{ reply: string; actions: ProposedAction[] }> {
  const cleanEndpoint = params.config.endpoint.trim().replace(/\/+$/, '');
  const systemPrompt = buildOpenSourceSystemPrompt({
    currentTime: new Date().toLocaleString(),
    todayDate: new Date().toISOString().slice(0, 10),
    contacts: params.contacts.map((c) => ({
      name: c.name,
      phone: c.phone,
      relation: c.relation,
    })),
    deviceState: params.deviceState as unknown as Record<string, unknown>,
    upcomingReminders: params.reminders.slice(0, 20).map((r) => ({
      title: r.title,
      kind: r.kind,
      scheduledTime: r.scheduledTime,
      dateStr: r.dateStr,
      completed: r.completed,
    })),
    activeTimers: params.activeTimers,
    lastAppLaunch: params.lastAppLaunch,
  });

  const messages = [
    { role: 'system', content: systemPrompt },
    ...params.history.slice(-8).map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.text,
    })),
    { role: 'user', content: params.command },
  ];

  const response = await fetch(`${cleanEndpoint}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: params.config.model,
      messages,
      temperature: 0.3,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `Open-source model error (HTTP ${response.status}): ${errText.slice(0, 180) || response.statusText}`
    );
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content || '';
  return parseOpenSourceOutput(content);
}
