import { LIMITS } from "@rcic/shared";
import { api, uploadBlob } from "./api";

/** Downscale to ≤2048px before upload so huge photos don't tank render perf. */
export async function downscaleImage(
  file: File,
): Promise<{ blob: Blob; mime: string; w: number; h: number }> {
  const bitmap = await createImageBitmap(file);
  const max = LIMITS.MAX_IMAGE_DIMENSION;
  const ratio = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * ratio);
  const h = Math.round(bitmap.height * ratio);
  if (ratio === 1 && file.size < LIMITS.MAX_IMAGE_BYTES) {
    return { blob: file, mime: file.type, w, h };
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("encode failed"))),
      "image/webp",
      0.9,
    ),
  );
  return { blob, mime: "image/webp", w, h };
}

export async function uploadImageFile(
  file: File,
  roomSlug: string,
): Promise<{ url: string; w: number; h: number }> {
  const { blob, mime, w, h } = await downscaleImage(file);
  const presign = await api.presign({
    roomSlug,
    kind: "image",
    mime,
    size: blob.size,
  });
  await uploadBlob(presign.uploadUrl, blob, mime);
  return { url: presign.publicUrl, w, h };
}

export async function uploadAudioBlob(
  blob: Blob,
  roomSlug: string,
): Promise<string> {
  const mime = blob.type.split(";")[0] || "audio/webm";
  const presign = await api.presign({
    roomSlug,
    kind: "audio",
    mime,
    size: blob.size,
  });
  await uploadBlob(presign.uploadUrl, blob, mime);
  return presign.publicUrl;
}

export function pickMimeForRecorder(): string {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  for (const c of candidates) {
    if (
      typeof MediaRecorder !== "undefined" &&
      MediaRecorder.isTypeSupported(c)
    )
      return c;
  }
  return "";
}
