import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Lock,
  RotateCcw,
  ScanBarcode,
  Unlock,
  XCircle,
} from 'lucide-react';
import type { EstadoFisico, MasterStockItem } from '../types/database';
import {
  findMasterItemByCode,
  formatFechaCorta,
  getPeruCurrentHms,
  normalizeScannerSearch,
} from '../utils/formatters';

export type EstadoFisicoFilter = 'TODOS' | EstadoFisico;

interface PhysicalVerificationBarProps {
  masterItems: MasterStockItem[];
  isConfigured: boolean;
  loading: boolean;
  filterEstadoFisico: EstadoFisicoFilter;
  onFilterEstadoFisicoChange: (next: EstadoFisicoFilter) => void;
  lockedItemKey: string | null;
  onLockedItemKeyChange: (key: string | null) => void;
  onVerifyItem: (
    item: MasterStockItem,
    timestamp: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onLogDuplicateScan?: (item: MasterStockItem) => void;
  onRequestReset: () => void;
}

type FeedbackState =
  | { type: 'success'; codigo: string; descripcion: string; timestamp: string }
  | { type: 'not-found'; codigo: string }
  | { type: 'error'; message: string }
  | null;

interface LockedAlertState {
  codigo: string;
  descripcion: string;
  prevTimestamp: string;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    return new AudioCtx();
  } catch {
    return null;
  }
}

function playVerifySuccessSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const playTone = (freq: number, start: number, duration: number, gainVal: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(gainVal, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration);
    };
    playTone(880, now, 0.08, 0.14);
    playTone(1174.66, now + 0.075, 0.1, 0.16);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    void ctx.close().catch(() => {});
  }
}

function playNotFoundSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(280, now);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    void ctx.close().catch(() => {});
  }
}

function playDuplicateLockAlarm(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    for (let i = 0; i < 3; i += 1) {
      const start = now + i * 0.19;
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const gain = ctx.createGain();

      oscA.type = 'sawtooth';
      oscB.type = 'square';
      oscA.frequency.setValueAtTime(195, start);
      oscB.frequency.setValueAtTime(260, start);

      gain.gain.setValueAtTime(0.24, start);
      gain.gain.exponentialRampToValueAtTime(0.01, start + 0.15);

      oscA.connect(gain);
      oscB.connect(gain);
      gain.connect(ctx.destination);

      oscA.start(start);
      oscB.start(start);
      oscA.stop(start + 0.16);
      oscB.stop(start + 0.16);
    }
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 900);
  } catch {
    void ctx.close().catch(() => {});
  }
}

function normalizeScanValue(raw: string): string {
  return normalizeScannerSearch(raw).replace(/\s+/g, '').trim();
}

