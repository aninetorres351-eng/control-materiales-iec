export type ProjectCode = 'ELECTRICO' | 'IEC' | 'F&G';

export interface ProjectMeta {
  code: ProjectCode;
  label: string;
  headerLabel: string;
  subtitle: string;
  fileSlug: string;
}

export const PROJECTS: ProjectMeta[] = [
  {
    code: 'ELECTRICO',
    label: 'ELÉCTRICO',
    headerLabel: 'PROYECTO ELÉCTRICO',
    subtitle: 'PROYECTO ELÉCTRICO - PLANTA DE GAS MALVINAS',
    fileSlug: 'ELECTRICO',
  },
  {
    code: 'IEC',
    label: 'IEC',
    headerLabel: 'PROYECTO IEC',
    subtitle: 'PROYECTO IEC - PLANTA DE GAS MALVINAS',
    fileSlug: 'IEC',
  },
  {
    code: 'F&G',
    label: 'F&G',
    headerLabel: 'PROYECTO F&G',
    subtitle: 'PROYECTO F&G - PLANTA DE GAS MALVINAS',
    fileSlug: 'FG',
  },
];

export const DEFAULT_PROJECT: ProjectCode = 'ELECTRICO';

export function getProjectMeta(code: ProjectCode): ProjectMeta {
  return PROJECTS.find((p) => p.code === code) ?? PROJECTS[0];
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
