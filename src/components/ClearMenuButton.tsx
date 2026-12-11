import React, { useEffect, useRef, useState } from 'react';
import { CheckSquare, ChevronDown, Trash2 } from 'lucide-react';

interface ClearMenuButtonProps {
  disabled?: boolean;
  isSelectionMode: boolean;
  onClearAll: () => void;
  onToggleSelectionMode: () => void;
}

export const ClearMenuButton: React.FC<ClearMenuButtonProps> = ({
  disabled = false,
  isSelectionMode,
  onClearAll,
  onToggleSelectionMode,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((prev) => !prev)}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
          isSelectionMode
            ? 'bg-red-800 ring-2 ring-red-300'
            : 'bg-red-700 hover:bg-red-800'
        }`}
      >
        <Trash2 className="w-3.5 h-3.5" />
        Limpiar
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform ${
            menuOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {menuOpen && (
        <div
          role="menu"
          className="absolute right-0 mt-1 w-64 bg-white border border-slate-300 rounded-md shadow-lg z-30 py-1 overflow-hidden"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onClearAll();
            }}
            className="w-full px-3 py-2 text-left text-xs font-semibold text-red-700 hover:bg-red-50 flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span>Limpiar Todo (Vaciar tabla)</span>
          </button>

          <div className="border-t border-slate-200 my-0.5" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onToggleSelectionMode();
            }}
            className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 flex items-center gap-2 transition-colors cursor-pointer"
          >
            <CheckSquare className="w-3.5 h-3.5 text-red-700 shrink-0" />
            <span>
              {isSelectionMode
                ? 'Desactivar Modo selección (1 x 1)'
                : 'Eliminar 1 x 1 (Modo selección)'}
            </span>
          </button>
        </div>
      )}
    </div>
  );
};
