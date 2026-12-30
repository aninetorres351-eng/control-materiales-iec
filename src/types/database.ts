export type ProjectCode = 'ELECTRICO' | 'IEC' | 'F&G';

export interface ProjectMeta {
  code: ProjectCode;
  label: string;
  headerLabel: string;
  subtitle: string;
  fileSlug: string;
  codePrefix: string;
  supportsTagSerie: boolean;
}

export const PROJECTS: ProjectMeta[] = [
  {
    code: 'IEC',
    label: 'IEC',
    headerLabel: 'PROYECTO IEC',
    subtitle: 'PROYECTO IEC - PLANTA DE GAS MALVINAS',
    fileSlug: 'IEC',
    codePrefix: 'MAT',
    supportsTagSerie: false,
  },
  {
    code: 'ELECTRICO',
    label: 'IEC - E&I',
    headerLabel: 'PROYECTO IEC - E&I',
    subtitle: 'PROYECTO IEC - E&I - PLANTA DE GAS MALVINAS',
    fileSlug: 'IEC_EI',
    codePrefix: 'IECEI',
    supportsTagSerie: true,
  },
  {
    code: 'F&G',
    label: 'F&G - E&I',
    headerLabel: 'PROYECTO F&G - E&I',
    subtitle: 'PROYECTO F&G - E&I - PLANTA DE GAS MALVINAS',
    fileSlug: 'FG_EI',
    codePrefix: 'FGEI',
    supportsTagSerie: true,
  },
];

export const DEFAULT_PROJECT: ProjectCode = 'IEC';

export function getProjectMeta(code: ProjectCode): ProjectMeta {
  return PROJECTS.find((p) => p.code === code) ?? PROJECTS[0];
}

export function projectSupportsTagSerie(code: ProjectCode): boolean {
  return getProjectMeta(code).supportsTagSerie;
}

export type EstadoMaterial = 'POR RETIRAR' | 'RETIRADO';

export type UserRole = 'admin' | 'operador' | 'despachador';

export type MainWorkspaceTab =
  | 'salidas'
  | 'ingresos'
  | 'master'
  | 'auditoria'
  | 'usuarios';

export type EstadoStock = 'CON STOCK' | 'STOCK BAJO' | 'SIN STOCK';

export type EstadoFisico = 'POR UBICAR' | 'VERIFICADO FÍSICAMENTE';

export interface PerfilUsuario {
  id: string;
  nombre: string;
  email: string;
  rol: UserRole;
  activo: boolean;
  created_at?: string;
}

export type UsuarioApp = PerfilUsuario;

export interface AuthSessionProfile {
  id: string;
  email: string;
  nombre: string;
  rol: UserRole;
  activo: boolean;
}

export interface MaterialIsometrico {
  id: number;
  proyecto?: ProjectCode;
  hoja: string;
  linea_n: string;
  item_marl: string;
  diametro_size: string;
  descripcion: string;
  categoria: string;
  cantidad_soli: number;
  unidad: string;
  cant_ret: number;
  dni: string;
  nombre: string;
  cargo: string;
  fecha_retiro: string;
  estado: EstadoMaterial;
  usuario_registro: string;
  tipo_movimiento: string;
  tag?: string;
  serie?: string;
  firma_recepcion?: string;
  firma_timestamp?: string;
  created_at?: string;
}

export type NewMaterialInput = Omit<MaterialIsometrico, 'id' | 'created_at'>;

export interface IngresoAlmacen {
  id: number;
  proyecto?: ProjectCode;
  codigo: string;
  descripcion: string;
  und: string;
  cant: number;
  tag?: string;
  serie?: string;
  ubicacion?: string;
  estado_fisico?: EstadoFisico;
  fecha_verificacion_fisica?: string;
  fecha_ingreso: string;
  documento_guia: string;
  usuario_registro: string;
  tipo_movimiento: string;
  created_at?: string;
}

export type NewIngresoInput = Omit<IngresoAlmacen, 'id' | 'created_at'>;

export interface HistorialAuditoria {
  id: number;
  proyecto?: ProjectCode;
  fecha_hora: string;
  usuario_nombre: string;
  usuario_correo: string;
  tipo_movimiento: string;
  detalle: string;
  created_at?: string;
}

export type NewAuditoriaInput = Omit<HistorialAuditoria, 'id' | 'created_at'>;

export interface MasterStockItem {
  key: string;
  normalizedDesc: string;
  codigo: string;
  descripcion: string;
  und: string;
  tag?: string;
  serie?: string;
  ubicacion?: string;
  ubicacionFisica?: string;
  estadoFisico?: EstadoFisico;
  fechaVerificacionFisica?: string;
  totalIngresado: number;
  totalSalidas: number;
  stockActual: number;
  estadoStock: EstadoStock;
}

export interface Trabajador {
  id?: number;
  dni: string;
  nombre: string;
  cargo: string;
  created_at?: string;
}

export interface SupabaseConfigInfo {
  url: string;
  anonKey: string;
  source: 'localStorage' | 'env' | 'none';
  hasEnvConfig: boolean;
}
