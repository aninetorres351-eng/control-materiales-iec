import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, Loader2, Upload, X } from 'lucide-react';
import { getSupabaseClient } from '../lib/supabaseClient';
import {
  getProjectMeta,
  type AuthSessionProfile,
  type IngresoAlmacen,
  type NewIngresoInput,
  type ProjectCode,
} from '../types/database';
import {
  isSchemaMissingError,
  recordAuditEvents,
  resolveUserDisplayName,
} from '../utils/auditLogger';
import {
  buildIngresoCodeContext,
  fetchDatabaseCodeContext,
  formatMatCode,
  resolveSequentialCodesForBatch,
} from '../utils/codeGenerator';
import { parseExcelTsv } from '../utils/excelParser';
import {
  formatFechaCorta,
  formatQuantity,
  getPeruCurrentHms,
  parseNumericInput,
} from '../utils/formatters';

interface ImportIngresosModalProps {
  isOpen: boolean;
  activeProject: ProjectCode;
  existingIngresos: IngresoAlmacen[];
  currentUser: AuthSessionProfile | null;
  onClose: () => void;
  onImported: () => Promise<void>;
}

interface PreviewIngresoItem {
  row: NewIngresoInput;
  autoAssigned: boolean;
}

export const ImportIngresosModal: React.FC<ImportIngresosModalProps> = ({
  isOpen,
  activeProject,
  existingIngresos,
  currentUser,
  onClose,
  onImported,
}) => {
  const projectMeta = getProjectMeta(activeProject);
  const [rawText, setRawText] = useState('');
  const [defaultFecha, setDefaultFecha] = useState('');
  const [defaultDocumento, setDefaultDocumento] = useState('');
  const [skipFirstRow, setSkipFirstRow] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dbCodeContext, setDbCodeContext] = useState<{
    descToCode: Map<string, string>;
    maxSequence: number;
  } | null>(null);
  const [loadingContext, setLoadingContext] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const now = new Date();
    setRawText('');
    setDefaultFecha(`${formatFechaCorta(now)} ${getPeruCurrentHms(now)}`);
    setDefaultDocumento('');
    setSkipFirstRow(false);
    setProgressText(null);
    setErrorMsg(null);
    setDbCodeContext(null);

    const supabase = getSupabaseClient();
    if (!supabase) return;

    let active = true;
    setLoadingContext(true);
    void fetchDatabaseCodeContext(supabase, activeProject).then((ctx) => {
      if (!active) return;
      setLoadingContext(false);
      if (!ctx.error) {
        setDbCodeContext({
          descToCode: ctx.descToCode,
          maxSequence: ctx.maxSequence,
        });
      }
    });

    return () => {
      active = false;
    };
  }, [isOpen, activeProject]);

  const rawParsedIngresos = useMemo<NewIngresoInput[]>(() => {
    if (!rawText.trim()) return [];
    const parsedRows = parseExcelTsv(rawText);

    const items: NewIngresoInput[] = [];
    for (let i = 0; i < parsedRows.length; i += 1) {
      const cols = parsedRows[i];
      if (cols.length < 2) continue;

      if (i === 0) {
        const c0 = (cols[0] ?? '').toLowerCase();
        const c1 = (cols[1] ?? '').toLowerCase();
        const c3 = (cols[3] ?? '').toLowerCase();
        const headerSignal =
          c0.includes('codigo') ||
          c0.includes('código') ||
          c1.includes('descrip') ||
          c3.includes('cant');
        if (skipFirstRow || headerSignal) {
          continue;
        }
      }

      const [
        codigo = '',
        descripcion = '',
        und = '',
        cantRaw = '0',
        fechaCol = '',
        docCol = '',
      ] = cols;

      if (!descripcion && !codigo) continue;

      items.push({
        proyecto: activeProject,
        codigo: codigo.trim(),
        descripcion: descripcion.trim(),
        und: und.trim(),
        cant: parseNumericInput(cantRaw),
        fecha_ingreso: fechaCol.trim() || defaultFecha.trim(),
        documento_guia: docCol.trim() || defaultDocumento.trim(),
        usuario_registro: resolveUserDisplayName(currentUser),
        tipo_movimiento: 'CARGA MASIVA',
      });
    }
    return items;
  }, [rawText, skipFirstRow, defaultFecha, defaultDocumento, currentUser, activeProject]);

  const activeCodeContext = useMemo(
    () => dbCodeContext ?? buildIngresoCodeContext(existingIngresos),
    [dbCodeContext, existingIngresos]
  );

  // Live preview with sequential MAT-XXXXX codes resolved immediately from Supabase max(MAT-XXXXX) + 1
  const previewIngresos = useMemo<PreviewIngresoItem[]>(() => {
    if (rawParsedIngresos.length === 0) return [];
    const resolved = resolveSequentialCodesForBatch(
      rawParsedIngresos,
      activeCodeContext
    );
    return resolved.map((row, idx) => ({
      row,
      autoAssigned: rawParsedIngresos[idx].codigo.trim().length === 0,
    }));
  }, [rawParsedIngresos, activeCodeContext]);

  if (!isOpen) return null;

  const handleImport = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setErrorMsg('Configura la conexión a Supabase antes de importar.');
      return;
    }
    if (rawParsedIngresos.length === 0) {
      setErrorMsg(
        'No se detectaron filas válidas. Copia desde Excel las columnas: CODIGO, Descripción, Und, Cant.'
      );
      return;
    }

    setImporting(true);
    setErrorMsg(null);
    setProgressText('Consultando correlativo más alto en Supabase...');

    // Re-fetch latest max(MAT-XXXXX) + existing descriptions right before insert
    const latestContext = await fetchDatabaseCodeContext(supabase, activeProject);
    if (latestContext.error) {
      setImporting(false);
      setProgressText(null);
      setErrorMsg(`Error al consultar códigos existentes: ${latestContext.error}`);
      return;
    }

    const userDisplay = resolveUserDisplayName(currentUser);
    const resolvedBatch = resolveSequentialCodesForBatch(
      rawParsedIngresos,
      latestContext
    ).map((row) => ({
      ...row,
      proyecto: activeProject,
      usuario_registro: userDisplay,
      tipo_movimiento: 'CARGA MASIVA',
    }));

    const batchSize = 250;
    const totalBatches = Math.ceil(resolvedBatch.length / batchSize);
    let stripTraceCols = false;

    for (let i = 0; i < resolvedBatch.length; i += batchSize) {
      const batchIndex = Math.floor(i / batchSize) + 1;
      setProgressText(`Guardando lote ${batchIndex} de ${totalBatches}...`);

      const chunk = resolvedBatch.slice(i, i + batchSize);
      const payloadChunk = stripTraceCols
        ? chunk.map(({ usuario_registro: _u, tipo_movimiento: _t, ...rest }) => rest)
        : chunk;

      let { error } = await supabase.from('ingresos_almacen').insert(payloadChunk);
      if (error && !stripTraceCols && isSchemaMissingError(error)) {
        const msg = (error.message ?? '').toLowerCase();
        if (!msg.includes('proyecto')) {
          stripTraceCols = true;
          const fallbackChunk = chunk.map(
            ({ usuario_registro: _u, tipo_movimiento: _t, ...rest }) => rest
          );
          const retry = await supabase.from('ingresos_almacen').insert(fallbackChunk);
          error = retry.error;
        }
      }

      if (error) {
        setImporting(false);
        setProgressText(null);
        setErrorMsg(`Error al insertar ingresos en Supabase: ${error.message}`);
        return;
      }

      // Yield briefly to keep UI responsive during very large pastes
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    if (currentUser) {
      const auditEntries = resolvedBatch.map((row) => ({
        tipo_movimiento: 'CARGA MASIVA',
        detalle: `Ingreso masivo (${projectMeta.label}): [${row.codigo || 'S/C'}] ${row.descripcion} · Cant: ${formatQuantity(
          row.cant
        )} ${row.und}${row.documento_guia ? ` · Guía: ${row.documento_guia}` : ''}`,
      }));
      await recordAuditEvents(supabase, currentUser, activeProject, auditEntries);
    }

    setProgressText(null);
    setImporting(false);
    await onImported();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-ingresos-title"
    >
      <div className="bg-white border border-slate-300 rounded-md w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-lg">
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#1e3a5f] text-white">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <h2 id="import-ingresos-title" className="text-base font-semibold">
              Importar Ingresos — {projectMeta.label} (Pegar desde Excel)
            </h2>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            aria-label="Cerrar importación de ingresos"
            className="p-1 text-white/80 hover:text-white rounded transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="text-xs text-slate-600 space-y-1.5">
            <p>
              Copia y pega desde tu hoja de cálculo las{' '}
              <span className="font-semibold text-slate-900">4 columnas exactas</span>{' '}
              (soporta celdas multilínea). Si la columna{' '}
              <strong className="text-slate-900">CODIGO</strong> viene vacía, se generará
              automáticamente un código correlativo único{' '}
              <span className="font-mono-tabular font-semibold text-[#1e3a5f]">
                MAT00001
              </span>{' '}
              o se reutilizará el código existente si la Descripción ya está registrada:
            </p>
            <div className="px-3 py-2 bg-slate-100 border border-slate-200 rounded font-mono-tabular text-[11px] text-slate-800 overflow-x-auto whitespace-nowrap">
              CODIGO (opcional) &nbsp;|&nbsp; Descripción &nbsp;|&nbsp; Und &nbsp;|&nbsp; Cant.
              &nbsp;|&nbsp; [Fecha de Ingreso] &nbsp;|&nbsp; [Documento / Guía]
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="ing-default-fecha"
                className="block text-[11px] font-semibold text-slate-700 mb-1"
              >
                Fecha de Ingreso por defecto (si no viene en Excel)
              </label>
              <input
                id="ing-default-fecha"
                type="text"
                value={defaultFecha}
                onChange={(e) => setDefaultFecha(e.target.value)}
                placeholder="DD/MM/YYYY"
                className="w-full px-3 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              />
            </div>

            <div>
              <label
                htmlFor="ing-default-doc"
                className="block text-[11px] font-semibold text-slate-700 mb-1"
              >
                Documento / Guía por defecto (opcional)
              </label>
              <input
                id="ing-default-doc"
                type="text"
                value={defaultDocumento}
                onChange={(e) => setDefaultDocumento(e.target.value)}
                placeholder="Ej. GR-001-004521"
                className="w-full px-3 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              />
            </div>
          </div>

          <textarea
            rows={7}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`\tTUBERIA ACERO CARBONO ASTM A106 GR.B SCH 80\tM\t120\nMAT00002\tCODO 90° LR BW ASTM A234 WPB SCH 80\tUND\t45`}
            className="w-full p-3 text-xs font-mono-tabular border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={skipFirstRow}
                onChange={(e) => setSkipFirstRow(e.target.checked)}
                className="rounded border-slate-300 text-[#1e3a5f] focus:ring-[#1e3a5f]"
              />
              Omitir primera fila (si incluye encabezados)
            </label>

            <div className="flex flex-wrap items-center gap-3 text-xs font-mono-tabular text-slate-700">
              <span>
                {loadingContext
                  ? 'Consultando correlativo en Supabase...'
                  : `Siguiente código disponible: ${formatMatCode(
                      activeCodeContext.maxSequence + 1
                    )}`}
              </span>
              <span className="font-semibold text-slate-900">
                {previewIngresos.length} ingresos listos para guardar
              </span>
            </div>
          </div>

          {errorMsg && (
            <div className="px-3.5 py-2.5 text-xs bg-red-50 border border-red-300 text-red-900 rounded-md">
              {errorMsg}
            </div>
          )}

          {previewIngresos.length > 0 && (
            <div className="border border-slate-300 rounded-md overflow-hidden">
              <div className="max-h-56 overflow-auto">
                <table className="w-full text-[11px] border-collapse">
                  <thead className="bg-[#1e3a5f] text-white sticky top-0">
                    <tr>
                      <th className="px-2.5 py-1.5 border-r border-[#2d4f7c] text-left">
                        CODIGO (Vista previa)
                      </th>
                      <th className="px-2.5 py-1.5 border-r border-[#2d4f7c] text-left">
                        Descripción
                      </th>
                      <th className="px-2.5 py-1.5 border-r border-[#2d4f7c] text-center">
                        Und
                      </th>
                      <th className="px-2.5 py-1.5 border-r border-[#2d4f7c] text-right">
                        Cant.
                      </th>
                      <th className="px-2.5 py-1.5 border-r border-[#2d4f7c] text-left">
                        Fecha de Ingreso
                      </th>
                      <th className="px-2.5 py-1.5 text-left">Documento / Guía</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewIngresos.slice(0, 60).map(({ row, autoAssigned }, idx) => (
                      <tr
                        key={idx}
                        className="border-b border-slate-200 odd:bg-white even:bg-slate-50"
                      >
                        <td className="px-2.5 py-1 border-r border-slate-200 font-mono-tabular font-semibold text-[#1e3a5f] whitespace-nowrap">
                          <span>{row.codigo}</span>
                          {autoAssigned && (
                            <span className="ml-1.5 inline-block px-1 py-0.5 text-[9px] font-bold bg-sky-100 text-[#1e3a5f] rounded">
                              AUTO
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-1 border-r border-slate-200 max-w-[280px] truncate">
                          {row.descripcion}
                        </td>
                        <td className="px-2.5 py-1 border-r border-slate-200 text-center uppercase">
                          {row.und}
                        </td>
                        <td className="px-2.5 py-1 border-r border-slate-200 text-right font-mono-tabular font-semibold">
                          {formatQuantity(row.cant)}
                        </td>
                        <td className="px-2.5 py-1 border-r border-slate-200 font-mono-tabular">
                          {row.fecha_ingreso || '—'}
                        </td>
                        <td className="px-2.5 py-1 font-mono-tabular">
                          {row.documento_guia || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {previewIngresos.length > 60 && (
                <div className="px-3 py-1.5 bg-slate-50 text-[11px] text-slate-600 border-t border-slate-200">
                  Mostrando los primeros 60 de {previewIngresos.length} ingresos detectados.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          <span className="text-xs text-slate-600">
            {progressText ?? ''}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200/70 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={importing || previewIngresos.length === 0}
              onClick={() => {
                void handleImport();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {importing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              Guardar {previewIngresos.length || ''} Ingresos en Supabase
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
