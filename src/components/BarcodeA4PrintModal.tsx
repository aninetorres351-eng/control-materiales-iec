import React, { useEffect, useMemo, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { Printer, ScanBarcode, X } from 'lucide-react';
import type { MasterStockItem } from '../types/database';

interface BarcodeA4PrintModalProps {
  isOpen: boolean;
  items: MasterStockItem[];
  onClose: () => void;
}

interface A4SingleLabelProps {
  item: MasterStockItem;
}

const A4SingleLabel: React.FC<A4SingleLabelProps> = ({ item }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const barcodeValue = (item.codigo || item.descripcion.slice(0, 20) || 'MAT00000').trim();

  useEffect(() => {
    if (!svgRef.current || !barcodeValue) return;
    try {
      JsBarcode(svgRef.current, barcodeValue, {
        format: 'CODE128',
        lineColor: '#0f172a',
        width: 1.6,
        height: 44,
        displayValue: false,
        margin: 2,
        background: '#ffffff',
      });
    } catch {
      const sanitized = barcodeValue.replace(/[^\x20-\x7E]/g, '-');
      JsBarcode(svgRef.current, sanitized || 'MAT00000', {
        format: 'CODE128',
        lineColor: '#0f172a',
        width: 1.6,
        height: 44,
        displayValue: false,
        margin: 2,
        background: '#ffffff',
      });
    }
  }, [barcodeValue]);

  return (
    <div className="a4-label-cell">
      <div className="w-full text-[8px] font-bold uppercase tracking-wider text-[#1e3a5f] truncate">
        IEC PLANTA DE GAS MALVINAS
      </div>

      <div className="w-full flex flex-col items-center justify-center my-0.5 overflow-hidden">
        <svg ref={svgRef} className="max-w-full h-[46px]" />
        <div className="font-mono-tabular font-extrabold text-[15px] leading-tight tracking-wider text-slate-950 mt-0.5 truncate max-w-full">
          {barcodeValue}
        </div>
      </div>

      <div className="w-full space-y-0.5">
        <p className="text-[9.5px] leading-[1.22] font-medium text-slate-800 line-clamp-3 overflow-hidden break-words">
          {item.descripcion}
        </p>
        <div className="text-[9px] font-bold font-mono-tabular uppercase text-slate-700">
          UND: {item.und || 'UND'}
        </div>
      </div>
    </div>
  );
};

export const BarcodeA4PrintModal: React.FC<BarcodeA4PrintModalProps> = ({
  isOpen,
  items,
  onClose,
}) => {
  const pages = useMemo<MasterStockItem[][]>(() => {
    const chunks: MasterStockItem[][] = [];
    for (let i = 0; i < items.length; i += 12) {
      chunks.push(items.slice(i, i + 12));
    }
    return chunks;
  }, [items]);

  if (!isOpen || items.length === 0) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 a4-print-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="a4-print-modal-title"
    >
      <div className="bg-slate-200 border border-slate-400 rounded-md w-full max-w-[960px] max-h-[94vh] flex flex-col overflow-hidden shadow-xl a4-print-shell">
        {/* Top Modal Action Bar (hidden during print) */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-[#1e3a5f] text-white no-print">
          <div className="flex items-center gap-2.5">
            <ScanBarcode className="w-4 h-4 shrink-0" />
            <div>
              <h2 id="a4-print-modal-title" className="text-sm font-semibold">
                Vista Previa de Impresión A4 (12 rótulos por hoja)
              </h2>
              <p className="text-[11px] text-slate-200 font-mono-tabular">
                {items.length} etiqueta(s) seleccionada(s) · {pages.length} hoja(s) A4 (3 col x 4 filas)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir Hoja A4
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar vista previa A4"
              className="p-1.5 text-white/80 hover:text-white rounded transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable A4 Sheets Container */}
        <div className="flex-1 overflow-auto p-4 sm:p-6 space-y-6 a4-print-viewport">
          {pages.map((pageItems, pageIdx) => (
            <div
              key={pageIdx}
              className="mx-auto shadow-md border border-slate-300 a4-print-page"
            >
              <div className="a4-labels-grid">
                {pageItems.map((item) => (
                  <A4SingleLabel key={item.key} item={item} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
