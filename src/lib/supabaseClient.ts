import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { SupabaseConfigInfo } from '../types/database';

export const ADMIN_EMAIL = 'ltorresvargas41@gmail.com';

const LS_URL_KEY = 'iec_malvinas_supabase_url';
const LS_ANON_KEY = 'iec_malvinas_supabase_anon_key';

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

export function getEnvSupabaseConfig(): { url: string; anonKey: string } {
  const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
  const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  return { url, anonKey };
}

export function getSupabaseConfig(): SupabaseConfigInfo {
  const env = getEnvSupabaseConfig();
  const hasValidEnv =
    Boolean(env.url) &&
    Boolean(env.anonKey) &&
    !env.url.includes('your-project-id') &&
    !env.anonKey.includes('your-supabase-anon-key');

  let lsUrl = '';
  let lsKey = '';
  if (typeof window !== 'undefined') {
    lsUrl = (window.localStorage.getItem(LS_URL_KEY) ?? '').trim();
    lsKey = (window.localStorage.getItem(LS_ANON_KEY) ?? '').trim();
  }

  if (lsUrl && lsKey) {
    return {
      url: lsUrl,
      anonKey: lsKey,
      source: 'localStorage',
      hasEnvConfig: hasValidEnv,
    };
  }

  if (hasValidEnv) {
    return {
      url: env.url,
      anonKey: env.anonKey,
      source: 'env',
      hasEnvConfig: true,
    };
  }

  return {
    url: '',
    anonKey: '',
    source: 'none',
    hasEnvConfig: false,
  };
}

export function saveSupabaseLocalConfig(url: string, anonKey: string): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(LS_URL_KEY, url.trim());
  window.localStorage.setItem(LS_ANON_KEY, anonKey.trim());
  cachedClient = null;
  cachedSignature = '';
}

export function clearSupabaseLocalConfig(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(LS_URL_KEY);
  window.localStorage.removeItem(LS_ANON_KEY);
  cachedClient = null;
  cachedSignature = '';
}

export function getSupabaseClient(): SupabaseClient | null {
  const config = getSupabaseConfig();
  if (!config.url || !config.anonKey) {
    return null;
  }

  const signature = `${config.url}::${config.anonKey}`;
  if (cachedClient && cachedSignature === signature) {
    return cachedClient;
  }

  try {
    cachedClient = createClient(config.url, config.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'iec_malvinas_supabase_auth',
      },
    });
    cachedSignature = signature;
    return cachedClient;
  } catch {
    return null;
  }
}

/**
 * Cliente secundario sin persistencia de sesión para registrar cuentas de
 * operadores desde el panel de Administración sin cerrar la sesión actual.
 */
export function createSecondaryAuthClient(): SupabaseClient | null {
  const config = getSupabaseConfig();
  if (!config.url || !config.anonKey) {
    return null;
  }

  const memoryStore = new Map<string, string>();

  try {
    return createClient(config.url, config.anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'iec_malvinas_secondary_signup_noop',
        storage: {
          getItem: (key) => memoryStore.get(key) ?? null,
          setItem: (key, value) => {
            memoryStore.set(key, value);
          },
          removeItem: (key) => {
            memoryStore.delete(key);
          },
        },
      },
    });
  } catch {
    return null;
  }
}

export const PERFILES_SETUP_SQL = `-- Ejecutar en el SQL Editor de Supabase para habilitar la tabla perfiles
CREATE TABLE IF NOT EXISTS public.perfiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  rol TEXT NOT NULL DEFAULT 'operador' CHECK (rol IN ('admin', 'operador', 'despachador')),
  activo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_perfiles_email ON public.perfiles (email);

ALTER TABLE public.perfiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lectura perfiles autenticados" ON public.perfiles;
CREATE POLICY "Lectura perfiles autenticados" ON public.perfiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id OR (auth.jwt() ->> 'email') = 'ltorresvargas41@gmail.com');

DROP POLICY IF EXISTS "Admin inserta perfiles" ON public.perfiles;
CREATE POLICY "Admin inserta perfiles" ON public.perfiles
  FOR INSERT TO authenticated
  WITH CHECK ((auth.jwt() ->> 'email') = 'ltorresvargas41@gmail.com');

DROP POLICY IF EXISTS "Admin actualiza perfiles" ON public.perfiles;
CREATE POLICY "Admin actualiza perfiles" ON public.perfiles
  FOR UPDATE TO authenticated
  USING ((auth.jwt() ->> 'email') = 'ltorresvargas41@gmail.com')
  WITH CHECK ((auth.jwt() ->> 'email') = 'ltorresvargas41@gmail.com');

DROP POLICY IF EXISTS "Admin elimina perfiles" ON public.perfiles;
CREATE POLICY "Admin elimina perfiles" ON public.perfiles
  FOR DELETE TO authenticated
  USING ((auth.jwt() ->> 'email') = 'ltorresvargas41@gmail.com');`;

