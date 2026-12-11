import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertTriangle,
  Database,
  Download,
  FileSpreadsheet,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ImportMaterialsModal } from './components/ImportMaterialsModal';
import { LoginScreen } from './components/LoginScreen';
import { MaterialsTable } from './components/MaterialsTable';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { SupabaseConfigModal } from './components/SupabaseConfigModal';
import { UsersManagementModal } from './components/UsersManagementModal';
import { WorkersModal } from './components/WorkersModal';
import {
  ADMIN_EMAIL,
  getSupabaseClient,
  getSupabaseConfig,
} from './lib/supabaseClient';
import type {
  AuthSessionProfile,
  EstadoMaterial,
  MaterialIsometrico,
  Trabajador,
} from './types/database';
import {
  computeRestaSalir,
  exportMaterialesToCsv,
  formatFechaRetiro,
  formatQuantity,
} from './utils/formatters';

type EstadoFilter = 'TODOS' | EstadoMaterial;

interface UnregisteredDniAlert {
  rowId: number;
  dni: string;
}

export function App() {
  const [configVersion, setConfigVersion] = useState<number>(0);

  // Auth & Role State
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [currentUser, setCurrentUser] = useState<AuthSessionProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Materials State
  const [materials, setMaterials] = useState<MaterialIsometrico[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [savingRowIds, setSavingRowIds] = useState<Record<number, boolean>>({});

  // Filters
  const [filterLinea, setFilterLinea] = useState<string>('');
  const [filterDescripcion, setFilterDescripcion] = useState<string>('');
  const [filterDni, setFilterDni] = useState<string>('');
  const [filterEstado, setFilterEstado] = useState<EstadoFilter>('TODOS');

  // Modals
  const [isConfigOpen, setIsConfigOpen] = useState<boolean>(false);
  const [isWorkersOpen, setIsWorkersOpen] = useState<boolean>(false);
  const [workersInitialDni, setWorkersInitialDni] = useState<string>('');
  const [pendingDniRowId, setPendingDniRowId] = useState<number | null>(null);
  const [isImportOpen, setIsImportOpen] = useState<boolean>(false);
  const [isUsersOpen, setIsUsersOpen] = useState<boolean>(false);

  // Notifications
  const [unregisteredAlert, setUnregisteredAlert] =
    useState<UnregisteredDniAlert | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const supabaseConfig = useMemo(() => {
    void configVersion;
    return getSupabaseConfig();
  }, [configVersion]);

  const isConfigured = supabaseConfig.source !== 'none';
  const isAdmin = currentUser?.rol === 'admin';

  const resolveSession = useCallback(async (session: Session | null) => {
    const supabase = getSupabaseClient();
    if (!supabase || !session?.user) {
      setCurrentUser(null);
      setAuthChecking(false);
      return;
    }

    const email = (session.user.email ?? '').trim().toLowerCase();

    if (email === ADMIN_EMAIL) {
      const fullName =
        (session.user.user_metadata?.full_name as string | undefined) ||
        (session.user.user_metadata?.name as string | undefined) ||
        email;
      setAuthError(null);
      setCurrentUser({
        id: session.user.id,
        email,
        nombre: fullName,
        rol: 'admin',
        activo: true,
      });
      setAuthChecking(false);
      return;
    }

    // Dispatcher verification against usuarios_app using parameterized .eq() filters
    let appUser: { nombre: string; email: string; activo: boolean } | null = null;

    const byIdRes = await supabase
      .from('usuarios_app')
      .select('nombre, email, activo')
      .eq('id', session.user.id)
      .maybeSingle();

    if (!byIdRes.error && byIdRes.data) {
      appUser = byIdRes.data as { nombre: string; email: string; activo: boolean };
    } else if (email) {
      const byEmailRes = await supabase
        .from('usuarios_app')
        .select('nombre, email, activo')
        .eq('email', email)
        .maybeSingle();

      if (!byEmailRes.error && byEmailRes.data) {
        appUser = byEmailRes.data as { nombre: string; email: string; activo: boolean };
      }
    }

    if (appUser && appUser.activo === false) {
      await supabase.auth.signOut();
      setCurrentUser(null);
      setAuthError(
        'Tu cuenta se encuentra inactiva en usuarios_app. Contacta al Administrador para reactivar tu acceso.'
      );
      setAuthChecking(false);
      return;
    }

    const fallbackName =
      appUser?.nombre ||
      (session.user.user_metadata?.nombre as string | undefined) ||
      (session.user.user_metadata?.full_name as string | undefined) ||
      email ||
      'Despachador';

    setAuthError(null);
    setCurrentUser({
      id: session.user.id,
      email,
      nombre: fallbackName,
      rol: 'despachador',
      activo: true,
    });
    setAuthChecking(false);
  }, []);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setCurrentUser(null);
      setAuthChecking(false);
      return;
    }

    let mounted = true;
    setAuthChecking(true);

    void supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        void resolveSession(data.session);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) {
        void resolveSession(session);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [configVersion, resolveSession]);

  const loadMaterials = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) {
      setMaterials([]);
      setFetchError(null);
      return;
    }

    setLoading(true);
    setFetchError(null);

    const { data, error } = await supabase
      .from('materiales_isometrico')
      .select(
        'id, hoja, linea_n, item_marl, diametro_size, descripcion, categoria, cantidad_soli, unidad, cant_ret, dni, nombre, cargo, fecha_retiro, estado, created_at'
      )
      .order('id', { ascending: true });

    if (error) {
      setFetchError(
        `No se pudo consultar materiales_isometrico: ${error.message}. Verifica las credenciales o tablas en Supabase.`
      );
      setMaterials([]);
    } else {
      const normalized: MaterialIsometrico[] = ((data ?? []) as MaterialIsometrico[]).map(
        (item) => ({
          ...item,
          hoja: item.hoja ?? '',
          linea_n: item.linea_n ?? '',
          item_marl: item.item_marl ?? '',
          diametro_size: item.diametro_size ?? '',
          descripcion: item.descripcion ?? '',
          categoria: item.categoria ?? '',
          cantidad_soli: Number(item.cantidad_soli) || 0,
          unidad: item.unidad ?? '',
          cant_ret: Number(item.cant_ret) || 0,
          dni: item.dni ?? '',
          nombre: item.nombre ?? '',
          cargo: item.cargo ?? '',
          fecha_retiro: item.fecha_retiro ?? '',
          estado: item.estado === 'RETIRADO' ? 'RETIRADO' : 'POR RETIRAR',
        })
      );
      setMaterials(normalized);
    }

    setLoading(false);
  }, [currentUser]);

  useEffect(() => {
    if (currentUser) {
      void loadMaterials();
    } else {
      setMaterials([]);
    }
  }, [currentUser, loadMaterials, configVersion]);

  const handleSignOut = async () => {
    const supabase = getSupabaseClient();
    setIsConfigOpen(false);
    setIsWorkersOpen(false);
    setIsImportOpen(false);
    setIsUsersOpen(false);
    setUnregisteredAlert(null);
    setActionError(null);
    if (supabase) {
      await supabase.auth.signOut();
    }
    setCurrentUser(null);
  };

  const distinctLineas = useMemo(() => {
    const set = new Set<string>();
    for (const m of materials) {
      if (m.linea_n.trim()) set.add(m.linea_n.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [materials]);

  const filteredMaterials = useMemo(() => {
    const qLinea = filterLinea.trim().toLowerCase();
    const qDesc = filterDescripcion.trim().toLowerCase();
    const qDni = filterDni.trim().toLowerCase();

    return materials.filter((row) => {
      if (filterEstado !== 'TODOS' && row.estado !== filterEstado) return false;
      if (qLinea && !row.linea_n.toLowerCase().includes(qLinea)) return false;
      if (qDesc && !row.descripcion.toLowerCase().includes(qDesc)) return false;
      if (qDni && !row.dni.toLowerCase().includes(qDni)) return false;
      return true;
    });
  }, [materials, filterLinea, filterDescripcion, filterDni, filterEstado]);

  const summary = useMemo(() => {
    let porRetirar = 0;
    let retirados = 0;
    let totalSaldo = 0;

    for (const row of filteredMaterials) {
      if (row.estado === 'RETIRADO') {
        retirados += 1;
      } else {
        porRetirar += 1;
      }
      const resta = computeRestaSalir(row.cantidad_soli, row.cant_ret);
      if (resta > 0) totalSaldo += resta;
    }

    return {
      total: filteredMaterials.length,
      porRetirar,
      retirados,
      totalSaldo: Math.round(totalSaldo * 1000) / 1000,
    };
  }, [filteredMaterials]);

  const setRowSaving = (rowId: number, saving: boolean) => {
    setSavingRowIds((prev) => {
      const next = { ...prev };
      if (saving) {
        next[rowId] = true;
      } else {
        delete next[rowId];
      }
      return next;
    });
  };

  const handleUpdateCantRet = async (
    row: MaterialIsometrico,
    nextCantRet: number
  ) => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return;

    setActionError(null);
    const previousCantRet = row.cant_ret;

    setMaterials((prev) =>
      prev.map((m) => (m.id === row.id ? { ...m, cant_ret: nextCantRet } : m))
    );
    setRowSaving(row.id, true);

    const { error } = await supabase
      .from('materiales_isometrico')
      .update({ cant_ret: nextCantRet })
      .eq('id', row.id);

    setRowSaving(row.id, false);

    if (error) {
      setMaterials((prev) =>
        prev.map((m) => (m.id === row.id ? { ...m, cant_ret: previousCantRet } : m))
      );
      setActionError(`Error al guardar CANT.RET. en fila ${row.id}: ${error.message}`);
    }
  };

  const applyWorkerToRow = async (
    rowId: number,
    worker: Pick<Trabajador, 'dni' | 'nombre' | 'cargo'>
  ) => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return;

    const fechaActual = formatFechaRetiro(new Date());

    setRowSaving(rowId, true);
    setActionError(null);

    const updates = {
      dni: worker.dni,
      nombre: worker.nombre,
      cargo: worker.cargo,
      fecha_retiro: fechaActual,
    };

    const { error } = await supabase
      .from('materiales_isometrico')
      .update(updates)
      .eq('id', rowId);

    setRowSaving(rowId, false);

    if (error) {
      setActionError(`Error al guardar datos de trabajador en fila ${rowId}: ${error.message}`);
      return;
    }

    setMaterials((prev) =>
      prev.map((m) => (m.id === rowId ? { ...m, ...updates } : m))
    );
  };

  const handleLookupDni = async (row: MaterialIsometrico, dniValue: string) => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return;

    const cleanDni = dniValue.trim();
    setActionError(null);

    if (!cleanDni) {
      setUnregisteredAlert((prev) => (prev?.rowId === row.id ? null : prev));
      setRowSaving(row.id, true);
      const cleared = {
        dni: '',
        nombre: '',
        cargo: '',
        fecha_retiro: '',
      };
      const { error } = await supabase
        .from('materiales_isometrico')
        .update(cleared)
        .eq('id', row.id);
      setRowSaving(row.id, false);
      if (error) {
        setActionError(`Error al limpiar DNI en fila ${row.id}: ${error.message}`);
      } else {
        setMaterials((prev) =>
          prev.map((m) => (m.id === row.id ? { ...m, ...cleared } : m))
        );
      }
      return;
    }

    setRowSaving(row.id, true);
    const { data, error } = await supabase
      .from('trabajadores')
      .select('dni, nombre, cargo')
      .eq('dni', cleanDni)
      .maybeSingle();

    if (error) {
      setRowSaving(row.id, false);
      setActionError(`Error al buscar DNI ${cleanDni}: ${error.message}`);
      return;
    }

    if (data) {
      setUnregisteredAlert((prev) => (prev?.rowId === row.id ? null : prev));
      const worker = data as Pick<Trabajador, 'dni' | 'nombre' | 'cargo'>;
      await applyWorkerToRow(row.id, worker);
    } else {
      setRowSaving(row.id, false);
      setMaterials((prev) =>
        prev.map((m) =>
          m.id === row.id ? { ...m, dni: cleanDni, nombre: '', cargo: '' } : m
        )
      );
      setUnregisteredAlert({ rowId: row.id, dni: cleanDni });
    }
  };

  const handleChangeEstado = async (
    row: MaterialIsometrico,
    nextEstado: EstadoMaterial
  ) => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return;

    setActionError(null);
    const previousEstado = row.estado;
    const previousFecha = row.fecha_retiro;

    const shouldFillDate =
      nextEstado === 'RETIRADO' && (!row.fecha_retiro || !row.fecha_retiro.trim());
    const nextFecha = shouldFillDate ? formatFechaRetiro(new Date()) : row.fecha_retiro;

    setMaterials((prev) =>
      prev.map((m) =>
        m.id === row.id
          ? { ...m, estado: nextEstado, fecha_retiro: nextFecha }
          : m
      )
    );
    setRowSaving(row.id, true);

    const payload: { estado: EstadoMaterial; fecha_retiro?: string } = {
      estado: nextEstado,
    };
    if (shouldFillDate) {
      payload.fecha_retiro = nextFecha;
    }

    const { error } = await supabase
      .from('materiales_isometrico')
      .update(payload)
      .eq('id', row.id);

    setRowSaving(row.id, false);

    if (error) {
      setMaterials((prev) =>
        prev.map((m) =>
          m.id === row.id
            ? { ...m, estado: previousEstado, fecha_retiro: previousFecha }
            : m
        )
      );
      setActionError(`Error al cambiar estado en fila ${row.id}: ${error.message}`);
    }
  };

  const handleOpenAddWorkerForDni = (rowId: number, dni: string) => {
    if (!isAdmin) return;
    setPendingDniRowId(rowId);
    setWorkersInitialDni(dni);
    setIsWorkersOpen(true);
  };

  const handleWorkerCreated = async (worker: Trabajador) => {
    if (pendingDniRowId !== null) {
      const targetRowId = pendingDniRowId;
      setPendingDniRowId(null);
      setUnregisteredAlert(null);
      await applyWorkerToRow(targetRowId, worker);
      setIsWorkersOpen(false);
    }
  };

  const hasActiveFilters =
    Boolean(filterLinea.trim()) ||
    Boolean(filterDescripcion.trim()) ||
    Boolean(filterDni.trim()) ||
    filterEstado !== 'TODOS';

  const clearFilters = () => {
    setFilterLinea('');
    setFilterDescripcion('');
    setFilterDni('');
    setFilterEstado('TODOS');
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 text-slate-700">
        <Loader2 className="w-6 h-6 animate-spin text-[#1e3a5f]" />
        <p className="text-sm font-medium">Verificando sesión...</p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <LoginScreen
          isConfigured={isConfigured}
          externalError={authError}
          onClearExternalError={() => setAuthError(null)}
          onOpenConfig={() => setIsConfigOpen(true)}
        />
        <SupabaseConfigModal
          isOpen={isConfigOpen}
          onClose={() => setIsConfigOpen(false)}
          onConfigured={() => setConfigVersion((v) => v + 1)}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Enterprise Top Header */}
      <header className="bg-[#1e3a5f] text-white border-b border-[#162d4a]">
        <div className="max-w-[1680px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/icon-512.png"
              alt="IEC Malvinas"
              className="w-9 h-9 rounded-lg border border-white/20 shrink-0 object-cover"
            />
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-white leading-tight truncate">
                Control de Materiales por Isométrico
              </h1>
              <p className="text-xs text-slate-200 tracking-wide truncate">
                IEC CON PLANTA DE GAS MALVINAS
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setPendingDniRowId(null);
                    setWorkersInitialDni('');
                    setIsWorkersOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#284b78] hover:bg-[#325b91] border border-[#3d6ca8] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  Base de Trabajadores
                </button>

                <button
                  type="button"
                  onClick={() => setIsImportOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1e3a5f] bg-white hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Importar Materiales (Pegar desde Excel)
                </button>

                <button
                  type="button"
                  onClick={() => setIsUsersOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#284b78] hover:bg-[#325b91] border border-[#3d6ca8] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Gestión de Usuarios
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => exportMaterialesToCsv(filteredMaterials)}
              disabled={filteredMaterials.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#284b78] hover:bg-[#325b91] border border-[#3d6ca8] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar a Excel / CSV
            </button>

            <PWAInstallButton variant="header" />

            {isAdmin && (
              <button
                type="button"
                onClick={() => setIsConfigOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-[#284b78] border border-[#3d6ca8] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                Configurar Supabase
              </button>
            )}

            {/* Authenticated User & Logout */}
            <div className="flex items-center gap-3 pl-3 ml-1 border-l border-[#3d6ca8]">
              <div className="text-right leading-tight">
                <div className="text-xs font-semibold text-white max-w-[180px] truncate">
                  {currentUser.nombre}
                </div>
                <div className="text-[11px] text-slate-200 whitespace-nowrap">
                  {currentUser.rol === 'admin' ? 'Admin' : 'Despachador'}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  void handleSignOut();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#162d4a] hover:bg-[#0f2138] border border-[#3d6ca8] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Cerrar sesión
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1680px] w-full mx-auto px-4 sm:px-6 py-4 space-y-3">
        {/* Filter Bar */}
        <section
          aria-label="Filtros de materiales"
          className="bg-white border border-slate-300 rounded-md p-3 flex flex-wrap items-end gap-3"
        >
          <div className="flex-1 min-w-[165px]">
            <label
              htmlFor="filter-linea"
              className="block text-[11px] font-semibold text-slate-700 mb-1"
            >
              Linea N
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="filter-linea"
                type="text"
                list="lineas-isometrico-list"
                value={filterLinea}
                onChange={(e) => setFilterLinea(e.target.value)}
                placeholder="Filtrar Linea N..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              />
              <datalist id="lineas-isometrico-list">
                {distinctLineas.map((linea) => (
                  <option key={linea} value={linea} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="flex-[1.5] min-w-[210px]">
            <label
              htmlFor="filter-descripcion"
              className="block text-[11px] font-semibold text-slate-700 mb-1"
            >
              Descripcion
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="filter-descripcion"
                type="text"
                value={filterDescripcion}
                onChange={(e) => setFilterDescripcion(e.target.value)}
                placeholder="Buscar por descripción..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              />
            </div>
          </div>

          <div className="w-40 min-w-[140px]">
            <label
              htmlFor="filter-dni"
              className="block text-[11px] font-semibold text-slate-700 mb-1"
            >
              DNI
            </label>
            <input
              id="filter-dni"
              type="text"
              value={filterDni}
              onChange={(e) => setFilterDni(e.target.value)}
              placeholder="Filtrar DNI..."
              className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
            />
          </div>

          <div>
            <span className="block text-[11px] font-semibold text-slate-700 mb-1">
              Estado
            </span>
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded border border-slate-300">
              {(
                [
                  { value: 'TODOS', label: 'Todos' },
                  { value: 'POR RETIRAR', label: 'POR RETIRAR' },
                  { value: 'RETIRADO', label: 'RETIRADO' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setFilterEstado(opt.value)}
                  className={`px-3 py-1 text-xs font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filterEstado === opt.value
                      ? 'bg-[#1e3a5f] text-white'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Limpiar
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void loadMaterials();
              }}
              disabled={!isConfigured || loading}
              title="Recargar datos desde Supabase"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
          </div>
        </section>

        {/* Unboxed Summary & Visual Legend */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-2.5 tabular-nums">
            <span>
              Mostrando{' '}
              <strong className="font-mono-tabular text-slate-900">
                {summary.total}
              </strong>{' '}
              ítems
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Por retirar:{' '}
              <strong className="font-mono-tabular text-green-900">
                {summary.porRetirar}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Retirados:{' '}
              <strong className="font-mono-tabular text-sky-900">
                {summary.retirados}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Suma saldo por salir:{' '}
              <strong className="font-mono-tabular text-amber-900">
                {formatQuantity(summary.totalSaldo)}
              </strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 inline-block bg-green-100 border border-slate-300 rounded-xs" />
              POR RETIRAR
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 inline-block bg-sky-100 border border-slate-300 rounded-xs" />
              RETIRADO
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 inline-block bg-yellow-100 border border-slate-300 rounded-xs" />
              RESTA SALIR &gt; 0
            </span>
          </div>
        </div>

        {/* Unregistered DNI Prompt */}
        {unregisteredAlert && (
          <div
            role="alert"
            className="bg-amber-50 border border-amber-300 rounded-md px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                El DNI{' '}
                <strong className="font-mono-tabular">{unregisteredAlert.dni}</strong>{' '}
                no está registrado en la tabla{' '}
                <span className="font-mono-tabular">trabajadores</span>.
                {!isAdmin && ' Solicita al Administrador registrarlo.'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() =>
                    handleOpenAddWorkerForDni(
                      unregisteredAlert.rowId,
                      unregisteredAlert.dni
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Agregar Trabajador (DNI {unregisteredAlert.dni})
                </button>
              )}
              <button
                type="button"
                onClick={() => setUnregisteredAlert(null)}
                aria-label="Descartar aviso"
                className="p-1 text-amber-800 hover:text-amber-950 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Fetch / Action Error Banner */}
        {(fetchError || actionError) && (
          <div
            role="alert"
            className="bg-red-50 border border-red-300 rounded-md px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-red-900"
          >
            <span>{fetchError || actionError}</span>
            <button
              type="button"
              onClick={() => {
                setFetchError(null);
                setActionError(null);
              }}
              aria-label="Cerrar error"
              className="p-1 text-red-700 hover:text-red-950 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Main Excel-Style Materials Grid */}
        <MaterialsTable
          rows={filteredMaterials}
          totalCount={materials.length}
          loading={loading}
          isConfigured={isConfigured}
          isAdmin={isAdmin}
          savingRowIds={savingRowIds}
          onUpdateCantRet={handleUpdateCantRet}
          onLookupDni={handleLookupDni}
          onChangeEstado={handleChangeEstado}
          onOpenImport={() => setIsImportOpen(true)}
          onOpenConfig={() => setIsConfigOpen(true)}
          onClearFilters={clearFilters}
        />
      </main>

      {/* Admin-only Modals */}
      {isAdmin && (
        <>
          <SupabaseConfigModal
            isOpen={isConfigOpen}
            onClose={() => setIsConfigOpen(false)}
            onConfigured={() => setConfigVersion((v) => v + 1)}
          />

          <WorkersModal
            isOpen={isWorkersOpen}
            initialDni={workersInitialDni}
            onClose={() => {
              setIsWorkersOpen(false);
              setPendingDniRowId(null);
            }}
            onWorkerCreated={(worker) => {
              void handleWorkerCreated(worker);
            }}
          />

          <ImportMaterialsModal
            isOpen={isImportOpen}
            onClose={() => setIsImportOpen(false)}
            onImported={loadMaterials}
          />

          <UsersManagementModal
            isOpen={isUsersOpen}
            onClose={() => setIsUsersOpen(false)}
          />
        </>
      )}

      <OfflineIndicator />
    </div>
  );
}

export default App;
