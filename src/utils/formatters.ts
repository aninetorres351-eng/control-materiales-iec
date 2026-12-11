import * as XLSX from 'xlsx';
import type {
  IngresoAlmacen,
  MasterStockItem,
  MaterialIsometrico,
} from '../types/database';

export function formatFechaRetiro(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const year = date.getFullYear();
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());
  return `${day}/${month}/${year} ${hours}:${minutes}:${seconds}`;
}

export function formatFechaCorta(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

export function parseNumericInput(raw: string): number {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return 0;

  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf('.') > cleaned.lastIndexOf(',')) {
      normalized = cleaned.replace(/,/g, '');
    } else {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    }
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return 0;
  return Math.round(parsed * 1000) / 1000;
}

export function formatQuantity(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const rounded = Math.round(val * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function computeRestaSalir(cantidadSoli: number, cantRet: number): number {
  const diff = (Number(cantidadSoli) || 0) - (Number(cantRet) || 0);
  return Math.round(diff * 1000) / 1000;
}

/**
 * Normalizes physical barcode scanner input from Spanish keyboard layouts
 * where '-' arrives as "'" or "?" and ensures uppercase code formatting.
 */
export function normalizeScannerSearch(value: string): string {
  return value.replace(/['’´?]/g, '-').toUpperCase();
}

export function matchesCodigoQuery(codigo: string, normalizedQueryLower: string): boolean {
  if (!normalizedQueryLower) return true;
  const codeLower = codigo.toLowerCase();
  if (codeLower.includes(normalizedQueryLower)) return true;
  const compactQuery = normalizedQueryLower.replace(/-/g, '');
  if (!compactQuery) return false;
  return codeLower.replace(/-/g, '').includes(compactQuery);
}

export function findMasterItemByCode(
  masterItems: MasterStockItem[],
  rawCode: string
): MasterStockItem | undefined {
  const clean = normalizeScannerSearch(rawCode).trim();
  if (!clean) return undefined;
  const compact = clean.replace(/-/g, '');

  const exact = masterItems.find(
    (item) => normalizeScannerSearch(item.codigo).trim() === clean
  );
  if (exact) return exact;

  return masterItems.find(
    (item) => normalizeScannerSearch(item.codigo).replace(/-/g, '').trim() === compact
  );
}

export function exportWorkbookToXlsx(params: {
  masterItems: MasterStockItem[];
  ingresos: IngresoAlmacen[];
  salidas: MaterialIsometrico[];
  filename?: string;
}): void {
  const { masterItems, ingresos, salidas, filename } = params;

  const workbook = XLSX.utils.book_new();

  // Sheet 1: Master_General
  const masterHeaders = [
    'CODIGO',
    'Descripción',
    'Und',
    'TOTAL INGRESADO',
    'TOTAL SALIDAS',
    'STOCK ACTUAL',
    'ESTADO DE STOCK',
  ];
  const masterData = [
    masterHeaders,
    ...masterItems.map((item) => [
      item.codigo,
      item.descripcion,
      item.und,
      item.totalIngresado,
      item.totalSalidas,
      item.stockActual,
      item.estadoStock,
    ]),
  ];
  const wsMaster = XLSX.utils.aoa_to_sheet(masterData);
  wsMaster['!cols'] = [
    { wch: 16 },
    { wch: 52 },
    { wch: 10 },
    { wch: 18 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(workbook, wsMaster, 'Master_General');

  // Sheet 2: Ingresos
  const ingresosHeaders = [
    'CODIGO',
    'Descripción',
    'Und',
    'Cant.',
    'Fecha de Ingreso',
    'Documento / Guía',
  ];
  const ingresosData = [
    ingresosHeaders,
    ...ingresos.map((row) => [
      row.codigo,
      row.descripcion,
      row.und,
      row.cant,
      row.fecha_ingreso,
      row.documento_guia,
    ]),
  ];
  const wsIngresos = XLSX.utils.aoa_to_sheet(ingresosData);
  wsIngresos['!cols'] = [
    { wch: 16 },
    { wch: 52 },
    { wch: 10 },
    { wch: 12 },
    { wch: 18 },
    { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(workbook, wsIngresos, 'Ingresos');

  // Sheet 3: Salidas_Isometricos
  const codeByDesc = new Map<string, string>();
  for (const item of masterItems) {
    if (item.codigo && !codeByDesc.has(item.normalizedDesc)) {
      codeByDesc.set(item.normalizedDesc, item.codigo);
    }
  }

  const salidasHeaders = [
    'Hoja',
    'Linea N',
    'Item (Marl)',
    'Diametro (Size)',
    'CODIGO',
    'Descripcion',
    'Categoria',
    'Cantidad SOLI',
    'Unidad',
    'CANT.RET.',
    'RESTA SALIR',
    'DNI',
    'NOMBRE',
    'CARGO',
    'FECHA DE RETIRO',
    'ESTADO',
  ];
  const salidasData = [
    salidasHeaders,
    ...salidas.map((row) => [
      row.hoja,
      row.linea_n,
      row.item_marl,
      row.diametro_size,
      codeByDesc.get(row.descripcion.trim().replace(/\s+/g, ' ').toUpperCase()) ?? '',
      row.descripcion,
      row.categoria,
      row.cantidad_soli,
      row.unidad,
      row.cant_ret,
      computeRestaSalir(row.cantidad_soli, row.cant_ret),
      row.dni,
      row.nombre,
      row.cargo,
      row.fecha_retiro,
      row.estado,
    ]),
  ];
  const wsSalidas = XLSX.utils.aoa_to_sheet(salidasData);
  wsSalidas['!cols'] = [
    { wch: 8 },
    { wch: 20 },
    { wch: 12 },
    { wch: 15 },
    { wch: 14 },
    { wch: 48 },
    { wch: 16 },
    { wch: 14 },
    { wch: 10 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
    { wch: 28 },
    { wch: 22 },
    { wch: 22 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(workbook, wsSalidas, 'Salidas_Isometricos');

  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(
    now.getMinutes()
  ).padStart(2, '0')}`;

  XLSX.writeFile(
    workbook,
    filename ?? `Control_Materiales_IEC_Malvinas_${stamp}.xlsx`
  );
}