export const PROYECTOS_SETUP_SQL = `-- Ejecutar en el SQL Editor de Supabase para separar los datos por proyecto (IEC, IEC - E&I, F&G - E&I) y habilitar Tag, Serie y Ubicación
ALTER TABLE public.materiales_isometrico
  ADD COLUMN IF NOT EXISTS proyecto TEXT NOT NULL DEFAULT 'IEC',
  ADD COLUMN IF NOT EXISTS tag TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS serie TEXT NOT NULL DEFAULT '';

ALTER TABLE public.ingresos_almacen
  ADD COLUMN IF NOT EXISTS proyecto TEXT NOT NULL DEFAULT 'IEC',
  ADD COLUMN IF NOT EXISTS tag TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS serie TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ubicacion TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS estado_fisico TEXT NOT NULL DEFAULT 'POR UBICAR',
  ADD COLUMN IF NOT EXISTS fecha_verificacion_fisica TEXT NOT NULL DEFAULT '';

ALTER TABLE public.historial_auditoria
  ADD COLUMN IF NOT EXISTS proyecto TEXT NOT NULL DEFAULT 'IEC';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'materiales_isometrico_proyecto_check'
  ) THEN
    ALTER TABLE public.materiales_isometrico
      ADD CONSTRAINT materiales_isometrico_proyecto_check
      CHECK (proyecto IN ('ELECTRICO', 'IEC', 'F&G'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ingresos_almacen_proyecto_check'
  ) THEN
    ALTER TABLE public.ingresos_almacen
      ADD CONSTRAINT ingresos_almacen_proyecto_check
      CHECK (proyecto IN ('ELECTRICO', 'IEC', 'F&G'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'historial_auditoria_proyecto_check'
  ) THEN
    ALTER TABLE public.historial_auditoria
      ADD CONSTRAINT historial_auditoria_proyecto_check
      CHECK (proyecto IN ('ELECTRICO', 'IEC', 'F&G'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_materiales_proyecto ON public.materiales_isometrico (proyecto);
CREATE INDEX IF NOT EXISTS idx_ingresos_proyecto ON public.ingresos_almacen (proyecto);
CREATE INDEX IF NOT EXISTS idx_auditoria_proyecto ON public.historial_auditoria (proyecto);`;

export const AUDITORIA_SETUP_SQL = `-- Ejecutar en el SQL Editor de Supabase para habilitar trazabilidad, firma Topaz y auditoría completa
ALTER TABLE public.materiales_isometrico
  ADD COLUMN IF NOT EXISTS usuario_registro TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tipo_movimiento TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS firma_recepcion TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS firma_timestamp TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS proyecto TEXT NOT NULL DEFAULT 'IEC',
  ADD COLUMN IF NOT EXISTS tag TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS serie TEXT NOT NULL DEFAULT '';

ALTER TABLE public.ingresos_almacen
  ADD COLUMN IF NOT EXISTS usuario_registro TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tipo_movimiento TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS proyecto TEXT NOT NULL DEFAULT 'IEC',
  ADD COLUMN IF NOT EXISTS tag TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS serie TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ubicacion TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS estado_fisico TEXT NOT NULL DEFAULT 'POR UBICAR',
  ADD COLUMN IF NOT EXISTS fecha_verificacion_fisica TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS public.historial_auditoria (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  proyecto TEXT NOT NULL DEFAULT 'IEC' CHECK (proyecto IN ('ELECTRICO', 'IEC', 'F&G')),
  fecha_hora TEXT NOT NULL DEFAULT '',
  usuario_nombre TEXT NOT NULL DEFAULT '',
  usuario_correo TEXT NOT NULL DEFAULT '',
  tipo_movimiento TEXT NOT NULL DEFAULT '',
  detalle TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auditoria_fecha_hora ON public.historial_auditoria (fecha_hora);
CREATE INDEX IF NOT EXISTS idx_auditoria_tipo ON public.historial_auditoria (tipo_movimiento);
CREATE INDEX IF NOT EXISTS idx_auditoria_usuario ON public.historial_auditoria (usuario_nombre);

ALTER TABLE public.historial_auditoria ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lectura auditoria autenticados" ON public.historial_auditoria;
CREATE POLICY "Lectura auditoria autenticados" ON public.historial_auditoria
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Insercion auditoria autenticados" ON public.historial_auditoria;
CREATE POLICY "Insercion auditoria autenticados" ON public.historial_auditoria
  FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);

${PROYECTOS_SETUP_SQL}`;

