import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthSessionProfile } from '../types/database';
import { isSchemaMissingError, recordAuditEvents } from './auditLogger';
import { getPeruCurrentHms, getPeruTodayYmd } from './formatters';

export const LS_LAST_BACKUP_DATE = 'iec_malvinas_last_backup_date';
export const LS_LAST_BACKUP_AT = 'iec_malvinas_last_backup_at';
export const MAX_CLOUD_BACKUPS = 7;

export type BackupModuleKey =
  | 'materiales'
  | 'ingresos'
  | 'historial'
  | 'trabajadores'
  | 'usuarios';

export type RestoreMode = 'combinar' | 'reemplazar';

export interface BackupSummary {
  materiales: number;
  ingresos: number;
  despachos_historial: number;
  trabajadores: number;
  usuarios: number;
  total: number;
  sizeBytes: number;
}

export interface BackupDataTables {
  materiales_isometrico: Record<string, unknown>[];
  ingresos_almacen: Record<string, unknown>[];
  historial_auditoria: Record<string, unknown>[];
  trabajadores: Record<string, unknown>[];
  usuarios_app: Record<string, unknown>[];
  perfiles?: Record<string, unknown>[];
}

export interface BackupPayload {
  version: string;
  app: string;
  fecha: string;
  generado_en: string;
  generado_por: string;
  usuarios_tabla?: 'perfiles' | 'usuarios_app';
  resumen: BackupSummary;
  datos: BackupDataTables;
}

export interface CloudBackupMeta {
  fecha: string;
  resumen: BackupSummary;
  created_at: string;
}

export interface LastBackupInfo {
  fecha: string | null;
  formattedDateTime: string | null;
  shortLabel: string | null;
  isToday: boolean;
}

export interface LiveCounts {
  materiales: number;
  ingresos: number;
  despachos_historial: number;
  trabajadores: number;
  usuarios: number;
  total: number;
}

export interface RestoreModuleResult {
  key: BackupModuleKey;
  label: string;
  restored: number;
  deleted: number;
  skipped: boolean;
  error?: string;
}

export const BACKUP_MODULE_LABELS: Record<BackupModuleKey, string> = {
  materiales: 'Materiales (materiales_isometrico)',
  ingresos: 'Ingresos (ingresos_almacen)',
  historial: 'Despachos / Historial (historial_auditoria)',
  trabajadores: 'Trabajadores (trabajadores)',
  usuarios: 'Usuarios (perfiles / usuarios_app)',
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function getBackupFilename(fechaYmd: string): string {
  const safeFecha = /^\d{4}-\d{2}-\d{2}$/.test(fechaYmd)
    ? fechaYmd
    : getPeruTodayYmd();
  return `RESPALDO_MATERIALES_IEC_${safeFecha}.json`;
}

function formatPeruDisplayDateTime(date: Date = new Date()): {
  full: string;
  short: string;
} {
  const ymd = getPeruTodayYmd(date);
  const hms = getPeruCurrentHms(date);
  const [yyyy, mm, dd] = ymd.split('-');
  const hhmm = hms.slice(0, 5);
  return {
    full: `${dd}/${mm}/${yyyy} ${hms}`,
    short: `${dd}/${mm} ${hhmm}`,
  };
}

export function getLastBackupInfo(): LastBackupInfo {
  if (typeof window === 'undefined') {
    return { fecha: null, formattedDateTime: null, shortLabel: null, isToday: false };
  }
  const fecha = window.localStorage.getItem(LS_LAST_BACKUP_DATE);
  const formatted = window.localStorage.getItem(LS_LAST_BACKUP_AT);
  const today = getPeruTodayYmd();
  let shortLabel: string | null = null;
  if (formatted) {
    const match = formatted.match(/^(\d{2})\/(\d{2})\/\d{4}\s+(\d{2}:\d{2})/);
    shortLabel = match ? `${match[1]}/${match[2]} ${match[3]}` : formatted;
  } else if (fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    const [, mm, dd] = fecha.split('-');
    shortLabel = `${dd}/${mm}`;
  }
  return {
    fecha,
    formattedDateTime: formatted,
    shortLabel,
    isToday: fecha === today,
  };
}

export function markLocalBackupCompleted(
  fechaYmd: string = getPeruTodayYmd(),
  now: Date = new Date()
): LastBackupInfo {
  const display = formatPeruDisplayDateTime(now);
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(LS_LAST_BACKUP_DATE, fechaYmd);
    window.localStorage.setItem(LS_LAST_BACKUP_AT, display.full);
  }
  return {
    fecha: fechaYmd,
    formattedDateTime: display.full,
    shortLabel: display.short,
    isToday: fechaYmd === getPeruTodayYmd(now),
  };
}

