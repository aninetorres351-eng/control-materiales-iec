import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertTriangle,
  CheckSquare,
  Database,
  Download,
  FileSpreadsheet,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  PackageCheck,
  PackagePlus,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { BarcodeA4PrintModal } from './components/BarcodeA4PrintModal';
import { BarcodeLabelModal } from './components/BarcodeLabelModal';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { ClearMenuButton } from './components/ClearMenuButton';
import { ConfirmModal } from './components/ConfirmModal';
import { ImportIngresosModal } from './components/ImportIngresosModal';
import { ImportMaterialsModal } from './components/ImportMaterialsModal';
import { IngresosTable } from './components/IngresosTable';
import { LoginScreen } from './components/LoginScreen';
import { MasterStockTable } from './components/MasterStockTable';
import { MaterialsTable } from './components/MaterialsTable';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import {
  QuickBarcodeDispatchBar,
  type BatchDispatchRequest,
  type BatchDispatchResult,
} from './components/QuickBarcodeDispatchBar';
import { SupabaseConfigModal } from './components/SupabaseConfigModal';
import { UsersPanel } from './components/UsersPanel';
import { WorkersModal } from './components/WorkersModal';
import {
  ADMIN_EMAIL,
  getSupabaseClient,
  getSupabaseConfig,
} from './lib/supabaseClient';
import type {
  AuthSessionProfile,
  EstadoMaterial,
  EstadoStock,
  IngresoAlmacen,
  MainWorkspaceTab,
  MasterStockItem,
  MaterialIsometrico,
  NewIngresoInput,
  Trabajador,
} from './types/database';
import {
  fetchDatabaseCodeContext,
  resolveSequentialCodesForBatch,
} from './utils/codeGenerator';
import {
  combinePeruDateWithCurrentTime,
  exportSalidasToXlsx,
  exportWorkbookToXlsx,
  findMasterItemByCode,
  formatFechaRetiro,
  formatQuantity,
  getPeruTodayYmd,
  matchesCodigoQuery,
  normalizeScannerSearch,
  replaceDatePreservingTime,
} from './utils/formatters';
import {
  calculateMasterStock,
  normalizeMaterialText,
  roundQty,
} from './utils/stockCalculator';

type EstadoFilter = 'TODOS' | EstadoMaterial;
type StockFilter = 'TODOS' | EstadoStock;

interface UnregisteredDniAlert {
  rowId: number;
  dni: string;
}

