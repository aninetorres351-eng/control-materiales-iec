import type { MaterialIsometrico } from '../types/database';

export function formatFechaRetiro(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const year = date.getFullYear();
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  return `${day}/${month}/${year} ${hours}:${minutes}`;
}

export function parseNumericInput(raw: string): number {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return 0;

  // Handle European/Latin comma decimal if no dot is present, or thousands separator
  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    // Assume comma is thousands separator if dot comes after comma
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

function escapeCsvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  if (text.includes('"') || text.includes(',') || text.includes(';') || text.includes('\n')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function exportMaterialesToCsv(rows: MaterialIsometrico[], filename?: string): void {
  const headers = [
    'Hoja',
    'Linea N',
    'Item (Marl)',
    'Diametro (Size)',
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

  const csvRows = rows.map((row) => {
    const resta = computeRestaSalir(row.cantidad_soli, row.cant_ret);
    return [
      row.hoja,
      row.linea_n,
      row.item_marl,
      row.diametro_size,
      row.descripcion,
      row.categoria,
      formatQuantity(row.cantidad_soli),
      row.unidad,
      formatQuantity(row.cant_ret),
      formatQuantity(resta),
      row.dni,
      row.nombre,
      row.cargo,
      row.fecha_retiro,
      row.estado,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...csvRows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(
    2,
    '0'
  )}`;

  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename ?? `control_materiales_malvinas_${stamp}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
