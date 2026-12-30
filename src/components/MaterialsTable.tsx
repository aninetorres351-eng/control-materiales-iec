import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Database,
  FileSpreadsheet,
  FilterX,
  Loader2,
  PenTool,
  Trash2,
  X,
} from 'lucide-react';
import type {
  EstadoMaterial,
  MasterStockItem,
  MaterialIsometrico,
} from '../types/database';
import {
  formatQuantity,
  normalizeScannerSearch,
  parseDispatchDateTime,
  parseNumericInput,
  type CodigoSortDirection,
} from '../utils/formatters';
import { normalizeMaterialText, roundQty } from '../utils/stockCalculator';

interface MaterialsTableProps {
  rows: MaterialIsometrico[];
  totalCount: number;
  loading: boolean;
  isConfigured: boolean;
  isAdmin?: boolean;
  selectionMode?: boolean;
  selectedIds?: number[];
  savingRowIds: Record<number, boolean>;
  stockByDesc: Map<string, MasterStockItem>;
  onUpdateCantRet: (row: MaterialIsometrico, nextCantRet: number) => Promise<void>;
  onLookupDni: (row: MaterialIsometrico, dniValue: string) => Promise<void>;
  onChangeEstado: (row: MaterialIsometrico, nextEstado: EstadoMaterial) => Promise<void>;
  onAssignCodigo: (row: MaterialIsometrico, codigoValue: string) => Promise<boolean>;
  onUpdateFechaRetiro: (row: MaterialIsometrico, nextYmd: string) => Promise<void>;
  onDeleteRow?: (row: MaterialIsometrico) => Promise<void>;
  onToggleSelectRow?: (id: number) => void;
  onToggleSelectAll?: () => void;
  onOpenImport: () => void;
  onOpenConfig: () => void;
  onClearFilters: () => void;
  codigoSortDir?: CodigoSortDirection;
  isSortingByCodigo?: boolean;
  onToggleCodigoSort?: () => void;
  onSortByFechaDesc?: () => void;
}

interface MaterialRowItemProps {
  row: MaterialIsometrico;
  isSaving: boolean;
  isAdmin: boolean;
  selectionMode: boolean;
  isChecked: boolean;
  masterStock?: MasterStockItem;
  onUpdateCantRet: (row: MaterialIsometrico, nextCantRet: number) => Promise<void>;
  onLookupDni: (row: MaterialIsometrico, dniValue: string) => Promise<void>;
  onChangeEstado: (row: MaterialIsometrico, nextEstado: EstadoMaterial) => Promise<void>;
  onAssignCodigo: (row: MaterialIsometrico, codigoValue: string) => Promise<boolean>;
  onUpdateFechaRetiro: (row: MaterialIsometrico, nextYmd: string) => Promise<void>;
  onDeleteRow?: (row: MaterialIsometrico) => Promise<void>;
  onToggleSelect?: (id: number) => void;
  onViewSignature?: (row: MaterialIsometrico) => void;
}

