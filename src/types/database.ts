export type EstadoMaterial = 'POR RETIRAR' | 'RETIRADO';

export type UserRole = 'admin' | 'despachador';

export interface UsuarioApp {
  id: string;
  nombre: string;
  email: string;
  rol: UserRole;
  activo: boolean;
  created_at?: string;
}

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
  created_at?: string;
}

export type NewMaterialInput = Omit<MaterialIsometrico, 'id' | 'created_at'>;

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
