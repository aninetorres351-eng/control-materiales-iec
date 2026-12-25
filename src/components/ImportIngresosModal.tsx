import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../lib/supabaseClient';
import {
  getProjectMeta,
  projectSupportsTagSerie,
  type AuthSessionProfile,
  type IngresoAlmacen,
  type NewIngresoInput,
  type ProjectCode,
} from '../types/database';
import {
  isSchemaMissingError,
  recordAuditEvents,
  resolveUserDisplayName,
} from '../utils/auditLogger';
import {
  buildIngresoCodeContext,
  fetchDatabaseCodeContext,
  formatMatCode,
  resolveSequentialCodesForBatch,
} from '../utils/codeGenerator';
import {
  downloadExcelTemplate,
  normalizeHeaderKey,
  parseExcelTsv,
  parseSpreadsheetFile,
} from '../utils/excelParser';
import {
  compareByCodigoNatural,
  formatFechaCorta,
  formatQuantity,
  getPeruCurrentHms,
  parseNumericInput,
  type CodigoSortDirection,
} from '../utils/formatters';

interface ImportIngresosModalProps {
  isOpen: boolean;
  activeProject: ProjectCode;
  existingIngresos: IngresoAlmacen[];
  currentUser: AuthSessionProfile | null;
  onClose: () => void;
  onImported: () => Promise<void>;
}

interface PreviewIngresoItem {
  row: NewIngresoInput;
  autoAssigned: boolean;
}

interface IngresoColumnMap {
  codigo: number;
  descripcion: number;
  und: number;
  cant: number;
  tag: number;
  serie: number;
  ubicacion: number;
  fecha: number;
  doc: number;
}

function looksLikeDateCell(value: string): boolean {
  const v = value.trim();
  return /^\d{1,2}\/\d{1,2}\/\d{2,4}/.test(v) || /^\d{4}-\d{2}-\d{2}/.test(v);
}

function detectIngresoHeaderMap(row: string[]): IngresoColumnMap | null {
  const keys = row.map((cell) => normalizeHeaderKey(cell));
  const hasDesc = keys.some((k) => k.includes('descrip'));
  const hasCode = keys.some((k) => k.includes('codigo') || k === 'code');
  const hasCant = keys.some((k) => k.includes('cant') || k === 'qty');
  const hasTag = keys.some((k) => k === 'tag');
  const hasSerie = keys.some((k) => k.includes('serie') || k === 'sn');
  const hasUbicacion = keys.some(
    (k) =>
      k.includes('ubic') ||
      k === 'location' ||
      k === 'loc' ||
      k.includes('estante') ||
      k.includes('rack') ||
      k.includes('anaquel')
  );

  if (!hasDesc && !hasCode && !hasCant && !hasTag && !hasSerie && !hasUbicacion) {
    return null;
  }

  const findCol = (matcher: (k: string) => boolean) => keys.findIndex(matcher);

  return {
    codigo: findCol((k) => k.includes('codigo') || k === 'code'),
    descripcion: findCol((k) => k.includes('descrip')),
    und: findCol((k) => k === 'und' || k.includes('unidad') || k === 'um'),
    cant: findCol((k) => k.includes('cant') || k === 'qty'),
    tag: findCol((k) => k === 'tag'),
    serie: findCol((k) => k.includes('serie') || k === 'serial' || k === 'sn'),
    ubicacion: findCol(
      (k) =>
        k.includes('ubic') ||
        k === 'location' ||
        k === 'loc' ||
        k.includes('estante') ||
        k.includes('rack') ||
        k.includes('anaquel')
    ),
    fecha: findCol((k) => k.includes('fecha')),
    doc: findCol(
      (k) =>
        k.includes('documento') ||
        k.includes('guia') ||
        k === 'doc' ||
        k === 'remision'
    ),
  };
}

