export interface CapturedScreenContext {
  ok: boolean;
  serviceActive?: boolean;
  source: 'native' | 'web_display' | 'upload';
  packageName?: string;
  screenText?: string;
  imageBase64?: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  previewDataUrl?: string;
  capturedAtMs?: number;
}

interface NativeScreenBridge {
  isScreenReadSupported?: () => boolean;
  captureScreenNow?: () => boolean;
  getCapturedScreenContext?: (maxAgeMs: number) => string;
  openAccessibilitySettings?: () => boolean;
}

function getNativeScreenBridge(): NativeScreenBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { UltronNative?: NativeScreenBridge }).UltronNative;
}

export function isNativeScreenBridgeAvailable(): boolean {
  const native = getNativeScreenBridge();
  return Boolean(native?.getCapturedScreenContext);
}

export function isNativeScreenServiceActive(): boolean {
  const native = getNativeScreenBridge();
  if (!native?.isScreenReadSupported) return false;
  try {
    return Boolean(native.isScreenReadSupported());
  } catch {
    return false;
  }
}

export function getNativeCapturedScreen(maxAgeMs = 150_000): CapturedScreenContext | null {
  const native = getNativeScreenBridge();
  if (!native?.getCapturedScreenContext) return null;
  try {
    const raw = native.getCapturedScreenContext(maxAgeMs);
    const parsed = JSON.parse(raw) as {
      ok?: boolean;
      serviceActive?: boolean;
      packageName?: string;
      screenText?: string;
      imageBase64?: string;
      mimeType?: string;
      capturedAtMs?: number;
    };
    const img = typeof parsed.imageBase64 === 'string' ? parsed.imageBase64.trim() : '';
    const txt = typeof parsed.screenText === 'string' ? parsed.screenText.trim() : '';
    const mimeType =
      parsed.mimeType === 'image/png' || parsed.mimeType === 'image/webp'
        ? parsed.mimeType
        : 'image/jpeg';
    return {
      ok: Boolean(parsed.ok && (img || txt)),
      serviceActive: Boolean(parsed.serviceActive),
      source: 'native',
      packageName: parsed.packageName || undefined,
      screenText: txt || undefined,
      imageBase64: img || undefined,
      mimeType,
      previewDataUrl: img ? `data:${mimeType};base64,${img}` : undefined,
      capturedAtMs: parsed.capturedAtMs,
    };
  } catch {
    return null;
  }
}

export function triggerNativeScreenCapture(): boolean {
  const native = getNativeScreenBridge();
  if (!native?.captureScreenNow) return false;
  try {
    return Boolean(native.captureScreenNow());
  } catch {
    return false;
  }
}

export function isWebDisplayCaptureSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function'
  );
}

function drawSourceToCompressedJpeg(
  source: HTMLVideoElement | HTMLImageElement,
  naturalW: number,
  naturalH: number,
  maxSide = 1280,
  quality = 0.78
): { base64: string; previewDataUrl: string } {
  const largest = Math.max(naturalW, naturalH, 1);
  const scale = largest > maxSide ? maxSide / largest : 1;
  const targetW = Math.max(1, Math.round(naturalW * scale));
  const targetH = Math.max(1, Math.round(naturalH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas to capture screen.');
  }
  ctx.drawImage(source, 0, 0, targetW, targetH);
  const previewDataUrl = canvas.toDataURL('image/jpeg', quality);
  const commaIdx = previewDataUrl.indexOf(',');
  return {
    base64: commaIdx >= 0 ? previewDataUrl.slice(commaIdx + 1) : previewDataUrl,
    previewDataUrl,
  };
}

export async function captureWebScreenFrame(): Promise<CapturedScreenContext> {
  if (!isWebDisplayCaptureSupported()) {
    throw new Error('Screen sharing is not supported in this browser. Select a screenshot image instead.');
  }
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: false,
  });
  try {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();

    // Wait briefly so the first compositor frame is non-blank
    await new Promise((resolve) => setTimeout(resolve, 180));

    const w = video.videoWidth || 1280;
    const h = video.videoHeight || 720;
    const { base64, previewDataUrl } = drawSourceToCompressedJpeg(video, w, h, 1280, 0.78);
    return {
      ok: true,
      source: 'web_display',
      imageBase64: base64,
      mimeType: 'image/jpeg',
      previewDataUrl,
      capturedAtMs: Date.now(),
    };
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}

