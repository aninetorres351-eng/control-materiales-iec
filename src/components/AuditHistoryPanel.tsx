import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardList,
  Copy,
  FileText,
  RefreshCw,
  Search,
} from 'lucide-react';
import { AUDITORIA_SETUP_SQL } from '../lib/supabaseClient';
import {
  getProjectMeta,
  type HistorialAuditoria,
  type ProjectCode,
} from '../types/database';
import {
  normalizeScannerSearch,
  parseDispatchDateTime,
} from '../utils/formatters';

interface AuditHistoryPanelProps {
  activeProject: ProjectCode;
  logs: HistorialAuditoria[];
  loading: boolean;
  isConfigured: boolean;
  missingAuditSchema: boolean;
  onRefresh: () => Promise<void>;
  onOpenKardex?: () => void;
}

function getMovementBadgeStyle(tipo: string): string {
  const upper = tipo.toUpperCase();
  if (upper.includes('ELIMIN')) {
    return 'bg-red-50 text-red-900 border-red-300';
  }
  if (upper.includes('INGRESO')) {
    return 'bg-emerald-50 text-emerald-900 border-emerald-300';
  }
  if (upper.includes('SALIDA') || upper.includes('DESPACHO')) {
    return 'bg-sky-50 text-sky-900 border-sky-300';
  }
  if (upper.includes('EDICI') || upper.includes('REGULARIZ')) {
    return 'bg-amber-50 text-amber-950 border-amber-300';
  }
  return 'bg-slate-100 text-slate-800 border-slate-300';
}

const LIMA_AUDIT_FORMATTER = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function formatAuditFechaHoraLima(value?: string | null): {
  ymd: string;
  ddmmyyyy: string;
  hms: string;
} {
  const raw = (value ?? '').trim();
  if (!raw) {
    return { ymd: '', ddmmyyyy: '', hms: '' };
  }

  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    const fallback = parseDispatchDateTime(raw);
    return {
      ymd: fallback.ymd,
      ddmmyyyy: fallback.ddmmyyyy,
      hms: fallback.hms,
    };
  }

  const parts = LIMA_AUDIT_FORMATTER.formatToParts(date);
  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';

  const year = getPart('year');
  const month = getPart('month').padStart(2, '0');
  const day = getPart('day').padStart(2, '0');
  const rawHour = getPart('hour').padStart(2, '0');
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = getPart('minute').padStart(2, '0');
  const second = getPart('second').padStart(2, '0');

  return {
    ymd: `${year}-${month}-${day}`,
    ddmmyyyy: `${day}/${month}/${year}`,
    hms: `${hour}:${minute}:${second}`,
  };
}

