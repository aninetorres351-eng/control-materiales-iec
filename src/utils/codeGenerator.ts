import type { SupabaseClient } from '@supabase/supabase-js';
import type { IngresoAlmacen, NewIngresoInput, ProjectCode } from '../types/database';
import { normalizeMaterialText } from './stockCalculator';

const MAT_CODE_REGEX = /^MAT-?(\d+)$/i;

export function formatMatCode(sequenceNumber: number): string {
  return `MAT${String(sequenceNumber).padStart(5, '0')}`;
}

export function extractMatSequence(codigo: string | null | undefined): number {
  const match = (codigo ?? '').trim().match(MAT_CODE_REGEX);
  if (!match) return 0;
  const num = Number.parseInt(match[1], 10);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

/**
 * Computes code lookup maps and highest MAT-XXXXX sequence from an existing list of ingresos.
 */
export function buildIngresoCodeContext(
  existingIngresos: Array<Pick<IngresoAlmacen, 'codigo' | 'descripcion'>>
): {
  descToCode: Map<string, string>;
  maxSequence: number;
} {
  const descToCode = new Map<string, string>();
  let maxSequence = 0;

  for (const row of existingIngresos) {
    const code = (row.codigo ?? '').trim();
    const normDesc = normalizeMaterialText(row.descripcion);

    if (code) {
      const seq = extractMatSequence(code);
      if (seq > maxSequence) {
        maxSequence = seq;
      }
      if (normDesc && !descToCode.has(normDesc)) {
        descToCode.set(normDesc, code);
      }
    }
  }

  return { descToCode, maxSequence };
}

/**
 * Queries Supabase directly for all existing (codigo, descripcion) pairs in ingresos_almacen
 * to guarantee accurate MAX(MAT-XXXXX) + 1 sequencing and description traceability.
 */
export async function fetchDatabaseCodeContext(
  supabase: SupabaseClient,
  proyecto: ProjectCode
): Promise<{
  descToCode: Map<string, string>;
  maxSequence: number;
  error?: string;
}> {
  const allRows: Array<{ codigo: string; descripcion: string }> = [];
  const pageSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('ingresos_almacen')
      .select('codigo, descripcion')
      .eq('proyecto', proyecto)
      .range(from, from + pageSize - 1);

    if (error) {
      return {
        descToCode: new Map(),
        maxSequence: 0,
        error: error.message,
      };
    }

    const chunk = (data ?? []) as Array<{ codigo: string; descripcion: string }>;
    allRows.push(...chunk);

    if (chunk.length < pageSize) {
      break;
    }
    from += pageSize;
  }

  return buildIngresoCodeContext(allRows);
}

/**
 * Assigns unique sequential MAT-XXXXX codes to rows missing CODIGO,
 * reusing existing codes when an identical material description already has one.
 */
export function resolveSequentialCodesForBatch(
  rows: NewIngresoInput[],
  initialContext: {
    descToCode: Map<string, string>;
    maxSequence: number;
  }
): NewIngresoInput[] {
  const descToCode = new Map(initialContext.descToCode);
  let nextSeq = initialContext.maxSequence;

  // First pass: register any explicit codes already provided in this batch
  for (const row of rows) {
    const explicitCode = row.codigo.trim();
    const normDesc = normalizeMaterialText(row.descripcion);
    if (explicitCode) {
      const seq = extractMatSequence(explicitCode);
      if (seq > nextSeq) {
        nextSeq = seq;
      }
      if (normDesc && !descToCode.has(normDesc)) {
        descToCode.set(normDesc, explicitCode);
      }
    }
  }

  // Second pass: fill missing codes consistently
  return rows.map((row) => {
    const explicitCode = row.codigo.trim();
    if (explicitCode) {
      return { ...row, codigo: explicitCode };
    }

    const normDesc = normalizeMaterialText(row.descripcion);
    if (normDesc && descToCode.has(normDesc)) {
      return {
        ...row,
        codigo: descToCode.get(normDesc)!,
      };
    }

    nextSeq += 1;
    const generated = formatMatCode(nextSeq);
    if (normDesc) {
      descToCode.set(normDesc, generated);
    }

    return {
      ...row,
      codigo: generated,
    };
  });
}