export const RESPALDOS_SETUP_SQL = `-- Ejecutar en el SQL Editor de Supabase para habilitar la tabla de respaldos diarios (últimos 7 días)
CREATE TABLE IF NOT EXISTS public.respaldos_diarios (
  fecha TEXT PRIMARY KEY,
  datos JSONB NOT NULL,
  resumen JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_respaldos_diarios_created_at
  ON public.respaldos_diarios (created_at DESC);

ALTER TABLE public.respaldos_diarios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Acceso respaldos autenticados" ON public.respaldos_diarios;
CREATE POLICY "Acceso respaldos autenticados" ON public.respaldos_diarios
  FOR ALL TO authenticated USING (true) WITH CHECK (true);`;

export const SUPABASE_SETUP_SQL = `-- Ejecutar en el SQL Editor de Supabase para Control de Materiales (IEC, IEC - E&I, F&G - E&I) - Planta de Gas Malvinas

CREATE TABLE IF NOT EXISTS public.trabajadores (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  dni TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  cargo TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.materiales_isometrico (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  proyecto TEXT NOT NULL DEFAULT 'IEC' CHECK (proyecto IN ('ELECTRICO', 'IEC', 'F&G')),
  hoja TEXT NOT NULL DEFAULT '',
  linea_n TEXT NOT NULL DEFAULT '',
  item_marl TEXT NOT NULL DEFAULT '',
  diametro_size TEXT NOT NULL DEFAULT '',
  descripcion TEXT NOT NULL DEFAULT '',
  categoria TEXT NOT NULL DEFAULT '',
  cantidad_soli NUMERIC NOT NULL DEFAULT 0,
  unidad TEXT NOT NULL DEFAULT '',
  cant_ret NUMERIC NOT NULL DEFAULT 0,
  dni TEXT NOT NULL DEFAULT '',
  nombre TEXT NOT NULL DEFAULT '',
  cargo TEXT NOT NULL DEFAULT '',
  fecha_retiro TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL DEFAULT 'POR RETIRAR' CHECK (estado IN ('POR RETIRAR', 'RETIRADO')),
  tag TEXT NOT NULL DEFAULT '',
  serie TEXT NOT NULL DEFAULT '',
  usuario_registro TEXT NOT NULL DEFAULT '',
  tipo_movimiento TEXT NOT NULL DEFAULT '',
  firma_recepcion TEXT NOT NULL DEFAULT '',
  firma_timestamp TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ingresos_almacen (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  proyecto TEXT NOT NULL DEFAULT 'IEC' CHECK (proyecto IN ('ELECTRICO', 'IEC', 'F&G')),
  codigo TEXT NOT NULL DEFAULT '',
  descripcion TEXT NOT NULL DEFAULT '',
  und TEXT NOT NULL DEFAULT '',
  cant NUMERIC NOT NULL DEFAULT 0,
  tag TEXT NOT NULL DEFAULT '',
  serie TEXT NOT NULL DEFAULT '',
  ubicacion TEXT NOT NULL DEFAULT '',
  estado_fisico TEXT NOT NULL DEFAULT 'POR UBICAR',
  fecha_verificacion_fisica TEXT NOT NULL DEFAULT '',
  fecha_ingreso TEXT NOT NULL DEFAULT '',
  documento_guia TEXT NOT NULL DEFAULT '',
  usuario_registro TEXT NOT NULL DEFAULT '',
  tipo_movimiento TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_materiales_linea_n ON public.materiales_isometrico (linea_n);
CREATE INDEX IF NOT EXISTS idx_materiales_estado ON public.materiales_isometrico (estado);
CREATE INDEX IF NOT EXISTS idx_ingresos_descripcion ON public.ingresos_almacen (descripcion);
CREATE INDEX IF NOT EXISTS idx_ingresos_codigo ON public.ingresos_almacen (codigo);
CREATE INDEX IF NOT EXISTS idx_trabajadores_dni ON public.trabajadores (dni);

-- Habilitar Row Level Security (RLS)
ALTER TABLE public.trabajadores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.materiales_isometrico ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingresos_almacen ENABLE ROW LEVEL SECURITY;

-- Políticas para trabajadores (compartida entre los 3 proyectos)
DROP POLICY IF EXISTS "Acceso trabajadores autenticados" ON public.trabajadores;
DROP POLICY IF EXISTS "Acceso total trabajadores" ON public.trabajadores;
CREATE POLICY "Acceso trabajadores autenticados" ON public.trabajadores
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Políticas para materiales_isometrico
DROP POLICY IF EXISTS "Acceso materiales autenticados" ON public.materiales_isometrico;
DROP POLICY IF EXISTS "Acceso total materiales_isometrico" ON public.materiales_isometrico;
CREATE POLICY "Acceso materiales autenticados" ON public.materiales_isometrico
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Políticas para ingresos_almacen
DROP POLICY IF EXISTS "Acceso ingresos autenticados" ON public.ingresos_almacen;
CREATE POLICY "Acceso ingresos autenticados" ON public.ingresos_almacen
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

${PERFILES_SETUP_SQL}

${AUDITORIA_SETUP_SQL}

${RESPALDOS_SETUP_SQL}
`;
