import type {
  EstadoFisico,
  EstadoStock,
  IngresoAlmacen,
  MasterStockItem,
  MaterialIsometrico,
} from '../types/database';
import { compareByCodigoNatural, parseDispatchDateTime } from './formatters';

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

function compareIngresosChronologicalAsc(a: IngresoAlmacen, b: IngresoAlmacen): number {
  const pa = parseDispatchDateTime(a.fecha_ingreso);
  const pb = parseDispatchDateTime(b.fecha_ingreso);
  if (pa.ymd && pb.ymd && pa.ymd !== pb.ymd) {
    return pa.ymd.localeCompare(pb.ymd);
  }
  if (pa.ymd && pb.ymd && pa.hms && pb.hms && pa.hms !== pb.hms) {
    return pa.hms.localeCompare(pb.hms);
  }
  const ca = a.created_at ? Date.parse(a.created_at) : 0;
  const cb = b.created_at ? Date.parse(b.created_at) : 0;
  if (Number.isFinite(ca) && Number.isFinite(cb) && ca !== cb) {
    return ca - cb;
  }
  return (a.id || 0) - (b.id || 0);
}

function isPhysicalLocation(rawValue?: string): boolean {
  const clean = (rawValue ?? '').trim();
  return clean.length > 0 && clean.toUpperCase() !== 'DESPACHADO';
}

function resolveDisplayedUbicacion(
  stockActual: number,
  ubicacionFisica: string
): string {
  if (stockActual === 0) {
    return 'DESPACHADO';
  }
  return ubicacionFisica;
}

function parseVerifTimestamp(raw?: string): number {
  const parsed = parseDispatchDateTime(raw ?? '');
  if (!parsed.ymd) return 0;
  const hms = parsed.hms || '00:00:00';
  let tz = parsed.tz || '-05:00';
  if (/^[+-]\d{4}$/.test(tz)) {
    tz = `${tz.slice(0, 3)}:${tz.slice(3)}`;
  }
  const ms = Date.parse(`${parsed.ymd}T${hms}${tz}`);
  return Number.isFinite(ms) ? ms : 0;
}

