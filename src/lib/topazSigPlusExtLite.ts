import {
  formatFechaRetiro,
  getPeruCurrentHms,
  getPeruTodayYmd,
} from '../utils/formatters';

export interface ConfirmedSignatureData {
  imageBase64: string;
  timestampDisplay: string;
  timestampIso: string;
  dni: string;
  nombre: string;
}

export interface SigPlusExtLiteMessage {
  firstName: string;
  lastName: string;
  eMail: string;
  location: string;
  imageFormat: number;
  imageX: number;
  imageY: number;
  imageTransparency: boolean;
  imageScaling: boolean;
  maxUpScalePercent: number;
  rawDataFormat: string;
  minSigPoints: number;
}

export interface SigPlusExtLiteResponse {
  isSigned?: boolean;
  imageData?: string;
  rawData?: string;
  errorMsg?: string;
  firstName?: string;
  lastName?: string;
  eMail?: string;
  location?: string;
}

export interface SigPlusExtLiteSession {
  cancel: () => void;
}

export const SIGPLUS_CANVAS_WIDTH = 500;
export const SIGPLUS_CANVAS_HEIGHT = 150;

/**
 * Checks whether the official Topaz SigPlusExtLite Chrome/Edge extension
 * has injected its marker attribute into the current document.
 */
export function isSigPlusExtLiteInstalled(): boolean {
  if (typeof document === 'undefined') return false;
  const root = document.documentElement;
  if (!root) return false;

  const attr = root.getAttribute('SigPlusExtLiteExtension-installed');
  if (attr && attr.toLowerCase() === 'true') {
    return true;
  }

  return Boolean(
    document.querySelector('[SigPlusExtLiteExtension-installed="true"]')
  );
}

/**
 * Normalizes a Base64 PNG string returned in SignResponse.imageData.
 */
