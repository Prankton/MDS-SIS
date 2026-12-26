import React, { useEffect, useState } from 'react';
import { ImageOff, CloudUpload } from 'lucide-react';
import { getQueuedMedia, MEDIA_QUEUE_EVENT } from '../utils/offlineMediaQueue.js';

export default function QueuedImage({
  src,
  queueId,
  alt = 'Foto',
  className = 'w-full h-32 object-cover rounded-xl',
  fallbackText = 'Tidak ada foto',
}) {
  const [remoteFailed, setRemoteFailed] = useState(false);
  const [localUrl, setLocalUrl] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    setRemoteFailed(false);
  }, [src]);

  useEffect(() => {
    function handleQueueEvent() {
      setTick((t) => t + 1);
    }
    window.addEventListener(MEDIA_QUEUE_EVENT, handleQueueEvent);
    return () => window.removeEventListener(MEDIA_QUEUE_EVENT, handleQueueEvent);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let createdUrl = '';

    async function loadLocal() {
      if ((src && !remoteFailed) || !queueId) {
        setLocalUrl('');
        return;
      }
      const record = await getQueuedMedia(queueId);
      if (!cancelled && record?.blob) {
        createdUrl = URL.createObjectURL(record.blob);
        setLocalUrl(createdUrl);
      } else if (!cancelled) {
        setLocalUrl('');
      }
    }

    loadLocal();

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [src, remoteFailed, queueId, tick]);

  if (src && !remoteFailed) {
    return (
      <img
        src={src}
        alt={alt}
        className={className}
        loading="lazy"
        onError={() => setRemoteFailed(true)}
      />
    );
  }

  if (localUrl) {
    return (
      <div className="relative overflow-hidden rounded-xl">
        <img src={localUrl} alt={alt} className={className} />
        <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/95 text-white text-[10px] font-semibold shadow">
          <CloudUpload className="w-3 h-3" />
          Antrean
        </span>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col items-center justify-center bg-slate-100 text-slate-400 text-xs rounded-xl ${className}`}
    >
      <ImageOff className="w-5 h-5 mb-1" />
      <span>{fallbackText}</span>
    </div>
  );
}
