import React, { useState } from 'react';
import {
  AlertCircle,
  Database,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
} from 'lucide-react';
import { getSupabaseClient } from '../lib/supabaseClient';

interface LoginScreenProps {
  isConfigured: boolean;
  externalError: string | null;
  onClearExternalError: () => void;
  onOpenConfig: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  isConfigured,
  externalError,
  onClearExternalError,
  onOpenConfig,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [loadingPassword, setLoadingPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeError = errorMsg || externalError;

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    onClearExternalError();

    const supabase = getSupabaseClient();
    if (!supabase) {
      setErrorMsg('Configura la conexión a Supabase antes de iniciar sesión.');
      return;
    }

    setLoadingGoogle(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
      },
    });

    if (error) {
      setLoadingGoogle(false);
      setErrorMsg(`No se pudo iniciar sesión con Google: ${error.message}`);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    onClearExternalError();

    const supabase = getSupabaseClient();
    if (!supabase) {
      setErrorMsg('Configura la conexión a Supabase antes de iniciar sesión.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setErrorMsg('Ingresa tu correo electrónico y contraseña.');
      return;
    }

    setLoadingPassword(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    setLoadingPassword(false);

    if (error) {
      if (error.message.toLowerCase().includes('invalid login credentials')) {
        setErrorMsg('Correo o contraseña incorrectos.');
      } else if (error.message.toLowerCase().includes('email not confirmed')) {
        setErrorMsg(
          'Tu correo aún no ha sido confirmado en Supabase Auth. Solicita confirmación al Administrador.'
        );
      } else {
        setErrorMsg(`Error al iniciar sesión: ${error.message}`);
      }
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-[430px] bg-white border border-slate-300 rounded-md overflow-hidden shadow-xs">
        {/* Institutional Header Band */}
        <div className="bg-[#1e3a5f] text-white px-6 py-6 text-center border-b border-[#162d4a]">
          <div className="w-12 h-12 mx-auto mb-3 rounded-md bg-white/10 border border-white/20 flex items-center justify-center">
            {/* Industrial Isometric Piping Emblem */}
            <svg
              viewBox="0 0 36 36"
              fill="none"
              className="w-7 h-7 text-white"
              aria-hidden="true"
            >
              <path
                d="M7 25L18 19L29 25M18 19V7M18 7L12 10.5M18 7L24 10.5"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="18" cy="19" r="3" fill="currentColor" />
              <circle cx="7" cy="25" r="2.2" fill="currentColor" />
              <circle cx="29" cy="25" r="2.2" fill="currentColor" />
            </svg>
          </div>
          <h1 className="text-lg font-bold tracking-tight text-white leading-snug">
            Control de Materiales por Isométrico
          </h1>
          <p className="mt-1 text-xs text-slate-200 tracking-wide">
            Control de Materiales - IEC Malvinas
          </p>
        </div>

        <div className="p-6 space-y-5">
          {!isConfigured && (
            <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-md text-xs text-amber-950 space-y-2">
              <p className="font-medium">
                La conexión a Supabase aún no está configurada en este entorno.
              </p>
              <button
                type="button"
                onClick={onOpenConfig}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded transition-colors cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                Configurar Supabase
              </button>
            </div>
          )}

          {activeError && (
            <div
              role="alert"
              className="px-3.5 py-2.5 bg-red-50 border border-red-300 rounded-md text-xs text-red-900 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              <span>{activeError}</span>
            </div>
          )}

          {/* Primary Google Sign-In for Administrator */}
          <div className="space-y-2">
            <button
              type="button"
              disabled={!isConfigured || loadingGoogle || loadingPassword}
              onClick={() => {
                void handleGoogleLogin();
              }}
              className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-md transition-colors disabled:opacity-50 cursor-pointer"
            >
              {loadingGoogle ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#1e3a5f]" />
              ) : (
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
              )}
              <span>Continuar con Google</span>
            </button>
            <p className="text-[11px] text-center text-slate-500">
              Acceso de Administrador mediante cuenta Google autorizada
            </p>
          </div>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-200" />
            <span className="shrink mx-3 text-[11px] font-medium text-slate-500">
              o acceso para despachadores
            </span>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          {/* Email / Username + Password Form for Dispatchers */}
          <form onSubmit={handlePasswordLogin} className="space-y-3.5">
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Correo / Usuario
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="text"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="despacho1@sepcon.com"
                  disabled={!isConfigured}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f] disabled:bg-slate-100"
                  required
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Contraseña
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  disabled={!isConfigured}
                  className="w-full pl-9 pr-9 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f] disabled:bg-slate-100"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={!isConfigured || loadingPassword || loadingGoogle}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
            >
              {loadingPassword && <Loader2 className="w-4 h-4 animate-spin" />}
              Iniciar sesión
            </button>
          </form>
        </div>

        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
          <span>Almacén de Materiales · Piping</span>
          <button
            type="button"
            onClick={onOpenConfig}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#1e3a5f] hover:underline cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            Configurar Supabase
          </button>
        </div>
      </div>
    </div>
  );
};
