import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  PackageCheck,
  RotateCcw,
  ScanBarcode,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type {
  MasterStockItem,
  MaterialIsometrico,
  Trabajador,
} from '../types/database';
import {
  computeRestaSalir,
  findMasterItemByCode,
  formatQuantity,
  normalizeScannerSearch,
  parseNumericInput,
} from '../utils/formatters';

export interface QuickDispatchRequest {
  masterItem: MasterStockItem;
  pendingRow: MaterialIsometrico | null;
  lineaN: string;
  cantidad: number;
  dni: string;
  resolvedWorker: Pick<Trabajador, 'dni' | 'nombre' | 'cargo'> | null;
}

export interface QuickDispatchResult {
  ok: boolean;
  message?: string;
  unregisteredDni?: string;
}

interface QuickBarcodeDispatchBarProps {
  isConfigured: boolean;
  isAdmin: boolean;
  masterItems: MasterStockItem[];
  materials: MaterialIsometrico[];
  distinctLineas: string[];
  onLookupWorker: (
    dni: string
  ) => Promise<Pick<Trabajador, 'dni' | 'nombre' | 'cargo'> | null>;
  onRegisterDispatch: (
    payload: QuickDispatchRequest
  ) => Promise<QuickDispatchResult>;
  onOpenAddWorker?: (dni: string) => void;
}

