import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  DatabaseBackup,
  Download,
  FileJson,
  HardDrive,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { getSupabaseClient, RESPALDOS_SETUP_SQL } from '../lib/supabaseClient';
import type { AuthSessionProfile, ProjectCode } from '../types/database';
import {
  BACKUP_MODULE_LABELS,
  buildFullBackupPayload,
  fetchCloudBackupPayload,
  fetchLiveTableCounts,
  formatBytes,
  getBackupFilename,
  listCloudBackups,
  markLocalBackupCompleted,
  parseAndValidateBackupJson,
  restoreBackupData,
  saveDailySnapshotToSupabase,
  triggerJsonDownload,
  type BackupModuleKey,
  type BackupPayload,
  type CloudBackupMeta,
  type LastBackupInfo,
  type LiveCounts,
  type RestoreMode,
  type RestoreModuleResult,
} from '../utils/backupService';

interface BackupRestoreModalProps {
  isOpen: boolean;
  isConfigured: boolean;
  isAdmin: boolean;
  currentUser: AuthSessionProfile | null;
  activeProject: ProjectCode;
  lastBackupInfo: LastBackupInfo;
  onLastBackupUpdated: (info: LastBackupInfo) => void;
  onRestored: () => Promise<void>;
  onClose: () => void;
}

const ALL_MODULES: BackupModuleKey[] = [
  'materiales',
  'ingresos',
  'historial',
  'trabajadores',
  'usuarios',
];

