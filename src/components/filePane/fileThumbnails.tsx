import React, { useEffect, useRef, useState } from 'react';
import type { FileItem } from '../../types';
import { getFileExtension } from '../../utils/fileSystem';
import { isTauriDesktop, loadNativeImageThumbnail, loadNativeMediaPreviewUrl, type NativePreviewHandle } from '../../utils/nativeFileSystem';

export function ImageFileThumbnail({
  item,
  fallback,
  className = 'h-20 w-full',
  fit = 'cover',
  framed = true,
}: {
  item: FileItem;
  fallback: React.ReactNode;
  className?: string;
  fit?: 'cover' | 'contain';
  /* The framed look doubles as the loading placeholder; the grid views draw previews edge to
     edge like Explorer, so they opt out of the frame. */
  framed?: boolean;
}) {
  const [source, setSource] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    let requested = false;
    setSource(null);

    const loadThumbnail = async () => {
      if (requested) return;
      requested = true;
      try {
        if (item.handle && 'getFile' in item.handle) {
          const file = await (item.handle as FileSystemFileHandle).getFile();
          if (cancelled || file.size > 64 * 1024 * 1024) return;
          objectUrl = URL.createObjectURL(file);
          setSource(objectUrl);
          return;
        }
        if (isTauriDesktop()) {
          const thumbnail = await loadNativeImageThumbnail(item.path);
          if (!cancelled) setSource(thumbnail);
        }
      } catch {
        // Some image formats or protected files cannot provide a preview.
      }
    };

    if (typeof IntersectionObserver === 'undefined') {
      void loadThumbnail();
    } else {
      const observer = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          void loadThumbnail();
          observer.disconnect();
        }
      });
      observer.observe(container);
      return () => {
        cancelled = true;
        observer.disconnect();
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      };
    }

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item.handle, item.path]);

  return (
    <div ref={containerRef} className={`flex ${className} items-center justify-center ${framed ? 'overflow-hidden rounded-md border border-neutral-700/70 bg-neutral-900/80' : 'overflow-hidden rounded-lg'}`}>
      {source
        ? <img src={source} alt={item.name} loading="lazy" decoding="async" className={`h-full w-full ${fit === 'contain' ? 'object-contain' : 'object-cover'}`} />
        : <div className="scale-150">{fallback}</div>}
    </div>
  );
}

/* When the Shell has no thumbnail for a video (a codec Windows lacks, a provider error), the
   webview's own decoder can still read the file: authorize it through the asset protocol,
   seek near the start, and draw one frame to a canvas. The asset protocol answers with the
   webview's exact origin in Access-Control-Allow-Origin, so the canvas stays readable. The
   Shell thumbnail wins whenever one exists; this only fills the gap. */
const VIDEO_FRAME_CACHE_LIMIT = 64;
const videoFrameCache = new Map<string, string>();
const VIDEO_FRAME_DECODERS = 4;
let activeVideoFrameJobs = 0;
const pendingVideoFrameJobs: Array<() => void> = [];

function extractVideoFrame(url: string): Promise<string | null> {
  return new Promise(resolve => {
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    let settled = false;
    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      video.removeAttribute('src');
      video.load();
      resolve(result);
    };
    const timeout = window.setTimeout(() => finish(null), 12_000);
    video.addEventListener('error', () => finish(null));
    video.addEventListener('loadedmetadata', () => {
      const duration = video.duration;
      const target = Number.isFinite(duration) && duration > 0 ? Math.min(duration * 0.1, 3) : 0.5;
      try {
        video.currentTime = target;
      } catch {
        finish(null);
      }
    });
    video.addEventListener('seeked', () => {
      try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(256 / video.videoWidth, 256 / video.videoHeight, 1);
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) return finish(null);
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        finish(canvas.toDataURL('image/jpeg', 0.85));
      } catch {
        finish(null);
      }
    });
    video.src = url;
  });
}

async function extractVideoFrameBounded(url: string): Promise<string | null> {
  // Bound the burst: a large never-cached folder would otherwise decode dozens of videos at
  // once in the webview.
  if (activeVideoFrameJobs >= VIDEO_FRAME_DECODERS) {
    await new Promise<void>(resolve => pendingVideoFrameJobs.push(resolve));
  }
  activeVideoFrameJobs += 1;
  try {
    return await extractVideoFrame(url);
  } finally {
    activeVideoFrameJobs -= 1;
    pendingVideoFrameJobs.shift()?.();
  }
}

export function VideoFrameThumbnail({
  item,
  shellThumbnail,
  fallback,
  className,
}: {
  item: FileItem;
  shellThumbnail: string | undefined;
  fallback: React.ReactNode;
  className?: string;
}) {
  const [frame, setFrame] = useState<string | null>(null);
  useEffect(() => {
    if (shellThumbnail || item.type !== 'video' || !item.path) return;
    const cacheKey = `${item.path.toLowerCase()}\u0000${item.modifiedAtMs ?? ''}`;
    const cached = videoFrameCache.get(cacheKey);
    if (cached) {
      setFrame(cached);
      return;
    }
    let cancelled = false;
    let previewHandle: NativePreviewHandle | null = null;
    void (async () => {
      try {
        if (!isTauriDesktop()) return;
        const handle = await loadNativeMediaPreviewUrl(item.path);
        previewHandle = handle;
        if (cancelled) return;
        const extracted = await extractVideoFrameBounded(handle.url);
        if (!cancelled && extracted) {
          if (videoFrameCache.size >= VIDEO_FRAME_CACHE_LIMIT) {
            const oldestKey = videoFrameCache.keys().next().value;
            if (oldestKey) videoFrameCache.delete(oldestKey);
          }
          videoFrameCache.set(cacheKey, extracted);
          setFrame(extracted);
        }
      } catch {
        // No shell thumbnail and no decodable frame: the fallback glyph stays.
      } finally {
        if (previewHandle) {
          const handle = previewHandle;
          previewHandle = null;
          void handle.release();
        }
      }
    })();
    return () => { cancelled = true; };
  }, [item.modifiedAtMs, item.path, item.type, shellThumbnail]);

  if (shellThumbnail) {
    return <img src={shellThumbnail} alt="" aria-hidden="true" draggable={false} className={`h-full w-full object-cover ${className ?? ''}`} />;
  }
  return frame
    ? <img src={frame} alt="" aria-hidden="true" draggable={false} className={`h-full w-full object-cover ${className ?? ''}`} />
    : <>{fallback}</>;
}

/* Image formats the bundled decoder cannot read but Windows usually has a thumbnail provider
   for; they go to the Shell pipeline instead of the local image decoder. */
export const SHELL_PREVIEW_IMAGE_EXTENSIONS = new Set(['avif', 'heic', 'heif']);

export function isShellThumbnailCandidate(item: FileItem): boolean {
  if (item.recycleBinId || !item.path) return false;
  if (item.isFolder) return true;
  if (item.type === 'video' || item.type === 'document') return true;
  if (item.type === 'image') return SHELL_PREVIEW_IMAGE_EXTENSIONS.has(getFileExtension(item.name));
  // Album art for audio files, and provider-dependent previews for formats the type detector
  // does not know (PSD, camera RAW, STL...). The Shell fails fast when no provider exists and
  // the row falls back to its icon, so the wide net costs little.
  if (item.type === 'audio' || item.type === 'unknown') return true;
  return false;
}
