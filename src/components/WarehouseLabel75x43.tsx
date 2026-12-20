import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

export interface WarehouseLabel75x43Props {
  cantidad: number | string;
  unidad: string;
  codigoItem: string;
  descripcion: string;
  projectLabel?: string;
  className?: string;
}

export function formatWarehouseLabelQty(val: number | string): string {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val.toFixed(2);
  }
  const trimmed = String(val ?? '').trim();
  if (!trimmed) return '0.00';
  const normalized = trimmed.replace(',', '.');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed.toFixed(2) : trimmed;
}

export const WarehouseLabel75x43: React.FC<WarehouseLabel75x43Props> = ({
  cantidad,
  unidad,
  codigoItem,
  descripcion,
  projectLabel = 'PROYECTO IEC',
  className = '',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const cleanCode = (codigoItem || '').trim() || 'MAT00000';
  const formattedQty = formatWarehouseLabelQty(cantidad);
  const formattedUnit = (unidad || 'UND').trim().toUpperCase();

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const renderOptions = {
      format: 'CODE128' as const,
      lineColor: '#000000',
      width: 1.7,
      height: 36,
      displayValue: false,
      margin: 0,
      background: '#ffffff',
    };

    try {
      JsBarcode(svgEl, cleanCode, renderOptions);
    } catch {
      const sanitized = cleanCode.replace(/[^\x20-\x7E]/g, '-').trim() || 'MAT00000';
      JsBarcode(svgEl, sanitized, renderOptions);
    }
  }, [cleanCode]);

  return (
    <div className={`warehouse-label-75x43 ${className}`.trim()}>
      {/* 1. Encabezado: Logo Sepcon a la izquierda + "PROYECTO IEC" centrado a la derecha */}
      <div className="warehouse-label-header">
        <div className="warehouse-label-logo-box">
          <img
            src="/sepcon-logo.png"
            alt="Sepcon"
            className="warehouse-label-logo"
          />
        </div>
        <div className="warehouse-label-project">{projectLabel}</div>
      </div>

      {/* 2. Fila de cantidad y unidad (izquierda / centro-izquierda, derecha vacía) */}
      <div className="warehouse-label-meta">
        <span className="warehouse-label-qty">{formattedQty}</span>
        <span className="warehouse-label-unit">{formattedUnit}</span>
        <span aria-hidden="true" />
      </div>

      {/* 3. Código principal centrado, grande y en negrita (serif) */}
      <div className="warehouse-label-code">{cleanCode}</div>

      {/* 4. Descripción centrada en hasta 2 líneas (sans-serif) */}
      <div className="warehouse-label-desc">{descripcion || '—'}</div>

      {/* 5. Pie de etiqueta: Código de barras Code 128 centrado sin texto debajo */}
      <div className="warehouse-label-barcode-wrap">
        <svg
          ref={svgRef}
          role="img"
          aria-label={`Código de barras ${cleanCode}`}
          className="warehouse-label-barcode-svg"
        />
      </div>
    </div>
  );
};
