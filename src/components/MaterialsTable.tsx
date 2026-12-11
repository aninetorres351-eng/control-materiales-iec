import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Database,
  FileSpreadsheet,
  FilterX,
  Loader2,
  Trash2,
} from 'lucide-react';
import type {
  EstadoMaterial,
  MasterStockItem,
  MaterialIsometrico,
} from '../types/database';
import {
  computeRestaSalir,
  formatQuantity,
  normalizeScannerSearch,
  parseNumericInput,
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
  onDeleteRow?: (row: MaterialIsometrico) => Promise<void>;
  onToggleSelectRow?: (id: number) => void;
  onToggleSelectAll?: () => void;
  onOpenImport: () => void;
  onOpenConfig: () => void;
  onClearFilters: () => void;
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
  onDeleteRow?: (row: MaterialIsometrico) => Promise<void>;
  onToggleSelect?: (id: number) => void;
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
  onDeleteRow,
  onToggleSelect,
}) => {
  const linkedCodigo = masterStock?.codigo ?? '';
  const [codigoDraft, setCodigoDraft] = useState<string>(linkedCodigo);
  const [cantDraft, setCantDraft] = useState<string>(formatQuantity(row.cant_ret));
  const [dniDraft, setDniDraft] = useState<string>(row.dni ?? '');

  useEffect(() => {
    setCodigoDraft(linkedCodigo);
  }, [linkedCodigo]);

  useEffect(() => {
    setCantDraft(formatQuantity(row.cant_ret));
  }, [row.cant_ret]);

  useEffect(() => {
    setDniDraft(row.dni ?? '');
  }, [row.dni]);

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
  const restaSalir = computeRestaSalir(row.cantidad_soli, liveCantRet);
  const highlightResta = restaSalir > 0;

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

  const rowBgClass = row.estado === 'RETIRADO' ? 'bg-sky-100' : 'bg-green-100';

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
        isChecked ? 'bg-red-50' : rowBgClass
      } border-b border-slate-300 text-[12px] text-slate-900 transition-colors duration-150 hover:brightness-[0.98]`}
    >
      {isAdmin && selectionMode && (
        <td className="border-r border-slate-300 px-2 py-1.5 text-center w-10">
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
      <td className="border-r border-slate-300 px-2 py-1.5 text-center font-mono-tabular whitespace-nowrap">
        {row.hoja}
      </td>
      {/* 2. Linea N */}
      <td className="border-r border-slate-300 px-2 py-1.5 font-mono-tabular font-medium whitespace-nowrap">
        {row.linea_n}
      </td>
      {/* 3. Item (Marl) */}
      <td className="border-r border-slate-300 px-2 py-1.5 text-center font-mono-tabular whitespace-nowrap">
        {row.item_marl}
      </td>
      {/* 4. Diametro (Size) */}
      <td className="border-r border-slate-300 px-2 py-1.5 text-center font-mono-tabular whitespace-nowrap">
        {row.diametro_size}
      </td>
      {/* CODIGO (Master General) */}
      <td className="border-r border-slate-300 p-0.5 w-[112px]">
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
          placeholder="Sin código"
          title={
            linkedCodigo
              ? `Código Master: ${linkedCodigo}`
              : 'Ingresa o escanea un código de Master General para vincular descripción'
          }
          aria-label={`Código material fila ${row.id}`}
          className="w-full h-7 px-1.5 font-mono-tabular text-[11px] font-bold text-[#1e3a5f] bg-white/85 border border-slate-300 rounded-sm focus:outline-none focus:ring-2 focus:ring-[#1e3a5f] focus:bg-white placeholder:text-slate-400 placeholder:font-normal"
        />
      </td>
      {/* 5. Descripcion */}
      <td
        className="border-r border-slate-300 px-2.5 py-1.5 min-w-[230px] max-w-[340px] leading-snug"
        title={row.descripcion}
      >
        {row.descripcion}
      </td>
      {/* 6. Categoria */}
      <td className="border-r border-slate-300 px-2 py-1.5 whitespace-nowrap text-slate-800">
        {row.categoria}
      </td>
      {/* 7. Cantidad SOLI */}
      <td className="border-r border-slate-300 px-2 py-1.5 text-right font-mono-tabular font-medium whitespace-nowrap">
        {formatQuantity(row.cantidad_soli)}
      </td>
      {/* 8. Unidad */}
      <td className="border-r border-slate-300 px-2 py-1.5 text-center whitespace-nowrap uppercase text-[11px] font-medium text-slate-700">
        {row.unidad}
      </td>
      {/* 9. CANT.RET. */}
      <td
        className={`border-r border-slate-300 p-0.5 w-[98px] ${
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
            className={`w-full h-7 px-1.5 text-right font-mono-tabular text-[12px] font-semibold rounded-sm focus:outline-none focus:ring-2 ${
              exceedsStock
                ? 'bg-red-50 border border-red-600 text-red-900 focus:ring-red-600'
                : 'bg-white/85 border border-slate-300 focus:ring-[#1e3a5f] focus:bg-white'
            }`}
          />
          {exceedsStock && (
            <span className="inline-flex items-center justify-center gap-0.5 text-[10px] font-bold text-red-800 leading-none py-0.5">
              <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
              Excede stock
            </span>
          )}
        </div>
      </td>
      {/* 10. RESTA SALIR */}
      <td
        className={`border-r border-slate-300 px-2 py-1.5 text-right font-mono-tabular font-semibold whitespace-nowrap ${
          highlightResta ? 'bg-yellow-100 text-amber-950' : 'text-slate-800'
        }`}
      >
        {formatQuantity(restaSalir)}
      </td>
      {/* 11. DNI */}
      <td className="border-r border-slate-300 p-0.5 w-[108px]">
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
          className="w-full h-7 px-1.5 font-mono-tabular text-[12px] bg-white/85 border border-slate-300 rounded-sm focus:outline-none focus:ring-2 focus:ring-[#1e3a5f] focus:bg-white placeholder:text-slate-400"
        />
      </td>
      {/* 12. NOMBRE */}
      <td
        className="border-r border-slate-300 px-2 py-1.5 min-w-[165px] max-w-[220px] truncate font-medium text-slate-900"
        title={row.nombre || ''}
      >
        {row.nombre || <span className="text-slate-400">—</span>}
      </td>
      {/* 13. CARGO */}
      <td
        className="border-r border-slate-300 px-2 py-1.5 min-w-[125px] max-w-[175px] truncate text-slate-800"
        title={row.cargo || ''}
      >
        {row.cargo || <span className="text-slate-400">—</span>}
      </td>
      {/* 14. FECHA DE RETIRO */}
      <td className="border-r border-slate-300 px-2 py-1.5 font-mono-tabular text-[11px] whitespace-nowrap text-slate-800">
        {row.fecha_retiro || <span className="text-slate-400">—</span>}
      </td>
      {/* 15. ESTADO */}
      <td className={`px-1 py-0.5 w-[132px] ${isAdmin ? 'border-r border-slate-300' : ''}`}>
        <div className="flex items-center gap-1">
          <select
            aria-label={`Estado fila ${row.id}`}
            value={row.estado}
            onChange={(e) => {
              void onChangeEstado(row, e.target.value as EstadoMaterial);
            }}
            className="w-full h-7 px-1.5 text-[11px] font-semibold bg-white/90 border border-slate-300 rounded-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f] cursor-pointer"
          >
            <option value="POR RETIRAR">POR RETIRAR</option>
            <option value="RETIRADO">RETIRADO</option>
          </select>
          {isSaving && (
            <Loader2 className="w-3.5 h-3.5 text-[#1e3a5f] animate-spin shrink-0" />
          )}
        </div>
      </td>
      {isAdmin && (
        <td className="px-1.5 py-1 text-center w-14">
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
  onDeleteRow,
  onToggleSelectRow,
  onToggleSelectAll,
  onOpenImport,
  onOpenConfig,
  onClearFilters,
}) => {
  const columns = [
    { label: 'Hoja', align: 'text-center' },
    { label: 'Linea N', align: 'text-left' },
    { label: 'Item (Marl)', align: 'text-center' },
    { label: 'Diametro (Size)', align: 'text-center' },
    { label: 'CODIGO', align: 'text-left' },
    { label: 'Descripcion', align: 'text-left' },
    { label: 'Categoria', align: 'text-left' },
    { label: 'Cantidad SOLI', align: 'text-right' },
    { label: 'Unidad', align: 'text-center' },
    { label: 'CANT.RET.', align: 'text-right' },
    { label: 'RESTA SALIR', align: 'text-right' },
    { label: 'DNI', align: 'text-left' },
    { label: 'NOMBRE', align: 'text-left' },
    { label: 'CARGO', align: 'text-left' },
    { label: 'FECHA DE RETIRO', align: 'text-left' },
    { label: 'ESTADO', align: 'text-left' },
    ...(isAdmin ? [{ label: 'Acción', align: 'text-center' }] : []),
  ];
  const totalColSpan = columns.length + (isAdmin && selectionMode ? 1 : 0);

  if (!isConfigured) {
    return (
      <div className="bg-white border border-slate-300 rounded-md px-6 py-14 text-center">
        <Database className="w-9 h-9 text-[#1e3a5f] mx-auto mb-3" />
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
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Database className="w-4 h-4" />
            Configurar Supabase
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-300 rounded-md overflow-hidden">
      <div className="excel-grid-scroll overflow-x-auto max-h-[calc(100vh-295px)] min-h-[340px]">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-[#1e3a5f] text-white shadow-xs">
            <tr>
              {isAdmin && selectionMode && (
                <th
                  scope="col"
                  className="border-r border-[#2d4f7c] px-2 py-2.5 text-center w-10"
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
                  className={`border-r border-[#2d4f7c] last:border-r-0 px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap ${col.align}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {loading ? (
              Array.from({ length: 8 }).map((_, idx) => (
                <tr key={idx} className="border-b border-slate-200 bg-white">
                  {Array.from({ length: totalColSpan }).map((__, cIdx) => (
                    <td key={cIdx} className="border-r border-slate-200 px-2.5 py-2.5">
                      <div className="h-4 bg-slate-200/80 rounded animate-pulse w-full min-w-[44px]" />
                    </td>
                  ))}
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={totalColSpan} className="px-6 py-14 text-center bg-white">
                  {totalCount === 0 ? (
                    <div className="max-w-md mx-auto">
                      <FileSpreadsheet className="w-9 h-9 text-slate-400 mx-auto mb-3" />
                      <h3 className="text-base font-semibold text-slate-900 mb-1">
                        Sin materiales en inventario isométrico
                      </h3>
                      <p className="text-sm text-slate-600 mb-4">
                        {isAdmin
                          ? 'Pega las filas directamente desde Excel para cargar materiales en materiales_isometrico.'
                          : 'Aún no hay materiales cargados. Solicita al Administrador importar el listado.'}
                      </p>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={onOpenImport}
                          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <FileSpreadsheet className="w-4 h-4" />
                          Importar Materiales (Pegar desde Excel)
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="max-w-md mx-auto">
                      <FilterX className="w-8 h-8 text-slate-400 mx-auto mb-2.5" />
                      <h3 className="text-base font-semibold text-slate-900 mb-1">
                        Ningún registro coincide con los filtros
                      </h3>
                      <p className="text-sm text-slate-600 mb-4">
                        Ajusta la búsqueda por Linea N, Descripcion, DNI o Estado.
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
                  onDeleteRow={onDeleteRow}
                  onToggleSelect={onToggleSelectRow}
                />
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
