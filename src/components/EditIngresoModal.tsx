import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Pencil, Save, X } from 'lucide-react';
import {
  getProjectMeta,
  projectSupportsTagSerie,
  type IngresoAlmacen,
  type ProjectCode,
} from '../types/database';
import {
  formatQuantity,
  normalizeScannerSearch,
  parseDispatchDateTime,
  parseNumericInput,
} from '../utils/formatters';
import { roundQty } from '../utils/stockCalculator';

export interface EditIngresoUpdates {
  codigo: string;
  descripcion: string;
  und: string;
  cant: number;
  tag?: string;
  serie?: string;
  ubicacion: string;
  fecha_ingreso: string;
  documento_guia: string;
  tipo_movimiento: string;
}

interface EditIngresoModalProps {
  row: IngresoAlmacen | null;
  activeProject: ProjectCode;
  onClose: () => void;
  onSave: (
    originalRow: IngresoAlmacen,
    updates: EditIngresoUpdates
  ) => Promise<{ ok: boolean; error?: string }>;
}

const MOVEMENT_TYPE_SUGGESTIONS = [
  'INGRESO DE MATERIAL',
  'INGRESO DESDE EXCEL',
  'EDICIÓN DE INGRESO',
  'AJUSTE DE INVENTARIO',
  'DEVOLUCIÓN',
  'TRASLADO',
];

function formatInitialFechaDisplay(raw: string): string {
  const parsed = parseDispatchDateTime(raw);
  if (parsed.ddmmyyyy) {
    return `${parsed.ddmmyyyy}${parsed.hms ? ` ${parsed.hms}` : ''}`;
  }
  return raw;
}

