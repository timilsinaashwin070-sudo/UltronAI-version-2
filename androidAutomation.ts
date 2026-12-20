import type { ContactItem, DeviceState, ReminderItem } from './firebase';
import { formatTimerWords } from './timers';
import { captureWebScreenFrame, isWebDisplayCaptureSupported } from './screenReader';

export interface ProposedAction {
  id: string;
  tool: string;
  args: Record<string, unknown>;
}

export interface AccessibilityActionPayload {
  action: string;
  params: Record<string, unknown>;
  intentUri?: string;
  fallbackUrl?: string;
  timestamp: string;
}

export type AppLaunchStatus =
  | 'bridged'
  | 'native_intent'
  | 'web_fallback'
  | 'blocked'
  | 'unknown_app';

export interface ExecutedIntentCard {
  id: string;
  title: string;
  detail: string;
  category: 'call' | 'message' | 'app' | 'setting' | 'schedule' | 'contact' | 'accessibility' | 'timer' | 'weather';
  intentUri?: string;
  fallbackUrl?: string;
  actionButtonLabel?: string;
  actionKind?:
    | 'grant_flashlight'
    | 'open_full_mode'
    | 'import_contacts'
    | 'open_accessibility_settings'
    | 'open_write_settings'
    | 'open_dnd_settings';
  accessibilityPayload: AccessibilityActionPayload;
  bridgeDispatched: boolean;
  autoLaunched: boolean;
  launchStatus?: AppLaunchStatus;
  appLabel?: string;
  searchQuery?: string;
  resolvedTitle?: string;
  resolvedVideoId?: string;
}

export interface AndroidAppDefinition {
  key: string;
  label: string;
  packageName: string;
  webUrl: string;
  aliases?: string[];
  isCustom?: boolean;
  fallbackSearchUrl?: (query: string) => string;
  intentUri: (query?: string, autoPlay?: boolean) => string;
}

export interface CustomAndroidApp {
  key: string;
  label: string;
  packageName: string;
  webUrl?: string;
}

const CUSTOM_APPS_STORAGE_KEY = 'jarvis_custom_android_apps_v1';

function buildHttpsPackageIntent(webUrl: string, packageName: string): string {
  try {
    const parsed = new URL(webUrl);
    const hostPath = `${parsed.host}${parsed.pathname}${parsed.search}`;
    return `intent://${hostPath}#Intent;package=${packageName};scheme=https;S.browser_fallback_url=${encodeURIComponent(webUrl)};end`;
  } catch {
    return `intent:#Intent;package=${packageName};action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;end`;
  }
}

