import {
  formatFechaRetiro,
  getPeruCurrentHms,
  getPeruTodayYmd,
} from '../utils/formatters';

export interface TopazGlobalWindow extends Window {
  __TOPAZ_SIGWEB_SHIM__?: boolean;
  __SIGWEB_BASE_URL__?: string;
  __SIGWEB_STATE__?: {
    baseUrl?: string;
    version?: string;
    lastError?: string | null;
    lastImageDataUrl?: string | null;
  };
  __SIGWEB_ERROR_HANDLER__?: ((message: string) => void) | null;
  GetSigWebVersion?: () => string | null | undefined;
  IsSigWebInstalled?: () => boolean;
  Reset?: () => void;
  SetTabletState?: (
    state: number,
    ctx: CanvasRenderingContext2D | number | null,
    timeoutMs?: number
  ) => number;
  ClearTablet?: () => void;
  GetNumberOfStrokes?: () => number;
  NumberOfTabletPoints?: () => number;
  GetSigImageB64?: (callback?: (b64: string) => void) => string | void;
  SetImageXSize?: (x: number) => void;
  SetImageYSize?: (y: number) => void;
  SetImagePenWidth?: (width: number) => void;
  SetDisplayXSize?: (x: number) => void;
  SetDisplayYSize?: (y: number) => void;
  SetJustifyMode?: (mode: number) => void;
}

export interface SigWebAttemptDetail {
  endpoint: string;
  status:
    | 'ok'
    | 'mixed-content-blocked'
    | 'permission-denied'
    | 'timeout'
    | 'connection-or-ssl'
    | 'http-error';
  detail: string;
}

export type SigWebErrorKind =
  | 'none'
  | 'permission-denied'
  | 'connection-or-ssl'
  | 'hardware-unavailable';

export interface SigWebProbeResult {
  available: boolean;
  mode: 'sigweb-http' | 'official-script' | 'none';
  baseUrl?: string;
  version?: string;
  errorKind: SigWebErrorKind;
  errorTitle?: string;
  errorDetail?: string;
  attempts: SigWebAttemptDetail[];
}

export interface TopazStrokeStatus {
  strokes: number;
  points: number;
}

export interface TopazSessionController {
  mode: 'sigweb-http' | 'official-script';
  stop: () => Promise<void>;
  clear: () => Promise<void>;
  getMetrics: () => Promise<TopazStrokeStatus>;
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
  'https://tablet.sigwebtablet.com:47290/SigWeb',
  'https://127.0.0.1:47290/SigWeb',
  'http://localhost:47289/SigWeb',
];

function getTopazWindow(): TopazGlobalWindow | null {
  if (typeof window === 'undefined') return null;
  return window as TopazGlobalWindow;
}

async function fetchWithShortTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 1600
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      mode: 'cors',
      cache: 'no-store',
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

export function normalizeSigWebBase64(raw: string): string | null {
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
  if (cleaned.startsWith('/9j/')) {
    return `data:image/jpeg;base64,${cleaned}`;
  }
  if (cleaned.startsWith('Qk0')) {
    return `data:image/bmp;base64,${cleaned}`;
  }
  return `data:image/png;base64,${cleaned}`;
}

async function readResponseAsDataUrl(res: Response): Promise<string | null> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.startsWith('image/')) {
    const blob = await res.blob();
    if (blob.size < 32) return null;
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  }

  const text = await res.text();
  return normalizeSigWebBase64(text);
}

function classifyFetchError(err: unknown): {
  status: 'permission-denied' | 'timeout' | 'connection-or-ssl';
  detail: string;
} {
  if (err instanceof DOMException) {
    if (err.name === 'AbortError') {
      return {
        status: 'timeout',
        detail: 'Tiempo de espera agotado (sin respuesta en 1.6 s).',
      };
    }
    if (err.name === 'NotAllowedError' || err.name === 'SecurityError') {
      return {
        status: 'permission-denied',
        detail: `Permiso denegado por el navegador (${err.name}).`,
      };
    }
  }

  const msg = err instanceof Error ? err.message : String(err ?? '');
  const lower = msg.toLowerCase();
  if (
    lower.includes('permission') ||
    lower.includes('notallowed') ||
    lower.includes('private network') ||
    lower.includes('local network')
  ) {
    return {
      status: 'permission-denied',
      detail: `Permiso de red local bloqueado (${msg || 'revisa permisos del sitio'}).`,
    };
  }

  return {
    status: 'connection-or-ssl',
    detail:
      'Sin conexión (servicio Topaz SigWeb detenido, puerto bloqueado, certificado SSL local sin aceptar o permiso de red local denegado).',
  };
}