export function triggerJsonDownload(payload: BackupPayload, filename?: string): void {
  const content = JSON.stringify(payload, null, 2);
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename ?? getBackupFilename(payload.fecha);
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function estimateJsonSizeBytes(value: unknown): number {
  try {
    const text = JSON.stringify(value);
    return new Blob([text]).size;
  } catch {
    return 0;
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toRecordArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isPlainRecord);
}

function isMissingTable(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = (err.message ?? '').toLowerCase();
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

/**
 * Paginates through all rows of a Supabase table in chunks of 1000 so
 * PostgREST default limits never truncate a backup snapshot.
 */
async function fetchAllTableRows(
  supabase: SupabaseClient,
  tableName: string
): Promise<{ rows: Record<string, unknown>[]; missingTable: boolean; error?: string }> {
  const pageSize = 1000;
  let from = 0;
  const collected: Record<string, unknown>[] = [];

  for (;;) {
    const { data, error } = await supabase
      .from(tableName)
      .select('*')
      .range(from, from + pageSize - 1);

    if (error) {
      if (isMissingTable(error)) {
        return { rows: [], missingTable: true };
      }
      return { rows: collected, missingTable: false, error: error.message };
    }

    const batch = toRecordArray(data);
    collected.push(...batch);
    if (batch.length < pageSize) {
      break;
    }
    from += pageSize;
  }

  return { rows: collected, missingTable: false };
}

async function fetchUsersRows(supabase: SupabaseClient): Promise<{
  rows: Record<string, unknown>[];
  table: 'perfiles' | 'usuarios_app';
  error?: string;
}> {
  const perfilesRes = await fetchAllTableRows(supabase, 'perfiles');
  if (!perfilesRes.missingTable) {
    return { rows: perfilesRes.rows, table: 'perfiles', error: perfilesRes.error };
  }
  const legacyRes = await fetchAllTableRows(supabase, 'usuarios_app');
  return { rows: legacyRes.rows, table: 'usuarios_app', error: legacyRes.error };
}

export async function fetchLiveTableCounts(
  supabase: SupabaseClient
): Promise<{ counts: LiveCounts; error?: string }> {
  const countTable = async (name: string): Promise<{ count: number; missing: boolean }> => {
    const { count, error } = await supabase
      .from(name)
      .select('*', { count: 'exact', head: true });
    if (error) {
      if (isMissingTable(error)) return { count: 0, missing: true };
      return { count: 0, missing: false };
    }
    return { count: count ?? 0, missing: false };
  };

  const [mat, ing, aud, trab, perf] = await Promise.all([
    countTable('materiales_isometrico'),
    countTable('ingresos_almacen'),
    countTable('historial_auditoria'),
    countTable('trabajadores'),
    countTable('perfiles'),
  ]);

  let usuariosCount = perf.count;
  if (perf.missing) {
    const legacy = await countTable('usuarios_app');
    usuariosCount = legacy.count;
  }

  const total = mat.count + ing.count + aud.count + trab.count + usuariosCount;
  return {
    counts: {
      materiales: mat.count,
      ingresos: ing.count,
      despachos_historial: aud.count,
      trabajadores: trab.count,
      usuarios: usuariosCount,
      total,
    },
  };
}

export async function buildFullBackupPayload(
  supabase: SupabaseClient,
  currentUser: AuthSessionProfile | null
): Promise<{ payload: BackupPayload; warnings: string[] }> {
  const warnings: string[] = [];
  const [matRes, ingRes, audRes, trabRes, usrRes] = await Promise.all([
    fetchAllTableRows(supabase, 'materiales_isometrico'),
    fetchAllTableRows(supabase, 'ingresos_almacen'),
    fetchAllTableRows(supabase, 'historial_auditoria'),
    fetchAllTableRows(supabase, 'trabajadores'),
    fetchUsersRows(supabase),
  ]);

  if (matRes.error) warnings.push(`materiales_isometrico: ${matRes.error}`);
  if (ingRes.error) warnings.push(`ingresos_almacen: ${ingRes.error}`);
  if (audRes.error) warnings.push(`historial_auditoria: ${audRes.error}`);
  if (trabRes.error) warnings.push(`trabajadores: ${trabRes.error}`);
  if (usrRes.error) warnings.push(`${usrRes.table}: ${usrRes.error}`);

  const datos: BackupDataTables = {
    materiales_isometrico: matRes.rows,
    ingresos_almacen: ingRes.rows,
    historial_auditoria: audRes.rows,
    trabajadores: trabRes.rows,
    usuarios_app: usrRes.rows,
    ...(usrRes.table === 'perfiles' ? { perfiles: usrRes.rows } : {}),
  };

  const sizeBytes = estimateJsonSizeBytes(datos);
  const fecha = getPeruTodayYmd();
  const display = formatPeruDisplayDateTime(new Date());

  const resumen: BackupSummary = {
    materiales: matRes.rows.length,
    ingresos: ingRes.rows.length,
    despachos_historial: audRes.rows.length,
    trabajadores: trabRes.rows.length,
    usuarios: usrRes.rows.length,
    total:
      matRes.rows.length +
      ingRes.rows.length +
      audRes.rows.length +
      trabRes.rows.length +
      usrRes.rows.length,
    sizeBytes,
  };

  const payload: BackupPayload = {
    version: '1.0',
    app: 'Control de Materiales - Planta de Gas Malvinas',
    fecha,
    generado_en: display.full,
    generado_por: currentUser
      ? `${currentUser.nombre} (${currentUser.email})`
      : 'Sistema automático',
    usuarios_tabla: usrRes.table,
    resumen,
    datos,
  };

  return { payload, warnings };
}

export async function saveDailySnapshotToSupabase(
  supabase: SupabaseClient,
  payload: BackupPayload
): Promise<{
  ok: boolean;
  missingTable: boolean;
  prunedCount: number;
  error?: string;
}> {
  const { error: upsertErr } = await supabase.from('respaldos_diarios').upsert(
    {
      fecha: payload.fecha,
      datos: payload.datos,
      resumen: payload.resumen,
      created_at: new Date().toISOString(),
    },
    { onConflict: 'fecha' }
  );

  if (upsertErr) {
    if (isMissingTable(upsertErr)) {
      return {
        ok: false,
        missingTable: true,
        prunedCount: 0,
        error: 'Falta crear la tabla respaldos_diarios en Supabase.',
      };
    }
    return {
      ok: false,
      missingTable: false,
      prunedCount: 0,
      error: upsertErr.message,
    };
  }

  let prunedCount = 0;
  const { data: allDates, error: listErr } = await supabase
    .from('respaldos_diarios')
    .select('fecha')
    .order('fecha', { ascending: false });

  if (!listErr && Array.isArray(allDates) && allDates.length > MAX_CLOUD_BACKUPS) {
    const staleDates = allDates
      .slice(MAX_CLOUD_BACKUPS)
      .map((row) => String((row as { fecha?: unknown }).fecha ?? ''))
      .filter(Boolean);
    if (staleDates.length > 0) {
      const { error: delErr } = await supabase
        .from('respaldos_diarios')
        .delete()
        .in('fecha', staleDates);
      if (!delErr) {
        prunedCount = staleDates.length;
      }
    }
  }

  return { ok: true, missingTable: false, prunedCount };
}

export async function checkTodayCloudBackupExists(
  supabase: SupabaseClient,
  fechaYmd: string = getPeruTodayYmd()
): Promise<{ exists: boolean; missingTable: boolean }> {
  const { data, error } = await supabase
    .from('respaldos_diarios')
    .select('fecha')
    .eq('fecha', fechaYmd)
    .maybeSingle();

  if (error) {
    return { exists: false, missingTable: isMissingTable(error) };
  }
  return { exists: Boolean(data), missingTable: false };
}

export async function listCloudBackups(
  supabase: SupabaseClient
): Promise<{ backups: CloudBackupMeta[]; missingTable: boolean; error?: string }> {
  const { data, error } = await supabase
    .from('respaldos_diarios')
    .select('fecha, resumen, created_at')
    .order('fecha', { ascending: false })
    .limit(MAX_CLOUD_BACKUPS);

  if (error) {
    if (isMissingTable(error)) {
      return { backups: [], missingTable: true };
    }
    return { backups: [], missingTable: false, error: error.message };
  }

  const backups: CloudBackupMeta[] = (data ?? []).map((raw) => {
    const r = raw as Record<string, unknown>;
    const rawResumen = isPlainRecord(r.resumen) ? r.resumen : {};
    const materiales = Number(rawResumen.materiales) || 0;
    const ingresos = Number(rawResumen.ingresos) || 0;
    const despachos_historial = Number(rawResumen.despachos_historial) || 0;
    const trabajadores = Number(rawResumen.trabajadores) || 0;
    const usuarios = Number(rawResumen.usuarios) || 0;
    const total =
      Number(rawResumen.total) ||
      materiales + ingresos + despachos_historial + trabajadores + usuarios;

    return {
      fecha: String(r.fecha ?? ''),
      created_at: String(r.created_at ?? ''),
      resumen: {
        materiales,
        ingresos,
        despachos_historial,
        trabajadores,
        usuarios,
        total,
        sizeBytes: Number(rawResumen.sizeBytes) || 0,
      },
    };
  });

  return { backups, missingTable: false };
}

export async function fetchCloudBackupPayload(
  supabase: SupabaseClient,
  fecha: string
): Promise<{ payload: BackupPayload | null; error?: string }> {
  const { data, error } = await supabase
    .from('respaldos_diarios')
    .select('fecha, datos, resumen, created_at')
    .eq('fecha', fecha)
    .maybeSingle();

  if (error) {
    return { payload: null, error: error.message };
  }
  if (!data) {
    return { payload: null, error: `No se encontró el respaldo del ${fecha}.` };
  }

  const row = data as Record<string, unknown>;
  const parsed = parseAndValidateBackupJson({
    version: '1.0',
    app: 'Control de Materiales - Planta de Gas Malvinas',
    fecha: String(row.fecha ?? fecha),
    generado_en: String(row.created_at ?? fecha),
    generado_por: 'Respaldo en nube (Supabase)',
    resumen: row.resumen,
    datos: row.datos,
  });

  if (!parsed.payload) {
    return { payload: null, error: parsed.error || 'El respaldo almacenado no es válido.' };
  }
  return { payload: parsed.payload };
}

export function parseAndValidateBackupJson(raw: unknown): {
  payload: BackupPayload | null;
  error?: string;
} {
  if (!isPlainRecord(raw)) {
    return {
      payload: null,
      error: 'El archivo JSON no tiene un formato de objeto válido.',
    };
  }

  const source = isPlainRecord(raw.datos) ? raw.datos : raw;

  const hasKnownKey =
    'materiales_isometrico' in source ||
    'ingresos_almacen' in source ||
    'historial_auditoria' in source ||
    'despachos' in source ||
    'trabajadores' in source ||
    'usuarios_app' in source ||
    'perfiles' in source;

  if (!hasKnownKey) {
    return {
      payload: null,
      error:
        'El JSON no contiene ninguna de las tablas esperadas (materiales_isometrico, ingresos_almacen, historial_auditoria, trabajadores, perfiles/usuarios_app).',
    };
  }

  const materiales = toRecordArray(source.materiales_isometrico);
  const ingresos = toRecordArray(source.ingresos_almacen);
  const historial = toRecordArray(
    source.historial_auditoria ?? source.despachos ?? source.historial
  );
  const trabajadores = toRecordArray(source.trabajadores);
  const perfilesArr = toRecordArray(source.perfiles);
  const usuariosAppArr = toRecordArray(source.usuarios_app);
  const usuarios = perfilesArr.length > 0 ? perfilesArr : usuariosAppArr;

  const datos: BackupDataTables = {
    materiales_isometrico: materiales,
    ingresos_almacen: ingresos,
    historial_auditoria: historial,
    trabajadores,
    usuarios_app: usuarios,
    ...(perfilesArr.length > 0 ? { perfiles: perfilesArr } : {}),
  };

  const sizeBytes = estimateJsonSizeBytes(datos);
  const resumen: BackupSummary = {
    materiales: materiales.length,
    ingresos: ingresos.length,
    despachos_historial: historial.length,
    trabajadores: trabajadores.length,
    usuarios: usuarios.length,
    total:
      materiales.length +
      ingresos.length +
      historial.length +
      trabajadores.length +
      usuarios.length,
    sizeBytes,
  };

  const fecha =
    typeof raw.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.fecha)
      ? raw.fecha
      : getPeruTodayYmd();

  return {
    payload: {
      version: typeof raw.version === 'string' ? raw.version : '1.0',
      app:
        typeof raw.app === 'string'
          ? raw.app
          : 'Control de Materiales - Planta de Gas Malvinas',
      fecha,
      generado_en: typeof raw.generado_en === 'string' ? raw.generado_en : fecha,
      generado_por:
        typeof raw.generado_por === 'string' ? raw.generado_por : 'Archivo JSON local',
      usuarios_tabla:
        raw.usuarios_tabla === 'usuarios_app' ? 'usuarios_app' : 'perfiles',
      resumen,
      datos,
    },
  };
}

function sanitizeRowsForTable(
  rows: Record<string, unknown>[],
  dropColumns: Set<string>
): Record<string, unknown>[] {
  return rows.map((row) => {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) {
      if (dropColumns.has(key)) continue;
      if (value === undefined) continue;
      clean[key] = value;
    }
    return clean;
  });
}

