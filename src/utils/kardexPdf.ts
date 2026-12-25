import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { getProjectMeta, type ProjectCode } from '../types/database';
import {
  compareByCodigoNatural,
  formatQuantity,
  getPeruCurrentHms,
  getPeruTodayYmd,
  parseDispatchDateTime,
} from './formatters';

export interface KardexWorkerInfo {
  dni: string;
  nombre: string;
  cargo: string;
}

export interface KardexMovementRow {
  id: number;
  proyecto: ProjectCode;
  fechaRaw: string;
  fechaDisplay: string;
  ymd: string;
  linea_n: string;
  hoja: string;
  codigo: string;
  descripcion: string;
  unidad: string;
  cantidad: number;
  estado: string;
  firma_recepcion: string;
  firma_timestamp: string;
}

export interface GenerateKardexPdfParams {
  worker: KardexWorkerInfo;
  rows: KardexMovementRow[];
  projectFilterLabel: string;
  dateFrom: string;
  dateTo: string;
  issuedBy: string;
}

function loadImageAsDataUrl(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function sanitizeFilenamePart(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '')
    .toUpperCase();
}

export function buildKardexPdfFilename(dni: string, fullName: string): string {
  const cleanDni = sanitizeFilenamePart(dni) || 'SIN_DNI';
  const tokens = fullName
    .trim()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const rawLast = tokens.length >= 2 ? tokens[tokens.length - 1] : tokens[0] || 'PERSONAL';
  const cleanLast = sanitizeFilenamePart(rawLast) || 'PERSONAL';
  return `KARDEX_${cleanDni}_${cleanLast}.pdf`;
}

function formatYmdToLatam(ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const [yyyy, mm, dd] = ymd.split('-');
  return `${dd}/${mm}/${yyyy}`;
}

export function formatKardexFecha(raw: string): { display: string; ymd: string } {
  const parsed = parseDispatchDateTime(raw);
  if (parsed.ddmmyyyy) {
    return {
      display: parsed.hms ? `${parsed.ddmmyyyy} ${parsed.hms.slice(0, 5)}` : parsed.ddmmyyyy,
      ymd: parsed.ymd,
    };
  }
  return { display: raw || '—', ymd: '' };
}

