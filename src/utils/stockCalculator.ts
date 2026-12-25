import type {
  EstadoStock,
  IngresoAlmacen,
  MasterStockItem,
  MaterialIsometrico,
} from '../types/database';
import { compareByCodigoNatural } from './formatters';

export function normalizeMaterialText(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
}

export function roundQty(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 1000) / 1000;
}

export function computeEstadoStock(
  totalIngresado: number,
  totalSalidas: number,
  stockActual: number
): EstadoStock {
  if (stockActual <= 0) {
    return 'SIN STOCK';
  }
  if (totalSalidas > 0 && stockActual <= totalIngresado * 0.2) {
    return 'STOCK BAJO';
  }
  return 'CON STOCK';
}

export function calculateMasterStock(
  ingresos: IngresoAlmacen[],
  salidas: MaterialIsometrico[]
): {
  items: MasterStockItem[];
  stockByDesc: Map<string, MasterStockItem>;
} {
  // 1. Sum withdrawals per normalized description where estado === 'RETIRADO' OR cant_ret > 0
  const salidasByDesc = new Map<string, number>();
  for (const row of salidas) {
    const qty = Number(row.cant_ret) || 0;
    if (row.estado === 'RETIRADO' || qty > 0) {
      const descKey = normalizeMaterialText(row.descripcion);
      if (!descKey) continue;
      salidasByDesc.set(descKey, roundQty((salidasByDesc.get(descKey) ?? 0) + qty));
    }
  }

  const appendUniqueMeta = (list: string[], rawValue?: string) => {
    const clean = (rawValue ?? '').trim();
    if (!clean) return;
    if (!list.some((existing) => existing.toUpperCase() === clean.toUpperCase())) {
      list.push(clean);
    }
  };

  // 2. Group ingresos uniquely by normalized Description (and Codigo if distinct non-empty codes exist)
  const descBuckets = new Map<
    string,
    {
      codedGroups: Map<
        string,
        {
          codigo: string;
          descripcion: string;
          und: string;
          tags: string[];
          series: string[];
          ubicaciones: string[];
          totalIngresado: number;
        }
      >;
      uncoded: {
        descripcion: string;
        und: string;
        tags: string[];
        series: string[];
        ubicaciones: string[];
        totalIngresado: number;
      } | null;
    }
  >();

  for (const ing of ingresos) {
    const normDesc = normalizeMaterialText(ing.descripcion);
    const normCode = normalizeMaterialText(ing.codigo);
    const qty = Number(ing.cant) || 0;

    if (!normDesc && !normCode) continue;
    const bucketKey = normDesc || `__CODE__:${normCode}`;

    let bucket = descBuckets.get(bucketKey);
    if (!bucket) {
      bucket = { codedGroups: new Map(), uncoded: null };
      descBuckets.set(bucketKey, bucket);
    }

    if (normCode) {
      const existing = bucket.codedGroups.get(normCode);
      if (existing) {
        existing.totalIngresado = roundQty(existing.totalIngresado + qty);
        if (!existing.und && ing.und.trim()) existing.und = ing.und.trim();
        appendUniqueMeta(existing.tags, ing.tag);
        appendUniqueMeta(existing.series, ing.serie);
        appendUniqueMeta(existing.ubicaciones, ing.ubicacion);
      } else {
        const tags: string[] = [];
        const series: string[] = [];
        const ubicaciones: string[] = [];
        appendUniqueMeta(tags, ing.tag);
        appendUniqueMeta(series, ing.serie);
        appendUniqueMeta(ubicaciones, ing.ubicacion);
        bucket.codedGroups.set(normCode, {
          codigo: ing.codigo.trim(),
          descripcion: ing.descripcion.trim() || ing.codigo.trim(),
          und: ing.und.trim(),
          tags,
          series,
          ubicaciones,
          totalIngresado: roundQty(qty),
        });
      }
    } else {
      if (bucket.uncoded) {
        bucket.uncoded.totalIngresado = roundQty(bucket.uncoded.totalIngresado + qty);
        if (!bucket.uncoded.und && ing.und.trim()) bucket.uncoded.und = ing.und.trim();
        appendUniqueMeta(bucket.uncoded.tags, ing.tag);
        appendUniqueMeta(bucket.uncoded.series, ing.serie);
        appendUniqueMeta(bucket.uncoded.ubicaciones, ing.ubicacion);
      } else {
        const tags: string[] = [];
        const series: string[] = [];
        const ubicaciones: string[] = [];
        appendUniqueMeta(tags, ing.tag);
        appendUniqueMeta(series, ing.serie);
        appendUniqueMeta(ubicaciones, ing.ubicacion);
        bucket.uncoded = {
          descripcion: ing.descripcion.trim(),
          und: ing.und.trim(),
          tags,
          series,
          ubicaciones,
          totalIngresado: roundQty(qty),
        };
      }
    }
  }

  const items: MasterStockItem[] = [];
  const stockByDesc = new Map<string, MasterStockItem>();

  for (const [bucketKey, bucket] of descBuckets.entries()) {
    const codedEntries = Array.from(bucket.codedGroups.entries());

    // If there is exactly 1 coded group and also uncoded entries with the same description, merge them
    if (codedEntries.length === 1 && bucket.uncoded) {
      const [codeKey, coded] = codedEntries[0];
      const mergedIngresado = roundQty(
        coded.totalIngresado + bucket.uncoded.totalIngresado
      );
      const und = coded.und || bucket.uncoded.und;
      const mergedTags = [...coded.tags];
      bucket.uncoded.tags.forEach((t) => appendUniqueMeta(mergedTags, t));
      const mergedSeries = [...coded.series];
      bucket.uncoded.series.forEach((s) => appendUniqueMeta(mergedSeries, s));
      const mergedUbicaciones = [...coded.ubicaciones];
      bucket.uncoded.ubicaciones.forEach((u) => appendUniqueMeta(mergedUbicaciones, u));
      const totalSalidas = salidasByDesc.get(bucketKey) ?? 0;
      const stockActual = roundQty(mergedIngresado - totalSalidas);

      const item: MasterStockItem = {
        key: `${codeKey}::${bucketKey}`,
        normalizedDesc: bucketKey,
        codigo: coded.codigo,
        descripcion: coded.descripcion,
        und,
        tag: mergedTags.join(', '),
        serie: mergedSeries.join(', '),
        ubicacion: mergedUbicaciones.join(', '),
        totalIngresado: mergedIngresado,
        totalSalidas,
        stockActual,
        estadoStock: computeEstadoStock(mergedIngresado, totalSalidas, stockActual),
      };
      items.push(item);
      stockByDesc.set(bucketKey, item);
      continue;
    }

    if (codedEntries.length > 0) {
      const totalSalidasForDesc = salidasByDesc.get(bucketKey) ?? 0;
      codedEntries.forEach(([codeKey, coded], idx) => {
        // Assign matching withdrawals once to avoid double-counting when same description appears under multiple codes
        const assignedSalidas = idx === 0 ? totalSalidasForDesc : 0;
        const stockActual = roundQty(coded.totalIngresado - assignedSalidas);
        const item: MasterStockItem = {
          key: `${codeKey}::${bucketKey}`,
          normalizedDesc: bucketKey,
          codigo: coded.codigo,
          descripcion: coded.descripcion,
          und: coded.und,
          tag: coded.tags.join(', '),
          serie: coded.series.join(', '),
          ubicacion: coded.ubicaciones.join(', '),
          totalIngresado: coded.totalIngresado,
          totalSalidas: assignedSalidas,
          stockActual,
          estadoStock: computeEstadoStock(
            coded.totalIngresado,
            assignedSalidas,
            stockActual
          ),
        };
        items.push(item);
        if (!stockByDesc.has(bucketKey)) {
          stockByDesc.set(bucketKey, item);
        }
      });
    }

    if (bucket.uncoded) {
      const totalSalidas =
        codedEntries.length === 0 ? salidasByDesc.get(bucketKey) ?? 0 : 0;
      const stockActual = roundQty(bucket.uncoded.totalIngresado - totalSalidas);
      const item: MasterStockItem = {
        key: `NOCODE::${bucketKey}`,
        normalizedDesc: bucketKey,
        codigo: '',
        descripcion: bucket.uncoded.descripcion,
        und: bucket.uncoded.und,
        tag: bucket.uncoded.tags.join(', '),
        serie: bucket.uncoded.series.join(', '),
        ubicacion: bucket.uncoded.ubicaciones.join(', '),
        totalIngresado: bucket.uncoded.totalIngresado,
        totalSalidas,
        stockActual,
        estadoStock: computeEstadoStock(
          bucket.uncoded.totalIngresado,
          totalSalidas,
          stockActual
        ),
      };
      items.push(item);
      if (!stockByDesc.has(bucketKey)) {
        stockByDesc.set(bucketKey, item);
      }
    }
  }

  items.sort((a, b) => {
    const cmp = compareByCodigoNatural(a.codigo, b.codigo, 'asc');
    if (cmp !== 0) return cmp;
    return a.descripcion.localeCompare(b.descripcion);
  });
  return { items, stockByDesc };
}
