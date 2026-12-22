import React, { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { Check, Copy, Database, RotateCcw, X } from 'lucide-react';
import {
  clearSupabaseLocalConfig,
  getSupabaseConfig,
  saveSupabaseLocalConfig,
  SUPABASE_SETUP_SQL,
} from '../lib/supabaseClient';

interface SupabaseConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfigured: () => void;
}

export const SupabaseConfigModal: React.FC<SupabaseConfigModalProps> = ({
  isOpen,
  onClose,
  onConfigured,
}) => {
  const [url, setUrl] = useState('');
  const [anonKey, setAnonKey] = useState('');
  const [testing, setTesting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [showSql, setShowSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const currentConfig = getSupabaseConfig();

  useEffect(() => {
    if (isOpen) {
      const cfg = getSupabaseConfig();
      setUrl(cfg.url);
      setAnonKey(cfg.anonKey);
      setStatusMessage(null);
      setCopiedSql(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSaveAndTest = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = url.trim();
    const cleanKey = anonKey.trim();

    if (!cleanUrl || !cleanKey) {
      setStatusMessage({
        type: 'error',
        text: 'Ingresa tanto la URL del proyecto como la Anon Key de Supabase.',
      });
      return;
    }

    if (!cleanUrl.startsWith('https://') && !cleanUrl.startsWith('http://')) {
      setStatusMessage({
        type: 'error',
        text: 'La URL debe comenzar con https:// (ejemplo: https://xyz.supabase.co).',
      });
      return;
    }

    setTesting(true);
    setStatusMessage(null);

    try {
      const client = createClient(cleanUrl, cleanKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const [matRes, trabRes, ingRes, usrRes, audRes] = await Promise.all([
        client.from('materiales_isometrico').select('id', { count: 'exact', head: true }),
        client.from('trabajadores').select('id', { count: 'exact', head: true }),
        client.from('ingresos_almacen').select('id', { count: 'exact', head: true }),
        client.from('perfiles').select('id', { count: 'exact', head: true }),
        client.from('historial_auditoria').select('id', { count: 'exact', head: true }),
      ]);

      saveSupabaseLocalConfig(cleanUrl, cleanKey);

      const tableErrors = [
        matRes.error,
        trabRes.error,
        ingRes.error,
        usrRes.error,
        audRes.error,
      ].filter((err) => err && !err.message.toLowerCase().includes('permission denied'));

      if (tableErrors.length > 0) {
        const missingMsg = tableErrors.map((e) => e?.message).filter(Boolean).join(' | ');
        setStatusMessage({
          type: 'warning',
          text: `Credenciales guardadas en localStorage, pero verifica tus tablas en Supabase: ${missingMsg}. Puedes copiar el Script SQL de abajo para crearlas.`,
        });
        setShowSql(true);
        onConfigured();
      } else {
        setStatusMessage({
          type: 'success',
          text: 'Conexión verificada y guardada en localStorage correctamente.',
        });
        onConfigured();
        setTimeout(() => {
          onClose();
        }, 650);
      }
    } catch (err) {
      saveSupabaseLocalConfig(cleanUrl, cleanKey);
      setStatusMessage({
        type: 'error',
        text:
          err instanceof Error
            ? `No se pudo conectar: ${err.message}`
            : 'Error inesperado al validar la conexión con Supabase.',
      });
      onConfigured();
    } finally {
      setTesting(false);
    }
  };

  const handleResetLocal = () => {
    clearSupabaseLocalConfig();
    const cfg = getSupabaseConfig();
    setUrl(cfg.url);
    setAnonKey(cfg.anonKey);
    setStatusMessage({
      type: 'success',
      text: cfg.hasEnvConfig
        ? 'Configuración local eliminada. Se restauraron las variables de entorno.'
        : 'Configuración local eliminada.',
    });
    onConfigured();
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SETUP_SQL);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      setShowSql(true);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="supabase-modal-title"
    >
      <div className="bg-white border border-slate-300 rounded-md w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-lg">
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#1e3a5f] text-white">
          <div className="flex items-center gap-2.5">
            <Database className="w-4 h-4 shrink-0" />
            <h2 id="supabase-modal-title" className="text-base font-semibold">
              Configurar Supabase
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar configuración"
            className="p-1 text-white/80 hover:text-white rounded transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2 pb-3 border-b border-slate-200">
            <span>Origen activo:</span>
            <span className="font-semibold text-slate-900">
              {currentConfig.source === 'localStorage'
                ? 'Respaldo Local (localStorage)'
                : currentConfig.source === 'env'
                  ? 'Variables de Entorno (VITE_SUPABASE_*)'
                  : 'Sin configurar'}
            </span>
          </div>

          <form onSubmit={handleSaveAndTest} className="space-y-4">
            <div>
              <label
                htmlFor="sb-url"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Project URL (VITE_SUPABASE_URL)
              </label>
              <input
                id="sb-url"
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://tu-proyecto.supabase.co"
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                required
              />
            </div>

            <div>
              <label
                htmlFor="sb-key"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Anon Public Key (VITE_SUPABASE_ANON_KEY)
              </label>
              <input
                id="sb-key"
                type="password"
                value={anonKey}
                onChange={(e) => setAnonKey(e.target.value)}
                placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                required
              />
              <p className="mt-1 text-xs text-slate-500">
                Se guarda en el navegador (localStorage) como respaldo para pruebas inmediatas.
              </p>
            </div>

            {statusMessage && (
              <div
                className={`px-3.5 py-2.5 text-xs rounded-md border ${
                  statusMessage.type === 'success'
                    ? 'bg-green-50 border-green-300 text-green-900'
                    : statusMessage.type === 'warning'
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'bg-red-50 border-red-300 text-red-900'
                }`}
              >
                {statusMessage.text}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                {currentConfig.source === 'localStorage' && (
                  <button
                    type="button"
                    onClick={handleResetLocal}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Limpiar Local
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSql((prev) => !prev)}
                  className="px-3 py-2 text-xs font-medium text-[#1e3a5f] hover:bg-slate-100 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {showSql ? 'Ocultar Script SQL' : 'Ver Script SQL de Tablas'}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={testing}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {testing ? 'Verificando...' : 'Probar y Guardar'}
                </button>
              </div>
            </div>
          </form>

          {showSql && (
            <div className="pt-4 border-t border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  SQL para crear tablas (trabajadores, materiales_isometrico, ingresos_almacen, perfiles, historial_auditoria y respaldos_diarios)
                </span>
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded transition-colors cursor-pointer"
                >
                  {copiedSql ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-green-700" />
                      Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copiar SQL
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 bg-slate-900 text-slate-100 text-[11px] font-mono-tabular rounded-md overflow-x-auto max-h-56 leading-relaxed">
                {SUPABASE_SETUP_SQL}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