export async function generateKardexPdf(
  params: GenerateKardexPdfParams
): Promise<string> {
  const { worker, rows: rawRows, projectFilterLabel, dateFrom, dateTo, issuedBy } =
    params;
  const rows = [...rawRows].sort((a, b) => {
    const cmp = compareByCodigoNatural(a.codigo, b.codigo, 'asc');
    if (cmp !== 0) return cmp;
    const keyA = a.ymd || '9999-99-99';
    const keyB = b.ymd || '9999-99-99';
    if (keyA !== keyB) return keyA.localeCompare(keyB);
    return a.id - b.id;
  });
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth(); // 210
  const pageHeight = doc.internal.pageSize.getHeight(); // 297
  const marginX = 10;
  const contentWidth = pageWidth - marginX * 2; // 190

  const logoDataUrl = await loadImageAsDataUrl('/sepcon-logo.png');

  const todayYmd = getPeruTodayYmd();
  const nowHms = getPeruCurrentHms();
  const emissionStr = `${formatYmdToLatam(todayYmd)} ${nowHms}`;

  const rangeLabel =
    dateFrom || dateTo
      ? `${dateFrom ? formatYmdToLatam(dateFrom) : 'Inicio'} al ${
          dateTo ? formatYmdToLatam(dateTo) : 'Hoy'
        }`
      : 'Todo el historial';

  // Top Header Box
  doc.setFillColor(15, 41, 66); // #0f2942
  doc.rect(marginX, 10, contentWidth, 21, 'F');

  // Subtle cyan accent stripe
  doc.setFillColor(6, 182, 212); // #06b6d4
  doc.rect(marginX, 31, contentWidth, 1.2, 'F');

  if (logoDataUrl) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(marginX + 3, 13, 30, 15, 1.2, 1.2, 'F');
    doc.addImage(logoDataUrl, 'PNG', marginX + 4.5, 14.5, 27, 12, undefined, 'FAST');
  } else {
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('SEPCON', marginX + 5, 22);
  }

  // Organization & Title
  const textStartX = marginX + 37;
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('SEPCON - PROYECTO IEC PLANTA DE GAS MALVINAS', textStartX, 17.5);

  doc.setFontSize(11.5);
  doc.setTextColor(165, 243, 252); // cyan-200
  doc.text('KARDEX INDIVIDUAL DE ENTREGA DE MATERIALES', textStartX, 24);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `Emisión: ${emissionStr}   |   Proyecto: ${projectFilterLabel}   |   Rango: ${rangeLabel}`,
    textStartX,
    28.5
  );

  // Worker Summary Card
  const cardTop = 36;
  const cardHeight = 20;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, cardTop, contentWidth, cardHeight, 1.2, 1.2, 'FD');

  doc.setFillColor(30, 58, 95);
  doc.rect(marginX, cardTop, contentWidth, 5.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('DATOS DEL TRABAJADOR', marginX + 3, cardTop + 3.8);

  const infoY = cardTop + 10.5;
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.text('DNI', marginX + 3, infoY);
  doc.text('APELLIDOS Y NOMBRES', marginX + 33, infoY);
  doc.text('CARGO / ÁREA', marginX + 118, infoY);
  doc.text('TOTAL ÍTEMS', marginX + 165, infoY);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(worker.dni || '—', marginX + 3, infoY + 5);
  doc.text((worker.nombre || 'SIN NOMBRE').slice(0, 44), marginX + 33, infoY + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text((worker.cargo || '—').slice(0, 26), marginX + 118, infoY + 5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 41, 66);
  doc.text(String(rows.length), marginX + 165, infoY + 5);

  const totalQty =
    Math.round(rows.reduce((acc, r) => acc + (Number(r.cantidad) || 0), 0) * 1000) /
    1000;

  const signatureImages = new Map<number, string>();
  rows.forEach((row, idx) => {
    if (
      row.firma_recepcion &&
      row.firma_recepcion.startsWith('data:image/')
    ) {
      signatureImages.set(idx, row.firma_recepcion);
    }
  });

  const tableBody = rows.map((row) => [
    row.fechaDisplay,
    getProjectMeta(row.proyecto).label,
    row.linea_n || '—',
    row.hoja || '—',
    row.codigo || '—',
    row.descripcion || '—',
    row.unidad || '—',
    formatQuantity(row.cantidad),
    row.firma_recepcion
      ? ''
      : row.firma_timestamp
        ? `OK\n${row.firma_timestamp.slice(0, 10)}`
        : '—',
  ]);

  autoTable(doc, {
    startY: cardTop + cardHeight + 5,
    margin: { left: marginX, right: marginX, bottom: 16 },
    head: [
      [
        'Fecha',
        'Proyecto',
        'Línea / Iso.',
        'Hoja',
        'Código',
        'Descripción',
        'Und.',
        'Cant.',
        'Firma / Conf.',
      ],
    ],
    body:
      tableBody.length > 0
        ? tableBody
        : [
            [
              {
                content:
                  'No se encontraron materiales entregados para los filtros seleccionados.',
                colSpan: 9,
                styles: { halign: 'center', fontStyle: 'italic', textColor: [100, 116, 139] },
              },
            ],
          ],
    foot: [
      [
        {
          content: `Total de ítems retirados: ${rows.length}`,
          colSpan: 7,
          styles: { halign: 'right', fontStyle: 'bold' },
        },
        {
          content: formatQuantity(totalQty),
          styles: { halign: 'right', fontStyle: 'bold' },
        },
        {
          content: `${rows.filter((r) => Boolean(r.firma_recepcion || r.firma_timestamp)).length} firmado(s)`,
          styles: { halign: 'center', fontStyle: 'normal', fontSize: 6.5 },
        },
      ],
    ],
    showFoot: 'lastPage',
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 6.8,
      cellPadding: { top: 2.1, right: 1.5, bottom: 2.1, left: 1.5 },
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      textColor: [30, 41, 59],
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [15, 41, 66],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 6.9,
      halign: 'center',
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 41, 66],
      fontSize: 7.2,
      lineColor: [148, 163, 184],
      lineWidth: 0.25,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 21, halign: 'center' },
      1: { cellWidth: 16, halign: 'center' },
      2: { cellWidth: 23, halign: 'left' },
      3: { cellWidth: 10, halign: 'center' },
      4: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
      5: { cellWidth: 55, halign: 'left' },
      6: { cellWidth: 10, halign: 'center' },
      7: { cellWidth: 12, halign: 'right', fontStyle: 'bold' },
      8: { cellWidth: 25, halign: 'center', minCellHeight: 10 },
    },
    didDrawCell: (data) => {
      if (data.section === 'body' && data.column.index === 8) {
        const sigData = signatureImages.get(data.row.index);
        if (sigData) {
          try {
            const padX = 1.2;
            const padY = 0.8;
            const imgW = data.cell.width - padX * 2;
            const imgH = Math.min(data.cell.height - padY * 2, 9.5);
            const yOffset = data.cell.y + (data.cell.height - imgH) / 2;
            doc.addImage(
              sigData,
              sigData.includes('image/jpeg') ? 'JPEG' : 'PNG',
              data.cell.x + padX,
              yOffset,
              imgW,
              imgH,
              undefined,
              'FAST'
            );
          } catch {
            // Skip malformed signature image gracefully
          }
        }
      }
    },
  });

  // Signature Footer Block
  const lastTable = (doc as unknown as { lastAutoTable?: { finalY?: number } })
    .lastAutoTable;
  let sigTopY = (lastTable?.finalY ?? 120) + 18;

  if (sigTopY + 34 > pageHeight - 14) {
    doc.addPage();
    sigTopY = 30;
  }

  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.35);

  const leftLineStart = marginX + 12;
  const leftLineEnd = marginX + 82;
  const rightLineStart = pageWidth - marginX - 82;
  const rightLineEnd = pageWidth - marginX - 12;

  doc.line(leftLineStart, sigTopY + 18, leftLineEnd, sigTopY + 18);
  doc.line(rightLineStart, sigTopY + 18, rightLineEnd, sigTopY + 18);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('FIRMA DE CONFORMIDAD DEL TRABAJADOR', (leftLineStart + leftLineEnd) / 2, sigTopY + 23, {
    align: 'center',
  });
  doc.text('RESPONSABLE DE ALMACÉN', (rightLineStart + rightLineEnd) / 2, sigTopY + 23, {
    align: 'center',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `${worker.nombre || '—'} · DNI: ${worker.dni || '—'}`,
    (leftLineStart + leftLineEnd) / 2,
    sigTopY + 27.5,
    { align: 'center' }
  );
  doc.text(
    issuedBy || 'Control de Materiales - Malvinas',
    (rightLineStart + rightLineEnd) / 2,
    sigTopY + 27.5,
    { align: 'center' }
  );

  // Page numbering footer on all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Control de Materiales · Planta de Gas Malvinas · Emitido: ${emissionStr}`,
      marginX,
      pageHeight - 7
    );
    doc.text(`Página ${p} de ${totalPages}`, pageWidth - marginX, pageHeight - 7, {
      align: 'right',
    });
  }

  const filename = buildKardexPdfFilename(worker.dni, worker.nombre);
  doc.save(filename);
  return filename;
}