function extractMissingColumnFromError(err: { message?: string } | null | undefined): string | null {
  const msg = err?.message ?? '';
  const pgMatch = msg.match(/column\s+(?:"?[\w]+"?\.)?"?([\w]+)"?\s+(?:of relation.*)?does not exist/i);
  if (pgMatch) return pgMatch[1];
  const pgrstMatch = msg.match(/could not find the '([\w]+)' column/i);
  if (pgrstMatch) return pgrstMatch[1];
  return null;
}

async function clearTable(
  supabase: SupabaseClient,
  tableName: string,
  pkType: 'numeric' | 'uuid',
  preserveUuid?: string
): Promise<{ deletedCount: number; error?: string }> {
  const { count } = await supabase
    .from(tableName)
    .select('id', { count: 'exact', head: true });

  let query = supabase.from(tableName).delete();
  if (pkType === 'uuid') {
    if (preserveUuid) {
      query = query.neq('id', preserveUuid);
    } else {
      query = query.neq('id', '00000000-0000-0000-0000-000000000000');
    }
  } else {
    query = query.gte('id', 0);
  }

  const { error } = await query;
  if (error) {
    return { deletedCount: 0, error: error.message };
  }
  return { deletedCount: count ?? 0 };
}

async function writeTableBatches(params: {
  supabase: SupabaseClient;
  tableName: string;
  rows: Record<string, unknown>[];
  mode: RestoreMode;
  onConflict?: string;
}): Promise<{ written: number; error?: string }> {
  const { supabase, tableName, rows, mode, onConflict } = params;
  if (rows.length === 0) return { written: 0 };

  const batchSize = 200;
  const droppedCols = new Set<string>();
  let written = 0;

  for (let i = 0; i < rows.length; i += batchSize) {
    const rawChunk = rows.slice(i, i + batchSize);
    let attempts = 0;

    for (;;) {
      attempts += 1;
      const chunk = sanitizeRowsForTable(rawChunk, droppedCols);

      let res;
      if (mode === 'combinar' && onConflict) {
        const hasConflictKey = chunk.every(
          (item) => item[onConflict] !== undefined && item[onConflict] !== null && item[onConflict] !== ''
        );
        if (hasConflictKey) {
          res = await supabase.from(tableName).upsert(chunk, { onConflict });
        } else {
          const withKey = chunk.filter(
            (item) => item[onConflict] !== undefined && item[onConflict] !== null && item[onConflict] !== ''
          );
          const withoutKey = chunk.filter(
            (item) => item[onConflict] === undefined || item[onConflict] === null || item[onConflict] === ''
          );
          let errResult: { error: { code?: string; message?: string } | null } = {
            error: null,
          };
          if (withKey.length > 0) {
            errResult = await supabase.from(tableName).upsert(withKey, { onConflict });
          }
          if (!errResult.error && withoutKey.length > 0) {
            errResult = await supabase.from(tableName).insert(withoutKey);
          }
          res = errResult;
        }
      } else {
        res = await supabase.from(tableName).upsert(chunk, { onConflict: onConflict || 'id' });
      }

      if (!res.error) {
        written += chunk.length;
        break;
      }

      if (isSchemaMissingError(res.error) && attempts < 8) {
        const missingCol = extractMissingColumnFromError(res.error);
        if (missingCol && !droppedCols.has(missingCol)) {
          droppedCols.add(missingCol);
          continue;
        }
      }

      // If upsert on id fails due to missing conflict target, fall back to plain insert in reemplazar mode
      if (mode === 'reemplazar' && attempts === 1) {
        const insertRetry = await supabase.from(tableName).insert(chunk);
        if (!insertRetry.error) {
          written += chunk.length;
          break;
        }
      }

      return { written, error: res.error.message };
    }
  }

  return { written };
}

