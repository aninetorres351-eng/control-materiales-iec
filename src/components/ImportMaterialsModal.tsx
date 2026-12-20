import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, Loader2, Upload, X } from 'lucide-react';
import { getSupabaseClient } from '../lib/supabaseClient';
import {
  getProjectMeta,
  type AuthSessionProfile,
  type NewMaterialInput,
  type ProjectCode,
} from '../types/database';
import {
  isSchemaMissingError,
  recordAuditEvents,
  resolveUserDisplayName,
} from '../utils/auditLogger';
import { parseExcelTsv } from '../utils/excelParser';
import { formatQuantity, parseNumericInput } from '../utils/formatters';

interface ImportMaterialsModalProps {
  isOpen: boolean;
  activeProject: ProjectCode;
  currentUser: AuthSessionProfile | null;
  onClose: () => void;
  onImported: () => Promise<void>;
}

export const ImportMaterialsModal: React.FC<ImportMaterialsModalProps> = ({
  isOpen,
  activeProject,
  currentUser,
  onClose,
  onImported,
}) => {
  const projectMeta = getProjectMeta(activeProject);
  const [rawText, setRawText] = useState('');
  const [skipFirstRow, setSkipFirstRow] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setRawText('');
      setSkipFirstRow(false);
      setProgressText(null);
      setErrorMsg(null);
    }
  }, [isOpen]);

  const parsedMaterials = useMemo<NewMaterialInput[]>(() => {
    if (!rawText.trim()) return [];
    const parsedRows = parseExcelTsv(rawText);

    const items: NewMaterialInput[] = [];
    for (let i = 0; i < parsedRows.length; i += 1) {
      const cols = parsedRows[i];
      if (cols.length < 2) continue;

      if (i === 0) {
        const headerSignal =
          (cols[0] ?? '').toLowerCase().includes('hoja') ||
          (cols[1] ?? '').toLowerCase().includes('linea') ||
          (cols[4] ?? '').toLowerCase().includes('descrip');
        if (skipFirstRow || headerSignal) {
          continue;
        }
      }

      const [
        hoja = '',
        linea_n = '',
        item_marl = '',
        diametro_size = '',
        descripcion = '',
        categoria = '',
        cantidadRaw = '0',
        unidad = '',
      ] = cols;

      if (!linea_n && !descripcion) continue;

      items.push({
        proyecto: activeProject,
        hoja,
        linea_n,
        item_marl,
        diametro_size,
        descripcion,
        categoria,
        cantidad_soli: parseNumericInput(cantidadRaw),
        unidad,
        cant_ret: 0,
        dni: '',
        nombre: '',
        cargo: '',
        fecha_retiro: '',
        estado: 'POR RETIRAR',
        usuario_registro: resolveUserDisplayName(currentUser),
        tipo_movimiento: 'CARGA MASIVA',
      });
    }
    return items;
  }, [rawText, skipFirstRow, currentUser, activeProject]);

  if (!isOpen) return null;

  const handleImport = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setErrorMsg('Configura la conexión a Supabase antes de importar.');
      return;
    }
    if (parsedMaterials.length === 0) {
      setErrorMsg(
        'No se detectaron filas válidas. Asegúrate de copiar las 8 columnas desde Excel.'
      );
      return;
    }

    setImporting(true);
    setErrorMsg(null);

    const batchSize = 250;
    const totalBatches = Math.ceil(parsedMaterials.length / batchSize);
    let stripTraceCols = false;

    for (let i = 0; i < parsedMaterials.length; i += batchSize) {
      const batchIndex = Math.floor(i / batchSize) + 1;
      setProgressText(`Importando lote ${batchIndex} de ${totalBatches}...`);

      const chunk = parsedMaterials.slice(i, i + batchSize);
      const payloadChunk = stripTraceCols
        ? chunk.map(({ usuario_registro: _u, tipo_movimiento: _t, ...rest }) => rest)
        : chunk;

      let { error } = await supabase
        .from('materiales_isometrico')
        .insert(payloadChunk);

      if (error && !stripTraceCols && isSchemaMissingError(error)) {
        const msg = (error.message ?? '').toLowerCase();
        if (!msg.includes('proyecto')) {
          stripTraceCols = true;
          const fallbackChunk = chunk.map(
            ({ usuario_registro: _u, tipo_movimiento: _t, ...rest }) => rest
          );
          const retry = await supabase
            .from('materiales_isometrico')
            .insert(fallbackChunk);
          error = retry.error;
        }
      }

      if (error) {
        setImporting(false);
        setProgressText(null);
        setErrorMsg(`Error al insertar en Supabase: ${error.message}`);
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    if (currentUser) {
      const auditEntries = parsedMaterials.map((row) => ({
        tipo_movimiento: 'CARGA MASIVA',
        detalle: `Carga masiva salida (${projectMeta.label}): ${row.descripcion} · Cant. Soli: ${formatQuantity(
          row.cantidad_soli
        )} ${row.unidad} · Línea: ${row.linea_n || '—'} · Hoja: ${row.hoja || '—'}`,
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
      aria-labelledby="import-materials-title"
    >
      <div className="bg-white border border-slate-300 rounded-md w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden shadow-lg">
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#1e3a5f] text-white">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <h2 id="import-materials-title" className="text-base font-semibold">
              Importar Materiales — {projectMeta.label} (Pegar desde Excel)
            </h2>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            aria-label="Cerrar importación"
            className="p-1 text-white/80 hover:text-white rounded transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="text-xs text-slate-600 space-y-1.5">
            <p>
              Selecciona y copia tus filas desde Excel con las{' '}
              <span className="font-semibold text-slate-900">8 columnas exactas</span>{' '}
              (soporta celdas multilínea entre comillas) y pégalas abajo (estado inicial
              automático: <span className="font-semibold text-green-800">POR RETIRAR</span>,{' '}
              <span className="font-mono-tabular">CANT.RET. = 0</span>):
            </p>
            <div className="px-3 py-2 bg-slate-100 border border-slate-200 rounded font-mono-tabular text-[11px] text-slate-800 overflow-x-auto whitespace-nowrap">
              Hoja &nbsp;|&nbsp; Linea N &nbsp;|&nbsp; Item (Marl) &nbsp;|&nbsp; Diametro (Size)
              &nbsp;|&nbsp; Descripcion &nbsp;|&nbsp; Categoria &nbsp;|&nbsp; Cantidad SOLI
              &nbsp;|&nbsp; Unidad
            </div>
          </div>

          <textarea
            rows={7}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`1\t2"-PG-1042-A1A\t1\t2"\tTUBERIA ACERO CARBONO ASTM A106 GR.B SCH 80\tPIPE\t12\tM\n1\t2"-PG-1042-A1A\t2\t2"\tCODO 90° LR BW ASTM A234 WPB SCH 80\tFITTINGS\t4\tUND`}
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

            <span className="text-xs font-medium text-slate-700 font-mono-tabular">
              {parsedMaterials.length} materiales listos para importar
            </span>
          </div>

          {errorMsg && (
            <div className="px-3.5 py-2.5 text-xs bg-red-50 border border-red-300 text-red-900 rounded-md">
              {errorMsg}
            </div>
          )}

          {parsedMaterials.length > 0 && (
            <div className="border border-slate-300 rounded-md overflow-hidden">
              <div className="max-h-56 overflow-auto">
                <table className="w-full text-[11px] border-collapse">
                  <thead className="bg-[#1e3a5f] text-white sticky top-0">
                    <tr>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-center">Hoja</th>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-left">Linea N</th>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-center">
                        Item (Marl)
                      </th>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-center">
                        Diametro (Size)
                      </th>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-left">
                        Descripcion
                      </th>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-left">
                        Categoria
                      </th>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-right">
                        Cantidad SOLI
                      </th>
                      <th className="px-2 py-1.5 text-center">Unidad</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsedMaterials.slice(0, 60).map((item, idx) => (
                      <tr
                        key={idx}
                        className="border-b border-slate-200 odd:bg-white even:bg-slate-50"
                      >
                        <td className="px-2 py-1 border-r border-slate-200 text-center font-mono-tabular">
                          {item.hoja}
                        </td>
                        <td className="px-2 py-1 border-r border-slate-200 font-mono-tabular">
                          {item.linea_n}
                        </td>
                        <td className="px-2 py-1 border-r border-slate-200 text-center font-mono-tabular">
                          {item.item_marl}
                        </td>
                        <td className="px-2 py-1 border-r border-slate-200 text-center font-mono-tabular">
                          {item.diametro_size}
                        </td>
                        <td className="px-2 py-1 border-r border-slate-200 max-w-[260px] truncate">
                          {item.descripcion}
                        </td>
                        <td className="px-2 py-1 border-r border-slate-200">{item.categoria}</td>
                        <td className="px-2 py-1 border-r border-slate-200 text-right font-mono-tabular font-medium">
                          {formatQuantity(item.cantidad_soli)}
                        </td>
                        <td className="px-2 py-1 text-center uppercase">{item.unidad}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {parsedMaterials.length > 60 && (
                <div className="px-3 py-1.5 bg-slate-50 text-[11px] text-slate-600 border-t border-slate-200">
                  Mostrando las primeras 60 de {parsedMaterials.length} filas detectadas.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          <span className="text-xs text-slate-600">{progressText ?? ''}</span>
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
              disabled={importing || parsedMaterials.length === 0}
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
              Importar {parsedMaterials.length || ''} Materiales a Supabase
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