export const AuditHistoryPanel: React.FC<AuditHistoryPanelProps> = ({
  activeProject,
  logs,
  loading,
  isConfigured,
  missingAuditSchema,
  onRefresh,
  onOpenKardex,
}) => {
  const projectMeta = getProjectMeta(activeProject);
  const [filterDetalle, setFilterDetalle] = useState('');
  const [filterUsuario, setFilterUsuario] = useState('');
  const [filterTipo, setFilterTipo] = useState('TODOS');
  const [filterFecha, setFilterFecha] = useState('');
  const [copiedSql, setCopiedSql] = useState(false);

  const distinctUsers = useMemo(() => {
    const map = new Map<string, string>();
    for (const log of logs) {
      const label = (log.usuario_nombre || log.usuario_correo || '').trim();
      if (label) {
        map.set(label.toLowerCase(), label);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [logs]);

  const distinctTypes = useMemo(() => {
    const set = new Set<string>();
    for (const log of logs) {
      const t = (log.tipo_movimiento || '').trim();
      if (t) set.add(t);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const qDet = filterDetalle.trim().toLowerCase();
    const qUsr = filterUsuario.trim().toLowerCase();
    const qDate = filterFecha.trim();

    return logs.filter((entry) => {
      if (filterTipo !== 'TODOS' && entry.tipo_movimiento !== filterTipo) {
        return false;
      }
      if (qUsr) {
        const nameMatch = entry.usuario_nombre.toLowerCase().includes(qUsr);
        const mailMatch = entry.usuario_correo.toLowerCase().includes(qUsr);
        if (!nameMatch && !mailMatch) return false;
      }
      if (qDate) {
        const parsed = formatAuditFechaHoraLima(entry.fecha_hora);
        if (parsed.ymd !== qDate) return false;
      }
      if (qDet) {
        const detMatch = entry.detalle.toLowerCase().includes(qDet);
        const tipoMatch = entry.tipo_movimiento.toLowerCase().includes(qDet);
        if (!detMatch && !tipoMatch) return false;
      }
      return true;
    });
  }, [logs, filterDetalle, filterUsuario, filterTipo, filterFecha]);

  const hasFilters =
    Boolean(filterDetalle.trim()) ||
    Boolean(filterUsuario.trim()) ||
    filterTipo !== 'TODOS' ||
    Boolean(filterFecha.trim());

  const clearFilters = () => {
    setFilterDetalle('');
    setFilterUsuario('');
    setFilterTipo('TODOS');
    setFilterFecha('');
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(AUDITORIA_SETUP_SQL);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2200);
    } catch {
      // No-op
    }
  };

  return (
    <div className="space-y-3.5">
      {/* Header */}
      <section className="bg-white/95 backdrop-blur-[1px] border border-slate-200 rounded-lg shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0f2942] text-cyan-300 flex items-center justify-center shrink-0">
            <ClipboardList className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Historial de Movimientos y Auditoría — Proyecto {projectMeta.label}
            </h2>
            <p className="text-xs text-slate-600">
              Registro cronológico automático de ingresos, salidas/despachos, ediciones y eliminaciones del proyecto {projectMeta.label} con fecha, hora y usuario responsable.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenKardex && (
            <button
              type="button"
              onClick={onOpenKardex}
              disabled={!isConfigured}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-cyan-300" />
              Kardex por Personal
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void onRefresh();
            }}
            disabled={!isConfigured || loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>
      </section>

      {missingAuditSchema && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 text-xs text-amber-950 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                Falta aplicar las columnas de trazabilidad y la tabla{' '}
                <code className="font-mono-tabular">historial_auditoria</code> en Supabase.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                void handleCopySql();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded transition-colors cursor-pointer"
            >
              {copiedSql ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                  SQL copiado
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copiar SQL de Auditoría
                </>
              )}
            </button>
          </div>
          <p className="text-[11px] text-amber-900">
            Ejecuta este script en el <strong>SQL Editor</strong> de Supabase para activar el guardado persistente de{' '}
            <code className="font-mono-tabular">usuario_registro</code>,{' '}
            <code className="font-mono-tabular">tipo_movimiento</code> e{' '}
            <code className="font-mono-tabular">historial_auditoria</code>.
          </p>
        </div>
      )}

      {/* Filters */}
      <section
        aria-label="Filtros de auditoría"
        className="bg-white/95 backdrop-blur-[1px] border border-slate-200 rounded-lg shadow-sm p-3 flex flex-wrap items-end gap-3"
      >
        <div className="flex-[1.5] min-w-[220px]">
          <label
            htmlFor="audit-filter-detalle"
            className="block text-[11px] font-semibold text-slate-700 mb-1"
          >
            Buscar detalle (código, descripción, guía o línea)
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="audit-filter-detalle"
              type="text"
              value={filterDetalle}
              onChange={(e) =>
                setFilterDetalle(normalizeScannerSearch(e.target.value))
              }
              placeholder="Ej. MAT00001, TUBERIA..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
            />
          </div>
        </div>

        <div className="flex-1 min-w-[180px]">
          <label
            htmlFor="audit-filter-usuario"
            className="block text-[11px] font-semibold text-slate-700 mb-1"
          >
            Usuario responsable
          </label>
          <input
            id="audit-filter-usuario"
            type="text"
            list="audit-users-list"
            value={filterUsuario}
            onChange={(e) => setFilterUsuario(e.target.value)}
            placeholder="Nombre o correo..."
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
          />
          <datalist id="audit-users-list">
            {distinctUsers.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </div>

        <div className="min-w-[200px]">
          <label
            htmlFor="audit-filter-tipo"
            className="block text-[11px] font-semibold text-slate-700 mb-1"
          >
            Tipo de Movimiento
          </label>
          <select
            id="audit-filter-tipo"
            value={filterTipo}
            onChange={(e) => setFilterTipo(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f] cursor-pointer"
          >
            <option value="TODOS">Todos los movimientos</option>
            {distinctTypes.map((tipo) => (
              <option key={tipo} value={tipo}>
                {tipo}
              </option>
            ))}
          </select>
        </div>

        <div className="w-40">
          <label
            htmlFor="audit-filter-fecha"
            className="block text-[11px] font-semibold text-slate-700 mb-1"
          >
            Fecha
          </label>
          <input
            id="audit-filter-fecha"
            type="date"
            value={filterFecha}
            onChange={(e) => setFilterFecha(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f] cursor-pointer"
          />
        </div>

        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Limpiar filtros
          </button>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-2.5 px-1 text-xs text-slate-600 tabular-nums">
        <span>
          Movimientos mostrados:{' '}
          <strong className="font-mono-tabular text-slate-900">
            {filteredLogs.length}
          </strong>
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Total histórico:{' '}
          <strong className="font-mono-tabular text-slate-900">
            {logs.length}
          </strong>
        </span>
      </div>

      {/* Audit Table */}
      <div className="bg-white/95 backdrop-blur-[1px] border border-slate-200 rounded-lg shadow-sm overflow-hidden">
        <div className="excel-grid-scroll overflow-x-auto max-h-[calc(100vh-380px)] min-h-[300px]">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-[#0f2942] text-white shadow-xs">
              <tr>
                <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-28">
                  Fecha
                </th>
                <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-24">
                  Hora
                </th>
                <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-44">
                  Usuario Responsable
                </th>
                <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-48">
                  Correo
                </th>
                <th className="border-r border-[#1e4368] px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap w-48">
                  Tipo de Movimiento
                </th>
                <th className="px-2.5 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap">
                  Detalle de la Operación
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={idx} className="border-b border-slate-200 bg-white">
                    {Array.from({ length: 6 }).map((__, cIdx) => (
                      <td
                        key={cIdx}
                        className="border-r border-slate-200 px-2.5 py-2.5"
                      >
                        <div className="h-4 bg-slate-200/80 rounded animate-pulse w-full" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-6 py-12 text-center text-sm text-slate-500 bg-white"
                  >
                    {logs.length === 0
                      ? 'Aún no hay eventos registrados en historial_auditoria.'
                      : 'Ningún movimiento coincide con los filtros aplicados.'}
                  </td>
                </tr>
              ) : (
                filteredLogs.map((entry) => {
                  const parsed = formatAuditFechaHoraLima(entry.fecha_hora);
                  return (
                    <tr
                      key={entry.id}
                      className="border-b border-slate-200 text-[12px] text-slate-900 odd:bg-white even:bg-slate-50/70 hover:bg-cyan-50/50"
                    >
                      <td className="border-r border-slate-300 px-2.5 py-2 font-mono-tabular text-[11px] text-slate-800 whitespace-nowrap">
                        {parsed.ddmmyyyy || entry.fecha_hora || '—'}
                      </td>
                      <td className="border-r border-slate-300 px-2.5 py-2 font-mono-tabular text-[11px] font-semibold text-slate-800 whitespace-nowrap">
                        {parsed.hms || '—'}
                      </td>
                      <td className="border-r border-slate-300 px-2.5 py-2 font-semibold text-slate-900 whitespace-nowrap">
                        {entry.usuario_nombre || '—'}
                      </td>
                      <td className="border-r border-slate-300 px-2.5 py-2 font-mono-tabular text-[11px] text-slate-600 whitespace-nowrap">
                        {entry.usuario_correo || '—'}
                      </td>
                      <td className="border-r border-slate-300 px-2.5 py-2 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 text-[10px] font-bold border rounded-xs tracking-wide ${getMovementBadgeStyle(
                            entry.tipo_movimiento
                          )}`}
                        >
                          {entry.tipo_movimiento || 'MOVIMIENTO'}
                        </span>
                      </td>
                      <td className="px-2.5 py-2 text-slate-800 min-w-[300px] leading-snug break-words">
                        {entry.detalle}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