function formatCreatedAtLima(raw: string): string {
  if (!raw) return '—';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  try {
    const parts = new Intl.DateTimeFormat('es-PE', {
      timeZone: 'America/Lima',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const get = (t: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === t)?.value ?? '';
    const hour = get('hour') === '24' ? '00' : get('hour');
    return `${get('day')}/${get('month')}/${get('year')} ${hour}:${get('minute')}:${get('second')}`;
  } catch {
    return raw;
  }
}

function getBackupModuleCount(
  payload: BackupPayload,
  key: BackupModuleKey
): number {
  switch (key) {
    case 'materiales':
      return payload.resumen.materiales;
    case 'ingresos':
      return payload.resumen.ingresos;
    case 'historial':
      return payload.resumen.despachos_historial;
    case 'trabajadores':
      return payload.resumen.trabajadores;
    case 'usuarios':
      return payload.resumen.usuarios;
  }
}

function getLiveModuleCount(counts: LiveCounts | null, key: BackupModuleKey): number {
  if (!counts) return 0;
  switch (key) {
    case 'materiales':
      return counts.materiales;
    case 'ingresos':
      return counts.ingresos;
    case 'historial':
      return counts.despachos_historial;
    case 'trabajadores':
      return counts.trabajadores;
    case 'usuarios':
      return counts.usuarios;
  }
}

export const BackupRestoreModal: React.FC<BackupRestoreModalProps> = ({
  isOpen,
  isConfigured,
  isAdmin,
  currentUser,
  activeProject,
  lastBackupInfo,
  onLastBackupUpdated,
  onRestored,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [liveCounts, setLiveCounts] = useState<LiveCounts | null>(null);
  const [cloudBackups, setCloudBackups] = useState<CloudBackupMeta[]>([]);
  const [missingCloudTable, setMissingCloudTable] = useState(false);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [downloadingNow, setDownloadingNow] = useState(false);
  const [savingCloud, setSavingCloud] = useState(false);
  const [busyFecha, setBusyFecha] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  // Restore Confirmation Screen state
  const [pendingRestore, setPendingRestore] = useState<{
    sourceLabel: string;
    sourceKind: 'cloud' | 'local';
    payload: BackupPayload;
  } | null>(null);
  const [selectedModules, setSelectedModules] = useState<BackupModuleKey[]>([
    'materiales',
    'ingresos',
    'historial',
    'trabajadores',
    'usuarios',
  ]);
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('combinar');
  const [restoring, setRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<string | null>(null);
  const [restoreResults, setRestoreResults] = useState<RestoreModuleResult[] | null>(
    null
  );

  const loadOverview = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !isConfigured) {
      setLiveCounts(null);
      setCloudBackups([]);
      return;
    }

    setLoadingOverview(true);
    const [countsRes, cloudRes] = await Promise.all([
      fetchLiveTableCounts(supabase),
      listCloudBackups(supabase),
    ]);

    setLiveCounts(countsRes.counts);
    setCloudBackups(cloudRes.backups);
    setMissingCloudTable(cloudRes.missingTable);
    if (cloudRes.error && !cloudRes.missingTable) {
      setFeedback({
        type: 'warning',
        text: `No se pudo listar respaldos en Supabase: ${cloudRes.error}`,
      });
    }
    setLoadingOverview(false);
  }, [isConfigured]);

  useEffect(() => {
    if (isOpen) {
      setFeedback(null);
      setPendingRestore(null);
      setRestoreResults(null);
      setRestoreProgress(null);
      setCopiedSql(false);
      void loadOverview();
    }
  }, [isOpen, loadOverview]);

  if (!isOpen) return null;

  const handleDownloadNow = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setFeedback({
        type: 'error',
        text: 'Configura Supabase antes de descargar un respaldo.',
      });
      return;
    }

    setDownloadingNow(true);
    setFeedback(null);
    try {
      const { payload, warnings } = await buildFullBackupPayload(supabase, currentUser);
      const filename = getBackupFilename(payload.fecha);
      triggerJsonDownload(payload, filename);
      const info = markLocalBackupCompleted(payload.fecha);
      onLastBackupUpdated(info);

      setFeedback({
        type: warnings.length > 0 ? 'warning' : 'success',
        text:
          warnings.length > 0
            ? `Respaldo ${filename} descargado (${payload.resumen.total} registros). Avisos: ${warnings.join(' | ')}`
            : `Respaldo ${filename} descargado correctamente (${payload.resumen.total} registros · ${formatBytes(payload.resumen.sizeBytes)}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? `Error al generar respaldo: ${err.message}`
            : 'No se pudo generar el respaldo JSON.',
      });
    } finally {
      setDownloadingNow(false);
    }
  };

  const handleSaveCloudNow = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setFeedback({
        type: 'error',
        text: 'Configura Supabase antes de guardar copia en la nube.',
      });
      return;
    }

    setSavingCloud(true);
    setFeedback(null);
    try {
      const { payload } = await buildFullBackupPayload(supabase, currentUser);
      const res = await saveDailySnapshotToSupabase(supabase, payload);
      if (!res.ok) {
        if (res.missingTable) {
          setMissingCloudTable(true);
        }
        setFeedback({
          type: 'error',
          text: res.error || 'No se pudo guardar el respaldo en Supabase.',
        });
      } else {
        setMissingCloudTable(false);
        setFeedback({
          type: 'success',
          text: `Copia diaria ${payload.fecha} guardada en Supabase (${payload.resumen.total} registros · ${formatBytes(payload.resumen.sizeBytes)})${
            res.prunedCount > 0
              ? `. Se eliminaron ${res.prunedCount} respaldo(s) antiguos (>7 días).`
              : '.'
          }`,
        });
        await loadOverview();
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? `Error al guardar en Supabase: ${err.message}`
            : 'Error inesperado al guardar en Supabase.',
      });
    } finally {
      setSavingCloud(false);
    }
  };

  const handleDownloadCloudBackup = async (fecha: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setBusyFecha(fecha);
    setFeedback(null);
    const { payload, error } = await fetchCloudBackupPayload(supabase, fecha);
    setBusyFecha(null);

    if (!payload) {
      setFeedback({
        type: 'error',
        text: error || 'No se pudo descargar el respaldo desde Supabase.',
      });
      return;
    }

    const filename = getBackupFilename(payload.fecha);
    triggerJsonDownload(payload, filename);
    setFeedback({
      type: 'success',
      text: `Se descargó el respaldo de Supabase ${filename} (${payload.resumen.total} registros).`,
    });
  };

  const handlePrepareCloudRestore = async (fecha: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setBusyFecha(fecha);
    setFeedback(null);
    const { payload, error } = await fetchCloudBackupPayload(supabase, fecha);
    setBusyFecha(null);

    if (!payload) {
      setFeedback({
        type: 'error',
        text: error || 'No se pudo cargar el respaldo seleccionado.',
      });
      return;
    }

    setRestoreMode('combinar');
    setSelectedModules([...ALL_MODULES]);
    setRestoreResults(null);
    setRestoreProgress(null);
    setPendingRestore({
      sourceKind: 'cloud',
      sourceLabel: `Instantánea en Supabase (${fecha})`,
      payload,
    });
  };

  const handleLocalFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFeedback(null);
    try {
      const text = await file.text();
      const raw = JSON.parse(text) as unknown;
      const parsed = parseAndValidateBackupJson(raw);
      if (!parsed.payload) {
        setFeedback({
          type: 'error',
          text: parsed.error || 'El archivo JSON no contiene un respaldo válido.',
        });
        return;
      }

      setRestoreMode('combinar');
      setSelectedModules([...ALL_MODULES]);
      setRestoreResults(null);
      setRestoreProgress(null);
      setPendingRestore({
        sourceKind: 'local',
        sourceLabel: `Archivo local: ${file.name}`,
        payload: parsed.payload,
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'No se pudo leer el archivo JSON. Verifica que sea un archivo .json válido.',
      });
    }
  };

  const handleToggleModule = (key: BackupModuleKey) => {
    setSelectedModules((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const handleConfirmRestore = async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !pendingRestore || selectedModules.length === 0) return;

    setRestoring(true);
    setRestoreResults(null);
    setRestoreProgress('Iniciando restauración...');
    setFeedback(null);

    try {
      const results = await restoreBackupData({
        supabase,
        payload: pendingRestore.payload,
        selectedModules,
        mode: restoreMode,
        currentUser,
        activeProject,
        onProgress: (msg) => setRestoreProgress(msg),
      });

      setRestoreResults(results);
      setRestoreProgress(null);
      const hasErrors = results.some((r) => Boolean(r.error));
      const totalRestored = results.reduce((acc, r) => acc + r.restored, 0);

      setFeedback({
        type: hasErrors ? 'warning' : 'success',
        text: hasErrors
          ? `Restauración completada con advertencias (${totalRestored} registros procesados). Revisa el detalle inferior.`
          : `Restauración completada con éxito (${totalRestored} registros procesados en modo ${
              restoreMode === 'reemplazar' ? 'Reemplazar todo' : 'Combinar'
            }).`,
      });

      await Promise.all([loadOverview(), onRestored()]);
    } catch (err) {
      setRestoreProgress(null);
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? `Error durante la restauración: ${err.message}`
            : 'Ocurrió un error inesperado al restaurar el respaldo.',
      });
    } finally {
      setRestoring(false);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(RESPALDOS_SETUP_SQL);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      setFeedback({
        type: 'warning',
        text: 'No se pudo copiar automáticamente. Usa "Configurar Supabase" para ver el Script SQL completo.',
      });
    }
  };

  const kpiCards: Array<{ key: BackupModuleKey; label: string; value: number }> = [
    { key: 'materiales', label: 'Materiales', value: liveCounts?.materiales ?? 0 },
    { key: 'ingresos', label: 'Ingresos', value: liveCounts?.ingresos ?? 0 },
    {
      key: 'historial',
      label: 'Despachos / Historial',
      value: liveCounts?.despachos_historial ?? 0,
    },
    { key: 'trabajadores', label: 'Trabajadores', value: liveCounts?.trabajadores ?? 0 },
    { key: 'usuarios', label: 'Usuarios', value: liveCounts?.usuarios ?? 0 },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-modal-title"
    >
      <div className="bg-white border border-slate-300 rounded-md w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#0f2942] text-white border-b border-cyan-500/40">
          <div className="flex items-center gap-2.5 min-w-0">
            <DatabaseBackup className="w-5 h-5 text-cyan-300 shrink-0" />
            <div className="min-w-0">
              <h2 id="backup-modal-title" className="text-base font-semibold leading-tight">
                {pendingRestore
                  ? 'Confirmar Restauración de Respaldo'
                  : 'Respaldo Diario y Restauración'}
              </h2>
              <p className="text-[11px] text-cyan-200/90 truncate">
                {lastBackupInfo.formattedDateTime
                  ? `Último respaldo descargado: ${lastBackupInfo.formattedDateTime}`
                  : 'Aún no se ha descargado un respaldo en este equipo'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={restoring}
            onClick={onClose}
            aria-label="Cerrar panel de respaldo"
            className="p-1 text-white/80 hover:text-white rounded transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {feedback && (
            <div
              role="alert"
              className={`px-3.5 py-2.5 text-xs rounded-md border flex items-start justify-between gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : feedback.type === 'warning'
                    ? 'bg-amber-50 border-amber-300 text-amber-950'
                    : 'bg-red-50 border-red-300 text-red-900'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* VIEW 1: CONFIRMATION SCREEN */}
          {pendingRestore ? (
            <div className="space-y-4">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  {pendingRestore.sourceKind === 'cloud' ? (
                    <Cloud className="w-4 h-4 text-cyan-700 shrink-0" />
                  ) : (
                    <FileJson className="w-4 h-4 text-cyan-700 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">
                      {pendingRestore.sourceLabel}
                    </div>
                    <div className="text-[11px] text-slate-600 font-mono-tabular">
                      Fecha: {pendingRestore.payload.fecha} · Total:{' '}
                      {pendingRestore.payload.resumen.total} registros · Tamaño:{' '}
                      {formatBytes(pendingRestore.payload.resumen.sizeBytes)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => {
                    setPendingRestore(null);
                    setRestoreResults(null);
                    setRestoreProgress(null);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded cursor-pointer disabled:opacity-50"
                >
                  Volver a lista
                </button>
              </div>

              {/* Module checkboxes */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                    1. Selecciona los módulos / tablas a restaurar
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      disabled={restoring}
                      onClick={() => setSelectedModules([...ALL_MODULES])}
                      className="text-cyan-800 hover:underline font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Marcar todos
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      disabled={restoring}
                      onClick={() => setSelectedModules([])}
                      className="text-slate-600 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      Desmarcar
                    </button>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-md divide-y divide-slate-200">
                  {ALL_MODULES.map((key) => {
                    const checked = selectedModules.includes(key);
                    const backupCount = getBackupModuleCount(pendingRestore.payload, key);
                    const liveCount = getLiveModuleCount(liveCounts, key);
                    return (
                      <label
                        key={key}
                        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer transition-colors ${
                          checked ? 'bg-cyan-50/50' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            disabled={restoring}
                            checked={checked}
                            onChange={() => handleToggleModule(key)}
                            className="rounded border-slate-300 text-[#0f2942] focus:ring-cyan-600 cursor-pointer"
                          />
                          <span className="font-semibold text-slate-900">
                            {BACKUP_MODULE_LABELS[key]}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 font-mono-tabular text-[11px] shrink-0">
                          <span className="text-slate-500">
                            Actual: <strong className="text-slate-800">{liveCount}</strong>
                          </span>
                          <span className="text-slate-300">→</span>
                          <span className="text-cyan-900">
                            Respaldo: <strong>{backupCount}</strong>
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Restore Mode Selector */}
              <div className="space-y-2">
                <span className="block text-xs font-bold text-slate-800 uppercase tracking-wide">
                  2. Modo de restauración
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label
                    className={`p-3 rounded-md border cursor-pointer transition-colors flex items-start gap-2.5 ${
                      restoreMode === 'combinar'
                        ? 'border-cyan-600 bg-cyan-50/60'
                        : 'border-slate-300 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="restore-mode"
                      disabled={restoring}
                      checked={restoreMode === 'combinar'}
                      onChange={() => setRestoreMode('combinar')}
                      className="mt-0.5 text-cyan-700 cursor-pointer"
                    />
                    <div className="text-xs">
                      <div className="font-bold text-slate-900">
                        Combinar (Recomendado)
                      </div>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        Actualiza registros existentes por ID/DNI/código y agrega los
                        faltantes sin borrar datos nuevos creados después del respaldo.
                      </p>
                    </div>
                  </label>

                  <label
                    className={`p-3 rounded-md border cursor-pointer transition-colors flex items-start gap-2.5 ${
                      restoreMode === 'reemplazar'
                        ? 'border-red-600 bg-red-50/60'
                        : 'border-slate-300 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="restore-mode"
                      disabled={restoring}
                      checked={restoreMode === 'reemplazar'}
                      onChange={() => setRestoreMode('reemplazar')}
                      className="mt-0.5 text-red-700 cursor-pointer"
                    />
                    <div className="text-xs">
                      <div className="font-bold text-red-900">Reemplazar todo</div>
                      <p className="text-[11px] text-red-800/90 mt-0.5">
                        Limpia por completo las tablas seleccionadas y deja los datos
                        exactamente como en el respaldo elegido.
                      </p>
                    </div>
                  </label>
                </div>

                {restoreMode === 'reemplazar' && (
                  <div className="flex items-start gap-2 px-3 py-2 bg-amber-50 border border-amber-300 rounded-md text-[11px] text-amber-950">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>
                      <strong>Atención:</strong> En modo <strong>Reemplazar todo</strong>{' '}
                      se eliminarán los registros actuales de las tablas marcadas que no
                      estén en el respaldo (por seguridad se preserva tu propio perfil de
                      usuario en sesión). Se recomienda descargar un respaldo actual antes
                      de continuar.
                    </span>
                  </div>
                )}
              </div>

              {/* Progress / Results */}
              {restoreProgress && (
                <div className="flex items-center gap-2 px-3 py-2 bg-slate-100 border border-slate-300 rounded-md text-xs text-slate-800">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0f2942]" />
                  <span>{restoreProgress}</span>
                </div>
              )}

              {restoreResults && (
                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <div className="px-3 py-2 bg-slate-100 text-[11px] font-bold text-slate-700 uppercase">
                    Resultado por módulo
                  </div>
                  <div className="divide-y divide-slate-200 text-xs">
                    {restoreResults.map((res) => (
                      <div
                        key={res.key}
                        className="px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                      >
                        <span className="font-medium text-slate-900">{res.label}</span>
                        {res.skipped ? (
                          <span className="text-[11px] text-slate-400">Omitido</span>
                        ) : res.error ? (
                          <span className="text-[11px] text-red-700 font-semibold">
                            Error: {res.error}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-800 font-mono-tabular font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {res.restored} restaurado(s)
                            {res.deleted > 0 ? ` (${res.deleted} reemplazados)` : ''}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* VIEW 2: MAIN BACKUP PANEL */
            <>
              {missingCloudTable && (
                <div className="bg-amber-50 border border-amber-300 rounded-md px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">
                        Falta crear la tabla <code className="font-mono-tabular">respaldos_diarios</code> en Supabase.
                      </p>
                      <p className="text-[11px] text-amber-900">
                        Los respaldos locales (.JSON) ya funcionan. Ejecuta el SQL en
                        Supabase para activar la copia automática en la nube (7 días).
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void handleCopySql();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0f2942] hover:bg-[#163a5f] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedSql ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-300" />
                        SQL copiado
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copiar SQL de Respaldos
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* Live counters */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-cyan-700" />
                    Registros actuales en Supabase
                  </h3>
                  <button
                    type="button"
                    disabled={loadingOverview || !isConfigured}
                    onClick={() => {
                      void loadOverview();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${loadingOverview ? 'animate-spin' : ''}`}
                    />
                    Actualizar
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {kpiCards.map((card) => (
                    <div
                      key={card.key}
                      className="p-2.5 rounded-md border border-slate-200 bg-slate-50/80"
                    >
                      <div className="text-[11px] font-medium text-slate-600 truncate">
                        {card.label}
                      </div>
                      <div className="text-lg font-bold font-mono-tabular text-[#0f2942] mt-0.5">
                        {loadingOverview && !liveCounts ? '—' : card.value.toLocaleString('es-PE')}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Action buttons */}
              <section className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={!isConfigured || downloadingNow}
                  onClick={() => {
                    void handleDownloadNow();
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                >
                  {downloadingNow ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  Descargar .JSON ahora
                </button>

                <button
                  type="button"
                  disabled={!isConfigured || savingCloud}
                  onClick={() => {
                    void handleSaveCloudNow();
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                >
                  {savingCloud ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5" />
                  )}
                  Guardar copia en Supabase
                </button>

                <span className="text-[11px] text-slate-500 ml-auto hidden sm:inline">
                  Auto-descarga diaria y retención automática de 7 días en la nube
                </span>
              </section>

              {/* Last 7 Cloud Backups */}
              <section className="space-y-2">
                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
                  <Cloud className="w-4 h-4 text-cyan-700" />
                  Últimos 7 respaldos en Supabase
                </h3>

                <div className="border border-slate-200 rounded-md overflow-hidden">
                  {loadingOverview && cloudBackups.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      <Loader2 className="w-4 h-4 animate-spin inline mr-2" />
                      Cargando historial de respaldos en la nube...
                    </div>
                  ) : cloudBackups.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      {missingCloudTable
                        ? 'Ejecuta el SQL de respaldos para habilitar las copias automáticas en Supabase.'
                        : 'Aún no hay respaldos guardados en la nube. Pulsa "Guardar copia en Supabase" para crear la primera instantánea.'}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead className="bg-[#0f2942] text-white text-[11px]">
                          <tr>
                            <th className="px-3 py-2 text-left font-semibold">Fecha</th>
                            <th className="px-3 py-2 text-left font-semibold">Guardado</th>
                            <th className="px-3 py-2 text-left font-semibold">Registros</th>
                            <th className="px-3 py-2 text-right font-semibold">Tamaño</th>
                            <th className="px-3 py-2 text-right font-semibold">Acciones</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {cloudBackups.map((item) => {
                            const isBusy = busyFecha === item.fecha;
                            return (
                              <tr
                                key={item.fecha}
                                className="odd:bg-white even:bg-slate-50/70 hover:bg-cyan-50/40"
                              >
                                <td className="px-3 py-2 font-mono-tabular font-bold text-[#0f2942] whitespace-nowrap">
                                  {item.fecha}
                                </td>
                                <td className="px-3 py-2 font-mono-tabular text-[11px] text-slate-600 whitespace-nowrap">
                                  {formatCreatedAtLima(item.created_at)}
                                </td>
                                <td className="px-3 py-2 text-[11px] text-slate-700 font-mono-tabular">
                                  <strong className="text-slate-900">
                                    {item.resumen.total.toLocaleString('es-PE')}
                                  </strong>{' '}
                                  <span className="text-slate-500">
                                    (M:{item.resumen.materiales} · I:{item.resumen.ingresos} · H:{item.resumen.despachos_historial} · T:{item.resumen.trabajadores} · U:{item.resumen.usuarios})
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-right font-mono-tabular text-[11px] text-slate-600 whitespace-nowrap">
                                  {formatBytes(item.resumen.sizeBytes)}
                                </td>
                                <td className="px-3 py-2 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => {
                                        void handleDownloadCloudBackup(item.fecha);
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded cursor-pointer disabled:opacity-50"
                                    >
                                      {isBusy ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Download className="w-3 h-3" />
                                      )}
                                      .JSON
                                    </button>
                                    {isAdmin && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => {
                                          void handlePrepareCloudRestore(item.fecha);
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#0f2942] bg-cyan-50 hover:bg-cyan-100 border border-cyan-300 rounded cursor-pointer disabled:opacity-50"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                        Restaurar
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </section>

              {/* Restore from local JSON */}
              <section className="p-3.5 rounded-md border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <HardDrive className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <div className="font-bold text-slate-900">
                      Restaurar desde archivo .JSON local
                    </div>
                    <p className="text-[11px] text-slate-600">
                      {isAdmin
                        ? 'Selecciona un archivo RESPALDO_MATERIALES_IEC_YYYY-MM-DD.json para abrir la vista previa de restauración.'
                        : 'Solo el administrador puede restaurar respaldos en Supabase.'}
                    </p>
                  </div>
                </div>

                {isAdmin && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={(e) => {
                        void handleLocalFileChange(e);
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0f2942] bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Seleccionar archivo .JSON
                    </button>
                  </>
                )}
              </section>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500">
            Incluye datos de los 3 proyectos (IEC, IEC - E&amp;I y F&amp;G - E&amp;I).
          </span>
          <div className="flex items-center gap-2">
            {pendingRestore ? (
              <>
                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => {
                    setPendingRestore(null);
                    setRestoreResults(null);
                    setRestoreProgress(null);
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200/70 border border-slate-300 rounded-md cursor-pointer disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={restoring || selectedModules.length === 0}
                  onClick={() => {
                    void handleConfirmRestore();
                  }}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-md transition-colors cursor-pointer disabled:opacity-50 ${
                    restoreMode === 'reemplazar'
                      ? 'bg-red-700 hover:bg-red-800'
                      : 'bg-[#0f2942] hover:bg-[#173a5c]'
                  }`}
                >
                  {restoring ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5" />
                  )}
                  Confirmar Restauración
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200/70 border border-slate-300 rounded-md cursor-pointer"
              >
                Cerrar
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
