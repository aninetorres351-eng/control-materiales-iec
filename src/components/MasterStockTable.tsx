import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  FilterX,
  Loader2,
  MapPin,
  Package,
  ScanBarcode,
  Trash2,
} from 'lucide-react';
import type { MasterStockItem } from '../types/database';
import { formatQuantity, type CodigoSortDirection } from '../utils/formatters';

interface MasterStockTableProps {
  items: MasterStockItem[];
  totalCount: number;
  loading: boolean;
  showTagSerie?: boolean;
  selectedKeys: string[];
  onToggleSelectKey: (key: string) => void;
  onToggleSelectAllVisible: () => void;
  onOpenBarcode: (item: MasterStockItem) => void;
  onUpdateUbicacion?: (item: MasterStockItem, nextUbicacion: string) => Promise<void>;
  onDeleteItem?: (item: MasterStockItem) => void;
  onClearFilters: () => void;
  codigoSortDir?: CodigoSortDirection;
  onToggleCodigoSort?: () => void;
  highlightedKey?: string | null;
}

export const MasterStockTable: React.FC<MasterStockTableProps> = ({
  items,
  totalCount,
  loading,
  showTagSerie = false,
  selectedKeys,
  onToggleSelectKey,
  onToggleSelectAllVisible,
  onOpenBarcode,
  onUpdateUbicacion,
  onDeleteItem,
  onClearFilters,
  codigoSortDir = 'asc',
  onToggleCodigoSort,
  highlightedKey = null,
}) => {
  const columnCount = showTagSerie ? 13 : 11;
  const allVisibleSelected =
    items.length > 0 && items.every((item) => selectedKeys.includes(item.key));

  const [editingDrafts, setEditingDrafts] = useState<Record<string, string>>({});
  const [savingKeys, setSavingKeys] = useState<Record<string, boolean>>({});

  const commitUbicacion = async (item: MasterStockItem) => {
    const rawDraft = editingDrafts[item.key];
    if (rawDraft === undefined) return;
    const nextValue = rawDraft.trim();
    const prevValue = (item.ubicacion ?? '').trim();

    setEditingDrafts((prev) => {
      const next = { ...prev };
      delete next[item.key];
      return next;
    });

    if (nextValue === prevValue || !onUpdateUbicacion) return;
    setSavingKeys((prev) => ({ ...prev, [item.key]: true }));
    try {
      await onUpdateUbicacion(item, nextValue);
    } finally {
      setSavingKeys((prev) => {
        const next = { ...prev };
        delete next[item.key];
        return next;
      });
    }
  };

  return (
    <div className="w-full bg-white/95 backdrop-blur-[1px] border border-slate-200 rounded-lg shadow-sm overflow-hidden">
      <div className="excel-grid-scroll w-full overflow-x-auto max-h-[calc(100vh-330px)] min-h-[340px]">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-[#0f2942] text-white shadow-xs">
            <tr>
              <th className="border-r border-[#1e4368] px-2 py-2.5 text-center w-9 whitespace-nowrap">
                <input
                  type="checkbox"
                  aria-label="Seleccionar todos los materiales visibles para A4"
                  checked={allVisibleSelected}
                  onChange={onToggleSelectAllVisible}
                  className="rounded border-slate-300 cursor-pointer"
                />
              </th>
              <th className="border-r border-[#1e4368] px-2 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap">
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
              <th className="border-r border-[#1e4368] px-2 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap">
                Descripción
              </th>
              <th className="border-r border-[#1e4368] px-2 py-2.5 text-[11px] font-semibold tracking-wide text-center whitespace-nowrap">
                Und
              </th>
              <th className="border-r border-[#1e4368] px-2 py-2.5 text-[11px] font-semibold tracking-wide text-right leading-tight whitespace-nowrap">
                TOTAL INGRESADO
              </th>
              {showTagSerie && (
                <>
                  <th className="border-r border-[#1e4368] px-2 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap">
                    Tag
                  </th>
                  <th className="border-r border-[#1e4368] px-2 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap">
                    Serie
                  </th>
                </>
              )}
              <th className="border-r border-[#1e4368] px-2 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Ubicación</span>
                </span>
              </th>
              <th className="border-r border-[#1e4368] px-2 py-2.5 text-[11px] font-semibold tracking-wide text-right leading-tight whitespace-nowrap">
                TOTAL SALIDAS
              </th>
              <th className="border-r border-[#1e4368] px-2 py-2.5 text-[11px] font-semibold tracking-wide text-right leading-tight whitespace-nowrap">
                STOCK ACTUAL
              </th>
              <th className="border-r border-[#1e4368] px-2 py-2.5 text-[11px] font-semibold tracking-wide text-center leading-tight whitespace-nowrap">
                ESTADO DE STOCK
              </th>
              <th className="border-r border-[#1e4368] px-2 py-2.5 text-[11px] font-semibold tracking-wide text-center whitespace-nowrap">
                Estado Físico
              </th>
              <th className="px-2 py-2.5 text-[11px] font-semibold tracking-wide text-center whitespace-nowrap">
                CÓD. BARRAS
              </th>
            </tr>
          </thead>

          <tbody>
            {loading ? (
              Array.from({ length: 7 }).map((_, idx) => (
                <tr key={idx} className="border-b border-slate-200 bg-white">
                  {Array.from({ length: columnCount }).map((__, cIdx) => (
                    <td key={cIdx} className="border-r border-slate-200 px-2 py-2.5">
                      <div className="h-4 bg-slate-200/80 rounded animate-pulse w-full" />
                    </td>
                  ))}
                </tr>
              ))
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={columnCount} className="px-6 py-14 text-center bg-white">
                  {totalCount === 0 ? (
                    <div className="max-w-md mx-auto">
                      <Package className="w-9 h-9 text-slate-400 mx-auto mb-3" />
                      <h3 className="text-base font-semibold text-slate-900 mb-1">
                        Sin materiales consolidados en Master General
                      </h3>
                      <p className="text-sm text-slate-600">
                        Registra o ingresa materiales en la pestaña{' '}
                        <strong className="text-slate-800">INGRESOS DE ALMACÉN</strong> para
                        calcular el stock disponible en tiempo real.
                      </p>
                    </div>
                  ) : (
                    <div className="max-w-md mx-auto">
                      <FilterX className="w-8 h-8 text-slate-400 mx-auto mb-2.5" />
                      <h3 className="text-base font-semibold text-slate-900 mb-1">
                        Ningún material coincide con los filtros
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
              items.map((item) => {
                const badgeClass =
                  item.estadoStock === 'CON STOCK'
                    ? 'bg-green-100 text-green-900 border-green-300'
                    : item.estadoStock === 'STOCK BAJO'
                      ? 'bg-yellow-100 text-amber-950 border-yellow-400'
                      : 'bg-red-100 text-red-900 border-red-300';

                const isOutOfStock =
                  item.stockActual <= 0 || item.estadoStock === 'SIN STOCK';

                const stockCellClass =
                  item.stockActual <= 0
                    ? 'text-red-900 bg-red-100/90'
                    : item.estadoStock === 'STOCK BAJO'
                      ? 'text-amber-900 bg-yellow-50/70'
                      : 'text-slate-900';

                const isSelected = selectedKeys.includes(item.key);
                const isSavingUbi = Boolean(savingKeys[item.key]);
                const isDuplicateHighlighted = highlightedKey === item.key;
                const isVerifiedFisico =
                  item.estadoFisico === 'VERIFICADO FÍSICAMENTE';

                return (
                  <tr
                    key={item.key}
                    className={`border-b text-[12px] text-slate-900 transition-colors duration-150 ${
                      isDuplicateHighlighted
                        ? 'border-red-400 bg-red-100 hover:bg-red-100 ring-2 ring-inset ring-red-600'
                        : isSelected && isOutOfStock
                          ? 'border-red-200 bg-red-100 hover:bg-red-100/90 ring-1 ring-inset ring-cyan-600'
                          : isSelected
                            ? 'border-slate-200 bg-cyan-50 hover:bg-cyan-100/70'
                            : isOutOfStock
                              ? 'border-red-200 bg-red-50 hover:bg-red-100'
                              : 'border-slate-200 odd:bg-white even:bg-slate-50/70 hover:bg-cyan-50/60'
                    }`}
                  >
                    <td className="border-r border-slate-300 px-2 py-2 text-center w-9 whitespace-nowrap">
                      <input
                        type="checkbox"
                        aria-label={`Seleccionar ${item.codigo || item.descripcion}`}
                        checked={isSelected}
                        onChange={() => onToggleSelectKey(item.key)}
                        className="rounded border-slate-400 cursor-pointer"
                      />
                    </td>
                    <td className="border-r border-slate-300 px-2 py-2 font-mono-tabular font-bold text-[#1e3a5f] whitespace-nowrap">
                      {item.codigo || <span className="text-slate-400 font-normal">—</span>}
                    </td>
                    <td className="border-r border-slate-300 px-2 py-2 min-w-[180px] leading-snug break-words font-medium">
                      {item.descripcion}
                    </td>
                    <td className="border-r border-slate-300 px-2 py-2 text-center uppercase text-[11px] font-medium text-slate-700 whitespace-nowrap">
                      {item.und || '—'}
                    </td>
                    <td className="border-r border-slate-300 px-2 py-2 text-right font-mono-tabular font-medium text-slate-800 whitespace-nowrap">
                      {formatQuantity(item.totalIngresado)}
                    </td>
                    {showTagSerie && (
                      <>
                        <td className="border-r border-slate-300 px-2 py-2 font-mono-tabular text-[11px] text-slate-700 whitespace-nowrap">
                          {item.tag || <span className="text-slate-400">—</span>}
                        </td>
                        <td className="border-r border-slate-300 px-2 py-2 font-mono-tabular text-[11px] text-slate-700 whitespace-nowrap">
                          {item.serie || <span className="text-slate-400">—</span>}
                        </td>
                      </>
                    )}
                    <td className="border-r border-slate-300 px-2 py-1 whitespace-nowrap">
                      {item.stockActual === 0 ? (
                        <span
                          title={
                            item.ubicacionFisica
                              ? `Sin stock restante · Última ubicación física: ${item.ubicacionFisica}`
                              : 'Sin stock restante (stock en 0)'
                          }
                          className="inline-block px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase rounded border bg-slate-100 text-slate-600 border-slate-300 whitespace-nowrap"
                        >
                          DESPACHADO
                        </span>
                      ) : onUpdateUbicacion ? (
                        <div className="relative flex items-center">
                          <input
                            type="text"
                            aria-label={`Ubicación de ${item.codigo || item.descripcion}`}
                            title="Clic para editar la ubicación en almacén y presiona Enter"
                            disabled={isSavingUbi}
                            value={editingDrafts[item.key] ?? item.ubicacion ?? ''}
                            placeholder="Asignar ubicación..."
                            onChange={(e) =>
                              setEditingDrafts((prev) => ({
                                ...prev,
                                [item.key]: e.target.value,
                              }))
                            }
                            onBlur={() => {
                              void commitUbicacion(item);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.currentTarget.blur();
                              } else if (e.key === 'Escape') {
                                setEditingDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[item.key];
                                  return next;
                                });
                                e.currentTarget.blur();
                              }
                            }}
                            className="w-full min-w-[108px] px-1.5 py-1 pr-5 text-[11px] text-slate-800 placeholder:text-slate-400 bg-transparent hover:bg-slate-100 focus:bg-white border border-transparent hover:border-slate-300 focus:border-[#1e3a5f] rounded focus:outline-none disabled:opacity-60"
                          />
                          {isSavingUbi && (
                            <Loader2 className="w-3 h-3 animate-spin text-[#1e3a5f] absolute right-1 pointer-events-none" />
                          )}
                        </div>
                      ) : (
                        <span className="px-0.5 text-[11px] text-slate-700 whitespace-nowrap">
                          {item.ubicacion || <span className="text-slate-400">—</span>}
                        </span>
                      )}
                    </td>
                    <td className="border-r border-slate-300 px-2 py-2 text-right font-mono-tabular font-medium text-slate-800 whitespace-nowrap">
                      {formatQuantity(item.totalSalidas)}
                    </td>
                    <td
                      className={`border-r border-slate-300 px-2 py-2 text-right font-mono-tabular font-bold whitespace-nowrap ${stockCellClass}`}
                    >
                      {formatQuantity(item.stockActual)}
                    </td>
                    <td className="border-r border-slate-300 px-2 py-1.5 text-center whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-[10px] font-bold rounded border whitespace-nowrap ${badgeClass}`}
                      >
                        {item.estadoStock}
                      </span>
                    </td>
                    <td className="border-r border-slate-300 px-2 py-1.5 text-center whitespace-nowrap">
                      {isOutOfStock ? (
                        <span
                          title={
                            isVerifiedFisico && item.fechaVerificacionFisica
                              ? `Sin stock restante · Verificado previamente: ${item.fechaVerificacionFisica}`
                              : 'Material sin stock restante en almacén'
                          }
                          className="inline-block px-2 py-0.5 text-[10px] font-bold rounded border tracking-wide whitespace-nowrap bg-slate-200 text-slate-700 border-slate-300"
                        >
                          DESPACHADO
                        </span>
                      ) : (
                        <div className="flex flex-col items-center gap-0.5 whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 text-[10px] font-bold rounded border tracking-wide whitespace-nowrap ${
                              isVerifiedFisico
                                ? 'bg-emerald-100 text-emerald-900 border-emerald-400'
                                : 'bg-amber-100 text-amber-900 border-amber-400'
                            }`}
                          >
                            {isVerifiedFisico ? 'VERIFICADO FÍSICAMENTE' : 'POR UBICAR'}
                          </span>
                          {isVerifiedFisico && item.fechaVerificacionFisica && (
                            <span className="text-[10px] font-mono-tabular text-emerald-800/90 leading-tight whitespace-nowrap">
                              {item.fechaVerificacionFisica}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-center whitespace-nowrap">
                      <div className="inline-flex items-center justify-center gap-1 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenBarcode(item)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#1e3a5f] bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <ScanBarcode className="w-3.5 h-3.5" />
                          Etiqueta
                        </button>
                        {onDeleteItem && (
                          <button
                            type="button"
                            onClick={() => onDeleteItem(item)}
                            title={`Eliminar ${item.codigo || item.descripcion}`}
                            aria-label={`Eliminar ${item.codigo || item.descripcion}`}
                            className="inline-flex items-center justify-center p-1 text-red-700 hover:text-red-800 bg-white hover:bg-red-50 border border-red-200 hover:border-red-300 rounded transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