export function App() {
  const [configVersion, setConfigVersion] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<MainWorkspaceTab>('salidas');

  // Auth & Role State
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [currentUser, setCurrentUser] = useState<AuthSessionProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Materials (Salidas) & Ingresos State
  const [materials, setMaterials] = useState<MaterialIsometrico[]>([]);
  const [ingresos, setIngresos] = useState<IngresoAlmacen[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [savingRowIds, setSavingRowIds] = useState<Record<number, boolean>>({});

  // Salidas Filters
  const [filterSalidaCodigo, setFilterSalidaCodigo] = useState<string>('');
  const [filterLinea, setFilterLinea] = useState<string>('');
  const [filterDescripcion, setFilterDescripcion] = useState<string>('');
  const [filterDni, setFilterDni] = useState<string>('');
  const [filterEstado, setFilterEstado] = useState<EstadoFilter>('TODOS');

  // Ingresos Filters
  const [filterIngresoSearch, setFilterIngresoSearch] = useState<string>('');

  // Master Filters
  const [filterMasterSearch, setFilterMasterSearch] = useState<string>('');
  const [filterMasterEstado, setFilterMasterEstado] = useState<StockFilter>('TODOS');

  // Modals
  const [isConfigOpen, setIsConfigOpen] = useState<boolean>(false);
  const [isWorkersOpen, setIsWorkersOpen] = useState<boolean>(false);
  const [workersInitialDni, setWorkersInitialDni] = useState<string>('');
  const [pendingDniRowId, setPendingDniRowId] = useState<number | null>(null);
  const [isImportOpen, setIsImportOpen] = useState<boolean>(false);
  const [isImportIngresosOpen, setIsImportIngresosOpen] = useState<boolean>(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState<boolean>(false);
  const [barcodeItem, setBarcodeItem] = useState<MasterStockItem | null>(null);
  const [selectedMasterKeys, setSelectedMasterKeys] = useState<string[]>([]);
  const [isA4PreviewOpen, setIsA4PreviewOpen] = useState<boolean>(false);
  const [confirmAction, setConfirmAction] = useState<
    'clear-salidas' | 'clear-ingresos' | null
  >(null);
  const [confirmLoading, setConfirmLoading] = useState<boolean>(false);

  // Selection Mode (1 x 1 deletion)
  const [salidasSelectionMode, setSalidasSelectionMode] = useState<boolean>(false);
  const [selectedSalidaIds, setSelectedSalidaIds] = useState<number[]>([]);
  const [deletingSelectedSalidas, setDeletingSelectedSalidas] = useState<boolean>(false);
  const [ingresosSelectionMode, setIngresosSelectionMode] = useState<boolean>(false);
  const [selectedIngresoIds, setSelectedIngresoIds] = useState<number[]>([]);
  const [deletingSelectedIngresos, setDeletingSelectedIngresos] = useState<boolean>(false);

  // Notifications
  const [unregisteredAlert, setUnregisteredAlert] =
    useState<UnregisteredDniAlert | null>(null);
  const [stockAlertMessage, setStockAlertMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const supabaseConfig = useMemo(() => {
    void configVersion;
    return getSupabaseConfig();
  }, [configVersion]);

  const isConfigured = supabaseConfig.source !== 'none';
  const isAdmin = currentUser?.rol === 'admin';

  useEffect(() => {
    if (!isAdmin && activeTab === 'usuarios') {
      setActiveTab('salidas');
    }
  }, [isAdmin, activeTab]);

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

    type ProfileRow = { nombre: string; email: string; rol?: string; activo: boolean };
    let profileRow: ProfileRow | null = null;
    let profileTableActive = false;

    const isMissingTableError = (err: { code?: string; message?: string } | null) => {
      if (!err) return false;
      const msg = (err.message ?? '').toLowerCase();
      return (
        err.code === '42P01' ||
        err.code === 'PGRST205' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the table')
      );
    };

    const perfilesById = await supabase
      .from('perfiles')
      .select('nombre, email, rol, activo')
      .eq('id', session.user.id)
      .maybeSingle();

    if (!isMissingTableError(perfilesById.error)) {
      profileTableActive = true;
      if (!perfilesById.error && perfilesById.data) {
        profileRow = perfilesById.data as ProfileRow;
      } else if (email) {
        const perfilesByEmail = await supabase
          .from('perfiles')
          .select('nombre, email, rol, activo')
          .eq('email', email)
          .maybeSingle();
        if (!perfilesByEmail.error && perfilesByEmail.data) {
          profileRow = perfilesByEmail.data as ProfileRow;
        }
      }
    }

    // Respaldo compatible con tabla anterior usuarios_app si aún no fue migrada
    if (!profileRow) {
      const legacyById = await supabase
        .from('usuarios_app')
        .select('nombre, email, rol, activo')
        .eq('id', session.user.id)
        .maybeSingle();

      if (!isMissingTableError(legacyById.error)) {
        profileTableActive = true;
        if (!legacyById.error && legacyById.data) {
          profileRow = legacyById.data as ProfileRow;
        } else if (email) {
          const legacyByEmail = await supabase
            .from('usuarios_app')
            .select('nombre, email, rol, activo')
            .eq('email', email)
            .maybeSingle();
          if (!legacyByEmail.error && legacyByEmail.data) {
            profileRow = legacyByEmail.data as ProfileRow;
          }
        }
      }
    }

    if (profileRow && profileRow.activo === false) {
      await supabase.auth.signOut();
      setCurrentUser(null);
      setAuthError(
        'Tu cuenta se encuentra desactivada. Contacta al Administrador para reactivar tu acceso.'
      );
      setAuthChecking(false);
      return;
    }

    if (profileTableActive && !profileRow) {
      await supabase.auth.signOut();
      setCurrentUser(null);
      setAuthError(
        'Tu cuenta no tiene un perfil activo autorizado. Solicita acceso al Administrador.'
      );
      setAuthChecking(false);
      return;
    }

    const fallbackName =
      profileRow?.nombre ||
      (session.user.user_metadata?.nombre as string | undefined) ||
      (session.user.user_metadata?.full_name as string | undefined) ||
      email ||
      'Operador';

    setAuthError(null);
    setCurrentUser({
      id: session.user.id,
      email,
      nombre: fallbackName,
      rol: 'operador',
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

  const loadAllData = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) {
      setMaterials([]);
      setIngresos([]);
      setFetchError(null);
      return;
    }

    setLoading(true);
    setFetchError(null);

    const [matRes, ingRes] = await Promise.all([
      supabase
        .from('materiales_isometrico')
        .select(
          'id, hoja, linea_n, item_marl, diametro_size, descripcion, categoria, cantidad_soli, unidad, cant_ret, dni, nombre, cargo, fecha_retiro, estado, created_at'
        )
        .order('created_at', { ascending: false })
        .order('id', { ascending: false }),
      supabase
        .from('ingresos_almacen')
        .select(
          'id, codigo, descripcion, und, cant, fecha_ingreso, documento_guia, created_at'
        )
        .order('id', { ascending: false }),
    ]);

    const errors: string[] = [];

    if (matRes.error) {
      errors.push(`materiales_isometrico: ${matRes.error.message}`);
      setMaterials([]);
    } else {
      const normalizedMat: MaterialIsometrico[] = (
        (matRes.data ?? []) as MaterialIsometrico[]
      ).map((item) => ({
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
      }));
      setMaterials(normalizedMat);
    }

    if (ingRes.error) {
      errors.push(`ingresos_almacen: ${ingRes.error.message}`);
      setIngresos([]);
    } else {
      const normalizedIng: IngresoAlmacen[] = (
        (ingRes.data ?? []) as IngresoAlmacen[]
      ).map((item) => ({
        ...item,
        codigo: item.codigo ?? '',
        descripcion: item.descripcion ?? '',
        und: item.und ?? '',
        cant: Number(item.cant) || 0,
        fecha_ingreso: item.fecha_ingreso ?? '',
        documento_guia: item.documento_guia ?? '',
      }));
      setIngresos(normalizedIng);
    }

    if (errors.length > 0) {
      setFetchError(
        `No se pudieron cargar datos (${errors.join(' | ')}). Verifica el Script SQL en "Configurar Supabase".`
      );
    }

    setLoading(false);
  }, [currentUser]);

  useEffect(() => {
    if (currentUser) {
      void loadAllData();
    } else {
      setMaterials([]);
      setIngresos([]);
    }
  }, [currentUser, loadAllData, configVersion]);

  const handleSignOut = async () => {
    const supabase = getSupabaseClient();
    setIsConfigOpen(false);
    setIsWorkersOpen(false);
    setIsImportOpen(false);
    setIsImportIngresosOpen(false);
    setIsChangePasswordOpen(false);
    setActiveTab('salidas');
    setBarcodeItem(null);
    setSelectedMasterKeys([]);
    setIsA4PreviewOpen(false);
    setConfirmAction(null);
    setSalidasSelectionMode(false);
    setSelectedSalidaIds([]);
    setIngresosSelectionMode(false);
    setSelectedIngresoIds([]);
    setUnregisteredAlert(null);
    setStockAlertMessage(null);
    setActionError(null);
    if (supabase) {
      await supabase.auth.signOut();
    }
    setCurrentUser(null);
  };

  // Real-time Master Stock Calculation
  const { items: masterItems, stockByDesc } = useMemo(
    () => calculateMasterStock(ingresos, materials),
    [ingresos, materials]
  );

  const negativeStockItems = useMemo(
    () => masterItems.filter((item) => item.stockActual < 0),
    [masterItems]
  );

  // Salidas Filters & Summary
  const distinctLineas = useMemo(() => {
    const set = new Set<string>();
    for (const m of materials) {
      if (m.linea_n.trim()) set.add(m.linea_n.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [materials]);

  const filteredMaterials = useMemo(() => {
    const qCodigo = filterSalidaCodigo.trim().toLowerCase();
    const qLinea = filterLinea.trim().toLowerCase();
    const qDesc = filterDescripcion.trim().toLowerCase();
    const qDni = filterDni.trim().toLowerCase();

    return materials.filter((row) => {
      if (filterEstado !== 'TODOS' && row.estado !== filterEstado) return false;
      if (qCodigo) {
        const linkedCodigo =
          stockByDesc.get(normalizeMaterialText(row.descripcion))?.codigo ?? '';
        if (!matchesCodigoQuery(linkedCodigo, qCodigo)) return false;
      }
      if (qLinea && !row.linea_n.toLowerCase().includes(qLinea)) {
        return false;
      }
      if (qDesc && !row.descripcion.toLowerCase().includes(qDesc)) return false;
      if (qDni && !row.dni.toLowerCase().includes(qDni)) return false;
      return true;
    });
  }, [
    materials,
    stockByDesc,
    filterSalidaCodigo,
    filterLinea,
    filterDescripcion,
    filterDni,
    filterEstado,
  ]);

  const salidasSummary = useMemo(() => {
    let porRetirar = 0;
    let retirados = 0;
    let totalRetirado = 0;

    for (const row of filteredMaterials) {
      if (row.estado === 'RETIRADO') {
        retirados += 1;
      } else {
        porRetirar += 1;
      }
      totalRetirado += Number(row.cant_ret) || 0;
    }

    return {
      total: filteredMaterials.length,
      porRetirar,
      retirados,
      totalRetirado: roundQty(totalRetirado),
    };
  }, [filteredMaterials]);

  // Ingresos Filters & Summary
  const filteredIngresos = useMemo(() => {
    const q = filterIngresoSearch.trim().toLowerCase();
    if (!q) return ingresos;
    return ingresos.filter(
      (row) =>
        matchesCodigoQuery(row.codigo, q) ||
        row.descripcion.toLowerCase().includes(q) ||
        row.documento_guia.toLowerCase().includes(q)
    );
  }, [ingresos, filterIngresoSearch]);

  const ingresosSummary = useMemo(() => {
    let totalCant = 0;
    for (const row of filteredIngresos) {
      totalCant += Number(row.cant) || 0;
    }
    return {
      count: filteredIngresos.length,
      totalCant: roundQty(totalCant),
    };
  }, [filteredIngresos]);

  // Master Filters & Summary
  const filteredMasterItems = useMemo(() => {
    const q = filterMasterSearch.trim().toLowerCase();
    return masterItems.filter((item) => {
      if (filterMasterEstado !== 'TODOS' && item.estadoStock !== filterMasterEstado) {
        return false;
      }
      if (
        q &&
        !matchesCodigoQuery(item.codigo, q) &&
        !item.descripcion.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [masterItems, filterMasterSearch, filterMasterEstado]);

  const masterSummary = useMemo(() => {
    let conStock = 0;
    let stockBajo = 0;
    let sinStock = 0;
    for (const item of filteredMasterItems) {
      if (item.estadoStock === 'CON STOCK') conStock += 1;
      else if (item.estadoStock === 'STOCK BAJO') stockBajo += 1;
      else sinStock += 1;
    }
    return {
      total: filteredMasterItems.length,
      conStock,
      stockBajo,
      sinStock,
    };
  }, [filteredMasterItems]);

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

  const checkStockOnWithdrawal = (
    row: MaterialIsometrico,
    nextCantRet: number,
    nextEstado: EstadoMaterial
  ) => {
    const masterItem = stockByDesc.get(normalizeMaterialText(row.descripcion));
    if (!masterItem) return;

    const prevCounted = row.estado === 'RETIRADO' || row.cant_ret > 0 ? row.cant_ret : 0;
    const nextCounted = nextEstado === 'RETIRADO' || nextCantRet > 0 ? nextCantRet : 0;
    if (nextCounted <= 0) return;

    const nextTotalSalidas = roundQty(masterItem.totalSalidas - prevCounted + nextCounted);
    const resultingStock = roundQty(masterItem.totalIngresado - nextTotalSalidas);

    if (resultingStock < 0) {
      setStockAlertMessage(
        `Alerta de Stock: El retiro de "${row.descripcion}" supera el STOCK ACTUAL disponible en Master General (Ingresado: ${formatQuantity(
          masterItem.totalIngresado
        )}, Salidas totales: ${formatQuantity(nextTotalSalidas)}, Stock resultante: ${formatQuantity(
          resultingStock
        )}).`
      );
    }
  };

  const handleUpdateCantRet = async (
    row: MaterialIsometrico,
    nextCantRet: number
  ) => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return;

    setActionError(null);
    const previousCantRet = row.cant_ret;

    checkStockOnWithdrawal(row, nextCantRet, row.estado);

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

    checkStockOnWithdrawal(row, row.cant_ret, nextEstado);

    const shouldFillDate =
      nextEstado === 'RETIRADO' &&
      (previousEstado !== 'RETIRADO' ||
        !row.fecha_retiro ||
        !row.fecha_retiro.trim() ||
        !row.fecha_retiro.includes(':'));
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

  const handleAssignCodigoToRow = async (
    row: MaterialIsometrico,
    codigoValue: string
  ): Promise<boolean> => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return false;

    setActionError(null);
    const matched = findMasterItemByCode(masterItems, codigoValue);
    if (!matched) {
      setActionError(
        `Código "${codigoValue}" no encontrado en Master General (Stock).`
      );
      return false;
    }

    const nextUnidad = matched.und || row.unidad;
    setRowSaving(row.id, true);
    const { error } = await supabase
      .from('materiales_isometrico')
      .update({
        descripcion: matched.descripcion,
        unidad: nextUnidad,
      })
      .eq('id', row.id);
    setRowSaving(row.id, false);

    if (error) {
      setActionError(
        `Error al vincular código ${matched.codigo} en fila ${row.id}: ${error.message}`
      );
      return false;
    }

    setMaterials((prev) =>
      prev.map((m) =>
        m.id === row.id
          ? { ...m, descripcion: matched.descripcion, unidad: nextUnidad }
          : m
      )
    );
    return true;
  };

  const handleUpdateFechaRetiro = async (
    row: MaterialIsometrico,
    nextYmd: string
  ) => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return;

    setActionError(null);
    const previousFecha = row.fecha_retiro;
    const nextFecha = replaceDatePreservingTime(row.fecha_retiro, nextYmd);
    if (nextFecha === previousFecha) return;

    setMaterials((prev) =>
      prev.map((m) => (m.id === row.id ? { ...m, fecha_retiro: nextFecha } : m))
    );
    setRowSaving(row.id, true);

    const { error } = await supabase
      .from('materiales_isometrico')
      .update({ fecha_retiro: nextFecha })
      .eq('id', row.id);

    setRowSaving(row.id, false);

    if (error) {
      setMaterials((prev) =>
        prev.map((m) =>
          m.id === row.id ? { ...m, fecha_retiro: previousFecha } : m
        )
      );
      setActionError(
        `Error al actualizar fecha de despacho en fila ${row.id}: ${error.message}`
      );
    }
  };

  const handleLookupWorkerByDni = async (
    dni: string
  ): Promise<Pick<Trabajador, 'dni' | 'nombre' | 'cargo'> | null> => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return null;
    const clean = dni.trim();
    if (!clean) return null;

    const { data, error } = await supabase
      .from('trabajadores')
      .select('dni, nombre, cargo')
      .eq('dni', clean)
      .maybeSingle();

    if (error || !data) return null;
    return data as Pick<Trabajador, 'dni' | 'nombre' | 'cargo'>;
  };

  const handleBatchBarcodeDispatch = async (
    req: BatchDispatchRequest
  ): Promise<BatchDispatchResult> => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) {
      return { ok: false, message: 'Sesión o conexión a Supabase no disponible.' };
    }

    if (req.items.length === 0) {
      return { ok: false, message: 'No hay ítems en la lista temporal.' };
    }

    setActionError(null);
    const selectedYmd = /^\d{4}-\d{2}-\d{2}$/.test(req.fechaDespacho?.trim() ?? '')
      ? req.fechaDespacho.trim()
      : getPeruTodayYmd();
    const fechaActual = combinePeruDateWithCurrentTime(selectedYmd);
    const cleanLinea = req.lineaN.trim();
    const cleanHoja = req.hoja.trim();

    // Verificar si algún ítem del lote supera su stock disponible
    const lowStockNames: string[] = [];
    for (const item of req.items) {
      const masterItem = stockByDesc.get(item.normalizedDesc);
      if (masterItem && roundQty(masterItem.stockActual - item.cantidad) < 0) {
        lowStockNames.push(item.descripcion);
      }
    }
    if (lowStockNames.length > 0) {
      setStockAlertMessage(
        `Alerta de Stock: Uno o más ítems despachados superan el STOCK ACTUAL en Master General (${lowStockNames.slice(0, 3).join(', ')}${lowStockNames.length > 3 ? '...' : ''}).`
      );
    }

    const rowsToInsert = req.items.map((item) => ({
      hoja: cleanHoja,
      linea_n: cleanLinea,
      item_marl: '',
      diametro_size: '',
      descripcion: item.descripcion,
      categoria: item.categoria || 'DESPACHO RAPIDO',
      cantidad_soli: item.cantidad,
      unidad: item.unidad,
      cant_ret: item.cantidad,
      dni: req.worker.dni,
      nombre: req.worker.nombre,
      cargo: req.worker.cargo,
      fecha_retiro: fechaActual,
      estado: 'RETIRADO' as EstadoMaterial,
    }));

    const { data, error } = await supabase
      .from('materiales_isometrico')
      .insert(rowsToInsert)
      .select(
        'id, hoja, linea_n, item_marl, diametro_size, descripcion, categoria, cantidad_soli, unidad, cant_ret, dni, nombre, cargo, fecha_retiro, estado, created_at'
      );

    if (error) {
      return {
        ok: false,
        message: `Error al guardar salida múltiple en Supabase: ${error.message}`,
      };
    }

    const insertedRows = ((data as MaterialIsometrico[] | null) ?? []).map((inserted) => ({
      ...inserted,
      hoja: inserted.hoja ?? '',
      linea_n: inserted.linea_n ?? '',
      item_marl: inserted.item_marl ?? '',
      diametro_size: inserted.diametro_size ?? '',
      descripcion: inserted.descripcion ?? '',
      categoria: inserted.categoria ?? '',
      cantidad_soli: Number(inserted.cantidad_soli) || 0,
      unidad: inserted.unidad ?? '',
      cant_ret: Number(inserted.cant_ret) || 0,
      dni: inserted.dni ?? '',
      nombre: inserted.nombre ?? '',
      cargo: inserted.cargo ?? '',
      fecha_retiro: inserted.fecha_retiro ?? '',
      estado: (inserted.estado === 'RETIRADO' ? 'RETIRADO' : 'POR RETIRAR') as EstadoMaterial,
    }));

    // Insertar los nuevos despachos inmediatamente al principio de la tabla (orden descendente)
    setMaterials((prev) => [...insertedRows.slice().reverse(), ...prev]);

    return {
      ok: true,
      message: `Salida grabada: ${insertedRows.length} ${
        insertedRows.length === 1 ? 'ítem guardado' : 'ítems guardados'
      } para ${req.worker.nombre} · Línea ${cleanLinea} · Hoja ${cleanHoja} (${fechaActual}).`,
    };
  };

  const handleAddSingleIngreso = async (input: NewIngresoInput): Promise<boolean> => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return false;

    setActionError(null);

    const dbContext = await fetchDatabaseCodeContext(supabase);
    if (dbContext.error) {
      setActionError(`Error al generar código correlativo: ${dbContext.error}`);
      return false;
    }

    const [resolvedInput] = resolveSequentialCodesForBatch([input], dbContext);

    const { data, error } = await supabase
      .from('ingresos_almacen')
      .insert(resolvedInput)
      .select(
        'id, codigo, descripcion, und, cant, fecha_ingreso, documento_guia, created_at'
      )
      .single();

    if (error) {
      setActionError(`Error al registrar ingreso: ${error.message}`);
      return false;
    }

    const saved = data as IngresoAlmacen;
    setIngresos((prev) => [
      {
        ...saved,
        codigo: saved.codigo ?? '',
        descripcion: saved.descripcion ?? '',
        und: saved.und ?? '',
        cant: Number(saved.cant) || 0,
        fecha_ingreso: saved.fecha_ingreso ?? '',
        documento_guia: saved.documento_guia ?? '',
      },
      ...prev,
    ]);
    return true;
  };

  const handleDeleteIngreso = async (id: number) => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser || !isAdmin) return;

    setActionError(null);
    const { error } = await supabase.from('ingresos_almacen').delete().eq('id', id);
    if (error) {
      setActionError(`Error al eliminar ingreso: ${error.message}`);
      return;
    }
    setSelectedIngresoIds((prev) => prev.filter((itemId) => itemId !== id));
    setIngresos((prev) => prev.filter((item) => item.id !== id));
  };

  const handleToggleSelectIngreso = (id: number) => {
    setSelectedIngresoIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAllIngresos = () => {
    const visibleIds = filteredIngresos.map((r) => r.id);
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedIngresoIds.includes(id));
    if (allSelected) {
      setSelectedIngresoIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIngresoIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleDeleteSelectedIngresos = async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser || !isAdmin || selectedIngresoIds.length === 0) {
      return;
    }

    setDeletingSelectedIngresos(true);
    setActionError(null);
    const deletedIds = new Set<number>();

    for (let i = 0; i < selectedIngresoIds.length; i += 200) {
      const chunk = selectedIngresoIds.slice(i, i + 200);
      const { error } = await supabase
        .from('ingresos_almacen')
        .delete()
        .in('id', chunk);

      if (error) {
        setActionError(`Error al eliminar ingresos seleccionados: ${error.message}`);
        break;
      }
      for (const id of chunk) deletedIds.add(id);
    }

    if (deletedIds.size > 0) {
      setIngresos((prev) => prev.filter((item) => !deletedIds.has(item.id)));
      setSelectedIngresoIds((prev) => prev.filter((id) => !deletedIds.has(id)));
    }
    setDeletingSelectedIngresos(false);
  };

  const handleDeleteMaterialRow = async (row: MaterialIsometrico) => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser || !isAdmin) return;

    setActionError(null);
    setRowSaving(row.id, true);
    const { error } = await supabase
      .from('materiales_isometrico')
      .delete()
      .eq('id', row.id);
    setRowSaving(row.id, false);

    if (error) {
      setActionError(`Error al eliminar fila ${row.id}: ${error.message}`);
      return;
    }

    setUnregisteredAlert((prev) => (prev?.rowId === row.id ? null : prev));
    setSelectedSalidaIds((prev) => prev.filter((itemId) => itemId !== row.id));
    setMaterials((prev) => prev.filter((item) => item.id !== row.id));
  };

  const handleToggleSelectSalida = (id: number) => {
    setSelectedSalidaIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAllSalidas = () => {
    const visibleIds = filteredMaterials.map((r) => r.id);
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedSalidaIds.includes(id));
    if (allSelected) {
      setSelectedSalidaIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedSalidaIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleDeleteSelectedSalidas = async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser || !isAdmin || selectedSalidaIds.length === 0) {
      return;
    }

    setDeletingSelectedSalidas(true);
    setActionError(null);
    const deletedIds = new Set<number>();

    for (let i = 0; i < selectedSalidaIds.length; i += 200) {
      const chunk = selectedSalidaIds.slice(i, i + 200);
      const { error } = await supabase
        .from('materiales_isometrico')
        .delete()
        .in('id', chunk);

      if (error) {
        setActionError(`Error al eliminar salidas seleccionadas: ${error.message}`);
        break;
      }
      for (const id of chunk) deletedIds.add(id);
    }

    if (deletedIds.size > 0) {
      setMaterials((prev) => prev.filter((item) => !deletedIds.has(item.id)));
      setSelectedSalidaIds((prev) => prev.filter((id) => !deletedIds.has(id)));
    }
    setDeletingSelectedSalidas(false);
  };

  const handleConfirmBulkClear = async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser || !isAdmin || !confirmAction) return;

    setConfirmLoading(true);
    setActionError(null);

    if (confirmAction === 'clear-salidas') {
      const { error } = await supabase
        .from('materiales_isometrico')
        .delete()
        .not('id', 'is', null);

      setConfirmLoading(false);
      if (error) {
        setActionError(`Error al vaciar salidas: ${error.message}`);
        setConfirmAction(null);
        return;
      }

      setMaterials([]);
      setSalidasSelectionMode(false);
      setSelectedSalidaIds([]);
      setUnregisteredAlert(null);
      setStockAlertMessage(null);
      setConfirmAction(null);
      return;
    }

    if (confirmAction === 'clear-ingresos') {
      const { error } = await supabase
        .from('ingresos_almacen')
        .delete()
        .not('id', 'is', null);

      setConfirmLoading(false);
      if (error) {
        setActionError(`Error al vaciar ingresos: ${error.message}`);
        setConfirmAction(null);
        return;
      }

      setIngresos([]);
      setIngresosSelectionMode(false);
      setSelectedIngresoIds([]);
      setStockAlertMessage(null);
      setConfirmAction(null);
    }
  };

  const handleOpenAddWorkerForDni = (rowId: number, dni: string) => {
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

  const hasSalidasFilters =
    Boolean(filterSalidaCodigo.trim()) ||
    Boolean(filterLinea.trim()) ||
    Boolean(filterDescripcion.trim()) ||
    Boolean(filterDni.trim()) ||
    filterEstado !== 'TODOS';

  const clearSalidasFilters = () => {
    setFilterSalidaCodigo('');
    setFilterLinea('');
    setFilterDescripcion('');
    setFilterDni('');
    setFilterEstado('TODOS');
  };

  const selectedMasterItems = useMemo(
    () => masterItems.filter((item) => selectedMasterKeys.includes(item.key)),
    [masterItems, selectedMasterKeys]
  );

  const handleToggleSelectMasterKey = (key: string) => {
    setSelectedMasterKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleSelectAllVisibleMaster = () => {
    const visibleKeys = filteredMasterItems.map((i) => i.key);
    setSelectedMasterKeys((prev) => Array.from(new Set([...prev, ...visibleKeys])));
  };

  const handleToggleSelectAllVisibleMaster = () => {
    const visibleKeys = filteredMasterItems.map((i) => i.key);
    const allSelected =
      visibleKeys.length > 0 && visibleKeys.every((k) => selectedMasterKeys.includes(k));
    if (allSelected) {
      setSelectedMasterKeys((prev) => prev.filter((k) => !visibleKeys.includes(k)));
    } else {
      setSelectedMasterKeys((prev) => Array.from(new Set([...prev, ...visibleKeys])));
    }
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
    <div className="min-h-screen bg-slate-100/80 text-slate-900 flex flex-col relative print-root-shell">
      {/* Subtle Centered Logo Watermark */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 flex items-center justify-center opacity-5 z-0 select-none overflow-hidden no-print"
      >
        <img
          src="/icon-512.png"
          alt=""
          className="w-[340px] h-[340px] sm:w-[460px] sm:h-[460px] object-contain rounded-3xl"
        />
      </div>

      {/* Enterprise Top Header */}
      <header className="relative z-20 bg-gradient-to-r from-[#0b1f33] via-[#0f2942] to-[#133654] text-white border-b-2 border-cyan-500/60 shadow-sm no-print">
        <div className="max-w-[1680px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/icon-512.png"
              alt="IEC Malvinas"
              className="w-9 h-9 rounded-lg border border-cyan-400/35 shadow-xs shrink-0 object-cover"
            />
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-white leading-tight truncate">
                Control de Materiales por Isométrico
              </h1>
              <p className="text-xs text-cyan-200/90 tracking-wide truncate">
                IEC CON PLANTA DE GAS MALVINAS
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setPendingDniRowId(null);
                setWorkersInitialDni('');
                setIsWorkersOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#173f63] hover:bg-[#1e507c] border border-cyan-500/35 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-cyan-300" />
              Base de Trabajadores
            </button>

            <button
              type="button"
              onClick={() => setIsImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0f2942] bg-cyan-50 hover:bg-white rounded-md shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-cyan-700" />
              Importar Materiales (Pegar desde Excel)
            </button>

            <button
              type="button"
              onClick={() =>
                exportWorkbookToXlsx({
                  masterItems,
                  ingresos,
                  salidas: materials,
                })
              }
              disabled={
                masterItems.length === 0 &&
                ingresos.length === 0 &&
                materials.length === 0
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/40 disabled:opacity-50 rounded-md shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar a Excel (.xlsx)
            </button>

            <PWAInstallButton variant="header" />

            {isAdmin && (
              <button
                type="button"
                onClick={() => setIsConfigOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-cyan-100 hover:bg-[#173f63] border border-cyan-500/35 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Database className="w-3.5 h-3.5 text-cyan-300" />
                Configurar Supabase
              </button>
            )}

            {/* Authenticated User, Change Password & Logout */}
            <div className="flex items-center gap-2.5 pl-3 ml-1 border-l border-cyan-500/35">
              <div className="text-right leading-tight">
                <div className="text-xs font-semibold text-white max-w-[180px] truncate">
                  {currentUser.nombre}
                </div>
                <div className="text-[11px] text-cyan-200 whitespace-nowrap">
                  {currentUser.rol === 'admin' ? 'Admin' : 'Operador'}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsChangePasswordOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-cyan-100 bg-[#173f63] hover:bg-[#1e507c] border border-cyan-500/35 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 text-cyan-300" />
                Cambiar contraseña
              </button>

              <button
                type="button"
                onClick={() => {
                  void handleSignOut();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0b1f33] hover:bg-[#071524] border border-cyan-500/35 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Cerrar sesión
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Navigation Tabs below the petroleum-navy header */}
      <nav
        aria-label="Módulos principales de almacén"
        className="relative z-20 bg-white/95 backdrop-blur-xs border-b border-slate-200 shadow-2xs no-print"
      >
        <div className="max-w-[1680px] mx-auto px-4 sm:px-6 flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('salidas')}
            className={`inline-flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'salidas'
                ? 'border-cyan-600 text-[#0f2942] bg-cyan-50/60'
                : 'border-transparent text-slate-600 hover:text-[#0f2942] hover:bg-slate-50'
            }`}
          >
            <Layers className="w-4 h-4 text-cyan-700" />
            SALIDAS (Isométricos)
            <span className="font-mono-tabular text-[11px] font-medium text-slate-500">
              ({materials.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ingresos')}
            className={`inline-flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'ingresos'
                ? 'border-cyan-600 text-[#0f2942] bg-cyan-50/60'
                : 'border-transparent text-slate-600 hover:text-[#0f2942] hover:bg-slate-50'
            }`}
          >
            <PackagePlus className="w-4 h-4 text-cyan-700" />
            INGRESOS DE ALMACÉN
            <span className="font-mono-tabular text-[11px] font-medium text-slate-500">
              ({ingresos.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('master')}
            className={`inline-flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'master'
                ? 'border-cyan-600 text-[#0f2942] bg-cyan-50/60'
                : 'border-transparent text-slate-600 hover:text-[#0f2942] hover:bg-slate-50'
            }`}
          >
            <PackageCheck className="w-4 h-4 text-cyan-700" />
            MASTER GENERAL (Stock)
            <span className="font-mono-tabular text-[11px] font-medium text-slate-500">
              ({masterItems.length})
            </span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('usuarios')}
              className={`inline-flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ml-auto ${
                activeTab === 'usuarios'
                  ? 'border-cyan-600 text-[#0f2942] bg-cyan-50/60'
                  : 'border-transparent text-slate-600 hover:text-[#0f2942] hover:bg-slate-50'
              }`}
            >
              <ShieldCheck className="w-4 h-4 text-cyan-700" />
              Usuarios
            </button>
          )}
        </div>
      </nav>

      <main className="relative z-10 flex-1 max-w-[1680px] w-full mx-auto px-4 sm:px-6 py-4 space-y-3.5 no-print">
        {/* Fetch / Action Error Banner */}
        {(fetchError || actionError) && (
          <div
            role="alert"
            className="bg-red-50/95 border border-red-300 rounded-lg shadow-xs px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-red-900"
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

        {/* TAB 1: SALIDAS (Isométricos) */}
        {activeTab === 'salidas' && (
          <>
            <QuickBarcodeDispatchBar
              isConfigured={isConfigured}
              isAdmin={isAdmin}
              masterItems={masterItems}
              materials={materials}
              distinctLineas={distinctLineas}
              onLookupWorker={handleLookupWorkerByDni}
              onRegisterBatchDispatch={handleBatchBarcodeDispatch}
              onOpenAddWorker={(dni) => {
                setPendingDniRowId(null);
                setWorkersInitialDni(dni);
                setIsWorkersOpen(true);
              }}
            />

            <section
              aria-label="Filtros de salidas isométricas"
              className="bg-white/95 backdrop-blur-[1px] border border-slate-200 rounded-lg shadow-sm p-3 flex flex-wrap items-end gap-3"
            >
              <div className="w-36 min-w-[130px]">
                <label
                  htmlFor="filter-salida-codigo"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  CODIGO
                </label>
                <input
                  id="filter-salida-codigo"
                  type="text"
                  value={filterSalidaCodigo}
                  onChange={(e) =>
                    setFilterSalidaCodigo(normalizeScannerSearch(e.target.value))
                  }
                  placeholder="MAT00001..."
                  className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                />
              </div>

              <div className="flex-1 min-w-[155px]">
                <label
                  htmlFor="filter-linea"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  Línea N°
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="filter-linea"
                    type="text"
                    list="lineas-isometrico-list"
                    value={filterLinea}
                    onChange={(e) => setFilterLinea(normalizeScannerSearch(e.target.value))}
                    placeholder="Filtrar Línea N°..."
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-cyan-600"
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
                    onChange={(e) =>
                      setFilterDescripcion(normalizeScannerSearch(e.target.value))
                    }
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
                  onChange={(e) => setFilterDni(normalizeScannerSearch(e.target.value))}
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
                          ? 'bg-cyan-700 text-white shadow-2xs'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 ml-auto">
                {hasSalidasFilters && (
                  <button
                    type="button"
                    onClick={clearSalidasFilters}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Limpiar filtros
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    void loadAllData();
                  }}
                  disabled={!isConfigured || loading}
                  title="Recargar datos desde Supabase"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Actualizar
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportSalidasToXlsx({
                      salidas: filteredMaterials,
                      masterItems,
                    })
                  }
                  disabled={!isConfigured || filteredMaterials.length === 0}
                  title="Exportar las filas visibles según los filtros activos a Excel (.xlsx)"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Exportar Salidas
                </button>
                {isAdmin && (
                  <ClearMenuButton
                    disabled={!isConfigured || loading || materials.length === 0}
                    isSelectionMode={salidasSelectionMode}
                    onClearAll={() => setConfirmAction('clear-salidas')}
                    onToggleSelectionMode={() => {
                      setSalidasSelectionMode((prev) => !prev);
                      setSelectedSalidaIds([]);
                    }}
                  />
                )}
              </div>
            </section>

            {/* Unboxed Summary & Visual Legend */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-slate-700">
              <div className="flex flex-wrap items-center gap-2.5 tabular-nums">
                <span>
                  Mostrando{' '}
                  <strong className="font-mono-tabular text-slate-950">
                    {salidasSummary.total}
                  </strong>{' '}
                  ítems
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Por retirar:{' '}
                  <strong className="font-mono-tabular text-emerald-900">
                    {salidasSummary.porRetirar}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Retirados:{' '}
                  <strong className="font-mono-tabular text-cyan-900">
                    {salidasSummary.retirados}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Total Cant. Retirada:{' '}
                  <strong className="font-mono-tabular text-[#0f2942]">
                    {formatQuantity(salidasSummary.totalRetirado)}
                  </strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 inline-block bg-emerald-100 border border-emerald-300 rounded-xs" />
                  POR RETIRAR
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 inline-block bg-sky-100 border border-sky-300 rounded-xs" />
                  RETIRADO
                </span>
              </div>
            </div>

            {/* Stock Exceeded Alert Banner */}
            {(stockAlertMessage || negativeStockItems.length > 0) && (
              <div
                role="alert"
                className="bg-red-50 border border-red-300 rounded-md px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-red-900"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">
                      {stockAlertMessage ||
                        `Alerta de Stock: Hay ${negativeStockItems.length} material(es) cuya suma de retiros supera el STOCK ACTUAL disponible en Master General.`}
                    </p>
                    {negativeStockItems.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-red-800">
                        Revisa las celdas marcadas en rojo o consulta la pestaña{' '}
                        <button
                          type="button"
                          onClick={() => setActiveTab('master')}
                          className="underline font-semibold cursor-pointer"
                        >
                          MASTER GENERAL (Stock)
                        </button>
                        .
                      </p>
                    )}
                  </div>
                </div>
                {stockAlertMessage && (
                  <button
                    type="button"
                    onClick={() => setStockAlertMessage(null)}
                    aria-label="Descartar alerta de stock"
                    className="p-1 text-red-700 hover:text-red-950 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}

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
                    <strong className="font-mono-tabular">
                      {unregisteredAlert.dni}
                    </strong>{' '}
                    no está registrado en la tabla{' '}
                    <span className="font-mono-tabular">trabajadores</span>.
                  </span>
                </div>
                <div className="flex items-center gap-2">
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

            {isAdmin && salidasSelectionMode && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-red-50 border border-red-200 rounded-md text-xs text-red-900">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">Modo eliminar 1 x 1 activo:</span>
                  <span>
                    haz clic en el tacho de cada fila o marca casillas para borrar sin recargar.
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {selectedSalidaIds.length > 0 && (
                    <button
                      type="button"
                      disabled={deletingSelectedSalidas}
                      onClick={() => {
                        void handleDeleteSelectedSalidas();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded transition-colors cursor-pointer"
                    >
                      {deletingSelectedSalidas && (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      )}
                      Eliminar seleccionados ({selectedSalidaIds.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSalidasSelectionMode(false);
                      setSelectedSalidaIds([]);
                    }}
                    className="px-2.5 py-1 text-[11px] font-medium text-red-900 hover:bg-red-100 border border-red-300 rounded cursor-pointer"
                  >
                    Salir
                  </button>
                </div>
              </div>
            )}

            <MaterialsTable
              rows={filteredMaterials}
              totalCount={materials.length}
              loading={loading}
              isConfigured={isConfigured}
              isAdmin={isAdmin}
              selectionMode={salidasSelectionMode}
              selectedIds={selectedSalidaIds}
              savingRowIds={savingRowIds}
              stockByDesc={stockByDesc}
              onUpdateCantRet={handleUpdateCantRet}
              onLookupDni={handleLookupDni}
              onChangeEstado={handleChangeEstado}
              onAssignCodigo={handleAssignCodigoToRow}
              onUpdateFechaRetiro={handleUpdateFechaRetiro}
              onDeleteRow={isAdmin ? handleDeleteMaterialRow : undefined}
              onToggleSelectRow={handleToggleSelectSalida}
              onToggleSelectAll={handleToggleSelectAllSalidas}
              onOpenImport={() => setIsImportOpen(true)}
              onOpenConfig={() => setIsConfigOpen(true)}
              onClearFilters={clearSalidasFilters}
            />
          </>
        )}

        {/* TAB 2: INGRESOS DE ALMACÉN */}
        {activeTab === 'ingresos' && (
          <>
            <section
              aria-label="Filtros y acciones de ingresos de almacén"
              className="bg-white/95 backdrop-blur-[1px] border border-slate-200 rounded-lg shadow-sm p-3 flex flex-wrap items-end justify-between gap-3"
            >
              <div className="flex-1 min-w-[260px] max-w-lg">
                <label
                  htmlFor="filter-ingresos"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  Buscar por CODIGO, Descripción o Documento / Guía
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="filter-ingresos"
                    type="text"
                    value={filterIngresoSearch}
                    onChange={(e) =>
                      setFilterIngresoSearch(normalizeScannerSearch(e.target.value))
                    }
                    placeholder="Buscar código, descripción o guía..."
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {filterIngresoSearch.trim() && (
                  <button
                    type="button"
                    onClick={() => setFilterIngresoSearch('')}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Limpiar
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsImportIngresosOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Importar Ingresos (Pegar desde Excel)
                </button>

                <button
                  type="button"
                  onClick={() => {
                    void loadAllData();
                  }}
                  disabled={!isConfigured || loading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Actualizar
                </button>
              </div>
            </section>

            <div className="flex flex-wrap items-center gap-2.5 px-1 text-xs text-slate-600 tabular-nums">
              <span>
                Registros de ingreso:{' '}
                <strong className="font-mono-tabular text-slate-900">
                  {ingresosSummary.count}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Suma total ingresada (filtrada):{' '}
                <strong className="font-mono-tabular text-slate-900">
                  {formatQuantity(ingresosSummary.totalCant)}
                </strong>
              </span>
            </div>

            <IngresosTable
              rows={filteredIngresos}
              totalCount={ingresos.length}
              loading={loading}
              isAdmin={isAdmin}
              selectionMode={ingresosSelectionMode}
              selectedIds={selectedIngresoIds}
              deletingSelected={deletingSelectedIngresos}
              onAddSingle={handleAddSingleIngreso}
              onDeleteIngreso={handleDeleteIngreso}
              onToggleSelectionMode={() => {
                setIngresosSelectionMode((prev) => !prev);
                setSelectedIngresoIds([]);
              }}
              onToggleSelectRow={handleToggleSelectIngreso}
              onToggleSelectAll={handleToggleSelectAllIngresos}
              onDeleteSelected={handleDeleteSelectedIngresos}
              onClearAll={() => setConfirmAction('clear-ingresos')}
              onOpenImport={() => setIsImportIngresosOpen(true)}
              onClearFilters={() => setFilterIngresoSearch('')}
            />
          </>
        )}

        {/* TAB 3: MASTER GENERAL (Stock) */}
        {activeTab === 'master' && (
          <>
            <section
              aria-label="Filtros de Master General"
              className="bg-white/95 backdrop-blur-[1px] border border-slate-200 rounded-lg shadow-sm p-3 flex flex-wrap items-end gap-3"
            >
              <div className="flex-1 min-w-[240px]">
                <label
                  htmlFor="filter-master"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  Buscar material por CODIGO o Descripción
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="filter-master"
                    type="text"
                    value={filterMasterSearch}
                    onChange={(e) =>
                      setFilterMasterSearch(normalizeScannerSearch(e.target.value))
                    }
                    placeholder="Buscar por código o descripción..."
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                  />
                </div>
              </div>

              <div>
                <span className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Estado de Stock
                </span>
                <div className="inline-flex items-center bg-slate-100 p-0.5 rounded border border-slate-300">
                  {(
                    [
                      { value: 'TODOS', label: 'Todos' },
                      { value: 'CON STOCK', label: 'CON STOCK' },
                      { value: 'STOCK BAJO', label: 'STOCK BAJO' },
                      { value: 'SIN STOCK', label: 'SIN STOCK' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setFilterMasterEstado(opt.value)}
                      className={`px-3 py-1 text-xs font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        filterMasterEstado === opt.value
                          ? 'bg-cyan-700 text-white shadow-2xs'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 ml-auto">
                {(filterMasterSearch.trim() || filterMasterEstado !== 'TODOS') && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterMasterSearch('');
                      setFilterMasterEstado('TODOS');
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Limpiar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    void loadAllData();
                  }}
                  disabled={!isConfigured || loading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Actualizar
                </button>
              </div>
            </section>

            <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-slate-600 tabular-nums">
              <div className="flex flex-wrap items-center gap-2.5">
                <span>
                  Materiales consolidados:{' '}
                  <strong className="font-mono-tabular text-slate-900">
                    {masterSummary.total}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Con stock:{' '}
                  <strong className="font-mono-tabular text-green-900">
                    {masterSummary.conStock}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Stock bajo:{' '}
                  <strong className="font-mono-tabular text-amber-900">
                    {masterSummary.stockBajo}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Sin stock:{' '}
                  <strong className="font-mono-tabular text-red-800">
                    {masterSummary.sinStock}
                  </strong>
                </span>
              </div>

              {/* A4 Barcode Print Selection Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={filteredMasterItems.length === 0}
                  onClick={handleSelectAllVisibleMaster}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#1e3a5f] bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  Seleccionar Todos
                </button>

                <button
                  type="button"
                  disabled={selectedMasterKeys.length === 0}
                  onClick={() => setSelectedMasterKeys([])}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  Limpiar Selección
                </button>

                <button
                  type="button"
                  disabled={selectedMasterItems.length === 0}
                  onClick={() => setIsA4PreviewOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimir Etiquetas 75×43 ({selectedMasterItems.length} seleccionadas)
                </button>
              </div>
            </div>

            <MasterStockTable
              items={filteredMasterItems}
              totalCount={masterItems.length}
              loading={loading}
              selectedKeys={selectedMasterKeys}
              onToggleSelectKey={handleToggleSelectMasterKey}
              onToggleSelectAllVisible={handleToggleSelectAllVisibleMaster}
              onOpenBarcode={setBarcodeItem}
              onClearFilters={() => {
                setFilterMasterSearch('');
                setFilterMasterEstado('TODOS');
              }}
            />
          </>
        )}
        {/* TAB 4: USUARIOS (Solo Administrador) */}
        {isAdmin && activeTab === 'usuarios' && (
          <UsersPanel isAdmin={isAdmin} isConfigured={isConfigured} />
        )}
      </main>

      <BarcodeLabelModal
        item={barcodeItem}
        onClose={() => setBarcodeItem(null)}
      />

      <BarcodeA4PrintModal
        isOpen={isA4PreviewOpen}
        items={selectedMasterItems}
        onClose={() => setIsA4PreviewOpen(false)}
      />

      {/* Operational & Personal Modals (Admin y Operador) */}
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
        onImported={loadAllData}
      />

      <ImportIngresosModal
        isOpen={isImportIngresosOpen}
        existingIngresos={ingresos}
        onClose={() => setIsImportIngresosOpen(false)}
        onImported={loadAllData}
      />

      <ChangePasswordModal
        isOpen={isChangePasswordOpen}
        userName={currentUser.nombre}
        userEmail={currentUser.email}
        onClose={() => setIsChangePasswordOpen(false)}
      />

      {/* Admin-only Critical Configuration & Bulk Clear Modals */}
      {isAdmin && (
        <>
          <SupabaseConfigModal
            isOpen={isConfigOpen}
            onClose={() => setIsConfigOpen(false)}
            onConfigured={() => setConfigVersion((v) => v + 1)}
          />

          <ConfirmModal
            isOpen={confirmAction !== null}
            loading={confirmLoading}
            title={
              confirmAction === 'clear-salidas'
                ? 'Vaciar Salidas / Ejemplos'
                : 'Vaciar Todos los Ingresos'
            }
            description={
              confirmAction === 'clear-salidas'
                ? `¿Estás seguro de eliminar permanentemente los ${materials.length} registro(s) actuales de la tabla SALIDAS (Isométricos) en Supabase? Esta acción no se puede deshacer.`
                : `¿Estás seguro de eliminar permanentemente los ${ingresos.length} registro(s) actuales de INGRESOS DE ALMACÉN en Supabase? El stock en Master General se recalculará automáticamente y esta acción no se puede deshacer.`
            }
            confirmLabel={
              confirmAction === 'clear-salidas'
                ? 'Sí, vaciar salidas'
                : 'Sí, vaciar ingresos'
            }
            onConfirm={handleConfirmBulkClear}
            onCancel={() => {
              if (!confirmLoading) setConfirmAction(null);
            }}
          />
        </>
      )}

      <OfflineIndicator />
    </div>
  );
}

export default App;
