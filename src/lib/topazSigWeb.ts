import {
  formatFechaRetiro,
  getPeruCurrentHms,
  getPeruTodayYmd,
} from '../utils/formatters';

export interface TopazGlobalWindow extends Window {
  GetSigWebVersion?: () => string | null | undefined;
  SetTabletState?: (
    state: number,
    ctx: CanvasRenderingContext2D | null,
    timeoutMs: number
  ) => number;
  ClearTablet?: () => void;
  NumberOfTabletPoints?: () => number;
  GetSigImageB64?: (callback?: (b64: string) => void) => string | void;
  SetImageXSize?: (x: number) => void;
  SetImageYSize?: (y: number) => void;
  SetImagePenWidth?: (width: number) => void;
  SetDisplayXSize?: (x: number) => void;
  SetDisplayYSize?: (y: number) => void;
  SetJustifyMode?: (mode: number) => void;
}

export interface SigWebProbeResult {
  available: boolean;
  mode: 'global' | 'rest' | 'none';
  baseUrl?: string;
  version?: string;
}

export interface TopazSessionController {
  mode: 'global' | 'rest';
  stop: () => Promise<void>;
  clear: () => Promise<void>;
  getPointCount: () => Promise<number>;
  getImageBase64: () => Promise<string | null>;
}

export interface ConfirmedSignatureData {
  imageBase64: string;
  timestampDisplay: string;
  timestampIso: string;
  dni: string;
  nombre: string;
}

const SIGWEB_CANDIDATE_BASES = [
  'https://localhost:47290/SigWeb',
  'https://127.0.0.1:47290/SigWeb',
  'http://localhost:47289/SigWeb',
  'http://127.0.0.1:47289/SigWeb',
];

function getTopazWindow(): TopazGlobalWindow | null {
  if (typeof window === 'undefined') return null;
  return window as TopazGlobalWindow;
}

async function fetchWithShortTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 1200
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

function normalizeSigWebBase64(raw: string): string | null {
  const cleaned = raw.replace(/^["'\s]+|["'\s]+$/g, '').trim();
  if (!cleaned || cleaned === '0' || cleaned.toLowerCase() === 'error') {
    return null;
  }
  if (cleaned.startsWith('data:image/')) {
    return cleaned;
  }
  if (cleaned.length < 32) {
    return null;
  }
  return `data:image/png;base64,${cleaned}`;
}

export async function detectTopazSigWeb(): Promise<SigWebProbeResult> {
  const win = getTopazWindow();
  if (
    win &&
    typeof win.SetTabletState === 'function' &&
    typeof win.ClearTablet === 'function'
  ) {
    try {
      const version =
        typeof win.GetSigWebVersion === 'function'
          ? String(win.GetSigWebVersion() ?? 'SigWebTablet.js')
          : 'SigWebTablet.js';
      return { available: true, mode: 'global', version };
    } catch {
      // Fallback to REST probe below
    }
  }

  // Probe local Topaz SigWeb service endpoints directly
  for (const baseUrl of SIGWEB_CANDIDATE_BASES) {
    if (
      typeof window !== 'undefined' &&
      window.location.protocol === 'https:' &&
      baseUrl.startsWith('http://')
    ) {
      // Skip mixed-content http:// probes from HTTPS origin
      continue;
    }

    try {
      const res = await fetchWithShortTimeout(`${baseUrl}/SigWebVersion`, {
        method: 'GET',
      });
      if (res.ok) {
        const text = (await res.text()).replace(/^["'\s]+|["'\s]+$/g, '');
        return {
          available: true,
          mode: 'rest',
          baseUrl,
          version: text || 'SigWeb Local',
        };
      }
    } catch {
      // Continue trying next candidate endpoint
    }
  }

  return { available: false, mode: 'none' };
}

function drawImageDataUrlOntoCanvas(
  canvas: HTMLCanvasElement,
  dataUrl: string
): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(false);
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(true);
    };
    img.onerror = () => resolve(false);
    img.src = dataUrl;
  });
}