export async function detectTopazSigWeb(): Promise<SigWebProbeResult> {
  const win = getTopazWindow();
  const attempts: SigWebAttemptDetail[] = [];

  // 1. Verificar endpoints HTTP reales de Topaz SigWeb (47290 HTTPS / 47289 HTTP)
  const isHttpsPage =
    typeof window !== 'undefined' && window.location.protocol === 'https:';

  for (const baseUrl of SIGWEB_CANDIDATE_BASES) {
    if (isHttpsPage && baseUrl.startsWith('http://')) {
      attempts.push({
        endpoint: baseUrl,
        status: 'mixed-content-blocked',
        detail:
          'Omitido en origen HTTPS (el navegador bloquea peticiones HTTP planas al puerto 47289).',
      });
      continue;
    }

    try {
      const res = await fetchWithShortTimeout(`${baseUrl}/SigWebVersion`, {
        method: 'GET',
      });
      if (res.ok) {
        const text = (await res.text()).replace(/^["'\s]+|["'\s]+$/g, '').trim();
        const version = text || 'SigWeb Local';
        attempts.push({
          endpoint: baseUrl,
          status: 'ok',
          detail: `Conectado (${version})`,
        });

        if (win) {
          win.__SIGWEB_BASE_URL__ = baseUrl;
          if (win.__SIGWEB_STATE__) {
            win.__SIGWEB_STATE__.version = version;
          }
        }

        return {
          available: true,
          mode: 'sigweb-http',
          baseUrl,
          version,
          errorKind: 'none',
          attempts,
        };
      }

      attempts.push({
        endpoint: baseUrl,
        status: 'http-error',
        detail: `El servicio respondió HTTP ${res.status} (${res.statusText || 'Error'}).`,
      });
    } catch (err) {
      const classified = classifyFetchError(err);
      attempts.push({
        endpoint: baseUrl,
        status: classified.status,
        detail: classified.detail,
      });
    }
  }

  // 2. Respaldo si existe script nativo de SigWebTablet.js externo en window
  if (
    win &&
    !win.__TOPAZ_SIGWEB_SHIM__ &&
    typeof win.SetTabletState === 'function' &&
    typeof win.ClearTablet === 'function'
  ) {
    try {
      const ver =
        typeof win.GetSigWebVersion === 'function'
          ? String(win.GetSigWebVersion() ?? '').trim()
          : '';
      if (ver) {
        attempts.push({
          endpoint: 'SigWebTablet.js (nativo)',
          status: 'ok',
          detail: `Versión ${ver}`,
        });
        return {
          available: true,
          mode: 'official-script',
          version: ver,
          errorKind: 'none',
          attempts,
        };
      }
    } catch {
      // Ignorar
    }
  }

  const hasPermissionFailure = attempts.some(
    (a) => a.status === 'permission-denied'
  );
  const hasHttpError = attempts.find((a) => a.status === 'http-error');

  if (hasPermissionFailure) {
    return {
      available: false,
      mode: 'none',
      errorKind: 'permission-denied',
      errorTitle: 'Permiso bloqueado para Topaz SigWeb',
      errorDetail:
        'El navegador denegó el acceso a la red local (localhost:47290 / 47289). Autoriza el permiso "Acceso a red local" en el candado de la barra de direcciones e inténtalo de nuevo.',
      attempts,
    };
  }

  if (hasHttpError) {
    return {
      available: false,
      mode: 'none',
      errorKind: 'connection-or-ssl',
      errorTitle: 'Error de respuesta de Topaz SigWeb',
      errorDetail: `SigWeb respondió con error (${hasHttpError.detail}). Verifica que el servicio Topaz SigWeb esté activo correctamente.`,
      attempts,
    };
  }

  return {
    available: false,
    mode: 'none',
    errorKind: 'connection-or-ssl',
    errorTitle: 'Error de conexión o permiso con Topaz SigWeb',
    errorDetail:
      'No se pudo conectar con https://localhost:47290/SigWeb/ ni http://localhost:47289/SigWeb/. Verifica que el servicio Topaz SigWeb esté iniciado en Windows, acepta su certificado local abriendo https://localhost:47290/SigWeb/SigWebVersion y permite el acceso a red local en el navegador.',
    attempts,
  };
}

export function drawImageDataUrlOntoCanvas(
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

/**
 * Envía un comando a SigWeb probando rutas primarias y alternativas (POST / GET)
 * para compatibilidad con SigWeb 1.6 / 1.7.3.0+.
 */
async function sendSigWebCommand(
  baseUrl: string,
  paths: string[]
): Promise<{ ok: boolean; text: string; status: number }> {
  let lastStatus = 0;
  let lastText = '';

  for (const rawPath of paths) {
    const path = rawPath.replace(/^\/+/, '');
    for (const method of ['POST', 'GET'] as const) {
      try {
        const res = await fetchWithShortTimeout(`${baseUrl}/${path}`, {
          method,
        });
        lastStatus = res.status;
        if (res.ok) {
          const text = await res.text();
          return { ok: true, text, status: res.status };
        }
        lastText = await res.text().catch(() => '');
      } catch {
        // Probar siguiente método o ruta alternativa
      }
    }
  }

  return { ok: false, text: lastText, status: lastStatus };
}

async function querySigWebInt(
  baseUrl: string,
  paths: string[]
): Promise<number> {
  for (const rawPath of paths) {
    const path = rawPath.replace(/^\/+/, '');
    try {
      const res = await fetchWithShortTimeout(`${baseUrl}/${path}`, {
        method: 'GET',
      });
      if (res.ok) {
        const txt = await res.text();
        const parsed = Number.parseInt(txt.replace(/[^0-9-]/g, ''), 10);
        if (!Number.isNaN(parsed)) {
          return Math.max(0, parsed);
        }
      }
    } catch {
      // Siguiente ruta
    }
  }
  return 0;
}

async function querySigWebImage(baseUrl: string): Promise<string | null> {
  const imageEndpoints = ['GetSigImageB64', 'SigImage/1', 'SigImage/0'];
  for (const endpoint of imageEndpoints) {
    try {
      const res = await fetchWithShortTimeout(`${baseUrl}/${endpoint}`, {
        method: 'GET',
      });
      if (res.ok) {
        const dataUrl = await readResponseAsDataUrl(res);
        if (dataUrl) return dataUrl;
      }
    } catch {
      // Intentar siguiente endpoint de imagen
    }
  }
  return null;
}

interface TabletPoint {
  x: number;
  y: number;
}

/**
 * Respaldo en tiempo real cuando GetSigImageB64 aún no devuelve imagen:
 * lee los puntos X/Y de cada trazo directamente desde SigWeb y los dibuja sobre el canvas.
 */
async function drawTabletStrokesFromXY(
  baseUrl: string,
  canvas: HTMLCanvasElement,
  strokeCount: number
): Promise<boolean> {
  const ctx = canvas.getContext('2d');
  if (!ctx || strokeCount <= 0) return false;

  const strokes: TabletPoint[][] = [];
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (let s = 0; s < strokeCount; s++) {
    const numPts = await querySigWebInt(baseUrl, [
      `GetNumberOfPointsForStroke/${s}`,
      `NumberOfPointsForStroke/${s}`,
    ]);
    if (numPts <= 0) continue;

    const pts: TabletPoint[] = [];
    for (let p = 0; p < numPts; p++) {
      const [xVal, yVal] = await Promise.all([
        querySigWebInt(baseUrl, [`GetPointXValue/${s}/${p}`, `PointXValue/${s}/${p}`]),
        querySigWebInt(baseUrl, [`GetPointYValue/${s}/${p}`, `PointYValue/${s}/${p}`]),
      ]);
      pts.push({ x: xVal, y: yVal });
      if (xVal < minX) minX = xVal;
      if (xVal > maxX) maxX = xVal;
      if (yVal < minY) minY = yVal;
      if (yVal > maxY) maxY = yVal;
    }
    if (pts.length > 0) strokes.push(pts);
  }

  if (strokes.length === 0) return false;

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const pad = 20;
  const availW = Math.max(10, canvas.width - pad * 2);
  const availH = Math.max(10, canvas.height - pad * 2);
  const scale = Math.min(availW / spanX, availH / spanY);
  const offsetX = pad + (availW - spanX * scale) / 2;
  const offsetY = pad + (availH - spanY * scale) / 2;

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const stroke of strokes) {
    ctx.beginPath();
    stroke.forEach((pt, idx) => {
      const cx = offsetX + (pt.x - minX) * scale;
      const cy = offsetY + (pt.y - minY) * scale;
      if (idx === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    if (stroke.length === 1) {
      const cx = offsetX + (stroke[0].x - minX) * scale;
      const cy = offsetY + (stroke[0].y - minY) * scale;
      ctx.arc(cx, cy, 1.3, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
    } else {
      ctx.stroke();
    }
  }

  ctx.restore();
  return true;
}

export async function startTopazPadSession(params: {
  canvas: HTMLCanvasElement;
  probe: SigWebProbeResult;
  onLivePadActivity?: (status: TopazStrokeStatus) => void;
  onSessionError?: (message: string) => void;
}): Promise<TopazSessionController | null> {
  const { canvas, probe, onLivePadActivity, onSessionError } = params;
  if (!probe.available || probe.mode === 'none') return null;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const win = getTopazWindow();

  // Modo HTTP directo real contra Topaz SigWeb (1.7.3.0+) en https://localhost:47290/SigWeb/
  if (probe.mode === 'sigweb-http' && probe.baseUrl) {
    const baseUrl = probe.baseUrl;

    try {
      // 1. Resetear estado previo antes de configurar propiedades de imagen y justificación
      await sendSigWebCommand(baseUrl, ['Reset']);

      // 2. Configurar tamaño de imagen, grosor de trazo y justificación centrada (SetJustifyMode/5)
      await Promise.all([
        sendSigWebCommand(baseUrl, [
          `SetImageXSize/${canvas.width}`,
          `ImageXSize/${canvas.width}`,
        ]),
        sendSigWebCommand(baseUrl, [
          `SetImageYSize/${canvas.height}`,
          `ImageYSize/${canvas.height}`,
        ]),
        sendSigWebCommand(baseUrl, [
          `SetDisplayXSize/${canvas.width}`,
          `DisplayXSize/${canvas.width}`,
        ]),
        sendSigWebCommand(baseUrl, [
          `SetDisplayYSize/${canvas.height}`,
          `DisplayYSize/${canvas.height}`,
        ]),
        sendSigWebCommand(baseUrl, ['SetImagePenWidth/5', 'ImagePenWidth/5']),
        sendSigWebCommand(baseUrl, ['SetJustifyMode/5', 'JustifyMode/5']),
      ]);

      // 3. Limpiar buffer del pad y activar captura física (SetTabletState/1)
      await sendSigWebCommand(baseUrl, ['ClearTablet', 'ClearSignature']);
      const tabletActivation = await sendSigWebCommand(baseUrl, [
        'SetTabletState/1',
        'TabletState/1',
      ]);

      if (!tabletActivation.ok) {
        throw new Error(
          `SigWeb no aceptó SetTabletState/1 (HTTP ${tabletActivation.status || 'sin respuesta'}).`
        );
      }

      // Verificar si el servicio reporta TabletState activo (= 1)
      const activeStateVal = await querySigWebInt(baseUrl, [
        'GetTabletState',
        'TabletState',
      ]);
      if (activeStateVal === 0 && tabletActivation.text.trim() === '0') {
        throw new Error(
          'El lector físico Topaz devolvió TabletState = 0. Verifica la conexión USB del dispositivo o cierra otra pestaña que lo esté usando.'
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo inicializar el pad físico Topaz SigWeb.';
      onSessionError?.(msg);
      return null;
    }

    let stopped = false;
    let inFlight = false;
    let lastStrokes = -1;
    let lastPoints = -1;
    let lastDataUrl: string | null = null;
    let consecutivePollErrors = 0;

    // Intervalo cada 75 ms (rango 50-100 ms) para dibujar en tiempo real sobre <canvas>
    const pollTimer = window.setInterval(() => {
      if (stopped || inFlight) return;
      inFlight = true;

      void (async () => {
        try {
          const [strokes, points] = await Promise.all([
            querySigWebInt(baseUrl, ['GetNumberOfStrokes', 'NumberOfStrokes']),
            querySigWebInt(baseUrl, ['NumberOfTabletPoints', 'TotalPoints']),
          ]);
          consecutivePollErrors = 0;

          if (strokes !== lastStrokes || points !== lastPoints) {
            lastStrokes = strokes;
            lastPoints = points;
            onLivePadActivity?.({ strokes, points });

            if (strokes > 0 || points > 0) {
              const liveImg = await querySigWebImage(baseUrl);
              if (liveImg && !stopped) {
                lastDataUrl = liveImg;
                await drawImageDataUrlOntoCanvas(canvas, liveImg);
              } else if (strokes > 0 && !stopped) {
                await drawTabletStrokesFromXY(baseUrl, canvas, strokes);
              }
            }
          }
        } catch {
          consecutivePollErrors += 1;
          if (consecutivePollErrors >= 10 && !stopped) {
            stopped = true;
            window.clearInterval(pollTimer);
            onSessionError?.(
              'Se perdió la comunicación con Topaz SigWeb durante la captura.'
            );
          }
        } finally {
          inFlight = false;
        }
      })();
    }, 75);

    const readCurrentMetrics = async (): Promise<TopazStrokeStatus> => {
      const [strokes, points] = await Promise.all([
        querySigWebInt(baseUrl, ['GetNumberOfStrokes', 'NumberOfStrokes']),
        querySigWebInt(baseUrl, ['NumberOfTabletPoints', 'TotalPoints']),
      ]);
      return { strokes, points };
    };

    const readFinalImage = async (): Promise<string | null> => {
      // Reafirmar dimensiones y justificación centrada (SetJustifyMode/5) antes de leer imagen final
      await Promise.allSettled([
        sendSigWebCommand(baseUrl, [
          `SetImageXSize/${canvas.width}`,
          `ImageXSize/${canvas.width}`,
        ]),
        sendSigWebCommand(baseUrl, [
          `SetImageYSize/${canvas.height}`,
          `ImageYSize/${canvas.height}`,
        ]),
        sendSigWebCommand(baseUrl, ['SetImagePenWidth/5', 'ImagePenWidth/5']),
        sendSigWebCommand(baseUrl, ['SetJustifyMode/5', 'JustifyMode/5']),
      ]);

      const fetched = await querySigWebImage(baseUrl);
      if (fetched) {
        lastDataUrl = fetched;
        return fetched;
      }

      if (lastStrokes > 0) {
        const drew = await drawTabletStrokesFromXY(baseUrl, canvas, lastStrokes);
        if (drew) {
          return canvas.toDataURL('image/png');
        }
      }

      return lastDataUrl;
    };

    return {
      mode: 'sigweb-http',
      stop: async () => {
        stopped = true;
        window.clearInterval(pollTimer);
        await sendSigWebCommand(baseUrl, ['SetTabletState/0', 'TabletState/0']).catch(
          () => undefined
        );
      },
      clear: async () => {
        lastStrokes = 0;
        lastPoints = 0;
        lastDataUrl = null;
        await sendSigWebCommand(baseUrl, ['ClearTablet', 'ClearSignature']).catch(
          () => undefined
        );
      },
      getMetrics: readCurrentMetrics,
      getPointCount: async () => {
        const m = await readCurrentMetrics();
        return Math.max(m.strokes, m.points);
      },
      getImageBase64: readFinalImage,
    };
  }

  // Modo respaldo si existe una versión externa nativa de SigWebTablet.js en window
  if (probe.mode === 'official-script' && win && typeof win.SetTabletState === 'function') {
    try {
      win.Reset?.();
      win.SetDisplayXSize?.(canvas.width);
      win.SetDisplayYSize?.(canvas.height);
      win.SetImageXSize?.(canvas.width);
      win.SetImageYSize?.(canvas.height);
      win.SetImagePenWidth?.(5);
      win.SetJustifyMode?.(5);
      win.ClearTablet?.();

      const tmrHandle = win.SetTabletState(1, ctx, 75);
      let stopped = false;

      const activityPoll = window.setInterval(() => {
        if (stopped) return;
        try {
          const strokes = win.GetNumberOfStrokes?.() ?? 0;
          const points = win.NumberOfTabletPoints?.() ?? 0;
          if (strokes > 0 || points > 0) {
            onLivePadActivity?.({ strokes, points });
          }
        } catch {
          // No-op
        }
      }, 75);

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
        mode: 'official-script',
        stop: async () => {
          stopped = true;
          window.clearInterval(activityPoll);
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
        getMetrics: async () => ({
          strokes: win.GetNumberOfStrokes?.() ?? 0,
          points: win.NumberOfTabletPoints?.() ?? 0,
        }),
        getPointCount: async () =>
          Math.max(
            win.GetNumberOfStrokes?.() ?? 0,
            win.NumberOfTabletPoints?.() ?? 0
          ),
        getImageBase64,
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo activar el lector Topaz con SetTabletState.';
      onSessionError?.(msg);
      return null;
    }
  }

  return null;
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
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    const cleanNombre = workerNombre.trim() || 'TRABAJADOR';
    const cleanDni = workerDni.trim();
    const maxStampWidth = Math.min(canvas.width - 16, 340);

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
