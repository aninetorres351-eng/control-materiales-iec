import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  Loader2,
  Power,
  Search,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  createSecondaryAuthClient,
  getSupabaseClient,
} from '../lib/supabaseClient';
import type { UsuarioApp } from '../types/database';
import { normalizeScannerSearch } from '../utils/formatters';

interface UsersManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const UsersManagementModal: React.FC<UsersManagementModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [users, setUsers] = useState<UsuarioApp[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Create dispatcher form
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [creating, setCreating] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadUsers = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setLoading(true);
    const { data, error } = await supabase
      .from('usuarios_app')
      .select('id, nombre, email, rol, activo, created_at')
      .order('created_at', { ascending: false });

    if (error) {
      setFeedback({
        type: 'error',
        text: `Error al consultar usuarios_app: ${error.message}`,
      });
    } else {
      setUsers((data as UsuarioApp[]) ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setFeedback(null);
      void loadUsers();
    }
  }, [isOpen, loadUsers]);

  const filteredUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.nombre.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.rol.toLowerCase().includes(q)
    );
  }, [users, searchTerm]);

  if (!isOpen) return null;

  const handleCreateDispatcher = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const supabase = getSupabaseClient();
    const secondary = createSecondaryAuthClient();

    if (!supabase || !secondary) {
      setFeedback({
        type: 'error',
        text: 'Conexión a Supabase no disponible.',
      });
      return;
    }

    const cleanNombre = nombre.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanNombre || !cleanEmail || password.length < 6) {
      setFeedback({
        type: 'error',
        text: 'Completa Nombre, Correo válido y una contraseña de al menos 6 caracteres.',
      });
      return;
    }

    if (cleanEmail === ADMIN_EMAIL) {
      setFeedback({
        type: 'error',
        text: 'Ese correo pertenece a la cuenta principal de Administrador.',
      });
      return;
    }

    setCreating(true);

    const { data: signUpData, error: signUpError } = await secondary.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          nombre: cleanNombre,
          rol: 'despachador',
        },
      },
    });

    if (signUpError) {
      setCreating(false);
      setFeedback({
        type: 'error',
        text: `No se pudo crear la cuenta en Supabase Auth: ${signUpError.message}`,
      });
      return;
    }

    const createdUser = signUpData.user;
    if (!createdUser) {
      setCreating(false);
      setFeedback({
        type: 'error',
        text: 'Supabase Auth no devolvió el identificador del usuario creado.',
      });
      return;
    }

    if (createdUser.identities && createdUser.identities.length === 0) {
      setCreating(false);
      setFeedback({
        type: 'error',
        text: `El correo ${cleanEmail} ya está registrado en Supabase Auth.`,
      });
      return;
    }

    const newAppUser: Omit<UsuarioApp, 'created_at'> = {
      id: createdUser.id,
      nombre: cleanNombre,
      email: cleanEmail,
      rol: 'despachador',
      activo: true,
    };

    const { error: insertError } = await supabase
      .from('usuarios_app')
      .upsert(newAppUser, { onConflict: 'id' });

    setCreating(false);

    if (insertError) {
      setFeedback({
        type: 'error',
        text: `Usuario creado en Auth, pero falló el registro en usuarios_app: ${insertError.message}`,
      });
      return;
    }

    const needsEmailConfirm = !signUpData.session;
    setFeedback({
      type: 'success',
      text: needsEmailConfirm
        ? `Despachador ${cleanNombre} (${cleanEmail}) creado y registrado en usuarios_app. Nota: si "Confirm email" está habilitado en tu proyecto Supabase, debe confirmar su correo o deshabilitar esa opción en Authentication -> Providers -> Email.`
        : `Despachador ${cleanNombre} (${cleanEmail}) creado y activado sin cerrar tu sesión de Administrador.`,
    });

    setNombre('');
    setEmail('');
    setPassword('');
    await loadUsers();
  };

  const handleToggleActive = async (user: UsuarioApp) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    if (user.email.toLowerCase() === ADMIN_EMAIL) {
      return;
    }

    const nextActive = !user.activo;
    setTogglingId(user.id);
    setFeedback(null);

    const { error } = await supabase
      .from('usuarios_app')
      .update({ activo: nextActive })
      .eq('id', user.id);

    setTogglingId(null);

    if (error) {
      setFeedback({
        type: 'error',
        text: `Error al actualizar estado de ${user.nombre}: ${error.message}`,
      });
      return;
    }

    setUsers((prev) =>
      prev.map((u) => (u.id === user.id ? { ...u, activo: nextActive } : u))
    );
    setFeedback({
      type: 'success',
      text: `Acceso de ${user.nombre} marcado como ${nextActive ? 'Activo' : 'Inactivo'}.`,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="users-modal-title"
    >
      <div className="bg-white border border-slate-300 rounded-md w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-lg">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#1e3a5f] text-white">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <h2 id="users-modal-title" className="text-base font-semibold">
              Gestión de Usuarios
            </h2>
            <span className="text-xs text-slate-200 font-mono-tabular">
              · {users.length} cuentas
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar Gestión de Usuarios"
            className="p-1 text-white/80 hover:text-white rounded transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {feedback && (
            <div
              className={`px-3.5 py-2.5 text-xs rounded-md border flex items-start justify-between gap-2 ${
                feedback.type === 'success'
                  ? 'bg-green-50 border-green-300 text-green-900'
                  : 'bg-red-50 border-red-300 text-red-900'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="text-current opacity-70 hover:opacity-100 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Create Dispatcher Form */}
          <form
            onSubmit={handleCreateDispatcher}
            className="pb-5 border-b border-slate-200 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Crear Cuenta de Despachador
              </h3>
              <span className="text-[11px] text-slate-500">
                Cliente secundario sin cierre de sesión Admin
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="u-nombre"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Nombre completo
                </label>
                <input
                  id="u-nombre"
                  type="text"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Ej. Carlos Mendoza"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="u-email"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Correo / Usuario
                </label>
                <input
                  id="u-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="despacho1@sepcon.com"
                  className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="u-password"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Contraseña (mín. 6 caracteres)
                </label>
                <div className="relative">
                  <input
                    id="u-password"
                    type={showPassword ? 'text' : 'password'}
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    className="w-full pl-3 pr-8 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar' : 'Mostrar'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {creating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5" />
                )}
                Crear Despachador
              </button>
            </div>
          </form>

          {/* Users Table */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Usuarios Registrados (usuarios_app)
              </h3>
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(normalizeScannerSearch(e.target.value))}
                  placeholder="Buscar por nombre o correo..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                />
              </div>
            </div>

            <div className="border border-slate-300 rounded-md overflow-hidden">
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-[#1e3a5f] text-white sticky top-0 z-10">
                    <tr>
                      <th className="px-3 py-2 text-left border-r border-[#2d4f7c]">
                        Nombre
                      </th>
                      <th className="px-3 py-2 text-left border-r border-[#2d4f7c]">
                        Correo
                      </th>
                      <th className="px-3 py-2 text-left border-r border-[#2d4f7c] w-28">
                        Rol
                      </th>
                      <th className="px-3 py-2 text-left border-r border-[#2d4f7c] w-24">
                        Estado
                      </th>
                      <th className="px-3 py-2 text-center w-32">Acceso</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                          Cargando usuarios...
                        </td>
                      </tr>
                    ) : filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                          {users.length === 0
                            ? 'Aún no hay despachadores registrados en usuarios_app.'
                            : 'Sin resultados para tu búsqueda.'}
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((user) => {
                        const isMainAdmin =
                          user.email.toLowerCase() === ADMIN_EMAIL;
                        return (
                          <tr
                            key={user.id}
                            className="border-b border-slate-200 odd:bg-white even:bg-slate-50"
                          >
                            <td className="px-3 py-2 border-r border-slate-200 font-medium text-slate-900">
                              {user.nombre}
                            </td>
                            <td className="px-3 py-2 border-r border-slate-200 font-mono-tabular text-slate-700">
                              {user.email}
                            </td>
                            <td className="px-3 py-2 border-r border-slate-200 text-slate-700">
                              {user.rol === 'admin' ? 'Administrador' : 'Despachador'}
                            </td>
                            <td className="px-3 py-2 border-r border-slate-200 font-medium">
                              <span
                                className={
                                  user.activo ? 'text-green-800' : 'text-red-700'
                                }
                              >
                                {user.activo ? 'Activo' : 'Inactivo'}
                              </span>
                            </td>
                            <td className="px-3 py-1.5 text-center">
                              {isMainAdmin ? (
                                <span className="text-[11px] text-slate-400">
                                  Principal
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={togglingId === user.id}
                                  onClick={() => {
                                    void handleToggleActive(user);
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                                    user.activo
                                      ? 'text-red-800 bg-red-50 hover:bg-red-100 border-red-300'
                                      : 'text-green-800 bg-green-50 hover:bg-green-100 border-green-300'
                                  }`}
                                >
                                  <Power className="w-3 h-3" />
                                  {user.activo ? 'Desactivar' : 'Activar'}
                                </button>
                              )}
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
        </div>
      </div>
    </div>
  );
};