export const QuickBarcodeDispatchBar: React.FC<QuickBarcodeDispatchBarProps> = ({
  isConfigured,
  isAdmin,
  masterItems,
  materials,
  distinctLineas,
  onLookupWorker,
  onRegisterDispatch,
  onOpenAddWorker,
}) => {
  const codeInputRef = useRef<HTMLInputElement | null>(null);
  const qtyInputRef = useRef<HTMLInputElement | null>(null);
  const dniInputRef = useRef<HTMLInputElement | null>(null);

  const [codeDraft, setCodeDraft] = useState('');
  const [selectedPendingId, setSelectedPendingId] = useState<string>('NEW');
  const [lineaDraft, setLineaDraft] = useState('');
  const [cantDraft, setCantDraft] = useState('1');
  const [dniDraft, setDniDraft] = useState('');

  const [resolvedWorker, setResolvedWorker] = useState<Pick<
    Trabajador,
    'dni' | 'nombre' | 'cargo'
  > | null>(null);
  const [checkingDni, setCheckingDni] = useState(false);
  const [dniNotFound, setDniNotFound] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const matchedMaster = useMemo(
    () => findMasterItemByCode(masterItems, codeDraft),
    [masterItems, codeDraft]
  );

  const pendingRowsForMaterial = useMemo(() => {
    if (!matchedMaster) return [];
    return materials.filter(
      (row) =>
        row.estado === 'POR RETIRAR' &&
        row.descripcion.trim().replace(/\s+/g, ' ').toUpperCase() ===
          matchedMaster.normalizedDesc
    );
  }, [matchedMaster, materials]);

  const selectedPendingRow = useMemo(() => {
    if (selectedPendingId === 'NEW') return null;
    const numericId = Number(selectedPendingId);
    return pendingRowsForMaterial.find((r) => r.id === numericId) ?? null;
  }, [selectedPendingId, pendingRowsForMaterial]);

  // Reset pending row selection when scanned material changes
  useEffect(() => {
    setSelectedPendingId('NEW');
  }, [matchedMaster?.key]);

  const handleSelectPendingRow = (value: string) => {
    setSelectedPendingId(value);
    if (value === 'NEW') return;
    const row = pendingRowsForMaterial.find((r) => r.id === Number(value));
    if (!row) return;
    if (row.linea_n.trim()) {
      setLineaDraft(normalizeScannerSearch(row.linea_n));
    }
    const saldo = computeRestaSalir(row.cantidad_soli, row.cant_ret);
    setCantDraft(formatQuantity(saldo > 0 ? saldo : 1));
    if (row.dni.trim()) {
      setDniDraft(row.dni.trim());
      if (row.nombre.trim()) {
        setResolvedWorker({
          dni: row.dni.trim(),
          nombre: row.nombre.trim(),
          cargo: row.cargo.trim(),
        });
        setDniNotFound(null);
      }
    }
  };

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!isConfigured) {
      setFeedback({
        type: 'error',
        text: 'Configura Supabase antes de registrar despachos.',
      });
      return;
    }

    if (!matchedMaster) {
      setFeedback({
        type: 'error',
        text: 'Escanea o ingresa un CÓDIGO válido existente en Master General.',
      });
      codeInputRef.current?.focus();
      return;
    }

    const qty = parseNumericInput(cantDraft);
    if (qty <= 0) {
      setFeedback({
        type: 'error',
        text: 'Ingresa una Cantidad a Retirar mayor a 0.',
      });
      qtyInputRef.current?.focus();
      return;
    }

    const cleanLinea = lineaDraft.trim();
    if (!selectedPendingRow && !cleanLinea) {
      setFeedback({
        type: 'error',
        text: 'Ingresa la Línea N° o selecciona una fila pendiente del isométrico.',
      });
      return;
    }

    setSubmitting(true);
    let workerForDispatch = resolvedWorker;
    if (dniDraft.trim() && (!workerForDispatch || workerForDispatch.dni !== dniDraft.trim())) {
      workerForDispatch = await verifyDni(dniDraft);
    }

    const result = await onRegisterDispatch({
      masterItem: matchedMaster,
      pendingRow: selectedPendingRow,
      lineaN: cleanLinea || selectedPendingRow?.linea_n || '',
      cantidad: qty,
      dni: dniDraft.trim(),
      resolvedWorker: workerForDispatch,
    });
    setSubmitting(false);

    if (!result.ok) {
      setFeedback({
        type: 'error',
        text: result.message || 'No se pudo registrar la salida.',
      });
      if (result.unregisteredDni) {
        setDniNotFound(result.unregisteredDni);
      }
      return;
    }

    setFeedback({
      type: 'success',
      text:
        result.message ||
        `Salida registrada: ${formatQuantity(qty)} ${matchedMaster.und} de ${
          matchedMaster.codigo || matchedMaster.descripcion
        }`,
    });

    // Clear scanned code & quantity so cursor is ready immediately for next barcode
    setCodeDraft('');
    setSelectedPendingId('NEW');
    setCantDraft('1');
    requestAnimationFrame(() => {
      codeInputRef.current?.focus();
    });
  };

  const stockBadgeClass = !matchedMaster
    ? ''
    : matchedMaster.estadoStock === 'CON STOCK'
      ? 'bg-green-100 text-green-900 border-green-300'
      : matchedMaster.estadoStock === 'STOCK BAJO'
        ? 'bg-yellow-100 text-amber-950 border-yellow-400'
        : 'bg-red-100 text-red-900 border-red-300';

  return (
    <section
      aria-label="Despacho Rápido por Código / Pistola"
      className="bg-white border-2 border-[#1e3a5f] rounded-md overflow-hidden shadow-xs"
    >
      <div className="bg-[#1e3a5f] text-white px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ScanBarcode className="w-4 h-4 shrink-0 text-sky-200" />
          <h2 className="text-xs sm:text-sm font-bold tracking-wide">
            Despacho Rápido por Código / Pistola
          </h2>
        </div>
        <span className="text-[11px] text-slate-200">
          Escanea código (MAT00001 / MAT-00001) · Normalización automática (&apos; → -)
        </span>
      </div>

      <form onSubmit={handleSubmit} className="p-3.5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
          {/* 1. CÓDIGO (Pistola) */}
          <div className="lg:col-span-3">
            <label
              htmlFor="quick-barcode-code"
              className="block text-[11px] font-bold text-[#1e3a5f] mb-1"
            >
              1. Código de Barras *
            </label>
            <div className="relative">
              <ScanBarcode className="w-4 h-4 text-[#1e3a5f] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={codeInputRef}
                id="quick-barcode-code"
                type="text"
                list="master-quick-codes-list"
                value={codeDraft}
                onChange={(e) => {
                  setFeedback(null);
                  setCodeDraft(normalizeScannerSearch(e.target.value));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && matchedMaster) {
                    e.preventDefault();
                    qtyInputRef.current?.focus();
                    qtyInputRef.current?.select();
                  }
                }}
                placeholder="Pistolear o escribir MAT00001..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs font-mono-tabular font-bold border-2 border-[#1e3a5f]/40 rounded focus:outline-none focus:border-[#1e3a5f] focus:ring-2 focus:ring-[#1e3a5f]/20 bg-sky-50/40"
              />
              <datalist id="master-quick-codes-list">
                {masterItems
                  .filter((m) => Boolean(m.codigo))
                  .map((m) => (
                    <option
                      key={m.key}
                      value={m.codigo}
                      label={`${m.descripcion} (Stock: ${formatQuantity(m.stockActual)} ${m.und})`}
                    />
                  ))}
              </datalist>
            </div>
          </div>

          {/* 2. Línea N° o Fila pendiente */}
          <div className="lg:col-span-3">
            <label
              htmlFor="quick-linea-n"
              className="block text-[11px] font-semibold text-slate-700 mb-1"
            >
              2. Línea N° {pendingRowsForMaterial.length > 0 ? '/ Pendiente' : '*'}
            </label>
            <input
              id="quick-linea-n"
              type="text"
              list="quick-lineas-list"
              value={lineaDraft}
              onChange={(e) => setLineaDraft(normalizeScannerSearch(e.target.value))}
              placeholder='Ej. 2"-PG-1042-A1A'
              className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
            />
            <datalist id="quick-lineas-list">
              {distinctLineas.map((linea) => (
                <option key={linea} value={linea} />
              ))}
            </datalist>
          </div>

          {/* 3. Cantidad a Retirar */}
          <div className="lg:col-span-2">
            <label
              htmlFor="quick-cant-ret"
              className="block text-[11px] font-semibold text-slate-700 mb-1"
            >
              3. Cantidad a Retirar *
            </label>
            <input
              ref={qtyInputRef}
              id="quick-cant-ret"
              type="number"
              step="any"
              min="0.001"
              value={cantDraft}
              onChange={(e) => setCantDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !dniDraft.trim()) {
                  e.preventDefault();
                  dniInputRef.current?.focus();
                  dniInputRef.current?.select();
                }
              }}
              className="w-full px-2.5 py-1.5 text-xs text-right font-mono-tabular font-bold border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
            />
          </div>

          {/* 4. DNI Trabajador */}
          <div className="lg:col-span-2">
            <label
              htmlFor="quick-dni"
              className="block text-[11px] font-semibold text-slate-700 mb-1"
            >
              4. DNI Trabajador
            </label>
            <div className="relative">
              <input
                ref={dniInputRef}
                id="quick-dni"
                type="text"
                maxLength={20}
                value={dniDraft}
                onChange={(e) => {
                  const next = normalizeScannerSearch(e.target.value);
                  setDniDraft(next);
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
                placeholder="DNI..."
                className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              />
              {checkingDni && (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1e3a5f] absolute right-2 top-1/2 -translate-y-1/2" />
              )}
            </div>
          </div>

          {/* 5. Submit */}
          <div className="lg:col-span-2 flex items-center gap-1.5">
            <button
              type="submit"
              disabled={submitting || !matchedMaster}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded transition-colors whitespace-nowrap cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <PackageCheck className="w-3.5 h-3.5" />
              )}
              Registrar Salida
            </button>

            {(lineaDraft || dniDraft || codeDraft) && (
              <button
                type="button"
                title="Limpiar campos de despacho"
                onClick={() => {
                  setCodeDraft('');
                  setSelectedPendingId('NEW');
                  setLineaDraft('');
                  setCantDraft('1');
                  setDniDraft('');
                  setResolvedWorker(null);
                  setDniNotFound(null);
                  setFeedback(null);
                  codeInputRef.current?.focus();
                }}
                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-300 rounded transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Live Matched Material Preview from Master General */}
        {codeDraft.trim() && (
          <div
            className={`rounded border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-3 ${
              matchedMaster
                ? 'bg-slate-50 border-slate-300 text-slate-900'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            {matchedMaster ? (
              <>
                <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
                  <span className="font-mono-tabular font-bold text-[#1e3a5f] px-2 py-0.5 bg-sky-100 rounded border border-sky-200">
                    {matchedMaster.codigo}
                  </span>
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900">
                      {matchedMaster.descripcion}
                    </span>
                    <span className="ml-2 text-[11px] font-mono-tabular text-slate-600">
                      Und: <strong className="text-slate-900">{matchedMaster.und || 'UND'}</strong>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <span className="text-xs text-slate-700">
                    Stock Actual:{' '}
                    <strong className="font-mono-tabular text-sm text-slate-950">
                      {formatQuantity(matchedMaster.stockActual)}
                    </strong>{' '}
                    <span className="text-[11px] uppercase">{matchedMaster.und}</span>
                  </span>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-bold rounded border ${stockBadgeClass}`}
                  >
                    {matchedMaster.estadoStock}
                  </span>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  El código <strong className="font-mono-tabular">{codeDraft}</strong> no
                  figura en Master General (Stock). Verifica el código o registra primero su
                  ingreso.
                </span>
              </div>
            )}
          </div>
        )}

        {/* Optional selector when pending isometric lines exist for this material */}
        {matchedMaster && pendingRowsForMaterial.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5 bg-sky-50/70 border border-sky-200 rounded px-3 py-2 text-xs">
            <label
              htmlFor="quick-pending-row"
              className="font-semibold text-[#1e3a5f] whitespace-nowrap"
            >
              Fila pendiente en isométrico ({pendingRowsForMaterial.length}):
            </label>
            <select
              id="quick-pending-row"
              value={selectedPendingId}
              onChange={(e) => handleSelectPendingRow(e.target.value)}
              className="flex-1 min-w-[240px] px-2.5 py-1 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
            >
              <option value="NEW">+ Nueva salida directa (usar Línea N° escrita)</option>
              {pendingRowsForMaterial.map((r) => {
                const saldo = computeRestaSalir(r.cantidad_soli, r.cant_ret);
                return (
                  <option key={r.id} value={String(r.id)}>
                    Línea {r.linea_n} · Hoja {r.hoja || '-'} · Item {r.item_marl || '-'} (Soli:{' '}
                    {formatQuantity(r.cantidad_soli)} · Saldo por salir:{' '}
                    {formatQuantity(saldo)} {r.unidad})
                  </option>
                );
              })}
            </select>
          </div>
        )}

        {/* Resolved Worker & Dispatch Feedback */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {resolvedWorker && (
              <span className="inline-flex items-center gap-1.5 text-emerald-900 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded">
                <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                <strong>{resolvedWorker.nombre}</strong>
                <span className="text-emerald-700">({resolvedWorker.cargo})</span>
              </span>
            )}
            {dniNotFound && (
              <span className="inline-flex items-center gap-2 text-amber-900 bg-amber-50 border border-amber-300 px-2.5 py-1 rounded">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                <span>
                  DNI <strong className="font-mono-tabular">{dniNotFound}</strong> no
                  registrado en trabajadores.
                </span>
                {isAdmin && onOpenAddWorker && (
                  <button
                    type="button"
                    onClick={() => onOpenAddWorker(dniNotFound)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded cursor-pointer"
                  >
                    <UserPlus className="w-3 h-3" />
                    Registrar
                  </button>
                )}
              </span>
            )}
          </div>

          {feedback && (
            <div
              role="status"
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded border text-xs font-medium ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-red-50 border-red-300 text-red-900'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-red-700 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      </form>
    </section>
  );
};