const MaterialRowItem: React.FC<MaterialRowItemProps> = ({
  row,
  isSaving,
  isAdmin,
  selectionMode,
  isChecked,
  masterStock,
  onUpdateCantRet,
  onLookupDni,
  onChangeEstado,
  onAssignCodigo,
  onUpdateFechaRetiro,
  onDeleteRow,
  onToggleSelect,
  onViewSignature,
}) => {
  const linkedCodigo = masterStock?.codigo ?? '';
  const parsedFecha = parseDispatchDateTime(row.fecha_retiro);
  const [codigoDraft, setCodigoDraft] = useState<string>(linkedCodigo);
  const [cantDraft, setCantDraft] = useState<string>(formatQuantity(row.cant_ret));
  const [dniDraft, setDniDraft] = useState<string>(row.dni ?? '');
  const [fechaDraft, setFechaDraft] = useState<string>(parsedFecha.ymd);

  useEffect(() => {
    setCodigoDraft(linkedCodigo);
  }, [linkedCodigo]);

  useEffect(() => {
    setCantDraft(formatQuantity(row.cant_ret));
  }, [row.cant_ret]);

  useEffect(() => {
    setDniDraft(row.dni ?? '');
  }, [row.dni]);

  useEffect(() => {
    setFechaDraft(parsedFecha.ymd);
  }, [parsedFecha.ymd]);

  const commitFecha = async (candidateYmd: string) => {
    const clean = candidateYmd.trim();
    if (!/^(19|20)\d{2}-\d{2}-\d{2}$/.test(clean)) {
      setFechaDraft(parsedFecha.ymd);
      return;
    }
    if (clean === parsedFecha.ymd) return;
    await onUpdateFechaRetiro(row, clean);
  };

  const commitCodigo = async () => {
    const cleaned = normalizeScannerSearch(codigoDraft).trim();
    if (!cleaned || cleaned === normalizeScannerSearch(linkedCodigo).trim()) {
      setCodigoDraft(linkedCodigo);
      return;
    }
    const ok = await onAssignCodigo(row, cleaned);
    if (!ok) {
      setCodigoDraft(linkedCodigo);
    }
  };

  const liveCantRet = cantDraft.trim() === '' ? 0 : parseNumericInput(cantDraft);
  const previousCounted = row.estado === 'RETIRADO' || row.cant_ret > 0 ? row.cant_ret : 0;
  const liveCounted = row.estado === 'RETIRADO' || liveCantRet > 0 ? liveCantRet : 0;
  const projectedStock = masterStock
    ? roundQty(masterStock.stockActual - (liveCounted - previousCounted))
    : null;
  const exceedsStock =
    masterStock !== undefined &&
    liveCounted > 0 &&
    projectedStock !== null &&
    projectedStock < 0;

  const rowBgClass =
    row.estado === 'RETIRADO'
      ? 'bg-sky-50/95 hover:bg-sky-100/80'
      : 'bg-emerald-50/85 hover:bg-emerald-100/75';

  const commitCantRet = async () => {
    const parsed = parseNumericInput(cantDraft);
    setCantDraft(formatQuantity(parsed));
    if (parsed !== row.cant_ret) {
      await onUpdateCantRet(row, parsed);
    }
  };

  const commitDni = async (force = false) => {
    const cleaned = dniDraft.trim();
    if (cleaned === (row.dni ?? '').trim() && !force) {
      return;
    }
    await onLookupDni(row, cleaned);
  };

  return (
    <tr
      className={`${
        isChecked ? 'bg-red-50 hover:bg-red-100/70' : rowBgClass
      } border-b border-slate-200 text-[12px] text-slate-900 transition-colors duration-150`}
    >
      {isAdmin && selectionMode && (
        <td className="border-r border-slate-200 px-2 py-1.5 text-center w-9">
          <input
            type="checkbox"
            aria-label={`Seleccionar fila ${row.id}`}
            checked={isChecked}
            onChange={() => {
              if (onToggleSelect) onToggleSelect(row.id);
            }}
            className="rounded border-slate-400 cursor-pointer"
          />
        </td>
      )}

      {/* 1. Hoja */}
      <td className="border-r border-slate-200 px-2 py-1.5 text-center font-mono-tabular whitespace-nowrap">
        {row.hoja || <span className="text-slate-400">—</span>}
      </td>

      {/* 2. Línea N° */}
      <td
        className="border-r border-slate-200 px-2 py-1.5 font-mono-tabular font-medium whitespace-nowrap"
        title={row.linea_n}
      >
        {row.linea_n || <span className="text-slate-400">—</span>}
      </td>

      {/* 4. Código */}
      <td className="border-r border-slate-200 p-1 w-24">
        <input
          type="text"
          value={codigoDraft}
          onChange={(e) => setCodigoDraft(normalizeScannerSearch(e.target.value))}
          onBlur={() => {
            void commitCodigo();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void commitCodigo();
            }
          }}
          placeholder="Sin cód."
          title={
            linkedCodigo
              ? `Código Master: ${linkedCodigo}`
              : 'Ingresa o escanea un código de Master General para vincular descripción'
          }
          aria-label={`Código material fila ${row.id}`}
          className="w-full h-7 px-1.5 font-mono-tabular text-[11px] font-bold text-[#0f2942] bg-white/90 border border-slate-300 rounded-sm focus:outline-none focus:ring-2 focus:ring-cyan-600 focus:bg-white placeholder:text-slate-400 placeholder:font-normal"
        />
      </td>

      {/* 5. Descripción */}
      <td
        className="border-r border-slate-200 px-2 py-1.5 min-w-[160px] leading-snug break-words"
        title={row.descripcion}
      >
        {row.descripcion}
      </td>

      {/* 6. Categoría */}
      <td className="border-r border-slate-200 px-2 py-1.5 text-[11px] text-slate-700 whitespace-nowrap">
        {row.categoria || <span className="text-slate-400">—</span>}
      </td>

      {/* 7. Cant. Retirada */}
      <td
        className={`border-r border-slate-200 p-1 w-24 ${
          exceedsStock ? 'bg-red-100' : ''
        }`}
        title={
          exceedsStock && masterStock
            ? `Excede stock en Master General (Ingresado: ${formatQuantity(
                masterStock.totalIngresado
              )}, Stock resultante: ${formatQuantity(projectedStock ?? 0)})`
            : masterStock
              ? `Stock actual disponible: ${formatQuantity(masterStock.stockActual)}`
              : undefined
        }
      >
        <div className="flex flex-col gap-0.5">
          <input
            type="number"
            step="any"
            min="0"
            aria-label={`Cantidad retirada fila ${row.id}`}
            value={cantDraft}
            onChange={(e) => setCantDraft(e.target.value)}
            onBlur={() => {
              void commitCantRet();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            className={`w-full h-7 px-1.5 text-right font-mono-tabular text-[12px] font-bold rounded-sm focus:outline-none focus:ring-2 ${
              exceedsStock
                ? 'bg-red-50 border border-red-600 text-red-900 focus:ring-red-600'
                : 'bg-white/90 border border-slate-300 focus:ring-cyan-600 focus:bg-white'
            }`}
          />
          {exceedsStock && (
            <span className="inline-flex items-center justify-center gap-0.5 text-[10px] font-bold text-red-800 leading-none py-0.5">
              <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
              Sin stock
            </span>
          )}
        </div>
      </td>

      {/* 8. Unidad */}
      <td className="border-r border-slate-200 px-2 py-1.5 text-center whitespace-nowrap uppercase text-[11px] font-semibold text-slate-700">
        {row.unidad || '—'}
      </td>

      {/* 9. DNI */}
      <td className="border-r border-slate-200 p-1 w-24">
        <input
          type="text"
          maxLength={20}
          placeholder="DNI..."
          aria-label={`DNI trabajador fila ${row.id}`}
          value={dniDraft}
          onChange={(e) => setDniDraft(e.target.value)}
          onBlur={() => {
            void commitDni(Boolean(dniDraft.trim() && !row.nombre));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void commitDni(true);
            }
          }}
          className="w-full h-7 px-1.5 font-mono-tabular text-[11.5px] bg-white/90 border border-slate-300 rounded-sm focus:outline-none focus:ring-2 focus:ring-cyan-600 focus:bg-white placeholder:text-slate-400"
        />
      </td>

      {/* 10. Nombre */}
      <td
        className="border-r border-slate-200 px-2 py-1.5 min-w-[125px] max-w-[195px] font-medium text-slate-900"
        title={row.nombre || ''}
      >
        <div className="flex items-center justify-between gap-1.5">
          <span className="truncate">{row.nombre || <span className="text-slate-400">—</span>}</span>
          {row.firma_recepcion && onViewSignature && (
            <button
              type="button"
              onClick={() => onViewSignature(row)}
              title={`Ver firma digital (${row.firma_timestamp || 'registrada'})`}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold text-[#0f2942] bg-cyan-50 hover:bg-cyan-100 border border-cyan-300 rounded shrink-0 cursor-pointer"
            >
              <PenTool className="w-2.5 h-2.5" />
              Firma
            </button>
          )}
        </div>
      </td>

      {/* 11. Cargo */}
      <td
        className="border-r border-slate-200 px-2 py-1.5 min-w-[100px] max-w-[145px] truncate text-slate-700"
        title={row.cargo || ''}
      >
        {row.cargo || <span className="text-slate-400">—</span>}
      </td>

      {/* 12. Fecha y Hora de Despacho (Fecha editable para regularizaciones; Hora fija solo lectura) */}
      <td className="border-r border-slate-200 px-1.5 py-1 whitespace-nowrap">
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            aria-label={`Fecha de despacho fila ${row.id}`}
            value={fechaDraft}
            onChange={(e) => {
              const val = e.target.value;
              setFechaDraft(val);
              if (/^(19|20)\d{2}-\d{2}-\d{2}$/.test(val)) {
                void commitFecha(val);
              }
            }}
            onBlur={() => {
              if (fechaDraft !== parsedFecha.ymd) {
                void commitFecha(fechaDraft);
              }
            }}
            className="h-7 px-1.5 font-mono-tabular text-[11px] font-medium bg-white/95 border border-slate-300 rounded-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-cyan-600 cursor-pointer"
          />
          <span
            title="Hora exacta registrada (solo lectura)"
            className="font-mono-tabular text-[11px] font-semibold text-slate-700 whitespace-nowrap select-all"
          >
            {parsedFecha.hms || '—'}
          </span>
        </div>
      </td>

      {/* 13. Estado */}
      <td className="border-r border-slate-200 px-1.5 py-1 w-32">
        <div className="flex items-center gap-1">
          <select
            aria-label={`Estado fila ${row.id}`}
            value={row.estado}
            onChange={(e) => {
              void onChangeEstado(row, e.target.value as EstadoMaterial);
            }}
            className="w-full h-7 px-1.5 text-[11px] font-bold bg-white/95 border border-slate-300 rounded-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-cyan-600 cursor-pointer"
          >
            <option value="POR RETIRAR">POR RETIRAR</option>
            <option value="RETIRADO">RETIRADO</option>
          </select>
          {isSaving && (
            <Loader2 className="w-3.5 h-3.5 text-cyan-700 animate-spin shrink-0" />
          )}
        </div>
      </td>

      {/* 14. Tipo de Movimiento */}
      <td className="border-r border-slate-200 px-2 py-1.5 text-[11px] font-semibold text-[#0f2942] whitespace-nowrap">
        {row.tipo_movimiento || (
          <span className="text-slate-400 font-normal">—</span>
        )}
      </td>

      {/* 15. Realizado por */}
      <td
        className={`px-2 py-1.5 text-[11px] font-medium text-slate-800 whitespace-nowrap max-w-[170px] truncate ${
          isAdmin ? 'border-r border-slate-200' : ''
        }`}
        title={row.usuario_registro || ''}
      >
        {row.usuario_registro || (
          <span className="text-slate-400 font-normal">—</span>
        )}
      </td>

      {isAdmin && (
        <td className="px-1.5 py-1 text-center w-12">
          <button
            type="button"
            disabled={isSaving}
            onClick={() => {
              if (onDeleteRow) void onDeleteRow(row);
            }}
            title="Eliminar fila de salida (1 x 1)"
            className={`p-1 rounded transition-colors cursor-pointer disabled:opacity-40 ${
              selectionMode
                ? 'bg-red-600 text-white hover:bg-red-700 shadow-xs'
                : 'text-red-700 hover:bg-red-100'
            }`}
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Trash2 className="w-3.5 h-3.5" />
            )}
          </button>
        </td>
      )}
    </tr>
  );
};

