import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Edit2,
  Loader2,
  Plus,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../lib/supabaseClient';
import type { Trabajador } from '../types/database';
import { normalizeScannerSearch } from '../utils/formatters';

interface WorkersModalProps {
  isOpen: boolean;
  initialDni?: string;
  onClose: () => void;
  onWorkerCreated?: (worker: Trabajador) => void;
}

type ModalTab = 'directorio' | 'registro' | 'masivo';

interface ParsedWorkerRow {
  dni: string;
  nombre: string;
  cargo: string;
}

export const WorkersModal: React.FC<WorkersModalProps> = ({
  isOpen,
  initialDni = '',
  onClose,
  onWorkerCreated,
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>('directorio');
  const [workers, setWorkers] = useState<Trabajador[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Quick single form
  const [newDni, setNewDni] = useState('');
  const [newNombre, setNewNombre] = useState('');
  const [newCargo, setNewCargo] = useState('');
  const [savingSingle, setSavingSingle] = useState(false);

  // Bulk Excel paste
  const [bulkText, setBulkText] = useState('');
  const [savingBulk, setSavingBulk] = useState(false);

  // Inline edit state
  const [editingDniOriginal, setEditingDniOriginal] = useState<string | null>(null);
  const [editDni, setEditDni] = useState('');
  const [editNombre, setEditNombre] = useState('');
  const [editCargo, setEditCargo] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  const loadWorkers = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('trabajadores')
      .select('id, dni, nombre, cargo, created_at')
      .order('nombre', { ascending: true });

    if (error) {
      setFeedback({ type: 'error', text: `Error al cargar trabajadores: ${error.message}` });
    } else {
      setWorkers((data as Trabajador[]) ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setFeedback(null);
    setEditingDniOriginal(null);
    if (initialDni.trim()) {
      setNewDni(initialDni.trim());
      setNewNombre('');
      setNewCargo('');
      setActiveTab('registro');
    } else {
      setActiveTab('directorio');
    }
    void loadWorkers();
  }, [isOpen, initialDni, loadWorkers]);

  const parsedBulkWorkers = useMemo<ParsedWorkerRow[]>(() => {
    if (!bulkText.trim()) return [];
    const lines = bulkText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    const result: ParsedWorkerRow[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const cols = lines[i].split('\t').map((c) => c.trim());
      if (cols.length < 2) continue;
      const [dniCol = '', nombreCol = '', cargoCol = ''] = cols;
      // Skip likely Excel header row
      if (
        i === 0 &&
        dniCol.toLowerCase().includes('dni') &&
        nombreCol.toLowerCase().includes('nombre')
      ) {
        continue;
      }
      if (!dniCol || !nombreCol) continue;
      result.push({
        dni: dniCol,
        nombre: nombreCol.toUpperCase(),
        cargo: (cargoCol || 'OPERARIO').toUpperCase(),
      });
    }
    return result;
  }, [bulkText]);

  const filteredWorkers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return workers;
    return workers.filter(
      (w) =>
        w.dni.toLowerCase().includes(q) ||
        w.nombre.toLowerCase().includes(q) ||
        w.cargo.toLowerCase().includes(q)
    );
  }, [workers, searchTerm]);

  if (!isOpen) return null;

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) {
      setFeedback({ type: 'error', text: 'Configura Supabase antes de registrar trabajadores.' });
      return;
    }

    const cleanDni = newDni.trim();
    const cleanNombre = newNombre.trim().toUpperCase();
    const cleanCargo = newCargo.trim().toUpperCase();

    if (!cleanDni || !cleanNombre || !cleanCargo) {
      setFeedback({ type: 'error', text: 'Completa DNI, Nombre Completo y Cargo.' });
      return;
    }

    setSavingSingle(true);
    setFeedback(null);

    const { data, error } = await supabase
      .from('trabajadores')
      .upsert(
        { dni: cleanDni, nombre: cleanNombre, cargo: cleanCargo },
        { onConflict: 'dni' }
      )
      .select('id, dni, nombre, cargo, created_at')
      .single();

    setSavingSingle(false);

    if (error) {
      setFeedback({ type: 'error', text: `No se pudo guardar: ${error.message}` });
      return;
    }

    const savedWorker = data as Trabajador;
    setFeedback({
      type: 'success',
      text: `Trabajador ${savedWorker.nombre} (DNI ${savedWorker.dni}) guardado correctamente.`,
    });
    setNewDni('');
    setNewNombre('');
    setNewCargo('');
    await loadWorkers();
    if (onWorkerCreated) {
      onWorkerCreated(savedWorker);
    }
  };

  const handleSaveBulk = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setFeedback({ type: 'error', text: 'Configura Supabase antes de realizar el ingreso.' });
      return;
    }
    if (parsedBulkWorkers.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Pega al menos una fila válida separada por tabulación (DNI, Nombre, Cargo).',
      });
      return;
    }

    // Deduplicate by DNI keeping last entry
    const dedupMap = new Map<string, ParsedWorkerRow>();
    for (const item of parsedBulkWorkers) {
      dedupMap.set(item.dni, item);
    }
    const payload = Array.from(dedupMap.values());

    setSavingBulk(true);
    setFeedback(null);

    const { error } = await supabase
      .from('trabajadores')
      .upsert(payload, { onConflict: 'dni' });

    setSavingBulk(false);

    if (error) {
      setFeedback({ type: 'error', text: `Error al guardar lote: ${error.message}` });
      return;
    }

    setFeedback({
      type: 'success',
      text: `Se guardaron ${payload.length} trabajadores en Supabase.`,
    });
    setBulkText('');
    await loadWorkers();
    setActiveTab('directorio');
  };

  const startEdit = (worker: Trabajador) => {
    setEditingDniOriginal(worker.dni);
    setEditDni(worker.dni);
    setEditNombre(worker.nombre);
    setEditCargo(worker.cargo);
    setFeedback(null);
  };

  const handleSaveEdit = async (worker: Trabajador) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const cleanDni = editDni.trim();
    const cleanNombre = editNombre.trim().toUpperCase();
    const cleanCargo = editCargo.trim().toUpperCase();

    if (!cleanDni || !cleanNombre || !cleanCargo) {
      setFeedback({ type: 'error', text: 'DNI, Nombre y Cargo son obligatorios.' });
      return;
    }

    setSavingEdit(true);
    const query = worker.id
      ? supabase
          .from('trabajadores')
          .update({ dni: cleanDni, nombre: cleanNombre, cargo: cleanCargo })
          .eq('id', worker.id)
      : supabase
          .from('trabajadores')
          .update({ dni: cleanDni, nombre: cleanNombre, cargo: cleanCargo })
          .eq('dni', worker.dni);

    const { error } = await query;
    setSavingEdit(false);

    if (error) {
      setFeedback({ type: 'error', text: `Error al actualizar: ${error.message}` });
      return;
    }

    setEditingDniOriginal(null);
    setFeedback({ type: 'success', text: `Registro ${cleanNombre} actualizado.` });
    await loadWorkers();
  };

  const handleDeleteWorker = async (worker: Trabajador) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setDeletingKey(worker.dni);
    const query = worker.id
      ? supabase.from('trabajadores').delete().eq('id', worker.id)
      : supabase.from('trabajadores').delete().eq('dni', worker.dni);

    const { error } = await query;
    setDeletingKey(null);

    if (error) {
      setFeedback({ type: 'error', text: `Error al eliminar: ${error.message}` });
      return;
    }

    setWorkers((prev) => prev.filter((w) => w.dni !== worker.dni));
    setFeedback({ type: 'success', text: `Trabajador DNI ${worker.dni} eliminado.` });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workers-modal-title"
    >
      <div className="bg-white border border-slate-300 rounded-md w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-lg">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#1e3a5f] text-white">
          <div className="flex items-center gap-2.5">
            <Users className="w-4 h-4 shrink-0" />
            <h2 id="workers-modal-title" className="text-base font-semibold">
              Base de Trabajadores
            </h2>
            <span className="text-xs text-slate-200 font-mono-tabular">
              · {workers.length} registrados
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar Base de Trabajadores"
            className="p-1 text-white/80 hover:text-white rounded transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 px-5 pt-3 pb-2 bg-slate-50 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('directorio')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'directorio'
                ? 'bg-[#1e3a5f] text-white'
                : 'text-slate-700 hover:bg-slate-200/70'
            }`}
          >
            Directorio y Buscador
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('registro')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'registro'
                ? 'bg-[#1e3a5f] text-white'
                : 'text-slate-700 hover:bg-slate-200/70'
            }`}
          >
            Registro Rápido
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('masivo')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'masivo'
                ? 'bg-[#1e3a5f] text-white'
                : 'text-slate-700 hover:bg-slate-200/70'
            }`}
          >
            Ingreso desde Excel
          </button>
        </div>

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={`mx-5 mt-3 px-3.5 py-2 text-xs rounded-md border flex items-center justify-between gap-2 ${
              feedback.type === 'success'
                ? 'bg-green-50 border-green-300 text-green-900'
                : 'bg-red-50 border-red-300 text-red-900'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-current opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1">
          {activeTab === 'registro' && (
            <form onSubmit={handleSaveSingle} className="space-y-4 max-w-xl">
              <p className="text-xs text-slate-600">
                Registra o actualiza un trabajador por su DNI en la tabla{' '}
                <span className="font-mono-tabular font-medium text-slate-800">trabajadores</span>.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="w-dni"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    DNI
                  </label>
                  <input
                    id="w-dni"
                    type="text"
                    maxLength={20}
                    value={newDni}
                    onChange={(e) => setNewDni(e.target.value)}
                    placeholder="Ej. 45891234"
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                    required
                  />
                </div>
                <div className="sm:col-span-2">
                  <label
                    htmlFor="w-nombre"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Nombre Completo
                  </label>
                  <input
                    id="w-nombre"
                    type="text"
                    value={newNombre}
                    onChange={(e) => setNewNombre(e.target.value)}
                    placeholder="Ej. JUAN CARLOS PEREZ GOMEZ"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                    required
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="w-cargo"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Cargo
                </label>
                <input
                  id="w-cargo"
                  type="text"
                  value={newCargo}
                  onChange={(e) => setNewCargo(e.target.value)}
                  placeholder="Ej. TUBERO ESPECIALISTA / SOLDADOR 6G / CAPATAZ PIPING"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                  required
                />
              </div>

              <div className="pt-1 flex items-center gap-2">
                <button
                  type="submit"
                  disabled={savingSingle}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {savingSingle ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  Guardar Trabajador
                </button>
              </div>
            </form>
          )}

          {activeTab === 'masivo' && (
            <div className="space-y-4">
              <div className="text-xs text-slate-600 space-y-1">
                <p>
                  Copia desde Excel las 3 columnas en orden exacto (separadas por tabulación) y
                  pégalas aquí:
                </p>
                <p className="font-mono-tabular text-slate-800 font-medium">
                  DNI [TAB] Nombre Completo [TAB] Cargo
                </p>
              </div>

              <textarea
                rows={7}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={`45891234\tPEREZ GOMEZ JUAN CARLOS\tTUBERO ESPECIALISTA\n71234567\tQUISPE MAMANI LUIS\tSOLDADOR 6G`}
                className="w-full p-3 text-xs font-mono-tabular border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              />

              {parsedBulkWorkers.length > 0 && (
                <div className="border border-slate-300 rounded-md overflow-hidden">
                  <div className="bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 border-b border-slate-300">
                    Vista previa detectada: {parsedBulkWorkers.length} filas
                  </div>
                  <div className="max-h-48 overflow-y-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead className="bg-[#1e3a5f] text-white sticky top-0">
                        <tr>
                          <th className="px-2.5 py-1.5 text-left border-r border-[#2d4f7c]">DNI</th>
                          <th className="px-2.5 py-1.5 text-left border-r border-[#2d4f7c]">
                            Nombre Completo
                          </th>
                          <th className="px-2.5 py-1.5 text-left">Cargo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsedBulkWorkers.slice(0, 50).map((row, idx) => (
                          <tr
                            key={`${row.dni}-${idx}`}
                            className="border-b border-slate-200 odd:bg-white even:bg-slate-50"
                          >
                            <td className="px-2.5 py-1 font-mono-tabular border-r border-slate-200">
                              {row.dni}
                            </td>
                            <td className="px-2.5 py-1 border-r border-slate-200">{row.nombre}</td>
                            <td className="px-2.5 py-1">{row.cargo}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleSaveBulk}
                  disabled={savingBulk || parsedBulkWorkers.length === 0}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {savingBulk ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  Guardar {parsedBulkWorkers.length || ''} Trabajadores en Supabase
                </button>
              </div>
            </div>
          )}

          {activeTab === 'directorio' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[240px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(normalizeScannerSearch(e.target.value))}
                    placeholder="Buscar por DNI, Nombre o Cargo..."
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('registro')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162d4a] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nuevo Trabajador
                </button>
              </div>

              <div className="border border-slate-300 rounded-md overflow-hidden">
                <div className="max-h-[360px] overflow-y-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead className="bg-[#1e3a5f] text-white sticky top-0 z-10">
                      <tr>
                        <th className="px-3 py-2 text-left border-r border-[#2d4f7c] w-28">DNI</th>
                        <th className="px-3 py-2 text-left border-r border-[#2d4f7c]">
                          Nombre Completo
                        </th>
                        <th className="px-3 py-2 text-left border-r border-[#2d4f7c]">Cargo</th>
                        <th className="px-3 py-2 text-center w-24">Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loading ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                            Cargando trabajadores...
                          </td>
                        </tr>
                      ) : filteredWorkers.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                            {workers.length === 0
                              ? 'No hay trabajadores registrados todavía.'
                              : 'No se encontraron trabajadores para la búsqueda.'}
                          </td>
                        </tr>
                      ) : (
                        filteredWorkers.map((worker) => {
                          const isEditing = editingDniOriginal === worker.dni;
                          return (
                            <tr
                              key={worker.id ?? worker.dni}
                              className="border-b border-slate-200 odd:bg-white even:bg-slate-50"
                            >
                              <td className="px-2.5 py-1.5 font-mono-tabular border-r border-slate-200">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    value={editDni}
                                    onChange={(e) => setEditDni(e.target.value)}
                                    className="w-full px-1.5 py-1 text-xs font-mono-tabular border border-slate-300 rounded bg-white"
                                  />
                                ) : (
                                  worker.dni
                                )}
                              </td>
                              <td className="px-2.5 py-1.5 border-r border-slate-200 font-medium text-slate-900">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    value={editNombre}
                                    onChange={(e) => setEditNombre(e.target.value)}
                                    className="w-full px-1.5 py-1 text-xs border border-slate-300 rounded bg-white"
                                  />
                                ) : (
                                  worker.nombre
                                )}
                              </td>
                              <td className="px-2.5 py-1.5 border-r border-slate-200 text-slate-700">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    value={editCargo}
                                    onChange={(e) => setEditCargo(e.target.value)}
                                    className="w-full px-1.5 py-1 text-xs border border-slate-300 rounded bg-white"
                                  />
                                ) : (
                                  worker.cargo
                                )}
                              </td>
                              <td className="px-2 py-1.5 text-center">
                                {isEditing ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={savingEdit}
                                      onClick={() => {
                                        void handleSaveEdit(worker);
                                      }}
                                      title="Guardar cambios"
                                      className="p-1 text-green-700 hover:bg-green-100 rounded cursor-pointer"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingDniOriginal(null)}
                                      title="Cancelar"
                                      className="p-1 text-slate-600 hover:bg-slate-200 rounded cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => startEdit(worker)}
                                      title="Editar trabajador"
                                      className="p-1 text-[#1e3a5f] hover:bg-slate-200 rounded cursor-pointer"
                                    >
                                      <Edit2 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={deletingKey === worker.dni}
                                      onClick={() => {
                                        void handleDeleteWorker(worker);
                                      }}
                                      title="Eliminar trabajador"
                                      className="p-1 text-red-700 hover:bg-red-100 rounded cursor-pointer disabled:opacity-40"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
