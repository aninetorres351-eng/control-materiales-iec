import React, { useEffect, useState } from 'react';
import { Printer, ScanBarcode, X } from 'lucide-react';
import type { MasterStockItem } from '../types/database';
import {
  formatWarehouseLabelQty,
  WarehouseLabel75x43,
} from './WarehouseLabel75x43';

interface BarcodeA4PrintModalProps {
  isOpen: boolean;
  items: MasterStockItem[];
  projectLabel?: string;
  onClose: () => void;
}

export const BarcodeA4PrintModal: React.FC<BarcodeA4PrintModalProps> = ({
  isOpen,
  items,
  projectLabel = 'PROYECTO IEC',
  onClose,
}) => {
  const [qtyByKey, setQtyByKey] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    const next: Record<string, string> = {};
    for (const item of items) {
      next[item.key] = formatWarehouseLabelQty(item.stockActual);
    }
    setQtyByKey(next);
  }, [isOpen, items]);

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
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-[#0f2942] text-white no-print">
          <div className="flex items-center gap-2.5">
            <ScanBarcode className="w-4 h-4 shrink-0 text-cyan-300" />
            <div>
              <h2 id="a4-print-modal-title" className="text-sm font-semibold">
                Vista Previa de Impresión A4 (Etiquetas 75mm × 43mm)
              </h2>
              <p className="text-[11px] text-cyan-100/90 font-mono-tabular">
                {items.length} etiqueta(s) seleccionada(s) · 10 etiquetas por hoja A4 (2 col × 5 filas)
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
              Imprimir Etiquetas (75×43mm)
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar vista previa de etiquetas"
              className="p-1.5 text-white/80 hover:text-white rounded transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Preview Grid on screen; exact 75mm x 43mm 1-per-page during print */}
        <div className="flex-1 overflow-auto p-4 sm:p-6 a4-print-viewport">
          <div className="labels-75x43-grid">
            {items.map((item) => {
              const codigoItem =
                (item.codigo || '').trim() ||
                item.descripcion.slice(0, 20).trim() ||
                'MAT00000';
              const qtyValue =
                qtyByKey[item.key] ?? formatWarehouseLabelQty(item.stockActual);

              return (
                <div key={item.key} className="label-75x43-item-wrapper">
                  <div className="flex items-center justify-between gap-2 mb-1.5 px-1 no-print">
                    <span className="text-[11px] font-mono-tabular font-bold text-slate-700 truncate">
                      {codigoItem}
                    </span>
                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                      Cant.:
                      <input
                        type="text"
                        inputMode="decimal"
                        value={qtyValue}
                        onChange={(e) =>
                          setQtyByKey((prev) => ({
                            ...prev,
                            [item.key]: e.target.value,
                          }))
                        }
                        className="w-20 h-6 px-1.5 text-right font-mono-tabular text-[11px] font-bold bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-cyan-600"
                      />
                    </label>
                  </div>

                  <div className="label-75x43-page">
                    <WarehouseLabel75x43
                      cantidad={qtyValue}
                      unidad={item.und || 'UND'}
                      codigoItem={codigoItem}
                      descripcion={item.descripcion}
                      projectLabel={projectLabel}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
