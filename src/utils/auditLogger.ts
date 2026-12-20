import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AuthSessionProfile,
  HistorialAuditoria,
  NewAuditoriaInput,
  ProjectCode,
} from '../types/database';
import { formatFechaRetiro } from './formatters';

export interface AuditEntryDraft {
  tipo_movimiento: string;
  detalle: string;
  fecha_hora?: string;
}

export function resolveUserDisplayName(
  user: Pick<AuthSessionProfile, 'nombre' | 'email'> | null
): string {
  if (!user) return 'Sistema';
  const name = user.nombre?.trim();
  if (name) return name;
  const email = user.email?.trim();
  return email || 'Usuario';
}

export function isSchemaMissingError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const msg = (err.message ?? '').toLowerCase();
  return (
    err.code === '42703' ||
    err.code === '42P01' ||
    err.code === 'PGRST204' ||
    err.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

export async function recordAuditEvents(
  supabase: SupabaseClient,
  user: Pick<AuthSessionProfile, 'nombre' | 'email'>,
  proyecto: ProjectCode,
  entries: AuditEntryDraft[]
): Promise<{
  inserted: HistorialAuditoria[];
  missingTable: boolean;
  error: string | null;
}> {
  if (entries.length === 0) {
    return { inserted: [], missingTable: false, error: null };
  }

  const usuarioNombre = resolveUserDisplayName(user);
  const usuarioCorreo = (user.email ?? '').trim().toLowerCase();
  const defaultStamp = formatFechaRetiro(new Date());

  const rows: NewAuditoriaInput[] = entries.map((entry) => ({
    proyecto,
    fecha_hora: entry.fecha_hora || defaultStamp,
    usuario_nombre: usuarioNombre,
    usuario_correo: usuarioCorreo,
    tipo_movimiento: entry.tipo_movimiento,
    detalle: entry.detalle,
  }));

  const insertedAll: HistorialAuditoria[] = [];
  const batchSize = 250;

  for (let i = 0; i < rows.length; i += batchSize) {
    const chunk = rows.slice(i, i + batchSize);
    const { data, error } = await supabase
      .from('historial_auditoria')
      .insert(chunk)
      .select(
        'id, proyecto, fecha_hora, usuario_nombre, usuario_correo, tipo_movimiento, detalle, created_at'
      );

    if (error) {
      return {
        inserted: insertedAll,
        missingTable: isSchemaMissingError(error),
        error: error.message,
      };
    }

    if (data) {
      insertedAll.push(...(data as HistorialAuditoria[]));
    }
  }

  return { inserted: insertedAll, missingTable: false, error: null };
}