function pickLatestVerifFecha(current: string, candidate: string): string {
  const cleanA = current.trim();
  const cleanB = candidate.trim();
  if (!cleanB) return cleanA;
  if (!cleanA) return cleanB;
  return parseVerifTimestamp(cleanB) >= parseVerifTimestamp(cleanA) ? cleanB : cleanA;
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

  // Sort ingresos oldest -> newest so the latest non-empty physical location always wins
  const chronologicalIngresos = [...ingresos].sort(compareIngresosChronologicalAsc);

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
          latestUbicacionFisica: string;
          latestUbicacionRef: IngresoAlmacen | null;
          isVerified: boolean;
          latestVerifFecha: string;
          totalIngresado: number;
        }
      >;
      uncoded: {
        descripcion: string;
        und: string;
        tags: string[];
        series: string[];
        latestUbicacionFisica: string;
        latestUbicacionRef: IngresoAlmacen | null;
        isVerified: boolean;
        latestVerifFecha: string;
        totalIngresado: number;
      } | null;
    }
  >();

  for (const ing of chronologicalIngresos) {
    const normDesc = normalizeMaterialText(ing.descripcion);
    const normCode = normalizeMaterialText(ing.codigo);
    const qty = Number(ing.cant) || 0;
    const rawUbi = (ing.ubicacion ?? '').trim();
    const hasPhysicalUbi = isPhysicalLocation(rawUbi);
    const rowVerified = ing.estado_fisico === 'VERIFICADO FÍSICAMENTE';
    const rowVerifFecha = (ing.fecha_verificacion_fisica ?? '').trim();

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
        if (hasPhysicalUbi) {
          existing.latestUbicacionFisica = rawUbi;
          existing.latestUbicacionRef = ing;
        }
        if (rowVerified) {
          existing.isVerified = true;
          existing.latestVerifFecha = pickLatestVerifFecha(
            existing.latestVerifFecha,
            rowVerifFecha
          );
        }
      } else {
        const tags: string[] = [];
        const series: string[] = [];
        appendUniqueMeta(tags, ing.tag);
        appendUniqueMeta(series, ing.serie);
        bucket.codedGroups.set(normCode, {
          codigo: ing.codigo.trim(),
          descripcion: ing.descripcion.trim() || ing.codigo.trim(),
          und: ing.und.trim(),
          tags,
          series,
          latestUbicacionFisica: hasPhysicalUbi ? rawUbi : '',
          latestUbicacionRef: hasPhysicalUbi ? ing : null,
          isVerified: rowVerified,
          latestVerifFecha: rowVerified ? rowVerifFecha : '',
          totalIngresado: roundQty(qty),
        });
      }
    } else {
      if (bucket.uncoded) {
        bucket.uncoded.totalIngresado = roundQty(bucket.uncoded.totalIngresado + qty);
        if (!bucket.uncoded.und && ing.und.trim()) bucket.uncoded.und = ing.und.trim();
        appendUniqueMeta(bucket.uncoded.tags, ing.tag);
        appendUniqueMeta(bucket.uncoded.series, ing.serie);
        if (hasPhysicalUbi) {
          bucket.uncoded.latestUbicacionFisica = rawUbi;
          bucket.uncoded.latestUbicacionRef = ing;
        }
        if (rowVerified) {
          bucket.uncoded.isVerified = true;
          bucket.uncoded.latestVerifFecha = pickLatestVerifFecha(
            bucket.uncoded.latestVerifFecha,
            rowVerifFecha
          );
        }
      } else {
        const tags: string[] = [];
        const series: string[] = [];
        appendUniqueMeta(tags, ing.tag);
        appendUniqueMeta(series, ing.serie);
        bucket.uncoded = {
          descripcion: ing.descripcion.trim(),
          und: ing.und.trim(),
          tags,
          series,
          latestUbicacionFisica: hasPhysicalUbi ? rawUbi : '',
          latestUbicacionRef: hasPhysicalUbi ? ing : null,
          isVerified: rowVerified,
          latestVerifFecha: rowVerified ? rowVerifFecha : '',
          totalIngresado: roundQty(qty),
        };
      }
    }
  }

  const pickLatestPhysicalLocation = (
    codedUbi: string,
    codedRef: IngresoAlmacen | null,
    uncodedUbi: string,
    uncodedRef: IngresoAlmacen | null
  ): string => {
    if (codedRef && uncodedRef) {
      return compareIngresosChronologicalAsc(codedRef, uncodedRef) >= 0
        ? codedUbi
        : uncodedUbi;
    }
    return uncodedUbi || codedUbi;
  };

  const toEstadoFisico = (verified: boolean): EstadoFisico =>
    verified ? 'VERIFICADO FÍSICAMENTE' : 'POR UBICAR';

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
      const ubicacionFisica = pickLatestPhysicalLocation(
        coded.latestUbicacionFisica,
        coded.latestUbicacionRef,
        bucket.uncoded.latestUbicacionFisica,
        bucket.uncoded.latestUbicacionRef
      );
      const mergedVerified = coded.isVerified || bucket.uncoded.isVerified;
      const mergedVerifFecha = mergedVerified
        ? pickLatestVerifFecha(coded.latestVerifFecha, bucket.uncoded.latestVerifFecha)
        : '';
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
        ubicacionFisica,
        ubicacion: resolveDisplayedUbicacion(stockActual, ubicacionFisica),
        estadoFisico: toEstadoFisico(mergedVerified),
        fechaVerificacionFisica: mergedVerifFecha,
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
          ubicacionFisica: coded.latestUbicacionFisica,
          ubicacion: resolveDisplayedUbicacion(
            stockActual,
            coded.latestUbicacionFisica
          ),
          estadoFisico: toEstadoFisico(coded.isVerified),
          fechaVerificacionFisica: coded.isVerified ? coded.latestVerifFecha : '',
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
        ubicacionFisica: bucket.uncoded.latestUbicacionFisica,
        ubicacion: resolveDisplayedUbicacion(
          stockActual,
          bucket.uncoded.latestUbicacionFisica
        ),
        estadoFisico: toEstadoFisico(bucket.uncoded.isVerified),
        fechaVerificacionFisica: bucket.uncoded.isVerified
          ? bucket.uncoded.latestVerifFecha
          : '',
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
