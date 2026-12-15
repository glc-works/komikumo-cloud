const NATURAL_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function sortFilesNaturally<T extends { name: string }>(files: readonly T[]): T[] {
  return [...files].sort((a, b) => NATURAL_COLLATOR.compare(a.name, b.name));
}

export function isSupportedImageFile(file: File): boolean {
  const type = (file.type || "").toLowerCase();
  if (
    type === "image/jpeg" ||
    type === "image/png" ||
    type === "image/webp" ||
    type === "image/gif" ||
    type === "image/avif"
  ) {
    return true;
  }
  return /\.(jpe?g|png|webp|gif|avif)$/i.test(file.name);
}

/**
 * Downscales oversized non-GIF images (> 2 MB or > 1800px wide) to WebP/JPEG client-side
 * so chapter uploads stay fast and comfortably below the 6 MiB API limit.
 */
export async function prepareImageForUpload(file: File): Promise<Blob> {
  const type = (file.type || "").toLowerCase();
  if (type === "image/gif" || file.size <= 1.8 * 1024 * 1024) {
    return file;
  }
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const maxW = 1800;
    const scale = bitmap.width > maxW ? maxW / bitmap.width : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const encoded = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
            return;
          }
          canvas.toBlob((jpg) => resolve(jpg), "image/jpeg", 0.88);
        },
        "image/webp",
        0.86,
      );
    });
    if (encoded && encoded.size > 0 && encoded.size < file.size) {
      return encoded;
    }
    return file;
  } catch {
    return file;
  }
}

export function resolveCreatorMediaUrl(apiBase: string, rawUrl: string | null | undefined): string {
  if (!rawUrl) return "";
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  const base = apiBase.replace(/\/+$/, "");
  const path = rawUrl.startsWith("/") ? rawUrl : `/${rawUrl}`;
  return `${base}${path}`;
}
