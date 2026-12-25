import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FileDown,
  FileText,
  Loader2,
  RefreshCw,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../lib/supabaseClient';
import {
  getProjectMeta,
  PROJECTS,
  type AuthSessionProfile,
  type ProjectCode,
} from '../types/database';
import { isSchemaMissingError, resolveUserDisplayName } from '../utils/auditLogger';
import {
  compareByCodigoNatural,
  formatQuantity,
  type CodigoSortDirection,
} from '../utils/formatters';
import {
  formatKardexFecha,
  generateKardexPdf,
  type KardexMovementRow,
  type KardexWorkerInfo,
} from '../utils/kardexPdf';
import { normalizeMaterialText } from '../utils/stockCalculator';

interface KardexPersonalModalProps {
  isOpen: boolean;
  isConfigured: boolean;
  currentUser: AuthSessionProfile | null;
  initialProject?: 'TODOS' | ProjectCode;
  initialDni?: string;
  onClose: () => void;
}

interface StoredKardexMovement extends KardexMovementRow {
  dni: string;
}

interface WorkerDirectoryItem extends KardexWorkerInfo {
  movementCount: number;
}

type ProjectFilter = 'TODOS' | ProjectCode;

interface RawMaterialRow {
  id: number;
  proyecto?: string;
  hoja?: string;
  linea_n?: string;
  descripcion?: string;
  unidad?: string;
  cant_ret?: number;
  dni?: string;
  nombre?: string;
  cargo?: string;
  fecha_retiro?: string;
  estado?: string;
  firma_recepcion?: string;
  firma_timestamp?: string;
}

interface RawIngresoCodeRow {
  proyecto?: string;
  codigo?: string;
  descripcion?: string;
}

async function fetchAllPaginated<T>(
  queryBuilder: (from: number, to: number) => PromiseLike<{
    data: unknown[] | null;
    error: { code?: string; message?: string } | null;
  }>
): Promise<{ rows: T[]; error: { code?: string; message?: string } | null }> {
  const pageSize = 1000;
  let from = 0;
  const collected: T[] = [];

  for (;;) {
    const { data, error } = await queryBuilder(from, from + pageSize - 1);
    if (error) {
      return { rows: collected, error };
    }
    const batch = (data ?? []) as T[];
    collected.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }

  return { rows: collected, error: null };
}

function normalizeProjectCode(raw?: string): ProjectCode {
  if (raw === 'ELECTRICO' || raw === 'F&G' || raw === 'IEC') return raw;
  return 'IEC';
}

