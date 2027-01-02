import { useState } from 'react';
import { BookMarked, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { CustomPromptItem } from '../../lib/prompt-library.ts';
import { pushToast } from '../../lib/toast-store.ts';

interface PromptLibraryModalProps {
  open: boolean;
  onClose: () => void;
  prompts: CustomPromptItem[];
  onAdd: (input: Omit<CustomPromptItem, 'id' | 'updatedAt'>) => void;
  onUpdate: (id: string, patch: Partial<Omit<CustomPromptItem, 'id'>>) => void;
  onDelete: (id: string) => void;
  onInsert: (content: string) => void;
}

export function PromptLibraryModal({
  open,
  onClose,
  prompts,
  onAdd,
  onUpdate,
  onDelete,
  onInsert,
}: PromptLibraryModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [shortcut, setShortcut] = useState('');
  const [category, setCategory] = useState('General');
  const [content, setContent] = useState('');

  if (!open) return null;

  function resetForm() {
    setEditingId(null);
    setTitle('');
    setShortcut('');
    setCategory('General');
    setContent('');
  }

  function startEdit(item: CustomPromptItem) {
    setEditingId(item.id);
    setTitle(item.title);
    setShortcut(item.shortcut ?? '');
    setCategory(item.category);
    setContent(item.content);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    if (editingId) {
      onUpdate(editingId, {
        title: title.trim(),
        shortcut: shortcut.trim().replace(/^\//, '') || undefined,
        category: category.trim() || 'General',
        content: content.trim(),
      });
      pushToast({ title: 'Prompt actualizado', description: title.trim(), tone: 'jade' });
    } else {
      onAdd({
        title: title.trim(),
        shortcut: shortcut.trim().replace(/^\//, '') || undefined,
        category: category.trim() || 'General',
        content: content.trim(),
      });
      pushToast({ title: 'Prompt guardado', description: title.trim(), tone: 'jade' });
    }
    resetForm();
  }

  return (
    <div
      className="qtz-modal-backdrop fixed inset-0 z-[72] flex items-center justify-center bg-[#070B0A]/70 p-4 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Biblioteca de Prompts Personalizados"
        className="qtz-modal-panel flex max-h-[84vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#10B981]/35 bg-[#070B0A] text-[#F8FAFC] shadow-[0_28px_72px_rgba(0,0,0,0.65)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-[2px] w-full bg-gradient-to-r from-[#10B981] via-[#D4AF37] to-[#06B6D4]" />

        <header className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <BookMarked className="h-4.5 w-4.5 text-[#D4AF37]" aria-hidden="true" />
            <div>
              <h2 className="text-[15px] font-medium text-[#F8FAFC]">
                Biblioteca de Prompts Personalizados
              </h2>
              <p className="text-[11px] text-[#9DB2AC]">
                Guarda tus plantillas favoritas e insértalas con un clic o escribiendo / en el chat.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar biblioteca"
            className="rounded-lg p-1.5 text-[#9DB2AC] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-5 md:grid-cols-[1.15fr_1fr]">
          {/* Saved prompts list */}
          <div className="space-y-2.5">
            <div className="font-mono text-[10.5px] uppercase tracking-wider text-[#D4AF37]">
              Guardados ({prompts.length})
            </div>
            {prompts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 p-6 text-center text-[12px] text-[#9DB2AC]">
                Aún no tienes prompts favoritos.
              </div>
            ) : (
              prompts.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-white/10 bg-[#0C1412] p-3 transition-colors hover:border-[#10B981]/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[13px] font-medium text-[#F8FAFC]">
                          {item.title}
                        </span>
                        {item.shortcut && (
                          <code className="rounded bg-[#10B981]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#34D399]">
                            /{item.shortcut}
                          </code>
                        )}
                        <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-[#9DB2AC]">
                          {item.category}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11.5px] text-[#CBD5E1]">
                        {item.content}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onInsert(item.content);
                        onClose();
                      }}
                      className="rounded-lg bg-[#10B981] px-2.5 py-1 text-[11px] font-semibold text-[#070B0A] hover:bg-[#34D399]"
                    >
                      Insertar en chat
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startEdit(item)}
                        aria-label="Editar prompt"
                        className="rounded-md p-1 text-[#9DB2AC] hover:bg-white/10 hover:text-white"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDelete(item.id);
                          if (editingId === item.id) resetForm();
                          pushToast({
                            title: 'Prompt eliminado',
                            description: item.title,
                            tone: 'cyan',
                          });
                        }}
                        aria-label="Eliminar prompt"
                        className="rounded-md p-1 text-[#9DB2AC] hover:bg-white/10 hover:text-[#FB7185]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Create / edit form */}
          <form
            onSubmit={handleSubmit}
            className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#0C1412] p-4"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#10B981]">
                {editingId ? 'Editar prompt' : 'Nuevo prompt'}
              </span>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-[11px] text-[#9DB2AC] hover:text-white"
                >
                  Cancelar
                </button>
              )}
            </div>

            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Título del prompt"
              className="h-9 rounded-lg border border-white/15 bg-[#070B0A] px-3 text-[12.5px] text-[#F8FAFC] placeholder-[#6C857E] focus:border-[#10B981] focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={shortcut}
                onChange={(e) => setShortcut(e.target.value)}
                placeholder="Atajo (ej. sql)"
                className="h-9 rounded-lg border border-white/15 bg-[#070B0A] px-3 font-mono text-[12px] text-[#F8FAFC] placeholder-[#6C857E] focus:border-[#10B981] focus:outline-none"
              />
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Categoría"
                className="h-9 rounded-lg border border-white/15 bg-[#070B0A] px-3 text-[12px] text-[#F8FAFC] placeholder-[#6C857E] focus:border-[#10B981] focus:outline-none"
              />
            </div>
            <textarea
              required
              rows={7}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Escribe aquí el texto base del prompt..."
              className="min-h-[140px] flex-1 rounded-lg border border-white/15 bg-[#070B0A] p-3 text-[12.5px] text-[#F8FAFC] placeholder-[#6C857E] focus:border-[#10B981] focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#D4AF37] px-4 text-[12.5px] font-semibold text-[#070B0A] transition-colors hover:bg-[#F59E0B]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {editingId ? 'Guardar cambios' : 'Agregar a la biblioteca'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
