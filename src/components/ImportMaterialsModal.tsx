import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
  type NewMaterialInput,
  type ProjectCode,
} from '../types/database';
import {
  isSchemaMissingError,
  recordAuditEvents,
  resolveUserDisplayName,
} from '../utils/auditLogger';
import {
  downloadExcelTemplate,
  normalizeHeaderKey,
  parseExcelTsv,
  parseSpreadsheetFile,
} from '../utils/excelParser';
import { formatQuantity, parseNumericInput } from '../utils/formatters';

interface ImportMaterialsModalProps {
  isOpen: boolean;
  activeProject: ProjectCode;
  currentUser: AuthSessionProfile | null;
  onClose: () => void;
  onImported: () => Promise<void>;
}

interface MaterialColumnMap {
  hoja: number;
  linea_n: number;
  item_marl: number;
  diametro_size: number;
  descripcion: number;
  categoria: number;
  cantidad_soli: number;
  unidad: number;
  tag: number;
  serie: number;
}

function detectMaterialHeaderMap(row: string[]): MaterialColumnMap | null {
  const keys = row.map((cell) => normalizeHeaderKey(cell));
  const hasHoja = keys.some((k) => k.includes('hoja'));
  const hasLinea = keys.some((k) => k.includes('linea'));
  const hasDesc = keys.some((k) => k.includes('descrip'));
  const hasTag = keys.some((k) => k === 'tag');
  const hasSerie = keys.some((k) => k.includes('serie') || k === 'sn');

  if (!hasHoja && !hasLinea && !hasDesc && !hasTag && !hasSerie) {
    return null;
  }

  const findCol = (matcher: (k: string) => boolean) => keys.findIndex(matcher);

  return {
    hoja: findCol((k) => k.includes('hoja')),
    linea_n: findCol((k) => k.includes('linea')),
    item_marl: findCol((k) => k.includes('item') || k.includes('marl')),
    diametro_size: findCol((k) => k.includes('diam') || k.includes('size')),
    descripcion: findCol((k) => k.includes('descrip')),
    categoria: findCol((k) => k.includes('categ')),
    cantidad_soli: findCol((k) => k.includes('cant') || k === 'qty'),
    unidad: findCol((k) => k === 'und' || k.includes('unidad') || k === 'um'),
    tag: findCol((k) => k === 'tag'),
    serie: findCol((k) => k.includes('serie') || k === 'serial' || k === 'sn'),
  };
}