export const KardexPersonalModal: React.FC<KardexPersonalModalProps> = ({
  isOpen,
  isConfigured,
  currentUser,
  initialProject = 'TODOS',
  initialDni = '',
  onClose,
}) => {
  const searchContainerRef = useRef<HTMLDivElement | null>(null);

  const [loading, setLoading] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [workersMap, setWorkersMap] = useState<Map<string, KardexWorkerInfo>>(new Map());
  const [allMovements, setAllMovements] = useState<StoredKardexMovement[]>([]);

  const [searchInput, setSearchInput] = useState('');
  const [selectedDni, setSelectedDni] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [projectFilter, setProjectFilter] = useState<ProjectFilter>(initialProject);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [codigoSortDir, setCodigoSortDir] = useState<CodigoSortDirection>('asc');

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const loadKardexDataset = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !isConfigured) {
      setWorkersMap(new Map());
      setAllMovements([]);
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      const [workersRes, ingresosRes] = await Promise.all([
        fetchAllPaginated<{ dni?: string; nombre?: string; cargo?: string }>((from, to) =>
          supabase
            .from('trabajadores')
            .select('dni, nombre, cargo')
            .order('nombre', { ascending: true })
            .range(from, to)
        ),
        fetchAllPaginated<RawIngresoCodeRow>((from, to) =>
          supabase
            .from('ingresos_almacen')
            .select('proyecto, codigo, descripcion')
            .range(from, to)
        ),
      ]);

      // Fetch materiales_isometrico across ALL 3 projects with graceful fallback for older schemas
      let matRes = await fetchAllPaginated<RawMaterialRow>((from, to) =>
        supabase
          .from('materiales_isometrico')
          .select(
            'id, proyecto, hoja, linea_n, descripcion, unidad, cant_ret, dni, nombre, cargo, fecha_retiro, estado, firma_recepcion, firma_timestamp'
          )
          .neq('dni', '')
          .range(from, to)
      );

      if (matRes.error && isSchemaMissingError(matRes.error)) {
        const msg = (matRes.error.message ?? '').toLowerCase();
        if (msg.includes('firma_')) {
          matRes = await fetchAllPaginated<RawMaterialRow>((from, to) =>
            supabase
              .from('materiales_isometrico')
              .select(
                'id, proyecto, hoja, linea_n, descripcion, unidad, cant_ret, dni, nombre, cargo, fecha_retiro, estado'
              )
              .neq('dni', '')
              .range(from, to)
          );
        }
        if (matRes.error && isSchemaMissingError(matRes.error)) {
          matRes = await fetchAllPaginated<RawMaterialRow>((from, to) =>
            supabase
              .from('materiales_isometrico')
              .select(
                'id, hoja, linea_n, descripcion, unidad, cant_ret, dni, nombre, cargo, fecha_retiro, estado'
              )
              .neq('dni', '')
              .range(from, to)
          );
        }
      }

      if (matRes.error) {
        setErrorMsg(`Error al consultar despachos: ${matRes.error.message}`);
        setLoading(false);
        return;
      }

      // Build material code lookup map (project+desc first, then desc fallback)
      let ingRows = ingresosRes.rows;
      if (ingresosRes.error && isSchemaMissingError(ingresosRes.error)) {
        const retryIng = await fetchAllPaginated<RawIngresoCodeRow>((from, to) =>
          supabase
            .from('ingresos_almacen')
            .select('codigo, descripcion')
            .range(from, to)
        );
        ingRows = retryIng.rows;
      }

      const codeByProjectDesc = new Map<string, string>();
      const codeByDesc = new Map<string, string>();
      for (const ing of ingRows) {
        const code = (ing.codigo ?? '').trim();
        const normDesc = normalizeMaterialText(ing.descripcion ?? '');
        if (!code || !normDesc) continue;
        const proj = normalizeProjectCode(ing.proyecto);
        if (!codeByProjectDesc.has(`${proj}::${normDesc}`)) {
          codeByProjectDesc.set(`${proj}::${normDesc}`, code);
        }
        if (!codeByDesc.has(normDesc)) {
          codeByDesc.set(normDesc, code);
        }
      }

      // Merge worker directory from trabajadores + historical dispatches
      const dirMap = new Map<string, KardexWorkerInfo>();
      for (const w of workersRes.rows) {
        const dni = (w.dni ?? '').trim();
        if (!dni) continue;
        dirMap.set(dni, {
          dni,
          nombre: (w.nombre ?? '').trim().toUpperCase(),
          cargo: (w.cargo ?? '').trim().toUpperCase(),
        });
      }

      const movements: StoredKardexMovement[] = [];
      for (const row of matRes.rows) {
        const dni = (row.dni ?? '').trim();
        if (!dni) continue;
        const proj = normalizeProjectCode(row.proyecto);
        const normDesc = normalizeMaterialText(row.descripcion ?? '');
        const codigo =
          codeByProjectDesc.get(`${proj}::${normDesc}`) ?? codeByDesc.get(normDesc) ?? '';
        const { display, ymd } = formatKardexFecha(row.fecha_retiro ?? '');

        if (!dirMap.has(dni)) {
          dirMap.set(dni, {
            dni,
            nombre: (row.nombre ?? '').trim().toUpperCase() || `TRABAJADOR ${dni}`,
            cargo: (row.cargo ?? '').trim().toUpperCase(),
          });
        } else {
          const existing = dirMap.get(dni)!;
          if (!existing.nombre && row.nombre) {
            existing.nombre = row.nombre.trim().toUpperCase();
          }
          if (!existing.cargo && row.cargo) {
            existing.cargo = row.cargo.trim().toUpperCase();
          }
        }

        movements.push({
          id: Number(row.id) || 0,
          dni,
          proyecto: proj,
          fechaRaw: row.fecha_retiro ?? '',
          fechaDisplay: display,
          ymd,
          linea_n: (row.linea_n ?? '').trim(),
          hoja: (row.hoja ?? '').trim(),
          codigo,
          descripcion: (row.descripcion ?? '').trim(),
          unidad: (row.unidad ?? '').trim(),
          cantidad: Number(row.cant_ret) || 0,
          estado: (row.estado ?? '').trim(),
          firma_recepcion: (row.firma_recepcion ?? '').trim(),
          firma_timestamp: (row.firma_timestamp ?? '').trim(),
        });
      }

      // Chronological order (oldest -> newest)
      movements.sort((a, b) => {
        const keyA = a.ymd || '9999-99-99';
        const keyB = b.ymd || '9999-99-99';
        if (keyA !== keyB) return keyA.localeCompare(keyB);
        const rawCmp = a.fechaRaw.localeCompare(b.fechaRaw);
        if (rawCmp !== 0) return rawCmp;
        return a.id - b.id;
      });

      setWorkersMap(dirMap);
      setAllMovements(movements);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Error inesperado al cargar Kardex: ${err.message}`
          : 'Error inesperado al cargar los datos de Kardex.'
      );
    } finally {
      setLoading(false);
    }
  }, [isConfigured]);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      setSuccessMsg(null);
      setProjectFilter(initialProject);
      const cleanDni = initialDni.trim();
      setSearchInput(cleanDni);
      setSelectedDni(cleanDni);
      setDateFrom('');
      setDateTo('');
      setShowSuggestions(false);
      void loadKardexDataset();
    }
  }, [isOpen, initialProject, initialDni, loadKardexDataset]);

  const workerDirectory = useMemo<WorkerDirectoryItem[]>(() => {
    const counts = new Map<string, number>();
    for (const m of allMovements) {
      if (projectFilter !== 'TODOS' && m.proyecto !== projectFilter) continue;
      if (dateFrom && m.ymd && m.ymd < dateFrom) continue;
      if (dateTo && m.ymd && m.ymd > dateTo) continue;
      counts.set(m.dni, (counts.get(m.dni) ?? 0) + 1);
    }

    return Array.from(workersMap.values())
      .map((w) => ({
        ...w,
        movementCount: counts.get(w.dni) ?? 0,
      }))
      .sort((a, b) => {
        if (b.movementCount !== a.movementCount) return b.movementCount - a.movementCount;
        return a.nombre.localeCompare(b.nombre);
      });
  }, [workersMap, allMovements, projectFilter, dateFrom, dateTo]);

  const filteredSuggestions = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    if (!q) return workerDirectory.slice(0, 15);
    return workerDirectory
      .filter(
        (w) =>
          w.dni.toLowerCase().includes(q) ||
          w.nombre.toLowerCase().includes(q) ||
          w.cargo.toLowerCase().includes(q)
      )
      .slice(0, 15);
  }, [workerDirectory, searchInput]);

  // Allow direct typing of exact DNI even without clicking dropdown
  const activeWorker = useMemo<KardexWorkerInfo | null>(() => {
    const directDni = selectedDni.trim();
    if (directDni && workersMap.has(directDni)) {
      return workersMap.get(directDni)!;
    }
    const typedDni = searchInput.trim();
    if (typedDni && workersMap.has(typedDni)) {
      return workersMap.get(typedDni)!;
    }
    return null;
  }, [selectedDni, searchInput, workersMap]);

  const filteredMovements = useMemo<StoredKardexMovement[]>(() => {
    if (!activeWorker) return [];
    return allMovements
      .filter((row) => {
        if (row.dni !== activeWorker.dni) return false;
        if (projectFilter !== 'TODOS' && row.proyecto !== projectFilter) return false;
        if (dateFrom && (!row.ymd || row.ymd < dateFrom)) return false;
        if (dateTo && (!row.ymd || row.ymd > dateTo)) return false;
        return true;
      })
      .sort((a, b) => {
        const cmp = compareByCodigoNatural(a.codigo, b.codigo, codigoSortDir);
        if (cmp !== 0) return cmp;
        const keyA = a.ymd || '9999-99-99';
        const keyB = b.ymd || '9999-99-99';
        if (keyA !== keyB) return keyA.localeCompare(keyB);
        return a.id - b.id;
      });
  }, [activeWorker, allMovements, projectFilter, dateFrom, dateTo, codigoSortDir]);

  const summary = useMemo(() => {
    const totalQty =
      Math.round(
        filteredMovements.reduce((acc, r) => acc + (Number(r.cantidad) || 0), 0) * 1000
      ) / 1000;
    const signedCount = filteredMovements.filter((r) =>
      Boolean(r.firma_recepcion || r.firma_timestamp)
    ).length;
    const distinctProjects = Array.from(
      new Set(filteredMovements.map((r) => getProjectMeta(r.proyecto).label))
    );
    return {
      count: filteredMovements.length,
      totalQty,
      signedCount,
      distinctProjects,
    };
  }, [filteredMovements]);

  if (!isOpen) return null;

  const projectFilterLabel =
    projectFilter === 'TODOS'
      ? 'Todos (IEC, IEC - E&I, F&G - E&I)'
      : getProjectMeta(projectFilter).label;

  const handleSelectWorker = (worker: WorkerDirectoryItem) => {
    setSelectedDni(worker.dni);
    setSearchInput(`${worker.dni} - ${worker.nombre}`);
    setShowSuggestions(false);
    setSuccessMsg(null);
    setErrorMsg(null);
  };

  const handleExportPdf = async () => {
    if (!activeWorker) return;
    setExportingPdf(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const filename = await generateKardexPdf({
        worker: activeWorker,
        rows: filteredMovements,
        projectFilterLabel,
        dateFrom,
        dateTo,
        issuedBy: resolveUserDisplayName(currentUser),
      });
      setSuccessMsg(`PDF generado y descargado: ${filename}`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `No se pudo generar el PDF: ${err.message}`
          : 'Error inesperado al generar el Kardex en PDF.'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kardex-modal-title"
    >
      <div className="bg-white border border-slate-300 rounded-md w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#0f2942] text-white border-b border-cyan-500/40">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-cyan-300 shrink-0" />
            <div className="min-w-0">
              <h2 id="kardex-modal-title" className="text-base font-semibold leading-tight">
                Kardex por Personal — Entrega de Materiales
              </h2>
              <p className="text-[11px] text-cyan-200/90 truncate">
                Consulta cronológica multi-proyecto y exportación a PDF A4 listo para firma
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || !isConfigured}
              onClick={() => {
                void loadKardexDataset();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-cyan-100 hover:bg-[#173f63] border border-cyan-500/35 rounded transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar Kardex por Personal"
              className="p-1 text-white/80 hover:text-white rounded transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {/* Filter Bar */}
          <section className="p-3.5 bg-slate-50 border border-slate-200 rounded-md grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            {/* Worker Search with Autocomplete */}
            <div ref={searchContainerRef} className="md:col-span-5 relative">
              <label
                htmlFor="kardex-worker-search"
                className="block text-[11px] font-bold text-slate-700 mb-1"
              >
                Trabajador (DNI o Nombre)
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="kardex-worker-search"
                  type="text"
                  autoComplete="off"
                  value={searchInput}
                  onFocus={() => setShowSuggestions(true)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchInput(val);
                    setShowSuggestions(true);
                    const trimmed = val.trim();
                    if (workersMap.has(trimmed)) {
                      setSelectedDni(trimmed);
                    } else if (!trimmed) {
                      setSelectedDni('');
                    } else if (
                      selectedDni &&
                      !val.startsWith(selectedDni)
                    ) {
                      setSelectedDni('');
                    }
                  }}
                  placeholder="Escribe DNI o nombre del trabajador..."
                  className="w-full pl-8 pr-8 py-1.5 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
                />
                {(searchInput || selectedDni) && (
                  <button
                    type="button"
                    aria-label="Limpiar búsqueda"
                    onClick={() => {
                      setSearchInput('');
                      setSelectedDni('');
                      setShowSuggestions(true);
                    }}
                    className="p-0.5 text-slate-400 hover:text-slate-700 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {showSuggestions && (
                <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-300 rounded-md shadow-lg max-h-64 overflow-y-auto divide-y divide-slate-100">
                  {filteredSuggestions.length === 0 ? (
                    <div className="px-3 py-3 text-xs text-slate-500 text-center">
                      No se encontraron trabajadores con ese criterio.
                    </div>
                  ) : (
                    filteredSuggestions.map((w) => (
                      <button
                        key={w.dni}
                        type="button"
                        onClick={() => handleSelectWorker(w)}
                        className="w-full px-3 py-2 text-left hover:bg-cyan-50 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            <span className="font-mono-tabular text-[#0f2942] mr-1.5">
                              {w.dni}
                            </span>
                            {w.nombre}
                          </div>
                          {w.cargo && (
                            <div className="text-[10px] text-slate-500 truncate">
                              {w.cargo}
                            </div>
                          )}
                        </div>
                        <span
                          className={`text-[10px] font-mono-tabular font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                            w.movementCount > 0
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {w.movementCount} ítem{w.movementCount === 1 ? '' : 's'}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Project Filter */}
            <div className="md:col-span-3">
              <label
                htmlFor="kardex-project-filter"
                className="block text-[11px] font-bold text-slate-700 mb-1"
              >
                Proyecto
              </label>
              <select
                id="kardex-project-filter"
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value as ProjectFilter)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
              >
                <option value="TODOS">Todos (IEC, IEC - E&amp;I, F&amp;G - E&amp;I)</option>
                {PROJECTS.map((proj) => (
                  <option key={proj.code} value={proj.code}>
                    {proj.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Date From */}
            <div className="md:col-span-2">
              <label
                htmlFor="kardex-date-from"
                className="block text-[11px] font-bold text-slate-700 mb-1"
              >
                Desde
              </label>
              <input
                id="kardex-date-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
              />
            </div>

            {/* Date To */}
            <div className="md:col-span-2">
              <label
                htmlFor="kardex-date-to"
                className="block text-[11px] font-bold text-slate-700 mb-1"
              >
                Hasta
              </label>
              <input
                id="kardex-date-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
              />
            </div>
          </section>

          {/* Messages */}
          {errorMsg && (
            <div
              role="alert"
              className="px-3.5 py-2 text-xs bg-red-50 border border-red-300 text-red-900 rounded-md flex items-center justify-between gap-2"
            >
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {successMsg && (
            <div className="px-3.5 py-2 text-xs bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-md flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                {successMsg}
              </span>
              <button
                type="button"
                onClick={() => setSuccessMsg(null)}
                className="cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Loading State */}
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#0f2942]" />
              Consultando base de trabajadores y despachos de los 3 proyectos...
            </div>
          ) : !activeWorker ? (
            <div className="py-12 px-4 text-center border border-dashed border-slate-300 rounded-md bg-slate-50/60">
              <UserCheck className="w-9 h-9 text-slate-400 mx-auto mb-2.5" />
              <h3 className="text-sm font-semibold text-slate-900">
                Selecciona o busca un trabajador por DNI o nombre
              </h3>
              <p className="text-xs text-slate-600 mt-1 max-w-md mx-auto">
                Verás la ficha completa y todos los materiales retirados cronológicamente
                para exportar su Kardex individual en formato PDF A4.
              </p>
              <div className="mt-4 text-[11px] font-mono-tabular text-slate-500">
                {workersMap.size} trabajadores disponibles · {allMovements.length} despachos
                registrados
              </div>
            </div>
          ) : (
            <>
              {/* Worker Summary Card */}
              <section className="border border-slate-300 rounded-md overflow-hidden bg-white shadow-2xs">
                <div className="px-4 py-2 bg-[#1e3a5f] text-white flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold tracking-wide uppercase">
                    Ficha del Trabajador
                  </div>
                  <div className="text-[11px] font-mono-tabular text-cyan-200">
                    {summary.distinctProjects.length > 0
                      ? `Proyectos: ${summary.distinctProjects.join(', ')}`
                      : `Filtro: ${projectFilterLabel}`}
                  </div>
                </div>
                <div className="p-4 grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
                  <div className="sm:col-span-2">
                    <div className="text-[10px] font-bold uppercase text-slate-500">DNI</div>
                    <div className="font-mono-tabular font-bold text-sm text-[#0f2942] mt-0.5">
                      {activeWorker.dni}
                    </div>
                  </div>
                  <div className="sm:col-span-5">
                    <div className="text-[10px] font-bold uppercase text-slate-500">
                      Nombres y Apellidos
                    </div>
                    <div className="font-bold text-sm text-slate-900 mt-0.5">
                      {activeWorker.nombre}
                    </div>
                  </div>
                  <div className="sm:col-span-3">
                    <div className="text-[10px] font-bold uppercase text-slate-500">
                      Cargo / Área
                    </div>
                    <div className="font-medium text-slate-800 mt-0.5">
                      {activeWorker.cargo || '—'}
                    </div>
                  </div>
                  <div className="sm:col-span-2 sm:text-right">
                    <div className="text-[10px] font-bold uppercase text-slate-500">
                      Total Retiros
                    </div>
                    <div className="font-mono-tabular font-bold text-sm text-emerald-800 mt-0.5">
                      {summary.count} ítem{summary.count === 1 ? '' : 's'}
                    </div>
                  </div>
                </div>
              </section>

              {/* Chronological Table Preview */}
              <div className="border border-slate-200 rounded-md overflow-hidden">
                <div className="overflow-x-auto max-h-[340px]">
                  <table className="w-full text-xs border-collapse">
                    <thead className="sticky top-0 z-10 bg-[#0f2942] text-white text-[11px]">
                      <tr>
                        <th className="px-2.5 py-2 text-left border-r border-[#1e4368] whitespace-nowrap">
                          Fecha
                        </th>
                        <th className="px-2.5 py-2 text-center border-r border-[#1e4368] whitespace-nowrap">
                          Proyecto
                        </th>
                        <th className="px-2.5 py-2 text-left border-r border-[#1e4368] whitespace-nowrap">
                          Línea / Isométrico
                        </th>
                        <th className="px-2 py-2 text-center border-r border-[#1e4368] whitespace-nowrap">
                          N° Hoja
                        </th>
                        <th className="px-2.5 py-2 text-left border-r border-[#1e4368] whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setCodigoSortDir((prev) =>
                                prev === 'asc' ? 'desc' : 'asc'
                              )
                            }
                            title={
                              codigoSortDir === 'asc'
                                ? 'Ordenado por Código ascendente. Clic para descendente.'
                                : 'Ordenado por Código descendente. Clic para ascendente.'
                            }
                            aria-label="Alternar orden de columna Código"
                            className="inline-flex items-center gap-1 hover:text-cyan-200 transition-colors cursor-pointer"
                          >
                            <span>Código</span>
                            {codigoSortDir === 'asc' ? (
                              <ArrowUp className="w-3.5 h-3.5 text-cyan-300" />
                            ) : (
                              <ArrowDown className="w-3.5 h-3.5 text-cyan-300" />
                            )}
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-left border-r border-[#1e4368]">
                          Descripción
                        </th>
                        <th className="px-2 py-2 text-center border-r border-[#1e4368] whitespace-nowrap">
                          Unidad
                        </th>
                        <th className="px-2.5 py-2 text-right border-r border-[#1e4368] whitespace-nowrap">
                          Cantidad
                        </th>
                        <th className="px-2.5 py-2 text-center whitespace-nowrap">
                          Firma / Conformidad
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredMovements.length === 0 ? (
                        <tr>
                          <td
                            colSpan={9}
                            className="px-4 py-8 text-center text-xs text-slate-500 italic"
                          >
                            No hay entregas registradas para {activeWorker.nombre} con los
                            filtros actuales.
                          </td>
                        </tr>
                      ) : (
                        filteredMovements.map((row) => (
                          <tr
                            key={`${row.proyecto}-${row.id}`}
                            className="odd:bg-white even:bg-slate-50/70 hover:bg-cyan-50/40"
                          >
                            <td className="px-2.5 py-1.5 font-mono-tabular text-[11px] whitespace-nowrap border-r border-slate-200">
                              {row.fechaDisplay}
                            </td>
                            <td className="px-2 py-1.5 text-center border-r border-slate-200 whitespace-nowrap">
                              <span className="inline-block px-1.5 py-0.5 text-[10px] font-bold bg-slate-100 text-[#0f2942] border border-slate-300 rounded">
                                {getProjectMeta(row.proyecto).label}
                              </span>
                            </td>
                            <td className="px-2.5 py-1.5 font-mono-tabular text-[11px] border-r border-slate-200 whitespace-nowrap">
                              {row.linea_n || '—'}
                            </td>
                            <td className="px-2 py-1.5 text-center font-mono-tabular text-[11px] border-r border-slate-200">
                              {row.hoja || '—'}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono-tabular text-[11px] font-semibold text-[#1e3a5f] border-r border-slate-200 whitespace-nowrap">
                              {row.codigo || '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-[11px] text-slate-800 border-r border-slate-200 max-w-[280px]">
                              {row.descripcion}
                            </td>
                            <td className="px-2 py-1.5 text-center text-[11px] uppercase border-r border-slate-200">
                              {row.unidad || '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono-tabular text-[11px] font-bold text-slate-900 border-r border-slate-200">
                              {formatQuantity(row.cantidad)}
                            </td>
                            <td className="px-2 py-1 text-center whitespace-nowrap">
                              {row.firma_recepcion &&
                              row.firma_recepcion.startsWith('data:image/') ? (
                                <img
                                  src={row.firma_recepcion}
                                  alt={`Firma ${activeWorker.dni}`}
                                  title={
                                    row.firma_timestamp
                                      ? `Firmado: ${row.firma_timestamp}`
                                      : 'Firma registrada'
                                  }
                                  className="h-8 max-w-[110px] mx-auto object-contain bg-white border border-slate-200 rounded-xs p-0.5"
                                />
                              ) : row.firma_timestamp ? (
                                <span className="text-[10px] font-semibold text-emerald-800">
                                  ✓ {row.firma_timestamp}
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400">Sin firma</span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {filteredMovements.length > 0 && (
                      <tfoot className="bg-slate-100 border-t border-slate-300 text-xs font-bold text-[#0f2942]">
                        <tr>
                          <td colSpan={7} className="px-3 py-2 text-right">
                            Total de ítems: {summary.count} · Suma de cantidades:
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono-tabular">
                            {formatQuantity(summary.totalQty)}
                          </td>
                          <td className="px-2.5 py-2 text-center text-[10px] font-semibold text-slate-600">
                            {summary.signedCount} con firma
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500">
            Formato A4 vertical con encabezado SEPCON, tabla detallada y espacio para firmas.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200/70 border border-slate-300 rounded-md cursor-pointer"
            >
              Cerrar
            </button>
            <button
              type="button"
              disabled={!activeWorker || exportingPdf}
              onClick={() => {
                void handleExportPdf();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-md shadow-xs transition-colors cursor-pointer"
            >
              {exportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              Descargar Kardex PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
