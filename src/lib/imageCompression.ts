const MAX_RECEIPT_BYTES = 4 * 1024 * 1024;
const MAX_DIMENSION_PX = 1800;
const TARGET_JPEG_QUALITY = 0.82;

const STANDARD_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

export interface PreparedReceiptUpload {
  file: File;
  compressed: boolean;
  originalSize: number;
}

function loadImageElement(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo decodificar la imagen'));
    img.src = objectUrl;
  });
}

async function encodeCanvasAsJpeg(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  quality: number
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Tu navegador no permite procesar imágenes en memoria');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  draw(ctx);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('No se pudo comprimir la imagen'));
        }
      },
      'image/jpeg',
      quality
    );
  });
}

/**
 * Prepares a payment receipt file for mobile upload: passes PDFs through up to 4 MB,
 * and downscales/converts large or HEIC/phone camera photos into a lightweight JPEG <= 4 MB.
 */
export async function prepareReceiptFileForUpload(
  file: File
): Promise<PreparedReceiptUpload> {
  const originalSize = file.size;
  const lowerName = file.name.toLowerCase();
  const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');

  if (isPdf) {
    if (file.size > MAX_RECEIPT_BYTES) {
      throw new Error(
        `El PDF "${file.name}" supera el límite de 4 MB permitido por comprobante.`
      );
    }
    return { file, compressed: false, originalSize };
  }

  const looksLikeImage =
    file.type.startsWith('image/') ||
    /\.(jpg|jpeg|png|webp|heic|heif|bmp|gif)$/i.test(lowerName);

  if (!looksLikeImage || file.type === 'image/svg+xml' || lowerName.endsWith('.svg')) {
    throw new Error(
      `Formato no permitido para "${file.name}". Usa una foto JPG/PNG/WEBP/HEIC o un archivo PDF.`
    );
  }

  const isStandardImage =
    ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type) ||
    STANDARD_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));

  let sourceWidth = 0;
  let sourceHeight = 0;
  let drawSource: ((ctx: CanvasRenderingContext2D, w: number, h: number) => void) | null = null;
  let cleanup: (() => void) | null = null;

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file);
        sourceWidth = bitmap.width;
        sourceHeight = bitmap.height;
        drawSource = (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h);
        cleanup = () => bitmap.close();
      } catch {
        // Fallback to HTMLImageElement below
      }
    }

    if (!drawSource) {
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await loadImageElement(objectUrl);
        sourceWidth = img.naturalWidth || img.width;
        sourceHeight = img.naturalHeight || img.height;
        drawSource = (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h);
        cleanup = () => URL.revokeObjectURL(objectUrl);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        throw err;
      }
    }
  } catch {
    if (isStandardImage && file.size <= MAX_RECEIPT_BYTES) {
      return { file, compressed: false, originalSize };
    }
    throw new Error(
      'No pudimos convertir esta imagen (ej. HEIC de iPhone en computador). Sube un archivo JPG/PNG/PDF o toma una captura de pantalla.'
    );
  }

  try {
    if (sourceWidth <= 0 || sourceHeight <= 0 || !drawSource) {
      throw new Error('Dimensiones de imagen inválidas');
    }

    const maxSide = Math.max(sourceWidth, sourceHeight);
    const shouldResize = maxSide > MAX_DIMENSION_PX;
    const mustConvert = !isStandardImage || file.size > MAX_RECEIPT_BYTES;

    if (!shouldResize && !mustConvert && file.size <= 1.2 * 1024 * 1024) {
      return { file, compressed: false, originalSize };
    }

    const scale = shouldResize ? MAX_DIMENSION_PX / maxSide : 1;
    const targetW = Math.max(1, Math.round(sourceWidth * scale));
    const targetH = Math.max(1, Math.round(sourceHeight * scale));

    let jpegBlob = await encodeCanvasAsJpeg(
      targetW,
      targetH,
      (ctx) => drawSource!(ctx, targetW, targetH),
      TARGET_JPEG_QUALITY
    );

    if (jpegBlob.size > MAX_RECEIPT_BYTES) {
      jpegBlob = await encodeCanvasAsJpeg(
        targetW,
        targetH,
        (ctx) => drawSource!(ctx, targetW, targetH),
        0.65
      );
    }

    if (jpegBlob.size > MAX_RECEIPT_BYTES) {
      throw new Error(
        'La imagen sigue superando 4 MB incluso comprimida. Recorta o sube una captura más liviana.'
      );
    }

    if (!mustConvert && jpegBlob.size >= file.size) {
      return { file, compressed: false, originalSize };
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'comprobante';
    const convertedFile = new File([jpegBlob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });

    return {
      file: convertedFile,
      compressed: true,
      originalSize,
    };
  } finally {
    cleanup?.();
  }
}
