import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Eraser,
  Loader2,
  PackageCheck,
  PenTool,
  Plus,
  RotateCcw,
  ScanBarcode,
  ShieldCheck,
  ShoppingCart,
  Tablet,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  clearSignatureCanvas,
  detectTopazSigWeb,
  drawImageDataUrlOntoCanvas,
  stampSignatureCanvas,
  startTopazPadSession,
  type ConfirmedSignatureData,
  type SigWebProbeResult,
  type TopazSessionController,
  type TopazStrokeStatus,
} from '../lib/topazSigWeb';
import type {
  MasterStockItem,
  MaterialIsometrico,
  Trabajador,
} from '../types/database';
import {
  findMasterItemByCode,
  formatQuantity,
  getPeruTodayYmd,
  matchesCodigoQuery,
  normalizeScannerSearch,
  parseNumericInput,
} from '../utils/formatters';
import { normalizeMaterialText, roundQty } from '../utils/stockCalculator';

export interface QuickCartItem {
  key: string;
  codigo: string;
  normalizedDesc: string;
  descripcion: string;
  categoria: string;
  unidad: string;
  cantidad: number;
  stockDisponible: number;
}

export interface BatchDispatchRequest {
  items: QuickCartItem[];
  lineaN: string;
  hoja: string;
  fechaDespacho: string;
  worker: Pick<Trabajador, 'dni' | 'nombre' | 'cargo'>;
  firma: ConfirmedSignatureData;
}

export interface BatchDispatchResult {
  ok: boolean;
  message?: string;
}

interface QuickBarcodeDispatchBarProps {
  isConfigured: boolean;
  isAdmin?: boolean;
  masterItems: MasterStockItem[];
  materials: MaterialIsometrico[];
  distinctLineas: string[];
  onLookupWorker: (
    dni: string
  ) => Promise<Pick<Trabajador, 'dni' | 'nombre' | 'cargo'> | null>;
  onRegisterBatchDispatch: (
    payload: BatchDispatchRequest
  ) => Promise<BatchDispatchResult>;
  onOpenAddWorker?: (dni: string) => void;
}

