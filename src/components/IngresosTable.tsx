import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  FileSpreadsheet,
  FilterX,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  projectSupportsTagSerie,
  type IngresoAlmacen,
  type NewIngresoInput,
  type ProjectCode,
} from '../types/database';
import { formatMatCode } from '../utils/codeGenerator';
import {
  formatFechaCorta,
  formatQuantity,
  getPeruCurrentHms,
  normalizeScannerSearch,
  parseDispatchDateTime,
  parseNumericInput,
  type CodigoSortDirection,
} from '../utils/formatters';
import { ClearMenuButton } from './ClearMenuButton';

interface IngresosTableProps {
  activeProject?: ProjectCode;
  rows: IngresoAlmacen[];
  totalCount: number;
  loading: boolean;
  isAdmin: boolean;
  selectionMode: boolean;
  selectedIds: number[];
  deletingSelected: boolean;
  onAddSingle: (input: NewIngresoInput) => Promise<boolean>;
  onUpdateIngresoMeta?: (
    row: IngresoAlmacen,
    updates: { tag?: string; serie?: string; ubicacion?: string }
  ) => Promise<void>;
  onEditIngreso?: (row: IngresoAlmacen) => void;
  onDeleteIngreso: (id: number) => Promise<void>;
  onToggleSelectionMode: () => void;
  onToggleSelectRow: (id: number) => void;
  onToggleSelectAll: () => void;
  onDeleteSelected: () => Promise<void>;
  onClearAll: () => void;
  onOpenImport: () => void;
  onClearFilters: () => void;
  codigoSortDir?: CodigoSortDirection;
  onToggleCodigoSort?: () => void;
}