export function clearSignatureCanvas(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

export async function startTopazPadSession(params: {
  canvas: HTMLCanvasElement;
  probe: SigWebProbeResult;
  onLivePadActivity?: (pointCount: number) => void;
}): Promise<TopazSessionController | null> {
  const { canvas, probe, onLivePadActivity } = params;
  if (!probe.available || probe.mode === 'none') return null;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (probe.mode === 'global') {
    const win = getTopazWindow();
    if (!win?.SetTabletState) return null;

    try {
      win.SetDisplayXSize?.(canvas.width);
      win.SetDisplayYSize?.(canvas.height);
      win.SetImageXSize?.(canvas.width);
      win.SetImageYSize?.(canvas.height);
      win.SetImagePenWidth?.(5);
      win.SetJustifyMode?.(0);
      win.ClearTablet?.();

      const tmrHandle = win.SetTabletState(1, ctx, 50);
      let stopped = false;

      const pollTimer = window.setInterval(() => {
        if (stopped) return;
        try {
          const pts = win.NumberOfTabletPoints?.() ?? 0;
          if (pts > 0) {
            onLivePadActivity?.(pts);
          }
        } catch {
          // Ignore transient polling errors
        }
      }, 180);

      const getImageBase64 = (): Promise<string | null> =>
        new Promise((resolve) => {
          if (!win.GetSigImageB64) {
            resolve(null);
            return;
          }
          try {
            let resolved = false;
            const syncVal = win.GetSigImageB64((b64: string) => {
              if (!resolved) {
                resolved = true;
                resolve(normalizeSigWebBase64(b64));
              }
            });
            if (typeof syncVal === 'string' && !resolved) {
              resolved = true;
              resolve(normalizeSigWebBase64(syncVal));
            }
            window.setTimeout(() => {
              if (!resolved) {
                resolved = true;
                resolve(null);
              }
            }, 1500);
          } catch {
            resolve(null);
          }
        });

      return {
        mode: 'global',
        stop: async () => {
          stopped = true;
          window.clearInterval(pollTimer);
          try {
            win.SetTabletState?.(0, ctx, tmrHandle);
          } catch {
            // No-op
          }
        },
        clear: async () => {
          try {
            win.ClearTablet?.();
          } catch {
            // No-op
          }
        },
        getPointCount: async () => {
          try {
            return win.NumberOfTabletPoints?.() ?? 0;
          } catch {
            return 0;
          }
        },
        getImageBase64,
      };
    } catch {
      return null;
    }
  }

  // Direct local SigWeb REST service mode
  const baseUrl = probe.baseUrl;
  if (!baseUrl) return null;

  const sigCmd = async (path: string, method: 'GET' | 'POST' = 'POST') => {
    const res = await fetchWithShortTimeout(`${baseUrl}/${path}`, { method });
    if (!res.ok) throw new Error(`SigWeb HTTP ${res.status}`);
    return res.text();
  };

  try {
    await sigCmd('ClearSignature', 'POST').catch(() => sigCmd('Reset', 'POST'));
    await Promise.allSettled([
      sigCmd(`DisplayXSize/${canvas.width}`, 'POST'),
      sigCmd(`DisplayYSize/${canvas.height}`, 'POST'),
      sigCmd(`ImageXSize/${canvas.width}`, 'POST'),
      sigCmd(`ImageYSize/${canvas.height}`, 'POST'),
      sigCmd('ImagePenWidth/5', 'POST'),
      sigCmd('JustifyMode/0', 'POST'),
    ]);
    await sigCmd('TabletState/1', 'POST');
  } catch {
    return null;
  }

  let stopped = false;
  let lastPoints = 0;

  const pollTimer = window.setInterval(() => {
    if (stopped) return;
    void (async () => {
      try {
        const ptsText = await sigCmd('NumberOfTabletPoints', 'GET');
        const pts = Number.parseInt(ptsText.replace(/[^0-9]/g, ''), 10) || 0;
        if (pts > 0) {
          onLivePadActivity?.(pts);
          if (pts !== lastPoints) {
            lastPoints = pts;
            const b64Raw = await sigCmd('SigImage/0', 'GET');
            const dataUrl = normalizeSigWebBase64(b64Raw);
            if (dataUrl && !stopped) {
              await drawImageDataUrlOntoCanvas(canvas, dataUrl);
            }
          }
        }
      } catch {
        // Ignore transient polling failures
      }
    })();
  }, 200);

  return {
    mode: 'rest',
    stop: async () => {
      stopped = true;
      window.clearInterval(pollTimer);
      await sigCmd('TabletState/0', 'POST').catch(() => undefined);
    },
    clear: async () => {
      lastPoints = 0;
      await sigCmd('ClearSignature', 'POST').catch(() => undefined);
    },
    getPointCount: async () => {
      try {
        const ptsText = await sigCmd('NumberOfTabletPoints', 'GET');
        return Number.parseInt(ptsText.replace(/[^0-9]/g, ''), 10) || 0;
      } catch {
        return 0;
      }
    },
    getImageBase64: async () => {
      try {
        const b64Raw = await sigCmd('SigImage/0', 'GET');
        return normalizeSigWebBase64(b64Raw);
      } catch {
        return null;
      }
    },
  };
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
 * Renders the final signature with a solid white background and stamps
 * DD/MM/YYYY HH:mm:ss + worker DNI and full name at the bottom-right corner
 * of the HTML5 canvas, returning the Base64 PNG and exact timestamps.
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
    // Guarantee solid white background under existing signature strokes
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    // Stamp box in bottom-right corner
    const cleanNombre = workerNombre.trim() || 'TRABAJADOR';
    const cleanDni = workerDni.trim();
    const maxStampWidth = Math.min(canvas.width - 16, 330);

    ctx.save();
    ctx.font = 'bold 10.5px ui-sans-serif, system-ui, -apple-system, sans-serif';
    const line1Raw = `${cleanNombre} · DNI ${cleanDni}`;
    const line1 = truncateCanvasText(ctx, line1Raw, maxStampWidth - 14);
    const line1Width = ctx.measureText(line1).width;

    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const line2 = timestampDisplay;
    const line2Width = ctx.measureText(line2).width;

    const boxWidth = Math.min(
      maxStampWidth,
      Math.max(line1Width, line2Width) + 16
    );
    const boxHeight = 33;
    const boxX = canvas.width - boxWidth - 8;
    const boxY = canvas.height - boxHeight - 8;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fillRect(boxX, boxY, boxWidth, boxHeight);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.strokeRect(boxX + 0.5, boxY + 0.5, boxWidth - 1, boxHeight - 1);

    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';

    ctx.font = 'bold 10.5px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#0f2942';
    ctx.fillText(line1, canvas.width - 14, boxY + 5);

    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#334155';
    ctx.fillText(line2, canvas.width - 14, boxY + 18);

    ctx.restore();
  }

  const imageBase64 = canvas.toDataURL('image/png');
  return {
    imageBase64,
    timestampDisplay,
    timestampIso,
    dni: workerDni.trim(),
    nombre: workerNombre.trim(),
  };
}