export const QuickBarcodeDispatchBar: React.FC<QuickBarcodeDispatchBarProps> = ({
  isConfigured,
  masterItems,
  materials,
  distinctLineas,
  onLookupWorker,
  onRegisterBatchDispatch,
  onOpenAddWorker,
}) => {
  const codeInputRef = useRef<HTMLInputElement | null>(null);
  const dniInputRef = useRef<HTMLInputElement | null>(null);
  const lineaInputRef = useRef<HTMLInputElement | null>(null);
  const hojaInputRef = useRef<HTMLInputElement | null>(null);
  const searchBoxContainerRef = useRef<HTMLDivElement | null>(null);

  // 1. Encabezado Único del Despacho (campos fijos para todo el carrito)
  const [dniDraft, setDniDraft] = useState('');
  const [resolvedWorker, setResolvedWorker] = useState<Pick<
    Trabajador,
    'dni' | 'nombre' | 'cargo'
  > | null>(null);
  const [checkingDni, setCheckingDni] = useState(false);
  const [dniNotFound, setDniNotFound] = useState<string | null>(null);
  const [lineaDraft, setLineaDraft] = useState('');
  const [hojaDraft, setHojaDraft] = useState('');
  const [fechaDraft, setFechaDraft] = useState<string>(() => getPeruTodayYmd());

  // 2. Buscador de Código de Barras / Producto + Dropdown manual
  const [codeDraft, setCodeDraft] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);

  // 3. Carrito de Salida
  const [cartItems, setCartItems] = useState<QuickCartItem[]>([]);
  const [qtyInputs, setQtyInputs] = useState<Record<string, string>>({});

  // 4. Bloque C: Conformidad y Firma de Recepción (Topaz SigWeb + Respaldo Mouse/Táctil)
  const signatureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const topazSessionRef = useRef<TopazSessionController | null>(null);
  const isDrawingRef = useRef(false);
  const lastDrawPointRef = useRef<{ x: number; y: number } | null>(null);
  const [signatureMode, setSignatureMode] = useState<
    'idle' | 'probing' | 'topaz-active' | 'fallback-canvas' | 'accepted'
  >('idle');
  const [sigWebVersion, setSigWebVersion] = useState<string | null>(null);
  const [sigWebDiagnostic, setSigWebDiagnostic] =
    useState<SigWebProbeResult | null>(null);
  const [sigWebRuntimeError, setSigWebRuntimeError] = useState<string | null>(
    null
  );
  const [livePadMetrics, setLivePadMetrics] = useState<TopazStrokeStatus>({
    strokes: 0,
    points: 0,
  });
  const [hasSignatureInk, setHasSignatureInk] = useState(false);
  const [confirmedSignature, setConfirmedSignature] =
    useState<ConfirmedSignatureData | null>(null);
  const [signatureNotice, setSignatureNotice] = useState<{
    type: 'info' | 'error' | 'success';
    text: string;
  } | null>(null);

  // 5. Confirmación previa y estado de guardado
  const [pendingConfirm, setPendingConfirm] = useState<BatchDispatchRequest | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [flashState, setFlashState] = useState<'idle' | 'success' | 'error'>('idle');
  const flashTimerRef = useRef<number | null>(null);
  const autoScanTimerRef = useRef<number | null>(null);
  const latestAutoScanHandlerRef = useRef<(raw: string) => void>(() => {});

  const triggerFlash = (kind: 'success' | 'error', durationMs: number) => {
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    setFlashState(kind);
    flashTimerRef.current = window.setTimeout(() => {
      setFlashState('idle');
      flashTimerRef.current = null;
    }, durationMs);
  };

  useEffect(() => {
    clearSignatureCanvas(signatureCanvasRef.current);
    const timer = window.setTimeout(() => {
      codeInputRef.current?.focus();
    }, 60);
    return () => {
      window.clearTimeout(timer);
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
      if (autoScanTimerRef.current !== null) {
        window.clearTimeout(autoScanTimerRef.current);
      }
      if (topazSessionRef.current) {
        void topazSessionRef.current.stop();
        topazSessionRef.current = null;
      }
    };
  }, []);

  // Cerrar dropdown al hacer clic fuera
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        searchBoxContainerRef.current &&
        !searchBoxContainerRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Categoría desde catálogo existente si aplica
  const categoriaByDesc = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of materials) {
      const key = normalizeMaterialText(row.descripcion);
      if (key && row.categoria?.trim() && !map.has(key)) {
        map.set(key, row.categoria.trim());
      }
    }
    return map;
  }, [materials]);

  // Sugerencias de Master General filtradas en tiempo real para clic manual o navegación con teclado
  const suggestions = useMemo(() => {
    const q = codeDraft.trim().toLowerCase();
    const list = !q
      ? masterItems
      : masterItems.filter(
          (item) =>
            matchesCodigoQuery(item.codigo, q) ||
            item.descripcion.toLowerCase().includes(q)
        );
    return list.slice(0, 14);
  }, [masterItems, codeDraft]);

  useEffect(() => {
    setHighlightedIdx(0);
  }, [codeDraft, dropdownOpen]);

  // Mapa de cantidades ya en carrito para mostrar stock restante estimado en sugerencias
  const inCartQtyByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cartItems) {
      map.set(item.normalizedDesc, roundQty((map.get(item.normalizedDesc) ?? 0) + item.cantidad));
    }
    return map;
  }, [cartItems]);

  const verifyDni = async (
    rawDni: string
  ): Promise<Pick<Trabajador, 'dni' | 'nombre' | 'cargo'> | null> => {
    const clean = rawDni.trim();
    if (!clean) {
      setResolvedWorker(null);
      setDniNotFound(null);
      return null;
    }
    if (resolvedWorker && resolvedWorker.dni === clean) {
      return resolvedWorker;
    }
    setCheckingDni(true);
    const worker = await onLookupWorker(clean);
    setCheckingDni(false);
    if (worker) {
      setResolvedWorker(worker);
      setDniNotFound(null);
      return worker;
    }
    setResolvedWorker(null);
    setDniNotFound(clean);
    return null;
  };

  useEffect(() => {
    const clean = dniDraft.trim();
    if (!clean || !isConfigured) return;
    if (resolvedWorker && resolvedWorker.dni === clean) return;

    const handle = window.setTimeout(() => {
      void verifyDni(clean);
    }, 250);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dniDraft, isConfigured]);

  // Invalidar firma sellada si cambia el trabajador del Bloque A para evitar inconsistencias
  useEffect(() => {
    if (!confirmedSignature) return;
    const currentDni = dniDraft.trim();
    if (currentDni !== confirmedSignature.dni) {
      setConfirmedSignature(null);
      setSignatureMode('idle');
      setHasSignatureInk(false);
      clearSignatureCanvas(signatureCanvasRef.current);
      setSignatureNotice({
        type: 'info',
        text: 'Se modificó el DNI del trabajador en el Bloque A. Captura y acepta nuevamente la firma.',
      });
    }
  }, [dniDraft, confirmedSignature]);

  const stopTopazIfActive = async () => {
    if (topazSessionRef.current) {
      await topazSessionRef.current.stop();
      topazSessionRef.current = null;
    }
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = signatureCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / (rect.width || 1);
    const scaleY = canvas.height / (rect.height || 1);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (confirmedSignature || submitting) return;
    const canvas = signatureCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // No-op if unsupported
    }

    const pt = getCanvasPoint(e);
    isDrawingRef.current = true;
    lastDrawPointRef.current = pt;

    ctx.save();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 1.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    setHasSignatureInk(true);
    if (signatureMode === 'idle') {
      setSignatureMode('fallback-canvas');
    }
    if (signatureNotice?.type === 'error') {
      setSignatureNotice(null);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || confirmedSignature) return;
    const canvas = signatureCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    const prev = lastDrawPointRef.current;
    if (!canvas || !ctx || !prev) return;

    e.preventDefault();
    const next = getCanvasPoint(e);

    ctx.save();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(next.x, next.y);
    ctx.stroke();
    ctx.restore();

    lastDrawPointRef.current = next;
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastDrawPointRef.current = null;
    try {
      signatureCanvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // No-op
    }
  };

  const handleStartTopazCapture = async () => {
    const canvas = signatureCanvasRef.current;
    if (!canvas) return;

    setSignatureNotice(null);
    setSigWebDiagnostic(null);
    setSigWebRuntimeError(null);
    setLivePadMetrics({ strokes: 0, points: 0 });
    setConfirmedSignature(null);
    await stopTopazIfActive();
    clearSignatureCanvas(canvas);
    setHasSignatureInk(false);
    setSignatureMode('probing');

    const probe = await detectTopazSigWeb();
    if (probe.available) {
      let runtimeFailureMessage: string | null = null;
      const session = await startTopazPadSession({
        canvas,
        probe,
        onLivePadActivity: (metrics) => {
          setLivePadMetrics(metrics);
          if (metrics.strokes > 0 || metrics.points > 0) {
            setHasSignatureInk(true);
          }
        },
        onSessionError: (errMsg) => {
          runtimeFailureMessage = errMsg;
          setSigWebRuntimeError(errMsg);
          setSignatureMode('fallback-canvas');
          setSignatureNotice({
            type: 'error',
            text: `Error de conexión o permiso durante la captura Topaz SigWeb: ${errMsg}. El respaldo con mouse / pantalla táctil sigue activo.`,
          });
        },
      });

      if (session) {
        topazSessionRef.current = session;
        setSigWebVersion(probe.version || 'SigWeb');
        setSigWebDiagnostic(probe);
        setSignatureMode('topaz-active');
        setSignatureNotice({
          type: 'info',
          text: `Pad Topaz SigWeb activo (${probe.version || 'conectado'}${
            probe.baseUrl ? ` · ${probe.baseUrl}` : ''
          }). Firma en el dispositivo físico para ver los trazos en tiempo real.`,
        });
        return;
      }

      setSigWebVersion(null);
      setSigWebDiagnostic(probe);
      setSigWebRuntimeError(
        runtimeFailureMessage ||
          'El servicio SigWeb respondió, pero no se pudo activar SetTabletState(1, ctx, 50) en el lector físico.'
      );
      setSignatureMode('fallback-canvas');
      setSignatureNotice({
        type: 'error',
        text:
          runtimeFailureMessage ||
          'SigWeb respondió, pero no se pudo inicializar el lector físico Topaz. Verifica que el pad esté conectado por USB. Puedes firmar con el mouse o pantalla táctil.',
      });
      return;
    }

    setSigWebVersion(null);
    setSigWebDiagnostic(probe);
    setSignatureMode('fallback-canvas');
    setSignatureNotice({
      type: 'error',
      text: `${probe.errorTitle || 'Error de conexión o permiso con SigWeb'}: ${
        probe.errorDetail ||
        'No se detectó el servicio SigWeb en https://localhost:47290/SigWeb/ ni http://localhost:47289/SigWeb/.'
      } Respaldo con mouse / pantalla táctil activado.`,
    });
  };

  const handleClearSignature = async () => {
    if (topazSessionRef.current) {
      await topazSessionRef.current.clear();
      await stopTopazIfActive();
    }
    clearSignatureCanvas(signatureCanvasRef.current);
    setHasSignatureInk(false);
    setLivePadMetrics({ strokes: 0, points: 0 });
    setConfirmedSignature(null);
    setSigWebDiagnostic(null);
    setSigWebRuntimeError(null);
    setSignatureMode('idle');
    setSignatureNotice(null);
  };

  const handleAcceptSignature = async () => {
    const canvas = signatureCanvasRef.current;
    if (!canvas) return;

    const activeSession = topazSessionRef.current;
    let topazStrokes = livePadMetrics.strokes;
    let topazPoints = livePadMetrics.points;
    let preStopDataUrl: string | null = null;

    if (activeSession) {
      const metrics = await activeSession.getMetrics();
      topazStrokes = Math.max(topazStrokes, metrics.strokes);
      topazPoints = Math.max(topazPoints, metrics.points);
      if (topazStrokes > 0 || topazPoints > 0) {
        preStopDataUrl = await activeSession.getImageBase64();
      }
    }

    if (!hasSignatureInk && topazStrokes <= 0 && topazPoints <= 0) {
      setSignatureNotice({
        type: 'error',
        text: 'Traza primero la firma en el pad Topaz o con el mouse / pantalla táctil antes de aceptarla.',
      });
      return;
    }

    const cleanDni = dniDraft.trim();
    if (!cleanDni) {
      setSignatureNotice({
        type: 'error',
        text: 'Ingresa el DNI del trabajador en el Bloque A antes de aceptar la firma.',
      });
      dniInputRef.current?.focus();
      return;
    }

    let workerForStamp = resolvedWorker;
    if (!workerForStamp || workerForStamp.dni !== cleanDni) {
      workerForStamp = await verifyDni(cleanDni);
    }

    if (!workerForStamp) {
      setSignatureNotice({
        type: 'error',
        text: `Valida un DNI existente en el Bloque A antes de confirmar la firma (DNI "${cleanDni}" no hallado).`,
      });
      dniInputRef.current?.focus();
      return;
    }

    // Detener el pad Topaz (SetTabletState/0) y obtener la imagen final centrada (SetJustifyMode/5)
    if (activeSession) {
      await activeSession.stop();
      topazSessionRef.current = null;

      const postStopDataUrl = await activeSession.getImageBase64();
      const finalPadImage = postStopDataUrl || preStopDataUrl;
      if (finalPadImage) {
        await drawImageDataUrlOntoCanvas(canvas, finalPadImage);
      }
    }

    const stamped = stampSignatureCanvas({
      canvas,
      workerDni: workerForStamp.dni,
      workerNombre: workerForStamp.nombre,
      now: new Date(),
    });

    setConfirmedSignature(stamped);
    setHasSignatureInk(true);
    setSignatureMode('accepted');
    setSignatureNotice({
      type: 'success',
      text: `Firma confirmada y sellada (${stamped.timestampDisplay}) para ${stamped.nombre} · DNI ${stamped.dni}.`,
    });
    setFeedback(null);
  };

  const refocusBarcodeInput = () => {
    requestAnimationFrame(() => {
      codeInputRef.current?.focus();
    });
  };

  const addMasterItemToCart = (matched: MasterStockItem) => {
    if (autoScanTimerRef.current !== null) {
      window.clearTimeout(autoScanTimerRef.current);
      autoScanTimerRef.current = null;
    }

    if (!isConfigured) {
      setFeedback({
        type: 'error',
        text: 'Configura Supabase antes de agregar materiales.',
      });
      triggerFlash('error', 1500);
      refocusBarcodeInput();
      return;
    }

    const displayCode = matched.codigo?.trim() || 'S/C';
    const displayUnd = matched.und || 'UND';

    if (matched.stockActual <= 0) {
      setFeedback({
        type: 'error',
        text: `Sin stock disponible para ${displayCode} — ${matched.descripcion} (Stock: ${formatQuantity(
          matched.stockActual
        )} ${displayUnd}).`,
      });
      triggerFlash('error', 1500);
      setCodeDraft('');
      setDropdownOpen(false);
      refocusBarcodeInput();
      return;
    }

    const itemKey = `${matched.codigo || matched.normalizedDesc}__${matched.normalizedDesc}`;
    const existingIndex = cartItems.findIndex(
      (it) =>
        (matched.codigo && it.codigo === matched.codigo) ||
        it.normalizedDesc === matched.normalizedDesc
    );

    if (existingIndex >= 0) {
      const targetItem = cartItems[existingIndex];
      const nextQty = roundQty(targetItem.cantidad + 1);

      if (nextQty > matched.stockActual) {
        setFeedback({
          type: 'error',
          text: `Stock insuficiente para ${displayCode}: disponible ${formatQuantity(
            matched.stockActual
          )} ${displayUnd} (ya tienes ${formatQuantity(targetItem.cantidad)} en carrito).`,
        });
        triggerFlash('error', 1500);
        setCodeDraft('');
        setDropdownOpen(false);
        refocusBarcodeInput();
        return;
      }

      setCartItems(
        cartItems.map((it, idx) =>
          idx === existingIndex
            ? { ...it, cantidad: nextQty, stockDisponible: matched.stockActual }
            : it
        )
      );
      setQtyInputs((qPrev) => ({
        ...qPrev,
        [targetItem.key]: formatQuantity(nextQty),
      }));
      setFeedback({
        type: 'success',
        text: `Agregado: ${displayCode} (x${formatQuantity(nextQty)}) · ${matched.descripcion}`,
      });
      triggerFlash('success', 1200);
    } else {
      const initialQty = matched.stockActual >= 1 ? 1 : roundQty(matched.stockActual);
      const newItem: QuickCartItem = {
        key: itemKey,
        codigo: displayCode,
        normalizedDesc: matched.normalizedDesc,
        descripcion: matched.descripcion,
        categoria: categoriaByDesc.get(matched.normalizedDesc) || 'DESPACHO RAPIDO',
        unidad: displayUnd,
        cantidad: initialQty,
        stockDisponible: matched.stockActual,
      };
      setCartItems((prev) => [...prev, newItem]);
      setQtyInputs((qPrev) => ({
        ...qPrev,
        [itemKey]: formatQuantity(initialQty),
      }));
      setFeedback({
        type: 'success',
        text: `Agregado: ${newItem.codigo} (x${formatQuantity(initialQty)}) · ${newItem.descripcion}`,
      });
      triggerFlash('success', 1200);
    }

    setCodeDraft('');
    setDropdownOpen(false);
    refocusBarcodeInput();
  };

  const handleScanOrEnter = (rawInput: string) => {
    if (autoScanTimerRef.current !== null) {
      window.clearTimeout(autoScanTimerRef.current);
      autoScanTimerRef.current = null;
    }

    const cleaned = normalizeScannerSearch(rawInput).trim();
    if (!cleaned) {
      refocusBarcodeInput();
      return;
    }

    // 1. Coincidencia exacta por código (pistola)
    const exactByCode = findMasterItemByCode(masterItems, cleaned);
    if (exactByCode) {
      addMasterItemToCart(exactByCode);
      return;
    }

    // 2. Si hay sugerencia seleccionada/resaltada en el dropdown o resultado único
    if (dropdownOpen && suggestions.length > 0 && suggestions[highlightedIdx]) {
      addMasterItemToCart(suggestions[highlightedIdx]);
      return;
    }

    if (suggestions.length === 1) {
      addMasterItemToCart(suggestions[0]);
      return;
    }

    setFeedback({
      type: 'error',
      text: `Código no encontrado: "${cleaned}" no existe en MASTER GENERAL (Stock).`,
    });
    triggerFlash('error', 1500);
    setCodeDraft('');
    setDropdownOpen(false);
    refocusBarcodeInput();
  };

  latestAutoScanHandlerRef.current = (raw: string) => {
    const cleaned = normalizeScannerSearch(raw).trim();
    if (!cleaned || !isConfigured || pendingConfirm) return;
    const exactByCode = findMasterItemByCode(masterItems, cleaned);
    if (exactByCode && exactByCode.codigo.trim() !== '') {
      addMasterItemToCart(exactByCode);
    }
  };

  // Agregado automático tras 250 ms sin nuevas teclas cuando coincide exactamente con un código del Master General
  useEffect(() => {
    if (autoScanTimerRef.current !== null) {
      window.clearTimeout(autoScanTimerRef.current);
      autoScanTimerRef.current = null;
    }

    const cleaned = normalizeScannerSearch(codeDraft).trim();
    if (!cleaned || !isConfigured || pendingConfirm) return;

    const exactMatch = findMasterItemByCode(masterItems, cleaned);
    if (!exactMatch || !exactMatch.codigo.trim()) return;

    autoScanTimerRef.current = window.setTimeout(() => {
      autoScanTimerRef.current = null;
      latestAutoScanHandlerRef.current(cleaned);
    }, 250);

    return () => {
      if (autoScanTimerRef.current !== null) {
        window.clearTimeout(autoScanTimerRef.current);
        autoScanTimerRef.current = null;
      }
    };
  }, [codeDraft, isConfigured, masterItems, pendingConfirm]);

  const handleChangeItemQty = (itemKey: string, rawValue: string) => {
    setQtyInputs((prev) => ({ ...prev, [itemKey]: rawValue }));
    if (rawValue.trim() === '') return;
    const parsed = parseNumericInput(rawValue);
    if (parsed > 0) {
      setCartItems((prev) =>
        prev.map((it) => (it.key === itemKey ? { ...it, cantidad: parsed } : it))
      );
    }
  };

  const handleBlurItemQty = (itemKey: string) => {
    const raw = qtyInputs[itemKey] ?? '';
    const parsed = parseNumericInput(raw);
    const safeQty = parsed > 0 ? parsed : 1;
    setCartItems((prev) =>
      prev.map((it) => (it.key === itemKey ? { ...it, cantidad: safeQty } : it))
    );
    setQtyInputs((prev) => ({ ...prev, [itemKey]: formatQuantity(safeQty) }));
  };

  const handleRemoveCartItem = (itemKey: string) => {
    setCartItems((prev) => prev.filter((it) => it.key !== itemKey));
    setQtyInputs((prev) => {
      const next = { ...prev };
      delete next[itemKey];
      return next;
    });
    refocusBarcodeInput();
  };

  const handleResetAll = () => {
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
    void stopTopazIfActive();
    clearSignatureCanvas(signatureCanvasRef.current);
    setHasSignatureInk(false);
    setConfirmedSignature(null);
    setSigWebDiagnostic(null);
    setSigWebRuntimeError(null);
    setSignatureMode('idle');
    setSignatureNotice(null);
    setFlashState('idle');
    setDniDraft('');
    setResolvedWorker(null);
    setDniNotFound(null);
    setLineaDraft('');
    setHojaDraft('');
    setFechaDraft(getPeruTodayYmd());
    setCodeDraft('');
    setDropdownOpen(false);
    setCartItems([]);
    setQtyInputs({});
    setPendingConfirm(null);
    setFeedback(null);
    refocusBarcodeInput();
  };

  // Paso 1: Validar formulario y abrir modal "¿Los datos son correctos?" antes de guardar
  const handlePrepareBatchConfirm = async () => {
    setFeedback(null);

    if (!isConfigured) {
      setFeedback({
        type: 'error',
        text: 'Configura Supabase antes de grabar la salida.',
      });
      return;
    }

    if (cartItems.length === 0) {
      setFeedback({
        type: 'error',
        text: 'El Carrito de Salida está vacío. Escanea o selecciona al menos un producto.',
      });
      refocusBarcodeInput();
      return;
    }

    const cleanDni = dniDraft.trim();
    if (!cleanDni) {
      setFeedback({
        type: 'error',
        text: 'Ingresa el DNI del Trabajador en el encabezado del despacho.',
      });
      dniInputRef.current?.focus();
      return;
    }

    let workerForBatch = resolvedWorker;
    if (!workerForBatch || workerForBatch.dni !== cleanDni) {
      workerForBatch = await verifyDni(cleanDni);
    }

    if (!workerForBatch) {
      setFeedback({
        type: 'error',
        text: `El DNI "${cleanDni}" no existe en la tabla de trabajadores.`,
      });
      dniInputRef.current?.focus();
      return;
    }

    const cleanLinea = lineaDraft.trim();
    if (!cleanLinea) {
      setFeedback({
        type: 'error',
        text: 'Ingresa la Línea N° en el encabezado del despacho.',
      });
      lineaInputRef.current?.focus();
      return;
    }

    const cleanHoja = hojaDraft.trim();
    if (!cleanHoja) {
      setFeedback({
        type: 'error',
        text: 'Ingresa el N° de Hoja del plano en el encabezado.',
      });
      hojaInputRef.current?.focus();
      return;
    }

    const invalidItem = cartItems.find((it) => it.cantidad <= 0);
    if (invalidItem) {
      setFeedback({
        type: 'error',
        text: `La cantidad de "${invalidItem.descripcion}" debe ser mayor a 0.`,
      });
      return;
    }

    const cleanFecha = /^\d{4}-\d{2}-\d{2}$/.test(fechaDraft.trim())
      ? fechaDraft.trim()
      : getPeruTodayYmd();

    if (!confirmedSignature || confirmedSignature.dni !== workerForBatch.dni) {
      setSignatureNotice({
        type: 'error',
        text: 'La firma de recepción es obligatoria. Captura y presiona "Aceptar Firma" en el Bloque C antes de grabar.',
      });
      setFeedback({
        type: 'error',
        text: 'Falta capturar y aceptar la firma de recepción (Bloque C) antes de grabar la salida.',
      });
      return;
    }

    setPendingConfirm({
      items: cartItems,
      lineaN: cleanLinea,
      hoja: cleanHoja,
      fechaDespacho: cleanFecha,
      worker: workerForBatch,
      firma: confirmedSignature,
    });
  };

  // Paso 2: Confirmación definitiva desde el modal -> Graba en Supabase y descuenta stock
  const handleConfirmAndSaveBatch = async () => {
    if (!pendingConfirm || submitting) return;

    setSubmitting(true);
    const result = await onRegisterBatchDispatch(pendingConfirm);
    setSubmitting(false);

    if (!result.ok) {
      setPendingConfirm(null);
      setFeedback({
        type: 'error',
        text: result.message || 'No se pudo grabar la salida en Supabase.',
      });
      return;
    }

    setFeedback({
      type: 'success',
      text:
        result.message ||
        `Salida grabada (${pendingConfirm.items.length} ítems) para ${pendingConfirm.worker.nombre} · Línea ${pendingConfirm.lineaN}.`,
    });

    // Cerrar modal y limpiar carrito + encabezado + firma para un nuevo despacho
    await stopTopazIfActive();
    clearSignatureCanvas(signatureCanvasRef.current);
    setHasSignatureInk(false);
    setConfirmedSignature(null);
    setSigWebDiagnostic(null);
    setSigWebRuntimeError(null);
    setSignatureMode('idle');
    setSignatureNotice(null);
    setPendingConfirm(null);
    setCartItems([]);
    setQtyInputs({});
    setCodeDraft('');
    setDropdownOpen(false);
    setDniDraft('');
    setResolvedWorker(null);
    setDniNotFound(null);
    setLineaDraft('');
    setHojaDraft('');
    setFechaDraft(getPeruTodayYmd());
    refocusBarcodeInput();
  };

  const totalUnits = useMemo(
    () => cartItems.reduce((acc, item) => roundQty(acc + item.cantidad), 0),
    [cartItems]
  );

  const sectionVisualClass =
    flashState === 'success'
      ? 'bg-[#d1fae5] border-2 border-[#10b981] ring-2 ring-[#10b981]/30'
      : flashState === 'error'
        ? 'bg-[#fee2e2] border-2 border-[#ef4444] ring-2 ring-[#ef4444]/30'
        : cartItems.length > 0
          ? 'bg-emerald-50/75 border border-emerald-400/70'
          : 'bg-white/95 border border-cyan-700/30';

  const scannerInputVisualClass =
    flashState === 'success'
      ? 'border-2 border-[#10b981] bg-[#d1fae5]/80 focus:border-[#10b981] focus:ring-2 focus:ring-[#10b981]/35'
      : flashState === 'error'
        ? 'border-2 border-[#ef4444] bg-[#fee2e2]/80 focus:border-[#ef4444] focus:ring-2 focus:ring-[#ef4444]/35'
        : 'border-2 border-cyan-700/50 bg-cyan-50/35 focus:border-cyan-600 focus:ring-2 focus:ring-cyan-500/25';

  return (
    <>
      <section
        aria-label="Despacho Rápido por Código / Pistola"
        className={`${sectionVisualClass} backdrop-blur-[1px] rounded-lg overflow-visible shadow-md transition-colors duration-200`}
      >
        {/* Top Industrial Banner */}
        <div className="bg-gradient-to-r from-[#0f2942] via-[#15395b] to-[#0f3454] text-white px-4 py-2.5 rounded-t-lg flex flex-wrap items-center justify-between gap-2 border-b border-cyan-500/40">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded bg-cyan-500/20 border border-cyan-400/30">
              <ScanBarcode className="w-4 h-4 text-cyan-300" />
            </div>
            <div>
              <h2 className="text-xs sm:text-sm font-bold tracking-wide text-white">
                Despacho Rápido por Código / Pistola
              </h2>
              <p className="text-[11px] text-cyan-100/85">
                Completa el encabezado, escanea o haz clic para llenar el carrito y graba toda la salida junta
              </p>
            </div>
          </div>
          {(dniDraft || lineaDraft || hojaDraft || cartItems.length > 0) && (
            <button
              type="button"
              onClick={handleResetAll}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-cyan-100 hover:text-white bg-white/10 hover:bg-white/20 border border-white/20 rounded transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Limpiar todo
            </button>
          )}
        </div>

        <div className="p-4 space-y-4">
          {/* Bloque A: Encabezado Único del Despacho (DNI, Línea N° y N° de Hoja) */}
          <div className="bg-slate-50/90 border border-slate-200 rounded-md p-3.5 space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#0f2942]">
              Bloque A · Encabezado del Despacho (aplica a todo el carrito)
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-start">
              {/* 1. DNI Trabajador + Nombre/Cargo autocompletado */}
              <div className="sm:col-span-2 lg:col-span-5">
                <label
                  htmlFor="batch-dni-trabajador"
                  className="block text-[11px] font-bold text-slate-700 mb-1"
                >
                  DNI Trabajador *
                </label>
                <div className="flex flex-col sm:flex-row gap-2 items-stretch">
                  <div className="relative sm:w-32 shrink-0">
                    <input
                      ref={dniInputRef}
                      id="batch-dni-trabajador"
                      type="text"
                      maxLength={20}
                      value={dniDraft}
                      onChange={(e) => {
                        const next = normalizeScannerSearch(e.target.value);
                        setDniDraft(next);
                        setFeedback(null);
                        if (resolvedWorker && resolvedWorker.dni !== next.trim()) {
                          setResolvedWorker(null);
                        }
                        setDniNotFound(null);
                      }}
                      onBlur={() => {
                        if (dniDraft.trim()) {
                          void verifyDni(dniDraft);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void verifyDni(dniDraft).then((w) => {
                            if (w) lineaInputRef.current?.focus();
                          });
                        }
                      }}
                      placeholder="Ej. 45891234"
                      className="w-full h-9 px-2.5 text-xs font-mono-tabular font-semibold bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-cyan-600 focus:border-cyan-600"
                    />
                    {checkingDni && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-700 absolute right-2 top-1/2 -translate-y-1/2" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    {resolvedWorker ? (
                      <div className="h-9 px-2.5 rounded border border-emerald-300 bg-emerald-50 text-emerald-950 flex items-center gap-1.5 text-xs">
                        <UserCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span className="font-bold truncate">{resolvedWorker.nombre}</span>
                        <span className="text-emerald-700 font-medium truncate">
                          · {resolvedWorker.cargo}
                        </span>
                      </div>
                    ) : dniNotFound ? (
                      <div className="min-h-[36px] px-2.5 py-1 rounded border border-amber-300 bg-amber-50 text-amber-950 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                        <span className="inline-flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          DNI <strong>{dniNotFound}</strong> no hallado
                        </span>
                        {onOpenAddWorker && (
                          <button
                            type="button"
                            onClick={() => onOpenAddWorker(dniNotFound)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold text-white bg-[#0f2942] hover:bg-[#163a5f] rounded cursor-pointer"
                          >
                            <UserPlus className="w-3 h-3" />
                            Registrar
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="h-9 px-2.5 rounded border border-dashed border-slate-300 bg-white text-slate-400 flex items-center text-[11px] truncate">
                        Nombre y Cargo al ingresar DNI...
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* 2. Línea N° */}
              <div className="lg:col-span-3">
                <label
                  htmlFor="batch-linea-n"
                  className="block text-[11px] font-bold text-slate-700 mb-1"
                >
                  Línea N° *
                </label>
                <input
                  ref={lineaInputRef}
                  id="batch-linea-n"
                  type="text"
                  list="quick-lineas-list"
                  value={lineaDraft}
                  onChange={(e) => {
                    setFeedback(null);
                    setLineaDraft(normalizeScannerSearch(e.target.value));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      hojaInputRef.current?.focus();
                    }
                  }}
                  placeholder='Ej. 2"-PG-1042-A1A'
                  className="w-full h-9 px-2.5 text-xs font-mono-tabular font-semibold bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-cyan-600 focus:border-cyan-600"
                />
                <datalist id="quick-lineas-list">
                  {distinctLineas.map((linea) => (
                    <option key={linea} value={linea} />
                  ))}
                </datalist>
              </div>

              {/* 3. N° de Hoja */}
              <div className="lg:col-span-2">
                <label
                  htmlFor="batch-hoja"
                  className="block text-[11px] font-bold text-slate-700 mb-1"
                >
                  N° de Hoja *
                </label>
                <input
                  ref={hojaInputRef}
                  id="batch-hoja"
                  type="text"
                  maxLength={20}
                  value={hojaDraft}
                  onChange={(e) => {
                    setFeedback(null);
                    setHojaDraft(normalizeScannerSearch(e.target.value));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      refocusBarcodeInput();
                    }
                  }}
                  placeholder="Ej. 1 / 01"
                  className="w-full h-9 px-2.5 text-xs font-mono-tabular font-semibold bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-cyan-600 focus:border-cyan-600"
                />
              </div>

              {/* 4. Fecha de Despacho (América/Lima YYYY-MM-DD) */}
              <div className="lg:col-span-2">
                <label
                  htmlFor="batch-fecha-despacho"
                  className="block text-[11px] font-bold text-slate-700 mb-1"
                >
                  Fecha de Despacho *
                </label>
                <input
                  id="batch-fecha-despacho"
                  type="date"
                  value={fechaDraft}
                  onChange={(e) => {
                    setFeedback(null);
                    setFechaDraft(e.target.value);
                  }}
                  className="w-full h-9 px-2 text-xs font-mono-tabular font-semibold bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-cyan-600 focus:border-cyan-600 cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Bloque B: Lector + Carrito Temporal */}
          <div className="space-y-3">
            <div ref={searchBoxContainerRef} className="relative">
              <label
                htmlFor="quick-barcode-code"
                className="block text-[11px] font-bold uppercase tracking-wider text-[#0f2942] mb-1"
              >
                Bloque B · Lector de Código de Barras / Producto (Pistola o Clic Manual)
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <ScanBarcode className="w-4 h-4 text-cyan-700 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={codeInputRef}
                    id="quick-barcode-code"
                    type="text"
                    autoFocus
                    autoComplete="off"
                    value={codeDraft}
                    onFocus={() => setDropdownOpen(true)}
                    onClick={() => setDropdownOpen(true)}
                    onChange={(e) => {
                      setCodeDraft(normalizeScannerSearch(e.target.value));
                      setDropdownOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setDropdownOpen(true);
                        setHighlightedIdx((prev) =>
                          suggestions.length === 0 ? 0 : (prev + 1) % suggestions.length
                        );
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setDropdownOpen(true);
                        setHighlightedIdx((prev) =>
                          suggestions.length === 0
                            ? 0
                            : (prev - 1 + suggestions.length) % suggestions.length
                        );
                      } else if (e.key === 'Escape') {
                        setDropdownOpen(false);
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        handleScanOrEnter(codeDraft);
                      } else if (e.key === 'Tab' && codeDraft.trim()) {
                        e.preventDefault();
                        handleScanOrEnter(codeDraft);
                      }
                    }}
                    placeholder="Pistolear código (MAT00001) o escribir nombre para hacer clic..."
                    className={`w-full h-10 pl-9 pr-9 text-xs sm:text-sm font-mono-tabular font-bold rounded-md focus:outline-none text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-500 transition-colors duration-200 ${scannerInputVisualClass}`}
                  />
                  <button
                    type="button"
                    aria-label="Desplegar productos del Master General"
                    onClick={() => {
                      setDropdownOpen((prev) => !prev);
                      refocusBarcodeInput();
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-[#0f2942] cursor-pointer"
                  >
                    <ChevronDown
                      className={`w-4 h-4 transition-transform duration-150 ${
                        dropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {/* Interactive Dropdown for Manual Click Selection */}
                  {dropdownOpen && isConfigured && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-slate-300 rounded-md shadow-xl max-h-64 overflow-y-auto">
                      {suggestions.length === 0 ? (
                        <div className="px-3.5 py-3 text-xs text-slate-500">
                          {masterItems.length === 0
                            ? 'Aún no hay productos en Master General (Stock).'
                            : `Sin coincidencias en Master General para "${codeDraft}".`}
                        </div>
                      ) : (
                        <>
                          <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600 flex justify-between">
                            <span>Master General · Haz clic para agregar al carrito</span>
                            <span>{suggestions.length} mostrados</span>
                          </div>
                          {suggestions.map((item, idx) => {
                            const alreadyInCart = inCartQtyByKey.get(item.normalizedDesc) ?? 0;
                            const remainingAfterCart = roundQty(
                              item.stockActual - alreadyInCart
                            );
                            const isActive = idx === highlightedIdx;
                            return (
                              <button
                                key={item.key}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  addMasterItemToCart(item);
                                }}
                                onMouseEnter={() => setHighlightedIdx(idx)}
                                className={`w-full px-3 py-2 text-left border-b border-slate-100 last:border-b-0 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                                  isActive ? 'bg-cyan-50' : 'hover:bg-slate-50'
                                }`}
                              >
                                <div className="min-w-0 flex-1 flex items-center gap-2.5">
                                  <span className="font-mono-tabular font-bold text-xs text-[#0f2942] bg-sky-100 px-2 py-0.5 rounded shrink-0">
                                    {item.codigo || 'S/C'}
                                  </span>
                                  <span className="text-xs font-medium text-slate-900 truncate">
                                    {item.descripcion}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2.5 shrink-0 text-[11px] font-mono-tabular">
                                  <span className="text-slate-500 uppercase">
                                    {item.und || 'UND'}
                                  </span>
                                  <span
                                    className={`font-bold ${
                                      remainingAfterCart <= 0
                                        ? 'text-red-700'
                                        : 'text-emerald-800'
                                    }`}
                                  >
                                    Stock: {formatQuantity(remainingAfterCart)}
                                  </span>
                                  <Plus className="w-3.5 h-3.5 text-cyan-700" />
                                </div>
                              </button>
                            );
                          })}
                        </>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleScanOrEnter(codeDraft)}
                  disabled={!codeDraft.trim() || !isConfigured}
                  className="inline-flex items-center justify-center gap-1.5 px-4 h-10 text-xs font-bold text-white bg-cyan-700 hover:bg-cyan-600 disabled:opacity-45 rounded-md shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Agregar al Carrito
                </button>
              </div>
            </div>

            {/* Inline Feedback */}
            {feedback && (
              <div
                role="status"
                className={`flex items-center gap-2 px-3 py-2 rounded-md border text-xs font-medium ${
                  feedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                    : 'bg-red-50 border-red-300 text-red-900'
                }`}
              >
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            {/* Tabla Siempre Visible "Carrito de Salida" */}
            <div className="border border-slate-300 rounded-md overflow-hidden shadow-xs bg-white">
              <div className="bg-slate-100 border-b border-slate-300 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShoppingCart className="w-4 h-4 text-[#0f2942]" />
                  <span className="text-xs font-bold text-[#0f2942]">
                    Carrito de Salida
                  </span>
                  <span className="text-xs text-slate-600 font-mono-tabular">
                    ({cartItems.length} {cartItems.length === 1 ? 'ítem' : 'ítems'} ·{' '}
                    {formatQuantity(totalUnits)} unidades)
                  </span>
                </div>
                {cartItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCartItems([]);
                      setQtyInputs({});
                      refocusBarcodeInput();
                    }}
                    className="text-[11px] font-semibold text-red-700 hover:text-red-900 hover:underline cursor-pointer"
                  >
                    Vaciar carrito
                  </button>
                )}
              </div>

              <div className="overflow-x-auto max-h-64">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-[#0f2942] text-white sticky top-0 z-10">
                    <tr>
                      <th className="border-r border-[#1e4368] px-2.5 py-2 text-[11px] font-semibold whitespace-nowrap w-32">
                        Código
                      </th>
                      <th className="border-r border-[#1e4368] px-2.5 py-2 text-[11px] font-semibold">
                        Descripción
                      </th>
                      <th className="border-r border-[#1e4368] px-2.5 py-2 text-[11px] font-semibold text-center whitespace-nowrap w-20">
                        Unidad
                      </th>
                      <th className="border-r border-[#1e4368] px-2.5 py-2 text-[11px] font-semibold text-right whitespace-nowrap w-36">
                        Cantidad
                      </th>
                      <th className="px-2 py-2 text-[11px] font-semibold text-center whitespace-nowrap w-16">
                        Eliminar
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {cartItems.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-6 text-center text-xs text-slate-500 bg-white"
                        >
                          El Carrito de Salida está vacío. Escanea un código con la pistola o
                          selecciona un producto arriba para agregarlo sin grabar aún en Supabase.
                        </td>
                      </tr>
                    ) : (
                      cartItems.map((item) => {
                        const exceedsStock = item.cantidad > item.stockDisponible;
                        return (
                          <tr
                            key={item.key}
                            className="border-b border-slate-200 last:border-b-0 bg-white hover:bg-cyan-50/60 transition-colors duration-150"
                          >
                            <td className="border-r border-slate-200 px-2.5 py-1.5 font-mono-tabular font-bold text-[#0f2942] whitespace-nowrap">
                              {item.codigo}
                            </td>
                            <td className="border-r border-slate-200 px-2.5 py-1.5 text-slate-900">
                              <div className="font-medium leading-snug">{item.descripcion}</div>
                              <div className="text-[10px] text-slate-500 font-mono-tabular mt-0.5">
                                Cat: {item.categoria} · Stock disp.:{' '}
                                <span
                                  className={
                                    exceedsStock
                                      ? 'text-red-700 font-bold'
                                      : 'text-emerald-800 font-semibold'
                                  }
                                >
                                  {formatQuantity(item.stockDisponible)}
                                </span>
                              </div>
                            </td>
                            <td className="border-r border-slate-200 px-2.5 py-1.5 text-center font-mono-tabular uppercase font-semibold text-slate-700 whitespace-nowrap">
                              {item.unidad}
                            </td>
                            <td className="border-r border-slate-200 p-1">
                              <input
                                type="number"
                                step="any"
                                min="0.001"
                                aria-label={`Cantidad a retirar de ${item.codigo}`}
                                value={qtyInputs[item.key] ?? formatQuantity(item.cantidad)}
                                onChange={(e) => handleChangeItemQty(item.key, e.target.value)}
                                onBlur={() => handleBlurItemQty(item.key)}
                                className={`w-full h-7 px-2 text-right font-mono-tabular text-xs font-bold rounded border focus:outline-none focus:ring-2 ${
                                  exceedsStock
                                    ? 'border-red-500 bg-red-50 text-red-900 focus:ring-red-500'
                                    : 'border-slate-300 bg-white text-slate-950 focus:ring-cyan-600'
                                }`}
                              />
                            </td>
                            <td className="px-2 py-1 text-center">
                              <button
                                type="button"
                                onClick={() => handleRemoveCartItem(item.key)}
                                title="Eliminar ítem del carrito"
                                aria-label={`Eliminar ${item.codigo} del carrito`}
                                className="p-1.5 text-red-600 hover:text-red-800 hover:bg-red-50 rounded transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* BLOQUE C · CONFORMIDAD Y FIRMA DE RECEPCIÓN (TOPAZ) */}
            <div className="bg-slate-50/90 border border-slate-300 rounded-md p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <PenTool className="w-4 h-4 text-[#0f2942] shrink-0" />
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#0f2942]">
                    Bloque C · Conformidad y Firma de Recepción (Topaz)
                  </span>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold border rounded ${
                    signatureMode === 'accepted'
                      ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                      : signatureMode === 'topaz-active'
                        ? 'bg-cyan-50 text-cyan-900 border-cyan-300'
                        : signatureMode === 'fallback-canvas'
                          ? 'bg-amber-50 text-amber-950 border-amber-300'
                          : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  {signatureMode === 'probing' && (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  )}
                  {signatureMode === 'accepted' && (
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                  )}
                  {signatureMode === 'accepted' && confirmedSignature
                    ? `Firma aceptada · ${confirmedSignature.timestampDisplay}`
                    : signatureMode === 'topaz-active'
                      ? `Pad Topaz activo${sigWebVersion ? ` (${sigWebVersion})` : ''} · Trazos: ${livePadMetrics.strokes} · Puntos: ${livePadMetrics.points}`
                      : signatureMode === 'fallback-canvas'
                        ? 'Modo mouse / pantalla táctil activo'
                        : signatureMode === 'probing'
                          ? 'Buscando Topaz SigWeb...'
                          : 'Obligatoria antes de grabar'}
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
                {/* HTML5 Signature Canvas */}
                <div className="lg:col-span-8">
                  <div
                    className={`relative rounded-md border-2 overflow-hidden bg-white shadow-inner ${
                      confirmedSignature
                        ? 'border-emerald-500 ring-1 ring-emerald-400/40'
                        : signatureMode === 'topaz-active'
                          ? 'border-cyan-600'
                          : 'border-slate-300'
                    }`}
                  >
                    <canvas
                      ref={signatureCanvasRef}
                      width={640}
                      height={210}
                      onPointerDown={handleCanvasPointerDown}
                      onPointerMove={handleCanvasPointerMove}
                      onPointerUp={handleCanvasPointerUp}
                      onPointerCancel={handleCanvasPointerUp}
                      aria-label="Área de firma de recepción Topaz o táctil"
                      className={`w-full h-[190px] sm:h-[210px] block touch-none select-none ${
                        confirmedSignature ? 'cursor-default' : 'cursor-crosshair'
                      }`}
                    />

                    {!hasSignatureInk && !confirmedSignature && (
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-end pb-7 px-4">
                        <div className="w-4/5 border-b border-dashed border-slate-300 mb-1.5" />
                        <span className="text-[11px] font-medium text-slate-400 text-center">
                          Firma aquí con el Pad Topaz SigWeb, mouse o pantalla táctil
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Controles de Captura Topaz / Limpiar / Aceptar */}
                <div className="lg:col-span-4 flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={submitting || signatureMode === 'probing'}
                    onClick={() => {
                      void handleStartTopazCapture();
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-bold text-white bg-[#0f2942] hover:bg-[#163a5f] disabled:opacity-50 rounded-md shadow-xs transition-colors cursor-pointer"
                  >
                    {signatureMode === 'probing' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Tablet className="w-3.5 h-3.5 text-cyan-300" />
                    )}
                    Activar Lector Topaz
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        void handleClearSignature();
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <Eraser className="w-3.5 h-3.5" />
                      Limpiar
                    </button>

                    <button
                      type="button"
                      disabled={submitting || Boolean(confirmedSignature)}
                      onClick={() => {
                        void handleAcceptSignature();
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-cyan-700 hover:bg-cyan-600 disabled:opacity-50 rounded-md shadow-xs transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {confirmedSignature ? 'Aceptada' : 'Aceptar Firma'}
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-600 leading-snug">
                    Al aceptar se estampa en la esquina inferior derecha la fecha/hora exacta (
                    <span className="font-mono-tabular font-semibold">DD/MM/YYYY HH:mm:ss</span>),
                    DNI y nombre del trabajador.
                  </p>
                </div>
              </div>

              {signatureNotice && (
                <div
                  role="status"
                  className={`flex items-start gap-2 px-3 py-2 rounded-md border text-xs font-medium ${
                    signatureNotice.type === 'success'
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                      : signatureNotice.type === 'error'
                        ? 'bg-red-50 border-red-300 text-red-900'
                        : 'bg-sky-50 border-sky-300 text-sky-950'
                  }`}
                >
                  {signatureNotice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  ) : signatureNotice.type === 'error' ? (
                    <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  ) : (
                    <Tablet className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                  )}
                  <span>{signatureNotice.text}</span>
                </div>
              )}

              {((sigWebDiagnostic && !sigWebDiagnostic.available) || sigWebRuntimeError) && (
                <div
                  role="alert"
                  className="bg-amber-50/90 border border-amber-300 rounded-md px-3 py-2.5 text-[11px] text-amber-950 space-y-1.5"
                >
                  <div className="font-bold text-amber-900">
                    Detalle de diagnóstico SigWeb (puertos 47290 / 47289):
                  </div>
                  {sigWebRuntimeError && (
                    <div className="font-mono-tabular text-red-800">
                      • Sesión activa: {sigWebRuntimeError}
                    </div>
                  )}
                  {sigWebDiagnostic?.attempts.map((attempt) => (
                    <div
                      key={attempt.endpoint}
                      className="font-mono-tabular text-[11px] text-amber-950/90"
                    >
                      • <span className="font-semibold">{attempt.endpoint}</span>:{' '}
                      {attempt.detail}
                    </div>
                  ))}
                  <div className="text-[11px] text-amber-900 pt-0.5">
                    Nota: Si usas Topaz SigWeb en Windows, verifica que el servicio esté iniciado,
                    autoriza el acceso a red local en el navegador y confía en el certificado local de{' '}
                    <span className="font-mono-tabular font-semibold">
                      https://localhost:47290/SigWeb/SigWebVersion
                    </span>
                    . Mientras tanto puedes firmar directamente con el mouse o pantalla táctil.
                  </div>
                </div>
              )}
            </div>

            {/* Botón Único de Guardado (requiere firma aceptada en Bloque C) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="space-y-0.5">
                <p className="text-[11px] text-slate-600">
                  Al grabar se guardan todos los ítems en Supabase con fecha/hora exacta y se
                  descuenta el stock en <strong className="text-[#0f2942]">MASTER GENERAL</strong>.
                </p>
                {cartItems.length > 0 && !confirmedSignature && (
                  <p className="text-[11px] font-semibold text-amber-800">
                    Firma requerida: acepta la firma en el Bloque C para habilitar &ldquo;Grabar Salida Completa&rdquo;.
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={
                  submitting ||
                  !isConfigured ||
                  cartItems.length === 0 ||
                  !confirmedSignature
                }
                onClick={() => {
                  void handlePrepareBatchConfirm();
                }}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 disabled:cursor-not-allowed rounded-md shadow-sm transition-all duration-150 whitespace-nowrap cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <PackageCheck className="w-4 h-4" />
                )}
                Grabar Salida Completa ({cartItems.length}{' '}
                {cartItems.length === 1 ? 'ítem' : 'ítems'})
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Modal de Confirmación antes de Grabar ("¿Los datos son correctos?") */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-batch-dispatch-title"
        >
          <div className="bg-white rounded-lg shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden">
            {/* Modal Header */}
            <div className="bg-gradient-to-r from-[#0f2942] via-[#15395b] to-[#0f3454] text-white px-5 py-3.5 flex items-center gap-2.5 border-b border-cyan-500/40">
              <div className="p-1.5 rounded bg-cyan-500/20 border border-cyan-400/30">
                <PackageCheck className="w-4 h-4 text-cyan-300" />
              </div>
              <div>
                <h3
                  id="confirm-batch-dispatch-title"
                  className="text-sm sm:text-base font-bold tracking-tight"
                >
                  ¿Los datos son correctos?
                </h3>
                <p className="text-[11px] text-cyan-100/85">
                  Revisa los datos del despacho antes de grabar en Supabase y descontar stock.
                </p>
              </div>
            </div>

            <div className="p-5 space-y-4">
              {/* Resumen Trabajador y Ubicación */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Trabajador que Retira
                  </div>
                  <div className="text-xs font-bold text-[#0f2942]">
                    {pendingConfirm.worker.nombre}
                  </div>
                  <div className="text-xs text-slate-700">
                    Cargo: <span className="font-semibold">{pendingConfirm.worker.cargo}</span>
                  </div>
                  <div className="text-xs text-slate-700 font-mono-tabular">
                    DNI: <span className="font-bold">{pendingConfirm.worker.dni}</span>
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Ubicación de Destino
                  </div>
                  <div className="text-xs text-slate-700">
                    Línea N°:{' '}
                    <span className="font-mono-tabular font-bold text-[#0f2942]">
                      {pendingConfirm.lineaN}
                    </span>
                  </div>
                  <div className="text-xs text-slate-700">
                    N° de Hoja:{' '}
                    <span className="font-mono-tabular font-bold text-[#0f2942]">
                      {pendingConfirm.hoja}
                    </span>
                  </div>
                  <div className="text-xs text-slate-700">
                    Fecha de Despacho:{' '}
                    <span className="font-mono-tabular font-bold text-[#0f2942]">
                      {pendingConfirm.fechaDespacho.split('-').reverse().join('/')}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 pt-0.5 font-mono-tabular">
                    Total:{' '}
                    <strong className="text-slate-900">
                      {pendingConfirm.items.length}
                    </strong>{' '}
                    {pendingConfirm.items.length === 1 ? 'ítem' : 'ítems'} ·{' '}
                    <strong className="text-slate-900">
                      {formatQuantity(
                        pendingConfirm.items.reduce(
                          (acc, it) => roundQty(acc + it.cantidad),
                          0
                        )
                      )}
                    </strong>{' '}
                    unid.
                  </div>
                </div>
              </div>

              {/* Resumen Compacto de Materiales */}
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#0f2942] mb-1.5">
                  Resumen de Materiales ({pendingConfirm.items.length})
                </div>
                <div className="border border-slate-200 rounded-md overflow-hidden max-h-60 overflow-y-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="bg-[#0f2942] text-white sticky top-0">
                      <tr>
                        <th className="border-r border-[#1e4368] px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap w-28">
                          Código
                        </th>
                        <th className="border-r border-[#1e4368] px-2.5 py-1.5 text-[11px] font-semibold">
                          Descripción
                        </th>
                        <th className="px-2.5 py-1.5 text-[11px] font-semibold text-right whitespace-nowrap w-28">
                          Cantidad
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingConfirm.items.map((item) => (
                        <tr
                          key={item.key}
                          className="border-b border-slate-200 last:border-b-0 odd:bg-white even:bg-slate-50/60"
                        >
                          <td className="border-r border-slate-200 px-2.5 py-1.5 font-mono-tabular font-bold text-[#0f2942] whitespace-nowrap">
                            {item.codigo}
                          </td>
                          <td className="border-r border-slate-200 px-2.5 py-1.5 text-slate-900">
                            {item.descripcion}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono-tabular font-bold text-emerald-900 whitespace-nowrap">
                            {formatQuantity(item.cantidad)}{' '}
                            <span className="text-[10px] font-semibold text-slate-500 uppercase">
                              {item.unidad}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Vista previa de Firma de Recepción sellada */}
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Conformidad y Firma de Recepción
                  </div>
                  <div className="text-xs font-bold text-[#0f2942]">
                    {pendingConfirm.firma.nombre} · DNI {pendingConfirm.firma.dni}
                  </div>
                  <div className="text-[11px] font-mono-tabular text-slate-700">
                    Sellado: {pendingConfirm.firma.timestampDisplay}
                  </div>
                </div>
                <img
                  src={pendingConfirm.firma.imageBase64}
                  alt={`Firma de recepción de ${pendingConfirm.firma.nombre}`}
                  className="h-20 w-auto max-w-[260px] object-contain bg-white border border-slate-300 rounded"
                />
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setPendingConfirm(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors disabled:opacity-50 cursor-pointer"
              >
                Cancelar / Revisar
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  void handleConfirmAndSaveBatch();
                }}
                className="inline-flex items-center gap-2 px-5 py-2 text-xs font-bold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 rounded-md shadow-xs transition-all disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                Sí, Confirmar y Grabar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