export const IngresosTable: React.FC<IngresosTableProps> = ({
  activeProject = 'IEC',
  rows,
  totalCount,
  loading,
  isAdmin,
  selectionMode,
  selectedIds,
  deletingSelected,
  onAddSingle,
  onUpdateIngresoMeta,
  onEditIngreso,
  onDeleteIngreso,
  onToggleSelectionMode,
  onToggleSelectRow,
  onToggleSelectAll,
  onDeleteSelected,
  onClearAll,
  onOpenImport,
  onClearFilters,
  codigoSortDir = 'asc',
  onToggleCodigoSort,
}) => {
  const showTagSerie = projectSupportsTagSerie(activeProject);
  const showActionsCol = isAdmin || Boolean(onEditIngreso);
  const colCount =
    8 +
    (isAdmin && selectionMode ? 1 : 0) +
    (showTagSerie ? 2 : 0) +
    (showActionsCol ? 1 : 0);

  const [showAddForm, setShowAddForm] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [und, setUnd] = useState('');
  const [cantRaw, setCantRaw] = useState('');
  const [tag, setTag] = useState('');
  const [serie, setSerie] = useState('');
  const [ubicacion, setUbicacion] = useState('');
  const [fechaIngreso, setFechaIngreso] = useState(() => {
    const now = new Date();
    return `${formatFechaCorta(now)} ${getPeruCurrentHms(now)}`;
  });
  const [documentoGuia, setDocumentoGuia] = useState('');
  const [savingSingle, setSavingSingle] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [editingDrafts, setEditingDrafts] = useState<
    Record<string, string>
  >({});

  const getDraftKey = (id: number, field: 'tag' | 'serie' | 'ubicacion') =>
    `${id}:${field}`;

  const commitMetaField = async (
    row: IngresoAlmacen,
    field: 'tag' | 'serie' | 'ubicacion'
  ) => {
    const key = getDraftKey(row.id, field);
    const rawDraft = editingDrafts[key];
    if (rawDraft === undefined) return;
    const nextValue = rawDraft.trim();
    const prevValue = (row[field] ?? '').trim();

    setEditingDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });

    if (nextValue === prevValue || !onUpdateIngresoMeta) return;
    await onUpdateIngresoMeta(row, { [field]: nextValue });
  };

  const handleSubmitSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!descripcion.trim()) return;

    setSavingSingle(true);
    const now = new Date();
    const ok = await onAddSingle({
      codigo: codigo.trim(),
      descripcion: descripcion.trim(),
      und: und.trim(),
      cant: parseNumericInput(cantRaw),
      ...(showTagSerie
        ? {
            tag: tag.trim(),
            serie: serie.trim(),
          }
        : {}),
      ubicacion: ubicacion.trim(),
      fecha_ingreso:
        fechaIngreso.trim() || `${formatFechaCorta(now)} ${getPeruCurrentHms(now)}`,
      documento_guia: documentoGuia.trim(),
      usuario_registro: '',
      tipo_movimiento: 'INGRESO DE MATERIAL',
    });
    setSavingSingle(false);

    if (ok) {
      setCodigo('');
      setDescripcion('');
      setUnd('');
      setCantRaw('');
      setTag('');
      setSerie('');
      setUbicacion('');
      setDocumentoGuia('');
      const refreshedNow = new Date();
      setFechaIngreso(
        `${formatFechaCorta(refreshedNow)} ${getPeruCurrentHms(refreshedNow)}`
      );
      setShowAddForm(false);
    }
  };

  return (
    <div className="space-y-3">
      {showAddForm && (
        <form
          onSubmit={handleSubmitSingle}
          className="bg-white border border-slate-300 rounded-md p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900">
              Registrar Ingreso Individual
            </h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Cancelar
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                CODIGO (opcional)
              </label>
              <input
                type="text"
                value={codigo}
                onChange={(e) => setCodigo(normalizeScannerSearch(e.target.value))}
                placeholder={`Auto (${formatMatCode(1, activeProject)})`}
                className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Descripción *
              </label>
              <input
                type="text"
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Descripción exacta del material..."
                required
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Und *
              </label>
              <input
                type="text"
                value={und}
                onChange={(e) => setUnd(e.target.value)}
                placeholder="UND / M"
                required
                className="w-full px-2.5 py-1.5 text-xs uppercase border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Cant. *
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={cantRaw}
                onChange={(e) => setCantRaw(e.target.value)}
                placeholder="0"
                required
                className="w-full px-2.5 py-1.5 text-xs text-right font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Fecha de Ingreso
              </label>
              <input
                type="text"
                value={fechaIngreso}
                onChange={(e) => setFechaIngreso(e.target.value)}
                placeholder="DD/MM/YYYY"
                className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-2.5 flex-1">
              {showTagSerie && (
                <>
                  <div className="w-full sm:w-44">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Tag (opcional)
                    </label>
                    <input
                      type="text"
                      value={tag}
                      onChange={(e) => setTag(normalizeScannerSearch(e.target.value))}
                      placeholder="Ej. TT-101"
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                    />
                  </div>
                  <div className="w-full sm:w-44">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Serie (opcional)
                    </label>
                    <input
                      type="text"
                      value={serie}
                      onChange={(e) => setSerie(normalizeScannerSearch(e.target.value))}
                      placeholder="Ej. SN-2026-001"
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                    />
                  </div>
                </>
              )}
              <div className="w-full sm:w-56">
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Ubicación (opcional)
                </label>
                <input
                  type="text"
                  value={ubicacion}
                  onChange={(e) => setUbicacion(e.target.value)}
                  placeholder="Ej. Estante A-3 / Rack 2"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                />
              </div>
              <div className="w-full sm:w-64">
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Documento / Guía (opcional)
                </label>
                <input
                  type="text"
                  value={documentoGuia}
                  onChange={(e) => setDocumentoGuia(e.target.value)}
                  placeholder="Ej. GR-001-004521"
                  className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={savingSingle}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-50 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {savingSingle ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              Guardar Ingreso
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {isAdmin && selectionMode ? (
          <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-900">
            <span className="font-semibold">
              Modo eliminar 1 x 1 activo:
            </span>
            <span>
              haz clic en el tacho de cada fila o marca casillas para borrar sin recargar.
            </span>
            {selectedIds.length > 0 && (
              <button
                type="button"
                disabled={deletingSelected}
                onClick={() => {
                  void onDeleteSelected();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded transition-colors cursor-pointer"
              >
                {deletingSelected && <Loader2 className="w-3 h-3 animate-spin" />}
                Eliminar seleccionados ({selectedIds.length})
              </button>
            )}
            <button
              type="button"
              onClick={onToggleSelectionMode}
              className="px-2 py-1 text-[11px] font-medium text-red-900 hover:bg-red-100 border border-red-300 rounded cursor-pointer"
            >
              Salir
            </button>
          </div>
        ) : (
          <div />
        )}

        <div className="flex flex-wrap items-center gap-2 ml-auto">
          {!showAddForm && (
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                setFechaIngreso(`${formatFechaCorta(now)} ${getPeruCurrentHms(now)}`);
                setShowAddForm(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1e3a5f] bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Nuevo Ingreso Individual
            </button>
          )}
          {isAdmin && (
            <ClearMenuButton
              disabled={loading || totalCount === 0}
              isSelectionMode={selectionMode}
              onClearAll={onClearAll}
              onToggleSelectionMode={onToggleSelectionMode}
            />
          )}
        </div>
      </div>

      <div className="bg-white/95 backdrop-blur-[1px] border border-slate-200 rounded-lg shadow-sm overflow-hidden">
        <div className="excel-grid-scroll overflow-x-auto max-h-[calc(100vh-330px)] min-h-[340px]">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-[#0f2942] text-white shadow-xs">
              <tr>
                {isAdmin && selectionMode && (
                  <th className="border-r border-[#1e4368] px-2 py-2.5 text-center w-10">
                    <input
                      type="checkbox"
                      aria-label="Seleccionar todos los ingresos visibles"
                      checked={
                        rows.length > 0 &&
                        rows.every((r) => selectedIds.includes(r.id))
                      }
                      onChange={onToggleSelectAll}
                      className="rounded border-slate-300 cursor-pointer"
                    />
                  </th>
                )}
                <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-32">
                  {onToggleCodigoSort ? (
                    <button
                      type="button"
                      onClick={onToggleCodigoSort}
                      title={
                        codigoSortDir === 'asc'
                          ? 'Ordenado por CODIGO ascendente. Clic para descendente.'
                          : 'Ordenado por CODIGO descendente. Clic para ascendente.'
                      }
                      aria-label="Alternar orden de columna CODIGO"
                      className="inline-flex items-center gap-1 hover:text-cyan-200 transition-colors cursor-pointer"
                    >
                      <span>CODIGO</span>
                      {codigoSortDir === 'asc' ? (
                        <ArrowUp className="w-3.5 h-3.5 text-cyan-300" />
                      ) : (
                        <ArrowDown className="w-3.5 h-3.5 text-cyan-300" />
                      )}
                    </button>
                  ) : (
                    'CODIGO'
                  )}
                </th>
                <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap">
                  Descripción
                </th>
                <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide text-center whitespace-nowrap w-20">
                  Und
                </th>
                <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide text-right whitespace-nowrap w-28">
                  Cant.
                </th>
                {showTagSerie && (
                  <>
                    <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-36">
                      Tag
                    </th>
                    <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-36">
                      Serie
                    </th>
                  </>
                )}
                <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-40">
                  Ubicación
                </th>
                <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-40">
                  Fecha y Hora Ingreso
                </th>
                <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-40">
                  Documento / Guía
                </th>
                <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-44">
                  Tipo de Movimiento
                </th>
                <th className="border-r border-[#1e4368] last:border-r-0 px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-44">
                  Realizado por
                </th>
                {showActionsCol && (
                  <th className="px-2.5 py-2.5 text-[11px] font-semibold tracking-wide text-center whitespace-nowrap w-24">
                    Acción
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 7 }).map((_, idx) => (
                  <tr key={idx} className="border-b border-slate-200 bg-white">
                    {Array.from({ length: colCount }).map((__, cIdx) => (
                      <td key={cIdx} className="border-r border-slate-200 px-2.5 py-2.5">
                        <div className="h-4 bg-slate-200/80 rounded animate-pulse w-full" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={colCount}
                    className="px-6 py-14 text-center bg-white"
                  >
                    {totalCount === 0 ? (
                      <div className="max-w-md mx-auto">
                        <FileSpreadsheet className="w-9 h-9 text-slate-400 mx-auto mb-3" />
                        <h3 className="text-base font-semibold text-slate-900 mb-1">
                          Sin ingresos de almacén registrados
                        </h3>
                        <p className="text-sm text-slate-600 mb-4">
                          {showTagSerie
                            ? 'Sube un archivo Excel (.xlsx / .csv), pega filas (CODIGO, Descripción, Und, Cantidad, Tag, Serie, Ubicación) o registra un ingreso individual.'
                            : 'Sube un archivo Excel (.xlsx / .csv), pega filas (CODIGO, Descripción, Und, Cant., Ubicación) o registra un ingreso individual para alimentar el stock.'}
                        </p>
                        <button
                          type="button"
                          onClick={onOpenImport}
                          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <FileSpreadsheet className="w-4 h-4" />
                          Ingreso desde Excel / Pegar
                        </button>
                      </div>
                    ) : (
                      <div className="max-w-md mx-auto">
                        <FilterX className="w-8 h-8 text-slate-400 mx-auto mb-2.5" />
                        <h3 className="text-base font-semibold text-slate-900 mb-1">
                          Ningún ingreso coincide con tu búsqueda
                        </h3>
                        <button
                          type="button"
                          onClick={onClearFilters}
                          className="mt-3 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md transition-colors cursor-pointer"
                        >
                          Limpiar Filtros
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const isChecked = selectedIds.includes(row.id);
                  const parsedFecha = parseDispatchDateTime(row.fecha_ingreso);
                  const formattedFecha = parsedFecha.ddmmyyyy
                    ? `${parsedFecha.ddmmyyyy}${parsedFecha.hms ? ` ${parsedFecha.hms}` : ''}`
                    : row.fecha_ingreso;
                  return (
                    <tr
                      key={row.id}
                      className={`border-b border-slate-200 text-[12px] text-slate-900 transition-colors duration-150 ${
                        isChecked
                          ? 'bg-red-50/90 hover:bg-red-100/70'
                          : 'odd:bg-white even:bg-slate-50/70 hover:bg-cyan-50/60'
                      }`}
                    >
                      {isAdmin && selectionMode && (
                        <td className="border-r border-slate-300 px-2 py-2 text-center">
                          <input
                            type="checkbox"
                            aria-label={`Seleccionar ingreso ${row.codigo || row.id}`}
                            checked={isChecked}
                            onChange={() => onToggleSelectRow(row.id)}
                            className="rounded border-slate-400 cursor-pointer"
                          />
                        </td>
                      )}
                      <td className="border-r border-slate-300 px-2.5 py-2 font-mono-tabular font-semibold text-[#1e3a5f] whitespace-nowrap">
                        {row.codigo || <span className="text-slate-400 font-normal">—</span>}
                      </td>
                      <td className="border-r border-slate-300 px-2.5 py-2 min-w-[240px]">
                        {row.descripcion}
                      </td>
                      <td className="border-r border-slate-300 px-2.5 py-2 text-center uppercase text-[11px] font-medium text-slate-700 whitespace-nowrap">
                        {row.und || '—'}
                      </td>
                      <td className="border-r border-slate-300 px-2.5 py-2 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                        {formatQuantity(row.cant)}
                      </td>
                      {showTagSerie && (
                        <>
                          <td className="border-r border-slate-300 px-1.5 py-1 whitespace-nowrap">
                            {onUpdateIngresoMeta ? (
                              <input
                                type="text"
                                aria-label={`Tag para ${row.codigo || row.descripcion}`}
                                value={
                                  editingDrafts[getDraftKey(row.id, 'tag')] ??
                                  row.tag ??
                                  ''
                                }
                                placeholder="—"
                                onChange={(e) =>
                                  setEditingDrafts((prev) => ({
                                    ...prev,
                                    [getDraftKey(row.id, 'tag')]:
                                      normalizeScannerSearch(e.target.value),
                                  }))
                                }
                                onBlur={() => {
                                  void commitMetaField(row, 'tag');
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="w-full min-w-[96px] px-1.5 py-0.5 text-[11px] font-mono-tabular text-slate-800 bg-transparent hover:bg-slate-100 focus:bg-white border border-transparent focus:border-[#1e3a5f] rounded focus:outline-none"
                              />
                            ) : (
                              <span className="px-1 font-mono-tabular text-[11px] text-slate-700">
                                {row.tag || <span className="text-slate-400">—</span>}
                              </span>
                            )}
                          </td>
                          <td className="border-r border-slate-300 px-1.5 py-1 whitespace-nowrap">
                            {onUpdateIngresoMeta ? (
                              <input
                                type="text"
                                aria-label={`Serie para ${row.codigo || row.descripcion}`}
                                value={
                                  editingDrafts[getDraftKey(row.id, 'serie')] ??
                                  row.serie ??
                                  ''
                                }
                                placeholder="—"
                                onChange={(e) =>
                                  setEditingDrafts((prev) => ({
                                    ...prev,
                                    [getDraftKey(row.id, 'serie')]:
                                      normalizeScannerSearch(e.target.value),
                                  }))
                                }
                                onBlur={() => {
                                  void commitMetaField(row, 'serie');
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="w-full min-w-[96px] px-1.5 py-0.5 text-[11px] font-mono-tabular text-slate-800 bg-transparent hover:bg-slate-100 focus:bg-white border border-transparent focus:border-[#1e3a5f] rounded focus:outline-none"
                              />
                            ) : (
                              <span className="px-1 font-mono-tabular text-[11px] text-slate-700">
                                {row.serie || <span className="text-slate-400">—</span>}
                              </span>
                            )}
                          </td>
                        </>
                      )}
                      <td className="border-r border-slate-300 px-1.5 py-1 whitespace-nowrap">
                        {onUpdateIngresoMeta ? (
                          <input
                            type="text"
                            aria-label={`Ubicación para ${row.codigo || row.descripcion}`}
                            title="Clic para editar la ubicación en almacén"
                            value={
                              editingDrafts[getDraftKey(row.id, 'ubicacion')] ??
                              row.ubicacion ??
                              ''
                            }
                            placeholder="—"
                            onChange={(e) =>
                              setEditingDrafts((prev) => ({
                                ...prev,
                                [getDraftKey(row.id, 'ubicacion')]: e.target.value,
                              }))
                            }
                            onBlur={() => {
                              void commitMetaField(row, 'ubicacion');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.currentTarget.blur();
                              } else if (e.key === 'Escape') {
                                setEditingDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[getDraftKey(row.id, 'ubicacion')];
                                  return next;
                                });
                                e.currentTarget.blur();
                              }
                            }}
                            className="w-full min-w-[110px] px-1.5 py-0.5 text-[11px] text-slate-800 bg-transparent hover:bg-slate-100 focus:bg-white border border-transparent focus:border-[#1e3a5f] rounded focus:outline-none"
                          />
                        ) : (
                          <span className="px-1 text-[11px] text-slate-700">
                            {row.ubicacion || <span className="text-slate-400">—</span>}
                          </span>
                        )}
                      </td>
                      <td className="border-r border-slate-300 px-2.5 py-2 font-mono-tabular text-[11px] text-slate-700 whitespace-nowrap">
                        {formattedFecha || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="border-r border-slate-300 px-2.5 py-2 font-mono-tabular text-[11px] text-slate-700 whitespace-nowrap">
                        {row.documento_guia || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="border-r border-slate-300 px-2.5 py-2 text-[11px] font-semibold text-emerald-900 whitespace-nowrap">
                        {row.tipo_movimiento || (
                          <span className="text-slate-400 font-normal">—</span>
                        )}
                      </td>
                      <td className="border-r border-slate-300 last:border-r-0 px-2.5 py-2 text-[11px] font-medium text-slate-800 whitespace-nowrap">
                        {row.usuario_registro || (
                          <span className="text-slate-400 font-normal">—</span>
                        )}
                      </td>
                      {showActionsCol && (
                        <td className="px-2 py-1.5 text-center whitespace-nowrap">
                          <div className="inline-flex items-center justify-center gap-1">
                            {onEditIngreso && (
                              <button
                                type="button"
                                onClick={() => onEditIngreso(row)}
                                title="Editar ingreso"
                                aria-label={`Editar ingreso ${row.codigo || row.descripcion}`}
                                className="p-1 rounded text-[#1e3a5f] hover:bg-sky-100 transition-colors cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                disabled={deletingId === row.id}
                                onClick={async () => {
                                  setDeletingId(row.id);
                                  await onDeleteIngreso(row.id);
                                  setDeletingId(null);
                                }}
                                title="Eliminar ingreso (1 x 1)"
                                aria-label={`Eliminar ingreso ${row.codigo || row.descripcion}`}
                                className={`p-1 rounded transition-colors cursor-pointer disabled:opacity-40 ${
                                  selectionMode
                                    ? 'bg-red-600 text-white hover:bg-red-700 shadow-xs'
                                    : 'text-red-700 hover:bg-red-100'
                                }`}
                              >
                                {deletingId === row.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