export async function compressImageFileToScreenContext(file: File): Promise<CapturedScreenContext> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image.'));
      el.src = objectUrl;
    });
    const { base64, previewDataUrl } = drawSourceToCompressedJpeg(
      img,
      img.naturalWidth || img.width || 1280,
      img.naturalHeight || img.height || 720,
      1280,
      0.8
    );
    return {
      ok: true,
      source: 'upload',
      imageBase64: base64,
      mimeType: 'image/jpeg',
      previewDataUrl,
      capturedAtMs: Date.now(),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function isScreenQuestionCommand(command: string): boolean {
  const lower = command.trim().toLowerCase();
  if (!lower) return false;
  return (
    // Explicit summarization requests (including common STT/spelling variants like "samarize")
    /\b(?:summari[sz]e|sumari[sz]e|samari[sz]e|sammari[sz]e|sum\s+up|tl;?dr|brief\s+summary|short\s+summary|give\s+(?:me\s+)?a\s+summary|make\s+a\s+summary|key\s+points|main\s+points|takeaways|in\s+short|in\s+brief)\b/.test(
      lower
    ) ||
    // Reading / explaining / translating / analyzing content on screen or online
    /\b(?:read|scan|look\s+at|check|see|analyze|analyse|describe|explain|translate|solve|answer|what\s+is|what'?s)\b.*\b(?:my\s+|the\s+|this\s+)?(?:screen|screenshot|display|page|webpage|web\s+page|paragraph|paragraphs|article|text|passage|section|story|blog|news|content|chapter|excerpt|post|essay|notes|document|pdf|this\s+question|what\s+i'?m\s+(?:watching|reading)|what\s+i\s+am\s+(?:watching|reading))\b/.test(
      lower
    ) ||
    /\b(?:from|on|in)\s+(?:the|my|this)\s+(?:screen|screenshot|display|page|webpage|paragraph|article|text)\b/.test(
      lower
    ) ||
    /\bwhat(?:'s|\s+is)\s+(?:on|showing\s+on|happening\s+on|written\s+on)\s+(?:my|the|this)\s+(?:screen|page|paragraph|article)\b/.test(
      lower
    ) ||
    /\bwhat\s+(?:am\s+i|i\s+am)\s+(?:watching|looking\s+at|seeing|reading)\b/.test(lower) ||
    /\b(?:who\s+is\s+(?:this|that)\s+on\s+(?:my|the)\s+screen|what\s+does\s+(?:my|the|this)\s+(?:screen|paragraph|article|text|page)\s+say)\b/.test(
      lower
    )
  );
}

export async function askAboutScreen(params: {
  question: string;
  screen: CapturedScreenContext;
  wakeWord?: string;
  voiceTone?: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
}): Promise<{ reply: string; usedImage: boolean; usedText: boolean }> {
  const resp = await fetch('/api/screen-qa', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question: params.question,
      imageBase64: params.screen.imageBase64,
      mimeType: params.screen.mimeType,
      screenText: params.screen.screenText,
      packageName: params.screen.packageName,
      wakeWord: params.wakeWord,
      voiceTone: params.voiceTone,
      history: params.history,
    }),
  });
  const data = (await resp.json()) as {
    reply?: string;
    usedImage?: boolean;
    usedText?: boolean;
    error?: string;
  };
  if (!resp.ok || data.error) {
    throw new Error(data.error || `Screen analysis error (${resp.status})`);
  }
  return {
    reply: (data.reply || 'Done.').trim(),
    usedImage: Boolean(data.usedImage),
    usedText: Boolean(data.usedText),
  };
}
