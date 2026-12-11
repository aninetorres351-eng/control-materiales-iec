import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { Download, Printer, ScanBarcode, X } from 'lucide-react';
import type { MasterStockItem } from '../types/database';

interface BarcodeLabelModalProps {
  item: MasterStockItem | null;
  onClose: () => void;
}

export const BarcodeLabelModal: React.FC<BarcodeLabelModalProps> = ({
  item,
  onClose,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const barcodeValue = item ? item.codigo.trim() || item.descripcion.slice(0, 24).trim() : '';

  useEffect(() => {
    if (!item || !svgRef.current || !barcodeValue) return;
    try {
      JsBarcode(svgRef.current, barcodeValue, {
        format: 'CODE128',
        lineColor: '#0f172a',
        width: 2,
        height: 68,
        displayValue: true,
        font: 'IBM Plex Mono, monospace',
        fontOptions: 'bold',
        fontSize: 15,
        textMargin: 6,
        margin: 10,
        background: '#ffffff',
      });
    } catch {
      // Fallback if value contains characters outside standard CODE128 range
      const sanitized = barcodeValue.replace(/[^\x20-\x7E]/g, '-');
      JsBarcode(svgRef.current, sanitized || 'MAT-00000', {
        format: 'CODE128',
        lineColor: '#0f172a',
        width: 2,
        height: 68,
        displayValue: true,
        fontSize: 15,
        margin: 10,
        background: '#ffffff',
      });
    }
  }, [item, barcodeValue]);

  if (!item) return null;

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPng = () => {
    const svg = svgRef.current;
    if (!svg) return;

    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svg);
    const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    img.onload = () => {
      const padding = 28;
      const headerHeight = 68;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(img.width + padding * 2, 420);
      canvas.height = img.height + headerHeight + padding * 2;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        return;
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

      ctx.fillStyle = '#1e3a5f';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('IEC CON PLANTA DE GAS MALVINAS', canvas.width / 2, 28);

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 12px sans-serif';
      const descText =
        item.descripcion.length > 52
          ? `${item.descripcion.slice(0, 49)}...`
          : item.descripcion;
      ctx.fillText(`${descText} (${item.und || 'UND'})`, canvas.width / 2, 50);

      const xOffset = (canvas.width - img.width) / 2;
      ctx.drawImage(img, xOffset, headerHeight + 8);

      URL.revokeObjectURL(url);

      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = `etiqueta_${barcodeValue.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    };
    img.src = url;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 barcode-print-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="barcode-modal-title"
    >
      <div className="bg-white border border-slate-300 rounded-md w-full max-w-lg overflow-hidden shadow-lg barcode-print-card">
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#1e3a5f] text-white no-print">
          <div className="flex items-center gap-2">
            <ScanBarcode className="w-4 h-4 shrink-0" />
            <h2 id="barcode-modal-title" className="text-sm font-semibold">
              Etiqueta de Código de Barras (Code 128)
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

        <div className="p-6">
          <div className="barcode-print-area border-2 border-slate-900 rounded bg-white p-5 text-center space-y-2">
            <p className="text-[11px] font-bold tracking-wider text-[#1e3a5f] uppercase">
              IEC CON PLANTA DE GAS MALVINAS
            </p>
            <p className="text-xs font-semibold text-slate-900 leading-snug">
              {item.descripcion}
            </p>
            <p className="text-[11px] text-slate-600 font-mono-tabular">
              Unidad: <strong className="text-slate-900">{item.und || 'UND'}</strong>
            </p>
            <div className="flex justify-center pt-1 overflow-x-auto">
              <svg ref={svgRef} className="max-w-full h-auto" />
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
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded-md transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir Etiqueta
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
