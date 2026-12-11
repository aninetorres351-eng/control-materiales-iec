import React, { useState } from 'react';
import {
  FileSpreadsheet,
  FilterX,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import type { IngresoAlmacen, NewIngresoInput } from '../types/database';
import {
  formatFechaCorta,
  formatQuantity,
  parseNumericInput,
} from '../utils/formatters';

interface IngresosTableProps {
  rows: IngresoAlmacen[];
  totalCount: number;
  loading: boolean;
  isAdmin: boolean;
  onAddSingle: (input: NewIngresoInput) => Promise<boolean>;
  onDeleteIngreso: (id: number) => Promise<void>;
  onOpenImport: () => void;
  onClearFilters: () => void;
}

export const IngresosTable: React.FC<IngresosTableProps> = ({
  rows,
  totalCount,
  loading,
  isAdmin,
  onAddSingle,
  onDeleteIngreso,
  onOpenImport,
  onClearFilters,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [und, setUnd] = useState('');
  const [cantRaw, setCantRaw] = useState('');
  const [fechaIngreso, setFechaIngreso] = useState(() => formatFechaCorta(new Date()));
  const [documentoGuia, setDocumentoGuia] = useState('');
  const [savingSingle, setSavingSingle] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const handleSubmitSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!descripcion.trim()) return;

    setSavingSingle(true);
    const ok = await onAddSingle({
      codigo: codigo.trim(),
      descripcion: descripcion.trim(),
      und: und.trim(),
      cant: parseNumericInput(cantRaw),
      fecha_ingreso: fechaIngreso.trim(),
      documento_guia: documentoGuia.trim(),
    });
    setSavingSingle(false);

    if (ok) {
      setCodigo('');
      setDescripcion('');
      setUnd('');
      setCantRaw('');
      setDocumentoGuia('');
      setShowAddForm(false);
    }
  };

  return (
    <div className="space-y-3">
      {isAdmin && showAddForm && (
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
                onChange={(e) => setCodigo(e.target.value)}
                placeholder="Auto (MAT-XXXXX)"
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
            <div className="w-full sm:w-72">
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

      {isAdmin && !showAddForm && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setShowAddForm(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1e3a5f] bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Nuevo Ingreso Individual
          </button>
        </div>
      )}

      <div className="bg-white border border-slate-300 rounded-md overflow-hidden">
        <div className="excel-grid-scroll overflow-x-auto max-h-[calc(100vh-330px)] min-h-[340px]">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-[#1e3a5f] text-white shadow-xs">
              <tr>
                <th className="border-r border-[#2d4f7c] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-32">
                  CODIGO
                </th>
                <th className="border-r border-[#2d4f7c] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap">
                  Descripción
                </th>
                <th className="border-r border-[#2d4f7c] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide text-center whitespace-nowrap w-20">
                  Und
                </th>
                <th className="border-r border-[#2d4f7c] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide text-right whitespace-nowrap w-28">
                  Cant.
                </th>
                <th className="border-r border-[#2d4f7c] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-36">
                  Fecha de Ingreso
                </th>
                <th className="border-r border-[#2d4f7c] last:border-r-0 px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-44">
                  Documento / Guía
                </th>
                {isAdmin && (
                  <th className="px-2.5 py-2.5 text-[11px] font-semibold tracking-wide text-center whitespace-nowrap w-20">
                    Acción
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 7 }).map((_, idx) => (
                  <tr key={idx} className="border-b border-slate-200 bg-white">
                    {Array.from({ length: isAdmin ? 7 : 6 }).map((__, cIdx) => (
                      <td key={cIdx} className="border-r border-slate-200 px-2.5 py-2.5">
                        <div className="h-4 bg-slate-200/80 rounded animate-pulse w-full" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={isAdmin ? 7 : 6}
                    className="px-6 py-14 text-center bg-white"
                  >
                    {totalCount === 0 ? (
                      <div className="max-w-md mx-auto">
                        <FileSpreadsheet className="w-9 h-9 text-slate-400 mx-auto mb-3" />
                        <h3 className="text-base font-semibold text-slate-900 mb-1">
                          Sin ingresos de almacén registrados
                        </h3>
                        <p className="text-sm text-slate-600 mb-4">
                          {isAdmin
                            ? 'Pega tus filas desde Excel (CODIGO, Descripción, Und, Cant.) para alimentar el stock del almacén.'
                            : 'Aún no hay ingresos registrados en el almacén.'}
                        </p>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={onOpenImport}
                            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <FileSpreadsheet className="w-4 h-4" />
                            Importar Ingresos (Pegar desde Excel)
                          </button>
                        )}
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
                rows.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-slate-300 odd:bg-white even:bg-slate-50/70 text-[12px] text-slate-900 hover:bg-slate-100/70 transition-colors"
                  >
                    <td className="border-r border-slate-300 px-2.5 py-2 font-mono-tabular whitespace-nowrap">
                      {row.codigo || <span className="text-slate-400">—</span>}
                    </td>
                    <td className="border-r border-slate-300 px-2.5 py-2 min-w-[260px]">
                      {row.descripcion}
                    </td>
                    <td className="border-r border-slate-300 px-2.5 py-2 text-center uppercase text-[11px] font-medium text-slate-700 whitespace-nowrap">
                      {row.und || '—'}
                    </td>
                    <td className="border-r border-slate-300 px-2.5 py-2 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                      {formatQuantity(row.cant)}
                    </td>
                    <td className="border-r border-slate-300 px-2.5 py-2 font-mono-tabular text-[11px] text-slate-700 whitespace-nowrap">
                      {row.fecha_ingreso || <span className="text-slate-400">—</span>}
                    </td>
                    <td className="border-r border-slate-300 last:border-r-0 px-2.5 py-2 font-mono-tabular text-[11px] text-slate-700 whitespace-nowrap">
                      {row.documento_guia || <span className="text-slate-400">—</span>}
                    </td>
                    {isAdmin && (
                      <td className="px-2 py-1.5 text-center">
                        <button
                          type="button"
                          disabled={deletingId === row.id}
                          onClick={async () => {
                            setDeletingId(row.id);
                            await onDeleteIngreso(row.id);
                            setDeletingId(null);
                          }}
                          title="Eliminar ingreso"
                          className="p-1 text-red-700 hover:bg-red-100 rounded transition-colors cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