export const ImportIngresosModal: React.FC<ImportIngresosModalProps> = ({
  isOpen,
  activeProject,
  existingIngresos,
  currentUser,
  onClose,
  onImported,
}) => {
  const projectMeta = getProjectMeta(activeProject);
  const showTagSerie = projectSupportsTagSerie(activeProject);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [rawText, setRawText] = useState('');
  const [uploadedRows, setUploadedRows] = useState<string[][] | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [readingFile, setReadingFile] = useState(false);

  const [defaultFecha, setDefaultFecha] = useState('');
  const [defaultDocumento, setDefaultDocumento] = useState('');
  const [skipFirstRow, setSkipFirstRow] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dbCodeContext, setDbCodeContext] = useState<{
    descToCode: Map<string, string>;
    maxSequence: number;
  } | null>(null);
  const [loadingContext, setLoadingContext] = useState(false);
  const [previewSortDir, setPreviewSortDir] = useState<CodigoSortDirection>('asc');

  useEffect(() => {
    if (!isOpen) return;

    const now = new Date();
    setRawText('');
    setUploadedRows(null);
    setUploadedFileName(null);
    setReadingFile(false);
    setDefaultFecha(`${formatFechaCorta(now)} ${getPeruCurrentHms(now)}`);
    setDefaultDocumento('');
    setSkipFirstRow(false);
    setProgressText(null);
    setErrorMsg(null);
    setDbCodeContext(null);

    const supabase = getSupabaseClient();
    if (!supabase) return;

    let active = true;
    setLoadingContext(true);
    void fetchDatabaseCodeContext(supabase, activeProject).then((ctx) => {
      if (!active) return;
      setLoadingContext(false);
      if (!ctx.error) {
        setDbCodeContext({
          descToCode: ctx.descToCode,
          maxSequence: ctx.maxSequence,
        });
      }
    });

    return () => {
      active = false;
    };
  }, [isOpen, activeProject]);

  const rawParsedIngresos = useMemo<NewIngresoInput[]>(() => {
    const sourceRows =
      uploadedRows !== null
        ? uploadedRows
        : rawText.trim()
          ? parseExcelTsv(rawText)
          : [];

    if (sourceRows.length === 0) return [];

    const firstHeaderMap = detectIngresoHeaderMap(sourceRows[0]);
    const hasHeader = skipFirstRow || firstHeaderMap !== null;
    const startIdx = hasHeader ? 1 : 0;

    const getCell = (cols: string[], idx: number) =>
      idx >= 0 && idx < cols.length ? (cols[idx] ?? '').trim() : '';

    const items: NewIngresoInput[] = [];
    for (let i = startIdx; i < sourceRows.length; i += 1) {
      const cols = sourceRows[i];
      if (cols.length < 2) continue;

      let codigo = '';
      let descripcion = '';
      let und = '';
      let cantRaw = '0';
      let tag = '';
      let serie = '';
      let ubicacion = '';
      let fechaCol = '';
      let docCol = '';

      if (firstHeaderMap) {
        codigo = getCell(cols, firstHeaderMap.codigo);
        descripcion = getCell(cols, firstHeaderMap.descripcion);
        und = getCell(cols, firstHeaderMap.und);
        cantRaw = getCell(cols, firstHeaderMap.cant) || '0';
        if (showTagSerie) {
          tag = getCell(cols, firstHeaderMap.tag);
          serie = getCell(cols, firstHeaderMap.serie);
        }
        ubicacion = getCell(cols, firstHeaderMap.ubicacion);
        fechaCol = getCell(cols, firstHeaderMap.fecha);
        docCol = getCell(cols, firstHeaderMap.doc);
      } else if (showTagSerie) {
        const col6 = (cols[6] ?? '').trim();
        const col7 = (cols[7] ?? '').trim();
        const col8 = (cols[8] ?? '').trim();
        [codigo = '', descripcion = '', und = '', cantRaw = '0', tag = '', serie = ''] =
          cols;
        if (col6 && looksLikeDateCell(col6)) {
          ubicacion = '';
          fechaCol = col6;
          docCol = col7;
        } else {
          ubicacion = col6;
          fechaCol = col7;
          docCol = col8;
        }
      } else {
        const col4 = (cols[4] ?? '').trim();
        const col5 = (cols[5] ?? '').trim();
        const col6 = (cols[6] ?? '').trim();
        [codigo = '', descripcion = '', und = '', cantRaw = '0'] = cols;
        if (col4 && looksLikeDateCell(col4)) {
          ubicacion = '';
          fechaCol = col4;
          docCol = col5;
        } else {
          ubicacion = col4;
          fechaCol = col5;
          docCol = col6;
        }
      }

      if (!descripcion && !codigo) continue;

      items.push({
        proyecto: activeProject,
        codigo: codigo.trim(),
        descripcion: descripcion.trim(),
        und: und.trim(),
        cant: parseNumericInput(cantRaw),
        ...(showTagSerie
          ? {
              tag: tag.trim(),
              serie: serie.trim(),
            }
          : {}),
        ubicacion: ubicacion.trim(),
        fecha_ingreso: fechaCol.trim() || defaultFecha.trim(),
        documento_guia: docCol.trim() || defaultDocumento.trim(),
        usuario_registro: resolveUserDisplayName(currentUser),
        tipo_movimiento: 'INGRESO DESDE EXCEL',
      });
    }
    return items;
  }, [
    uploadedRows,
    rawText,
    skipFirstRow,
    defaultFecha,
    defaultDocumento,
    currentUser,
    activeProject,
    showTagSerie,
  ]);

  const activeCodeContext = useMemo(
    () => dbCodeContext ?? buildIngresoCodeContext(existingIngresos, activeProject),
    [dbCodeContext, existingIngresos, activeProject]
  );

  const previewIngresos = useMemo<PreviewIngresoItem[]>(() => {
    if (rawParsedIngresos.length === 0) return [];
    const resolved = resolveSequentialCodesForBatch(
      rawParsedIngresos,
      activeCodeContext,
      activeProject
    );
    return resolved
      .map((row, idx) => ({
        row,
        autoAssigned: rawParsedIngresos[idx].codigo.trim().length === 0,
      }))
      .sort((a, b) =>
        compareByCodigoNatural(a.row.codigo, b.row.codigo, previewSortDir)
      );
  }, [rawParsedIngresos, activeCodeContext, activeProject, previewSortDir]);

  if (!isOpen) return null;

  const handleDownloadTemplate = () => {
    if (showTagSerie) {
      downloadExcelTemplate({
        sheetName: 'Ingresos',
        headers: [
          'CODIGO',
          'Descripción',
          'Und',
          'Cantidad',
          'Tag',
          'Serie',
          'Ubicación',
          'Fecha de Ingreso',
          'Documento / Guía',
        ],
        colWidths: [16, 44, 10, 12, 18, 20, 22, 18, 22],
        filename: `Plantilla_Ingresos_${projectMeta.fileSlug}.xlsx`,
      });
    } else {
      downloadExcelTemplate({
        sheetName: 'Ingresos',
        headers: [
          'CODIGO',
          'Descripción',
          'Und',
          'Cantidad',
          'Ubicación',
          'Fecha de Ingreso',
          'Documento / Guía',
        ],
        colWidths: [16, 44, 10, 12, 22, 18, 22],
        filename: `Plantilla_Ingresos_${projectMeta.fileSlug}.xlsx`,
      });
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setReadingFile(true);
    setErrorMsg(null);
    try {
      const parsed = await parseSpreadsheetFile(file);
      if (parsed.length === 0) {
        setErrorMsg('El archivo seleccionado está vacío.');
        setUploadedRows(null);
        setUploadedFileName(null);
      } else {
        setUploadedRows(parsed);
        setUploadedFileName(file.name);
        setRawText('');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `No se pudo leer el archivo: ${err.message}`
          : 'No se pudo leer el archivo Excel o CSV.'
      );
      setUploadedRows(null);
      setUploadedFileName(null);
    } finally {
      setReadingFile(false);
    }
  };

  const handleImport = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setErrorMsg('Configura la conexión a Supabase antes de realizar el ingreso.');
      return;
    }
    if (rawParsedIngresos.length === 0) {
      setErrorMsg(
        showTagSerie
          ? 'No se detectaron filas válidas. Sube un archivo .xlsx/.csv o pega columnas: CODIGO, Descripción, Und, Cantidad, Tag, Serie.'
          : 'No se detectaron filas válidas. Sube un archivo .xlsx/.csv o pega columnas: CODIGO, Descripción, Und, Cant.'
      );
      return;
    }

    setImporting(true);
    setErrorMsg(null);
    setProgressText('Consultando correlativo más alto en Supabase...');

    const latestContext = await fetchDatabaseCodeContext(supabase, activeProject);
    if (latestContext.error) {
      setImporting(false);
      setProgressText(null);
      setErrorMsg(`Error al consultar códigos existentes: ${latestContext.error}`);
      return;
    }

    const userDisplay = resolveUserDisplayName(currentUser);
    const resolvedBatch = resolveSequentialCodesForBatch(
      rawParsedIngresos,
      latestContext,
      activeProject
    ).map((row) => ({
      ...row,
      proyecto: activeProject,
      usuario_registro: userDisplay,
      tipo_movimiento: 'INGRESO DESDE EXCEL',
    }));

    const batchSize = 250;
    const totalBatches = Math.ceil(resolvedBatch.length / batchSize);
    let stripTraceCols = false;

    for (let i = 0; i < resolvedBatch.length; i += batchSize) {
      const batchIndex = Math.floor(i / batchSize) + 1;
      setProgressText(`Guardando lote ${batchIndex} de ${totalBatches}...`);

      const chunk = resolvedBatch.slice(i, i + batchSize);
      const payloadChunk = stripTraceCols
        ? chunk.map(({ usuario_registro: _u, tipo_movimiento: _t, ...rest }) => rest)
        : chunk;

      let { error } = await supabase.from('ingresos_almacen').insert(payloadChunk);
      if (error && !stripTraceCols && isSchemaMissingError(error)) {
        const msg = (error.message ?? '').toLowerCase();
        if (
          !msg.includes('proyecto') &&
          !msg.includes('tag') &&
          !msg.includes('serie') &&
          !msg.includes('ubicacion')
        ) {
          stripTraceCols = true;
          const fallbackChunk = chunk.map(
            ({ usuario_registro: _u, tipo_movimiento: _t, ...rest }) => rest
          );
          const retry = await supabase.from('ingresos_almacen').insert(fallbackChunk);
          error = retry.error;
        }
      }

      if (error) {
        setImporting(false);
        setProgressText(null);
        setErrorMsg(`Error al insertar ingresos en Supabase: ${error.message}`);
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    if (currentUser) {
      const auditEntries = resolvedBatch.map((row) => ({
        tipo_movimiento: 'INGRESO DESDE EXCEL',
        detalle: `Ingreso masivo (${projectMeta.label}): [${row.codigo || 'S/C'}] ${row.descripcion} · Cant: ${formatQuantity(
          row.cant
        )} ${row.und}${row.tag ? ` · Tag: ${row.tag}` : ''}${
          row.serie ? ` · Serie: ${row.serie}` : ''
        }${row.ubicacion ? ` · Ubicación: ${row.ubicacion}` : ''}${
          row.documento_guia ? ` · Guía: ${row.documento_guia}` : ''
        }`,
      }));
      await recordAuditEvents(supabase, currentUser, activeProject, auditEntries);
    }

    setProgressText(null);
    setImporting(false);
    await onImported();
    onClose();
  };

  const sampleCode1 = formatMatCode(1, activeProject);
  const sampleCode2 = formatMatCode(2, activeProject);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-ingresos-title"
    >
      <div className="bg-white border border-slate-300 rounded-md w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden shadow-lg">
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#1e3a5f] text-white">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <h2 id="import-ingresos-title" className="text-base font-semibold">
              Ingreso desde Excel — {projectMeta.label}
            </h2>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            aria-label="Cerrar ingreso de materiales"
            className="p-1 text-white/80 hover:text-white rounded transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-xs text-slate-700">
              <strong className="text-slate-900">Ingreso desde archivo:</strong>{' '}
              descarga la plantilla limpia para <strong>{projectMeta.label}</strong> o sube tu archivo <code className="font-mono-tabular">.xlsx</code> / <code className="font-mono-tabular">.csv</code>.
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={importing}
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1e3a5f] bg-white hover:bg-slate-100 border border-[#1e3a5f]/35 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                Descargar Plantilla Excel (.xlsx)
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => {
                  void handleFileChange(e);
                }}
                className="hidden"
              />
              <button
                type="button"
                disabled={importing || readingFile}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {readingFile ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                Subir Archivo Excel (.xlsx / .csv)
              </button>
            </div>
          </div>

          {uploadedFileName && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 bg-emerald-50 border border-emerald-300 rounded-md text-xs text-emerald-950">
              <span>
                Archivo cargado: <strong className="font-mono-tabular">{uploadedFileName}</strong> ({previewIngresos.length} fila(s) válidas detectadas)
              </span>
              <button
                type="button"
                onClick={() => {
                  setUploadedRows(null);
                  setUploadedFileName(null);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100 border border-emerald-300 rounded cursor-pointer"
              >
                <X className="w-3 h-3" />
                Quitar archivo
              </button>
            </div>
          )}

          <div className="text-xs text-slate-600 space-y-1.5">
            <p>
              O pega directamente desde tu hoja de cálculo (soporta celdas multilínea). Si la columna{' '}
              <strong className="text-slate-900">CODIGO</strong> viene vacía, se generará
              automáticamente un código correlativo único{' '}
              <span className="font-mono-tabular font-semibold text-[#1e3a5f]">
                {sampleCode1}
              </span>{' '}
              o se reutilizará el código existente si la Descripción ya está registrada en{' '}
              <strong>{projectMeta.label}</strong>:
            </p>
            <div className="px-3 py-2 bg-slate-100 border border-slate-200 rounded font-mono-tabular text-[11px] text-slate-800 overflow-x-auto whitespace-nowrap">
              {showTagSerie
                ? 'CODIGO (opcional) | Descripción | Und | Cantidad | Tag | Serie | [Ubicación] | [Fecha de Ingreso] | [Documento / Guía]'
                : 'CODIGO (opcional) | Descripción | Und | Cant. | [Ubicación] | [Fecha de Ingreso] | [Documento / Guía]'}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="ing-default-fecha"
                className="block text-[11px] font-semibold text-slate-700 mb-1"
              >
                Fecha de Ingreso por defecto (si no viene en Excel)
              </label>
              <input
                id="ing-default-fecha"
                type="text"
                value={defaultFecha}
                onChange={(e) => setDefaultFecha(e.target.value)}
                placeholder="DD/MM/YYYY"
                className="w-full px-3 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              />
            </div>

            <div>
              <label
                htmlFor="ing-default-doc"
                className="block text-[11px] font-semibold text-slate-700 mb-1"
              >
                Documento / Guía por defecto (opcional)
              </label>
              <input
                id="ing-default-doc"
                type="text"
                value={defaultDocumento}
                onChange={(e) => setDefaultDocumento(e.target.value)}
                placeholder="Ej. GR-001-004521"
                className="w-full px-3 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              />
            </div>
          </div>

          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              if (uploadedRows !== null && e.target.value.trim()) {
                setUploadedRows(null);
                setUploadedFileName(null);
              }
            }}
            placeholder={
              showTagSerie
                ? `\tTRANSMISOR DE PRESION\tUND\t2\tPT-101\tSN-001\tEstante A-1\n${sampleCode2}\tDETECTOR DE GAS\tUND\t4\tGD-201\tSN-002\tRack B-3`
                : `\tTUBERIA ACERO CARBONO ASTM A106 GR.B SCH 80\tM\t120\tPatio Norte\n${sampleCode2}\tCODO 90° LR BW ASTM A234 WPB SCH 80\tUND\t45\tEstante A-2`
            }
            className="w-full p-3 text-xs font-mono-tabular border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={skipFirstRow}
                onChange={(e) => setSkipFirstRow(e.target.checked)}
                className="rounded border-slate-300 text-[#1e3a5f] focus:ring-[#1e3a5f]"
              />
              Omitir primera fila (si incluye encabezados)
            </label>

            <div className="flex flex-wrap items-center gap-3 text-xs font-mono-tabular text-slate-700">
              <span>
                {loadingContext
                  ? 'Consultando correlativo en Supabase...'
                  : `Siguiente código disponible: ${formatMatCode(
                      activeCodeContext.maxSequence + 1,
                      activeProject
                    )}`}
              </span>
              <span className="font-semibold text-slate-900">
                {previewIngresos.length} ingresos listos para guardar
              </span>
            </div>
          </div>

          {errorMsg && (
            <div className="px-3.5 py-2.5 text-xs bg-red-50 border border-red-300 text-red-900 rounded-md">
              {errorMsg}
            </div>
          )}

          {previewIngresos.length > 0 && (
            <div className="border border-slate-300 rounded-md overflow-hidden">
              <div className="max-h-56 overflow-auto">
                <table className="w-full text-[11px] border-collapse">
                  <thead className="bg-[#1e3a5f] text-white sticky top-0">
                    <tr>
                      <th className="px-2.5 py-1.5 border-r border-[#2d4f7c] text-left">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSortDir((prev) =>
                              prev === 'asc' ? 'desc' : 'asc'
                            )
                          }
                          title="Alternar orden por CODIGO"
                          className="inline-flex items-center gap-1 hover:text-cyan-200 transition-colors cursor-pointer"
                        >
                          <span>CODIGO (Vista previa)</span>
                          {previewSortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-cyan-300" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-cyan-300" />
                          )}
                        </button>
                      </th>
                      <th className="px-2.5 py-1.5 border-r border-[#2d4f7c] text-left">
                        Descripción
                      </th>
                      <th className="px-2.5 py-1.5 border-r border-[#2d4f7c] text-center">
                        Und
                      </th>
                      <th className="px-2.5 py-1.5 border-r border-[#2d4f7c] text-right">
                        Cantidad
                      </th>
                      {showTagSerie && (
                        <>
                          <th className="px-2.5 py-1.5 border-r border-[#2d4f7c] text-left">
                            Tag
                          </th>
                          <th className="px-2.5 py-1.5 border-r border-[#2d4f7c] text-left">
                            Serie
                          </th>
                        </>
                      )}
                      <th className="px-2.5 py-1.5 border-r border-[#2d4f7c] text-left">
                        Ubicación
                      </th>
                      <th className="px-2.5 py-1.5 border-r border-[#2d4f7c] text-left">
                        Fecha de Ingreso
                      </th>
                      <th className="px-2.5 py-1.5 text-left">Documento / Guía</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewIngresos.slice(0, 60).map(({ row, autoAssigned }, idx) => (
                      <tr
                        key={idx}
                        className="border-b border-slate-200 odd:bg-white even:bg-slate-50"
                      >
                        <td className="px-2.5 py-1 border-r border-slate-200 font-mono-tabular font-semibold text-[#1e3a5f] whitespace-nowrap">
                          <span>{row.codigo}</span>
                          {autoAssigned && (
                            <span className="ml-1.5 inline-block px-1 py-0.5 text-[9px] font-bold bg-sky-100 text-[#1e3a5f] rounded">
                              AUTO
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-1 border-r border-slate-200 max-w-[260px] truncate">
                          {row.descripcion}
                        </td>
                        <td className="px-2.5 py-1 border-r border-slate-200 text-center uppercase">
                          {row.und}
                        </td>
                        <td className="px-2.5 py-1 border-r border-slate-200 text-right font-mono-tabular font-semibold">
                          {formatQuantity(row.cant)}
                        </td>
                        {showTagSerie && (
                          <>
                            <td className="px-2.5 py-1 border-r border-slate-200 font-mono-tabular">
                              {row.tag || '—'}
                            </td>
                            <td className="px-2.5 py-1 border-r border-slate-200 font-mono-tabular">
                              {row.serie || '—'}
                            </td>
                          </>
                        )}
                        <td className="px-2.5 py-1 border-r border-slate-200">
                          {row.ubicacion || '—'}
                        </td>
                        <td className="px-2.5 py-1 border-r border-slate-200 font-mono-tabular">
                          {row.fecha_ingreso || '—'}
                        </td>
                        <td className="px-2.5 py-1 font-mono-tabular">
                          {row.documento_guia || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {previewIngresos.length > 60 && (
                <div className="px-3 py-1.5 bg-slate-50 text-[11px] text-slate-600 border-t border-slate-200">
                  Mostrando los primeros 60 de {previewIngresos.length} ingresos detectados.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          <span className="text-xs text-slate-600">{progressText ?? ''}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200/70 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={importing || previewIngresos.length === 0}
              onClick={() => {
                void handleImport();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {importing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              Guardar {previewIngresos.length || ''} Ingresos en Supabase
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
