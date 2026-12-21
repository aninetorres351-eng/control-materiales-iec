import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getProjectMeta,
  type IngresoAlmacen,
  type NewIngresoInput,
  type ProjectCode,
} from '../types/database';
import { normalizeMaterialText } from './stockCalculator';

export function getProjectCodePrefix(proyecto: ProjectCode = 'IEC'): string {
  return getProjectMeta(proyecto).codePrefix;
}

function buildPrefixRegex(prefix: string): RegExp {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped}-?(\\d+)$`, 'i');
}

export function formatMatCode(
  sequenceNumber: number,
  proyecto: ProjectCode = 'IEC'
): string {
  const prefix = getProjectCodePrefix(proyecto);
  return `${prefix}${String(sequenceNumber).padStart(5, '0')}`;
}

export function extractMatSequence(
  codigo: string | null | undefined,
  proyecto: ProjectCode = 'IEC'
): number {
  const prefix = getProjectCodePrefix(proyecto);
  const regex = buildPrefixRegex(prefix);
  const match = (codigo ?? '').trim().match(regex);
  if (!match) return 0;
  const num = Number.parseInt(match[1], 10);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

/**
 * Computes code lookup maps and highest <PREFIX>-XXXXX sequence from an existing list of ingresos
 * belonging to the given project. Existing codes are preserved untouched.
 */
export function buildIngresoCodeContext(
  existingIngresos: Array<Pick<IngresoAlmacen, 'codigo' | 'descripcion'>>,
  proyecto: ProjectCode = 'IEC'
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
      const seq = extractMatSequence(code, proyecto);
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
 * scoped to the active project to guarantee accurate per-project sequencing (ELE/MAT/FG).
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

  return buildIngresoCodeContext(allRows, proyecto);
}

/**
 * Assigns unique sequential <PREFIX>XXXXX codes (ELE/MAT/FG) to rows missing CODIGO,
 * reusing existing codes when an identical material description already exists in the active project.
 */
export function resolveSequentialCodesForBatch(
  rows: NewIngresoInput[],
  initialContext: {
    descToCode: Map<string, string>;
    maxSequence: number;
  },
  proyecto: ProjectCode = 'IEC'
): NewIngresoInput[] {
  const descToCode = new Map(initialContext.descToCode);
  let nextSeq = initialContext.maxSequence;

  // First pass: register any explicit codes already provided in this batch
  for (const row of rows) {
    const explicitCode = row.codigo.trim();
    const normDesc = normalizeMaterialText(row.descripcion);
    if (explicitCode) {
      const seq = extractMatSequence(explicitCode, proyecto);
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
    const generated = formatMatCode(nextSeq, proyecto);
    if (normDesc) {
      descToCode.set(normDesc, generated);
    }

    return {
      ...row,
      codigo: generated,
    };
  });
}
