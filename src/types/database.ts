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