export const PhysicalVerificationBar: React.FC<PhysicalVerificationBarProps> = ({
  masterItems,
  isConfigured,
  loading,
  filterEstadoFisico,
  onFilterEstadoFisicoChange,
  lockedItemKey,
  onLockedItemKeyChange,
  onVerifyItem,
  onLogDuplicateScan,
  onRequestReset,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const feedbackTimerRef = useRef<number | null>(null);

  const [scanInput, setScanInput] = useState<string>('');
  const [lockedAlert, setLockedAlert] = useState<LockedAlertState | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState>(null);

  const isLocked = Boolean(lockedAlert) || Boolean(lockedItemKey);

  const counts = useMemo(() => {
    let verificados = 0;
    let porUbicar = 0;
    for (const item of masterItems) {
      if (item.stockActual <= 0 || item.estadoStock === 'SIN STOCK') {
        continue;
      }
      if (item.estadoFisico === 'VERIFICADO FÍSICAMENTE') {
        verificados += 1;
      } else {
        porUbicar += 1;
      }
    }
    return { verificados, porUbicar };
  }, [masterItems]);

  const focusScanner = () => {
    window.setTimeout(() => {
      if (inputRef.current && !inputRef.current.disabled) {
        inputRef.current.focus();
      }
    }, 0);
  };

  useEffect(() => {
    if (isConfigured && !isLocked) {
      focusScanner();
    }
  }, [isConfigured, isLocked]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const showTransientFeedback = (next: FeedbackState, ms = 4500) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setFeedback(next);
    if (next) {
      feedbackTimerRef.current = window.setTimeout(() => {
        setFeedback(null);
        feedbackTimerRef.current = null;
      }, ms);
    }
  };

  const handleUnlockScanner = () => {
    setLockedAlert(null);
    onLockedItemKeyChange(null);
    setScanInput('');
    setFeedback(null);
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isLocked || !isConfigured) return;

    const normalized = normalizeScanValue(scanInput);
    if (!normalized) {
      setScanInput('');
      focusScanner();
      return;
    }

    const matched = findMasterItemByCode(masterItems, normalized);
    if (!matched) {
      playNotFoundSound();
      showTransientFeedback({ type: 'not-found', codigo: normalized }, 5000);
      setScanInput('');
      focusScanner();
      return;
    }

    // Immediate double-scan check (covers already-verified state AND rapid double triggers)
    if (
      matched.estadoFisico === 'VERIFICADO FÍSICAMENTE' ||
      inFlightKeysRef.current.has(matched.key)
    ) {
      const displayCode = matched.codigo || normalized;
      playDuplicateLockAlarm();
      setFeedback(null);
      setLockedAlert({
        codigo: displayCode,
        descripcion: matched.descripcion,
        prevTimestamp: matched.fechaVerificacionFisica ?? '',
      });
      onLockedItemKeyChange(matched.key);
      setScanInput('');
      onLogDuplicateScan?.(matched);
      return;
    }

    const timestamp = `${formatFechaCorta()} ${getPeruCurrentHms()}`;
    inFlightKeysRef.current.add(matched.key);
    setScanInput('');
    playVerifySuccessSound();
    showTransientFeedback(
      {
        type: 'success',
        codigo: matched.codigo || normalized,
        descripcion: matched.descripcion,
        timestamp,
      },
      4000
    );
    focusScanner();

    try {
      const res = await onVerifyItem(matched, timestamp);
      if (!res.ok) {
        playNotFoundSound();
        showTransientFeedback(
          {
            type: 'error',
            message: res.error ?? 'No se pudo guardar la verificación física.',
          },
          6000
        );
      }
    } finally {
      inFlightKeysRef.current.delete(matched.key);
    }
  };

  return (
    <section
      aria-label="Verificación Física con Pistola"
      className={`rounded-lg shadow-sm border transition-colors ${
        isLocked
          ? 'bg-red-50/95 border-red-400'
          : 'bg-white/95 backdrop-blur-[1px] border-slate-200'
      }`}
    >
      {/* Top row: Scanner input + Counters + Quick Filters + Reset */}
      <div className="p-3 flex flex-col lg:flex-row lg:items-end gap-3">
        <form onSubmit={handleSubmit} className="flex-1 min-w-[260px]">
          <label
            htmlFor="physical-verification-scan-input"
            className={`flex items-center gap-1.5 text-[11px] font-bold mb-1 ${
              isLocked ? 'text-red-800' : 'text-[#0f2942]'
            }`}
          >
            {isLocked ? (
              <Lock className="w-3.5 h-3.5 text-red-700" />
            ) : (
              <ScanBarcode className="w-3.5 h-3.5 text-emerald-700" />
            )}
            <span>Pistolear para Verificar Físicamente</span>
          </label>
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              id="physical-verification-scan-input"
              type="text"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              disabled={isLocked || !isConfigured}
              value={scanInput}
              onChange={(e) =>
                setScanInput(normalizeScannerSearch(e.target.value).replace(/\s+/g, ''))
              }
              placeholder={
                isLocked
                  ? 'ESCÁNER BLOQUEADO — Presione Desbloquear Escáner'
                  : 'Escanea o escribe el código y presiona Enter...'
              }
              className={`flex-1 px-3 py-2 text-sm font-mono-tabular font-semibold rounded border focus:outline-none transition-colors ${
                isLocked
                  ? 'bg-red-100 border-red-500 text-red-900 placeholder:text-red-700 cursor-not-allowed'
                  : 'bg-white border-emerald-600/70 text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-emerald-600'
              }`}
            />
            {isLocked ? (
              <button
                type="button"
                onClick={handleUnlockScanner}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-red-700 hover:bg-red-800 rounded shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Unlock className="w-3.5 h-3.5" />
                Desbloquear Escáner
              </button>
            ) : (
              <button
                type="submit"
                disabled={!isConfigured || !scanInput.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Verificar
              </button>
            )}
          </div>
        </form>

        {/* Counters & Quick Filter Buttons */}
        <div className="flex flex-wrap items-end gap-2.5">
          <div className="flex flex-col">
            <span className="text-[11px] font-semibold text-slate-600 mb-1">
              Resumen Físico
            </span>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-bold bg-slate-100 border border-slate-300 rounded tabular-nums whitespace-nowrap">
              <span className="text-emerald-800">
                Físicos:{' '}
                <strong className="font-mono-tabular">{counts.verificados}</strong>
              </span>
              <span className="text-slate-400" aria-hidden="true">
                |
              </span>
              <span className="text-amber-800">
                Por ubicar:{' '}
                <strong className="font-mono-tabular">{counts.porUbicar}</strong>
              </span>
            </div>
          </div>

          <div className="flex flex-col">
            <span className="text-[11px] font-semibold text-slate-600 mb-1">
              Estado Físico
            </span>
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded border border-slate-300">
              {(
                [
                  { value: 'TODOS', label: 'Todos' },
                  {
                    value: 'VERIFICADO FÍSICAMENTE',
                    label: 'Verificados Físicamente',
                  },
                  { value: 'POR UBICAR', label: 'Por Ubicar' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onFilterEstadoFisicoChange(opt.value)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filterEstadoFisico === opt.value
                      ? opt.value === 'VERIFICADO FÍSICAMENTE'
                        ? 'bg-emerald-700 text-white shadow-2xs'
                        : opt.value === 'POR UBICAR'
                          ? 'bg-amber-600 text-white shadow-2xs'
                          : 'bg-[#0f2942] text-white shadow-2xs'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={!isConfigured || loading || masterItems.length === 0 || counts.verificados === 0}
            onClick={onRequestReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-800 bg-white hover:bg-red-50 border border-red-300 rounded transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reiniciar Verificación Física
          </button>
        </div>
      </div>

      {/* Big Red Duplicate Lock Banner */}
      {lockedAlert && (
        <div
          role="alert"
          className="mx-3 mb-3 px-4 py-3.5 bg-red-700 text-white rounded-md border-2 border-red-900 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 min-w-0">
            <AlertOctagon className="w-7 h-7 text-yellow-300 shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <p className="text-sm sm:text-base font-extrabold tracking-tight leading-snug">
                BLOQUEADO: El código {lockedAlert.codigo} ya fue pistoleado 2 veces. Presione &apos;Desbloquear Escáner&apos; para continuar
              </p>
              <p className="text-xs text-red-100">
                {lockedAlert.descripcion}
                {lockedAlert.prevTimestamp
                  ? ` · Verificado previamente: ${lockedAlert.prevTimestamp}`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleUnlockScanner}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-extrabold text-red-900 bg-white hover:bg-red-50 rounded shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Unlock className="w-4 h-4" />
            Desbloquear Escáner
          </button>
        </div>
      )}

      {/* Transient Success / Not-Found / Error Feedback */}
      {!lockedAlert && feedback?.type === 'success' && (
        <div
          role="status"
          className="mx-3 mb-3 px-3.5 py-2 bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-md text-xs flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span className="font-bold">VERIFICADO FÍSICAMENTE:</span>
          <span className="font-mono-tabular font-bold">{feedback.codigo}</span>
          <span className="truncate">— {feedback.descripcion}</span>
          <span className="ml-auto font-mono-tabular text-[11px] text-emerald-800 whitespace-nowrap shrink-0">
            {feedback.timestamp}
          </span>
        </div>
      )}

      {!lockedAlert && feedback?.type === 'not-found' && (
        <div
          role="alert"
          className="mx-3 mb-3 px-3.5 py-2 bg-red-50 border border-red-300 text-red-900 rounded-md text-xs flex items-center gap-2"
        >
          <XCircle className="w-4 h-4 text-red-700 shrink-0" />
          <span className="font-bold">Código no encontrado en la lista:</span>
          <span className="font-mono-tabular font-bold">{feedback.codigo}</span>
        </div>
      )}

      {!lockedAlert && feedback?.type === 'error' && (
        <div
          role="alert"
          className="mx-3 mb-3 px-3.5 py-2 bg-red-50 border border-red-300 text-red-900 rounded-md text-xs flex items-center gap-2"
        >
          <XCircle className="w-4 h-4 text-red-700 shrink-0" />
          <span className="font-semibold">{feedback.message}</span>
        </div>
      )}
    </section>
  );
};
