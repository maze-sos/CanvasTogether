import { useEffect, useState } from "react";

const cache = new Map<string, HTMLImageElement>();

/**
 * Image loader with crossOrigin=anonymous — REQUIRED so canvas PNG export is
 * not tainted by cross-origin (R2/MinIO) images.
 */
export function useLoadedImage(url: string): HTMLImageElement | null {
  const [img, setImg] = useState<HTMLImageElement | null>(
    cache.get(url) ?? null,
  );

  useEffect(() => {
    if (!url) return;
    const cached = cache.get(url);
    if (cached) {
      setImg(cached);
      return;
    }
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => {
      cache.set(url, el);
      setImg(el);
    };
    el.src = url;
    return () => {
      el.onload = null;
    };
  }, [url]);

  return img;
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  const cached = cache.get(url);
  if (cached) return Promise.resolve(cached);
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => {
      cache.set(url, el);
      resolve(el);
    };
    el.onerror = reject;
    el.src = url;
  });
}