export function normalizePngBase64(raw: string): string | null {
  const cleaned = raw.replace(/^["'\s]+|["'\s]+$/g, '').trim();
  if (!cleaned || cleaned === '0' || cleaned.length < 32) {
    return null;
  }
  if (cleaned.startsWith('data:image/')) {
    return cleaned;
  }
  if (cleaned.startsWith('/9j/')) {
    return `data:image/jpeg;base64,${cleaned}`;
  }
  if (cleaned.startsWith('Qk0')) {
    return `data:image/bmp;base64,${cleaned}`;
  }
  return `data:image/png;base64,${cleaned}`;
}

export function clearSignatureCanvas(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 3 && ctx.measureText(`${trimmed}...`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}...`;
}

/**
 * Ensures solid white background and stamps DD/MM/YYYY HH:mm:ss + worker DNI
 * and full name at the bottom-right corner of the canvas.
 */
export function stampSignatureCanvas(params: {
  canvas: HTMLCanvasElement;
  workerDni: string;
  workerNombre: string;
  now?: Date;
}): ConfirmedSignatureData {
  const { canvas, workerDni, workerNombre, now = new Date() } = params;
  const ctx = canvas.getContext('2d');
  const ymd = getPeruTodayYmd(now);
  const [yyyy, mm, dd] = ymd.split('-');
  const hms = getPeruCurrentHms(now);
  const timestampDisplay = `${dd}/${mm}/${yyyy} ${hms}`;
  const timestampIso = formatFechaRetiro(now);

  if (ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    const cleanNombre = workerNombre.trim() || 'TRABAJADOR';
    const cleanDni = workerDni.trim();
    const maxStampWidth = Math.min(canvas.width - 14, 340);

    ctx.save();
    ctx.font = 'bold 10px ui-sans-serif, system-ui, -apple-system, sans-serif';
    const line1Raw = `${cleanNombre} · DNI ${cleanDni}`;
    const line1 = truncateCanvasText(ctx, line1Raw, maxStampWidth - 14);
    const line1Width = ctx.measureText(line1).width;

    ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    const line2 = timestampDisplay;
    const line2Width = ctx.measureText(line2).width;

    const boxWidth = Math.min(
      maxStampWidth,
      Math.max(line1Width, line2Width) + 14
    );
    const boxHeight = 30;
    const boxX = canvas.width - boxWidth - 6;
    const boxY = canvas.height - boxHeight - 6;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.fillRect(boxX, boxY, boxWidth, boxHeight);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.strokeRect(boxX + 0.5, boxY + 0.5, boxWidth - 1, boxHeight - 1);

    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';

    ctx.font = 'bold 10px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#0f2942';
    ctx.fillText(line1, canvas.width - 12, boxY + 4);

    ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#334155';
    ctx.fillText(line2, canvas.width - 12, boxY + 17);

    ctx.restore();
  }

  return {
    imageBase64: canvas.toDataURL('image/png'),
    timestampDisplay,
    timestampIso,
    dni: workerDni.trim(),
    nombre: workerNombre.trim(),
  };
}

/**
 * Loads the Base64 PNG returned by Topaz SigPlusExtLite into an offscreen
 * HTML5 canvas (500x150), paints a solid white backdrop, preserves aspect ratio,
 * and stamps DD/MM/YYYY HH:mm:ss + worker DNI and full name bottom-right.
 */
export function stampSignatureDataUrl(params: {
  imageDataUrl: string;
  workerDni: string;
  workerNombre: string;
  now?: Date;
}): Promise<ConfirmedSignatureData> {
  const { imageDataUrl, workerDni, workerNombre, now = new Date() } = params;

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = SIGPLUS_CANVAS_WIDTH;
      canvas.height = SIGPLUS_CANVAS_HEIGHT;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('No se pudo crear el canvas oculto para estampar la firma.'));
        return;
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Fit image while preserving aspect ratio (leaving slight padding for stamp clarity)
      const padX = 12;
      const padTop = 8;
      const padBottom = 18;
      const availW = Math.max(10, canvas.width - padX * 2);
      const availH = Math.max(10, canvas.height - padTop - padBottom);
      const scale = Math.min(availW / (img.width || 1), availH / (img.height || 1));
      const drawW = (img.width || canvas.width) * scale;
      const drawH = (img.height || canvas.height) * scale;
      const drawX = (canvas.width - drawW) / 2;
      const drawY = padTop + (availH - drawH) / 2;

      ctx.drawImage(img, drawX, drawY, drawW, drawH);

      resolve(
        stampSignatureCanvas({
          canvas,
          workerDni,
          workerNombre,
          now,
        })
      );
    };
    img.onerror = () => {
      reject(new Error('No se pudo decodificar la imagen Base64 devuelta por SigPlusExtLite.'));
    };
    img.src = imageDataUrl;
  });
}

/**
 * Triggers the official Topaz SigPlusExtLite browser extension using
 * SignStartEvent and listens for SignResponse on a hidden element.
 */
export function startSigPlusExtLiteCapture(params: {
  firstName?: string;
  lastName?: string;
  onResponse: (response: SigPlusExtLiteResponse) => void;
  onError: (message: string) => void;
}): SigPlusExtLiteSession {
  const { firstName = '', lastName = '', onResponse, onError } = params;

  const message: SigPlusExtLiteMessage = {
    firstName,
    lastName,
    eMail: '',
    location: '',
    imageFormat: 1,
    imageX: SIGPLUS_CANVAS_WIDTH,
    imageY: SIGPLUS_CANVAS_HEIGHT,
    imageTransparency: true,
    imageScaling: false,
    maxUpScalePercent: 0.0,
    rawDataFormat: 'ENC',
    minSigPoints: 25,
  };

  let finished = false;
  const messageData = JSON.stringify(message);
  const element = document.createElement('MyExtensionDataElement');
  element.setAttribute('messageAttribute', messageData);
  element.style.display = 'none';
  document.documentElement.appendChild(element);

  const cleanup = () => {
    element.removeEventListener('SignResponse', handleSignResponse, false);
    document.removeEventListener('SignResponse', handleSignResponse, false);
    if (element.parentNode) {
      element.parentNode.removeChild(element);
    }
  };

  function handleSignResponse(event: Event) {
    if (finished) return;

    const target = event.target as Element | null;
    const rawAttr =
      target?.getAttribute?.('msgAttribute') ??
      element.getAttribute('msgAttribute') ??
      (typeof (event as CustomEvent).detail === 'string'
        ? (event as CustomEvent).detail
        : null);

    if (!rawAttr) {
      // Ignore unrelated events if they don't carry msgAttribute
      return;
    }

    finished = true;
    cleanup();

    try {
      const parsed = JSON.parse(rawAttr) as SigPlusExtLiteResponse;
      onResponse(parsed);
    } catch {
      onError('La respuesta de Topaz SigPlusExtLite no tiene un formato JSON válido.');
    }
  }

  element.addEventListener('SignResponse', handleSignResponse, false);
  document.addEventListener('SignResponse', handleSignResponse, false);

  try {
    const evt = document.createEvent('Event');
    evt.initEvent('SignStartEvent', true, false);
    element.dispatchEvent(evt);
  } catch (err) {
    finished = true;
    cleanup();
    onError(
      err instanceof Error
        ? err.message
        : 'No se pudo disparar SignStartEvent hacia Topaz SigPlusExtLite.'
    );
  }

  return {
    cancel: () => {
      if (finished) return;
      finished = true;
      cleanup();
    },
  };
}