export const ANDROID_APPS: AndroidAppDefinition[] = [
  {
    key: 'whatsapp',
    label: 'WhatsApp',
    packageName: 'com.whatsapp',
    webUrl: 'https://wa.me/',
    aliases: ['whats app', 'wa'],
    intentUri: () =>
      'intent://send#Intent;package=com.whatsapp;scheme=whatsapp;S.browser_fallback_url=https%3A%2F%2Fwa.me%2F;end',
  },
  {
    key: 'whatsapp_business',
    label: 'WhatsApp Business',
    packageName: 'com.whatsapp.w4b',
    webUrl: 'https://wa.me/',
    aliases: ['whatsapp business', 'wa business'],
    intentUri: () =>
      buildHttpsPackageIntent('https://wa.me/', 'com.whatsapp.w4b'),
  },
  {
    key: 'youtube',
    label: 'YouTube',
    packageName: 'com.google.android.youtube',
    webUrl: 'https://www.youtube.com/',
    aliases: ['you tube', 'yt'],
    fallbackSearchUrl: (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
    intentUri: (q) => {
      const target = q
        ? `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
        : 'https://www.youtube.com/';
      return buildHttpsPackageIntent(target, 'com.google.android.youtube');
    },
  },
  {
    key: 'yt_music',
    label: 'YouTube Music',
    packageName: 'com.google.android.apps.youtube.music',
    webUrl: 'https://music.youtube.com/',
    aliases: ['youtube music', 'yt music'],
    fallbackSearchUrl: (q) => `https://music.youtube.com/search?q=${encodeURIComponent(q)}`,
    intentUri: (q) => {
      const target = q
        ? `https://music.youtube.com/search?q=${encodeURIComponent(q)}`
        : 'https://music.youtube.com/';
      return buildHttpsPackageIntent(target, 'com.google.android.apps.youtube.music');
    },
  },
  {
    key: 'instagram',
    label: 'Instagram',
    packageName: 'com.instagram.android',
    webUrl: 'https://www.instagram.com/',
    aliases: ['insta', 'ig'],
    fallbackSearchUrl: (q) =>
      `https://www.instagram.com/${encodeURIComponent(q.trim().replace(/^@/, '').replace(/\s+/g, '').toLowerCase())}/`,
    intentUri: (q, autoPlay) => {
      if (autoPlay && !q) {
        return buildHttpsPackageIntent('https://www.instagram.com/reels/', 'com.instagram.android');
      }
      if (autoPlay && q && !q.trim().startsWith('@')) {
        // Never treat a video/reel search query as an Instagram @handle profile URL (causes 404).
        return buildHttpsPackageIntent('https://www.instagram.com/', 'com.instagram.android');
      }
      const clean = q ? q.trim().replace(/^@/, '').replace(/\s+/g, '').toLowerCase() : '';
      const path = clean ? `/${encodeURIComponent(clean)}/` : '/';
      return buildHttpsPackageIntent(`https://www.instagram.com${path}`, 'com.instagram.android');
    },
  },
  {
    key: 'facebook',
    label: 'Facebook',
    packageName: 'com.facebook.katana',
    webUrl: 'https://www.facebook.com/',
    aliases: ['fb', 'face book'],
    intentUri: () => buildHttpsPackageIntent('https://www.facebook.com/', 'com.facebook.katana'),
  },
  {
    key: 'messenger',
    label: 'Messenger',
    packageName: 'com.facebook.orca',
    webUrl: 'https://www.messenger.com/',
    aliases: ['fb messenger', 'facebook messenger'],
    intentUri: () => buildHttpsPackageIntent('https://www.messenger.com/', 'com.facebook.orca'),
  },
  {
    key: 'telegram',
    label: 'Telegram',
    packageName: 'org.telegram.messenger',
    webUrl: 'https://t.me/',
    aliases: ['tg'],
    intentUri: () => buildHttpsPackageIntent('https://t.me/', 'org.telegram.messenger'),
  },
  {
    key: 'snapchat',
    label: 'Snapchat',
    packageName: 'com.snapchat.android',
    webUrl: 'https://www.snapchat.com/',
    aliases: ['snap'],
    intentUri: () => buildHttpsPackageIntent('https://www.snapchat.com/', 'com.snapchat.android'),
  },
  {
    key: 'twitter',
    label: 'X (Twitter)',
    packageName: 'com.twitter.android',
    webUrl: 'https://x.com/',
    aliases: ['x', 'twitter', 'x app'],
    intentUri: (q) => {
      const target = q ? `https://x.com/search?q=${encodeURIComponent(q)}` : 'https://x.com/';
      return buildHttpsPackageIntent(target, 'com.twitter.android');
    },
  },
  {
    key: 'threads',
    label: 'Threads',
    packageName: 'com.instagram.barcelona',
    webUrl: 'https://www.threads.net/',
    aliases: ['threads app'],
    intentUri: () => buildHttpsPackageIntent('https://www.threads.net/', 'com.instagram.barcelona'),
  },
  {
    key: 'reddit',
    label: 'Reddit',
    packageName: 'com.reddit.frontpage',
    webUrl: 'https://www.reddit.com/',
    intentUri: (q) => {
      const target = q
        ? `https://www.reddit.com/search/?q=${encodeURIComponent(q)}`
        : 'https://www.reddit.com/';
      return buildHttpsPackageIntent(target, 'com.reddit.frontpage');
    },
  },
  {
    key: 'linkedin',
    label: 'LinkedIn',
    packageName: 'com.linkedin.android',
    webUrl: 'https://www.linkedin.com/',
    aliases: ['linked in'],
    intentUri: () => buildHttpsPackageIntent('https://www.linkedin.com/', 'com.linkedin.android'),
  },
  {
    key: 'pinterest',
    label: 'Pinterest',
    packageName: 'com.pinterest',
    webUrl: 'https://www.pinterest.com/',
    intentUri: () => buildHttpsPackageIntent('https://www.pinterest.com/', 'com.pinterest'),
  },
  {
    key: 'discord',
    label: 'Discord',
    packageName: 'com.discord',
    webUrl: 'https://discord.com/app',
    intentUri: () => buildHttpsPackageIntent('https://discord.com/app', 'com.discord'),
  },
  {
    key: 'spotify',
    label: 'Spotify',
    packageName: 'com.spotify.music',
    webUrl: 'https://open.spotify.com/',
    fallbackSearchUrl: (q) => `https://open.spotify.com/search/${encodeURIComponent(q)}`,
    intentUri: (q) => {
      if (q) {
        const webSearch = `https://open.spotify.com/search/${encodeURIComponent(q)}`;
        return `intent://search/${encodeURIComponent(q)}#Intent;scheme=spotify;package=com.spotify.music;S.browser_fallback_url=${encodeURIComponent(webSearch)};end`;
      }
      return buildHttpsPackageIntent('https://open.spotify.com/', 'com.spotify.music');
    },
  },
  {
    key: 'apple_music',
    label: 'Apple Music',
    packageName: 'com.apple.android.music',
    webUrl: 'https://music.apple.com/',
    aliases: ['apple music'],
    fallbackSearchUrl: (q) => `https://music.apple.com/search?term=${encodeURIComponent(q)}`,
    intentUri: (q) => {
      const webSearch = q ? `https://music.apple.com/search?term=${encodeURIComponent(q)}` : 'https://music.apple.com/';
      return buildHttpsPackageIntent(webSearch, 'com.apple.android.music');
    },
  },
  {
    key: 'jiosaavn',
    label: 'JioSaavn',
    packageName: 'com.jio.media.jiobeats',
    webUrl: 'https://www.jiosaavn.com/',
    aliases: ['saavn', 'jiosaavn', 'jio saavn'],
    fallbackSearchUrl: (q) => `https://www.jiosaavn.com/search/${encodeURIComponent(q)}`,
    intentUri: (q) => {
      const webSearch = q ? `https://www.jiosaavn.com/search/${encodeURIComponent(q)}` : 'https://www.jiosaavn.com/';
      return buildHttpsPackageIntent(webSearch, 'com.jio.media.jiobeats');
    },
  },
  {
    key: 'soundcloud',
    label: 'SoundCloud',
    packageName: 'com.soundcloud.android',
    webUrl: 'https://soundcloud.com/',
    aliases: ['sound cloud'],
    fallbackSearchUrl: (q) => `https://soundcloud.com/search?q=${encodeURIComponent(q)}`,
    intentUri: (q) => {
      const webSearch = q ? `https://soundcloud.com/search?q=${encodeURIComponent(q)}` : 'https://soundcloud.com/';
      return buildHttpsPackageIntent(webSearch, 'com.soundcloud.android');
    },
  },
  {
    key: 'wynk',
    label: 'Wynk Music',
    packageName: 'com.bsbportal.music',
    webUrl: 'https://wynk.in/music',
    aliases: ['wynk', 'wynk music'],
    fallbackSearchUrl: (q) => `https://wynk.in/music/search/${encodeURIComponent(q)}`,
    intentUri: (q) => {
      const webSearch = q ? `https://wynk.in/music/search/${encodeURIComponent(q)}` : 'https://wynk.in/music';
      return buildHttpsPackageIntent(webSearch, 'com.bsbportal.music');
    },
  },
  {
    key: 'gaana',
    label: 'Gaana',
    packageName: 'com.gaana',
    webUrl: 'https://gaana.com/',
    aliases: ['gaana music'],
    fallbackSearchUrl: (q) => `https://gaana.com/search/${encodeURIComponent(q)}`,
    intentUri: (q) => {
      const webSearch = q ? `https://gaana.com/search/${encodeURIComponent(q)}` : 'https://gaana.com/';
      return buildHttpsPackageIntent(webSearch, 'com.gaana');
    },
  },
  {
    key: 'tiktok',
    label: 'TikTok',
    packageName: 'com.zhiliaoapp.musically',
    webUrl: 'https://www.tiktok.com/',
    aliases: ['tik tok'],
    fallbackSearchUrl: (q) => `https://www.tiktok.com/search?q=${encodeURIComponent(q)}`,
    intentUri: (q) => {
      const webSearch = q ? `https://www.tiktok.com/search?q=${encodeURIComponent(q)}` : 'https://www.tiktok.com/';
      return buildHttpsPackageIntent(webSearch, 'com.zhiliaoapp.musically');
    },
  },
  {
    key: 'vlc',
    label: 'VLC',
    packageName: 'org.videolan.vlc',
    webUrl: '',
    aliases: ['vlc player', 'vlc media player'],
    intentUri: () =>
      'intent:#Intent;package=org.videolan.vlc;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;end',
  },
  {
    key: 'netflix',
    label: 'Netflix',
    packageName: 'com.netflix.mediaclient',
    webUrl: 'https://www.netflix.com/',
    fallbackSearchUrl: (q) => `https://www.netflix.com/search?q=${encodeURIComponent(q)}`,
    intentUri: (q) => {
      const target = q
        ? `https://www.netflix.com/search?q=${encodeURIComponent(q)}`
        : 'https://www.netflix.com/';
      return buildHttpsPackageIntent(target, 'com.netflix.mediaclient');
    },
  },
  {
    key: 'prime_video',
    label: 'Prime Video',
    packageName: 'com.amazon.avod.thirdpartyclient',
    webUrl: 'https://www.primevideo.com/',
    aliases: ['amazon prime', 'prime video', 'prime'],
    intentUri: () =>
      buildHttpsPackageIntent('https://www.primevideo.com/', 'com.amazon.avod.thirdpartyclient'),
  },
  {
    key: 'hotstar',
    label: 'JioHotstar',
    packageName: 'in.startv.hotstar',
    webUrl: 'https://www.hotstar.com/',
    aliases: ['hotstar', 'jiohotstar', 'disney hotstar'],
    intentUri: () => buildHttpsPackageIntent('https://www.hotstar.com/', 'in.startv.hotstar'),
  },
  {
    key: 'maps',
    label: 'Google Maps',
    packageName: 'com.google.android.apps.maps',
    webUrl: 'https://maps.google.com/',
    aliases: ['maps', 'google maps', 'google map', 'map', 'gmaps'],
    fallbackSearchUrl: (q) => buildGoogleMapsUrlFromQuery(q),
    intentUri: (q) =>
      q
        ? buildHttpsPackageIntent(buildGoogleMapsUrlFromQuery(q), 'com.google.android.apps.maps')
        : buildHttpsPackageIntent('https://maps.google.com/', 'com.google.android.apps.maps'),
  },
  {
    key: 'gmail',
    label: 'Gmail',
    packageName: 'com.google.android.gm',
    webUrl: 'https://mail.google.com/',
    aliases: ['email', 'mail'],
    intentUri: () => buildHttpsPackageIntent('https://mail.google.com/', 'com.google.android.gm'),
  },
  {
    key: 'chrome',
    label: 'Chrome',
    packageName: 'com.android.chrome',
    webUrl: 'https://www.google.com/',
    aliases: ['google chrome', 'browser', 'google'],
    fallbackSearchUrl: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
    intentUri: (q) =>
      q
        ? `https://www.google.com/search?q=${encodeURIComponent(q)}`
        : buildHttpsPackageIntent('https://www.google.com/', 'com.android.chrome'),
  },
  {
    key: 'photos',
    label: 'Google Photos',
    packageName: 'com.google.android.apps.photos',
    webUrl: 'https://photos.google.com/',
    aliases: ['photos', 'google photos', 'gallery'],
    intentUri: () =>
      buildHttpsPackageIntent('https://photos.google.com/', 'com.google.android.apps.photos'),
  },
  {
    key: 'drive',
    label: 'Google Drive',
    packageName: 'com.google.android.apps.docs',
    webUrl: 'https://drive.google.com/',
    aliases: ['drive', 'google drive'],
    intentUri: () =>
      buildHttpsPackageIntent('https://drive.google.com/', 'com.google.android.apps.docs'),
  },
  {
    key: 'calendar',
    label: 'Calendar',
    packageName: 'com.google.android.calendar',
    webUrl: 'https://calendar.google.com/',
    aliases: ['google calendar'],
    intentUri: () =>
      buildHttpsPackageIntent('https://calendar.google.com/', 'com.google.android.calendar'),
  },
  {
    key: 'keep',
    label: 'Google Keep',
    packageName: 'com.google.android.keep',
    webUrl: 'https://keep.google.com/',
    aliases: ['keep', 'notes', 'google keep'],
    intentUri: () => buildHttpsPackageIntent('https://keep.google.com/', 'com.google.android.keep'),
  },
  {
    key: 'meet',
    label: 'Google Meet',
    packageName: 'com.google.android.apps.meetings',
    webUrl: 'https://meet.google.com/',
    aliases: ['meet', 'google meet'],
    intentUri: () =>
      buildHttpsPackageIntent('https://meet.google.com/', 'com.google.android.apps.meetings'),
  },
  {
    key: 'translate',
    label: 'Google Translate',
    packageName: 'com.google.android.apps.translate',
    webUrl: 'https://translate.google.com/',
    aliases: ['translate', 'google translate'],
    intentUri: (q) => {
      const target = q
        ? `https://translate.google.com/?text=${encodeURIComponent(q)}`
        : 'https://translate.google.com/';
      return buildHttpsPackageIntent(target, 'com.google.android.apps.translate');
    },
  },
  {
    key: 'play_store',
    label: 'Play Store',
    packageName: 'com.android.vending',
    webUrl: 'https://play.google.com/store/apps',
    aliases: ['play store', 'playstore', 'google play'],
    intentUri: (q) => {
      const target = q
        ? `https://play.google.com/store/search?q=${encodeURIComponent(q)}&c=apps`
        : 'https://play.google.com/store/apps';
      return buildHttpsPackageIntent(target, 'com.android.vending');
    },
  },
  {
    key: 'chatgpt',
    label: 'ChatGPT',
    packageName: 'com.openai.chatgpt',
    webUrl: 'https://chatgpt.com/',
    aliases: ['chat gpt'],
    intentUri: () => buildHttpsPackageIntent('https://chatgpt.com/', 'com.openai.chatgpt'),
  },
  {
    key: 'amazon',
    label: 'Amazon',
    packageName: 'in.amazon.mShop.android.shopping',
    webUrl: 'https://www.amazon.in/',
    aliases: ['amazon shopping'],
    intentUri: (q) => {
      const target = q
        ? `https://www.amazon.in/s?k=${encodeURIComponent(q)}`
        : 'https://www.amazon.in/';
      return buildHttpsPackageIntent(target, 'in.amazon.mShop.android.shopping');
    },
  },
  {
    key: 'flipkart',
    label: 'Flipkart',
    packageName: 'com.flipkart.android',
    webUrl: 'https://www.flipkart.com/',
    intentUri: (q) => {
      const target = q
        ? `https://www.flipkart.com/search?q=${encodeURIComponent(q)}`
        : 'https://www.flipkart.com/';
      return buildHttpsPackageIntent(target, 'com.flipkart.android');
    },
  },
  {
    key: 'myntra',
    label: 'Myntra',
    packageName: 'com.myntra.android',
    webUrl: 'https://www.myntra.com/',
    intentUri: () => buildHttpsPackageIntent('https://www.myntra.com/', 'com.myntra.android'),
  },
  {
    key: 'zomato',
    label: 'Zomato',
    packageName: 'com.application.zomato',
    webUrl: 'https://www.zomato.com/',
    intentUri: () => buildHttpsPackageIntent('https://www.zomato.com/', 'com.application.zomato'),
  },
  {
    key: 'swiggy',
    label: 'Swiggy',
    packageName: 'in.swiggy.android',
    webUrl: 'https://www.swiggy.com/',
    intentUri: () => buildHttpsPackageIntent('https://www.swiggy.com/', 'in.swiggy.android'),
  },
  {
    key: 'uber',
    label: 'Uber',
    packageName: 'com.ubercab',
    webUrl: 'https://m.uber.com/',
    intentUri: () => buildHttpsPackageIntent('https://m.uber.com/', 'com.ubercab'),
  },
  {
    key: 'ola',
    label: 'Ola',
    packageName: 'com.olacabs.customer',
    webUrl: 'https://book.olacabs.com/',
    aliases: ['ola cabs'],
    intentUri: () => buildHttpsPackageIntent('https://book.olacabs.com/', 'com.olacabs.customer'),
  },
  {
    key: 'gpay',
    label: 'Google Pay',
    packageName: 'com.google.android.apps.nbu.paisa.user',
    webUrl: 'https://pay.google.com/',
    aliases: ['gpay', 'g pay', 'google pay', 'tez'],
    intentUri: () =>
      'intent://upi/#Intent;package=com.google.android.apps.nbu.paisa.user;scheme=tez;S.browser_fallback_url=https%3A%2F%2Fpay.google.com%2F;end',
  },
  {
    key: 'phonepe',
    label: 'PhonePe',
    packageName: 'com.phonepe.app',
    webUrl: 'https://www.phonepe.com/',
    aliases: ['phone pe'],
    intentUri: () =>
      'intent://#Intent;package=com.phonepe.app;scheme=phonepe;S.browser_fallback_url=https%3A%2F%2Fwww.phonepe.com%2F;end',
  },
  {
    key: 'paytm',
    label: 'Paytm',
    packageName: 'net.one97.paytm',
    webUrl: 'https://paytm.com/',
    intentUri: () =>
      'intent://#Intent;package=net.one97.paytm;scheme=paytmmp;S.browser_fallback_url=https%3A%2F%2Fpaytm.com%2F;end',
  },
  {
    key: 'truecaller',
    label: 'Truecaller',
    packageName: 'com.truecaller',
    webUrl: 'https://www.truecaller.com/',
    intentUri: () => buildHttpsPackageIntent('https://www.truecaller.com/', 'com.truecaller'),
  },
  {
    key: 'zoom',
    label: 'Zoom',
    packageName: 'us.zoom.videomeetings',
    webUrl: 'https://zoom.us/',
    intentUri: () => buildHttpsPackageIntent('https://zoom.us/', 'us.zoom.videomeetings'),
  },
  {
    key: 'canva',
    label: 'Canva',
    packageName: 'com.canva.editor',
    webUrl: 'https://www.canva.com/',
    intentUri: () => buildHttpsPackageIntent('https://www.canva.com/', 'com.canva.editor'),
  },
  {
    key: 'notion',
    label: 'Notion',
    packageName: 'notion.id',
    webUrl: 'https://www.notion.so/',
    intentUri: () => buildHttpsPackageIntent('https://www.notion.so/', 'notion.id'),
  },
  {
    key: 'messages',
    label: 'Messages',
    packageName: 'com.google.android.apps.messaging',
    webUrl: 'sms:',
    aliases: ['sms', 'messaging', 'text messages'],
    intentUri: () => 'sms:',
  },
  {
    key: 'phone',
    label: 'Phone',
    packageName: 'com.google.android.dialer',
    webUrl: 'tel:',
    aliases: ['dialer', 'phone app'],
    intentUri: () => 'tel:',
  },
  {
    key: 'contacts',
    label: 'Contacts',
    packageName: 'com.google.android.contacts',
    webUrl: 'https://contacts.google.com/',
    aliases: ['phonebook'],
    intentUri: () =>
      buildHttpsPackageIntent('https://contacts.google.com/', 'com.google.android.contacts'),
  },
  {
    key: 'camera',
    label: 'Camera',
    packageName: 'com.android.camera',
    webUrl: '',
    aliases: ['cam'],
    intentUri: () => 'intent:#Intent;action=android.media.action.STILL_IMAGE_CAMERA;end',
  },
  {
    key: 'clock',
    label: 'Clock & Alarms',
    packageName: 'com.google.android.deskclock',
    webUrl: '',
    aliases: ['clock', 'alarms', 'alarm app'],
    intentUri: () => 'intent:#Intent;action=android.intent.action.SHOW_ALARMS;end',
  },
  {
    key: 'calculator',
    label: 'Calculator',
    packageName: 'com.google.android.calculator',
    webUrl: '',
    aliases: ['calc'],
    intentUri: () => 'intent:#Intent;category=android.intent.category.APP_CALCULATOR;end',
  },
  {
    key: 'settings',
    label: 'Settings',
    packageName: 'com.android.settings',
    webUrl: '',
    aliases: ['device settings', 'phone settings'],
    intentUri: () => 'intent:#Intent;action=android.settings.SETTINGS;end',
  },
  {
    key: 'files',
    label: 'Files',
    packageName: 'com.google.android.apps.nbu.files',
    webUrl: '',
    aliases: ['file manager', 'files by google', 'my files'],
    intentUri: () =>
      'intent:#Intent;package=com.google.android.apps.nbu.files;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;end',
  },
];

export function loadCustomApps(): CustomAndroidApp[] {
  try {
    const raw = localStorage.getItem(CUSTOM_APPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (a): a is CustomAndroidApp =>
        Boolean(a && typeof a.key === 'string' && typeof a.label === 'string' && typeof a.packageName === 'string')
    );
  } catch {
    return [];
  }
}

export function saveCustomApps(apps: CustomAndroidApp[]): void {
  try {
    localStorage.setItem(CUSTOM_APPS_STORAGE_KEY, JSON.stringify(apps.slice(0, 40)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getAllAndroidApps(): AndroidAppDefinition[] {
  const custom = loadCustomApps().map<AndroidAppDefinition>((c) => ({
    key: c.key,
    label: c.label,
    packageName: c.packageName,
    webUrl: c.webUrl || `https://play.google.com/store/apps/details?id=${encodeURIComponent(c.packageName)}`,
    isCustom: true,
    intentUri: () => {
      const fallback = c.webUrl || `https://play.google.com/store/apps/details?id=${encodeURIComponent(c.packageName)}`;
      return `intent://#Intent;package=${c.packageName};action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;S.browser_fallback_url=${encodeURIComponent(fallback)};end`;
    },
  }));
  return [...custom, ...ANDROID_APPS];
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesTerm(haystackLower: string, term: string): boolean {
  const clean = term.trim().toLowerCase();
  if (!clean) return false;
  const rx = new RegExp(`(^|\\b)${escapeRegExp(clean)}(\\b|$)`, 'i');
  return rx.test(haystackLower);
}

export function findAndroidApp(input: string): AndroidAppDefinition | undefined {
  const lower = input.trim().toLowerCase();
  if (!lower) return undefined;
  const all = getAllAndroidApps();

  // Exact key or label first
  const exact = all.find(
    (a) =>
      a.key === lower ||
      a.label.toLowerCase() === lower ||
      (a.aliases || []).some((al) => al.toLowerCase() === lower)
  );
  if (exact) return exact;

  // Word-boundary match (prefer longer terms first so "youtube music" beats "youtube")
  const candidates: Array<{ app: AndroidAppDefinition; len: number }> = [];
  for (const app of all) {
    const terms = [app.label, app.key.replace(/_/g, ' '), ...(app.aliases || [])];
    for (const term of terms) {
      if (matchesTerm(lower, term)) {
        candidates.push({ app, len: term.length });
      }
    }
  }
  candidates.sort((a, b) => b.len - a.len);
  return candidates[0]?.app;
}

export const SYSTEM_SETTINGS_INTENTS: Record<string, { label: string; action: string }> = {
  main: { label: 'Android Settings', action: 'android.settings.SETTINGS' },
  wifi: { label: 'Wi-Fi Settings', action: 'android.settings.WIFI_SETTINGS' },
  bluetooth: { label: 'Bluetooth Settings', action: 'android.settings.BLUETOOTH_SETTINGS' },
  sound: { label: 'Sound & Volume', action: 'android.settings.SOUND_SETTINGS' },
  display: { label: 'Display & Brightness', action: 'android.settings.DISPLAY_SETTINGS' },
  battery: { label: 'Battery Settings', action: 'android.settings.BATTERY_SAVER_SETTINGS' },
  accessibility: { label: 'Accessibility Settings', action: 'android.settings.ACCESSIBILITY_SETTINGS' },
};

export function isAndroidBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as unknown as { userAgentData?: { mobile?: boolean } };
  if (/android/i.test(navigator.userAgent)) return true;
  return Boolean(nav.userAgentData?.mobile && /linux/i.test(navigator.userAgent));
}

let activeTorchStream: MediaStream | null = null;
let activeTorchVideo: HTMLVideoElement | null = null;

function attachTorchVideoSink(stream: MediaStream): void {
  if (typeof document === 'undefined') return;
  try {
    if (!activeTorchVideo) {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      video.setAttribute('aria-hidden', 'true');
      video.style.position = 'fixed';
      video.style.width = '1px';
      video.style.height = '1px';
      video.style.opacity = '0';
      video.style.pointerEvents = 'none';
      video.style.bottom = '0';
      video.style.right = '0';
      document.body.appendChild(video);
      activeTorchVideo = video;
    }
    activeTorchVideo.srcObject = stream;
    activeTorchVideo.play().catch(() => {});
  } catch {
    // Ignore hidden video sink issues
  }
}

function cleanupTorchStream(): void {
  if (activeTorchStream) {
    activeTorchStream.getTracks().forEach((t) => {
      try {
        t.applyConstraints({ advanced: [{ torch: false } as MediaTrackConstraintSet] });
      } catch {
        // ignore
      }
      t.stop();
    });
    activeTorchStream = null;
  }
  if (activeTorchVideo) {
    try {
      activeTorchVideo.srcObject = null;
      activeTorchVideo.remove();
    } catch {
      // ignore
    }
    activeTorchVideo = null;
  }
}

export async function getCameraPermissionStatus(): Promise<'granted' | 'prompt' | 'denied' | 'unknown'> {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return 'unknown';
    const status = await navigator.permissions.query({ name: 'camera' as PermissionName });
    return status.state;
  } catch {
    return 'unknown';
  }
}

export async function requestCameraPermissionOnly(): Promise<TorchToggleResult> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {
      ok: false,
      reason: 'unsupported',
      error: 'Camera API is not supported in this browser.',
    };
  }
  const permBefore = await getCameraPermissionStatus();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    stream.getTracks().forEach((t) => t.stop());
    return { ok: true };
  } catch (err) {
    const raw = (err instanceof Error ? `${err.name} ${err.message}` : String(err)).toLowerCase();
    const inIframe = typeof window !== 'undefined' && window.self !== window.top;
    const permNow = await getCameraPermissionStatus();
    const deniedOrNotAllowed =
      raw.includes('denied') ||
      raw.includes('notallowed') ||
      raw.includes('permission') ||
      raw.includes('dismissed');

    if (inIframe && deniedOrNotAllowed && (permBefore === 'prompt' || permNow === 'prompt')) {
      return {
        ok: false,
        reason: 'iframe_blocked',
        error: 'Preview frame blocks Chrome’s Camera permission popup. Tap Open Full Mode, then tap Allow Camera.',
      };
    }
    if (permNow === 'denied') {
      return {
        ok: false,
        reason: 'permission_denied',
        error: 'Camera permission is blocked in Chrome settings. Tap the lock/settings icon in Chrome’s address bar and allow Camera.',
      };
    }
    return {
      ok: false,
      reason: 'permission_needed',
      error: 'Please allow Camera permission when prompted so Ultron can control the flash.',
    };
  }
}

export function trySyncFlashlightIntent(command: string): boolean | null {
  const lower = command.trim().toLowerCase();
  if (!lower) return null;
  const hasFlashWord =
    /\b(flash\s*light|flash|torch)\b/i.test(lower) ||
    lower.includes('फ्ल्यासलाइट') ||
    lower.includes('टर्च') ||
    lower.includes('बत्ती');
  if (!hasFlashWord) return null;
  if (
    /\b(off|band|bujha|disable|close|stop|nibhau|balna banda)\b/i.test(lower) ||
    lower.includes('निभाउ') ||
    lower.includes('बन्द') ||
    lower.includes('अफ')
  ) {
    return false;
  }
  if (
    /\b(on|chalu|jalao|jala|enable|start|open|turn|bala|bal)\b/i.test(lower) ||
    lower.includes('बाल') ||
    lower.includes('खोल') ||
    lower.includes('अन')
  ) {
    return true;
  }
  return null;
}

export function findBestContact(queryOrCommand: string, contacts: ContactItem[]): ContactItem | undefined {
  if (!contacts.length) return undefined;
  const cleaned = queryOrCommand
    .toLowerCase()
    .replace(/\b(call|dial|phone|ring|please|plz|karo|lagao|mila|ko|to|my|from|contact|contacts|number|on|whatsapp|sms|message|send|bhejo)\b/gi, ' ')
    .replace(/[^a-z0-9\s+]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const fullLower = queryOrCommand.toLowerCase().trim();
  const queryTokens = cleaned.split(' ').filter((t) => t.length >= 2);

  let best: ContactItem | undefined;
  let bestScore = 0;

  for (const contact of contacts) {
    const cName = contact.name.trim().toLowerCase();
    const cRelation = (contact.relation || '').trim().toLowerCase();
    if (!cName) continue;
    let score = 0;

    if (cleaned && cName === cleaned) {
      score = 100;
    } else if (fullLower.includes(cName) && cName.length >= 2) {
      score = 92;
    } else if (cleaned && (cName.includes(cleaned) || cleaned.includes(cName))) {
      score = 80;
    } else {
      const nameTokens = cName.split(/\s+/).filter((t) => t.length >= 2);
      const tokenMatch = queryTokens.some((qt) =>
        nameTokens.some((nt) => nt === qt || (qt.length >= 3 && nt.startsWith(qt)))
      );
      if (tokenMatch) {
        score = 75;
      } else if (
        cRelation &&
        (cleaned === cRelation ||
          queryTokens.some((qt) => qt === cRelation || (qt.length >= 3 && cRelation.startsWith(qt))))
      ) {
        score = 60;
      }
    }

    if (score > 0 && contact.favorite) {
      score += 5;
    }
    if (score > bestScore) {
      bestScore = score;
      best = contact;
    }
  }

  return best;
}

export function isContactPickerSupported(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const nav = navigator as unknown as { contacts?: { select?: unknown } };
  return Boolean(nav.contacts && typeof nav.contacts.select === 'function' && 'ContactsManager' in window);
}

export interface ImportContactsResult {
  ok: boolean;
  importedCount: number;
  totalSelected: number;
  needsFullMode?: boolean;
  error?: string;
}

export async function importDeviceContacts(
  existingContacts: ContactItem[],
  onAddContact: (input: { name: string; phone: string; relation?: string }) => Promise<string>
): Promise<ImportContactsResult> {
  const inIframe = typeof window !== 'undefined' && window.self !== window.top;
  const nav = navigator as unknown as {
    contacts?: {
      select: (
        props: string[],
        options?: { multiple?: boolean }
      ) => Promise<Array<{ name?: string[]; tel?: string[] }>>;
    };
  };

  if (!nav.contacts || typeof nav.contacts.select !== 'function') {
    return {
      ok: false,
      importedCount: 0,
      totalSelected: 0,
      needsFullMode: inIframe,
      error: inIframe
        ? 'Phone Contact Picker requires Full Mode on Android Chrome. Tap Open Full Mode to import your phone contacts.'
        : 'Phone Contact Picker is supported in Chrome on Android. Use Add Contact to save numbers on this browser.',
    };
  }

  try {
    const picked = await nav.contacts.select(['name', 'tel'], { multiple: true });
    if (!Array.isArray(picked) || picked.length === 0) {
      return { ok: true, importedCount: 0, totalSelected: 0 };
    }

    const existingPhones = new Set(
      existingContacts.map((c) => c.phone.replace(/[^\d]/g, '').slice(-10)).filter(Boolean)
    );
    let importedCount = 0;

    for (const item of picked) {
      const rawName = (item.name?.[0] || '').trim().slice(0, 100);
      const rawTel = (item.tel?.[0] || '').replace(/[^0-9+\-\s()]/g, '').trim().slice(0, 32);
      if (!rawName || rawTel.replace(/[^\d]/g, '').length < 3) continue;

      const tail = rawTel.replace(/[^\d]/g, '').slice(-10);
      if (tail && existingPhones.has(tail)) continue;
      if (tail) existingPhones.add(tail);

      await onAddContact({ name: rawName, phone: rawTel, relation: 'Phone Contact' });
      importedCount += 1;
    }

    return { ok: true, importedCount, totalSelected: picked.length };
  } catch (err) {
    const msg = (err instanceof Error ? `${err.name} ${err.message}` : String(err)).toLowerCase();
    const iframeDenied =
      inIframe && (msg.includes('top') || msg.includes('frame') || msg.includes('security') || msg.includes('invalidstate'));
    return {
      ok: false,
      importedCount: 0,
      totalSelected: 0,
      needsFullMode: iframeDenied,
      error: iframeDenied
        ? 'Android Chrome blocks importing phone contacts inside the preview frame. Tap Open Full Mode, then tap Import Phone Contacts.'
        : 'Could not import phone contacts. Ensure you are using Chrome on Android and grant permission when asked.',
    };
  }
}

export interface TriggerUriResult {
  opened: boolean;
  via: 'native_intent' | 'web_fallback' | 'blocked';
}

interface UltronNativeBridge {
  setTorch?: (enabled: boolean) => boolean;
  callNumber?: (phone: string) => boolean;
  openAppPackage?: (pkg: string) => boolean;
  openYouTubeVideo?: (videoId: string, fallbackQuery: string) => boolean;
  playMediaInApp?: (pkg: string, query: string, autoPlay: boolean) => boolean;
  automateInApp?: (pkg: string, query: string, targetAction: string) => boolean;
  isAccessibilityEnabled?: () => boolean;
  openAccessibilitySettings?: () => boolean;
  openOverlaySettings?: () => void;
  setWakeWord?: (word: string) => void;
  scheduleNativeTimer?: (timerId: string, durationSeconds: number, label: string) => boolean;
  cancelNativeTimer?: (timerId: string) => boolean;
  cancelAllNativeTimers?: () => boolean;
  playTimerRingtone?: (label: string) => boolean;
  stopTimerAlarm?: () => boolean;
  takeSystemScreenshot?: () => boolean;
  performMediaGesture?: (gesture: string) => boolean;
  openMapsDirections?: (origin: string, destination: string) => boolean;
  hasLocationPermission?: () => boolean;
  requestLocationPermission?: () => boolean;
  openLocationSettings?: () => boolean;
  getCurrentLocationJson?: () => string;
  getVolume?: () => number;
  setVolume?: (percent: number) => boolean;
  adjustVolume?: (deltaPercent: number) => number;
  getBrightness?: () => number;
  setBrightness?: (percent: number) => boolean;
  canWriteSystemSettings?: () => boolean;
  openWriteSettingsPermission?: () => boolean;
  setSystemSettingReal?: (setting: string, enabled: boolean, level: number, mode: string) => string;
  getRealDeviceStateJson?: () => string;
  openSystemSettingsAction?: (action: string) => boolean;
  openDndPolicySettings?: () => boolean;
  hasDndAccess?: () => boolean;
  setKeepScreenOn?: (enabled: boolean) => boolean;
  setStreamVolume?: (stream: string, percent: number) => boolean;
  setRingerMode?: (mode: string) => string;
}

export interface UriMediaMeta {
  packageName?: string;
  query?: string;
  autoPlay?: boolean;
  targetAction?: string;
  videoId?: string;
  origin?: string;
  destination?: string;
}

function getUltronNative(): UltronNativeBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { UltronNative?: UltronNativeBridge }).UltronNative;
}

export function isNativeAccessibilityActive(): boolean | null {
  const native = getUltronNative();
  if (!native || typeof native.isAccessibilityEnabled !== 'function') return null;
  try {
    return Boolean(native.isAccessibilityEnabled());
  } catch {
    return null;
  }
}

export function openNativeAccessibilitySettings(): boolean {
  const native = getUltronNative();
  if (native?.openAccessibilitySettings) {
    return Boolean(native.openAccessibilitySettings());
  }
  return false;
}

export function isNativeScreenshotBridgeAvailable(): boolean {
  const native = getUltronNative();
  return Boolean(native && typeof native.takeSystemScreenshot === 'function');
}

export function takeNativeSystemScreenshot(): boolean | null {
  const native = getUltronNative();
  if (!native || typeof native.takeSystemScreenshot !== 'function') return null;
  try {
    return Boolean(native.takeSystemScreenshot());
  } catch {
    return false;
  }
}

export function isNativeMediaGestureBridgeAvailable(): boolean {
  const native = getUltronNative();
  return Boolean(native && typeof native.performMediaGesture === 'function');
}

export function performNativeMediaGesture(gesture: string): boolean | null {
  const native = getUltronNative();
  if (!native || typeof native.performMediaGesture !== 'function') return null;
  try {
    return Boolean(native.performMediaGesture(gesture));
  } catch {
    return false;
  }
}

export function getNativeVolume(): number | null {
  const native = getUltronNative();
  if (!native || typeof native.getVolume !== 'function') return null;
  try {
    const val = Number(native.getVolume());
    return Number.isFinite(val) && val >= 0 ? val : null;
  } catch {
    return null;
  }
}

export function setNativeVolume(level: number): boolean | null {
  const native = getUltronNative();
  if (!native || typeof native.setVolume !== 'function') return null;
  try {
    return Boolean(native.setVolume(Math.max(0, Math.min(100, Math.round(level)))));
  } catch {
    return false;
  }
}

export function getNativeBrightness(): number | null {
  const native = getUltronNative();
  if (!native || typeof native.getBrightness !== 'function') return null;
  try {
    const val = Number(native.getBrightness());
    return Number.isFinite(val) && val >= 0 ? val : null;
  } catch {
    return null;
  }
}

export function setNativeBrightness(level: number): boolean | null {
  const native = getUltronNative();
  if (!native || typeof native.setBrightness !== 'function') return null;
  try {
    return Boolean(native.setBrightness(Math.max(1, Math.min(100, Math.round(level)))));
  } catch {
    return false;
  }
}

export function canNativeWriteSettings(): boolean | null {
  const native = getUltronNative();
  if (!native || typeof native.canWriteSystemSettings !== 'function') return null;
  try {
    return Boolean(native.canWriteSystemSettings());
  } catch {
    return false;
  }
}

export function openNativeWriteSettings(): boolean {
  const native = getUltronNative();
  if (native?.openWriteSettingsPermission) {
    try {
      return Boolean(native.openWriteSettingsPermission());
    } catch {
      return false;
    }
  }
  return false;
}

export function openNativeDndSettings(): boolean {
  const native = getUltronNative();
  if (native?.openDndPolicySettings) {
    try {
      return Boolean(native.openDndPolicySettings());
    } catch {
      return false;
    }
  }
  return false;
}

export function openNativeSystemSettingsAction(action: string): boolean {
  const native = getUltronNative();
  if (native?.openSystemSettingsAction) {
    try {
      return Boolean(native.openSystemSettingsAction(action));
    } catch {
      return false;
    }
  }
  return false;
}

export interface RealNativeDeviceState {
  ok: boolean;
  volume?: number;
  ringVolume?: number;
  alarmVolume?: number;
  brightness?: number;
  autoBrightness?: boolean;
  autoRotate?: boolean;
  wifi?: boolean;
  bluetooth?: boolean;
  mobileData?: boolean;
  dnd?: boolean;
  batterySaver?: boolean;
  airplaneMode?: boolean;
  locationEnabled?: boolean;
  ringerMode?: 'normal' | 'vibrate' | 'silent';
  canWriteSettings?: boolean;
  hasDndAccess?: boolean;
  accessibilityEnabled?: boolean;
}

export function getRealNativeDeviceState(): RealNativeDeviceState | null {
  const native = getUltronNative();
  if (!native || typeof native.getRealDeviceStateJson !== 'function') return null;
  try {
    const raw = native.getRealDeviceStateJson();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RealNativeDeviceState;
    return parsed?.ok ? parsed : null;
  } catch {
    return null;
  }
}

export interface NativeSettingApplyResult {
  ok: boolean;
  status:
    | 'applied'
    | 'toggling'
    | 'panel_opened'
    | 'needs_write_settings'
    | 'needs_dnd_permission'
    | 'needs_accessibility'
    | 'unsupported'
    | 'failed';
  message: string;
  actionKind?: ExecutedIntentCard['actionKind'];
  realState?: RealNativeDeviceState;
}

export function isNativeRealSettingsBridgeAvailable(): boolean {
  const native = getUltronNative();
  return Boolean(native && typeof native.setSystemSettingReal === 'function');
}

export function setNativeSystemSettingReal(
  setting: string,
  opts: { enabled?: boolean; level?: number; mode?: string } = {}
): NativeSettingApplyResult | null {
  const native = getUltronNative();
  if (!native || typeof native.setSystemSettingReal !== 'function') return null;
  try {
    const raw = native.setSystemSettingReal(
      setting,
      Boolean(opts.enabled),
      typeof opts.level === 'number' ? Math.round(opts.level) : 0,
      opts.mode || ''
    );
    if (!raw) return null;
    return JSON.parse(raw) as NativeSettingApplyResult;
  } catch {
    return {
      ok: false,
      status: 'failed',
      message: 'Could not apply setting on your phone.',
    };
  }
}

export interface LiveWeatherResult {
  ok: boolean;
  locationName?: string;
  temperatureC?: number;
  feelsLikeC?: number;
  humidity?: number;
  windKmh?: number;
  condition?: string;
  summary: string;
  error?: string;
}

const LAST_WEATHER_CITY_KEY = 'ultron_last_weather_city';

export function isSelfLocationPhrase(raw: string): boolean {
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

function buildGoogleMapsDirectionsUrl(origin: string, destination: string): string {
  const cleanDest = destination.trim();
  const cleanOrigin = origin.trim() && !isSelfLocationPhrase(origin) ? origin.trim() : '';
  if (!cleanDest) return 'https://maps.google.com/';
  const params = new URLSearchParams({ api: '1', destination: cleanDest, travelmode: 'driving' });
  if (cleanOrigin) params.set('origin', cleanOrigin);
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function buildGoogleMapsUrlFromQuery(q: string): string {
  const clean = q.trim();
  if (!clean) return 'https://maps.google.com/';
  const route = clean.match(/^(?:from\s+)?(.+?)\s+to\s+(.+)$/i);
  if (route?.[1] && route?.[2]) {
    return buildGoogleMapsDirectionsUrl(route[1], route[2]);
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(clean)}`;
}

function getNativeCoords(): { lat: number; lon: number } | null {
  const native = getUltronNative();
  if (!native || typeof native.getCurrentLocationJson !== 'function') return null;
  try {
    const raw = native.getCurrentLocationJson();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      ok?: boolean;
      lat?: number;
      lon?: number;
      reason?: string;
    };
    if (
      parsed.ok &&
      typeof parsed.lat === 'number' &&
      typeof parsed.lon === 'number' &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lon)
    ) {
      return { lat: parsed.lat, lon: parsed.lon };
    }
    if (parsed.reason === 'permission_denied' && typeof native.requestLocationPermission === 'function') {
      try {
        native.requestLocationPermission();
      } catch {
        // ignore
      }
    }
    return null;
  } catch {
    return null;
  }
}

function getBrowserCoords(timeoutMs = 5500): Promise<{ lat: number; lon: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude });
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 300_000 }
    );
  });
}

async function getClientIpCoords(): Promise<{ lat: number; lon: number; city?: string } | null> {
  const providers: Array<{
    url: string;
    parse: (d: Record<string, unknown>) => { lat: number; lon: number; city?: string } | null;
  }> = [
    {
      url: 'https://ipwho.is/',
      parse: (d) =>
        d.success !== false && typeof d.latitude === 'number' && typeof d.longitude === 'number'
          ? { lat: d.latitude, lon: d.longitude, city: typeof d.city === 'string' ? d.city : undefined }
          : null,
    },
    {
      url: 'https://ipapi.co/json/',
      parse: (d) =>
        typeof d.latitude === 'number' && typeof d.longitude === 'number'
          ? { lat: d.latitude, lon: d.longitude, city: typeof d.city === 'string' ? d.city : undefined }
          : null,
    },
  ];
  for (const provider of providers) {
    try {
      const resp = await fetch(provider.url, { signal: AbortSignal.timeout(3500) });
      if (!resp.ok) continue;
      const json = (await resp.json()) as Record<string, unknown>;
      const parsed = provider.parse(json);
      if (parsed && Number.isFinite(parsed.lat) && Number.isFinite(parsed.lon)) {
        return parsed;
      }
    } catch {
      // try next provider
    }
  }
  return null;
}

export async function fetchLiveWeather(location?: string): Promise<LiveWeatherResult> {
  const rawLoc = (location || '').trim();
  const cleanLoc = isSelfLocationPhrase(rawLoc) ? '' : rawLoc;
  let queryUrl = '';

  if (cleanLoc) {
    queryUrl = `/api/weather?q=${encodeURIComponent(cleanLoc)}`;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(LAST_WEATHER_CITY_KEY, cleanLoc);
      } catch {
        // ignore storage errors
      }
    }
  } else {
    // 1. Prefer native Android GPS/network location when running inside the APK.
    const nativeCoords = getNativeCoords();
    const coords = nativeCoords || (await getBrowserCoords());
    if (coords) {
      queryUrl = `/api/weather?lat=${encodeURIComponent(coords.lat.toFixed(4))}&lon=${encodeURIComponent(coords.lon.toFixed(4))}`;
    } else {
      // 2. Fallback to device IP geolocation (uses user's real IP, never server datacenter IP).
      const ipCoords = await getClientIpCoords();
      if (ipCoords) {
        queryUrl = `/api/weather?lat=${encodeURIComponent(ipCoords.lat.toFixed(4))}&lon=${encodeURIComponent(ipCoords.lon.toFixed(4))}`;
      } else {
        // 3. Fallback to last explicitly queried city or server IP fallback.
        let savedCity = '';
        if (typeof window !== 'undefined') {
          try {
            savedCity = window.localStorage.getItem(LAST_WEATHER_CITY_KEY)?.trim() || '';
          } catch {
            savedCity = '';
          }
        }
        queryUrl = savedCity
          ? `/api/weather?q=${encodeURIComponent(savedCity)}`
          : '/api/weather?auto=1';
      }
    }
  }

  try {
    const resp = await fetch(queryUrl, { signal: AbortSignal.timeout(8000) });
    const data = (await resp.json()) as {
      ok?: boolean;
      location?: string;
      temperatureC?: number;
      feelsLikeC?: number;
      humidityPct?: number;
      windKmh?: number;
      condition?: string;
      summary?: string;
      error?: string;
    };
    if (!resp.ok || !data.ok || !data.summary) {
      return {
        ok: false,
        summary: data.error || 'Could not load live weather right now. Try telling me your city name.',
        error: data.error || `HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      locationName: data.location || cleanLoc || 'Your Location',
      temperatureC: data.temperatureC,
      feelsLikeC: data.feelsLikeC,
      humidity: data.humidityPct,
      windKmh: data.windKmh,
      condition: data.condition,
      summary: data.summary,
    };
  } catch (err) {
    return {
      ok: false,
      summary: 'Could not reach the weather service right now.',
      error: err instanceof Error ? err.message : 'Weather fetch failed',
    };
  }
}

export function getAppFallbackUrl(app: AndroidAppDefinition | undefined, query?: string): string | undefined {
  if (!app) return undefined;
  if (query && app.fallbackSearchUrl) {
    return app.fallbackSearchUrl(query);
  }
  return app.webUrl || undefined;
}

export function triggerUriActionDetailed(
  uri: string,
  fallbackUrl?: string,
  mediaMeta?: UriMediaMeta
): TriggerUriResult {
  if (!uri && !fallbackUrl) return { opened: false, via: 'blocked' };
  try {
    const native = getUltronNative();
    if (native) {
      if (uri.startsWith('tel:') && native.callNumber) {
        if (native.callNumber(uri.slice(4))) {
          return { opened: true, via: 'native_intent' };
        }
      }
      if (uri.startsWith('intent:#Intent;action=android.settings.') && native.openSystemSettingsAction) {
        const actMatch = uri.match(/;action=([^;]+)/);
        if (actMatch?.[1] && native.openSystemSettingsAction(actMatch[1])) {
          return { opened: true, via: 'native_intent' };
        }
      }
      const pkgMatch = uri.match(/;package=([^;]+)/);
      const targetPkg = mediaMeta?.packageName || pkgMatch?.[1];
      if (
        targetPkg === 'com.google.android.apps.maps' &&
        (mediaMeta?.targetAction === 'directions' || mediaMeta?.destination) &&
        native.openMapsDirections
      ) {
        const dest = mediaMeta?.destination || mediaMeta?.query || '';
        const orig = mediaMeta?.origin || '';
        if (dest && native.openMapsDirections(orig, dest)) {
          return { opened: true, via: 'native_intent' };
        }
      }
      if (
        mediaMeta?.videoId &&
        targetPkg === 'com.google.android.youtube' &&
        native.openYouTubeVideo &&
        native.openYouTubeVideo(mediaMeta.videoId, mediaMeta.query || '')
      ) {
        return { opened: true, via: 'native_intent' };
      }
      if (
        mediaMeta?.videoId &&
        targetPkg === 'com.google.android.apps.youtube.music' &&
        native.openYouTubeVideo &&
        native.openYouTubeVideo(mediaMeta.videoId, mediaMeta.query || '')
      ) {
        return { opened: true, via: 'native_intent' };
      }
      if (
        targetPkg &&
        (mediaMeta?.targetAction || mediaMeta?.query || mediaMeta?.autoPlay) &&
        native.automateInApp &&
        native.automateInApp(
          targetPkg,
          mediaMeta?.query || '',
          mediaMeta?.targetAction || (mediaMeta?.autoPlay ? 'search_and_play' : 'search')
        )
      ) {
        return { opened: true, via: 'native_intent' };
      }
      if (
        targetPkg &&
        (mediaMeta?.query || mediaMeta?.autoPlay) &&
        native.playMediaInApp &&
        native.playMediaInApp(targetPkg, mediaMeta?.query || '', Boolean(mediaMeta?.autoPlay))
      ) {
        return { opened: true, via: 'native_intent' };
      }
      if (targetPkg && native.openAppPackage && native.openAppPackage(targetPkg)) {
        return { opened: true, via: 'native_intent' };
      }
    }

    const hasUserActivation =
      typeof navigator !== 'undefined' &&
      'userActivation' in navigator &&
      (navigator as unknown as { userActivation?: { isActive?: boolean } }).userActivation
        ?.isActive !== false;

    const inIframe = typeof window !== 'undefined' && window.self !== window.top;
    const isDirectScheme =
      uri.startsWith('tel:') ||
      uri.startsWith('sms:') ||
      uri.startsWith('mailto:') ||
      uri.startsWith('geo:');
    const isAndroidIntent =
      isAndroidBrowser() && (uri.startsWith('intent:') || uri.startsWith('spotify:'));

    if (inIframe) {
      // Chrome blocks intent:// inside iframe _blank popups and has no web fallback for system apps
      if (!isDirectScheme && !fallbackUrl && uri.startsWith('intent:')) {
        return { opened: false, via: 'blocked' };
      }
      const urlToOpen = isDirectScheme
        ? uri
        : fallbackUrl || (uri.startsWith('http') ? uri : uri);
      const link = document.createElement('a');
      link.href = urlToOpen;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      setTimeout(() => link.remove(), 1000);
      if (!hasUserActivation) {
        return { opened: false, via: 'blocked' };
      }
      return { opened: true, via: isDirectScheme ? 'native_intent' : 'web_fallback' };
    }

    if (isDirectScheme || isAndroidIntent) {
      window.location.assign(uri);
      return { opened: true, via: 'native_intent' };
    }

    const targetUrl = fallbackUrl || (uri.startsWith('http') ? uri : '');
    if (targetUrl) {
      const link = document.createElement('a');
      link.href = targetUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      setTimeout(() => link.remove(), 1000);
      return {
        opened: hasUserActivation,
        via: hasUserActivation ? 'web_fallback' : 'blocked',
      };
    }
    return { opened: false, via: 'blocked' };
  } catch {
    return { opened: false, via: 'blocked' };
  }
}

export function triggerUriAction(uri: string, fallbackUrl?: string): boolean {
  return triggerUriActionDetailed(uri, fallbackUrl).opened;
}

export interface SyncFastResult {
  key: string;
  via: 'native_intent' | 'web_fallback' | 'blocked';
}

export interface ResolvedYouTubeVideoInfo {
  ok: boolean;
  videoId?: string;
  title?: string;
  channel?: string;
  duration?: string;
  watchUrl?: string;
  musicWatchUrl?: string;
  nativeUri?: string;
}

export async function resolveYouTubeVideo(
  query: string,
  offset = 0
): Promise<ResolvedYouTubeVideoInfo | null> {
  const clean = query.trim();
  if (!clean) return null;
  try {
    const resp = await fetch(
      `/api/youtube-resolve?q=${encodeURIComponent(clean)}&offset=${Math.max(0, Math.floor(offset))}`,
      {
        signal: AbortSignal.timeout(4800),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as ResolvedYouTubeVideoInfo;
    if (!data?.ok || !data.videoId || !/^[a-zA-Z0-9_-]{11}$/.test(data.videoId)) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

function cleanExtractedMediaQuery(raw: string): string {
  let stripped = raw
    .replace(/\b(on|in|from|using)\s+(youtube\s+music|yt\s+music|youtube|instagram|insta|ig|spotify|apple\s+music|jiosaavn|jio\s+saavn|soundcloud|maps|google\s+maps|chrome|amazon|flipkart|netflix|reddit|x|twitter|play\s+store)\b/gi, '')
    .replace(/^['"“”‘’`]+|['"“”‘’`,.!?]+$/g, '')
    .replace(/^(?:for|me\s+a|me\s+the|me|some|the\s+song\s+called|the\s+song\s+named|a\s+song\s+called|a\s+song\s+named|song\s+called|song\s+named|the\s+track\s+called|track\s+called|the\s+video\s+called|video\s+called|the\s+reel\s+called|reel\s+called|the\s+song|a\s+song|the\s+track|a\s+track|the\s+video|a\s+video|the\s+reel|a\s+reel|the\s+movie|a\s+movie|the\s+film|a\s+film|song|track|video|reel|reels)\s+/i, '')
    .replace(/\s+(?:on|in)\s+(?:the\s+)?(?:spotify|instagram|insta|ig|youtube|yt)\s*$/i, '')
    .replace(/^['"“”‘’`]+|['"“”‘’`,.!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    /^(?:it|that|this|one|them|one\s+of\s+them|any\s+of\s+them|something|anything|music|some\s+music|the\s+music|a\s+music|any\s+music|songs?|a\s+song|the\s+song|any\s+song|some\s+songs?|one\s+song|one\s+of\s+the\s+songs?|one\s+of\s+the\s+tracks?|any\s+of\s+the\s+songs?|first\s+song|the\s+first\s+song|top\s+song|the\s+top\s+song|random\s+song|a\s+random\s+song|tracks?|a\s+track|the\s+track|any\s+track|the\s+first\s+track|first\s+track|videos?|a\s+video|the\s+video|any\s+video|one\s+of\s+the\s+videos?|first\s+video|the\s+first\s+video|reels?|a\s+reel|the\s+reel|any\s+reel|one\s+of\s+the\s+reels?|first\s+reel|the\s+first\s+reel|a\s+movie|the\s+movie|any\s+movie|one\s+of\s+the\s+movies?|first\s+movie|the\s+first\s+movie|one\s+of\s+my\s+songs?|my\s+songs?|my\s+music|my\s+playlist|my\s+favorite\s+songs?|favorite\s+songs?|favourite\s+songs?|playlist)$/i.test(
      stripped
    )
  ) {
    return '';
  }
  // Strip trailing generic media noun (e.g. "blinding lights song" -> "blinding lights", "arijit singh songs" -> "arijit singh")
  const withoutTrailingType = stripped
    .replace(/\s+(?:songs?|tracks?|music|videos?|reels?|clips?)$/i, '')
    .trim();
  if (withoutTrailingType.length >= 2) {
    stripped = withoutTrailingType;
  }
  return stripped;
}

export function parseAppSearchPlayCommand(command: string): {
  app: AndroidAppDefinition;
  query?: string;
  autoPlay: boolean;
} | null {
  const lower = command.trim().toLowerCase();
  if (!lower) return null;
  const matchedApp = findAndroidApp(lower);
  if (!matchedApp) return null;

  const isQuestion = /\b(what|who|why|how|when|where|which|explain|define|did)\b/i.test(lower);
  const isAppVerb =
    /\b(open|launch|start|run|go to|play|listen|watch|stream|visit|search|find)\b/i.test(lower) ||
    lower.includes('खोल');
  const isExactAppCommand =
    lower === matchedApp.key ||
    lower === matchedApp.label.toLowerCase() ||
    (matchedApp.aliases || []).some((al) => al.toLowerCase() === lower);

  if (isQuestion || (!isAppVerb && !isExactAppCommand)) {
    return null;
  }

  const autoPlay = /\b(play|listen|watch|stream|reels?)\b/i.test(lower);

  let rawQuery = '';
  const searchFirst = command.match(
    /\b(?:search(?:\s+for)?|find|look\s+up)\s+(.+?)(?:,?\s*(?:(?:and|then)\s+)?(?:to\s+)?(?:play|listen|watch|stream|open|start)\b|$)/i
  );
  if (searchFirst?.[1]) {
    rawQuery = cleanExtractedMediaQuery(searchFirst[1]);
  }
  if (!rawQuery) {
    const playDirect = command.match(
      /\b(?:play|listen\s+to|watch|stream)\s+(.+?)(?:\s+(?:on|in|from)\s+[a-z0-9\s]+|$)/i
    );
    if (playDirect?.[1]) {
      rawQuery = cleanExtractedMediaQuery(playDirect[1]);
    }
  }
  if (!rawQuery) {
    const openOnApp = command.match(
      /\bopen\s+(.+?)\s+(?:on|in)\s+(?:youtube\s+music|yt\s+music|youtube|spotify|apple\s+music|jiosaavn|jio\s+saavn|soundcloud|wynk|gaana|tiktok|instagram|insta|ig|netflix)\b/i
    );
    if (openOnApp?.[1]) {
      rawQuery = cleanExtractedMediaQuery(openOnApp[1]);
    }
  }

  return {
    app: matchedApp,
    query: rawQuery || undefined,
    autoPlay,
  };
}

export function trySyncFastCommand(command: string, contacts: ContactItem[]): SyncFastResult | null {
  const lower = command.trim().toLowerCase();
  if (!lower) return null;

  const isSettingOrTimer =
    /\b(flash\s*light|torch|wifi|wi-fi|bluetooth|mobile data|brightness|volume|dnd|do not disturb|battery saver|timer|countdown)\b/i.test(
      lower
    ) ||
    lower.includes('फ्ल्यासलाइट') ||
    lower.includes('टर्च') ||
    lower.includes('टाइमर');
  if (isSettingOrTimer) {
    return null;
  }

  const hasSocialOrCompoundAction =
    /\b(like|comment|follow|subscribe|reply|share|scroll|latest post|first post|first reel|open post|tap)\b/i.test(
      lower
    );
  if (hasSocialOrCompoundAction) {
    return null;
  }

  const parsedMedia = parseAppSearchPlayCommand(command);
  if (parsedMedia) {
    const { app, query, autoPlay } = parsedMedia;
    // Defer YouTube / YT Music / Spotify / Instagram autoPlay so executeJarvisAction can resolve
    // direct watch URIs or pass the exact targetAction (play_video / play_reel / search_and_play)
    // without prematurely opening a search/profile page.
    if (
      (app.key === 'youtube' ||
        app.key === 'yt_music' ||
        app.key === 'spotify' ||
        app.key === 'instagram') &&
      autoPlay
    ) {
      return null;
    }
    const fallbackUrl = getAppFallbackUrl(app, query);
    const res = triggerUriActionDetailed(app.intentUri(query, autoPlay), fallbackUrl, {
      packageName: app.packageName,
      query,
      autoPlay,
    });
    const suffix = query ? ':q' : '';
    return {
      key: res.opened ? `app:${app.key}${suffix}` : `app:${app.key}${suffix}:attempted`,
      via: res.via,
    };
  }

  const isQuestion = /\b(what|who|why|how|when|where|which|explain|define|did)\b/i.test(lower);

  const isCallVerb =
    /\b(call|dial|phone|ring)\b/i.test(lower) || lower.includes('कल') || lower.includes('फोन');
  if (isCallVerb && !isQuestion) {
    const phoneMatch = lower.match(/\+?\d[\d\s\-()]{5,}/);
    if (phoneMatch) {
      const dialable = phoneMatch[0].replace(/[^\d+]/g, '');
      if (dialable.length >= 3) {
        const res = triggerUriActionDetailed(`tel:${dialable}`);
        return {
          key: res.opened ? `call:${dialable}` : `call:${dialable}:attempted`,
          via: res.via,
        };
      }
    }
    const matchedContact = findBestContact(command, contacts);
    if (matchedContact) {
      const dialable = matchedContact.phone.replace(/[^\d+]/g, '');
      const res = triggerUriActionDetailed(`tel:${dialable}`);
      return {
        key: res.opened
          ? `call:${matchedContact.name.toLowerCase()}`
          : `call:${matchedContact.name.toLowerCase()}:attempted`,
        via: res.via,
      };
    }
  }

  return null;
}

export interface InstantClientPlan {
  reply: string;
  actions: ProposedAction[];
}

export interface LastLaunchSnapshot {
  appName: string;
  status: string;
  detail: string;
  timestamp: string;
  lastQuery?: string;
}

function parseNumberToken(token: string): number | null {
  const clean = token.trim().toLowerCase();
  if (/^\d+$/.test(clean)) return parseInt(clean, 10);
  const words: Record<string, number> = {
    a: 1,
    an: 1,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12,
    fifteen: 15,
    twenty: 20,
    thirty: 30,
    forty: 40,
    'forty-five': 45,
    fifty: 50,
    sixty: 60,
  };
  return words[clean] ?? null;
}

function parseTimerVoiceCommand(
  command: string,
  hasRingingTimer = false
): InstantClientPlan | null {
  const lower = command.trim().toLowerCase();
  if (!lower) return null;

  if (
    hasRingingTimer &&
    /^(?:please\s+)?(?:stop|stop\s+it|dismiss|silence|turn\s+off|quiet|shut\s+up|ok)$/i.test(lower)
  ) {
    return {
      reply: 'Timer alarm stopped.',
      actions: [
        {
          id: `fast_timer_stop_${Date.now()}`,
          tool: 'manage_timer',
          args: { action: 'stop_alarm' },
        },
      ],
    };
  }

  if (
    /\b(?:stop|dismiss|silence|turn\s+off|quiet)\b.*\b(?:timer|alarm|ringing|ringtone)\b/i.test(
      lower
    )
  ) {
    return {
      reply: 'Timer alarm stopped.',
      actions: [
        {
          id: `fast_timer_stop_${Date.now()}`,
          tool: 'manage_timer',
          args: { action: 'stop_alarm' },
        },
      ],
    };
  }

  if (/\b(?:pause|hold)\b.*\btimer\b/i.test(lower)) {
    return {
      reply: 'Timer paused.',
      actions: [
        {
          id: `fast_timer_pause_${Date.now()}`,
          tool: 'manage_timer',
          args: { action: 'pause' },
        },
      ],
    };
  }

  if (/\b(?:resume|continue|unpause)\b.*\btimer\b/i.test(lower)) {
    return {
      reply: 'Timer resumed.',
      actions: [
        {
          id: `fast_timer_resume_${Date.now()}`,
          tool: 'manage_timer',
          args: { action: 'resume' },
        },
      ],
    };
  }

  if (/\b(?:cancel|delete|clear|remove)\b.*\btimers?\b/i.test(lower)) {
    return {
      reply: 'Timer cancelled.',
      actions: [
        {
          id: `fast_timer_cancel_${Date.now()}`,
          tool: 'manage_timer',
          args: { action: 'cancel' },
        },
      ],
    };
  }

  if (
    /\b(?:check|list|show|status|remaining|how\s+much\s+time)\b.*\btimer\b/i.test(lower)
  ) {
    return {
      reply: 'Checking active timers.',
      actions: [
        {
          id: `fast_timer_list_${Date.now()}`,
          tool: 'manage_timer',
          args: { action: 'list' },
        },
      ],
    };
  }

  if (!/\b(?:timer|countdown)\b/i.test(lower)) return null;

  let totalSeconds = 0;
  if (/\bhalf\s+(?:an\s+)?hour\b/i.test(lower)) totalSeconds += 1800;
  if (/\bhalf\s+(?:a\s+)?minute\b/i.test(lower)) totalSeconds += 30;

  const numRegex =
    '(\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|forty-five|fifty|sixty)';
  const hrMatch = lower.match(new RegExp(`\\b${numRegex}\\s*(?:hours?|hrs?)\\b`, 'i'));
  const minMatch = lower.match(new RegExp(`\\b${numRegex}\\s*(?:minutes?|mins?)\\b`, 'i'));
  const secMatch = lower.match(new RegExp(`\\b${numRegex}\\s*(?:seconds?|secs?)\\b`, 'i'));

  if (hrMatch?.[1]) {
    totalSeconds += (parseNumberToken(hrMatch[1]) ?? 0) * 3600;
  }
  if (minMatch?.[1]) {
    totalSeconds += (parseNumberToken(minMatch[1]) ?? 0) * 60;
  }
  if (secMatch?.[1]) {
    totalSeconds += parseNumberToken(secMatch[1]) ?? 0;
  }

  if (totalSeconds <= 0) return null;

  const labelMatch = command.match(/\b(?:a|an|for|called|named)\s+([a-zA-Z]{2,20})\s+timer\b/i);
  const rawLabel = labelMatch?.[1]?.trim();
  const skipLabel = rawLabel && /^(?:new|countdown|quick|short|long|minute|second|hour|the|my|me)$/i.test(rawLabel);
  const label =
    rawLabel && !skipLabel
      ? rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1).toLowerCase()
      : 'Timer';

  return {
    reply: `${label} set for ${formatTimerWords(totalSeconds)}. I will ring an alarm when time is up.`,
    actions: [
      {
        id: `fast_timer_start_${Date.now()}`,
        tool: 'manage_timer',
        args: {
          action: 'start',
          durationSeconds: Math.min(86400, totalSeconds),
          label,
        },
      },
    ],
  };
}

export function parseScreenshotVoiceCommand(command: string): InstantClientPlan | null {
  const lower = command.trim().toLowerCase();
  if (!lower) return null;
  const isReadOrAsk =
    /\b(?:read|analyze|analyse|explain|describe|solve|answer|what(?:'s|\s+is)\s+on|look\s+at)\b/.test(
      lower
    );
  if (isReadOrAsk) return null;
  const isTakeShot =
    /\b(?:take|capture|snap|grab|make|save)\s+(?:a\s+|the\s+|my\s+)?(?:screen\s*shot|screen\s+capture)\b/i.test(
      lower
    ) ||
    /^(?:please\s+)?(?:screen\s*shot(?:\s+(?:this|now|my\s+screen|the\s+screen))?|capture\s+(?:the\s+|my\s+)?screen)$/i.test(
      lower
    );
  if (!isTakeShot) return null;
  return {
    reply: 'Taking a screenshot.',
    actions: [
      {
        id: `fast_shot_${Date.now()}`,
        tool: 'accessibility_gesture',
        args: { gesture: 'take_screenshot' },
      },
    ],
  };
}

export function parseCurrentScreenMediaVoiceCommand(command: string): InstantClientPlan | null {
  const clean = command
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return null;

  // Never hijack compound commands, app-open requests, or specific-account like requests.
  if (
    /\b(open|search|find|play|call|message|text|whatsapp|timer|alarm|remind|weather|screenshot|volume|brightness|wifi|bluetooth|latest post|first post|profile|account|real madrid)\b/.test(
      clean
    )
  ) {
    return null;
  }

  const isScrollUp =
    /^(?:please\s+)?(?:scroll|swipe|go)\s+(?:up|back|downwards|to\s+(?:the\s+)?(?:previous|last)\s+(?:reel|video|short|shorts|post|one))(?:\s+(?:the\s+|this\s+)?(?:reel|video|short|shorts|feed|page))?$/.test(
      clean
    ) ||
    /^(?:please\s+)?(?:previous|last|prev)\s+(?:reel|video|short|shorts|post|one)$/.test(clean) ||
    /^(?:please\s+)?scroll\s+(?:the\s+|this\s+)?(?:reel|video|short|shorts|feed|page)\s+(?:up|back)$/.test(
      clean
    );
  if (isScrollUp) {
    return {
      reply: 'Scrolling back.',
      actions: [
        {
          id: `fast_media_up_${Date.now()}`,
          tool: 'accessibility_gesture',
          args: { gesture: 'scroll_up' },
        },
      ],
    };
  }

  const isScrollDown =
    /^(?:please\s+)?(?:scroll|swipe)(?:\s+(?:down|next|upwards))?(?:\s+(?:the|this|that|to\s+the\s+next|to\s+next|another))?(?:\s+(?:reel|reels|video|videos|short|shorts|feed|page|one))?(?:\s+(?:down|next))?$/.test(
      clean
    ) ||
    /^(?:please\s+)?(?:next|skip|another)\s+(?:the\s+|this\s+)?(?:reel|video|short|shorts|one)$/.test(
      clean
    ) ||
    /^(?:please\s+)?swipe\s+up$/.test(clean) ||
    /^(?:please\s+)?go\s+(?:to\s+)?(?:the\s+)?next\s+(?:reel|video|short|shorts|one)$/.test(clean);
  if (isScrollDown) {
    return {
      reply: 'Scrolling to the next video.',
      actions: [
        {
          id: `fast_media_down_${Date.now()}`,
          tool: 'accessibility_gesture',
          args: { gesture: 'scroll_down' },
        },
      ],
    };
  }

  const isLikeCurrent =
    /^(?:please\s+)?(?:like|heart|love|upvote)\s+(?:the|this|that)?\s*(?:video|reel|short|shorts|post|one|it)$/.test(
      clean
    ) ||
    /^(?:please\s+)?(?:like|double\s+tap|hit\s+like|press\s+like|tap\s+like|give\s+(?:it|this)\s+a\s+like)(?:\s+(?:to\s+like|the\s+video|the\s+reel|the\s+short|this\s+video|this\s+reel|this\s+short|it))?$/.test(
      clean
    ) ||
    /^(?:please\s+)?give\s+(?:this|the)\s+(?:video|reel|short|post)\s+a\s+like$/.test(clean);
  if (isLikeCurrent) {
    return {
      reply: 'Liking the video.',
      actions: [
        {
          id: `fast_media_like_${Date.now()}`,
          tool: 'accessibility_gesture',
          args: { gesture: 'like_current_video' },
        },
      ],
    };
  }

  return null;
}

export function parseVolumeBrightnessVoiceCommand(
  command: string,
  deviceState?: Partial<Pick<DeviceState, 'volume' | 'brightness'>> | null
): InstantClientPlan | null {
  const lower = command.trim().toLowerCase();
  if (!lower) return null;

  // --- Volume ---
  const mentionsVolume = /\b(?:volume|sound|audio)\b/.test(lower);
  const isMuteOnly = /^(?:please\s+)?(mute|unmute)(?:\s+(?:the\s+|my\s+)?(?:volume|sound|audio|phone|media))?$/i.test(
    lower
  );
  const isLouderOnly = /^(?:please\s+)?(?:make\s+it\s+|turn\s+it\s+)?louder$/i.test(lower);
  const isQuieterOnly = /^(?:please\s+)?(?:make\s+it\s+|turn\s+it\s+)?(?:quieter|softer)$/i.test(lower);

  if (mentionsVolume || isMuteOnly || isLouderOnly || isQuieterOnly) {
    const nativeVol = getNativeVolume();
    const currentVol =
      nativeVol !== null
        ? nativeVol
        : typeof deviceState?.volume === 'number'
          ? deviceState.volume
          : 70;
    let targetVol: number | null = null;

    const byDelta = lower.match(/\bby\s+(\d{1,3})\s*%?/);
    const deltaAmt = byDelta?.[1] ? Math.max(1, Math.min(100, Number(byDelta[1]))) : 15;

    if (/\bunmute\b/.test(lower)) {
      targetVol = currentVol > 10 ? currentVol : 70;
    } else if (/\b(?:mute|silence|zero)\b/.test(lower)) {
      targetVol = 0;
    } else if (/\b(?:max|maximum|full|highest|top)\b/.test(lower)) {
      targetVol = 100;
    } else if (/\b(?:min|minimum|lowest)\b/.test(lower)) {
      targetVol = 0;
    } else if (/\b(?:increase|raise|turn\s+up|bump\s+up|boost|up|higher|louder)\b/.test(lower) || isLouderOnly) {
      targetVol = Math.min(100, currentVol + deltaAmt);
    } else if (/\b(?:decrease|lower|turn\s+down|reduce|down|quieter|softer)\b/.test(lower) || isQuieterOnly) {
      targetVol = Math.max(0, currentVol - deltaAmt);
    } else {
      const absMatch = lower.match(/\b(?:volume|sound|audio)\b.{0,18}?\b(\d{1,3})\s*%?/);
      if (absMatch?.[1]) {
        targetVol = Math.max(0, Math.min(100, Number(absMatch[1])));
      }
    }

    if (targetVol !== null) {
      return {
        reply: targetVol === 0 ? 'Volume muted.' : `Volume set to ${targetVol}%.`,
        actions: [
          {
            id: `fast_vol_${Date.now()}`,
            tool: 'control_device_setting',
            args: { setting: 'volume', level: targetVol },
          },
        ],
      };
    }
  }

  // --- Brightness ---
  const mentionsBrightness = /\bbrightness\b/.test(lower);
  const isDimScreen = /\bdim\s+(?:the\s+|my\s+)?screen\b|\bmake\s+(?:the\s+|my\s+)?screen\s+(?:dimmer|darker)\b/i.test(
    lower
  );
  const isBrightenScreen = /\bbrighten\s+(?:the\s+|my\s+)?screen\b|\bmake\s+(?:the\s+|my\s+)?screen\s+brighter\b/i.test(
    lower
  );

  if (mentionsBrightness || isDimScreen || isBrightenScreen) {
    const nativeBright = getNativeBrightness();
    const currentBright =
      nativeBright !== null
        ? nativeBright
        : typeof deviceState?.brightness === 'number'
          ? deviceState.brightness
          : 70;
    let targetBright: number | null = null;

    const byDelta = lower.match(/\bby\s+(\d{1,3})\s*%?/);
    const deltaAmt = byDelta?.[1] ? Math.max(1, Math.min(100, Number(byDelta[1]))) : 15;

    if (/\b(?:max|maximum|full|highest|brightest)\b/.test(lower)) {
      targetBright = 100;
    } else if (/\b(?:min|minimum|lowest|dimmest)\b/.test(lower)) {
      targetBright = 10;
    } else if (
      isBrightenScreen ||
      /\b(?:increase|raise|turn\s+up|bump\s+up|boost|up|higher|brighter|brighten)\b/.test(lower)
    ) {
      targetBright = Math.min(100, currentBright + deltaAmt);
    } else if (
      isDimScreen ||
      /\b(?:decrease|lower|turn\s+down|reduce|down|dimmer|dim|darker)\b/.test(lower)
    ) {
      targetBright = Math.max(5, currentBright - deltaAmt);
    } else {
      const absMatch = lower.match(/\bbrightness\b.{0,18}?\b(\d{1,3})\s*%?/);
      if (absMatch?.[1]) {
        targetBright = Math.max(1, Math.min(100, Number(absMatch[1])));
      }
    }

    if (targetBright !== null) {
      return {
        reply: `Brightness set to ${targetBright}%.`,
        actions: [
          {
            id: `fast_bright_${Date.now()}`,
            tool: 'control_device_setting',
            args: { setting: 'brightness', level: targetBright },
          },
        ],
      };
    }
  }

  return null;
}

export function parseRealDeviceActivityCommand(command: string): InstantClientPlan | null {
  const clean = command.trim();
  const lower = clean.toLowerCase();
  if (!lower) return null;

  // Exclude compound commands with unrelated actions like "turn on wifi and open youtube"
  if (/\b(?:and\s+(?:open|play|call|send|message|text|whatsapp|search|show)|then\s+(?:open|play|call|send))\b/i.test(lower)) {
    return null;
  }

  // Ring / Alarm volume levels
  const ringMatch = lower.match(/\b(?:ring(?:tone)?|ringer)\s+(?:volume|sound)\b.*?\b(\d{1,3})\s*%?/i);
  if (ringMatch?.[1]) {
    const level = Math.max(0, Math.min(100, Number(ringMatch[1])));
    return {
      reply: `Setting ringtone volume to ${level}%.`,
      actions: [{ id: `fast_ring_${Date.now()}`, tool: 'control_device_setting', args: { setting: 'ringVolume', level } }],
    };
  }
  const alarmMatch = lower.match(/\balarm\s+(?:volume|sound)\b.*?\b(\d{1,3})\s*%?/i);
  if (alarmMatch?.[1]) {
    const level = Math.max(0, Math.min(100, Number(alarmMatch[1])));
    return {
      reply: `Setting alarm volume to ${level}%.`,
      actions: [{ id: `fast_alarm_${Date.now()}`, tool: 'control_device_setting', args: { setting: 'alarmVolume', level } }],
    };
  }

  // Ringer mode (silent / vibrate / normal)
  if (/\b(?:put|set|switch)\s+(?:my\s+|the\s+)?(?:phone|mobile|device|sound)?\s*(?:on|to|into)\s+silent(?:\s+mode)?\b|^(?:please\s+)?silent(?:\s+mode)?$/i.test(lower)) {
    return {
      reply: 'Switching phone to silent mode.',
      actions: [{ id: `fast_ringer_${Date.now()}`, tool: 'control_device_setting', args: { setting: 'ringerMode', mode: 'silent' } }],
    };
  }
  if (/\b(?:put|set|switch)\s+(?:my\s+|the\s+)?(?:phone|mobile|device|sound)?\s*(?:on|to|into)\s+vibrate(?:\s+mode)?\b|^(?:please\s+)?vibrate(?:\s+mode)?$/i.test(lower)) {
    return {
      reply: 'Switching phone to vibrate mode.',
      actions: [{ id: `fast_ringer_${Date.now()}`, tool: 'control_device_setting', args: { setting: 'ringerMode', mode: 'vibrate' } }],
    };
  }
  if (/\b(?:put|set|switch)\s+(?:my\s+|the\s+)?(?:phone|mobile|device|sound)?\s*(?:on|to|into)\s+(?:normal|ring)(?:\s+mode)?\b|^(?:please\s+)?(?:ring|normal)\s+mode$/i.test(lower)) {
    return {
      reply: 'Switching phone to normal ring mode.',
      actions: [{ id: `fast_ringer_${Date.now()}`, tool: 'control_device_setting', args: { setting: 'ringerMode', mode: 'normal' } }],
    };
  }

  const isOn = /\b(?:turn\s+on|switch\s+on|enable|activate|start|on)\b/i.test(lower);
  const isOff = /\b(?:turn\s+off|switch\s+off|disable|deactivate|stop|off)\b/i.test(lower);
  if (!isOn && !isOff) {
    if (/^light\s+mode$/i.test(lower) || /\b(?:switch|change)\s+to\s+light\s+mode\b/i.test(lower)) {
      return {
        reply: 'Turning off dark mode.',
        actions: [{ id: `fast_dark_${Date.now()}`, tool: 'control_device_setting', args: { setting: 'darkMode', enabled: false } }],
      };
    }
    return null;
  }
  const desired = isOn && !isOff;

  // Exclude "open settings" commands
  if (/\bsettings?\b/i.test(lower)) return null;

  const toggleDefs: Array<{ re: RegExp; setting: string; label: string }> = [
    { re: /\b(?:wi-?fi|wireless)\b/i, setting: 'wifi', label: 'Wi-Fi' },
    { re: /\bbluetooth\b/i, setting: 'bluetooth', label: 'Bluetooth' },
    { re: /\b(?:mobile\s+data|cellular\s+data|data\s+connection|internet\s+data)\b/i, setting: 'mobileData', label: 'Mobile Data' },
    { re: /\b(?:do\s+not\s+disturb|dnd)\b/i, setting: 'dnd', label: 'Do Not Disturb' },
    { re: /\b(?:battery\s+saver|power\s+sav(?:er|ing))\b/i, setting: 'batterySaver', label: 'Battery Saver' },
    { re: /\b(?:airplane\s+mode|flight\s+mode|aeroplane\s+mode)\b/i, setting: 'airplaneMode', label: 'Airplane Mode' },
    { re: /\b(?:mobile\s+hotspot|portable\s+hotspot|personal\s+hotspot|wi-?fi\s+hotspot|hotspot)\b/i, setting: 'hotspot', label: 'Hotspot' },
    { re: /\b(?:auto[-\s]?rotate|screen\s+rotation|rotation)\b/i, setting: 'autoRotate', label: 'Auto-Rotate' },
    { re: /\b(?:auto[-\s]?brightness|adaptive\s+brightness)\b/i, setting: 'autoBrightness', label: 'Auto-Brightness' },
    { re: /\b(?:dark\s+mode|dark\s+theme|night\s+mode)\b/i, setting: 'darkMode', label: 'Dark Mode' },
    { re: /\b(?:location|gps)\b/i, setting: 'location', label: 'Location' },
  ];

  for (const def of toggleDefs) {
    if (def.re.test(lower)) {
      return {
        reply: `Turning ${def.label} ${desired ? 'ON' : 'OFF'}.`,
        actions: [
          {
            id: `fast_toggle_${def.setting}_${Date.now()}`,
            tool: 'control_device_setting',
            args: { setting: def.setting, enabled: desired },
          },
        ],
      };
    }
  }

  return null;
}

export function parseWeatherVoiceCommand(command: string): InstantClientPlan | null {
  const clean = command.trim();
  const lower = clean.toLowerCase();
  if (!lower) return null;

  const isWeatherAsk =
    /\b(?:weather|forecast|temperature)\b/i.test(lower) ||
    /\bhow\s+(?:hot|cold|warm|humid)\s+is\s+it\b/i.test(lower) ||
    /\bwill\s+it\s+rain\b/i.test(lower);

  if (!isWeatherAsk) return null;

  // Exclude unrelated commands mentioning "weather" inside media/search queries
  if (/^\s*(?:open|play|search|watch)\b/i.test(lower)) return null;

  let location = '';
  const locMatch = clean.match(/\b(?:in|for|at|of)\s+([a-zA-Z][a-zA-Z\s.,'-]{1,48})$/i);
  if (locMatch?.[1]) {
    const candidate = locMatch[1]
      .replace(
        /\b(?:today|tonight|tomorrow|right\s+now|now|outside|currently|this\s+morning|this\s+afternoon|this\s+evening|please)\b/gi,
        ''
      )
      .replace(/[?.!,]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (candidate && !isSelfLocationPhrase(candidate)) {
      location = candidate;
    }
  }

  return {
    reply: location ? `Checking weather for ${location}.` : 'Checking current weather for your location.',
    actions: [
      {
        id: `fast_weather_${Date.now()}`,
        tool: 'get_weather',
        args: location ? { location } : {},
      },
    ],
  };
}

export function parseGoogleMapsCommand(command: string): InstantClientPlan | null {
  const clean = command.trim();
  const lower = clean.toLowerCase();
  if (!lower) return null;

  const mentionsMaps = /\b(?:google\s+maps?|gmaps|maps?)\b/i.test(lower);
  const mentionsRouting =
    /\b(?:directions?|route|navigate|take\s+me|way\s+to|how\s+do\s+i\s+get|distance\s+(?:from|to)|location\s+from|show\s+(?:me\s+)?(?:the\s+)?(?:location|route|way|direction|directions|path|road)\s+(?:from|to))\b/i.test(
      lower
    );

  if (!mentionsMaps && !mentionsRouting) return null;

  const stripMapsFluff = (raw: string): string =>
    raw
      .replace(/\b(?:on|in|using|via|with)\s+(?:google\s+maps?|gmaps|maps?)\b/gi, '')
      .replace(/\b(?:please|now|right\s+now)\b/gi, '')
      .replace(/[?.!,]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  // Pattern 1: "... from <origin> to <destination>" (e.g. "open Google Map and show me the location from here to Pokhara")
  const fromToMatch = clean.match(
    /\bfrom\s+(.+?)\s+to\s+(.+?)(?:\s+(?:on|in|using|via|with)\s+(?:google\s+maps?|gmaps|maps?)\b|[?.!]*$)/i
  );
  if (fromToMatch?.[1] && fromToMatch?.[2]) {
    const rawOrigin = stripMapsFluff(fromToMatch[1]);
    const dest = stripMapsFluff(fromToMatch[2]);
    if (dest) {
      const origin = isSelfLocationPhrase(rawOrigin) ? '' : rawOrigin;
      return {
        reply: origin
          ? `Opening Google Maps directions from ${origin} to ${dest}.`
          : `Opening Google Maps directions from your location to ${dest}.`,
        actions: [
          {
            id: `fast_maps_dir_${Date.now()}`,
            tool: 'open_android_app',
            args: {
              appName: 'Google Maps',
              query: origin ? `${origin} to ${dest}` : dest,
              origin,
              destination: dest,
              targetAction: 'directions',
            },
          },
        ],
      };
    }
  }

  // Pattern 2: "navigate to <dest>" / "directions to <dest>" / "take me to <dest>" / "how do I get to <dest>" / "show me the way to <dest>"
  const toMatch = clean.match(
    /\b(?:directions?\s+to|route\s+to|navigate\s+to|take\s+me\s+to|go\s+to|how\s+do\s+i\s+get\s+to|show\s+(?:me\s+)?(?:the\s+)?(?:location|route|way|direction|directions|path|road)\s+to)\s+(.+?)(?:\s+(?:on|in|using|via|with)\s+(?:google\s+maps?|gmaps|maps?)\b|[?.!]*$)/i
  );
  if (toMatch?.[1] && (mentionsMaps || !/\b(?:youtube|spotify|instagram|whatsapp|settings|home|library|profile)\b/i.test(lower))) {
    const dest = stripMapsFluff(toMatch[1]);
    if (dest && !isSelfLocationPhrase(dest)) {
      return {
        reply: `Opening Google Maps directions to ${dest}.`,
        actions: [
          {
            id: `fast_maps_dir_${Date.now()}`,
            tool: 'open_android_app',
            args: {
              appName: 'Google Maps',
              query: dest,
              origin: '',
              destination: dest,
              targetAction: 'directions',
            },
          },
        ],
      };
    }
  }

  // Pattern 3: "open Google Maps and show me <place>" / "search <place> on Google Maps" / "find <place> on Google Maps"
  if (mentionsMaps) {
    const showMatch = clean.match(
      /\b(?:show(?:\s+me)?(?:\s+the)?(?:\s+location(?:\s+of)?|\s+place)?|search(?:\s+for)?|find|locate|look\s+up)\s+(.+?)(?:\s+(?:on|in)\s+(?:google\s+maps?|gmaps|maps?)\b|[?.!]*$)/i
    );
    if (showMatch?.[1]) {
      const place = stripMapsFluff(showMatch[1]);
      if (place && !isSelfLocationPhrase(place) && !/^(?:google\s+maps?|maps?|map)$/i.test(place)) {
        return {
          reply: `Showing ${place} in Google Maps.`,
          actions: [
            {
              id: `fast_maps_search_${Date.now()}`,
              tool: 'open_android_app',
              args: {
                appName: 'Google Maps',
                query: place,
                targetAction: 'search',
              },
            },
          ],
        };
      }
    }
  }

  return null;
}

export function parseInstagramLikeCommand(command: string): string | null {
  const clean = command.trim();
  if (!clean) return null;
  if (!/\b(?:instagram|insta|ig)\b/i.test(clean) || !/\blike\b/i.test(clean)) {
    return null;
  }

  const cleanTarget = (raw: string): string | null => {
    let t = raw
      .replace(/^['"“”‘’`]+|['"“”‘’`,.!?]+$/g, '')
      .replace(/\b(?:on|in|from)\s+(?:instagram|insta|ig)\b/gi, '')
      .replace(/^(?:the|a|an|my|their|account|profile|page)\s+/i, '')
      .replace(/\s+(?:account|profile|page|official\s+page|official\s+account)$/i, '')
      .replace(/(?:'s|’s|s')\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (/^(?:the|their|this|that|it|a|an|instagram|insta|ig|latest|first|recent|top|post|photo|reel|video)$/i.test(t)) {
      return null;
    }
    if (t.length < 2) return null;
    return t;
  };

  // Pattern A: "open Instagram and search/find/open <target> and [to] like [their] latest post"
  const mA = clean.match(
    /\b(?:instagram|insta|ig)\b.*?\b(?:search(?:\s+for)?|find|open|go\s+to|visit)\s+(.+?)\s+(?:and|,|\band\s+to\b|\bto\b)\s*(?:to\s+)?like\b.*?(?:latest|first|recent|top|newest|their)?\s*(?:post|photo|reel|video)?/i
  );
  if (mA?.[1]) {
    const t = cleanTarget(mA[1]);
    if (t) return t;
  }

  // Pattern B: "... like [the] [latest|first|recent|top] (post|photo|reel|video) (of|from|by) <target>"
  const mB = clean.match(
    /\blike\s+(?:the\s+|their\s+|this\s+|a\s+)?(?:latest|first|recent|top|newest|last)?\s*(?:post|photo|reel|video)\s+(?:of|from|by|on)\s+(.+?)(?:\s+(?:on|in)\s+(?:instagram|insta|ig)\b|[.!?]*$)/i
  );
  if (mB?.[1]) {
    const t = cleanTarget(mB[1]);
    if (t) return t;
  }

  // Pattern C: "... like [the] <target>['s] [latest|first|recent|top] (post|photo|reel|video)"
  const mC = clean.match(
    /\blike\s+(?:the\s+)?(.+?)(?:'s|’s|s')?\s+(?:latest|first|recent|top|newest|last)\s+(?:post|photo|reel|video)\b/i
  );
  if (mC?.[1]) {
    const t = cleanTarget(mC[1]);
    if (t) return t;
  }

  // Pattern D: "... like <target>'s post/reel/photo"
  const mD = clean.match(
    /\blike\s+(?:the\s+)?(.+?)(?:'s|’s)\s+(?:post|photo|reel|video)\b/i
  );
  if (mD?.[1]) {
    const t = cleanTarget(mD[1]);
    if (t) return t;
  }

  return null;
}

export function tryBuildInstantClientPlan(
  command: string,
  lastAppLaunch?: LastLaunchSnapshot | null,
  hasRingingTimer = false,
  deviceState?: Partial<Pick<DeviceState, 'volume' | 'brightness'>> | null
): InstantClientPlan | null {
  const lower = command.trim().toLowerCase();
  if (!lower) return null;

  const timerPlan = parseTimerVoiceCommand(command, hasRingingTimer);
  if (timerPlan) return timerPlan;

  const screenshotPlan = parseScreenshotVoiceCommand(command);
  if (screenshotPlan) return screenshotPlan;

  const mediaGesturePlan = parseCurrentScreenMediaVoiceCommand(command);
  if (mediaGesturePlan) return mediaGesturePlan;

  const deviceTogglePlan = parseRealDeviceActivityCommand(command);
  if (deviceTogglePlan) return deviceTogglePlan;

  const levelPlan = parseVolumeBrightnessVoiceCommand(command, deviceState);
  if (levelPlan) return levelPlan;

  const weatherPlan = parseWeatherVoiceCommand(command);
  if (weatherPlan) return weatherPlan;

  const mapsPlan = parseGoogleMapsCommand(command);
  if (mapsPlan) return mapsPlan;

  const explicitAppInCmd = findAndroidApp(lower);
  const isFollowUpPlay =
    /^(?:please\s+)?(?:now\s+)?(?:play|open|watch|start|click|tap)\s+(?:one\s+of\s+them|any\s+of\s+them|another\s+(?:one|movie|video|song|track)|the\s+next\s+(?:one|movie|video|song|track)|the\s+second\s+(?:one|movie|video|song|track)|the\s+first\s+(?:one|movie|film|video|song|track|result)|first\s+(?:one|movie|film|video|song|track)|that\s+(?:one|movie|video)|one\s+(?:movie|film|video)|it)$/i.test(
      lower
    ) ||
    /\b(?:play\s+one\s+of\s+them|play\s+any\s+of\s+them|play\s+another\s+(?:one|movie|video)|play\s+the\s+next\s+(?:one|movie|video)|play\s+the\s+first\s+(?:one|movie|film|video|song|track)|play\s+first\s+(?:one|movie|film|video))\b/i.test(
      lower
    );

  if (isFollowUpPlay) {
    const targetAppName = explicitAppInCmd?.label || lastAppLaunch?.appName || 'YouTube';
    const targetQuery =
      explicitAppInCmd && explicitAppInCmd.label !== lastAppLaunch?.appName
        ? ''
        : lastAppLaunch?.lastQuery || '';
    const resultOffset = /\b(?:second|another|next)\b/i.test(lower) ? 1 : 0;
    return {
      reply: `Playing ${resultOffset > 0 ? 'the next' : 'a'} ${explicitAppInCmd?.key === 'spotify' ? 'song' : 'result'} in ${targetAppName}.`,
      actions: [
        {
          id: `fast_followup_play_${Date.now()}`,
          tool: 'interact_with_app',
          args: {
            appName: targetAppName,
            searchQuery: targetQuery,
            targetAction: 'play',
            resultOffset,
          },
        },
      ],
    };
  }

  const igLikeTarget = parseInstagramLikeCommand(command);
  if (igLikeTarget) {
    return {
      reply: `Opening ${igLikeTarget} on Instagram to like their latest post.`,
      actions: [
        {
          id: `fast_ig_like_${Date.now()}`,
          tool: 'interact_with_app',
          args: {
            appName: 'Instagram',
            searchQuery: igLikeTarget,
            targetAction: 'like_latest_post',
          },
        },
      ],
    };
  }

  const hasComplexClause =
    /\b(like|comment|follow|subscribe|reply|share|scroll|latest post|first post|message|sms|whatsapp|send|text|remind|schedule|timer|alarm|wifi|wi-fi|bluetooth|mobile data|volume|brightness|dnd|do not disturb|battery|wake word|responding word|and then|then turn|and turn|and set|and call)\b/i.test(
      lower
    );

  // Allow direct Spotify / YouTube Music song playback even if the song title contains
  // words like "like" or "call" (e.g. "play Like a Rolling Stone on Spotify").
  const directMusicPlay = parseAppSearchPlayCommand(command);
  if (
    directMusicPlay &&
    (directMusicPlay.app.key === 'spotify' || directMusicPlay.app.key === 'yt_music') &&
    directMusicPlay.autoPlay &&
    !/\b(and\s+(?:then\s+)?(?:turn|set|send|message|whatsapp|call|text|remind|timer|alarm|volume|brightness|like\s+the))\b/i.test(
      lower
    )
  ) {
    if (directMusicPlay.app.key === 'spotify') {
      return {
        reply: directMusicPlay.query
          ? `Playing ${directMusicPlay.query} on Spotify.`
          : 'Opening Spotify and starting playback.',
        actions: [
          {
            id: `fast_sp_play_${Date.now()}`,
            tool: 'interact_with_app',
            args: {
              appName: 'Spotify',
              searchQuery: directMusicPlay.query || '',
              targetAction: directMusicPlay.query ? 'search_and_play' : 'play',
            },
          },
        ],
      };
    }
  }

  const flashTarget = trySyncFlashlightIntent(command);
  if (flashTarget !== null && !hasComplexClause && !/\band\s+open\b/i.test(lower)) {
    return {
      reply: flashTarget ? 'Flashlight turned on.' : 'Flashlight turned off.',
      actions: [
        {
          id: `fast_flash_${Date.now()}`,
          tool: 'control_device_setting',
          args: { setting: 'flashlight', enabled: flashTarget },
        },
      ],
    };
  }

  if (hasComplexClause) return null;

  const parsedMedia = parseAppSearchPlayCommand(command);
  if (parsedMedia) {
    const { app, query, autoPlay } = parsedMedia;
    if (app.key === 'instagram' && autoPlay) {
      const igAction = query ? 'play_video' : 'play_reel';
      return {
        reply: query
          ? `Opening Instagram to play ${query}.`
          : 'Opening Instagram Reels.',
        actions: [
          {
            id: `fast_ig_play_${Date.now()}`,
            tool: 'interact_with_app',
            args: {
              appName: 'Instagram',
              searchQuery: query || '',
              targetAction: igAction,
            },
          },
        ],
      };
    }
    if (app.key === 'spotify' && autoPlay) {
      return {
        reply: query
          ? `Playing ${query} on Spotify.`
          : 'Opening Spotify and starting playback.',
        actions: [
          {
            id: `fast_sp_play_${Date.now()}`,
            tool: 'interact_with_app',
            args: {
              appName: 'Spotify',
              searchQuery: query || '',
              targetAction: query ? 'search_and_play' : 'play',
            },
          },
        ],
      };
    }
    if (autoPlay && !query) {
      return {
        reply: `Opening ${app.label} and starting playback.`,
        actions: [
          {
            id: `fast_play_${Date.now()}`,
            tool: 'interact_with_app',
            args: {
              appName: app.label,
              searchQuery: '',
              targetAction: 'play',
            },
          },
        ],
      };
    }
    const reply = query
      ? autoPlay
        ? `Opening ${app.label} and playing ${query}.`
        : `Searching ${query} in ${app.label}.`
      : `Opening ${app.label}.`;
    return {
      reply,
      actions: [
        {
          id: `fast_app_${Date.now()}`,
          tool: 'open_android_app',
          args: {
            appName: app.label,
            ...(query ? { query } : {}),
            ...(autoPlay ? { autoPlay: true } : {}),
          },
        },
      ],
    };
  }

  return null;
}

export interface TorchToggleResult {
  ok: boolean;
  reason?: 'permission_needed' | 'permission_denied' | 'iframe_blocked' | 'unsupported';
  error?: string;
}

async function tryEnableTorchOnStream(stream: MediaStream): Promise<boolean> {
  const track = stream.getVideoTracks()[0];
  if (!track) return false;
  attachTorchVideoSink(stream);

  const caps =
    typeof track.getCapabilities === 'function'
      ? (track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean })
      : null;

  if (caps && 'torch' in caps && !caps.torch) {
    return false;
  }

  if ('applyConstraints' in track) {
    await track.applyConstraints({
      advanced: [{ torch: true } as MediaTrackConstraintSet],
    });
    return true;
  }
  return false;
}

export async function toggleHardwareTorchDetailed(enable: boolean): Promise<TorchToggleResult> {
  try {
    const native = getUltronNative();
    if (native?.setTorch && native.setTorch(enable)) {
      return { ok: true };
    }

    if (!enable) {
      cleanupTorchStream();
      return { ok: true };
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      return {
        ok: false,
        reason: 'unsupported',
        error: 'Camera/Torch API is not supported in this browser.',
      };
    }

    const permBefore = await getCameraPermissionStatus();

    if (!activeTorchStream) {
      activeTorchStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
    }

    try {
      const enabledDefault = await tryEnableTorchOnStream(activeTorchStream);
      if (enabledDefault) {
        return { ok: true };
      }
    } catch {
      // Try enumerating other rear camera lenses below
    }

    // Some Android phones expose torch only on a specific rear videoinput deviceId
    if (navigator.mediaDevices.enumerateDevices) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
        const prioritized = [...videoInputs].sort((a, b) => {
          const al = a.label.toLowerCase();
          const bl = b.label.toLowerCase();
          const aBack = al.includes('back') || al.includes('rear') || al.includes('environment') ? 1 : 0;
          const bBack = bl.includes('back') || bl.includes('rear') || bl.includes('environment') ? 1 : 0;
          const aFront = al.includes('front') || al.includes('user') ? 1 : 0;
          const bFront = bl.includes('front') || bl.includes('user') ? 1 : 0;
          return bBack - bFront - (aBack - aFront);
        });

        for (const dev of prioritized) {
          cleanupTorchStream();
          try {
            const candidateStream = await navigator.mediaDevices.getUserMedia({
              video: { deviceId: { exact: dev.deviceId } },
              audio: false,
            });
            activeTorchStream = candidateStream;
            const ok = await tryEnableTorchOnStream(candidateStream);
            if (ok) {
              return { ok: true };
            }
          } catch {
            // Try next camera lens
          }
        }
      } catch {
        // Ignore enumerateDevices errors
      }
    }

    cleanupTorchStream();
    const inIframe = typeof window !== 'undefined' && window.self !== window.top;
    if (inIframe && permBefore !== 'granted') {
      return {
        ok: false,
        reason: 'iframe_blocked',
        error: 'Preview frame restricts Camera access. Open Full Mode to grant permission and turn on the LED flash.',
      };
    }

    return {
      ok: false,
      reason: 'unsupported',
      error: 'This browser or device camera did not expose an LED torch control.',
    };
  } catch (err) {
    cleanupTorchStream();
    const raw = (err instanceof Error ? `${err.name} ${err.message}` : String(err)).toLowerCase();
    const inIframe = typeof window !== 'undefined' && window.self !== window.top;
    const permNow = await getCameraPermissionStatus();
    const deniedOrNotAllowed =
      raw.includes('denied') ||
      raw.includes('notallowed') ||
      raw.includes('permission') ||
      raw.includes('dismissed');

    if (inIframe && deniedOrNotAllowed && permNow === 'prompt') {
      return {
        ok: false,
        reason: 'iframe_blocked',
        error: 'This preview frame blocks Camera permission prompts. Tap Open Full Mode, then allow Camera permission to turn on your flash.',
      };
    }

    if (permNow === 'denied') {
      return {
        ok: false,
        reason: 'permission_denied',
        error: 'Camera permission is blocked in Chrome site settings. Allow Camera for this site, then tap Allow Flash & Turn On.',
      };
    }

    return {
      ok: false,
      reason: deniedOrNotAllowed ? 'permission_needed' : 'unsupported',
      error: deniedOrNotAllowed
        ? 'Camera permission is needed to turn on the phone flashlight. Tap Allow Flash & Turn On below.'
        : 'Could not turn on hardware flashlight right now. Tap Allow Flash & Turn On or open Full Mode.',
    };
  }
}

export async function toggleHardwareTorch(enable: boolean): Promise<boolean> {
  const res = await toggleHardwareTorchDetailed(enable);
  return res.ok;
}

export async function dispatchToAndroidBridge(
  webhookUrl: string,
  payload: AccessibilityActionPayload
): Promise<boolean> {
  const trimmed = webhookUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
      return false;
    }
    const res = await fetch(trimmed, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface TimerActionInput {
  action: 'start' | 'pause' | 'resume' | 'cancel' | 'list' | 'stop_alarm';
  durationSeconds?: number;
  label?: string;
}

export interface TimerActionResult {
  title: string;
  detail: string;
}

export interface AutomationDeps {
  contacts: ContactItem[];
  reminders: ReminderItem[];
  deviceState: DeviceState;
  bridgeWebhookUrl: string;
  onUpdateDeviceState: (updates: Partial<Omit<DeviceState, 'ownerId'>>) => Promise<void>;
  onAddReminder: (input: {
    title: string;
    kind: 'reminder' | 'schedule';
    scheduledTime: string;
    dateStr: string;
    priority: 'normal' | 'high';
  }) => Promise<string>;
  onToggleReminder: (id: string, completed: boolean) => Promise<void>;
  onDeleteReminder: (id: string) => Promise<void>;
  onAddContact: (input: { name: string; phone: string; relation?: string }) => Promise<string>;
  onToggleWakeLock: (enable: boolean) => Promise<void>;
  onSetWakeWord?: (wakeWord: string) => Promise<void>;
  onManageTimer?: (input: TimerActionInput) => TimerActionResult;
  onOpenCamera?: () => void;
  onOpenCalculator?: () => void;
}

export async function executeJarvisAction(
  action: ProposedAction,
  deps: AutomationDeps,
  syncFast?: SyncFastResult | null,
  preResolvedTorch?: TorchToggleResult | null
): Promise<ExecutedIntentCard> {
  const nowIso = new Date().toISOString();
  const { tool, args } = action;
  const syncLaunchedKey = syncFast?.key ?? null;

  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    navigator.vibrate(25);
  }

  if (tool === 'make_phone_call') {
    let rawName = String(args.resolvedContactName || args.contactName || 'Unknown').trim();
    let phone = String(args.phoneNumber || '').trim();
    if (!phone) {
      const match = findBestContact(rawName, deps.contacts);
      if (match) {
        phone = match.phone;
        rawName = match.name;
      }
    }
    const dialable = phone.replace(/[^\d+]/g, '');
    const telUri = dialable ? `tel:${dialable}` : '';
    const payload: AccessibilityActionPayload = {
      action: 'DIAL_CALL',
      params: { contactName: rawName, phoneNumber: dialable || null },
      intentUri: telUri || undefined,
      timestamp: nowIso,
    };
    const bridged = await dispatchToAndroidBridge(deps.bridgeWebhookUrl, payload);
    const alreadyLaunched = Boolean(
      syncLaunchedKey &&
        (syncLaunchedKey === `call:${dialable}` || syncLaunchedKey === `call:${rawName.toLowerCase()}`)
    );
    const alreadyAttempted = Boolean(
      syncLaunchedKey &&
        (syncLaunchedKey === `call:${dialable}:attempted` ||
          syncLaunchedKey === `call:${rawName.toLowerCase()}:attempted`)
    );
    const launchRes: TriggerUriResult = telUri
      ? alreadyLaunched
        ? { opened: true, via: syncFast?.via || 'native_intent' }
        : alreadyAttempted
        ? { opened: false, via: 'blocked' }
        : triggerUriActionDetailed(telUri)
      : { opened: false, via: 'blocked' };

    const inIframe = typeof window !== 'undefined' && window.self !== window.top;
    const missingNumber = !telUri && !bridged;

    return {
      id: action.id,
      title: telUri
        ? `${launchRes.opened || bridged ? 'Calling' : 'Ready to call'} ${rawName}`
        : bridged
        ? `Calling ${rawName} via Android Bridge`
        : `Contact not in Voice Contacts: ${rawName}`,
      detail: telUri
        ? launchRes.opened || bridged
          ? `Dialing ${phone}`
          : 'Preview frame blocked auto-dial · Tap Dial Now or use Full Mode for voice calling'
        : bridged
        ? 'Looked up contact & placed call via Android Bridge'
        : inIframe
        ? 'Tap Open Full Mode to import your phone contacts or add the number in Contacts.'
        : 'Tap Import Phone Contacts below to sync your Android contacts for automatic calling.',
      category: 'call',
      intentUri: telUri || undefined,
      actionButtonLabel: telUri
        ? 'Dial Now'
        : missingNumber
        ? inIframe
          ? 'Open Full Mode'
          : 'Import Phone Contacts'
        : undefined,
      actionKind: missingNumber ? (inIframe ? 'open_full_mode' : 'import_contacts') : undefined,
      accessibilityPayload: payload,
      bridgeDispatched: bridged,
      autoLaunched: bridged || launchRes.opened,
      launchStatus: bridged ? 'bridged' : missingNumber ? 'unknown_app' : launchRes.via,
      appLabel: rawName,
    };
  }

  if (tool === 'send_message') {
    let rawName = String(args.resolvedRecipientName || args.recipientName || 'Contact').trim();
    const body = String(args.messageBody || '');
    const channel = String(args.channel || 'sms').toLowerCase() === 'whatsapp' ? 'whatsapp' : 'sms';
    let phone = String(args.phoneNumber || '').trim();
    if (!phone) {
      const match = findBestContact(rawName, deps.contacts);
      if (match) {
        phone = match.phone;
        rawName = match.name;
      }
    }
    const cleanDigits = phone.replace(/[^\d]/g, '');
    const intentUri =
      channel === 'whatsapp'
        ? `https://wa.me/${cleanDigits}?text=${encodeURIComponent(body)}`
        : `sms:${phone.replace(/[^\d+]/g, '')}?body=${encodeURIComponent(body)}`;

    const payload: AccessibilityActionPayload = {
      action: channel === 'whatsapp' ? 'SEND_WHATSAPP' : 'SEND_SMS',
      params: { recipientName: rawName, phoneNumber: phone || null, messageBody: body, channel },
      intentUri,
      timestamp: nowIso,
    };
    const bridged = await dispatchToAndroidBridge(deps.bridgeWebhookUrl, payload);
    const launchRes = triggerUriActionDetailed(intentUri, channel === 'whatsapp' ? intentUri : undefined);
    return {
      id: action.id,
      title: `${channel === 'whatsapp' ? 'WhatsApp' : 'SMS'} to ${rawName}`,
      detail: `"${body}"`,
      category: 'message',
      intentUri,
      fallbackUrl: channel === 'whatsapp' ? intentUri : undefined,
      actionButtonLabel: channel === 'whatsapp' ? 'Open WhatsApp' : 'Open SMS',
      accessibilityPayload: payload,
      bridgeDispatched: bridged,
      autoLaunched: bridged || launchRes.opened,
      launchStatus: bridged ? 'bridged' : launchRes.via,
      appLabel: rawName,
    };
  }

  if (tool === 'open_android_app') {
    const requested = String(args.appName || '').trim();
    const queryStr = args.query ? cleanExtractedMediaQuery(String(args.query)) || String(args.query).trim() : undefined;
    const autoPlay = Boolean(args.autoPlay);
    const lower = requested.toLowerCase();
    const matchedApp = findAndroidApp(lower);

    let resolvedYt: ResolvedYouTubeVideoInfo | null = null;
    const isYouTubeTarget = matchedApp?.key === 'youtube' || matchedApp?.key === 'yt_music';
    if (isYouTubeTarget && autoPlay && queryStr) {
      resolvedYt = await resolveYouTubeVideo(queryStr, 0);
    }

    const playSearchUrl = `https://play.google.com/store/search?q=${encodeURIComponent(requested)}&c=apps`;
    const resolvedWatchUrl =
      resolvedYt?.videoId
        ? matchedApp?.key === 'yt_music'
          ? resolvedYt.musicWatchUrl || `https://music.youtube.com/watch?v=${resolvedYt.videoId}`
          : resolvedYt.watchUrl || `https://www.youtube.com/watch?v=${resolvedYt.videoId}&autoplay=1`
        : undefined;
    const isMapsTarget = matchedApp?.key === 'maps';
    let mapsOrigin = typeof args.origin === 'string' ? args.origin.trim() : '';
    let mapsDestination = typeof args.destination === 'string' ? args.destination.trim() : '';
    let mapsAction = typeof args.targetAction === 'string' ? args.targetAction.trim().toLowerCase() : '';
    if (isMapsTarget && !mapsDestination && queryStr) {
      const routeInQuery = queryStr.match(/^(?:from\s+)?(.+?)\s+to\s+(.+)$/i);
      if (routeInQuery?.[1] && routeInQuery?.[2]) {
        mapsOrigin = isSelfLocationPhrase(routeInQuery[1]) ? '' : routeInQuery[1].trim();
        mapsDestination = routeInQuery[2].trim();
        mapsAction = 'directions';
      }
    }
    const isMapsDirections = isMapsTarget && (mapsAction === 'directions' || Boolean(mapsDestination));
    const mapsDirUrl = isMapsDirections
      ? buildGoogleMapsDirectionsUrl(mapsOrigin, mapsDestination || queryStr || '')
      : undefined;

    const intentUri = resolvedWatchUrl && matchedApp
      ? buildHttpsPackageIntent(resolvedWatchUrl, matchedApp.packageName)
      : mapsDirUrl && matchedApp
      ? buildHttpsPackageIntent(mapsDirUrl, matchedApp.packageName)
      : matchedApp
      ? matchedApp.intentUri(queryStr, autoPlay)
      : buildHttpsPackageIntent(playSearchUrl, 'com.android.vending');
    const fallbackUrl = resolvedWatchUrl
      ? resolvedWatchUrl
      : mapsDirUrl
      ? mapsDirUrl
      : matchedApp
      ? getAppFallbackUrl(matchedApp, queryStr)
      : playSearchUrl;

    const isInstagramAutoPlay = matchedApp?.key === 'instagram' && autoPlay;
    const effectiveTargetAction = isMapsDirections
      ? 'directions'
      : isInstagramAutoPlay
      ? queryStr
        ? 'play_video'
        : 'play_reel'
      : autoPlay
      ? queryStr
        ? 'search_and_play'
        : 'play'
      : queryStr
      ? 'search'
      : 'open';

    const payload: AccessibilityActionPayload = {
      action: (queryStr && autoPlay) || isInstagramAutoPlay ? 'IN_APP_AUTOMATION' : 'LAUNCH_APP',
      params: {
        appName: matchedApp?.label || requested,
        packageName: matchedApp?.packageName || null,
        query: queryStr || null,
        searchQuery: queryStr || null,
        origin: isMapsDirections ? mapsOrigin || null : null,
        destination: isMapsDirections ? mapsDestination || queryStr || null : null,
        autoPlay,
        videoId: resolvedYt?.videoId || null,
        resolvedTitle: resolvedYt?.title || null,
        targetAction: effectiveTargetAction,
      },
      intentUri,
      fallbackUrl,
      timestamp: nowIso,
    };
    const bridged = await dispatchToAndroidBridge(deps.bridgeWebhookUrl, payload);
    const appKey = matchedApp ? `app:${matchedApp.key}` : `app:${lower}`;
    const alreadyLaunched = Boolean(
      !resolvedYt?.videoId &&
        !isMapsDirections &&
        syncLaunchedKey &&
        (syncLaunchedKey === appKey || syncLaunchedKey === `${appKey}:q`)
    );
    const alreadyAttempted = Boolean(
      !resolvedYt?.videoId &&
        !isMapsDirections &&
        syncLaunchedKey &&
        (syncLaunchedKey === `${appKey}:attempted` || syncLaunchedKey === `${appKey}:q:attempted`)
    );
    const launchRes: TriggerUriResult = bridged
      ? { opened: true, via: 'web_fallback' }
      : alreadyLaunched
      ? { opened: true, via: syncFast?.via || 'web_fallback' }
      : alreadyAttempted
      ? { opened: false, via: 'blocked' }
      : triggerUriActionDetailed(intentUri, fallbackUrl, {
          packageName: matchedApp?.packageName,
          query: queryStr,
          autoPlay,
          targetAction: isMapsDirections ? 'directions' : autoPlay ? effectiveTargetAction : undefined,
          videoId: resolvedYt?.videoId,
          origin: isMapsDirections ? mapsOrigin : undefined,
          destination: isMapsDirections ? mapsDestination || queryStr : undefined,
        });

    const launchStatus: AppLaunchStatus = bridged
      ? 'bridged'
      : !matchedApp
      ? launchRes.opened
        ? 'unknown_app'
        : 'blocked'
      : launchRes.via;

    const label = matchedApp?.label || requested;
    const isInAppCamera = matchedApp?.key === 'camera' && !bridged && !launchRes.opened && Boolean(deps.onOpenCamera);
    const isInAppCalc = matchedApp?.key === 'calculator' && !bridged && !launchRes.opened && Boolean(deps.onOpenCalculator);

    if (isInAppCamera) {
      deps.onOpenCamera?.();
    } else if (isInAppCalc) {
      deps.onOpenCalculator?.();
    }

    const effectiveOpened = bridged || isInAppCamera || isInAppCalc || (Boolean(matchedApp) && launchRes.opened);
    const effectiveStatus: AppLaunchStatus =
      isInAppCamera || isInAppCalc
        ? 'web_fallback'
        : launchStatus;

    const durationTag = resolvedYt?.duration ? ` (${resolvedYt.duration})` : '';
    let detail = '';
    if (isInAppCamera) {
      detail = 'Opened live in-app Camera (use Full Mode for native Android Camera app)';
    } else if (isInAppCalc) {
      detail = 'Opened in-app Calculator (use Full Mode for native Android Calculator)';
    } else if (effectiveStatus === 'bridged') {
      detail = resolvedYt?.title
        ? `Playing "${resolvedYt.title}"${durationTag} via Android Bridge`
        : queryStr && autoPlay
        ? `Searching "${queryStr}" and starting playback via Android Bridge`
        : 'Launched natively via Android Accessibility Bridge';
    } else if (effectiveStatus === 'unknown_app') {
      detail = `"${requested}" is not in built-in Android packages—opened Play Store search. Add its package in Bridge & Voice or connect the Android Bridge to launch any installed app.`;
    } else if (effectiveStatus === 'blocked') {
      detail = resolvedYt?.title
        ? `Resolved "${resolvedYt.title}"${durationTag} · Browser blocked popup—tap Play below`
        : !matchedApp?.webUrl && matchedApp
        ? 'Preview frame blocks system Android intents · Tap Full Mode above or tap Open below'
        : 'Browser blocked background popup after voice input · Allow pop-ups or tap Open below';
    } else if (effectiveStatus === 'web_fallback') {
      detail = resolvedYt?.title
        ? `Opened "${resolvedYt.title}"${durationTag} directly on ${label}`
        : queryStr
        ? `Opened ${label} search for "${queryStr}" · Use Android APK or Full Mode for direct playback`
        : 'Opened via browser link · Use Full Mode or installed PWA for native Android app';
    } else {
      detail = resolvedYt?.title
        ? `Playing "${resolvedYt.title}"${durationTag} directly in ${label}`
        : queryStr && autoPlay
        ? `Searching "${queryStr}" and playing on ${label}`
        : queryStr
        ? `Searching "${queryStr}" in ${label}`
        : `Package: ${matchedApp?.packageName}`;
    }

    return {
      id: action.id,
      title:
        effectiveStatus === 'unknown_app'
          ? `App not mapped: ${label}`
          : resolvedYt?.title
          ? `${effectiveOpened ? 'Playing' : 'Play'} "${resolvedYt.title}"`
          : effectiveOpened && queryStr && autoPlay
          ? `Playing "${queryStr}" on ${label}`
          : effectiveOpened && queryStr
          ? `Searching "${queryStr}" in ${label}`
          : `${effectiveOpened ? 'Opened' : 'Could not auto-open'} ${label}`,
      detail,
      category: 'app',
      intentUri,
      fallbackUrl,
      actionButtonLabel: resolvedYt?.title ? `Play on ${label}` : queryStr && autoPlay ? `Play on ${label}` : `Open ${label}`,
      accessibilityPayload: payload,
      bridgeDispatched: bridged,
      autoLaunched: effectiveOpened,
      launchStatus: effectiveStatus,
      appLabel: label,
      searchQuery: queryStr || undefined,
      resolvedTitle: resolvedYt?.title,
      resolvedVideoId: resolvedYt?.videoId,
    };
  }

  if (tool === 'manage_timer') {
    const rawAction = String(args.action || 'start').toLowerCase();
    const timerAction: TimerActionInput['action'] =
      rawAction === 'pause' ||
      rawAction === 'resume' ||
      rawAction === 'cancel' ||
      rawAction === 'list' ||
      rawAction === 'stop_alarm'
        ? rawAction
        : 'start';
    const rawDuration = Number(args.durationSeconds);
    const durationSeconds =
      Number.isFinite(rawDuration) && rawDuration > 0 ? Math.min(86400, Math.round(rawDuration)) : 60;
    const label = String(args.label || 'Timer').trim().slice(0, 60) || 'Timer';

    const result = deps.onManageTimer
      ? deps.onManageTimer({ action: timerAction, durationSeconds, label })
      : {
          title: `Timer (${formatTimerWords(durationSeconds)})`,
          detail: label,
        };

    const intentUri =
      timerAction === 'start'
        ? `intent:#Intent;action=android.intent.action.SET_TIMER;i.android.intent.extra.alarm.LENGTH=${durationSeconds};S.android.intent.extra.alarm.MESSAGE=${encodeURIComponent(label)};B.android.intent.extra.alarm.SKIP_UI=true;end`
        : undefined;

    const payload: AccessibilityActionPayload = {
      action: timerAction === 'start' ? 'SET_TIMER' : `TIMER_${timerAction.toUpperCase()}`,
      params: { action: timerAction, durationSeconds, label },
      intentUri,
      timestamp: nowIso,
    };
    const bridged = await dispatchToAndroidBridge(deps.bridgeWebhookUrl, payload);

    return {
      id: action.id,
      title: result.title,
      detail: result.detail,
      category: 'timer',
      intentUri,
      accessibilityPayload: payload,
      bridgeDispatched: bridged,
      autoLaunched: true,
    };
  }

  if (tool === 'control_device_setting') {
    const setting = String(args.setting || '').trim();
    const enabled = typeof args.enabled === 'boolean' ? args.enabled : undefined;
    const level = typeof args.level === 'number' ? Math.max(0, Math.min(100, Math.round(args.level))) : undefined;
    const section = String(args.settingsSection || 'main').toLowerCase();

    let intentUri: string | undefined;
    let label = `Device Setting: ${setting}`;
    let detail = '';
    let autoLaunched = true;
    let actionKind: ExecutedIntentCard['actionKind'];
    let actionButtonLabel: string | undefined;
    let flashlightTargetVal: boolean | null = null;
    let torchResult: TorchToggleResult = { ok: true };

    if (setting === 'openSystemSettings') {
      const target = SYSTEM_SETTINGS_INTENTS[section] || SYSTEM_SETTINGS_INTENTS.main;
      intentUri = `intent:#Intent;action=${target.action};end`;
      const res = triggerUriActionDetailed(intentUri);
      autoLaunched = res.opened;
      label = `${autoLaunched ? 'Opened' : 'Open'} ${target.label}`;
      detail = autoLaunched
        ? target.action
        : 'Preview frame blocks system intents · Switch to Full Mode or tap below';
      if (!autoLaunched) {
        actionButtonLabel = 'Open System Panel';
      }
    } else if (setting === 'screenWakeLock') {
      const next = enabled ?? true;
      setNativeSystemSettingReal('screenWakeLock', { enabled: next });
      await deps.onToggleWakeLock(next);
      label = `Screen Wake Lock ${next ? 'On' : 'Off'}`;
      detail = next ? 'Keeping phone screen awake' : 'Normal screen timeout restored';
    } else if (setting === 'ringVolume' || setting === 'alarmVolume') {
      const nextLevel = Math.max(0, Math.min(100, level ?? (enabled === false ? 20 : 75)));
      const friendlyName = setting === 'ringVolume' ? 'Ringtone' : 'Alarm';
      const nativeRes = setNativeSystemSettingReal(setting, { level: nextLevel });
      label = `${friendlyName} volume set to ${nextLevel}%`;
      detail =
        nativeRes?.message ||
        'Install the updated Ultron APK to change real ringtone and alarm volume on your phone.';
      autoLaunched = Boolean(nativeRes?.ok);
      if (!nativeRes) {
        intentUri = 'intent:#Intent;action=android.settings.SOUND_SETTINGS;end';
        actionButtonLabel = 'Open Sound Settings';
      }
    } else if (setting === 'ringerMode') {
      const targetMode = String(args.mode || (enabled === false ? 'silent' : 'normal')).toLowerCase();
      const nativeRes = setNativeSystemSettingReal('ringerMode', { mode: targetMode });
      label = `Ringer mode: ${targetMode}`;
      detail =
        nativeRes?.message ||
        'Install the updated Ultron APK to switch Silent / Vibrate / Normal mode on your phone.';
      autoLaunched = Boolean(nativeRes?.ok);
      actionKind = nativeRes?.actionKind;
      if (actionKind === 'open_dnd_settings') {
        actionButtonLabel = 'Allow DND Access';
      } else if (!nativeRes) {
        intentUri = 'intent:#Intent;action=android.settings.SOUND_SETTINGS;end';
        actionButtonLabel = 'Open Sound Settings';
      }
    } else if (setting === 'brightness' || setting === 'volume') {
      const nextLevel =
        setting === 'brightness'
          ? Math.max(1, Math.min(100, level ?? (enabled === false ? 20 : 75)))
          : Math.max(0, Math.min(100, level ?? (enabled === false ? 20 : 75)));
      if (setting === 'volume') {
        const nativeRes = setNativeSystemSettingReal('volume', { level: nextLevel });
        const appliedVol = nativeRes?.ok ? true : setNativeVolume(nextLevel);
        await deps.onUpdateDeviceState({ volume: nextLevel });
        label = `Volume set to ${nextLevel}%`;
        detail =
          appliedVol === true
            ? `Phone media volume adjusted to ${nextLevel}%`
            : 'Open this in the Ultron APK to control your phone volume directly.';
        intentUri = 'intent:#Intent;action=android.settings.SOUND_SETTINGS;end';
        actionButtonLabel = appliedVol === true ? undefined : 'Open Sound Settings';
        autoLaunched = appliedVol === true;
      } else {
        const nativeRes = setNativeSystemSettingReal('brightness', { level: nextLevel });
        const appliedBright = nativeRes ? nativeRes.ok : setNativeBrightness(nextLevel);
        const needsWrite =
          nativeRes?.status === 'needs_write_settings' ||
          (nativeRes === null && appliedBright === true && canNativeWriteSettings() === false);
        await deps.onUpdateDeviceState({ brightness: nextLevel });
        label = `Brightness set to ${nextLevel}%`;
        if (needsWrite) {
          detail = `Screen brightness set to ${nextLevel}% inside Ultron. Allow "Modify system settings" for system-wide control.`;
          actionKind = 'open_write_settings';
          actionButtonLabel = 'Allow System Brightness';
          autoLaunched = true;
        } else if (appliedBright === true) {
          detail = `Phone brightness set to ${nextLevel}%`;
          autoLaunched = true;
        } else {
          detail = 'Open this in the Ultron APK to control your phone brightness directly.';
          intentUri = 'intent:#Intent;action=android.settings.DISPLAY_SETTINGS;end';
          actionButtonLabel = 'Open Display Settings';
          autoLaunched = false;
        }
      }
    } else if (
      [
        'wifi',
        'bluetooth',
        'mobileData',
        'dnd',
        'flashlight',
        'batterySaver',
        'autoBrightness',
        'autoRotate',
        'airplaneMode',
        'hotspot',
        'location',
        'darkMode',
      ].includes(setting)
    ) {
      const dbToggleKeys = ['wifi', 'bluetooth', 'mobileData', 'dnd', 'flashlight', 'batterySaver'];
      const currentVal = dbToggleKeys.includes(setting)
        ? Boolean(deps.deviceState[setting as 'wifi' | 'bluetooth' | 'mobileData' | 'dnd' | 'flashlight' | 'batterySaver'])
        : false;
      const nextVal = enabled !== undefined ? enabled : !currentVal;

      const friendly: Record<string, string> = {
        wifi: 'Wi-Fi',
        bluetooth: 'Bluetooth',
        mobileData: 'Mobile Data',
        dnd: 'Do Not Disturb',
        flashlight: 'Flashlight',
        batterySaver: 'Battery Saver',
        autoBrightness: 'Auto-Brightness',
        autoRotate: 'Auto-Rotate',
        airplaneMode: 'Airplane Mode',
        hotspot: 'Hotspot',
        location: 'Location',
        darkMode: 'Dark Mode',
      };
      const settingsActionMap: Record<string, string> = {
        wifi: 'android.settings.WIFI_SETTINGS',
        bluetooth: 'android.settings.BLUETOOTH_SETTINGS',
        mobileData: 'android.settings.DATA_ROAMING_SETTINGS',
        dnd: 'android.settings.ZEN_MODE_SETTINGS',
        batterySaver: 'android.settings.BATTERY_SAVER_SETTINGS',
        autoBrightness: 'android.settings.DISPLAY_SETTINGS',
        autoRotate: 'android.settings.DISPLAY_SETTINGS',
        airplaneMode: 'android.settings.AIRPLANE_MODE_SETTINGS',
        hotspot: 'android.settings.TETHER_SETTINGS',
        location: 'android.settings.LOCATION_SOURCE_SETTINGS',
        darkMode: 'android.settings.DISPLAY_SETTINGS',
      };
      if (settingsActionMap[setting]) {
        intentUri = `intent:#Intent;action=${settingsActionMap[setting]};end`;
      }

      if (setting === 'flashlight') {
        flashlightTargetVal = nextVal;
        torchResult = preResolvedTorch ?? (await toggleHardwareTorchDetailed(nextVal));
        if (nextVal && !torchResult.ok) {
          autoLaunched = false;
          label =
            torchResult.reason === 'iframe_blocked'
              ? 'Open Full Mode for Flash Permission'
              : 'Flashlight permission required';
          detail =
            torchResult.error ||
            'Allow Camera permission or open Full Mode to turn on the phone LED.';
          actionKind = torchResult.reason === 'iframe_blocked' ? 'open_full_mode' : 'grant_flashlight';
          actionButtonLabel =
            torchResult.reason === 'iframe_blocked' ? 'Open Full Mode' : 'Allow Flash & Turn On';
        } else {
          label = `Flashlight turned ${nextVal ? 'ON' : 'OFF'}`;
          detail = nextVal ? 'Hardware camera LED torch active' : 'Hardware camera LED torch turned off';
        }
      } else {
        const nativeRes = setNativeSystemSettingReal(setting, { enabled: nextVal });
        if (nativeRes) {
          autoLaunched = nativeRes.ok;
          label =
            nativeRes.status === 'toggling'
              ? `${friendly[setting]} → ${nextVal ? 'ON' : 'OFF'}`
              : nativeRes.ok
                ? `${friendly[setting]} turned ${nextVal ? 'ON' : 'OFF'}`
                : `${friendly[setting]} needs permission`;
          detail = nativeRes.message;
          actionKind = nativeRes.actionKind;
          if (actionKind === 'open_accessibility_settings') {
            actionButtonLabel = 'Enable Accessibility';
          } else if (actionKind === 'open_dnd_settings') {
            actionButtonLabel = 'Allow DND Access';
          } else if (actionKind === 'open_write_settings') {
            actionButtonLabel = 'Allow System Settings';
          }
          if (dbToggleKeys.includes(setting) && nativeRes.realState) {
            const rs = nativeRes.realState;
            await deps.onUpdateDeviceState({
              wifi: rs.wifi ?? deps.deviceState.wifi,
              bluetooth: rs.bluetooth ?? deps.deviceState.bluetooth,
              mobileData: rs.mobileData ?? deps.deviceState.mobileData,
              dnd: rs.dnd ?? deps.deviceState.dnd,
              batterySaver: rs.batterySaver ?? deps.deviceState.batterySaver,
            });
          } else if (dbToggleKeys.includes(setting) && nativeRes.ok) {
            await deps.onUpdateDeviceState({ [setting]: nextVal });
          }
        } else {
          // Web / preview fallback: open Android settings intent honestly instead of claiming hardware changed.
          autoLaunched = false;
          label = `${friendly[setting]} (${nextVal ? 'ON' : 'OFF'})`;
          detail = `Real ${friendly[setting]} control requires the installed Ultron APK (with Accessibility enabled for Wi-Fi, Bluetooth, and Mobile Data).`;
          if (intentUri) {
            actionButtonLabel = `Open ${friendly[setting]} Settings`;
          }
        }
      }
    }

    const payload: AccessibilityActionPayload = {
      action: 'SET_DEVICE_SETTING',
      params: { setting, enabled, level, settingsSection: section },
      intentUri,
      timestamp: nowIso,
    };
    const bridged = await dispatchToAndroidBridge(deps.bridgeWebhookUrl, payload);
    const finalAutoLaunched = bridged || autoLaunched;

    if (setting === 'flashlight' && flashlightTargetVal !== null) {
      await deps.onUpdateDeviceState({
        flashlight: flashlightTargetVal ? Boolean(torchResult.ok || bridged) : false,
      });
      if (bridged && !torchResult.ok) {
        label = `Flashlight turned ${flashlightTargetVal ? 'ON' : 'OFF'} via Android Bridge`;
        detail = 'Hardware LED toggled via Android Bridge';
        actionKind = undefined;
        actionButtonLabel = undefined;
      }
    }

    return {
      id: action.id,
      title: label,
      detail,
      category: 'setting',
      intentUri,
      actionButtonLabel,
      actionKind,
      accessibilityPayload: payload,
      bridgeDispatched: bridged,
      autoLaunched: finalAutoLaunched,
    };
  }

  if (tool === 'manage_schedule_or_reminder') {
    const op = String(args.action || 'list').toLowerCase();
    const title = String(args.title || '').trim();
    const kind = String(args.kind || 'reminder') === 'schedule' ? 'schedule' : 'reminder';
    const scheduledTime = String(args.scheduledTime || '09:00 AM');
    const dateStr = String(args.dateStr || new Date().toISOString().slice(0, 10));
    const priority = String(args.priority || 'normal') === 'high' ? 'high' : 'normal';

    if (op === 'add' && title) {
      await deps.onAddReminder({ title, kind, scheduledTime, dateStr, priority });
    } else if (op === 'complete' && title) {
      const target = deps.reminders.find((r) => r.title.toLowerCase().includes(title.toLowerCase()));
      if (target) {
        await deps.onToggleReminder(target.id, true);
      }
    } else if (op === 'delete' && title) {
      const target = deps.reminders.find((r) => r.title.toLowerCase().includes(title.toLowerCase()));
      if (target) {
        await deps.onDeleteReminder(target.id);
      }
    }

    const payload: AccessibilityActionPayload = {
      action: 'SCHEDULE_OPERATION',
      params: { op, title, kind, scheduledTime, dateStr },
      timestamp: nowIso,
    };
    const bridged = await dispatchToAndroidBridge(deps.bridgeWebhookUrl, payload);

    return {
      id: action.id,
      title:
        op === 'add'
          ? `Added ${kind}: ${title}`
          : op === 'complete'
          ? `Completed: ${title}`
          : op === 'delete'
          ? `Removed: ${title}`
          : 'Checked daily schedule',
      detail: op === 'add' ? `${dateStr} at ${scheduledTime}` : `${deps.reminders.length} total items`,
      category: 'schedule',
      accessibilityPayload: payload,
      bridgeDispatched: bridged,
      autoLaunched: true,
    };
  }

  if (tool === 'save_contact') {
    const name = String(args.name || '').trim();
    const phone = String(args.phone || '').trim();
    const relation = String(args.relation || 'General').trim();
    if (name && phone) {
      await deps.onAddContact({ name, phone, relation });
    }
    const payload: AccessibilityActionPayload = {
      action: 'SAVE_CONTACT',
      params: { name, phone, relation },
      timestamp: nowIso,
    };
    return {
      id: action.id,
      title: `Saved Contact: ${name}`,
      detail: `${phone} · ${relation}`,
      category: 'contact',
      accessibilityPayload: payload,
      bridgeDispatched: false,
      autoLaunched: true,
    };
  }

  if (tool === 'set_wake_word') {
    const rawWord = String(args.wakeWord || '').trim();
    const cleaned = rawWord.replace(/[^a-zA-Z0-9\s-]/g, '').trim().replace(/\s+/g, ' ').slice(0, 40).toLowerCase();
    if (cleaned.length >= 2 && deps.onSetWakeWord) {
      await deps.onSetWakeWord(cleaned);
    }
    const payload: AccessibilityActionPayload = {
      action: 'SET_WAKE_WORD',
      params: { wakeWord: cleaned || 'ultron' },
      timestamp: nowIso,
    };
    return {
      id: action.id,
      title: `Wake Word Updated: ${cleaned || 'ultron'}`,
      detail: `Now responds when you say "${cleaned || 'ultron'}"`,
      category: 'setting',
      accessibilityPayload: payload,
      bridgeDispatched: false,
      autoLaunched: true,
    };
  }

  if (tool === 'interact_with_app') {
    const requestedApp = String(args.appName || 'Spotify').trim();
    const searchQuery = cleanExtractedMediaQuery(String(args.searchQuery || '')) || String(args.searchQuery || '').trim();
    let targetAction = String(args.targetAction || 'search').toLowerCase();
    const resultOffset = Number.isFinite(Number(args.resultOffset)) ? Math.max(0, Math.floor(Number(args.resultOffset))) : 0;
    const lower = requestedApp.toLowerCase();
    const matchedApp = findAndroidApp(lower);
    if (
      matchedApp?.key === 'instagram' &&
      (targetAction === 'search_and_play' || targetAction === 'play' || targetAction === 'play_video' || targetAction === 'play_reel')
    ) {
      targetAction = searchQuery ? 'play_video' : 'play_reel';
    }
    const isAutoPlay =
      targetAction === 'search_and_play' ||
      targetAction === 'play' ||
      targetAction === 'play_video' ||
      targetAction === 'play_reel';
    const isYouTubeTarget = matchedApp?.key === 'youtube' || matchedApp?.key === 'yt_music';

    let resolvedYt: ResolvedYouTubeVideoInfo | null = null;
    if (isYouTubeTarget && isAutoPlay && searchQuery) {
      resolvedYt = await resolveYouTubeVideo(searchQuery, resultOffset);
    }

    const isFollowUpPlayWithoutQuery = targetAction === 'play' && !searchQuery;
    const playSearchUrl = `https://play.google.com/store/search?q=${encodeURIComponent(requestedApp)}&c=apps`;
    const resolvedWatchUrl =
      resolvedYt?.videoId
        ? matchedApp?.key === 'yt_music'
          ? resolvedYt.musicWatchUrl || `https://music.youtube.com/watch?v=${resolvedYt.videoId}`
          : resolvedYt.watchUrl || `https://www.youtube.com/watch?v=${resolvedYt.videoId}&autoplay=1`
        : undefined;
    const intentUri = resolvedWatchUrl && matchedApp
      ? buildHttpsPackageIntent(resolvedWatchUrl, matchedApp.packageName)
      : matchedApp
      ? matchedApp.intentUri(searchQuery || undefined, isAutoPlay)
      : buildHttpsPackageIntent(playSearchUrl, 'com.android.vending');
    const fallbackUrl = resolvedWatchUrl
      ? resolvedWatchUrl
      : matchedApp
      ? getAppFallbackUrl(matchedApp, searchQuery || undefined)
      : playSearchUrl;

    const steps = ['OPEN_APP'];
    if (searchQuery) steps.push('NAVIGATE_OR_SEARCH');
    if (resolvedYt?.videoId) {
      steps.push('OPEN_DIRECT_VIDEO');
    } else if (isAutoPlay) {
      steps.push('PLAY_FIRST_RESULT');
    } else if (targetAction === 'like_latest_post') {
      steps.push('OPEN_LATEST_POST', 'CLICK_LIKE_BUTTON');
    } else if (targetAction === 'open_first_post') {
      steps.push('OPEN_LATEST_POST');
    } else if (targetAction && targetAction !== 'search') {
      steps.push(targetAction.toUpperCase());
    }

    const payload: AccessibilityActionPayload = {
      action: 'IN_APP_AUTOMATION',
      params: {
        appName: matchedApp?.label || requestedApp,
        packageName: matchedApp?.packageName || null,
        query: searchQuery || null,
        searchQuery: searchQuery || null,
        autoPlay: isAutoPlay,
        videoId: resolvedYt?.videoId || null,
        resolvedTitle: resolvedYt?.title || null,
        targetAction,
        steps,
      },
      intentUri,
      fallbackUrl,
      timestamp: nowIso,
    };

    const nativeA11yStatus = isNativeAccessibilityActive();
    const bridged = await dispatchToAndroidBridge(deps.bridgeWebhookUrl, payload);
    const appKey = matchedApp ? `app:${matchedApp.key}` : `app:${lower}`;
    const queryMatched = !searchQuery || Boolean(syncLaunchedKey?.includes(':q'));
    const alreadyLaunched = Boolean(
      !resolvedYt?.videoId &&
        queryMatched &&
        syncLaunchedKey &&
        (syncLaunchedKey === appKey || syncLaunchedKey === `${appKey}:q`)
    );
    const alreadyAttempted = Boolean(
      !resolvedYt?.videoId &&
        queryMatched &&
        syncLaunchedKey &&
        (syncLaunchedKey === `${appKey}:attempted` || syncLaunchedKey === `${appKey}:q:attempted`)
    );
    const launchRes: TriggerUriResult = bridged
      ? { opened: true, via: 'web_fallback' }
      : alreadyLaunched
      ? { opened: true, via: syncFast?.via || 'web_fallback' }
      : alreadyAttempted
      ? { opened: false, via: 'blocked' }
      : triggerUriActionDetailed(intentUri, fallbackUrl, {
          packageName: matchedApp?.packageName,
          query: searchQuery || undefined,
          autoPlay: isAutoPlay,
          targetAction,
          videoId: resolvedYt?.videoId,
        });

    const launchStatus: AppLaunchStatus = bridged
      ? 'bridged'
      : !matchedApp
      ? launchRes.opened
        ? 'unknown_app'
        : 'blocked'
      : launchRes.via;

    const needsAccessibilityTap =
      !resolvedYt?.videoId &&
      (targetAction === 'like_latest_post' ||
        targetAction === 'open_first_post' ||
        targetAction === 'play_video' ||
        targetAction === 'play_reel' ||
        (matchedApp?.key === 'spotify' && isAutoPlay) ||
        targetAction === 'tap_text' ||
        isFollowUpPlayWithoutQuery);
    const nativeWithA11yOn = launchStatus === 'native_intent' && nativeA11yStatus === true;
    const nativeNeedsA11y =
      launchStatus === 'native_intent' && nativeA11yStatus === false && needsAccessibilityTap;
    const automationReady = bridged || nativeWithA11yOn || Boolean(resolvedYt?.videoId && launchRes.opened);

    const label = matchedApp?.label || requestedApp;
    const durationTag = resolvedYt?.duration ? ` (${resolvedYt.duration})` : '';
    let detail = 'Launched on your device';
    if (resolvedYt?.title && launchRes.opened) {
      detail = `Playing "${resolvedYt.title}"${durationTag} directly on ${label}`;
    } else if (resolvedYt?.title && !launchRes.opened) {
      detail = `Found "${resolvedYt.title}"${durationTag} · Browser blocked popup—tap Play below`;
    } else if (bridged) {
      detail = `Dispatched steps (${steps.join(' -> ')}) to Android Accessibility Bridge`;
    } else if (!launchRes.opened) {
      detail = 'Browser blocked popup · Tap Open below or allow pop-ups';
    } else if (nativeNeedsA11y) {
      detail = `Opened ${label}. Turn ON Ultron Accessibility Service in Android Settings so Ultron can automatically tap and ${targetAction === 'like_latest_post' ? 'like the latest post' : 'play the first result'}.`;
    } else if (nativeWithA11yOn && targetAction === 'like_latest_post') {
      detail = `Opened ${label} profile and queued automatic tap on latest post + Like.`;
    } else if (nativeWithA11yOn && isAutoPlay) {
      detail = searchQuery
        ? `Opened ${label} for "${searchQuery}" and queued auto-play tap.`
        : `Switched to ${label} and tapping the first result to play.`;
    } else if (needsAccessibilityTap && !automationReady) {
      detail =
        targetAction === 'like_latest_post'
          ? `Opened ${searchQuery ? `@${searchQuery.replace(/\s+/g, '')} on ` : ''}${label}. Web browsers cannot tap Like inside Instagram—use the Ultron Android APK with Accessibility enabled.`
          : `Opened ${label}. Auto-selecting and playing a result from the screen requires the Ultron Android APK with Accessibility enabled.`;
    } else if (isAutoPlay) {
      detail = `Opened ${label}${searchQuery ? ` for "${searchQuery}"` : ''}`;
    }

    return {
      id: action.id,
      title: resolvedYt?.title
        ? `${launchRes.opened ? 'Playing' : 'Play'} "${resolvedYt.title}"`
        : automationReady
        ? targetAction === 'like_latest_post'
          ? `Liking latest post on ${label}`
          : isAutoPlay
          ? `Playing ${searchQuery ? `"${searchQuery}" ` : ''}on ${label}`
          : `${label} Automation Active`
        : launchRes.opened
        ? nativeNeedsA11y
          ? `Enable Accessibility to finish in ${label}`
          : `Opened ${label}${searchQuery ? ` (${searchQuery})` : ''}`
        : `Could not auto-open ${label}`,
      detail,
      category: 'accessibility',
      intentUri,
      fallbackUrl,
      actionButtonLabel: nativeNeedsA11y ? 'Enable Accessibility' : resolvedYt?.title ? `Play on ${label}` : `Open ${label}`,
      actionKind: nativeNeedsA11y ? 'open_accessibility_settings' : undefined,
      accessibilityPayload: payload,
      bridgeDispatched: bridged,
      autoLaunched: automationReady || (!needsAccessibilityTap && Boolean(matchedApp) && launchRes.opened),
      launchStatus,
      appLabel: label,
      searchQuery: searchQuery || undefined,
      resolvedTitle: resolvedYt?.title,
      resolvedVideoId: resolvedYt?.videoId,
    };
  }

  if (tool === 'accessibility_gesture') {
    const gesture = String(args.gesture || 'home').toLowerCase();
    const gestureMap: Record<string, string> = {
      home: 'GLOBAL_ACTION_HOME',
      back: 'GLOBAL_ACTION_BACK',
      recents: 'GLOBAL_ACTION_RECENTS',
      notifications: 'GLOBAL_ACTION_NOTIFICATIONS',
      quick_settings: 'GLOBAL_ACTION_QUICK_SETTINGS',
      lock_screen: 'GLOBAL_ACTION_LOCK_SCREEN',
      take_screenshot: 'GLOBAL_ACTION_TAKE_SCREENSHOT',
      read_screen: 'READ_ACTIVE_WINDOW_TREE',
      scroll_down: 'SCROLL_DOWN',
      scroll_up: 'SCROLL_UP',
      like_current_video: 'LIKE_CURRENT_VIDEO',
    };
    const mapped = gestureMap[gesture] || 'GLOBAL_ACTION_HOME';
    const payload: AccessibilityActionPayload = {
      action: mapped,
      params: { gesture, targetText: args.targetText ?? null },
      timestamp: nowIso,
    };

    if (gesture === 'take_screenshot') {
      if (isNativeScreenshotBridgeAvailable()) {
        const took = takeNativeSystemScreenshot();
        if (took) {
          return {
            id: action.id,
            title: 'Screenshot Captured',
            detail: 'Screenshot taken on your phone and saved to your gallery.',
            category: 'accessibility',
            accessibilityPayload: payload,
            bridgeDispatched: true,
            autoLaunched: true,
          };
        }
        return {
          id: action.id,
          title: 'Enable Accessibility for Screenshot',
          detail:
            'Turn on Ultron Accessibility Service in Android Settings so I can take a system screenshot.',
          category: 'accessibility',
          actionKind: 'open_accessibility_settings',
          actionButtonLabel: 'Enable Accessibility',
          accessibilityPayload: payload,
          bridgeDispatched: false,
          autoLaunched: false,
        };
      }

      if (isWebDisplayCaptureSupported()) {
        try {
          const frame = await captureWebScreenFrame();
          if (frame.previewDataUrl) {
            const filename = `ultron-screenshot-${Date.now()}.jpg`;
            const a = document.createElement('a');
            a.href = frame.previewDataUrl;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            return {
              id: action.id,
              title: 'Screenshot Saved',
              detail: `Captured your screen and downloaded ${filename}.`,
              category: 'accessibility',
              accessibilityPayload: payload,
              bridgeDispatched: false,
              autoLaunched: true,
            };
          }
        } catch (err) {
          return {
            id: action.id,
            title: 'Screenshot Cancelled',
            detail:
              err instanceof Error
                ? err.message
                : 'Screen capture permission was denied or cancelled.',
            category: 'accessibility',
            accessibilityPayload: payload,
            bridgeDispatched: false,
            autoLaunched: false,
          };
        }
      }

      const bridged = await dispatchToAndroidBridge(deps.bridgeWebhookUrl, payload);
      return {
        id: action.id,
        title: 'Screenshot',
        detail: bridged
          ? 'Dispatched screenshot command to your Android Bridge.'
          : 'Screen capture is not supported in this browser. Install the Ultron APK with Accessibility enabled for one-command phone screenshots.',
        category: 'accessibility',
        accessibilityPayload: payload,
        bridgeDispatched: bridged,
        autoLaunched: bridged,
      };
    }

    if (gesture === 'scroll_down' || gesture === 'scroll_up' || gesture === 'like_current_video') {
      const label =
        gesture === 'like_current_video'
          ? 'Like Video'
          : gesture === 'scroll_up'
            ? 'Previous Reel / Scroll Up'
            : 'Next Reel / Scroll Down';
      if (isNativeMediaGestureBridgeAvailable()) {
        const ok = performNativeMediaGesture(gesture);
        if (ok) {
          return {
            id: action.id,
            title: label,
            detail:
              gesture === 'like_current_video'
                ? 'Returning to the video and liking it.'
                : gesture === 'scroll_up'
                  ? 'Returning to the video and scrolling back.'
                  : 'Returning to the video and scrolling to the next one.',
            category: 'accessibility',
            accessibilityPayload: payload,
            bridgeDispatched: true,
            autoLaunched: true,
          };
        }
        return {
          id: action.id,
          title: 'Enable Accessibility for Video Controls',
          detail:
            'Turn on Ultron Accessibility Service in Android Settings so I can scroll Reels/Shorts and like the video you are watching.',
          category: 'accessibility',
          actionKind: 'open_accessibility_settings',
          actionButtonLabel: 'Enable Accessibility',
          accessibilityPayload: payload,
          bridgeDispatched: false,
          autoLaunched: false,
        };
      }

      const bridged = await dispatchToAndroidBridge(deps.bridgeWebhookUrl, payload);
      return {
        id: action.id,
        title: label,
        detail: bridged
          ? `Dispatched ${label.toLowerCase()} to your Android Bridge.`
          : 'On-screen scrolling and liking require the updated Ultron APK with Accessibility Service enabled.',
        category: 'accessibility',
        accessibilityPayload: payload,
        bridgeDispatched: bridged,
        autoLaunched: bridged,
      };
    }

    const bridged = await dispatchToAndroidBridge(deps.bridgeWebhookUrl, payload);
    return {
      id: action.id,
      title: `Accessibility Action: ${mapped}`,
      detail: bridged
        ? 'Dispatched to your connected Android Bridge'
        : 'Queued for Android AccessibilityService bridge (connect webhook in Bridge settings)',
      category: 'accessibility',
      accessibilityPayload: payload,
      bridgeDispatched: bridged,
      autoLaunched: bridged,
    };
  }

  if (tool === 'get_weather') {
    const location = typeof args.location === 'string' ? args.location.trim() : '';
    const weather = await fetchLiveWeather(location || undefined);
    const payload: AccessibilityActionPayload = {
      action: 'GET_WEATHER',
      params: { location: location || weather.locationName || null },
      timestamp: nowIso,
    };
    return {
      id: action.id,
      title: weather.ok
        ? `Weather · ${weather.locationName}: ${weather.temperatureC}°C`
        : 'Weather Unavailable',
      detail: weather.summary,
      category: 'weather',
      accessibilityPayload: payload,
      bridgeDispatched: false,
      autoLaunched: weather.ok,
    };
  }

  return {
    id: action.id,
    title: `Action: ${tool}`,
    detail: JSON.stringify(args),
    category: 'accessibility',
    accessibilityPayload: {
      action: tool.toUpperCase(),
      params: args,
      timestamp: nowIso,
    },
    bridgeDispatched: false,
    autoLaunched: false,
  };
}

export const KOTLIN_ACCESSIBILITY_SNIPPET = `// JarvisAccessibilityService.kt — Companion Android AccessibilityService
package com.jarvis.assistant

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.AlarmClock
import android.provider.ContactsContract
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

class JarvisAccessibilityService : AccessibilityService() {

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {}

  override fun onInterrupt() {}

  fun executeJarvisCommand(action: String, param: String?, extraText: String? = null) {
    when (action) {
      "GLOBAL_ACTION_HOME" -> performGlobalAction(GLOBAL_ACTION_HOME)
      "GLOBAL_ACTION_BACK" -> performGlobalAction(GLOBAL_ACTION_BACK)
      "GLOBAL_ACTION_RECENTS" -> performGlobalAction(GLOBAL_ACTION_RECENTS)
      "GLOBAL_ACTION_NOTIFICATIONS" -> performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS)
      "GLOBAL_ACTION_QUICK_SETTINGS" -> performGlobalAction(GLOBAL_ACTION_QUICK_SETTINGS)
      "GLOBAL_ACTION_LOCK_SCREEN" -> performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)
      "GLOBAL_ACTION_TAKE_SCREENSHOT" -> performGlobalAction(GLOBAL_ACTION_TAKE_SCREENSHOT)
      "DIAL_CALL" -> {
        val number = param?.takeIf { it.isNotBlank() } ?: extraText?.let { lookupContactNumber(it) }
        if (!number.isNullOrBlank()) {
          startActivity(Intent(Intent.ACTION_CALL, Uri.parse("tel:$number")).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          })
        }
      }
      "LAUNCH_APP" -> {
        val byPkg = param?.let { packageManager.getLaunchIntentForPackage(it) }
        val byName = byPkg ?: extraText?.let { target ->
          packageManager.getInstalledApplications(0)
            .firstOrNull { packageManager.getApplicationLabel(it).toString().contains(target, ignoreCase = true) }
            ?.let { packageManager.getLaunchIntentForPackage(it.packageName) }
        }
        byName?.apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }?.let { startActivity(it) }
      }
      "SET_TIMER" -> {
        val secs = param?.toIntOrNull() ?: 60
        startActivity(Intent(AlarmClock.ACTION_SET_TIMER).apply {
          putExtra(AlarmClock.EXTRA_LENGTH, secs)
          putExtra(AlarmClock.EXTRA_MESSAGE, extraText ?: "Jarvis Timer")
          putExtra(AlarmClock.EXTRA_SKIP_UI, true)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        })
      }
      "IN_APP_AUTOMATION" -> {
        if (param != null) {
          startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(param)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          })
        }
        Handler(Looper.getMainLooper()).postDelayed({
          clickNodeByDescription("Like")
        }, 2500)
      }
    }
  }

  private fun lookupContactNumber(nameQuery: String): String? {
    val cursor = contentResolver.query(
      ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
      arrayOf(
        ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
        ContactsContract.CommonDataKinds.Phone.NUMBER
      ),
      "\${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} LIKE ?",
      arrayOf("%$nameQuery%"),
      null
    )
    cursor?.use {
      if (it.moveToFirst()) return it.getString(1)
    }
    return null
  }

  private fun clickNodeByDescription(desc: String): Boolean {
    val root = rootInActiveWindow ?: return false
    val queue = ArrayDeque<AccessibilityNodeInfo>()
    queue.add(root)
    while (queue.isNotEmpty()) {
      val node = queue.removeFirst()
      val cd = node.contentDescription?.toString() ?: ""
      val txt = node.text?.toString() ?: ""
      if (cd.equals(desc, ignoreCase = true) || txt.equals(desc, ignoreCase = true)) {
        if (node.isClickable) return node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
        node.parent?.let { if (it.isClickable) return it.performAction(AccessibilityNodeInfo.ACTION_CLICK) }
      }
      for (i in 0 until node.childCount) {
        node.getChild(i)?.let { queue.add(it) }
      }
    }
    return false
  }
}`;
