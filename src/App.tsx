import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertTriangle,
  Check,
  CheckSquare,
  ClipboardList,
  Copy,
  Database,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  FileText,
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
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AuditHistoryPanel } from './components/AuditHistoryPanel';
import { BackupRestoreModal } from './components/BackupRestoreModal';
import { BarcodeA4PrintModal } from './components/BarcodeA4PrintModal';
import { BarcodeLabelModal } from './components/BarcodeLabelModal';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { ClearMenuButton } from './components/ClearMenuButton';
import { ConfirmModal } from './components/ConfirmModal';
import {
  EditIngresoModal,
  type EditIngresoUpdates,
} from './components/EditIngresoModal';
import { ImportIngresosModal } from './components/ImportIngresosModal';
import { ImportMaterialsModal } from './components/ImportMaterialsModal';
import { IngresosTable } from './components/IngresosTable';
import { KardexPersonalModal } from './components/KardexPersonalModal';
import { LoginScreen } from './components/LoginScreen';
import { MasterStockTable } from './components/MasterStockTable';
import { MaterialsTable } from './components/MaterialsTable';
import {
  PhysicalVerificationBar,
  type EstadoFisicoFilter,
} from './components/PhysicalVerificationBar';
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
  PROYECTOS_SETUP_SQL,
} from './lib/supabaseClient';
import {
  DEFAULT_PROJECT,
  getProjectMeta,
  PROJECTS,
  projectSupportsTagSerie,
  type AuthSessionProfile,
  type EstadoMaterial,
  type EstadoStock,
  type HistorialAuditoria,
  type IngresoAlmacen,
  type MainWorkspaceTab,
  type MasterStockItem,
  type MaterialIsometrico,
  type NewIngresoInput,
  type ProjectCode,
  type Trabajador,
} from './types/database';
import {
  buildFullBackupPayload,
  checkTodayCloudBackupExists,
  getBackupFilename,
  getLastBackupInfo,
  markLocalBackupCompleted,
  saveDailySnapshotToSupabase,
  triggerJsonDownload,
  type LastBackupInfo,
} from './utils/backupService';
import {
  isSchemaMissingError,
  recordAuditEvents,
  resolveUserDisplayName,
  type AuditEntryDraft,
} from './utils/auditLogger';
import {
  fetchDatabaseCodeContext,
  formatMatCode,
  resolveSequentialCodesForBatch,
} from './utils/codeGenerator';
import {
  combinePeruDateWithCurrentTime,
  compareByCodigoNatural,
  compareByFechaSalidaDesc,
  exportSalidasToXlsx,
  exportWorkbookToXlsx,
  findMasterItemByCode,
  formatFechaRetiro,
  formatQuantity,
  getPeruTodayYmd,
  matchesCodigoQuery,
  normalizeScannerSearch,
  replaceDatePreservingTime,
  type CodigoSortDirection,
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
  const [activeProject, setActiveProject] = useState<ProjectCode>(DEFAULT_PROJECT);
  const [activeTab, setActiveTab] = useState<MainWorkspaceTab>('salidas');
  const projectMeta = useMemo(() => getProjectMeta(activeProject), [activeProject]);
  const showTagSerie = useMemo(
    () => projectSupportsTagSerie(activeProject),
    [activeProject]
  );

  // Auth & Role State
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [currentUser, setCurrentUser] = useState<AuthSessionProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Materials (Salidas), Ingresos & Audit State
  const [materials, setMaterials] = useState<MaterialIsometrico[]>([]);
  const [ingresos, setIngresos] = useState<IngresoAlmacen[]>([]);
  const [auditLogs, setAuditLogs] = useState<HistorialAuditoria[]>([]);
  const [missingAuditSchema, setMissingAuditSchema] = useState<boolean>(false);
  const [missingProjectSchema, setMissingProjectSchema] = useState<boolean>(false);
  const [copiedProjectSql, setCopiedProjectSql] = useState<boolean>(false);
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
  const [filterMasterEstadoFisico, setFilterMasterEstadoFisico] =
    useState<EstadoFisicoFilter>('TODOS');
  const [duplicateLockedKey, setDuplicateLockedKey] = useState<string | null>(null);
  const [isResetFisicoConfirmOpen, setIsResetFisicoConfirmOpen] = useState<boolean>(false);
  const [resetFisicoLoading, setResetFisicoLoading] = useState<boolean>(false);
  const [masterDeleteTargets, setMasterDeleteTargets] = useState<MasterStockItem[] | null>(
    null
  );
  const [masterDeleteLoading, setMasterDeleteLoading] = useState<boolean>(false);

  // Sorting: SALIDAS defaults to newest first (fecha_desc); INGRESOS & MASTER default to CODIGO asc
  const [salidasSortBy, setSalidasSortBy] = useState<'fecha_desc' | 'codigo'>('fecha_desc');
  const [salidasCodigoSort, setSalidasCodigoSort] = useState<CodigoSortDirection>('asc');
  const [ingresosCodigoSort, setIngresosCodigoSort] = useState<CodigoSortDirection>('asc');
  const [masterCodigoSort, setMasterCodigoSort] = useState<CodigoSortDirection>('asc');

  // Modals
  const [isConfigOpen, setIsConfigOpen] = useState<boolean>(false);
  const [isWorkersOpen, setIsWorkersOpen] = useState<boolean>(false);
  const [workersInitialDni, setWorkersInitialDni] = useState<string>('');
  const [pendingDniRowId, setPendingDniRowId] = useState<number | null>(null);
  const [isImportOpen, setIsImportOpen] = useState<boolean>(false);
  const [isImportIngresosOpen, setIsImportIngresosOpen] = useState<boolean>(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState<boolean>(false);
  const [isBackupOpen, setIsBackupOpen] = useState<boolean>(false);
  const [isKardexOpen, setIsKardexOpen] = useState<boolean>(false);
  const [editingIngreso, setEditingIngreso] = useState<IngresoAlmacen | null>(null);
  const [lastBackupInfo, setLastBackupInfo] = useState<LastBackupInfo>(() =>
    getLastBackupInfo()
  );
  const autoBackupKeyRef = useRef<string>('');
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
    if (!isAdmin && (activeTab === 'usuarios' || activeTab === 'auditoria')) {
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
      setAuditLogs([]);
      setFetchError(null);
      setMissingProjectSchema(false);
      return;
    }

    setLoading(true);
    setFetchError(null);
    let schemaMissingDetected = false;
    let projectSchemaMissingDetected = false;

    const isProyectoColumnMissing = (err: { code?: string; message?: string } | null | undefined) => {
      if (!err || !isSchemaMissingError(err)) return false;
      return (err.message ?? '').toLowerCase().includes('proyecto');
    };

    const isIngresoMetaColumnMissing = (
      err: { code?: string; message?: string } | null | undefined
    ) => {
      if (!err || !isSchemaMissingError(err)) return false;
      const msg = (err.message ?? '').toLowerCase();
      return (
        msg.includes('tag') ||
        msg.includes('serie') ||
        msg.includes('ubicacion') ||
        msg.includes('estado_fisico') ||
        msg.includes('fecha_verificacion_fisica')
      );
    };

    const [matInitial, ingInitial, auditInitial] = await Promise.all([
      supabase
        .from('materiales_isometrico')
        .select(
          'id, proyecto, hoja, linea_n, item_marl, diametro_size, descripcion, categoria, cantidad_soli, unidad, cant_ret, dni, nombre, cargo, fecha_retiro, estado, usuario_registro, tipo_movimiento, firma_recepcion, firma_timestamp, created_at'
        )
        .eq('proyecto', activeProject)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false }),
      supabase
        .from('ingresos_almacen')
        .select(
          'id, proyecto, codigo, descripcion, und, cant, tag, serie, ubicacion, estado_fisico, fecha_verificacion_fisica, fecha_ingreso, documento_guia, usuario_registro, tipo_movimiento, created_at'
        )
        .eq('proyecto', activeProject)
        .order('id', { ascending: false }),
      supabase
        .from('historial_auditoria')
        .select(
          'id, proyecto, fecha_hora, usuario_nombre, usuario_correo, tipo_movimiento, detalle, created_at'
        )
        .eq('proyecto', activeProject)
        .order('id', { ascending: false })
        .limit(1000),
    ]);

    let matRes = matInitial;
    if (matInitial.error && isSchemaMissingError(matInitial.error)) {
      if (isProyectoColumnMissing(matInitial.error)) {
        projectSchemaMissingDetected = true;
      } else {
        schemaMissingDetected = true;
        matRes = (await supabase
          .from('materiales_isometrico')
          .select(
            'id, proyecto, hoja, linea_n, item_marl, diametro_size, descripcion, categoria, cantidad_soli, unidad, cant_ret, dni, nombre, cargo, fecha_retiro, estado, usuario_registro, tipo_movimiento, created_at'
          )
          .eq('proyecto', activeProject)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })) as typeof matInitial;

        if (matRes.error && isSchemaMissingError(matRes.error)) {
          if (isProyectoColumnMissing(matRes.error)) {
            projectSchemaMissingDetected = true;
          } else {
            matRes = (await supabase
              .from('materiales_isometrico')
              .select(
                'id, proyecto, hoja, linea_n, item_marl, diametro_size, descripcion, categoria, cantidad_soli, unidad, cant_ret, dni, nombre, cargo, fecha_retiro, estado, created_at'
              )
              .eq('proyecto', activeProject)
              .order('created_at', { ascending: false })
              .order('id', { ascending: false })) as typeof matInitial;
          }
        }
      }
    }

    let ingRes = ingInitial;
    if (ingInitial.error && isSchemaMissingError(ingInitial.error)) {
      if (isProyectoColumnMissing(ingInitial.error)) {
        projectSchemaMissingDetected = true;
      } else {
        const missingMeta = isIngresoMetaColumnMissing(ingInitial.error);
        if (missingMeta) {
          projectSchemaMissingDetected = true;
          ingRes = (await supabase
            .from('ingresos_almacen')
            .select(
              'id, proyecto, codigo, descripcion, und, cant, tag, serie, ubicacion, fecha_ingreso, documento_guia, usuario_registro, tipo_movimiento, created_at'
            )
            .eq('proyecto', activeProject)
            .order('id', { ascending: false })) as typeof ingInitial;
          if (ingRes.error && isSchemaMissingError(ingRes.error)) {
            ingRes = (await supabase
              .from('ingresos_almacen')
              .select(
                'id, proyecto, codigo, descripcion, und, cant, fecha_ingreso, documento_guia, usuario_registro, tipo_movimiento, created_at'
              )
              .eq('proyecto', activeProject)
              .order('id', { ascending: false })) as typeof ingInitial;
          }
        } else {
          schemaMissingDetected = true;
          ingRes = (await supabase
            .from('ingresos_almacen')
            .select(
              'id, proyecto, codigo, descripcion, und, cant, tag, serie, ubicacion, estado_fisico, fecha_verificacion_fisica, fecha_ingreso, documento_guia, created_at'
            )
            .eq('proyecto', activeProject)
            .order('id', { ascending: false })) as typeof ingInitial;
        }

        if (ingRes.error && isSchemaMissingError(ingRes.error)) {
          if (isProyectoColumnMissing(ingRes.error)) {
            projectSchemaMissingDetected = true;
          } else {
            if (isIngresoMetaColumnMissing(ingRes.error)) {
              projectSchemaMissingDetected = true;
            } else {
              schemaMissingDetected = true;
            }
            ingRes = (await supabase
              .from('ingresos_almacen')
              .select(
                'id, proyecto, codigo, descripcion, und, cant, fecha_ingreso, documento_guia, created_at'
              )
              .eq('proyecto', activeProject)
              .order('id', { ascending: false })) as typeof ingInitial;
          }
        }
      }
    }

    const errors: string[] = [];

    if (matRes.error) {
      if (isProyectoColumnMissing(matRes.error)) {
        projectSchemaMissingDetected = true;
      } else {
        errors.push(`materiales_isometrico: ${matRes.error.message}`);
      }
      setMaterials([]);
    } else {
      const normalizedMat: MaterialIsometrico[] = (
        (matRes.data ?? []) as MaterialIsometrico[]
      ).map((item) => ({
        ...item,
        proyecto: item.proyecto ?? activeProject,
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
        usuario_registro: item.usuario_registro ?? '',
        tipo_movimiento: item.tipo_movimiento ?? '',
        firma_recepcion: item.firma_recepcion ?? '',
        firma_timestamp: item.firma_timestamp ?? '',
      }));
      setMaterials(normalizedMat);
    }

    if (ingRes.error) {
      if (isProyectoColumnMissing(ingRes.error)) {
        projectSchemaMissingDetected = true;
      } else {
        errors.push(`ingresos_almacen: ${ingRes.error.message}`);
      }
      setIngresos([]);
    } else {
      const normalizedIng: IngresoAlmacen[] = (
        (ingRes.data ?? []) as IngresoAlmacen[]
      ).map((item) => ({
        ...item,
        proyecto: item.proyecto ?? activeProject,
        codigo: item.codigo ?? '',
        descripcion: item.descripcion ?? '',
        und: item.und ?? '',
        cant: Number(item.cant) || 0,
        tag: item.tag ?? '',
        serie: item.serie ?? '',
        ubicacion: item.ubicacion ?? '',
        estado_fisico:
          item.estado_fisico === 'VERIFICADO FÍSICAMENTE'
            ? 'VERIFICADO FÍSICAMENTE'
            : 'POR UBICAR',
        fecha_verificacion_fisica: item.fecha_verificacion_fisica ?? '',
        fecha_ingreso: item.fecha_ingreso ?? '',
        documento_guia: item.documento_guia ?? '',
        usuario_registro: item.usuario_registro ?? '',
        tipo_movimiento: item.tipo_movimiento ?? '',
      }));
      setIngresos(normalizedIng);
    }

    if (auditInitial.error) {
      if (isProyectoColumnMissing(auditInitial.error)) {
        projectSchemaMissingDetected = true;
      } else if (isSchemaMissingError(auditInitial.error)) {
        schemaMissingDetected = true;
      }
      setAuditLogs([]);
    } else {
      setAuditLogs((auditInitial.data ?? []) as HistorialAuditoria[]);
    }

    setMissingAuditSchema(schemaMissingDetected);
    setMissingProjectSchema(projectSchemaMissingDetected);

    if (errors.length > 0) {
      setFetchError(
        `No se pudieron cargar datos (${errors.join(' | ')}). Verifica el Script SQL en "Configurar Supabase".`
      );
    }

    setLoading(false);
  }, [currentUser, activeProject]);

  useEffect(() => {
    if (currentUser) {
      void loadAllData();
    } else {
      setMaterials([]);
      setIngresos([]);
      setAuditLogs([]);
    }
  }, [currentUser, loadAllData, configVersion]);

  // Automatic daily local JSON download & Supabase 7-day snapshot on open/login
  useEffect(() => {
    if (!currentUser || !isConfigured) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const todayYmd = getPeruTodayYmd();
    const runKey = `${currentUser.id}::${todayYmd}`;
    if (autoBackupKeyRef.current === runKey) return;
    autoBackupKeyRef.current = runKey;

    const runDailyAutoBackup = async () => {
      try {
        const localInfo = getLastBackupInfo();
        setLastBackupInfo(localInfo);

        if (!localInfo.isToday) {
          const { payload } = await buildFullBackupPayload(supabase, currentUser);
          triggerJsonDownload(payload, getBackupFilename(payload.fecha));
          const updated = markLocalBackupCompleted(payload.fecha);
          setLastBackupInfo(updated);
          await saveDailySnapshotToSupabase(supabase, payload);
          return;
        }

        const cloudCheck = await checkTodayCloudBackupExists(supabase, todayYmd);
        if (!cloudCheck.missingTable && !cloudCheck.exists) {
          const { payload } = await buildFullBackupPayload(supabase, currentUser);
          await saveDailySnapshotToSupabase(supabase, payload);
        }
      } catch {
        // Auto-backup failures must never block normal warehouse operations
      }
    };

    void runDailyAutoBackup();
  }, [currentUser, isConfigured, configVersion]);

  const handleSignOut = async () => {
    const supabase = getSupabaseClient();
    setIsConfigOpen(false);
    setIsWorkersOpen(false);
    setIsImportOpen(false);
    setIsImportIngresosOpen(false);
    setIsChangePasswordOpen(false);
    setIsBackupOpen(false);
    setIsKardexOpen(false);
    setEditingIngreso(null);
    autoBackupKeyRef.current = '';
    setActiveTab('salidas');
    setBarcodeItem(null);
    setSelectedMasterKeys([]);
    setDuplicateLockedKey(null);
    setIsResetFisicoConfirmOpen(false);
    setMasterDeleteTargets(null);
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

  const handleSelectProject = (nextProject: ProjectCode) => {
    if (nextProject === activeProject) return;
    setActiveProject(nextProject);
    setMaterials([]);
    setIngresos([]);
    setAuditLogs([]);
    setEditingIngreso(null);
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
    setFilterSalidaCodigo('');
    setFilterLinea('');
    setFilterDescripcion('');
    setFilterDni('');
    setFilterEstado('TODOS');
    setFilterIngresoSearch('');
    setFilterMasterSearch('');
    setFilterMasterEstado('TODOS');
    setFilterMasterEstadoFisico('TODOS');
    setDuplicateLockedKey(null);
    setIsResetFisicoConfirmOpen(false);
    setMasterDeleteTargets(null);
  };

  const handleCopyProjectSql = async () => {
    try {
      await navigator.clipboard.writeText(PROYECTOS_SETUP_SQL);
      setCopiedProjectSql(true);
      window.setTimeout(() => setCopiedProjectSql(false), 2400);
    } catch {
      // No-op
    }
  };

  const logAudit = useCallback(
    async (entries: AuditEntryDraft[]) => {
      const supabase = getSupabaseClient();
      if (!supabase || !currentUser || entries.length === 0) return;

      const res = await recordAuditEvents(
        supabase,
        currentUser,
        activeProject,
        entries
      );
      if (res.missingTable) {
        if ((res.error ?? '').toLowerCase().includes('proyecto')) {
          setMissingProjectSchema(true);
        } else {
          setMissingAuditSchema(true);
        }
      }
      if (res.inserted.length > 0) {
        setMissingAuditSchema(false);
        setAuditLogs((prev) => [...res.inserted.slice().reverse(), ...prev]);
      }
    },
    [currentUser, activeProject]
  );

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

    return materials
      .filter((row) => {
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
      })
      .sort((a, b) => {
        if (salidasSortBy === 'codigo') {
          const codeA = stockByDesc.get(normalizeMaterialText(a.descripcion))?.codigo ?? '';
          const codeB = stockByDesc.get(normalizeMaterialText(b.descripcion))?.codigo ?? '';
          const cmp = compareByCodigoNatural(codeA, codeB, salidasCodigoSort);
          if (cmp !== 0) return cmp;
          return compareByFechaSalidaDesc(a, b);
        }
        return compareByFechaSalidaDesc(a, b);
      });
  }, [
    materials,
    stockByDesc,
    filterSalidaCodigo,
    filterLinea,
    filterDescripcion,
    filterDni,
    filterEstado,
    salidasSortBy,
    salidasCodigoSort,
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
    const list = !q
      ? ingresos
      : ingresos.filter(
          (row) =>
            matchesCodigoQuery(row.codigo, q) ||
            row.descripcion.toLowerCase().includes(q) ||
            (row.ubicacion ?? '').toLowerCase().includes(q) ||
            row.documento_guia.toLowerCase().includes(q) ||
            (showTagSerie &&
              ((row.tag ?? '').toLowerCase().includes(q) ||
                (row.serie ?? '').toLowerCase().includes(q)))
        );
    return [...list].sort((a, b) => {
      const cmp = compareByCodigoNatural(a.codigo, b.codigo, ingresosCodigoSort);
      if (cmp !== 0) return cmp;
      return a.id - b.id;
    });
  }, [ingresos, filterIngresoSearch, showTagSerie, ingresosCodigoSort]);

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
    return masterItems
      .filter((item) => {
        if (filterMasterEstado !== 'TODOS' && item.estadoStock !== filterMasterEstado) {
          return false;
        }
        if (filterMasterEstadoFisico !== 'TODOS') {
          if (item.stockActual <= 0 || item.estadoStock === 'SIN STOCK') {
            return false;
          }
          const itemFisico = item.estadoFisico ?? 'POR UBICAR';
          if (itemFisico !== filterMasterEstadoFisico) {
            return false;
          }
        }
        if (
          q &&
          !matchesCodigoQuery(item.codigo, q) &&
          !item.descripcion.toLowerCase().includes(q) &&
          !(item.ubicacion ?? '').toLowerCase().includes(q) &&
          !(
            showTagSerie &&
            ((item.tag ?? '').toLowerCase().includes(q) ||
              (item.serie ?? '').toLowerCase().includes(q))
          )
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const cmp = compareByCodigoNatural(a.codigo, b.codigo, masterCodigoSort);
        if (cmp !== 0) return cmp;
        return a.descripcion.localeCompare(b.descripcion);
      });
  }, [
    masterItems,
    filterMasterSearch,
    filterMasterEstado,
    filterMasterEstadoFisico,
    showTagSerie,
    masterCodigoSort,
  ]);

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

  const updateMaterialRowWithTrace = async (
    rowId: number,
    baseUpdates: Record<string, unknown>,
    usuarioRegistro: string,
    tipoMovimiento: string
  ) => {
    const supabase = getSupabaseClient();
    if (!supabase) return { error: new Error('Sin conexión a Supabase') };

    const fullUpdates = {
      ...baseUpdates,
      usuario_registro: usuarioRegistro,
      tipo_movimiento: tipoMovimiento,
    };

    const res = await supabase
      .from('materiales_isometrico')
      .update(fullUpdates)
      .eq('id', rowId);

    if (res.error && isSchemaMissingError(res.error)) {
      setMissingAuditSchema(true);
      return supabase
        .from('materiales_isometrico')
        .update(baseUpdates)
        .eq('id', rowId);
    }
    return res;
  };

  const handleUpdateCantRet = async (
    row: MaterialIsometrico,
    nextCantRet: number
  ) => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return;

    setActionError(null);
    const previousCantRet = row.cant_ret;
    const previousUsuario = row.usuario_registro;
    const previousTipo = row.tipo_movimiento;
    const userDisplay = resolveUserDisplayName(currentUser);
    const tipoMov = 'EDICIÓN DE SALIDA';

    checkStockOnWithdrawal(row, nextCantRet, row.estado);

    setMaterials((prev) =>
      prev.map((m) =>
        m.id === row.id
          ? {
              ...m,
              cant_ret: nextCantRet,
              usuario_registro: userDisplay,
              tipo_movimiento: tipoMov,
            }
          : m
      )
    );
    setRowSaving(row.id, true);

    const { error } = await updateMaterialRowWithTrace(
      row.id,
      { cant_ret: nextCantRet },
      userDisplay,
      tipoMov
    );

    setRowSaving(row.id, false);

    if (error) {
      setMaterials((prev) =>
        prev.map((m) =>
          m.id === row.id
            ? {
                ...m,
                cant_ret: previousCantRet,
                usuario_registro: previousUsuario,
                tipo_movimiento: previousTipo,
              }
            : m
        )
      );
      setActionError(`Error al guardar CANT.RET. en fila ${row.id}: ${error.message}`);
      return;
    }

    const code = stockByDesc.get(normalizeMaterialText(row.descripcion))?.codigo || '';
    await logAudit([
      {
        tipo_movimiento: tipoMov,
        detalle: `Edición cantidad retirada: ${code ? `[${code}] ` : ''}${row.descripcion} · Cant: ${formatQuantity(
          previousCantRet
        )} -> ${formatQuantity(nextCantRet)} ${row.unidad}${
          row.linea_n ? ` · Línea: ${row.linea_n}` : ''
        }`,
      },
    ]);
  };

  const applyWorkerToRow = async (
    rowId: number,
    worker: Pick<Trabajador, 'dni' | 'nombre' | 'cargo'>
  ) => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return;

    const fechaActual = formatFechaRetiro(new Date());
    const userDisplay = resolveUserDisplayName(currentUser);
    const tipoMov = 'SALIDA / DESPACHO';
    const targetRow = materials.find((m) => m.id === rowId);

    setRowSaving(rowId, true);
    setActionError(null);

    const updates = {
      dni: worker.dni,
      nombre: worker.nombre,
      cargo: worker.cargo,
      fecha_retiro: fechaActual,
    };

    const { error } = await updateMaterialRowWithTrace(
      rowId,
      updates,
      userDisplay,
      tipoMov
    );

    setRowSaving(rowId, false);

    if (error) {
      setActionError(`Error al guardar datos de trabajador en fila ${rowId}: ${error.message}`);
      return;
    }

    setMaterials((prev) =>
      prev.map((m) =>
        m.id === rowId
          ? {
              ...m,
              ...updates,
              usuario_registro: userDisplay,
              tipo_movimiento: tipoMov,
            }
          : m
      )
    );

    if (targetRow) {
      const code =
        stockByDesc.get(normalizeMaterialText(targetRow.descripcion))?.codigo || '';
      await logAudit([
        {
          tipo_movimiento: tipoMov,
          detalle: `Asignación de retiro: ${code ? `[${code}] ` : ''}${targetRow.descripcion} · Cant: ${formatQuantity(
            targetRow.cant_ret
          )} ${targetRow.unidad} · Trabajador: ${worker.nombre} (DNI ${worker.dni})`,
        },
      ]);
    }
  };

  const handleLookupDni = async (row: MaterialIsometrico, dniValue: string) => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return;

    const cleanDni = dniValue.trim();
    setActionError(null);

    if (!cleanDni) {
      setUnregisteredAlert((prev) => (prev?.rowId === row.id ? null : prev));
      setRowSaving(row.id, true);
      const userDisplay = resolveUserDisplayName(currentUser);
      const tipoMov = 'EDICIÓN DE SALIDA';
      const cleared = {
        dni: '',
        nombre: '',
        cargo: '',
        fecha_retiro: '',
      };
      const { error } = await updateMaterialRowWithTrace(
        row.id,
        cleared,
        userDisplay,
        tipoMov
      );
      setRowSaving(row.id, false);
      if (error) {
        setActionError(`Error al limpiar DNI en fila ${row.id}: ${error.message}`);
      } else {
        setMaterials((prev) =>
          prev.map((m) =>
            m.id === row.id
              ? {
                  ...m,
                  ...cleared,
                  usuario_registro: userDisplay,
                  tipo_movimiento: tipoMov,
                }
              : m
          )
        );
        await logAudit([
          {
            tipo_movimiento: tipoMov,
            detalle: `Limpieza de trabajador en salida: ${row.descripcion} · Línea: ${row.linea_n || '—'}`,
          },
        ]);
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
    const previousUsuario = row.usuario_registro;
    const previousTipo = row.tipo_movimiento;
    const userDisplay = resolveUserDisplayName(currentUser);
    const tipoMov =
      nextEstado === 'RETIRADO' ? 'SALIDA / DESPACHO' : 'EDICIÓN DE SALIDA';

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
          ? {
              ...m,
              estado: nextEstado,
              fecha_retiro: nextFecha,
              usuario_registro: userDisplay,
              tipo_movimiento: tipoMov,
            }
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

    const { error } = await updateMaterialRowWithTrace(
      row.id,
      payload,
      userDisplay,
      tipoMov
    );

    setRowSaving(row.id, false);

    if (error) {
      setMaterials((prev) =>
        prev.map((m) =>
          m.id === row.id
            ? {
                ...m,
                estado: previousEstado,
                fecha_retiro: previousFecha,
                usuario_registro: previousUsuario,
                tipo_movimiento: previousTipo,
              }
            : m
        )
      );
      setActionError(`Error al cambiar estado en fila ${row.id}: ${error.message}`);
      return;
    }

    const code = stockByDesc.get(normalizeMaterialText(row.descripcion))?.codigo || '';
    await logAudit([
      {
        tipo_movimiento: tipoMov,
        detalle: `Cambio de estado (${previousEstado} -> ${nextEstado}): ${
          code ? `[${code}] ` : ''
        }${row.descripcion} · Cant: ${formatQuantity(row.cant_ret)} ${row.unidad}${
          row.nombre ? ` · Trabajador: ${row.nombre}` : ''
        }`,
      },
    ]);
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
    const userDisplay = resolveUserDisplayName(currentUser);
    const tipoMov = 'EDICIÓN DE SALIDA';

    setRowSaving(row.id, true);
    const { error } = await updateMaterialRowWithTrace(
      row.id,
      {
        descripcion: matched.descripcion,
        unidad: nextUnidad,
      },
      userDisplay,
      tipoMov
    );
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
          ? {
              ...m,
              descripcion: matched.descripcion,
              unidad: nextUnidad,
              usuario_registro: userDisplay,
              tipo_movimiento: tipoMov,
            }
          : m
      )
    );

    await logAudit([
      {
        tipo_movimiento: tipoMov,
        detalle: `Vinculación de código [${matched.codigo}] ${matched.descripcion} · Cant: ${formatQuantity(
          row.cant_ret
        )} ${nextUnidad}`,
      },
    ]);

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
    const previousUsuario = row.usuario_registro;
    const previousTipo = row.tipo_movimiento;
    const nextFecha = replaceDatePreservingTime(row.fecha_retiro, nextYmd);
    if (nextFecha === previousFecha) return;

    const userDisplay = resolveUserDisplayName(currentUser);
    const tipoMov = 'REGULARIZACIÓN DE FECHA';

    setMaterials((prev) =>
      prev.map((m) =>
        m.id === row.id
          ? {
              ...m,
              fecha_retiro: nextFecha,
              usuario_registro: userDisplay,
              tipo_movimiento: tipoMov,
            }
          : m
      )
    );
    setRowSaving(row.id, true);

    const { error } = await updateMaterialRowWithTrace(
      row.id,
      { fecha_retiro: nextFecha },
      userDisplay,
      tipoMov
    );

    setRowSaving(row.id, false);

    if (error) {
      setMaterials((prev) =>
        prev.map((m) =>
          m.id === row.id
            ? {
                ...m,
                fecha_retiro: previousFecha,
                usuario_registro: previousUsuario,
                tipo_movimiento: previousTipo,
              }
            : m
        )
      );
      setActionError(
        `Error al actualizar fecha de despacho en fila ${row.id}: ${error.message}`
      );
      return;
    }

    const code = stockByDesc.get(normalizeMaterialText(row.descripcion))?.codigo || '';
    await logAudit([
      {
        tipo_movimiento: tipoMov,
        detalle: `Regularización de fecha (${previousFecha || 'sin fecha'} -> ${nextFecha}): ${
          code ? `[${code}] ` : ''
        }${row.descripcion} · Cant: ${formatQuantity(row.cant_ret)} ${row.unidad}`,
      },
    ]);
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
    const userDisplay = resolveUserDisplayName(currentUser);
    const tipoMov = 'SALIDA / DESPACHO';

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
      proyecto: activeProject,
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
      usuario_registro: userDisplay,
      tipo_movimiento: tipoMov,
      firma_recepcion: req.firma.imageBase64,
      firma_timestamp: req.firma.timestampIso,
    }));

    let insertRes = await supabase
      .from('materiales_isometrico')
      .insert(rowsToInsert)
      .select(
        'id, proyecto, hoja, linea_n, item_marl, diametro_size, descripcion, categoria, cantidad_soli, unidad, cant_ret, dni, nombre, cargo, fecha_retiro, estado, usuario_registro, tipo_movimiento, firma_recepcion, firma_timestamp, created_at'
      );

    let signatureColumnsMissing = false;
    if (insertRes.error && isSchemaMissingError(insertRes.error)) {
      const errMsgLower = (insertRes.error.message ?? '').toLowerCase();
      if (errMsgLower.includes('proyecto')) {
        setMissingProjectSchema(true);
      } else {
        setMissingAuditSchema(true);
        signatureColumnsMissing = true;
        const withoutSigRows = rowsToInsert.map(
          ({ firma_recepcion: _f, firma_timestamp: _ft, ...rest }) => rest
        );
        insertRes = (await supabase
          .from('materiales_isometrico')
          .insert(withoutSigRows)
          .select(
            'id, proyecto, hoja, linea_n, item_marl, diametro_size, descripcion, categoria, cantidad_soli, unidad, cant_ret, dni, nombre, cargo, fecha_retiro, estado, usuario_registro, tipo_movimiento, created_at'
          )) as typeof insertRes;

        if (insertRes.error && isSchemaMissingError(insertRes.error)) {
          if ((insertRes.error.message ?? '').toLowerCase().includes('proyecto')) {
            setMissingProjectSchema(true);
          } else {
            const fallbackRows = withoutSigRows.map(
              ({ usuario_registro: _u, tipo_movimiento: _t, ...rest }) => rest
            );
            insertRes = (await supabase
              .from('materiales_isometrico')
              .insert(fallbackRows)
              .select(
                'id, proyecto, hoja, linea_n, item_marl, diametro_size, descripcion, categoria, cantidad_soli, unidad, cant_ret, dni, nombre, cargo, fecha_retiro, estado, created_at'
              )) as typeof insertRes;
          }
        }
      }
    }

    if (insertRes.error) {
      return {
        ok: false,
        message: `Error al guardar salida múltiple en Supabase: ${insertRes.error.message}`,
      };
    }

    const insertedRows = ((insertRes.data as MaterialIsometrico[] | null) ?? []).map(
      (inserted) => ({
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
        usuario_registro: inserted.usuario_registro || userDisplay,
        tipo_movimiento: inserted.tipo_movimiento || tipoMov,
        firma_recepcion: inserted.firma_recepcion || req.firma.imageBase64,
        firma_timestamp: inserted.firma_timestamp || req.firma.timestampIso,
      })
    );

    // Insertar los nuevos despachos inmediatamente al principio de la tabla (orden descendente)
    setMaterials((prev) => [...insertedRows.slice().reverse(), ...prev]);

    await logAudit(
      req.items.map((item) => ({
        tipo_movimiento: tipoMov,
        detalle: `[${item.codigo || 'S/C'}] ${item.descripcion} · Cant: ${formatQuantity(
          item.cantidad
        )} ${item.unidad} · Línea: ${cleanLinea} · Hoja: ${cleanHoja} · Trabajador: ${
          req.worker.nombre
        } (DNI ${req.worker.dni}) · Firma recepción: ${req.firma.timestampDisplay}`,
      }))
    );

    return {
      ok: true,
      message: `Salida grabada: ${insertedRows.length} ${
        insertedRows.length === 1 ? 'ítem guardado' : 'ítems guardados'
      } para ${req.worker.nombre} · Línea ${cleanLinea} · Hoja ${cleanHoja} · Firma ${req.firma.timestampDisplay}${
        signatureColumnsMissing
          ? ' (ejecuta el SQL actualizado en Configurar Supabase para guardar la columna firma_recepcion en BD)'
          : ''
      }.`,
    };
  };

  const handleAddSingleIngreso = async (input: NewIngresoInput): Promise<boolean> => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return false;

    setActionError(null);

    const dbContext = await fetchDatabaseCodeContext(supabase, activeProject);
    if (dbContext.error) {
      if (dbContext.error.toLowerCase().includes('proyecto')) {
        setMissingProjectSchema(true);
      }
      setActionError(`Error al generar código correlativo: ${dbContext.error}`);
      return false;
    }

    const userDisplay = resolveUserDisplayName(currentUser);
    const tipoMov = input.tipo_movimiento || 'INGRESO DE MATERIAL';
    const [baseResolved] = resolveSequentialCodesForBatch(
      [input],
      dbContext,
      activeProject
    );
    const resolvedWithTrace: NewIngresoInput = {
      ...baseResolved,
      proyecto: activeProject,
      ...(showTagSerie
        ? {
            tag: (input.tag ?? '').trim(),
            serie: (input.serie ?? '').trim(),
          }
        : {}),
      ubicacion: (input.ubicacion ?? '').trim(),
      usuario_registro: userDisplay,
      tipo_movimiento: tipoMov,
    };

    const fullSelect = showTagSerie
      ? 'id, proyecto, codigo, descripcion, und, cant, tag, serie, ubicacion, fecha_ingreso, documento_guia, usuario_registro, tipo_movimiento, created_at'
      : 'id, proyecto, codigo, descripcion, und, cant, ubicacion, fecha_ingreso, documento_guia, usuario_registro, tipo_movimiento, created_at';

    let insertRes = await supabase
      .from('ingresos_almacen')
      .insert(resolvedWithTrace)
      .select(fullSelect)
      .single();

    if (insertRes.error && isSchemaMissingError(insertRes.error)) {
      const errMsg = (insertRes.error.message ?? '').toLowerCase();
      if (errMsg.includes('proyecto')) {
        setMissingProjectSchema(true);
      } else if (
        errMsg.includes('tag') ||
        errMsg.includes('serie') ||
        errMsg.includes('ubicacion')
      ) {
        setMissingProjectSchema(true);
        const {
          tag: _tag,
          serie: _serie,
          ubicacion: _ubicacion,
          ...withoutMeta
        } = resolvedWithTrace;
        insertRes = (await supabase
          .from('ingresos_almacen')
          .insert(withoutMeta)
          .select(
            'id, proyecto, codigo, descripcion, und, cant, fecha_ingreso, documento_guia, usuario_registro, tipo_movimiento, created_at'
          )
          .single()) as typeof insertRes;

        if (insertRes.error && isSchemaMissingError(insertRes.error)) {
          setMissingAuditSchema(true);
          const { usuario_registro: _u, tipo_movimiento: _t, ...fallbackInput } =
            withoutMeta;
          insertRes = (await supabase
            .from('ingresos_almacen')
            .insert(fallbackInput)
            .select(
              'id, proyecto, codigo, descripcion, und, cant, fecha_ingreso, documento_guia, created_at'
            )
            .single()) as typeof insertRes;
        }
      } else {
        setMissingAuditSchema(true);
        const { usuario_registro: _u, tipo_movimiento: _t, ...fallbackInput } =
          resolvedWithTrace;
        insertRes = (await supabase
          .from('ingresos_almacen')
          .insert(fallbackInput)
          .select(
            showTagSerie
              ? 'id, proyecto, codigo, descripcion, und, cant, tag, serie, ubicacion, fecha_ingreso, documento_guia, created_at'
              : 'id, proyecto, codigo, descripcion, und, cant, ubicacion, fecha_ingreso, documento_guia, created_at'
          )
          .single()) as typeof insertRes;
      }
    }

    if (insertRes.error) {
      setActionError(`Error al registrar ingreso: ${insertRes.error.message}`);
      return false;
    }

    const saved = insertRes.data as unknown as IngresoAlmacen;
    const normalizedSaved: IngresoAlmacen = {
      ...saved,
      codigo: saved.codigo ?? '',
      descripcion: saved.descripcion ?? '',
      und: saved.und ?? '',
      cant: Number(saved.cant) || 0,
      tag: saved.tag ?? (showTagSerie ? (input.tag ?? '').trim() : ''),
      serie: saved.serie ?? (showTagSerie ? (input.serie ?? '').trim() : ''),
      ubicacion: saved.ubicacion ?? (input.ubicacion ?? '').trim(),
      estado_fisico:
        saved.estado_fisico === 'VERIFICADO FÍSICAMENTE'
          ? 'VERIFICADO FÍSICAMENTE'
          : 'POR UBICAR',
      fecha_verificacion_fisica: saved.fecha_verificacion_fisica ?? '',
      fecha_ingreso: saved.fecha_ingreso ?? '',
      documento_guia: saved.documento_guia ?? '',
      usuario_registro: saved.usuario_registro || userDisplay,
      tipo_movimiento: saved.tipo_movimiento || tipoMov,
    };
    setIngresos((prev) => [normalizedSaved, ...prev]);

    const extraMeta = [
      normalizedSaved.tag ? `Tag: ${normalizedSaved.tag}` : '',
      normalizedSaved.serie ? `Serie: ${normalizedSaved.serie}` : '',
      normalizedSaved.ubicacion ? `Ubicación: ${normalizedSaved.ubicacion}` : '',
      normalizedSaved.documento_guia ? `Guía: ${normalizedSaved.documento_guia}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    await logAudit([
      {
        tipo_movimiento: tipoMov,
        detalle: `[${normalizedSaved.codigo || 'S/C'}] ${normalizedSaved.descripcion} · Cant: ${formatQuantity(
          normalizedSaved.cant
        )} ${normalizedSaved.und}${extraMeta ? ` · ${extraMeta}` : ''}`,
      },
    ]);

    return true;
  };

  const handleUpdateIngresoMeta = async (
    row: IngresoAlmacen,
    updates: { tag?: string; serie?: string; ubicacion?: string }
  ): Promise<void> => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return;

    const cleanUpdates: { tag?: string; serie?: string; ubicacion?: string } = {};
    if (showTagSerie && updates.tag !== undefined) {
      cleanUpdates.tag = updates.tag.trim();
    }
    if (showTagSerie && updates.serie !== undefined) {
      cleanUpdates.serie = updates.serie.trim();
    }
    if (updates.ubicacion !== undefined) {
      cleanUpdates.ubicacion = updates.ubicacion.trim();
    }
    if (Object.keys(cleanUpdates).length === 0) return;

    const userDisplay = resolveUserDisplayName(currentUser);
    const prevTag = row.tag ?? '';
    const prevSerie = row.serie ?? '';
    const prevUbicacion = row.ubicacion ?? '';

    setActionError(null);
    setIngresos((prev) =>
      prev.map((item) => (item.id === row.id ? { ...item, ...cleanUpdates } : item))
    );

    let updateRes = await supabase
      .from('ingresos_almacen')
      .update({
        ...cleanUpdates,
        usuario_registro: userDisplay,
        tipo_movimiento: 'EDICIÓN DE INGRESO',
      })
      .eq('id', row.id)
      .eq('proyecto', activeProject);

    if (updateRes.error && isSchemaMissingError(updateRes.error)) {
      const msg = (updateRes.error.message ?? '').toLowerCase();
      if (
        msg.includes('tag') ||
        msg.includes('serie') ||
        msg.includes('ubicacion') ||
        msg.includes('proyecto')
      ) {
        setMissingProjectSchema(true);
        setIngresos((prev) =>
          prev.map((item) =>
            item.id === row.id
              ? { ...item, tag: prevTag, serie: prevSerie, ubicacion: prevUbicacion }
              : item
          )
        );
        setActionError(
          'Faltan columnas de migración en Supabase (tag, serie o ubicacion). Copia y ejecuta el SQL de migración en Configurar Supabase.'
        );
        return;
      }

      setMissingAuditSchema(true);
      updateRes = await supabase
        .from('ingresos_almacen')
        .update(cleanUpdates)
        .eq('id', row.id)
        .eq('proyecto', activeProject);
    }

    if (updateRes.error) {
      setIngresos((prev) =>
        prev.map((item) =>
          item.id === row.id
            ? { ...item, tag: prevTag, serie: prevSerie, ubicacion: prevUbicacion }
            : item
        )
      );
      setActionError(`Error al actualizar datos del ingreso: ${updateRes.error.message}`);
      return;
    }

    const parts: string[] = [];
    if (cleanUpdates.tag !== undefined && cleanUpdates.tag !== prevTag) {
      parts.push(`Tag: "${prevTag}" -> "${cleanUpdates.tag}"`);
    }
    if (cleanUpdates.serie !== undefined && cleanUpdates.serie !== prevSerie) {
      parts.push(`Serie: "${prevSerie}" -> "${cleanUpdates.serie}"`);
    }
    if (
      cleanUpdates.ubicacion !== undefined &&
      cleanUpdates.ubicacion !== prevUbicacion
    ) {
      parts.push(`Ubicación: "${prevUbicacion}" -> "${cleanUpdates.ubicacion}"`);
    }
    if (parts.length > 0) {
      await logAudit([
        {
          tipo_movimiento: 'EDICIÓN DE INGRESO',
          detalle: `[${row.codigo || 'S/C'}] ${row.descripcion} · ${parts.join(' · ')}`,
        },
      ]);
    }
  };

  const handleUpdateMasterUbicacion = async (
    item: MasterStockItem,
    rawNextUbicacion: string
  ): Promise<void> => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return;

    const nextUbicacion = rawNextUbicacion.trim();
    const prevUbicacion = (item.ubicacion ?? '').trim();
    if (nextUbicacion === prevUbicacion) return;

    const itemNormCode = normalizeMaterialText(item.codigo);
    const matchingRows = ingresos.filter((ing) => {
      const ingNormDesc = normalizeMaterialText(ing.descripcion);
      const ingNormCode = normalizeMaterialText(ing.codigo);
      if (itemNormCode) {
        return (
          ingNormCode === itemNormCode &&
          (ingNormDesc === item.normalizedDesc || !ingNormDesc)
        );
      }
      return !ingNormCode && ingNormDesc === item.normalizedDesc;
    });

    if (matchingRows.length === 0) return;

    const matchingIds = matchingRows.map((r) => r.id);
    const prevById = new Map(matchingRows.map((r) => [r.id, r.ubicacion ?? '']));
    const userDisplay = resolveUserDisplayName(currentUser);

    setActionError(null);
    setIngresos((prev) =>
      prev.map((row) =>
        matchingIds.includes(row.id) ? { ...row, ubicacion: nextUbicacion } : row
      )
    );

    let updateRes = await supabase
      .from('ingresos_almacen')
      .update({
        ubicacion: nextUbicacion,
        usuario_registro: userDisplay,
        tipo_movimiento: 'CAMBIO DE UBICACIÓN',
      })
      .eq('proyecto', activeProject)
      .in('id', matchingIds);

    if (updateRes.error && isSchemaMissingError(updateRes.error)) {
      const msg = (updateRes.error.message ?? '').toLowerCase();
      if (msg.includes('ubicacion') || msg.includes('proyecto')) {
        setMissingProjectSchema(true);
        setIngresos((prev) =>
          prev.map((row) =>
            prevById.has(row.id)
              ? { ...row, ubicacion: prevById.get(row.id) ?? '' }
              : row
          )
        );
        setActionError(
          'Falta la columna ubicacion en Supabase. Copia y ejecuta el SQL de migración (Copiar SQL de Proyectos).'
        );
        return;
      }

      setMissingAuditSchema(true);
      updateRes = await supabase
        .from('ingresos_almacen')
        .update({ ubicacion: nextUbicacion })
        .eq('proyecto', activeProject)
        .in('id', matchingIds);
    }

    if (updateRes.error) {
      setIngresos((prev) =>
        prev.map((row) =>
          prevById.has(row.id)
            ? { ...row, ubicacion: prevById.get(row.id) ?? '' }
            : row
        )
      );
      setActionError(`Error al actualizar ubicación: ${updateRes.error.message}`);
      return;
    }

    await logAudit([
      {
        tipo_movimiento: 'CAMBIO DE UBICACIÓN',
        detalle: `[${item.codigo || 'S/C'}] ${item.descripcion} · Ubicación: "${prevUbicacion}" -> "${nextUbicacion}" (${matchingIds.length} ingreso(s))`,
      },
    ]);
  };

  const handleVerifyMasterItemFisico = async (
    item: MasterStockItem,
    timestamp: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) {
      return { ok: false, error: 'Configura la conexión a Supabase antes de verificar.' };
    }

    const itemNormCode = normalizeMaterialText(item.codigo);
    const matchingRows = ingresos.filter((ing) => {
      const ingNormDesc = normalizeMaterialText(ing.descripcion);
      const ingNormCode = normalizeMaterialText(ing.codigo);
      if (itemNormCode) {
        return (
          ingNormCode === itemNormCode &&
          (ingNormDesc === item.normalizedDesc || !ingNormDesc)
        );
      }
      return !ingNormCode && ingNormDesc === item.normalizedDesc;
    });

    if (matchingRows.length === 0) {
      return { ok: false, error: 'No se encontraron ingresos asociados a este material.' };
    }

    const matchingIds = matchingRows.map((r) => r.id);
    const prevSnapshot = new Map(
      matchingRows.map((r) => [
        r.id,
        {
          estado_fisico: r.estado_fisico ?? ('POR UBICAR' as const),
          fecha_verificacion_fisica: r.fecha_verificacion_fisica ?? '',
        },
      ])
    );

    setActionError(null);
    setIngresos((prev) =>
      prev.map((row) =>
        matchingIds.includes(row.id)
          ? {
              ...row,
              estado_fisico: 'VERIFICADO FÍSICAMENTE',
              fecha_verificacion_fisica: timestamp,
            }
          : row
      )
    );

    const updateRes = await supabase
      .from('ingresos_almacen')
      .update({
        estado_fisico: 'VERIFICADO FÍSICAMENTE',
        fecha_verificacion_fisica: timestamp,
      })
      .eq('proyecto', activeProject)
      .in('id', matchingIds);

    if (updateRes.error) {
      const msg = (updateRes.error.message ?? '').toLowerCase();
      setIngresos((prev) =>
        prev.map((row) => {
          const snap = prevSnapshot.get(row.id);
          return snap ? { ...row, ...snap } : row;
        })
      );
      if (
        isSchemaMissingError(updateRes.error) &&
        (msg.includes('estado_fisico') ||
          msg.includes('fecha_verificacion_fisica') ||
          msg.includes('proyecto'))
      ) {
        setMissingProjectSchema(true);
        const errText =
          'Faltan las columnas estado_fisico y fecha_verificacion_fisica en Supabase. Haz clic en "Copiar SQL de Proyectos" y ejecútalo en Supabase.';
        setActionError(errText);
        return { ok: false, error: errText };
      }
      const errText = `Error al guardar verificación física: ${updateRes.error.message}`;
      setActionError(errText);
      return { ok: false, error: errText };
    }

    await logAudit([
      {
        tipo_movimiento: 'VERIFICACIÓN FÍSICA',
        detalle: `[${item.codigo || 'S/C'}] ${item.descripcion} · Verificado físicamente el ${timestamp}`,
      },
    ]);

    return { ok: true };
  };

  const handleLogDuplicateScan = (item: MasterStockItem) => {
    void logAudit([
      {
        tipo_movimiento: 'BLOQUEO DOBLE PISTOLEO',
        detalle: `[${item.codigo || 'S/C'}] ${item.descripcion} · Escaneado 2 veces (verificado previamente: ${item.fechaVerificacionFisica || 'N/D'})`,
      },
    ]);
  };

  const handleConfirmResetVerificacionFisica = async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) return;

    setResetFisicoLoading(true);
    setActionError(null);

    try {
      const prevRows = ingresos.map((r) => ({
        id: r.id,
        estado_fisico: r.estado_fisico ?? ('POR UBICAR' as const),
        fecha_verificacion_fisica: r.fecha_verificacion_fisica ?? '',
      }));
      const prevById = new Map(prevRows.map((r) => [r.id, r]));

      setIngresos((prev) =>
        prev.map((row) => ({
          ...row,
          estado_fisico: 'POR UBICAR',
          fecha_verificacion_fisica: '',
        }))
      );

      const updateRes = await supabase
        .from('ingresos_almacen')
        .update({
          estado_fisico: 'POR UBICAR',
          fecha_verificacion_fisica: '',
        })
        .eq('proyecto', activeProject);

      if (updateRes.error) {
        setIngresos((prev) =>
          prev.map((row) => {
            const snap = prevById.get(row.id);
            return snap
              ? {
                  ...row,
                  estado_fisico: snap.estado_fisico,
                  fecha_verificacion_fisica: snap.fecha_verificacion_fisica,
                }
              : row;
          })
        );
        const msg = (updateRes.error.message ?? '').toLowerCase();
        if (
          isSchemaMissingError(updateRes.error) &&
          (msg.includes('estado_fisico') ||
            msg.includes('fecha_verificacion_fisica') ||
            msg.includes('proyecto'))
        ) {
          setMissingProjectSchema(true);
          setActionError(
            'Faltan las columnas estado_fisico y fecha_verificacion_fisica en Supabase. Haz clic en "Copiar SQL de Proyectos" y ejecútalo en Supabase.'
          );
        } else {
          setActionError(
            `Error al reiniciar verificación física: ${updateRes.error.message}`
          );
        }
        return;
      }

      setDuplicateLockedKey(null);
      setIsResetFisicoConfirmOpen(false);
      await logAudit([
        {
          tipo_movimiento: 'REINICIO VERIFICACIÓN FÍSICA',
          detalle: `Todos los materiales del proyecto ${projectMeta.label} regresaron a estado POR UBICAR.`,
        },
      ]);
    } finally {
      setResetFisicoLoading(false);
    }
  };

  const handleSaveEditedIngreso = async (
    originalRow: IngresoAlmacen,
    updates: EditIngresoUpdates
  ): Promise<{ ok: boolean; error?: string }> => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser) {
      return { ok: false, error: 'Configura la conexión a Supabase antes de editar.' };
    }

    const userDisplay = resolveUserDisplayName(currentUser);
    const nextTipo = updates.tipo_movimiento.trim() || 'EDICIÓN DE INGRESO';

    const dbPayload: Record<string, unknown> = {
      codigo: updates.codigo.trim(),
      descripcion: updates.descripcion.trim(),
      und: updates.und.trim().toUpperCase(),
      cant: updates.cant,
      ubicacion: updates.ubicacion.trim(),
      fecha_ingreso: updates.fecha_ingreso,
      documento_guia: updates.documento_guia.trim(),
      usuario_registro: userDisplay,
      tipo_movimiento: nextTipo,
    };

    if (showTagSerie) {
      dbPayload.tag = (updates.tag ?? '').trim();
      dbPayload.serie = (updates.serie ?? '').trim();
    }

    const nextRow: IngresoAlmacen = {
      ...originalRow,
      codigo: String(dbPayload.codigo),
      descripcion: String(dbPayload.descripcion),
      und: String(dbPayload.und),
      cant: updates.cant,
      tag: showTagSerie ? String(dbPayload.tag ?? '') : originalRow.tag,
      serie: showTagSerie ? String(dbPayload.serie ?? '') : originalRow.serie,
      ubicacion: String(dbPayload.ubicacion),
      fecha_ingreso: updates.fecha_ingreso,
      documento_guia: String(dbPayload.documento_guia),
      usuario_registro: userDisplay,
      tipo_movimiento: nextTipo,
    };

    setActionError(null);
    // Retry cleanly if optional schema columns are missing
    const droppedCols = new Set<string>();
    let lastError: { message?: string; code?: string } | null = null;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const attemptPayload: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(dbPayload)) {
        if (!droppedCols.has(k)) attemptPayload[k] = v;
      }

      const { error } = await supabase
        .from('ingresos_almacen')
        .update(attemptPayload)
        .eq('id', originalRow.id)
        .eq('proyecto', activeProject);

      if (!error) {
        lastError = null;
        break;
      }

      lastError = error;
      if (isSchemaMissingError(error)) {
        const msg = (error.message ?? '').toLowerCase();
        if (msg.includes('proyecto')) {
          setMissingProjectSchema(true);
          return {
            ok: false,
            error:
              'Falta la columna proyecto en Supabase. Ejecuta el SQL de migración en Configurar Supabase.',
          };
        }
        let strippedAny = false;
        for (const optCol of ['ubicacion', 'tag', 'serie']) {
          if (msg.includes(optCol) && !droppedCols.has(optCol)) {
            droppedCols.add(optCol);
            setMissingProjectSchema(true);
            strippedAny = true;
          }
        }
        if (
          (msg.includes('usuario_registro') || msg.includes('tipo_movimiento')) &&
          (!droppedCols.has('usuario_registro') || !droppedCols.has('tipo_movimiento'))
        ) {
          droppedCols.add('usuario_registro');
          droppedCols.add('tipo_movimiento');
          setMissingAuditSchema(true);
          strippedAny = true;
        }
        if (strippedAny) continue;
      }
      break;
    }

    if (lastError) {
      return {
        ok: false,
        error: `Error al actualizar el ingreso en Supabase: ${lastError.message}`,
      };
    }

    // Update local state so MASTER GENERAL (Stock) immediately recalculates exact difference
    setIngresos((prev) =>
      prev.map((item) => (item.id === originalRow.id ? nextRow : item))
    );

    const changes: string[] = [];
    const prevCode = (originalRow.codigo ?? '').trim();
    const nextCode = nextRow.codigo;
    if (prevCode !== nextCode) {
      changes.push(`Código: "${prevCode || 'S/C'}" -> "${nextCode || 'S/C'}"`);
    }
    if ((originalRow.descripcion ?? '').trim() !== nextRow.descripcion) {
      changes.push(
        `Descripción: "${originalRow.descripcion}" -> "${nextRow.descripcion}"`
      );
    }
    if ((originalRow.und ?? '').trim().toUpperCase() !== nextRow.und) {
      changes.push(`Und: "${originalRow.und}" -> "${nextRow.und}"`);
    }
    const prevCant = Number(originalRow.cant) || 0;
    const cantDiff = roundQty(nextRow.cant - prevCant);
    if (cantDiff !== 0) {
      changes.push(
        `Cantidad: ${formatQuantity(prevCant)} -> ${formatQuantity(
          nextRow.cant
        )} (Dif. Stock: ${cantDiff > 0 ? '+' : ''}${formatQuantity(cantDiff)} ${nextRow.und})`
      );
    }
    if (showTagSerie) {
      if ((originalRow.tag ?? '') !== (nextRow.tag ?? '')) {
        changes.push(`Tag: "${originalRow.tag ?? ''}" -> "${nextRow.tag ?? ''}"`);
      }
      if ((originalRow.serie ?? '') !== (nextRow.serie ?? '')) {
        changes.push(`Serie: "${originalRow.serie ?? ''}" -> "${nextRow.serie ?? ''}"`);
      }
    }
    if ((originalRow.ubicacion ?? '') !== (nextRow.ubicacion ?? '')) {
      changes.push(
        `Ubicación: "${originalRow.ubicacion ?? ''}" -> "${nextRow.ubicacion ?? ''}"`
      );
    }
    if ((originalRow.fecha_ingreso ?? '') !== nextRow.fecha_ingreso) {
      changes.push(
        `Fecha: "${originalRow.fecha_ingreso}" -> "${nextRow.fecha_ingreso}"`
      );
    }
    if ((originalRow.documento_guia ?? '') !== nextRow.documento_guia) {
      changes.push(
        `Guía: "${originalRow.documento_guia}" -> "${nextRow.documento_guia}"`
      );
    }
    if ((originalRow.tipo_movimiento ?? '') !== nextRow.tipo_movimiento) {
      changes.push(
        `Tipo: "${originalRow.tipo_movimiento}" -> "${nextRow.tipo_movimiento}"`
      );
    }

    await logAudit([
      {
        tipo_movimiento: 'EDICIÓN DE INGRESO',
        detalle: `Ingreso ID #${originalRow.id} editado (${projectMeta.label}) [${
          nextRow.codigo || 'S/C'
        }] ${nextRow.descripcion}${
          changes.length > 0 ? ` · ${changes.join(' · ')}` : ' · Sin cambios detectados'
        }`,
      },
    ]);

    return { ok: true };
  };

  const handleDeleteIngreso = async (id: number) => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser || !isAdmin) return;

    const target = ingresos.find((item) => item.id === id);
    setActionError(null);
    const { error } = await supabase
      .from('ingresos_almacen')
      .delete()
      .eq('id', id)
      .eq('proyecto', activeProject);
    if (error) {
      setActionError(`Error al eliminar ingreso: ${error.message}`);
      return;
    }
    setSelectedIngresoIds((prev) => prev.filter((itemId) => itemId !== id));
    setIngresos((prev) => prev.filter((item) => item.id !== id));

    if (target) {
      await logAudit([
        {
          tipo_movimiento: 'ELIMINACIÓN DE INGRESO',
          detalle: `Ingreso eliminado: [${target.codigo || 'S/C'}] ${target.descripcion} · Cant: ${formatQuantity(
            target.cant
          )} ${target.und}`,
        },
      ]);
    }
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
    const targetsMap = new Map(ingresos.map((item) => [item.id, item]));
    const deletedIds = new Set<number>();

    for (let i = 0; i < selectedIngresoIds.length; i += 200) {
      const chunk = selectedIngresoIds.slice(i, i + 200);
      const { error } = await supabase
        .from('ingresos_almacen')
        .delete()
        .eq('proyecto', activeProject)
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
      const auditEntries: AuditEntryDraft[] = [];
      for (const id of deletedIds) {
        const target = targetsMap.get(id);
        if (target) {
          auditEntries.push({
            tipo_movimiento: 'ELIMINACIÓN DE INGRESO',
            detalle: `Ingreso eliminado: [${target.codigo || 'S/C'}] ${target.descripcion} · Cant: ${formatQuantity(
              target.cant
            )} ${target.und}`,
          });
        }
      }
      await logAudit(auditEntries);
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
      .eq('id', row.id)
      .eq('proyecto', activeProject);
    setRowSaving(row.id, false);

    if (error) {
      setActionError(`Error al eliminar fila ${row.id}: ${error.message}`);
      return;
    }

    setUnregisteredAlert((prev) => (prev?.rowId === row.id ? null : prev));
    setSelectedSalidaIds((prev) => prev.filter((itemId) => itemId !== row.id));
    setMaterials((prev) => prev.filter((item) => item.id !== row.id));

    const code = stockByDesc.get(normalizeMaterialText(row.descripcion))?.codigo || '';
    await logAudit([
      {
        tipo_movimiento: 'ELIMINACIÓN DE SALIDA',
        detalle: `Salida eliminada: ${code ? `[${code}] ` : ''}${row.descripcion} · Cant: ${formatQuantity(
          row.cant_ret
        )} ${row.unidad}${row.linea_n ? ` · Línea: ${row.linea_n}` : ''}`,
      },
    ]);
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
    const targetsMap = new Map(materials.map((item) => [item.id, item]));
    const deletedIds = new Set<number>();

    for (let i = 0; i < selectedSalidaIds.length; i += 200) {
      const chunk = selectedSalidaIds.slice(i, i + 200);
      const { error } = await supabase
        .from('materiales_isometrico')
        .delete()
        .eq('proyecto', activeProject)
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
      const auditEntries: AuditEntryDraft[] = [];
      for (const id of deletedIds) {
        const target = targetsMap.get(id);
        if (target) {
          const code =
            stockByDesc.get(normalizeMaterialText(target.descripcion))?.codigo || '';
          auditEntries.push({
            tipo_movimiento: 'ELIMINACIÓN DE SALIDA',
            detalle: `Salida eliminada: ${code ? `[${code}] ` : ''}${target.descripcion} · Cant: ${formatQuantity(
              target.cant_ret
            )} ${target.unidad}${target.linea_n ? ` · Línea: ${target.linea_n}` : ''}`,
          });
        }
      }
      await logAudit(auditEntries);
    }
    setDeletingSelectedSalidas(false);
  };

  const handleConfirmBulkClear = async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser || !isAdmin || !confirmAction) return;

    setConfirmLoading(true);
    setActionError(null);

    if (confirmAction === 'clear-salidas') {
      const totalDeleted = materials.length;
      const { error } = await supabase
        .from('materiales_isometrico')
        .delete()
        .eq('proyecto', activeProject);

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
      await logAudit([
        {
          tipo_movimiento: 'ELIMINACIÓN MASIVA SALIDAS',
          detalle: `Vaciado completo de tabla SALIDAS (${projectMeta.label}): ${totalDeleted} registro(s) eliminados`,
        },
      ]);
      return;
    }

    if (confirmAction === 'clear-ingresos') {
      const totalDeleted = ingresos.length;
      const { error } = await supabase
        .from('ingresos_almacen')
        .delete()
        .eq('proyecto', activeProject);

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
      await logAudit([
        {
          tipo_movimiento: 'ELIMINACIÓN MASIVA INGRESOS',
          detalle: `Vaciado completo de tabla INGRESOS DE ALMACÉN (${projectMeta.label}): ${totalDeleted} registro(s) eliminados`,
        },
      ]);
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

  const hasIngresosFilters = Boolean(filterIngresoSearch.trim());
  const hasMasterFilters =
    Boolean(filterMasterSearch.trim()) ||
    filterMasterEstado !== 'TODOS' ||
    filterMasterEstadoFisico !== 'TODOS' ||
    selectedMasterItems.length > 0;

  const hasAnyActiveExportFilter =
    hasMasterFilters ||
    hasIngresosFilters ||
    hasSalidasFilters ||
    (salidasSelectionMode && selectedSalidaIds.length > 0) ||
    (ingresosSelectionMode && selectedIngresoIds.length > 0);

  const exportMasterRows = useMemo(() => {
    if (selectedMasterItems.length > 0) {
      return selectedMasterItems;
    }
    return filteredMasterItems;
  }, [selectedMasterItems, filteredMasterItems]);

  const exportIngresosRows = useMemo(() => {
    if (ingresosSelectionMode && selectedIngresoIds.length > 0) {
      return filteredIngresos.filter((row) => selectedIngresoIds.includes(row.id));
    }
    return filteredIngresos;
  }, [ingresosSelectionMode, selectedIngresoIds, filteredIngresos]);

  const exportSalidasRows = useMemo(() => {
    if (salidasSelectionMode && selectedSalidaIds.length > 0) {
      return filteredMaterials.filter((row) => selectedSalidaIds.includes(row.id));
    }
    return filteredMaterials;
  }, [salidasSelectionMode, selectedSalidaIds, filteredMaterials]);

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

  const handleConfirmDeleteMasterItems = async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser || !masterDeleteTargets || masterDeleteTargets.length === 0) {
      return;
    }

    const targets = masterDeleteTargets;
    const idsToDeleteSet = new Set<number>();

    // Determine which normalized descriptions have multiple distinct coded groups
    const codedByDesc = new Map<string, Set<string>>();
    for (const ing of ingresos) {
      const desc = normalizeMaterialText(ing.descripcion);
      const code = normalizeMaterialText(ing.codigo);
      if (!desc) continue;
      if (code) {
        let set = codedByDesc.get(desc);
        if (!set) {
          set = new Set();
          codedByDesc.set(desc, set);
        }
        set.add(code);
      }
    }

    for (const item of targets) {
      const itemNormCode = normalizeMaterialText(item.codigo);
      const itemNormDesc = item.normalizedDesc;
      const codedCountForDesc = codedByDesc.get(itemNormDesc)?.size ?? 0;

      for (const ing of ingresos) {
        const ingNormDesc = normalizeMaterialText(ing.descripcion);
        const ingNormCode = normalizeMaterialText(ing.codigo);

        if (itemNormCode) {
          const matchesSameCode =
            ingNormCode === itemNormCode &&
            (ingNormDesc === itemNormDesc || (!ingNormDesc && itemNormDesc === `__CODE__:${itemNormCode}`));
          // Also include uncoded rows that were merged into this single coded master item
          const matchesMergedUncoded =
            !ingNormCode && ingNormDesc === itemNormDesc && codedCountForDesc === 1;
          if (matchesSameCode || matchesMergedUncoded) {
            idsToDeleteSet.add(ing.id);
          }
        } else if (!ingNormCode && ingNormDesc === itemNormDesc) {
          idsToDeleteSet.add(ing.id);
        }
      }
    }

    const idsToDelete = Array.from(idsToDeleteSet);
    const targetKeys = targets.map((t) => t.key);

    if (idsToDelete.length === 0) {
      setMasterDeleteTargets(null);
      return;
    }

    setMasterDeleteLoading(true);
    setActionError(null);

    try {
      const CHUNK_SIZE = 200;
      for (let i = 0; i < idsToDelete.length; i += CHUNK_SIZE) {
        const chunk = idsToDelete.slice(i, i + CHUNK_SIZE);
        const { error } = await supabase
          .from('ingresos_almacen')
          .delete()
          .eq('proyecto', activeProject)
          .in('id', chunk);

        if (error) {
          setActionError(`Error al eliminar registro(s) en Supabase: ${error.message}`);
          return;
        }
      }

      setIngresos((prev) => prev.filter((row) => !idsToDeleteSet.has(row.id)));
      setSelectedIngresoIds((prev) => prev.filter((id) => !idsToDeleteSet.has(id)));
      setSelectedMasterKeys((prev) => prev.filter((key) => !targetKeys.includes(key)));
      if (duplicateLockedKey && targetKeys.includes(duplicateLockedKey)) {
        setDuplicateLockedKey(null);
      }
      if (barcodeItem && targetKeys.includes(barcodeItem.key)) {
        setBarcodeItem(null);
      }
      setMasterDeleteTargets(null);

      const previewSummary = targets
        .slice(0, 5)
        .map((t) => `[${t.codigo || 'S/C'}] ${t.descripcion}`)
        .join(' | ');
      const suffix = targets.length > 5 ? ` ... (+${targets.length - 5} más)` : '';

      await logAudit([
        {
          tipo_movimiento: 'ELIMINACIÓN EN MASTER GENERAL',
          detalle: `${targets.length} material(es) / ${idsToDelete.length} registro(s) de ingreso eliminados en ${projectMeta.label}: ${previewSummary}${suffix}`,
        },
      ]);
    } finally {
      setMasterDeleteLoading(false);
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
        <div className="w-full max-w-full px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/icon-512.png"
              alt="IEC Malvinas"
              className="w-9 h-9 rounded-lg border border-cyan-400/35 shadow-xs shrink-0 object-cover"
            />
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-white leading-tight truncate">
                Control de Materiales
              </h1>
              <p className="text-xs text-cyan-200/90 tracking-wide truncate">
                {projectMeta.subtitle}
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
              Ingreso de Materiales (Excel / Pegar)
            </button>

            <button
              type="button"
              onClick={() =>
                exportWorkbookToXlsx({
                  masterItems: exportMasterRows,
                  codeLookupItems: masterItems,
                  ingresos: exportIngresosRows,
                  salidas: exportSalidasRows,
                  auditLogs,
                  proyecto: activeProject,
                  isFiltered: hasAnyActiveExportFilter,
                })
              }
              disabled={
                exportMasterRows.length === 0 &&
                exportIngresosRows.length === 0 &&
                exportSalidasRows.length === 0
              }
              title={
                hasAnyActiveExportFilter
                  ? `Exportar solo registros filtrados/seleccionados (Master: ${exportMasterRows.length}, Ingresos: ${exportIngresosRows.length}, Salidas: ${exportSalidasRows.length})`
                  : `Exportar inventario completo del proyecto ${projectMeta.label}`
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/40 disabled:opacity-50 rounded-md shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {hasAnyActiveExportFilter
                  ? 'Exportar a Excel (Filtrado)'
                  : 'Exportar a Excel (.xlsx)'}
              </span>
            </button>

            <PWAInstallButton variant="header" />

            <button
              type="button"
              onClick={() => setIsBackupOpen(true)}
              title={
                lastBackupInfo.formattedDateTime
                  ? `Último respaldo: ${lastBackupInfo.formattedDateTime}`
                  : 'Abrir panel de Respaldo Diario y Restauración'
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-cyan-100 bg-[#173f63]/80 hover:bg-[#1e507c] border border-cyan-500/35 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <DatabaseBackup className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span className="flex flex-col items-start leading-none">
                <span className="text-[11px] font-semibold text-white">Respaldo</span>
                <span className="text-[9px] font-mono-tabular text-cyan-200/85 mt-0.5">
                  {lastBackupInfo.shortLabel ?? 'Pendiente'}
                </span>
              </span>
            </button>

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
        <div className="w-full max-w-full px-4 flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('salidas')}
            className={`inline-flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'salidas'
                ? 'border-orange-600 text-[#0f2942] bg-orange-50/70'
                : 'border-transparent text-slate-600 hover:text-[#0f2942] hover:bg-orange-50/40'
            }`}
          >
            <Layers className="w-4 h-4 text-orange-600 shrink-0" />
            SALIDAS
            <span className="font-mono-tabular text-[11px] font-medium text-slate-500">
              ({materials.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ingresos')}
            className={`inline-flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'ingresos'
                ? 'border-emerald-600 text-[#0f2942] bg-emerald-50/70'
                : 'border-transparent text-slate-600 hover:text-[#0f2942] hover:bg-emerald-50/40'
            }`}
          >
            <PackagePlus className="w-4 h-4 text-emerald-600 shrink-0" />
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
                ? 'border-blue-600 text-[#0f2942] bg-blue-50/70'
                : 'border-transparent text-slate-600 hover:text-[#0f2942] hover:bg-blue-50/40'
            }`}
          >
            <PackageCheck className="w-4 h-4 text-blue-600 shrink-0" />
            MASTER GENERAL (Stock)
            <span className="font-mono-tabular text-[11px] font-medium text-slate-500">
              ({masterItems.length})
            </span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('auditoria')}
              className={`inline-flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'auditoria'
                  ? 'border-purple-600 text-[#0f2942] bg-purple-50/70'
                  : 'border-transparent text-slate-600 hover:text-[#0f2942] hover:bg-purple-50/40'
              }`}
            >
              <ClipboardList className="w-4 h-4 text-purple-600 shrink-0" />
              Historial / Auditoría
              <span className="font-mono-tabular text-[11px] font-medium text-slate-500">
                ({auditLogs.length})
              </span>
            </button>
          )}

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
              <ShieldCheck className="w-4 h-4 text-cyan-700 shrink-0" />
              Usuarios
            </button>
          )}
        </div>
      </nav>

      {/* Project Switcher White Bar below Main Tabs */}
      <div
        role="tablist"
        aria-label="Selector de proyecto"
        className="relative z-20 bg-white border-b border-slate-200 shadow-2xs no-print"
      >
        <div className="w-full max-w-full px-4 py-2 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mr-1">
            Proyecto:
          </span>
          {PROJECTS.map((project) => {
            const isSelected = activeProject === project.code;
            const projectBtnClasses =
              project.code === 'IEC'
                ? isSelected
                  ? 'bg-blue-900 text-white border-blue-900 shadow-xs'
                  : 'bg-blue-50/70 text-blue-900 border-blue-300 hover:bg-blue-100'
                : project.code === 'ELECTRICO'
                  ? isSelected
                    ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                    : 'bg-teal-50/70 text-teal-800 border-teal-300 hover:bg-teal-100'
                  : isSelected
                    ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                    : 'bg-amber-50/70 text-amber-800 border-amber-300 hover:bg-amber-100';
            return (
              <button
                key={project.code}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleSelectProject(project.code)}
                className={`px-4 py-1.5 text-xs font-bold tracking-wide rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${projectBtnClasses}`}
              >
                {project.label}
              </button>
            );
          })}
          <span className="ml-auto text-[11px] font-medium text-slate-500 hidden sm:inline">
            Inventario, ingresos, salidas y auditoría independientes por proyecto
          </span>
        </div>
      </div>

      <main className="relative z-10 flex-1 w-full max-w-full px-4 py-4 space-y-3.5 no-print">
        {/* Missing Project Column Migration Banner */}
        {missingProjectSchema && (
          <div
            role="alert"
            className="bg-amber-50 border border-amber-300 rounded-lg shadow-xs px-4 py-3 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold">
                  Faltan columnas de migración en Supabase (<code className="font-mono-tabular">proyecto</code>, <code className="font-mono-tabular">tag</code>, <code className="font-mono-tabular">serie</code>, <code className="font-mono-tabular">ubicacion</code>, <code className="font-mono-tabular">estado_fisico</code>, <code className="font-mono-tabular">fecha_verificacion_fisica</code>) para los proyectos IEC, IEC - E&amp;I y F&amp;G - E&amp;I.
                </p>
                <p className="text-[11px] text-amber-900">
                  Copia el script SQL de migración y ejecútalo una sola vez en el SQL Editor de Supabase (los registros existentes se conservarán bajo <strong>IEC</strong>).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                void handleCopyProjectSql();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0f2942] hover:bg-[#163a5f] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedProjectSql ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                  SQL copiado
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copiar SQL de Proyectos
                </>
              )}
            </button>
          </div>
        )}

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

        {/* TAB 1: SALIDAS */}
        {activeTab === 'salidas' && (
          <>
            <QuickBarcodeDispatchBar
              key={activeProject}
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
                  placeholder={`${formatMatCode(1, activeProject)}...`}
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
                  onClick={() => setIsKardexOpen(true)}
                  disabled={!isConfigured}
                  title="Generar Kardex Individual de Materiales Entregados por Trabajador (PDF A4)"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-cyan-300" />
                  Kardex por Personal
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportSalidasToXlsx({
                      salidas: exportSalidasRows,
                      masterItems,
                      proyecto: activeProject,
                      isFiltered:
                        hasSalidasFilters ||
                        (salidasSelectionMode && selectedSalidaIds.length > 0),
                    })
                  }
                  disabled={!isConfigured || exportSalidasRows.length === 0}
                  title="Exportar las filas visibles según los filtros activos a Excel (.xlsx)"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  {hasSalidasFilters ||
                  (salidasSelectionMode && selectedSalidaIds.length > 0)
                    ? `Exportar Salidas (${exportSalidasRows.length})`
                    : 'Exportar Salidas'}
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
              codigoSortDir={salidasCodigoSort}
              isSortingByCodigo={salidasSortBy === 'codigo'}
              onToggleCodigoSort={() => {
                if (salidasSortBy !== 'codigo') {
                  setSalidasSortBy('codigo');
                  setSalidasCodigoSort('asc');
                } else {
                  setSalidasCodigoSort((prev) => (prev === 'asc' ? 'desc' : 'asc'));
                }
              }}
              onSortByFechaDesc={() => setSalidasSortBy('fecha_desc')}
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
                  {showTagSerie
                    ? 'Buscar por CODIGO, Descripción, Tag, Serie, Ubicación o Guía'
                    : 'Buscar por CODIGO, Descripción, Ubicación o Documento / Guía'}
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
                    placeholder={
                      showTagSerie
                        ? 'Buscar código, descripción, tag, serie, ubicación o guía...'
                        : 'Buscar código, descripción, ubicación o guía...'
                    }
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
                  Ingreso desde Excel / Pegar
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
              activeProject={activeProject}
              rows={filteredIngresos}
              totalCount={ingresos.length}
              loading={loading}
              isAdmin={isAdmin}
              selectionMode={ingresosSelectionMode}
              selectedIds={selectedIngresoIds}
              deletingSelected={deletingSelectedIngresos}
              onAddSingle={handleAddSingleIngreso}
              onUpdateIngresoMeta={handleUpdateIngresoMeta}
              onEditIngreso={(row) => setEditingIngreso(row)}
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
              codigoSortDir={ingresosCodigoSort}
              onToggleCodigoSort={() =>
                setIngresosCodigoSort((prev) => (prev === 'asc' ? 'desc' : 'asc'))
              }
            />
          </>
        )}

        {/* TAB 3: MASTER GENERAL (Stock) */}
        {activeTab === 'master' && (
          <>
            <PhysicalVerificationBar
              key={activeProject}
              masterItems={masterItems}
              isConfigured={isConfigured}
              loading={loading}
              filterEstadoFisico={filterMasterEstadoFisico}
              onFilterEstadoFisicoChange={setFilterMasterEstadoFisico}
              lockedItemKey={duplicateLockedKey}
              onLockedItemKeyChange={setDuplicateLockedKey}
              onVerifyItem={handleVerifyMasterItemFisico}
              onLogDuplicateScan={handleLogDuplicateScan}
              onRequestReset={() => setIsResetFisicoConfirmOpen(true)}
            />

            <section
              aria-label="Filtros de Master General"
              className="bg-white/95 backdrop-blur-[1px] border border-slate-200 rounded-lg shadow-sm p-3 flex flex-wrap items-end gap-3"
            >
              <div className="flex-1 min-w-[240px]">
                <label
                  htmlFor="filter-master"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  {showTagSerie
                    ? 'Buscar material por CODIGO, Descripción, Tag, Serie o Ubicación'
                    : 'Buscar material por CODIGO, Descripción o Ubicación'}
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
                    placeholder={
                      showTagSerie
                        ? 'Buscar por código, descripción, tag, serie o ubicación...'
                        : 'Buscar por código, descripción o ubicación...'
                    }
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
                {(filterMasterSearch.trim() ||
                  filterMasterEstado !== 'TODOS' ||
                  filterMasterEstadoFisico !== 'TODOS') && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterMasterSearch('');
                      setFilterMasterEstado('TODOS');
                      setFilterMasterEstadoFisico('TODOS');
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

                {selectedMasterItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMasterDeleteTargets(selectedMasterItems)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-red-700 hover:bg-red-800 rounded transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Eliminar Seleccionados ({selectedMasterItems.length})
                  </button>
                )}
              </div>
            </div>

            <MasterStockTable
              items={filteredMasterItems}
              totalCount={masterItems.length}
              loading={loading}
              showTagSerie={showTagSerie}
              selectedKeys={selectedMasterKeys}
              onToggleSelectKey={handleToggleSelectMasterKey}
              onToggleSelectAllVisible={handleToggleSelectAllVisibleMaster}
              onOpenBarcode={setBarcodeItem}
              onUpdateUbicacion={handleUpdateMasterUbicacion}
              onDeleteItem={(item) => setMasterDeleteTargets([item])}
              onClearFilters={() => {
                setFilterMasterSearch('');
                setFilterMasterEstado('TODOS');
                setFilterMasterEstadoFisico('TODOS');
              }}
              codigoSortDir={masterCodigoSort}
              onToggleCodigoSort={() =>
                setMasterCodigoSort((prev) => (prev === 'asc' ? 'desc' : 'asc'))
              }
              highlightedKey={duplicateLockedKey}
            />
          </>
        )}
        {/* TAB 4: HISTORIAL / AUDITORÍA (Solo Administrador) */}
        {isAdmin && activeTab === 'auditoria' && (
          <AuditHistoryPanel
            activeProject={activeProject}
            logs={auditLogs}
            loading={loading}
            isConfigured={isConfigured}
            missingAuditSchema={missingAuditSchema}
            onRefresh={loadAllData}
            onOpenKardex={() => setIsKardexOpen(true)}
          />
        )}

        {/* TAB 5: USUARIOS (Solo Administrador) */}
        {isAdmin && activeTab === 'usuarios' && (
          <UsersPanel isAdmin={isAdmin} isConfigured={isConfigured} />
        )}
      </main>

      <BarcodeLabelModal
        item={barcodeItem}
        projectLabel={projectMeta.headerLabel}
        onClose={() => setBarcodeItem(null)}
      />

      <BarcodeA4PrintModal
        isOpen={isA4PreviewOpen}
        items={selectedMasterItems}
        projectLabel={projectMeta.headerLabel}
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
        activeProject={activeProject}
        currentUser={currentUser}
        onClose={() => setIsImportOpen(false)}
        onImported={loadAllData}
      />

      <ImportIngresosModal
        isOpen={isImportIngresosOpen}
        activeProject={activeProject}
        existingIngresos={ingresos}
        currentUser={currentUser}
        onClose={() => setIsImportIngresosOpen(false)}
        onImported={loadAllData}
      />

      <EditIngresoModal
        row={editingIngreso}
        activeProject={activeProject}
        onClose={() => setEditingIngreso(null)}
        onSave={handleSaveEditedIngreso}
      />

      <ChangePasswordModal
        isOpen={isChangePasswordOpen}
        userName={currentUser.nombre}
        userEmail={currentUser.email}
        onClose={() => setIsChangePasswordOpen(false)}
      />

      <BackupRestoreModal
        isOpen={isBackupOpen}
        isConfigured={isConfigured}
        isAdmin={isAdmin}
        currentUser={currentUser}
        activeProject={activeProject}
        lastBackupInfo={lastBackupInfo}
        onLastBackupUpdated={setLastBackupInfo}
        onRestored={loadAllData}
        onClose={() => setIsBackupOpen(false)}
      />

      <KardexPersonalModal
        isOpen={isKardexOpen}
        isConfigured={isConfigured}
        currentUser={currentUser}
        initialProject="TODOS"
        initialDni={activeTab === 'salidas' ? filterDni : ''}
        onClose={() => setIsKardexOpen(false)}
      />

      <ConfirmModal
        isOpen={isResetFisicoConfirmOpen}
        loading={resetFisicoLoading}
        title={`Reiniciar Verificación Física — ${projectMeta.label}`}
        description={`¿Estás seguro de reiniciar la verificación física de todos los materiales del proyecto ${projectMeta.label}? Todos los registros regresarán al estado "POR UBICAR" y se borrará la fecha de verificación anterior en Supabase.`}
        confirmLabel="Sí, reiniciar todo a Por Ubicar"
        onConfirm={handleConfirmResetVerificacionFisica}
        onCancel={() => {
          if (!resetFisicoLoading) setIsResetFisicoConfirmOpen(false);
        }}
      />

      <ConfirmModal
        isOpen={masterDeleteTargets !== null && masterDeleteTargets.length > 0}
        loading={masterDeleteLoading}
        title={`Eliminar Registros — ${projectMeta.label}`}
        description={`¿Estás seguro de que deseas eliminar ${masterDeleteTargets?.length ?? 0} registro(s)? Esta acción no se puede deshacer`}
        confirmLabel="Sí, eliminar"
        onConfirm={handleConfirmDeleteMasterItems}
        onCancel={() => {
          if (!masterDeleteLoading) setMasterDeleteTargets(null);
        }}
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
                ? `Vaciar Salidas — ${projectMeta.label}`
                : `Vaciar Ingresos — ${projectMeta.label}`
            }
            description={
              confirmAction === 'clear-salidas'
                ? `¿Estás seguro de eliminar permanentemente los ${materials.length} registro(s) actuales de la tabla SALIDAS del proyecto ${projectMeta.label} en Supabase? Los demás proyectos no se verán afectados.`
                : `¿Estás seguro de eliminar permanentemente los ${ingresos.length} registro(s) actuales de INGRESOS DE ALMACÉN del proyecto ${projectMeta.label} en Supabase? Los demás proyectos no se verán afectados.`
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
