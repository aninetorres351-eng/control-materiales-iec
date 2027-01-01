import * as XLSX from 'xlsx';
import {
  getProjectMeta,
  projectSupportsTagSerie,
  type HistorialAuditoria,
  type IngresoAlmacen,
  type MasterStockItem,
  type MaterialIsometrico,
  type ProjectCode,
} from '../types/database';

/**
 * Returns today's date in Peru (America/Lima, UTC-5) formatted as YYYY-MM-DD.
 */
export function getPeruTodayYmd(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback below
  }
  const limaMs = date.getTime() - 5 * 60 * 60 * 1000;
  const d = new Date(limaMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/**
 * Returns exact current local time in Peru (America/Lima, UTC-5) as HH:mm:ss.
 */
export function getPeruCurrentHms(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Lima',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    let hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
    if (hour === '24') hour = '00';
    const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
    const second = parts.find((p) => p.type === 'second')?.value ?? '00';
    return `${hour}:${minute}:${second}`;
  } catch {
    const limaMs = date.getTime() - 5 * 60 * 60 * 1000;
    const d = new Date(limaMs);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  }
}

/**
 * Combines a YYYY-MM-DD date string with current Peru HH:mm:ss and -05:00 offset.
 */
export function combinePeruDateWithCurrentTime(
  ymd: string,
  now: Date = new Date()
): string {
  const cleanYmd = /^\d{4}-\d{2}-\d{2}$/.test(ymd.trim())
    ? ymd.trim()
    : getPeruTodayYmd(now);
  return `${cleanYmd}T${getPeruCurrentHms(now)}-05:00`;
}

export interface ParsedDispatchDateTime {
  ymd: string;
  ddmmyyyy: string;
  hms: string;
  tz: string;
}

/**
 * Pure string parser for fecha_retiro (ISO "2026-12-12T07:11:24-05:00" or legacy "12/12/2026 07:11:24").
 * Never invokes new Date(str) in UTC, avoiding off-by-one day shifts.
 */
export function parseDispatchDateTime(raw: string): ParsedDispatchDateTime {
  const value = (raw ?? '').trim();
  if (!value) {
    return { ymd: '', ddmmyyyy: '', hms: '', tz: '-05:00' };
  }

  const isoMatch = value.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}:\d{2})(?:\.\d+)?([+-]\d{2}:?\d{2}|Z)?)?/i
  );
  if (isoMatch) {
    const [, yyyy, mm, dd, hms = '', tz = '-05:00'] = isoMatch;
    return {
      ymd: `${yyyy}-${mm}-${dd}`,
      ddmmyyyy: `${dd}/${mm}/${yyyy}`,
      hms,
      tz,
    };
  }

  const latamMatch = value.match(
    /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}:\d{2}:\d{2}))?/
  );
  if (latamMatch) {
    const [, dd, mm, yyyy, hms = ''] = latamMatch;
    return {
      ymd: `${yyyy}-${mm}-${dd}`,
      ddmmyyyy: `${dd}/${mm}/${yyyy}`,
      hms,
      tz: '-05:00',
    };
  }

  return { ymd: '', ddmmyyyy: '', hms: '', tz: '-05:00' };
}

/**
 * Replaces ONLY YYYY-MM-DD in an existing timestamp string while preserving
 * exact HH:mm:ss and timezone (-05:00).
 */
export function replaceDatePreservingTime(
  existingRaw: string,
  nextYmd: string,
  fallbackNow: Date = new Date()
): string {
  const cleanYmd = nextYmd.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanYmd)) {
    return existingRaw;
  }

  const trimmed = (existingRaw ?? '').trim();
  if (!trimmed) {
    return `${cleanYmd}T${getPeruCurrentHms(fallbackNow)}-05:00`;
  }

  const isoPrefixMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})(.*)$/);
  if (isoPrefixMatch) {
    const suffix = isoPrefixMatch[2];
    if (suffix && /\d{2}:\d{2}:\d{2}/.test(suffix)) {
      const hasOffset = /([+-]\d{2}:?\d{2}|Z)$/i.test(suffix);
      return hasOffset ? `${cleanYmd}${suffix}` : `${cleanYmd}${suffix}-05:00`;
    }
    return `${cleanYmd}T${getPeruCurrentHms(fallbackNow)}-05:00`;
  }

  const latamMatch = trimmed.match(
    /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}:\d{2}:\d{2}))?/
  );
  if (latamMatch) {
    const hms = latamMatch[4] || getPeruCurrentHms(fallbackNow);
    return `${cleanYmd}T${hms}-05:00`;
  }

  return `${cleanYmd}T${getPeruCurrentHms(fallbackNow)}-05:00`;
}

