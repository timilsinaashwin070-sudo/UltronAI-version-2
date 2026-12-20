import type {
  ChatMessageRecord,
  ContactItem,
  DeviceState,
  ReminderItem,
  UserProfile,
} from './firebase';

const KEYS = {
  profile: 'ultron_local_profile',
  deviceState: 'ultron_local_device_state',
  reminders: 'ultron_local_reminders',
  contacts: 'ultron_local_contacts',
  messages: 'ultron_local_messages',
} as const;

const MAX_LOCAL_MESSAGES = 120;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function makeLocalId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function loadLocalProfile(fallback: UserProfile): UserProfile {
  const saved = readJson<Partial<UserProfile> | null>(KEYS.profile, null);
  if (!saved || typeof saved !== 'object') return fallback;
  return {
    ...fallback,
    ...saved,
    ownerId: 'local',
  };
}

export function saveLocalProfile(profile: UserProfile): void {
  writeJson(KEYS.profile, { ...profile, ownerId: 'local' });
}

export function loadLocalDeviceState(fallback: DeviceState): DeviceState {
  const saved = readJson<Partial<DeviceState> | null>(KEYS.deviceState, null);
  if (!saved || typeof saved !== 'object') return fallback;
  return {
    ...fallback,
    ...saved,
    ownerId: 'local',
  };
}

export function saveLocalDeviceState(state: DeviceState): void {
  writeJson(KEYS.deviceState, { ...state, ownerId: 'local' });
}

export function loadLocalReminders(): ReminderItem[] {
  const saved = readJson<ReminderItem[]>(KEYS.reminders, []);
  return Array.isArray(saved) ? saved : [];
}

export function saveLocalReminders(items: ReminderItem[]): void {
  writeJson(KEYS.reminders, items);
}

export function createLocalReminder(input: {
  title: string;
  kind: 'reminder' | 'schedule';
  scheduledTime: string;
  dateStr: string;
  priority: 'normal' | 'high';
}): ReminderItem {
  return {
    id: makeLocalId('rem'),
    ownerId: 'local',
    title: input.title.trim().slice(0, 140),
    kind: input.kind,
    scheduledTime: input.scheduledTime.trim().slice(0, 30),
    dateStr: input.dateStr.trim().slice(0, 20),
    completed: false,
    priority: input.priority,
  };
}

export function loadLocalContacts(): ContactItem[] {
  const saved = readJson<ContactItem[]>(KEYS.contacts, []);
  return Array.isArray(saved) ? saved : [];
}

export function saveLocalContacts(items: ContactItem[]): void {
  writeJson(KEYS.contacts, items);
}

export function createLocalContact(input: {
  name: string;
  phone: string;
  relation?: string;
  favorite?: boolean;
}): ContactItem {
  return {
    id: makeLocalId('cnt'),
    ownerId: 'local',
    name: input.name.trim().slice(0, 80),
    phone: input.phone.trim().slice(0, 30),
    relation: (input.relation || '').trim().slice(0, 40),
    favorite: Boolean(input.favorite),
  };
}

export function loadLocalMessages(): ChatMessageRecord[] {
  const saved = readJson<ChatMessageRecord[]>(KEYS.messages, []);
  return Array.isArray(saved) ? saved.slice(-MAX_LOCAL_MESSAGES) : [];
}

export function saveLocalMessages(items: ChatMessageRecord[]): void {
  writeJson(KEYS.messages, items.slice(-MAX_LOCAL_MESSAGES));
}

export function createLocalMessage(input: {
  role: 'user' | 'assistant';
  text: string;
  actionSummary?: string;
}): ChatMessageRecord {
  return {
    id: makeLocalId('msg'),
    ownerId: 'local',
    role: input.role,
    text: input.text.trim().slice(0, 4000) || '...',
    actionSummary: (input.actionSummary || '').trim().slice(0, 300),
  };
}
