import { Camera, Download, Flashlight, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

interface CameraModalProps {
  open: boolean;
  onClose: () => void;
}

export function CameraModal({ open, onClose }: CameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setError(null);
      setCapturedUrl(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera API is unavailable in this browser.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: mode } },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        const track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
          setTorchSupported(Boolean(caps.torch));
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Camera permission denied.';
        setError(
          msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('notallowed')
            ? 'Camera access blocked. Allow Camera permission in Chrome settings or open Full Mode.'
            : msg
        );
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (open) {
      startCamera(facingMode);
    } else {
      stopStream();
    }
    return () => {
      stopStream();
    };
  }, [open, facingMode, startCamera, stopStream]);

  if (!open) return null;

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    setCapturedUrl(dataUrl);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Jarvis Live Camera"
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-3xl bg-[#0D121C] border border-sky-400/25 overflow-hidden shadow-2xl">
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Camera className="w-4 h-4 text-sky-400" />
            <span>Jarvis Camera</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close camera"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-[#141B29] text-slate-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative bg-black aspect-[3/4] max-h-[65vh] w-full flex items-center justify-center overflow-hidden">
          {error ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-sm text-rose-300">{error}</p>
              <button
                type="button"
                onClick={() => startCamera(facingMode)}
                className="min-h-[40px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white"
              >
                Retry Camera
              </button>
            </div>
          ) : capturedUrl ? (
            <img src={capturedUrl} alt="Captured photo" className="w-full h-full object-contain" />
          ) : (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover"
            />
          )}
        </div>

        <div className="px-4 py-3.5 bg-[#0B101B] border-t border-white/[0.08] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
            className="min-h-[44px] px-3.5 rounded-xl bg-[#141B29] hover:bg-[#1B2436] text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            <RefreshCw className="w-4 h-4 text-sky-400" />
            Flip
          </button>

          {capturedUrl ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCapturedUrl(null)}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#141B29] text-xs font-medium text-slate-200"
              >
                Retake
              </button>
              <a
                href={capturedUrl}
                download={`jarvis_photo_${Date.now()}.jpg`}
                className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                Save
              </a>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleCapture}
              disabled={Boolean(error)}
              aria-label="Capture photo"
              className="w-14 h-14 rounded-full border-4 border-sky-400/70 bg-white/90 hover:bg-white disabled:opacity-40 transition-transform active:scale-95"
            />
          )}

          <button
            type="button"
            onClick={handleToggleTorch}
            disabled={!torchSupported || Boolean(capturedUrl)}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs font-medium flex items-center gap-1.5 ${
              torchOn
                ? 'bg-amber-500 text-slate-950'
                : 'bg-[#141B29] text-slate-200 disabled:opacity-40'
            }`}
          >
            <Flashlight className="w-4 h-4" />
            Flash
          </button>
        </div>
      </div>
    </div>
  );
}