export function formatFechaRetiro(date: Date = new Date()): string {
  return combinePeruDateWithCurrentTime(getPeruTodayYmd(date), date);
}

export function formatFechaCorta(date: Date = new Date()): string {
  const [yyyy, mm, dd] = getPeruTodayYmd(date).split('-');
  return `${dd}/${mm}/${yyyy}`;
}

export function parseNumericInput(raw: string): number {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return 0;

  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf('.') > cleaned.lastIndexOf(',')) {
      normalized = cleaned.replace(/,/g, '');
    } else {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    }
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return 0;
  return Math.round(parsed * 1000) / 1000;
}

export function formatQuantity(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const rounded = Math.round(val * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function computeRestaSalir(cantidadSoli: number, cantRet: number): number {
  const diff = (Number(cantidadSoli) || 0) - (Number(cantRet) || 0);
  return Math.round(diff * 1000) / 1000;
}

/**
 * Normalizes physical barcode scanner input from Spanish keyboard layouts
 * where '-' arrives as "'" or "?" and ensures uppercase code formatting.
 */
export function normalizeScannerSearch(value: string): string {
  return value.replace(/['’´?]/g, '-').toUpperCase();
}

export function matchesCodigoQuery(codigo: string, normalizedQueryLower: string): boolean {
  if (!normalizedQueryLower) return true;
  const codeLower = codigo.toLowerCase();
  if (codeLower.includes(normalizedQueryLower)) return true;
  const compactQuery = normalizedQueryLower.replace(/-/g, '');
  if (!compactQuery) return false;
  return codeLower.replace(/-/g, '').includes(compactQuery);
}

export function findMasterItemByCode(
  masterItems: MasterStockItem[],
  rawCode: string
): MasterStockItem | undefined {
  const clean = normalizeScannerSearch(rawCode).trim();
  if (!clean) return undefined;
  const compact = clean.replace(/-/g, '');

  const exact = masterItems.find(
    (item) => normalizeScannerSearch(item.codigo).trim() === clean
  );
  if (exact) return exact;

  return masterItems.find(
    (item) => normalizeScannerSearch(item.codigo).replace(/-/g, '').trim() === compact
  );
}

export type CodigoSortDirection = 'asc' | 'desc';

/**
 * Natural alphanumeric comparator for material codes (MAT00001, IECEI00001, FGEI00001, etc.).
 * Empty codes are always pushed to the bottom so coded rows stay correlatively ordered.
 */
export function compareByCodigoNatural(
  aCodigo: string,
  bCodigo: string,
  direction: CodigoSortDirection = 'asc'
): number {
  const a = (aCodigo ?? '').trim();
  const b = (bCodigo ?? '').trim();
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const cmp = a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  return direction === 'asc' ? cmp : -cmp;
}

function getSalidaSortTimestamp(row: {
  fecha_retiro?: string;
  created_at?: string;
}): number {
  const parsed = parseDispatchDateTime(row.fecha_retiro ?? '');
  if (parsed.ymd) {
    const hms = parsed.hms || '00:00:00';
    let tz = parsed.tz || '-05:00';
    if (/^[+-]\d{4}$/.test(tz)) {
      tz = `${tz.slice(0, 3)}:${tz.slice(3)}`;
    }
    const ms = Date.parse(`${parsed.ymd}T${hms}${tz}`);
    if (Number.isFinite(ms)) return ms;
  }
  if (row.created_at) {
    const ms = Date.parse(row.created_at);
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

/**
 * Descending chronological comparator for SALIDAS rows so the newest withdrawal
 * always appears at the top. Uses fecha_retiro first, then created_at, then id DESC.
 */
export function compareByFechaSalidaDesc(
  a: { fecha_retiro?: string; created_at?: string; id: number },
  b: { fecha_retiro?: string; created_at?: string; id: number }
): number {
  const tsA = getSalidaSortTimestamp(a);
  const tsB = getSalidaSortTimestamp(b);
  if (tsA !== tsB) return tsB - tsA;
  const createdA = a.created_at ? Date.parse(a.created_at) : 0;
  const createdB = b.created_at ? Date.parse(b.created_at) : 0;
  if (
    Number.isFinite(createdA) &&
    Number.isFinite(createdB) &&
    createdA !== createdB
  ) {
    return createdB - createdA;
  }
  return (b.id || 0) - (a.id || 0);
}

export function exportWorkbookToXlsx(params: {
  masterItems: MasterStockItem[];
  codeLookupItems?: MasterStockItem[];
  ingresos: IngresoAlmacen[];
  salidas: MaterialIsometrico[];
  auditLogs?: HistorialAuditoria[];
  proyecto?: ProjectCode;
  isFiltered?: boolean;
  filename?: string;
}): void {
  const {
    masterItems,
    codeLookupItems,
    ingresos,
    salidas,
    auditLogs = [],
    proyecto = 'IEC',
    isFiltered = false,
    filename,
  } = params;
  const projectMeta = getProjectMeta(proyecto);
  const showTagSerie = projectSupportsTagSerie(proyecto);

  const workbook = XLSX.utils.book_new();

  // Sheet 1: Master_General
  const masterHeaders = showTagSerie
    ? [
        'CODIGO',
        'Descripción',
        'Und',
        'TOTAL INGRESADO',
        'Tag',
        'Serie',
        'Ubicación',
        'TOTAL SALIDAS',
        'STOCK ACTUAL',
        'ESTADO DE STOCK',
        'Estado Físico',
        'Fecha Verificación',
      ]
    : [
        'CODIGO',
        'Descripción',
        'Und',
        'TOTAL INGRESADO',
        'Ubicación',
        'TOTAL SALIDAS',
        'STOCK ACTUAL',
        'ESTADO DE STOCK',
        'Estado Físico',
        'Fecha Verificación',
      ];
  const sortedMasterItems = [...masterItems].sort((a, b) => {
    const cmp = compareByCodigoNatural(a.codigo, b.codigo, 'asc');
    if (cmp !== 0) return cmp;
    return a.descripcion.localeCompare(b.descripcion);
  });

  const masterData = [
    masterHeaders,
    ...sortedMasterItems.map((item) => {
      const isOutOfStock =
        item.stockActual <= 0 || item.estadoStock === 'SIN STOCK';
      const displayedEstadoFisico = isOutOfStock
        ? 'DESPACHADO'
        : (item.estadoFisico ?? 'POR UBICAR');
      const displayedFechaVerif = isOutOfStock
        ? ''
        : (item.fechaVerificacionFisica ?? '');

      return showTagSerie
        ? [
            item.codigo,
            item.descripcion,
            item.und,
            item.totalIngresado,
            item.tag ?? '',
            item.serie ?? '',
            item.ubicacion ?? '',
            item.totalSalidas,
            item.stockActual,
            item.estadoStock,
            displayedEstadoFisico,
            displayedFechaVerif,
          ]
        : [
            item.codigo,
            item.descripcion,
            item.und,
            item.totalIngresado,
            item.ubicacion ?? '',
            item.totalSalidas,
            item.stockActual,
            item.estadoStock,
            displayedEstadoFisico,
            displayedFechaVerif,
          ];
    }),
  ];
  const wsMaster = XLSX.utils.aoa_to_sheet(masterData);
  wsMaster['!cols'] = showTagSerie
    ? [
        { wch: 16 },
        { wch: 52 },
        { wch: 10 },
        { wch: 18 },
        { wch: 18 },
        { wch: 20 },
        { wch: 22 },
        { wch: 16 },
        { wch: 16 },
        { wch: 16 },
        { wch: 24 },
        { wch: 20 },
      ]
    : [
        { wch: 16 },
        { wch: 52 },
        { wch: 10 },
        { wch: 18 },
        { wch: 22 },
        { wch: 16 },
        { wch: 16 },
        { wch: 16 },
        { wch: 24 },
        { wch: 20 },
      ];
  XLSX.utils.book_append_sheet(workbook, wsMaster, 'Master_General');

  // Sheet 2: Ingresos
  const ingresosHeaders = showTagSerie
    ? [
        'CODIGO',
        'Descripción',
        'Und',
        'Cant.',
        'Tag',
        'Serie',
        'Ubicación',
        'Fecha de Ingreso',
        'Hora de Ingreso',
        'Documento / Guía',
        'Tipo de Movimiento',
        'Usuario Responsable',
      ]
    : [
        'CODIGO',
        'Descripción',
        'Und',
        'Cant.',
        'Ubicación',
        'Fecha de Ingreso',
        'Hora de Ingreso',
        'Documento / Guía',
        'Tipo de Movimiento',
        'Usuario Responsable',
      ];
  const sortedIngresos = [...ingresos].sort((a, b) => {
    const cmp = compareByCodigoNatural(a.codigo, b.codigo, 'asc');
    if (cmp !== 0) return cmp;
    return a.id - b.id;
  });

  const ingresosData = [
    ingresosHeaders,
    ...sortedIngresos.map((row) => {
      const parsedIng = parseDispatchDateTime(row.fecha_ingreso);
      return showTagSerie
        ? [
            row.codigo,
            row.descripcion,
            row.und,
            row.cant,
            row.tag ?? '',
            row.serie ?? '',
            row.ubicacion ?? '',
            parsedIng.ddmmyyyy || row.fecha_ingreso,
            parsedIng.hms,
            row.documento_guia,
            row.tipo_movimiento,
            row.usuario_registro,
          ]
        : [
            row.codigo,
            row.descripcion,
            row.und,
            row.cant,
            row.ubicacion ?? '',
            parsedIng.ddmmyyyy || row.fecha_ingreso,
            parsedIng.hms,
            row.documento_guia,
            row.tipo_movimiento,
            row.usuario_registro,
          ];
    }),
  ];
  const wsIngresos = XLSX.utils.aoa_to_sheet(ingresosData);
  wsIngresos['!cols'] = showTagSerie
    ? [
        { wch: 16 },
        { wch: 48 },
        { wch: 10 },
        { wch: 12 },
        { wch: 18 },
        { wch: 20 },
        { wch: 22 },
        { wch: 16 },
        { wch: 14 },
        { wch: 22 },
        { wch: 24 },
        { wch: 26 },
      ]
    : [
        { wch: 16 },
        { wch: 48 },
        { wch: 10 },
        { wch: 12 },
        { wch: 22 },
        { wch: 16 },
        { wch: 14 },
        { wch: 22 },
        { wch: 24 },
        { wch: 26 },
      ];
  XLSX.utils.book_append_sheet(workbook, wsIngresos, 'Ingresos');

  // Sheet 3: Salidas_Isometricos
  const codeByDesc = new Map<string, string>();
  for (const item of codeLookupItems ?? masterItems) {
    if (item.codigo && !codeByDesc.has(item.normalizedDesc)) {
      codeByDesc.set(item.normalizedDesc, item.codigo);
    }
  }

  const salidasHeaders = [
    'Hoja',
    'Línea N°',
    'Código',
    'Descripción',
    'Categoría',
    'Cant. Retirada',
    'Unidad',
    'DNI',
    'Nombre',
    'Cargo',
    'Fecha Despacho',
    'Hora Despacho',
    'Estado',
    'Tipo de Movimiento',
    'Usuario Responsable',
  ];
  const sortedSalidas = [...salidas].sort(compareByFechaSalidaDesc);

  const salidasData = [
    salidasHeaders,
    ...sortedSalidas.map((row) => {
      const parsedDt = parseDispatchDateTime(row.fecha_retiro);
      return [
        row.hoja,
        row.linea_n,
        codeByDesc.get(row.descripcion.trim().replace(/\s+/g, ' ').toUpperCase()) ?? '',
        row.descripcion,
        row.categoria,
        row.cant_ret,
        row.unidad,
        row.dni,
        row.nombre,
        row.cargo,
        parsedDt.ddmmyyyy,
        parsedDt.hms,
        row.estado,
        row.tipo_movimiento,
        row.usuario_registro,
      ];
    }),
  ];
  const wsSalidas = XLSX.utils.aoa_to_sheet(salidasData);
  wsSalidas['!cols'] = [
    { wch: 10 },
    { wch: 20 },
    { wch: 14 },
    { wch: 48 },
    { wch: 18 },
    { wch: 14 },
    { wch: 10 },
    { wch: 12 },
    { wch: 28 },
    { wch: 22 },
    { wch: 16 },
    { wch: 14 },
    { wch: 14 },
    { wch: 24 },
    { wch: 26 },
  ];
  XLSX.utils.book_append_sheet(workbook, wsSalidas, 'Salidas_Isometricos');

  // Sheet 4: Auditoria_Movimientos (cronológico)
  const sortedAudit = [...auditLogs].sort((a, b) => {
    const cmpFecha = a.fecha_hora.localeCompare(b.fecha_hora);
    if (cmpFecha !== 0) return cmpFecha;
    return a.id - b.id;
  });

  const auditHeaders = [
    'Fecha',
    'Hora',
    'Usuario Responsable',
    'Correo',
    'Tipo de Movimiento',
    'Detalle de la Operación',
  ];
  const auditData = [
    auditHeaders,
    ...sortedAudit.map((entry) => {
      const parsed = parseDispatchDateTime(entry.fecha_hora);
      return [
        parsed.ddmmyyyy || entry.fecha_hora,
        parsed.hms,
        entry.usuario_nombre,
        entry.usuario_correo,
        entry.tipo_movimiento,
        entry.detalle,
      ];
    }),
  ];
  const wsAudit = XLSX.utils.aoa_to_sheet(auditData);
  wsAudit['!cols'] = [
    { wch: 14 },
    { wch: 12 },
    { wch: 26 },
    { wch: 28 },
    { wch: 26 },
    { wch: 68 },
  ];
  XLSX.utils.book_append_sheet(workbook, wsAudit, 'Auditoria_Movimientos');

  const now = new Date();
  const todayYmd = getPeruTodayYmd(now);
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(
    now.getMinutes()
  ).padStart(2, '0')}`;

  const defaultFilename = isFiltered
    ? `Inventario_${projectMeta.fileSlug}_FILTRADO_${todayYmd}.xlsx`
    : `Control_Materiales_${projectMeta.fileSlug}_Malvinas_${stamp}.xlsx`;

  XLSX.writeFile(workbook, filename ?? defaultFilename);
}

/**
 * Exports currently visible (filtered) Salidas rows to an Excel (.xlsx) report
 * named reporte_salidas_<PROYECTO>_YYYY-MM-DD.xlsx.
 */
export function exportSalidasToXlsx(params: {
  salidas: MaterialIsometrico[];
  masterItems: MasterStockItem[];
  proyecto?: ProjectCode;
  isFiltered?: boolean;
  filename?: string;
}): void {
  const { salidas, masterItems, proyecto = 'IEC', isFiltered = false, filename } = params;
  const projectMeta = getProjectMeta(proyecto);

  const codeByDesc = new Map<string, string>();
  for (const item of masterItems) {
    if (item.codigo && !codeByDesc.has(item.normalizedDesc)) {
      codeByDesc.set(item.normalizedDesc, item.codigo);
    }
  }

  const headers = [
    'Hoja',
    'Línea N°',
    'Código',
    'Descripción',
    'Categoría',
    'Cant. Retirada',
    'Unidad',
    'DNI',
    'Nombre',
    'Cargo',
    'Fecha Despacho',
    'Hora Despacho',
    'Estado',
    'Tipo de Movimiento',
    'Usuario Responsable',
  ];

  const sortedSalidas = [...salidas].sort(compareByFechaSalidaDesc);

  const rowsData = sortedSalidas.map((row) => {
    const parsedDt = parseDispatchDateTime(row.fecha_retiro);
    const normalizedDesc = row.descripcion.trim().replace(/\s+/g, ' ').toUpperCase();
    return [
      row.hoja,
      row.linea_n,
      codeByDesc.get(normalizedDesc) ?? '',
      row.descripcion,
      row.categoria,
      row.cant_ret,
      row.unidad,
      row.dni,
      row.nombre,
      row.cargo,
      parsedDt.ddmmyyyy,
      parsedDt.hms,
      row.estado,
      row.tipo_movimiento,
      row.usuario_registro,
    ];
  });

  const workbook = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rowsData]);
  ws['!cols'] = [
    { wch: 10 },
    { wch: 20 },
    { wch: 14 },
    { wch: 48 },
    { wch: 18 },
    { wch: 14 },
    { wch: 10 },
    { wch: 12 },
    { wch: 28 },
    { wch: 22 },
    { wch: 16 },
    { wch: 14 },
    { wch: 15 },
    { wch: 24 },
    { wch: 26 },
  ];
  XLSX.utils.book_append_sheet(workbook, ws, 'Salidas_Isometricos');

  const todayYmd = getPeruTodayYmd();
  const defaultFilename = isFiltered
    ? `reporte_salidas_${projectMeta.fileSlug}_FILTRADO_${todayYmd}.xlsx`
    : `reporte_salidas_${projectMeta.fileSlug}_${todayYmd}.xlsx`;
  XLSX.writeFile(workbook, filename ?? defaultFilename);
}