export async function restoreBackupData(params: {
  supabase: SupabaseClient;
  payload: BackupPayload;
  selectedModules: BackupModuleKey[];
  mode: RestoreMode;
  currentUser: AuthSessionProfile | null;
  activeProject: 'ELECTRICO' | 'IEC' | 'F&G';
  onProgress?: (msg: string) => void;
}): Promise<RestoreModuleResult[]> {
  const {
    supabase,
    payload,
    selectedModules,
    mode,
    currentUser,
    activeProject,
    onProgress,
  } = params;

  const moduleSet = new Set(selectedModules);
  const results: RestoreModuleResult[] = [];

  const allModules: Array<{
    key: BackupModuleKey;
    getTable: () => Promise<{ name: string; pkType: 'numeric' | 'uuid'; conflict: string }>;
    rows: Record<string, unknown>[];
  }> = [
    {
      key: 'trabajadores',
      getTable: async () => ({ name: 'trabajadores', pkType: 'numeric', conflict: 'dni' }),
      rows: payload.datos.trabajadores,
    },
    {
      key: 'ingresos',
      getTable: async () => ({ name: 'ingresos_almacen', pkType: 'numeric', conflict: 'id' }),
      rows: payload.datos.ingresos_almacen,
    },
    {
      key: 'materiales',
      getTable: async () => ({
        name: 'materiales_isometrico',
        pkType: 'numeric',
        conflict: 'id',
      }),
      rows: payload.datos.materiales_isometrico,
    },
    {
      key: 'historial',
      getTable: async () => ({
        name: 'historial_auditoria',
        pkType: 'numeric',
        conflict: 'id',
      }),
      rows: payload.datos.historial_auditoria,
    },
    {
      key: 'usuarios',
      getTable: async () => {
        const check = await supabase
          .from('perfiles')
          .select('id', { count: 'exact', head: true });
        if (!check.error || !isMissingTable(check.error)) {
          return { name: 'perfiles', pkType: 'uuid', conflict: 'id' };
        }
        return { name: 'usuarios_app', pkType: 'uuid', conflict: 'id' };
      },
      rows:
        payload.datos.perfiles && payload.datos.perfiles.length > 0
          ? payload.datos.perfiles
          : payload.datos.usuarios_app,
    },
  ];

  for (const mod of allModules) {
    if (!moduleSet.has(mod.key)) {
      results.push({
        key: mod.key,
        label: BACKUP_MODULE_LABELS[mod.key],
        restored: 0,
        deleted: 0,
        skipped: true,
      });
      continue;
    }

    const { name: tableName, pkType, conflict } = await mod.getTable();
    onProgress?.(
      `${mode === 'reemplazar' ? 'Reemplazando' : 'Combinando'} ${BACKUP_MODULE_LABELS[mod.key]}...`
    );

    let deletedCount = 0;
    if (mode === 'reemplazar') {
      const preserveId =
        mod.key === 'usuarios' && currentUser ? currentUser.id : undefined;
      const clearRes = await clearTable(supabase, tableName, pkType, preserveId);
      if (clearRes.error) {
        if (isMissingTable({ message: clearRes.error })) {
          results.push({
            key: mod.key,
            label: BACKUP_MODULE_LABELS[mod.key],
            restored: 0,
            deleted: 0,
            skipped: false,
            error: `La tabla ${tableName} no existe en Supabase.`,
          });
          continue;
        }
        results.push({
          key: mod.key,
          label: BACKUP_MODULE_LABELS[mod.key],
          restored: 0,
          deleted: 0,
          skipped: false,
          error: `Error al limpiar ${tableName}: ${clearRes.error}`,
        });
        continue;
      }
      deletedCount = clearRes.deletedCount;
    }

    const writeRes = await writeTableBatches({
      supabase,
      tableName,
      rows: mod.rows,
      mode,
      onConflict: conflict,
    });

    results.push({
      key: mod.key,
      label: BACKUP_MODULE_LABELS[mod.key],
      restored: writeRes.written,
      deleted: deletedCount,
      skipped: false,
      error: writeRes.error,
    });
  }

  if (currentUser) {
    const summaryText = results
      .filter((r) => !r.skipped)
      .map((r) => `${r.key}: ${r.restored}${r.error ? ` (error)` : ''}`)
      .join(', ');
    await recordAuditEvents(supabase, currentUser, activeProject, [
      {
        tipo_movimiento: 'RESTAURACIÓN DE RESPALDO',
        detalle: `Restauración (${mode.toUpperCase()}) desde respaldo ${payload.fecha} · ${summaryText}`,
      },
    ]);
  }

  return results;
}