export const EditIngresoModal: React.FC<EditIngresoModalProps> = ({
  row,
  activeProject,
  onClose,
  onSave,
}) => {
  const projectMeta = getProjectMeta(activeProject);
  const showTagSerie = projectSupportsTagSerie(activeProject);

  const [codigo, setCodigo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [und, setUnd] = useState('');
  const [cantRaw, setCantRaw] = useState('');
  const [tag, setTag] = useState('');
  const [serie, setSerie] = useState('');
  const [ubicacion, setUbicacion] = useState('');
  const [fechaDisplay, setFechaDisplay] = useState('');
  const [initialFechaDisplay, setInitialFechaDisplay] = useState('');
  const [documentoGuia, setDocumentoGuia] = useState('');
  const [tipoMovimiento, setTipoMovimiento] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!row) return;
    const formattedFecha = formatInitialFechaDisplay(row.fecha_ingreso ?? '');
    setCodigo(row.codigo ?? '');
    setDescripcion(row.descripcion ?? '');
    setUnd(row.und ?? '');
    setCantRaw(String(row.cant ?? 0));
    setTag(row.tag ?? '');
    setSerie(row.serie ?? '');
    setUbicacion(row.ubicacion ?? '');
    setFechaDisplay(formattedFecha);
    setInitialFechaDisplay(formattedFecha);
    setDocumentoGuia(row.documento_guia ?? '');
    setTipoMovimiento(row.tipo_movimiento ?? '');
    setSaving(false);
    setErrorMsg(null);
  }, [row]);

  useEffect(() => {
    if (!row) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [row, saving, onClose]);

  const stockPreview = useMemo(() => {
    if (!row) return null;
    const prevCant = Number(row.cant) || 0;
    const nextCant = parseNumericInput(cantRaw);
    const diff = roundQty(nextCant - prevCant);
    const prevCode = (row.codigo ?? '').trim();
    const nextCode = codigo.trim();
    const prevDesc = (row.descripcion ?? '').trim();
    const nextDesc = descripcion.trim();

    return {
      prevCant,
      nextCant,
      diff,
      cantChanged: diff !== 0,
      codeChanged: prevCode.toUpperCase() !== nextCode.toUpperCase(),
      descChanged: prevDesc.toUpperCase() !== nextDesc.toUpperCase(),
      prevCode,
      nextCode,
    };
  }, [row, cantRaw, codigo, descripcion]);

  if (!row) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanDesc = descripcion.trim();
    if (!cleanDesc) {
      setErrorMsg('La Descripción del material es obligatoria.');
      return;
    }

    const cleanUnd = und.trim();
    if (!cleanUnd) {
      setErrorMsg('La Unidad (Und) es obligatoria.');
      return;
    }

    if (cantRaw.trim() === '') {
      setErrorMsg('Ingresa una Cantidad válida.');
      return;
    }

    const parsedCant = parseNumericInput(cantRaw);
    if (!Number.isFinite(parsedCant) || parsedCant < 0) {
      setErrorMsg('La Cantidad no puede ser negativa.');
      return;
    }

    const trimmedFecha = fechaDisplay.trim();
    const finalFecha =
      trimmedFecha === initialFechaDisplay
        ? row.fecha_ingreso
        : trimmedFecha || row.fecha_ingreso;

    const updates: EditIngresoUpdates = {
      codigo: codigo.trim(),
      descripcion: cleanDesc,
      und: cleanUnd.toUpperCase(),
      cant: parsedCant,
      ...(showTagSerie
        ? {
            tag: tag.trim(),
            serie: serie.trim(),
          }
        : {}),
      ubicacion: ubicacion.trim(),
      fecha_ingreso: finalFecha,
      documento_guia: documentoGuia.trim(),
      tipo_movimiento: tipoMovimiento.trim() || 'EDICIÓN DE INGRESO',
    };

    setSaving(true);
    const result = await onSave(row, updates);
    setSaving(false);

    if (!result.ok) {
      setErrorMsg(result.error || 'No se pudieron guardar los cambios en Supabase.');
      return;
    }

    onClose();
  };

  const hasStockImpact =
    stockPreview &&
    (stockPreview.cantChanged || stockPreview.codeChanged || stockPreview.descChanged);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-ingreso-modal-title"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        className="bg-white border border-slate-300 rounded-md w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#1e3a5f] text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <Pencil className="w-4 h-4 text-cyan-300 shrink-0" />
            <div className="min-w-0">
              <h2
                id="edit-ingreso-modal-title"
                className="text-sm sm:text-base font-semibold truncate"
              >
                Editar Registro de Ingreso — {projectMeta.label}
              </h2>
              <p className="text-[11px] text-cyan-100/85 truncate font-mono-tabular">
                ID #{row.id} · {row.codigo || 'Sin código'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Cerrar edición de ingreso"
            className="p-1 text-white/80 hover:text-white rounded transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="p-5 overflow-y-auto space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="edit-ing-codigo"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  Código
                </label>
                <input
                  id="edit-ing-codigo"
                  type="text"
                  value={codigo}
                  onChange={(e) => setCodigo(normalizeScannerSearch(e.target.value))}
                  placeholder="Ej. MAT00001"
                  className="w-full px-2.5 py-2 text-xs font-mono-tabular font-semibold text-[#1e3a5f] border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                />
              </div>

              <div className="sm:col-span-4">
                <label
                  htmlFor="edit-ing-descripcion"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  Descripción *
                </label>
                <input
                  id="edit-ing-descripcion"
                  type="text"
                  required
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                  placeholder="Descripción del material..."
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="edit-ing-und"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  Unidad *
                </label>
                <input
                  id="edit-ing-und"
                  type="text"
                  required
                  value={und}
                  onChange={(e) => setUnd(e.target.value)}
                  placeholder="UND / M / JGO"
                  className="w-full px-2.5 py-2 text-xs uppercase border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="edit-ing-cant"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  Cantidad *
                </label>
                <input
                  id="edit-ing-cant"
                  type="number"
                  step="any"
                  min="0"
                  required
                  value={cantRaw}
                  onChange={(e) => setCantRaw(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs text-right font-mono-tabular font-semibold border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="edit-ing-ubicacion"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  Ubicación
                </label>
                <input
                  id="edit-ing-ubicacion"
                  type="text"
                  value={ubicacion}
                  onChange={(e) => setUbicacion(e.target.value)}
                  placeholder="Ej. TINGLADO PPC / Estante A-3"
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                />
              </div>

              {showTagSerie && (
                <>
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="edit-ing-tag"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      Tag
                    </label>
                    <input
                      id="edit-ing-tag"
                      type="text"
                      value={tag}
                      onChange={(e) => setTag(normalizeScannerSearch(e.target.value))}
                      placeholder="Ej. TT-101"
                      className="w-full px-2.5 py-2 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="edit-ing-serie"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      Serie
                    </label>
                    <input
                      id="edit-ing-serie"
                      type="text"
                      value={serie}
                      onChange={(e) => setSerie(normalizeScannerSearch(e.target.value))}
                      placeholder="Ej. SN-2026-001"
                      className="w-full px-2.5 py-2 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                    />
                  </div>
                </>
              )}

              <div className="sm:col-span-2">
                <label
                  htmlFor="edit-ing-fecha"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  Fecha y Hora de Ingreso
                </label>
                <input
                  id="edit-ing-fecha"
                  type="text"
                  value={fechaDisplay}
                  onChange={(e) => setFechaDisplay(e.target.value)}
                  placeholder="DD/MM/YYYY HH:mm:ss"
                  className="w-full px-2.5 py-2 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="edit-ing-guia"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  Documento / Guía
                </label>
                <input
                  id="edit-ing-guia"
                  type="text"
                  value={documentoGuia}
                  onChange={(e) => setDocumentoGuia(e.target.value)}
                  placeholder="Ej. GR-001-004521"
                  className="w-full px-2.5 py-2 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="edit-ing-tipo"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  Tipo de Movimiento
                </label>
                <input
                  id="edit-ing-tipo"
                  type="text"
                  list="edit-ingreso-tipo-list"
                  value={tipoMovimiento}
                  onChange={(e) => setTipoMovimiento(e.target.value)}
                  placeholder="INGRESO DE MATERIAL"
                  className="w-full px-2.5 py-2 text-xs uppercase border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                />
                <datalist id="edit-ingreso-tipo-list">
                  {MOVEMENT_TYPE_SUGGESTIONS.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
              </div>
            </div>

            {hasStockImpact && stockPreview && (
              <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-300 rounded-md text-xs text-amber-950 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    Ajuste automático en MASTER GENERAL (Stock):
                  </p>
                  {stockPreview.cantChanged && (
                    <p className="text-[11px] font-mono-tabular">
                      Cantidad: {formatQuantity(stockPreview.prevCant)} →{' '}
                      <strong>{formatQuantity(stockPreview.nextCant)}</strong> (
                      <strong
                        className={
                          stockPreview.diff > 0 ? 'text-emerald-800' : 'text-red-800'
                        }
                      >
                        {stockPreview.diff > 0 ? '+' : ''}
                        {formatQuantity(stockPreview.diff)} {und.trim().toUpperCase() || row.und}
                      </strong>{' '}
                      en el stock)
                    </p>
                  )}
                  {stockPreview.codeChanged && (
                    <p className="text-[11px] font-mono-tabular">
                      Código: {stockPreview.prevCode || 'S/C'} →{' '}
                      <strong>{stockPreview.nextCode || 'S/C'}</strong> (se reasignará la
                      cantidad en Master General automáticamente)
                    </p>
                  )}
                  {stockPreview.descChanged && (
                    <p className="text-[11px]">
                      Al modificar la Descripción, el stock se recalculará por la nueva
                      descripción en Master General.
                    </p>
                  )}
                </div>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="px-3.5 py-2.5 text-xs bg-red-50 border border-red-300 text-red-900 rounded-md"
              >
                {errorMsg}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200/70 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              Guardar Cambios
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
