import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export type VoiceLang = 'en-US' | 'en-IN';

export interface UserProfile {
  ownerId: string;
  displayName: string;
  voiceLang: VoiceLang;
  autoSpeak: boolean;
  wakeWordEnabled: boolean;
  wakeWord: string;
  bridgeWebhookUrl: string;
}

export function sanitizeWakeWord(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9\s-]/g, '').trim().replace(/\s+/g, ' ').slice(0, 40).toLowerCase();
  return cleaned.length >= 2 ? cleaned : 'ultron';
}

export interface ReminderItem {
  id: string;
  ownerId: string;
  title: string;
  kind: 'reminder' | 'schedule';
  scheduledTime: string;
  dateStr: string;
  priority: 'normal' | 'high';
  completed: boolean;
}

export interface ContactItem {
  id: string;
  ownerId: string;
  name: string;
  phone: string;
  relation: string;
  favorite: boolean;
}

export interface DeviceState {
  ownerId: string;
  wifi: boolean;
  bluetooth: boolean;
  mobileData: boolean;
  dnd: boolean;
  flashlight: boolean;
  batterySaver: boolean;
  brightness: number;
  volume: number;
}

export interface ChatMessageRecord {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant';
  text: string;
  actionSummary: string;
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserSetup(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const displayName = (user.displayName || user.email?.split('@')[0] || 'User').slice(0, 100);
      await setDoc(userRef, {
        ownerId: user.uid,
        displayName,
        voiceLang: 'en-US',
        autoSpeak: true,
        wakeWordEnabled: true,
        wakeWord: 'ultron',
        bridgeWebhookUrl: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = snap.data();
      const patch: Record<string, unknown> = {};
      if (existingData?.wakeWord === undefined) {
        patch.wakeWord = 'ultron';
        patch.wakeWordEnabled = true;
      }
      if (existingData?.voiceLang !== 'en-US' && existingData?.voiceLang !== 'en-IN') {
        patch.voiceLang = 'en-US';
      }
      if (Object.keys(patch).length > 0) {
        patch.updatedAt = serverTimestamp();
        await updateDoc(userRef, patch);
      }
    }

    const deviceRef = doc(db, 'users', user.uid, 'deviceState', 'current');
    const deviceSnap = await getDoc(deviceRef);
    if (!deviceSnap.exists()) {
      await setDoc(deviceRef, {
        ownerId: user.uid,
        wifi: true,
        bluetooth: false,
        mobileData: true,
        dnd: false,
        flashlight: false,
        batterySaver: false,
        brightness: 80,
        volume: 65,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<
    Pick<
      UserProfile,
      'displayName' | 'voiceLang' | 'autoSpeak' | 'wakeWordEnabled' | 'wakeWord' | 'bridgeWebhookUrl'
    >
  >
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const sanitized: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.displayName !== undefined) {
      sanitized.displayName = updates.displayName.trim().slice(0, 100) || 'User';
    }
    if (updates.voiceLang !== undefined) {
      sanitized.voiceLang = ['en-US', 'en-IN'].includes(updates.voiceLang)
        ? updates.voiceLang
        : 'en-US';
    }
    if (updates.autoSpeak !== undefined) {
      sanitized.autoSpeak = Boolean(updates.autoSpeak);
    }
    if (updates.wakeWordEnabled !== undefined) {
      sanitized.wakeWordEnabled = Boolean(updates.wakeWordEnabled);
    }
    if (updates.wakeWord !== undefined) {
      sanitized.wakeWord = sanitizeWakeWord(updates.wakeWord);
    }
    if (updates.bridgeWebhookUrl !== undefined) {
      sanitized.bridgeWebhookUrl = updates.bridgeWebhookUrl.trim().slice(0, 300);
    }
    await updateDoc(doc(db, 'users', uid), sanitized);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateDeviceStateInDb(
  uid: string,
  updates: Partial<Omit<DeviceState, 'ownerId'>>
): Promise<void> {
  const path = `users/${uid}/deviceState/current`;
  try {
    const sanitized: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.wifi !== undefined) sanitized.wifi = Boolean(updates.wifi);
    if (updates.bluetooth !== undefined) sanitized.bluetooth = Boolean(updates.bluetooth);
    if (updates.mobileData !== undefined) sanitized.mobileData = Boolean(updates.mobileData);
    if (updates.dnd !== undefined) sanitized.dnd = Boolean(updates.dnd);
    if (updates.flashlight !== undefined) sanitized.flashlight = Boolean(updates.flashlight);
    if (updates.batterySaver !== undefined) sanitized.batterySaver = Boolean(updates.batterySaver);
    if (updates.brightness !== undefined) {
      sanitized.brightness = Math.max(0, Math.min(100, Math.round(updates.brightness)));
    }
    if (updates.volume !== undefined) {
      sanitized.volume = Math.max(0, Math.min(100, Math.round(updates.volume)));
    }
    await updateDoc(doc(db, 'users', uid, 'deviceState', 'current'), sanitized);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addReminderInDb(
  uid: string,
  input: {
    title: string;
    kind: 'reminder' | 'schedule';
    scheduledTime: string;
    dateStr: string;
    priority: 'normal' | 'high';
  }
): Promise<string> {
  const path = `users/${uid}/reminders`;
  try {
    const ref = await addDoc(collection(db, 'users', uid, 'reminders'), {
      ownerId: uid,
      title: input.title.trim().slice(0, 200) || 'Untitled task',
      kind: input.kind === 'schedule' ? 'schedule' : 'reminder',
      scheduledTime: input.scheduledTime.trim().slice(0, 40) || 'Anytime',
      dateStr: input.dateStr.trim().slice(0, 20) || new Date().toISOString().slice(0, 10),
      priority: input.priority === 'high' ? 'high' : 'normal',
      completed: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleReminderInDb(uid: string, reminderId: string, completed: boolean): Promise<void> {
  const path = `users/${uid}/reminders/${reminderId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'reminders', reminderId), {
      completed,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteReminderInDb(uid: string, reminderId: string): Promise<void> {
  const path = `users/${uid}/reminders/${reminderId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'reminders', reminderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addContactInDb(
  uid: string,
  input: { name: string; phone: string; relation?: string; favorite?: boolean }
): Promise<string> {
  const path = `users/${uid}/contacts`;
  const cleanPhone = input.phone.replace(/[^0-9+\-\s()]/g, '').trim().slice(0, 32);
  if (cleanPhone.length < 3) {
    throw new Error('Please provide a valid phone number.');
  }
  try {
    const ref = await addDoc(collection(db, 'users', uid, 'contacts'), {
      ownerId: uid,
      name: input.name.trim().slice(0, 100) || 'Contact',
      phone: cleanPhone,
      relation: (input.relation || 'General').trim().slice(0, 60),
      favorite: Boolean(input.favorite),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleContactFavoriteInDb(uid: string, contactId: string, favorite: boolean): Promise<void> {
  const path = `users/${uid}/contacts/${contactId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'contacts', contactId), {
      favorite,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteContactInDb(uid: string, contactId: string): Promise<void> {
  const path = `users/${uid}/contacts/${contactId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'contacts', contactId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addMessageInDb(
  uid: string,
  input: { role: 'user' | 'assistant'; text: string; actionSummary?: string }
): Promise<void> {
  const path = `users/${uid}/messages`;
  try {
    await addDoc(collection(db, 'users', uid, 'messages'), {
      ownerId: uid,
      role: input.role,
      text: input.text.trim().slice(0, 4000) || '...',
      actionSummary: (input.actionSummary || '').trim().slice(0, 300),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteMessageInDb(uid: string, messageId: string): Promise<void> {
  const path = `users/${uid}/messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllMessagesInDb(uid: string): Promise<number> {
  const path = `users/${uid}/messages`;
  let deletedCount = 0;
  try {
    for (let pass = 0; pass < 5; pass++) {
      const q = query(
        collection(db, 'users', uid, 'messages'),
        where('ownerId', '==', uid),
        limit(400)
      );
      const snap = await getDocs(q);
      if (snap.empty) break;
      const batch = writeBatch(db);
      for (const item of snap.docs) {
        batch.delete(item.ref);
      }
      await batch.commit();
      deletedCount += snap.size;
      if (snap.size < 400) break;
    }
    return deletedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
    return deletedCount;
  }
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data() as Partial<UserProfile>;
      const rawLang = data.voiceLang as string | undefined;
      const safeLang: VoiceLang =
        rawLang === 'en-IN' || rawLang === 'en-US' ? rawLang : 'en-US';
      onData({
        ownerId: data.ownerId || uid,
        displayName: data.displayName || 'User',
        voiceLang: safeLang,
        autoSpeak: data.autoSpeak ?? true,
        wakeWordEnabled: data.wakeWordEnabled ?? true,
        wakeWord: data.wakeWord || 'ultron',
        bridgeWebhookUrl: data.bridgeWebhookUrl || '',
      });
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeDeviceState(
  uid: string,
  onData: (state: DeviceState | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/deviceState/current`;
  return onSnapshot(
    doc(db, 'users', uid, 'deviceState', 'current'),
    (snap) => {
      onData(snap.exists() ? (snap.data() as DeviceState) : null);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

function getTimestampMs(data: Record<string, unknown>): number {
  const ts = data.createdAt as { toMillis?: () => number } | undefined;
  return typeof ts?.toMillis === 'function' ? ts.toMillis() : Number.MAX_SAFE_INTEGER;
}

export function subscribeReminders(
  uid: string,
  onData: (items: ReminderItem[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/reminders`;
  const q = query(
    collection(db, 'users', uid, 'reminders'),
    where('ownerId', '==', uid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const sorted = [...snap.docs].sort((a, b) => getTimestampMs(b.data()) - getTimestampMs(a.data()));
      const list = sorted.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ReminderItem, 'id'>),
      }));
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeContacts(
  uid: string,
  onData: (items: ContactItem[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/contacts`;
  const q = query(
    collection(db, 'users', uid, 'contacts'),
    where('ownerId', '==', uid),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const sorted = [...snap.docs].sort((a, b) => getTimestampMs(b.data()) - getTimestampMs(a.data()));
      const list = sorted.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ContactItem, 'id'>),
      }));
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeMessages(
  uid: string,
  onData: (items: ChatMessageRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/messages`;
  const q = query(
    collection(db, 'users', uid, 'messages'),
    where('ownerId', '==', uid),
    limit(80)
  );
  return onSnapshot(
    q,
    (snap) => {
      const sorted = [...snap.docs]
        .filter((d) => {
          const r = d.data()?.role;
          return r === 'user' || r === 'assistant';
        })
        .sort((a, b) => getTimestampMs(a.data()) - getTimestampMs(b.data()));
      const list = sorted.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ChatMessageRecord, 'id'>),
      }));
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}
