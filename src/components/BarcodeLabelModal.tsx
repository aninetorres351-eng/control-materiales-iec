import React, { useEffect, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { Download, Printer, ScanBarcode, X } from 'lucide-react';
import type { MasterStockItem } from '../types/database';
import {
  formatWarehouseLabelQty,
  WarehouseLabel75x43,
} from './WarehouseLabel75x43';

interface BarcodeLabelModalProps {
  item: MasterStockItem | null;
  projectLabel?: string;
  onClose: () => void;
}

export const BarcodeLabelModal: React.FC<BarcodeLabelModalProps> = ({
  item,
  projectLabel = 'PROYECTO IEC',
  onClose,
}) => {
  const [cantidadDraft, setCantidadDraft] = useState<string>('1.00');

  useEffect(() => {
    if (item) {
      setCantidadDraft(formatWarehouseLabelQty(item.stockActual));
    }
  }, [item]);

  if (!item) return null;

  const codigoItem = (item.codigo || '').trim() || item.descripcion.slice(0, 20).trim() || 'MAT00000';
  const unidadLabel = (item.und || 'UND').trim().toUpperCase();
  const formattedQty = formatWarehouseLabelQty(cantidadDraft);

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPng = () => {
    // High-DPI export matching exact 75mm x 43mm aspect ratio (886 x 508 px ~ 300 DPI)
    const width = 886;
    const height = 508;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    // Outer black border
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 5;
    ctx.strokeRect(2.5, 2.5, width - 5, height - 5);

    // Header divider line (116px height)
    const headerBottom = 116;
    ctx.beginPath();
    ctx.moveTo(0, headerBottom);
    ctx.lineTo(width, headerBottom);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#000000';
    ctx.stroke();

    // Header right text: projectLabel
    ctx.fillStyle = '#000000';
    ctx.font = 'bold 34px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(projectLabel, 260 + (width - 260) / 2, headerBottom / 2);

    // Row 2: Cantidad (left) & Unidad (center-left)
    ctx.fillStyle = '#000000';
    ctx.font = 'bold 30px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(formattedQty, 20, 128);
    ctx.fillText(unidadLabel, 240, 128);

    // Row 3: Codigo principal (centered, large bold serif)
    ctx.font = 'bold 58px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(codigoItem, width / 2, 174);

    // Row 4: Descripcion (centered, up to 2 lines, bold sans-serif)
    ctx.font = 'bold 25px Arial, Helvetica, sans-serif';
    const maxDescWidth = width - 72;
    const words = (item.descripcion || '').split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let currentLine = '';
    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxDescWidth) {
        currentLine = candidate;
      } else {
        if (currentLine) lines.push(currentLine);
        currentLine = word;
        if (lines.length === 2) break;
      }
    }
    if (lines.length < 2 && currentLine) {
      lines.push(currentLine);
    }
    if (lines.length === 2 && words.join(' ') !== lines.join(' ')) {
      let second = lines[1];
      while (second.length > 3 && ctx.measureText(`${second}...`).width > maxDescWidth) {
        second = second.slice(0, -1);
      }
      if (ctx.measureText(`${second}...`).width <= maxDescWidth) {
        lines[1] = `${second}...`;
      }
    }

    lines.slice(0, 2).forEach((line, idx) => {
      ctx.fillText(line, width / 2, 260 + idx * 34);
    });

    // Generate temporary SVG barcode (Code 128 without text)
    const tempSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const barcodeOpts = {
      format: 'CODE128' as const,
      lineColor: '#000000',
      width: 3,
      height: 92,
      displayValue: false,
      margin: 0,
      background: '#ffffff',
    };
    try {
      JsBarcode(tempSvg, codigoItem, barcodeOpts);
    } catch {
      const sanitized = codigoItem.replace(/[^\x20-\x7E]/g, '-').trim() || 'MAT00000';
      JsBarcode(tempSvg, sanitized, barcodeOpts);
    }

    const svgStr = new XMLSerializer().serializeToString(tempSvg);
    const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const svgUrl = URL.createObjectURL(svgBlob);

    const finalizePng = () => {
      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = `etiqueta_75x43_${codigoItem.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    };

    const barcodeImg = new Image();
    barcodeImg.onload = () => {
      const targetH = 102;
      const ratio = barcodeImg.width / Math.max(barcodeImg.height, 1);
      const targetW = Math.min(width - 140, targetH * ratio);
      ctx.drawImage(barcodeImg, (width - targetW) / 2, height - targetH - 20, targetW, targetH);
      URL.revokeObjectURL(svgUrl);

      const logoImg = new Image();
      logoImg.onload = () => {
        const boxX = 16;
        const boxY = 12;
        const boxW = 232;
        const boxH = 92;
        const scale = Math.min(boxW / logoImg.width, boxH / logoImg.height);
        const drawW = logoImg.width * scale;
        const drawH = logoImg.height * scale;
        ctx.drawImage(logoImg, boxX, boxY + (boxH - drawH) / 2, drawW, drawH);
        finalizePng();
      };
      logoImg.onerror = () => finalizePng();
      logoImg.src = '/sepcon-logo.png';
    };
    barcodeImg.onerror = () => {
      URL.revokeObjectURL(svgUrl);
      finalizePng();
    };
    barcodeImg.src = svgUrl;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 barcode-print-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="barcode-modal-title"
    >
      <div className="bg-white border border-slate-300 rounded-md w-full max-w-lg overflow-hidden shadow-xl barcode-print-card">
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#0f2942] text-white no-print">
          <div className="flex items-center gap-2">
            <ScanBarcode className="w-4 h-4 shrink-0 text-cyan-300" />
            <h2 id="barcode-modal-title" className="text-sm font-semibold">
              Etiqueta Imprimible (75mm × 43mm · Code 128)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar etiqueta"
            className="p-1 text-white/80 hover:text-white rounded transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4 bg-slate-100/80 barcode-modal-body">
          {/* Control opcional de cantidad para imprimir en la etiqueta */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-md px-3.5 py-2.5 no-print">
            <label
              htmlFor="single-label-qty"
              className="text-xs font-semibold text-slate-700"
            >
              Cantidad en etiqueta ({unidadLabel}):
            </label>
            <input
              id="single-label-qty"
              type="text"
              inputMode="decimal"
              value={cantidadDraft}
              onChange={(e) => setCantidadDraft(e.target.value)}
              className="w-28 h-8 px-2.5 text-right font-mono-tabular text-xs font-bold border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-cyan-600"
            />
          </div>

          {/* Vista previa centrada / Área exacta de impresión 75mm × 43mm */}
          <div className="flex justify-center py-2 barcode-print-stage">
            <div className="barcode-print-area shadow-md">
              <WarehouseLabel75x43
                cantidad={cantidadDraft}
                unidad={unidadLabel}
                codigoItem={codigoItem}
                descripcion={item.descripcion}
                projectLabel={projectLabel}
              />
            </div>
          </div>
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 no-print">
          <button
            type="button"
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Descargar PNG
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200/70 border border-slate-300 rounded-md transition-colors cursor-pointer"
            >
              Cerrar
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0f2942] hover:bg-[#163a5f] rounded-md transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir Etiqueta (75×43mm)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
