import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  createSecondaryAuthClient,
  getSupabaseClient,
  PERFILES_SETUP_SQL,
} from '../lib/supabaseClient';
import type { PerfilUsuario } from '../types/database';
import { normalizeScannerSearch } from '../utils/formatters';

interface UsersPanelProps {
  isAdmin: boolean;
  isConfigured: boolean;
}

export const UsersPanel: React.FC<UsersPanelProps> = ({
  isAdmin,
  isConfigured,
}) => {
  const [users, setUsers] = useState<PerfilUsuario[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [missingTable, setMissingTable] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  // Create Operator form
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [creating, setCreating] = useState(false);

  // Row action states
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadUsers = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !isAdmin) return;

    setLoading(true);
    const { data, error } = await supabase
      .from('perfiles')
      .select('id, nombre, email, rol, activo, created_at')
      .order('created_at', { ascending: false });

    if (error) {
      const msg = error.message.toLowerCase();
      if (
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        msg.includes('perfiles') ||
        msg.includes('does not exist') ||
        msg.includes('could not find the table')
      ) {
        setMissingTable(true);
      }
      setFeedback({
        type: 'error',
        text: `Error al consultar la tabla perfiles: ${error.message}`,
      });
    } else {
      setMissingTable(false);
      setUsers((data as PerfilUsuario[]) ?? []);
    }
    setLoading(false);
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin && isConfigured) {
      void loadUsers();
    }
  }, [isAdmin, isConfigured, loadUsers]);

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

  if (!isAdmin) return null;

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(PERFILES_SETUP_SQL);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2200);
    } catch {
      // Fallback ignored
    }
  };

  const handleCreateOperator = async (e: React.FormEvent) => {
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
        text: 'Completa Nombre/Usuario, Correo electrónico válido y una contraseña de al menos 6 caracteres.',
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
          rol: 'operador',
        },
      },
    });

    // Asegurar limpieza local del cliente secundario sin afectar al Admin principal
    try {
      await secondary.auth.signOut({ scope: 'local' });
    } catch {
      // No-op
    }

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
        text: `El correo ${cleanEmail} ya se encuentra registrado en Supabase Auth.`,
      });
      return;
    }

    const newProfile: Omit<PerfilUsuario, 'created_at'> = {
      id: createdUser.id,
      nombre: cleanNombre,
      email: cleanEmail,
      rol: 'operador',
      activo: true,
    };

    const { error: insertError } = await supabase
      .from('perfiles')
      .upsert(newProfile, { onConflict: 'id' });

    setCreating(false);

    if (insertError) {
      const msg = insertError.message.toLowerCase();
      if (
        insertError.code === '42P01' ||
        insertError.code === 'PGRST205' ||
        msg.includes('perfiles')
      ) {
        setMissingTable(true);
      }
      setFeedback({
        type: 'error',
        text: `Usuario creado en Auth, pero falló el registro en la tabla perfiles: ${insertError.message}`,
      });
      return;
    }

    const needsEmailConfirm = !signUpData.session;
    setFeedback({
      type: 'success',
      text: needsEmailConfirm
        ? `Operador ${cleanNombre} (${cleanEmail}) creado en perfiles sin cerrar tu sesión. Nota: si "Confirm email" está activo en Supabase Auth, el usuario deberá confirmar su correo o puedes deshabilitar esa opción en Authentication -> Providers -> Email.`
        : `Operador ${cleanNombre} (${cleanEmail}) creado y activado correctamente sin cerrar tu sesión de Administrador.`,
    });

    setNombre('');
    setEmail('');
    setPassword('');
    await loadUsers();
  };

  const handleToggleActive = async (user: PerfilUsuario) => {
    const supabase = getSupabaseClient();
    if (!supabase || !isAdmin) return;
    if (user.email.toLowerCase() === ADMIN_EMAIL) return;

    const nextActive = !user.activo;
    setTogglingId(user.id);
    setFeedback(null);

    const { error } = await supabase
      .from('perfiles')
      .update({ activo: nextActive })
      .eq('id', user.id);

    setTogglingId(null);

    if (error) {
      setFeedback({
        type: 'error',
        text: `Error al actualizar el estado de ${user.nombre}: ${error.message}`,
      });
      return;
    }

    setUsers((prev) =>
      prev.map((u) => (u.id === user.id ? { ...u, activo: nextActive } : u))
    );
    setFeedback({
      type: 'success',
      text: `Acceso de ${user.nombre} marcado como ${nextActive ? 'Activo' : 'Desactivado'}.`,
    });
  };

  const handleDeleteUser = async (user: PerfilUsuario) => {
    const supabase = getSupabaseClient();
    if (!supabase || !isAdmin) return;
    if (user.email.toLowerCase() === ADMIN_EMAIL) return;

    setDeletingId(user.id);
    setFeedback(null);

    const { error } = await supabase
      .from('perfiles')
      .delete()
      .eq('id', user.id);

    setDeletingId(null);
    setConfirmDeleteId(null);

    if (error) {
      setFeedback({
        type: 'error',
        text: `No se pudo eliminar el acceso de ${user.nombre}: ${error.message}`,
      });
      return;
    }

    setUsers((prev) => prev.filter((u) => u.id !== user.id));
    setFeedback({
      type: 'success',
      text: `Se eliminó el acceso de ${user.nombre} (${user.email}) en perfiles.`,
    });
  };

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <section className="bg-white/95 backdrop-blur-[1px] border border-slate-200 rounded-lg shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0f2942] text-cyan-300 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Administración de Usuarios y Operadores
            </h2>
            <p className="text-xs text-slate-600">
              Crea operadores con acceso operativo completo (Ingresos, Salidas, Master, Etiquetas y Excel). Solo el Administrador gestiona usuarios y configuración.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadUsers();
          }}
          disabled={!isConfigured || loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualizar lista
        </button>
      </section>

      {missingTable && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 text-xs text-amber-950 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                Falta crear la tabla <code className="font-mono-tabular">public.perfiles</code> en tu proyecto de Supabase.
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
                  Copiar SQL de tabla perfiles
                </>
              )}
            </button>
          </div>
          <p className="text-[11px] text-amber-900">
            Copia este script, pégalo en el <strong>SQL Editor</strong> de Supabase y ejecútalo para habilitar la creación y control de operadores.
          </p>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`px-4 py-3 text-xs rounded-lg border flex items-start justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
              : 'bg-red-50 border-red-300 text-red-900'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Cerrar mensaje"
            className="text-current opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Create User Form */}
      <section className="bg-white/95 backdrop-blur-[1px] border border-slate-200 rounded-lg shadow-sm p-4">
        <form onSubmit={handleCreateOperator} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#0f2942]">
              Crear Nuevo Usuario (Rol: Operador)
            </h3>
            <span className="text-[11px] text-slate-500">
              Registro mediante cliente secundario sin cerrar sesión de Administrador
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div>
              <label
                htmlFor="perfil-nombre"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Nombre / Usuario
              </label>
              <input
                id="perfil-nombre"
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
                htmlFor="perfil-email"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Correo electrónico
              </label>
              <input
                id="perfil-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operador1@sepcon.com"
                className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                required
              />
            </div>

            <div>
              <label
                htmlFor="perfil-password"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Contraseña inicial (mínimo 6 caracteres)
              </label>
              <div className="relative">
                <input
                  id="perfil-password"
                  type={showPassword ? 'text' : 'password'}
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••"
                  className="w-full pl-3 pr-9 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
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
              disabled={creating || !isConfigured}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {creating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" />
              )}
              Crear Usuario
            </button>
          </div>
        </form>
      </section>

      {/* Users Table */}
      <section className="bg-white/95 backdrop-blur-[1px] border border-slate-200 rounded-lg shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
              Usuarios Registrados (perfiles)
            </h3>
            <span className="text-xs font-mono-tabular text-slate-500">
              ({users.length})
            </span>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(normalizeScannerSearch(e.target.value))}
              placeholder="Buscar por nombre, correo o rol..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
            />
          </div>
        </div>

        <div className="overflow-x-auto max-h-[calc(100vh-440px)] min-h-[240px]">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[#0f2942] text-white sticky top-0 z-10">
              <tr>
                <th className="px-3 py-2.5 text-left border-r border-[#1e4368]">
                  Nombre / Usuario
                </th>
                <th className="px-3 py-2.5 text-left border-r border-[#1e4368]">
                  Correo electrónico
                </th>
                <th className="px-3 py-2.5 text-left border-r border-[#1e4368] w-32">
                  Rol
                </th>
                <th className="px-3 py-2.5 text-left border-r border-[#1e4368] w-28">
                  Estado
                </th>
                <th className="px-3 py-2.5 text-center w-64">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                    <div className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#1e3a5f]" />
                      Cargando usuarios desde perfiles...
                    </div>
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                    {users.length === 0
                      ? 'Aún no hay usuarios operadores creados en la tabla perfiles.'
                      : 'Ningún usuario coincide con tu búsqueda.'}
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => {
                  const isMainAdmin = user.email.toLowerCase() === ADMIN_EMAIL;
                  const isConfirmingDelete = confirmDeleteId === user.id;
                  const roleLabel =
                    user.rol === 'admin'
                      ? 'Administrador'
                      : user.rol === 'despachador'
                        ? 'Operador (Despachador)'
                        : 'Operador';

                  return (
                    <tr
                      key={user.id}
                      className="border-b border-slate-200 odd:bg-white even:bg-slate-50/70 hover:bg-cyan-50/40"
                    >
                      <td className="px-3 py-2.5 border-r border-slate-200 font-semibold text-slate-900">
                        {user.nombre}
                      </td>
                      <td className="px-3 py-2.5 border-r border-slate-200 font-mono-tabular text-slate-700">
                        {user.email}
                      </td>
                      <td className="px-3 py-2.5 border-r border-slate-200 text-slate-700">
                        {roleLabel}
                      </td>
                      <td className="px-3 py-2.5 border-r border-slate-200 font-semibold">
                        <span
                          className={
                            user.activo ? 'text-emerald-800' : 'text-red-700'
                          }
                        >
                          {user.activo ? 'Activo' : 'Desactivado'}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-center">
                        {isMainAdmin ? (
                          <span className="text-[11px] text-slate-400">
                            Administrador principal
                          </span>
                        ) : isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingId === user.id}
                              onClick={() => {
                                void handleDeleteUser(user);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-red-700 hover:bg-red-800 rounded transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {deletingId === user.id && (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              )}
                              Confirmar
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === user.id}
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={togglingId === user.id}
                              onClick={() => {
                                void handleToggleActive(user);
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                                user.activo
                                  ? 'text-amber-900 bg-amber-50 hover:bg-amber-100 border-amber-300'
                                  : 'text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border-emerald-300'
                              }`}
                            >
                              {togglingId === user.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Power className="w-3 h-3" />
                              )}
                              {user.activo ? 'Desactivar' : 'Activar'}
                            </button>

                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(user.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-red-800 bg-red-50 hover:bg-red-100 border border-red-300 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              Eliminar
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