export const MaterialsTable: React.FC<MaterialsTableProps> = ({
  rows,
  totalCount,
  loading,
  isConfigured,
  isAdmin = false,
  selectionMode = false,
  selectedIds = [],
  savingRowIds,
  stockByDesc,
  onUpdateCantRet,
  onLookupDni,
  onChangeEstado,
  onAssignCodigo,
  onUpdateFechaRetiro,
  onDeleteRow,
  onToggleSelectRow,
  onToggleSelectAll,
  onOpenImport,
  onOpenConfig,
  onClearFilters,
  codigoSortDir = 'asc',
  isSortingByCodigo = false,
  onToggleCodigoSort,
  onSortByFechaDesc,
}) => {
  const [signatureModalRow, setSignatureModalRow] = useState<MaterialIsometrico | null>(null);

  const columns = [
    { label: 'Hoja', align: 'text-center', width: 'w-14' },
    { label: 'Línea N°', align: 'text-left', width: 'w-28' },
    { label: 'Código', align: 'text-left', width: 'w-24' },
    { label: 'Descripción', align: 'text-left', width: 'min-w-[160px]' },
    { label: 'Categoría', align: 'text-left', width: 'w-24' },
    { label: 'Cant. Retirada', align: 'text-right', width: 'w-24' },
    { label: 'Unidad', align: 'text-center', width: 'w-16' },
    { label: 'DNI', align: 'text-left', width: 'w-24' },
    { label: 'Nombre', align: 'text-left', width: 'min-w-[125px]' },
    { label: 'Cargo', align: 'text-left', width: 'min-w-[100px]' },
    { label: 'Fecha/Hora Despacho', align: 'text-left', width: 'min-w-[185px]' },
    { label: 'Estado', align: 'text-left', width: 'w-32' },
    { label: 'Tipo de Movimiento', align: 'text-left', width: 'w-40' },
    { label: 'Realizado por', align: 'text-left', width: 'min-w-[140px]' },
    ...(isAdmin ? [{ label: 'Acción', align: 'text-center', width: 'w-12' }] : []),
  ];
  const totalColSpan = columns.length + (isAdmin && selectionMode ? 1 : 0);

  if (!isConfigured) {
    return (
      <div className="bg-white/95 border border-slate-200 rounded-lg shadow-sm px-6 py-14 text-center">
        <Database className="w-9 h-9 text-[#0f2942] mx-auto mb-3" />
        <h2 className="text-lg font-semibold text-slate-900 mb-1">
          Conexión a Supabase requerida
        </h2>
        <p className="text-sm text-slate-600 max-w-lg mx-auto mb-5">
          Configura la URL del proyecto y la Anon Key de Supabase para cargar la tabla{' '}
          <span className="font-mono-tabular font-medium text-slate-800">
            materiales_isometrico
          </span>{' '}
          y el directorio de{' '}
          <span className="font-mono-tabular font-medium text-slate-800">
            trabajadores
          </span>
          .
        </p>
        {isAdmin && (
          <button
            type="button"
            onClick={onOpenConfig}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-cyan-700 hover:bg-cyan-600 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Database className="w-4 h-4" />
            Configurar Supabase
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="w-full bg-white/85 backdrop-blur-[1px] border border-slate-200 rounded-lg shadow-sm overflow-hidden">
      <div className="excel-grid-scroll w-full overflow-x-auto max-h-[calc(100vh-295px)] min-h-[320px]">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-[#0f2942] text-white shadow-xs">
            <tr>
              {isAdmin && selectionMode && (
                <th
                  scope="col"
                  className="border-r border-[#1e4368] px-2 py-2.5 text-center w-9"
                >
                  <input
                    type="checkbox"
                    aria-label="Seleccionar todas las salidas visibles"
                    checked={
                      rows.length > 0 &&
                      rows.every((r) => selectedIds.includes(r.id))
                    }
                    onChange={onToggleSelectAll}
                    className="rounded border-slate-300 cursor-pointer"
                  />
                </th>
              )}
              {columns.map((col) => (
                <th
                  key={col.label}
                  scope="col"
                  className={`border-r border-[#1e4368] last:border-r-0 px-2 py-2.5 text-[11px] font-semibold tracking-wide leading-tight whitespace-nowrap ${col.align} ${col.width}`}
                >
                  {col.label === 'Código' && onToggleCodigoSort ? (
                    <button
                      type="button"
                      onClick={onToggleCodigoSort}
                      title={
                        !isSortingByCodigo
                          ? 'Clic para ordenar por Código ascendente.'
                          : codigoSortDir === 'asc'
                            ? 'Ordenado por Código ascendente. Clic para descendente.'
                            : 'Ordenado por Código descendente. Clic para ascendente.'
                      }
                      aria-label="Alternar orden de columna Código"
                      className="inline-flex items-center gap-1 hover:text-cyan-200 transition-colors cursor-pointer"
                    >
                      <span>{col.label}</span>
                      {isSortingByCodigo &&
                        (codigoSortDir === 'asc' ? (
                          <ArrowUp className="w-3.5 h-3.5 text-cyan-300" />
                        ) : (
                          <ArrowDown className="w-3.5 h-3.5 text-cyan-300" />
                        ))}
                    </button>
                  ) : col.label === 'Fecha/Hora Despacho' && onSortByFechaDesc ? (
                    <button
                      type="button"
                      onClick={onSortByFechaDesc}
                      title="Ordenar por fecha y hora de despacho (más reciente primero)."
                      aria-label="Ordenar por fecha y hora de despacho descendente"
                      className="inline-flex items-center gap-1 hover:text-cyan-200 transition-colors cursor-pointer"
                    >
                      <span>{col.label}</span>
                      {!isSortingByCodigo && (
                        <ArrowDown className="w-3.5 h-3.5 text-cyan-300" />
                      )}
                    </button>
                  ) : (
                    col.label
                  )}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {loading ? (
              Array.from({ length: 8 }).map((_, idx) => (
                <tr key={idx} className="border-b border-slate-200 bg-white">
                  {Array.from({ length: totalColSpan }).map((__, cIdx) => (
                    <td key={cIdx} className="border-r border-slate-200 px-2 py-2.5">
                      <div className="h-4 bg-slate-200/80 rounded animate-pulse w-full min-w-[36px]" />
                    </td>
                  ))}
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={totalColSpan} className="px-6 py-14 text-center bg-white/90">
                  {totalCount === 0 ? (
                    <div className="max-w-md mx-auto">
                      <FileSpreadsheet className="w-9 h-9 text-slate-400 mx-auto mb-3" />
                      <h3 className="text-base font-semibold text-slate-900 mb-1">
                        Sin materiales en inventario isométrico
                      </h3>
                      <p className="text-sm text-slate-600 mb-4">
                        Registra despachos desde el carrito superior o pega filas desde Excel.
                      </p>
                      <button
                        type="button"
                        onClick={onOpenImport}
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-cyan-700 hover:bg-cyan-600 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-4 h-4" />
                        Ingreso de Materiales (Excel / Pegar)
                      </button>
                    </div>
                  ) : (
                    <div className="max-w-md mx-auto">
                      <FilterX className="w-8 h-8 text-slate-400 mx-auto mb-2.5" />
                      <h3 className="text-base font-semibold text-slate-900 mb-1">
                        Ningún registro coincide con los filtros
                      </h3>
                      <p className="text-sm text-slate-600 mb-4">
                        Ajusta la búsqueda por Código, Línea N°, Descripción, DNI o Estado.
                      </p>
                      <button
                        type="button"
                        onClick={onClearFilters}
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Limpiar Filtros
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <MaterialRowItem
                  key={row.id}
                  row={row}
                  isSaving={Boolean(savingRowIds[row.id])}
                  isAdmin={isAdmin}
                  selectionMode={selectionMode}
                  isChecked={selectedIds.includes(row.id)}
                  masterStock={stockByDesc.get(normalizeMaterialText(row.descripcion))}
                  onUpdateCantRet={onUpdateCantRet}
                  onLookupDni={onLookupDni}
                  onChangeEstado={onChangeEstado}
                  onAssignCodigo={onAssignCodigo}
                  onUpdateFechaRetiro={onUpdateFechaRetiro}
                  onDeleteRow={onDeleteRow}
                  onToggleSelect={onToggleSelectRow}
                  onViewSignature={setSignatureModalRow}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      {signatureModalRow?.firma_recepcion && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="view-signature-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="bg-[#0f2942] text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PenTool className="w-4 h-4 text-cyan-300" />
                <h3 id="view-signature-modal-title" className="text-sm font-bold">
                  Firma de Recepción Registrada
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSignatureModalRow(null)}
                aria-label="Cerrar vista de firma"
                className="p-1 text-white/80 hover:text-white rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="text-xs text-slate-700 space-y-0.5 bg-slate-50 border border-slate-200 rounded p-2.5">
                <div>
                  Trabajador:{' '}
                  <strong className="text-[#0f2942]">{signatureModalRow.nombre || '—'}</strong>{' '}
                  {signatureModalRow.dni ? `(DNI ${signatureModalRow.dni})` : ''}
                </div>
                <div>
                  Material:{' '}
                  <span className="font-medium">{signatureModalRow.descripcion}</span>
                </div>
                {signatureModalRow.firma_timestamp && (
                  <div className="font-mono-tabular text-[11px] text-slate-600">
                    Timestamp firma: {signatureModalRow.firma_timestamp}
                  </div>
                )}
              </div>

              <div className="border border-slate-300 rounded bg-white p-2 flex justify-center">
                <img
                  src={signatureModalRow.firma_recepcion}
                  alt={`Firma de ${signatureModalRow.nombre || 'recepción'}`}
                  className="max-h-48 w-auto object-contain"
                />
              </div>
            </div>

            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setSignatureModalRow(null)}
                className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