export const ImportMaterialsModal: React.FC<ImportMaterialsModalProps> = ({
  isOpen,
  activeProject,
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

  const [skipFirstRow, setSkipFirstRow] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setRawText('');
      setUploadedRows(null);
      setUploadedFileName(null);
      setReadingFile(false);
      setSkipFirstRow(false);
      setProgressText(null);
      setErrorMsg(null);
    }
  }, [isOpen, activeProject]);

  const parsedMaterials = useMemo<NewMaterialInput[]>(() => {
    const sourceRows =
      uploadedRows !== null
        ? uploadedRows
        : rawText.trim()
          ? parseExcelTsv(rawText)
          : [];

    if (sourceRows.length === 0) return [];

    const firstHeaderMap = detectMaterialHeaderMap(sourceRows[0]);
    const hasHeader = skipFirstRow || firstHeaderMap !== null;
    const startIdx = hasHeader ? 1 : 0;

    const getCell = (cols: string[], idx: number) =>
      idx >= 0 && idx < cols.length ? (cols[idx] ?? '').trim() : '';

    const items: NewMaterialInput[] = [];
    for (let i = startIdx; i < sourceRows.length; i += 1) {
      const cols = sourceRows[i];
      if (cols.length < 2) continue;

      let hoja = '';
      let linea_n = '';
      let item_marl = '';
      let diametro_size = '';
      let descripcion = '';
      let categoria = '';
      let cantidadRaw = '0';
      let unidad = '';
      let tag = '';
      let serie = '';

      if (firstHeaderMap) {
        hoja = getCell(cols, firstHeaderMap.hoja);
        linea_n = getCell(cols, firstHeaderMap.linea_n);
        item_marl = getCell(cols, firstHeaderMap.item_marl);
        diametro_size = getCell(cols, firstHeaderMap.diametro_size);
        descripcion = getCell(cols, firstHeaderMap.descripcion);
        categoria = getCell(cols, firstHeaderMap.categoria);
        cantidadRaw = getCell(cols, firstHeaderMap.cantidad_soli) || '0';
        unidad = getCell(cols, firstHeaderMap.unidad);
        if (showTagSerie) {
          tag = getCell(cols, firstHeaderMap.tag);
          serie = getCell(cols, firstHeaderMap.serie);
        }
      } else {
        [
          hoja = '',
          linea_n = '',
          item_marl = '',
          diametro_size = '',
          descripcion = '',
          categoria = '',
          cantidadRaw = '0',
          unidad = '',
          tag = '',
          serie = '',
        ] = cols;
        if (!showTagSerie) {
          tag = '';
          serie = '';
        }
      }

      if (!linea_n && !descripcion) continue;

      items.push({
        proyecto: activeProject,
        hoja,
        linea_n,
        item_marl,
        diametro_size,
        descripcion,
        categoria,
        cantidad_soli: parseNumericInput(cantidadRaw),
        unidad,
        cant_ret: 0,
        dni: '',
        nombre: '',
        cargo: '',
        fecha_retiro: '',
        estado: 'POR RETIRAR',
        ...(showTagSerie
          ? {
              tag: tag.trim(),
              serie: serie.trim(),
            }
          : {}),
        usuario_registro: resolveUserDisplayName(currentUser),
        tipo_movimiento: 'INGRESO DESDE EXCEL',
      });
    }
    return items;
  }, [uploadedRows, rawText, skipFirstRow, currentUser, activeProject, showTagSerie]);

  if (!isOpen) return null;

  const handleDownloadTemplate = () => {
    if (showTagSerie) {
      downloadExcelTemplate({
        sheetName: 'Materiales',
        headers: [
          'Hoja',
          'Linea N',
          'Item (Marl)',
          'Diametro (Size)',
          'Descripcion',
          'Categoria',
          'Cantidad SOLI',
          'Unidad',
          'Tag',
          'Serie',
        ],
        colWidths: [10, 20, 14, 16, 44, 18, 15, 10, 18, 20],
        filename: `Plantilla_Materiales_${projectMeta.fileSlug}.xlsx`,
      });
    } else {
      downloadExcelTemplate({
        sheetName: 'Materiales',
        headers: [
          'Hoja',
          'Linea N',
          'Item (Marl)',
          'Diametro (Size)',
          'Descripcion',
          'Categoria',
          'Cantidad SOLI',
          'Unidad',
        ],
        colWidths: [10, 20, 14, 16, 44, 18, 15, 10],
        filename: `Plantilla_Materiales_${projectMeta.fileSlug}.xlsx`,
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
    if (parsedMaterials.length === 0) {
      setErrorMsg(
        'No se detectaron filas válidas. Sube un archivo .xlsx/.csv o pega las columnas desde Excel.'
      );
      return;
    }

    setImporting(true);
    setErrorMsg(null);

    const batchSize = 250;
    const totalBatches = Math.ceil(parsedMaterials.length / batchSize);
    let stripTraceCols = false;
    let stripTagSerieCols = false;

    for (let i = 0; i < parsedMaterials.length; i += batchSize) {
      const batchIndex = Math.floor(i / batchSize) + 1;
      setProgressText(`Guardando ingreso: lote ${batchIndex} de ${totalBatches}...`);

      const chunk = parsedMaterials.slice(i, i + batchSize);
      const buildPayload = (dropTrace: boolean, dropTagSerie: boolean) =>
        chunk.map((row) => {
          const copy = { ...row };
          if (dropTrace) {
            delete (copy as Partial<NewMaterialInput>).usuario_registro;
            delete (copy as Partial<NewMaterialInput>).tipo_movimiento;
          }
          if (dropTagSerie) {
            delete copy.tag;
            delete copy.serie;
          }
          return copy;
        });

      let { error } = await supabase
        .from('materiales_isometrico')
        .insert(buildPayload(stripTraceCols, stripTagSerieCols));

      if (error && isSchemaMissingError(error)) {
        const msg = (error.message ?? '').toLowerCase();
        if (!msg.includes('proyecto')) {
          if (
            !stripTagSerieCols &&
            (msg.includes('tag') || msg.includes('serie'))
          ) {
            stripTagSerieCols = true;
          } else if (!stripTraceCols) {
            stripTraceCols = true;
          }
          const retry = await supabase
            .from('materiales_isometrico')
            .insert(buildPayload(stripTraceCols, stripTagSerieCols));
          error = retry.error;
        }
      }

      if (error) {
        setImporting(false);
        setProgressText(null);
        setErrorMsg(`Error al insertar en Supabase: ${error.message}`);
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    if (currentUser) {
      const auditEntries = parsedMaterials.map((row) => ({
        tipo_movimiento: 'INGRESO DESDE EXCEL',
        detalle: `Ingreso de salida (${projectMeta.label}): ${row.descripcion} · Cant. Soli: ${formatQuantity(
          row.cantidad_soli
        )} ${row.unidad}${row.tag ? ` · Tag: ${row.tag}` : ''}${
          row.serie ? ` · Serie: ${row.serie}` : ''
        } · Línea: ${row.linea_n || '—'} · Hoja: ${row.hoja || '—'}`,
      }));
      await recordAuditEvents(supabase, currentUser, activeProject, auditEntries);
    }

    setProgressText(null);
    setImporting(false);
    await onImported();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-materials-title"
    >
      <div className="bg-white border border-slate-300 rounded-md w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden shadow-lg">
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#1e3a5f] text-white">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <h2 id="import-materials-title" className="text-base font-semibold">
              Ingreso de Materiales — {projectMeta.label} (Excel / Pegar)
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
                Archivo cargado: <strong className="font-mono-tabular">{uploadedFileName}</strong> ({parsedMaterials.length} fila(s) válidas detectadas)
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
              O selecciona y copia tus filas desde Excel con las{' '}
              <span className="font-semibold text-slate-900">
                {showTagSerie ? '8 a 10 columnas' : '8 columnas exactas'}
              </span>{' '}
              (soporta celdas multilínea entre comillas) y pégalas abajo (estado inicial
              automático: <span className="font-semibold text-green-800">POR RETIRAR</span>,{' '}
              <span className="font-mono-tabular">CANT.RET. = 0</span>):
            </p>
            <div className="px-3 py-2 bg-slate-100 border border-slate-200 rounded font-mono-tabular text-[11px] text-slate-800 overflow-x-auto whitespace-nowrap">
              {showTagSerie
                ? 'Hoja | Linea N | Item (Marl) | Diametro (Size) | Descripcion | Categoria | Cantidad SOLI | Unidad | Tag | Serie'
                : 'Hoja | Linea N | Item (Marl) | Diametro (Size) | Descripcion | Categoria | Cantidad SOLI | Unidad'}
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
            placeholder={`1\t2"-PG-1042-A1A\t1\t2"\tTUBERIA ACERO CARBONO ASTM A106 GR.B SCH 80\tPIPE\t12\tM\n1\t2"-PG-1042-A1A\t2\t2"\tCODO 90° LR BW ASTM A234 WPB SCH 80\tFITTINGS\t4\tUND`}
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

            <span className="text-xs font-medium text-slate-700 font-mono-tabular">
              {parsedMaterials.length} materiales listos para ingreso
            </span>
          </div>

          {errorMsg && (
            <div className="px-3.5 py-2.5 text-xs bg-red-50 border border-red-300 text-red-900 rounded-md">
              {errorMsg}
            </div>
          )}

          {parsedMaterials.length > 0 && (
            <div className="border border-slate-300 rounded-md overflow-hidden">
              <div className="max-h-56 overflow-auto">
                <table className="w-full text-[11px] border-collapse">
                  <thead className="bg-[#1e3a5f] text-white sticky top-0">
                    <tr>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-center">Hoja</th>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-left">Linea N</th>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-center">
                        Item (Marl)
                      </th>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-center">
                        Diametro (Size)
                      </th>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-left">
                        Descripcion
                      </th>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-left">
                        Categoria
                      </th>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-right">
                        Cantidad SOLI
                      </th>
                      <th className="px-2 py-1.5 border-r border-[#2d4f7c] last:border-r-0 text-center">
                        Unidad
                      </th>
                      {showTagSerie && (
                        <>
                          <th className="px-2 py-1.5 border-r border-[#2d4f7c] text-left">
                            Tag
                          </th>
                          <th className="px-2 py-1.5 text-left">Serie</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {parsedMaterials.slice(0, 60).map((item, idx) => (
                      <tr
                        key={idx}
                        className="border-b border-slate-200 odd:bg-white even:bg-slate-50"
                      >
                        <td className="px-2 py-1 border-r border-slate-200 text-center font-mono-tabular">
                          {item.hoja}
                        </td>
                        <td className="px-2 py-1 border-r border-slate-200 font-mono-tabular">
                          {item.linea_n}
                        </td>
                        <td className="px-2 py-1 border-r border-slate-200 text-center font-mono-tabular">
                          {item.item_marl}
                        </td>
                        <td className="px-2 py-1 border-r border-slate-200 text-center font-mono-tabular">
                          {item.diametro_size}
                        </td>
                        <td className="px-2 py-1 border-r border-slate-200 max-w-[240px] truncate">
                          {item.descripcion}
                        </td>
                        <td className="px-2 py-1 border-r border-slate-200">{item.categoria}</td>
                        <td className="px-2 py-1 border-r border-slate-200 text-right font-mono-tabular font-medium">
                          {formatQuantity(item.cantidad_soli)}
                        </td>
                        <td className="px-2 py-1 border-r border-slate-200 last:border-r-0 text-center uppercase">
                          {item.unidad}
                        </td>
                        {showTagSerie && (
                          <>
                            <td className="px-2 py-1 border-r border-slate-200 font-mono-tabular">
                              {item.tag || '—'}
                            </td>
                            <td className="px-2 py-1 font-mono-tabular">
                              {item.serie || '—'}
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {parsedMaterials.length > 60 && (
                <div className="px-3 py-1.5 bg-slate-50 text-[11px] text-slate-600 border-t border-slate-200">
                  Mostrando las primeras 60 de {parsedMaterials.length} filas detectadas.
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
              disabled={importing || parsedMaterials.length === 0}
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
              Guardar {parsedMaterials.length || ''} Materiales en Supabase
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
