import type { SampleInspectionImage } from '../types/inspection';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_ANALYSIS_DIMENSION = 1600;
const MAX_THUMBNAIL_CHARS = 120_000; // Strict margin below 140,000 blueprint cap

export interface PreparedImage {
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  fileSizeBytes: number;
  previewDataUrl: string;
  analysisBase64: string;
  thumbnailDataUrl: string;
}

export function validateImageFile(file: File): string | null {
  const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png'];
  const lowerName = file.name.toLowerCase();
  const hasAllowedExt =
    lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg') || lowerName.endsWith('.png');

  if (!allowedTypes.includes(file.type) && !hasAllowedExt) {
    return 'Unsupported file format. Please upload a JPG, JPEG, or PNG photograph.';
  }
  if (file.size === 0) {
    return 'The selected file is empty.';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return 'Image exceeds the 10 MB maximum file size limit.';
  }
  return null;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode the selected image file.'));
    img.src = src;
  });
}

function createBoundedThumbnail(img: HTMLImageElement): string {
  const targetWidths = [640, 512, 420, 320];
  const qualities = [0.72, 0.6, 0.48, 0.36];

  for (let i = 0; i < targetWidths.length; i++) {
    const maxW = targetWidths[i];
    const scale = Math.min(1, maxW / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser Canvas 2D context is unavailable.');
    }
    ctx.drawImage(img, 0, 0, w, h);

    for (const q of qualities) {
      const dataUrl = canvas.toDataURL('image/jpeg', q);
      if (dataUrl.length <= MAX_THUMBNAIL_CHARS) {
        return dataUrl;
      }
    }
  }

  // Final guaranteed small fallback
  const fallbackCanvas = document.createElement('canvas');
  fallbackCanvas.width = 240;
  fallbackCanvas.height = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * 240));
  const ctx = fallbackCanvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(img, 0, 0, fallbackCanvas.width, fallbackCanvas.height);
  }
  return fallbackCanvas.toDataURL('image/jpeg', 0.35);
}

function createAnalysisPayload(
  img: HTMLImageElement,
  mimeType: 'image/jpeg' | 'image/png'
): { base64: string; dataUrl: string; outputMime: 'image/jpeg' | 'image/png' } {
  const scale = Math.min(1, MAX_ANALYSIS_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser Canvas 2D context is unavailable.');
  }
  ctx.drawImage(img, 0, 0, w, h);

  // Use JPEG for large PNGs if needed to keep payload crisp and fast under 10MB
  let outputMime: 'image/jpeg' | 'image/png' = mimeType;
  let dataUrl =
    outputMime === 'image/png'
      ? canvas.toDataURL('image/png')
      : canvas.toDataURL('image/jpeg', 0.88);

  if (dataUrl.length > 6_000_000) {
    outputMime = 'image/jpeg';
    dataUrl = canvas.toDataURL('image/jpeg', 0.84);
  }

  const base64 = dataUrl.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  return { base64, dataUrl, outputMime };
}

export async function prepareFileForInspection(file: File): Promise<PreparedImage> {
  const validationError = validateImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const preferredMime: 'image/jpeg' | 'image/png' =
      file.type === 'image/png' || file.name.toLowerCase().endsWith('.png')
        ? 'image/png'
        : 'image/jpeg';

    const analysisPayload = createAnalysisPayload(img, preferredMime);
    const thumbnailDataUrl = createBoundedThumbnail(img);

    return {
      fileName: file.name,
      mimeType: analysisPayload.outputMime,
      width: img.naturalWidth,
      height: img.naturalHeight,
      fileSizeBytes: file.size,
      previewDataUrl: analysisPayload.dataUrl,
      analysisBase64: analysisPayload.base64,
      thumbnailDataUrl,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function loadSampleForInspection(
  sample: SampleInspectionImage
): Promise<PreparedImage> {
  const response = await fetch(sample.assetUrl);
  if (!response.ok) {
    throw new Error(`Could not load sample photograph (${sample.title}).`);
  }
  const blob = await response.blob();
  const file = new File([blob], sample.fileName, { type: blob.type || 'image/jpeg' });
  return prepareFileForInspection(file);
}
