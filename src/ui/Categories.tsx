import { useState } from 'preact/hooks';
import type { Category } from '../db/db';
import { addCategory, moveCategory, updateCategory } from '../db/repo';
import { CATEGORY_COLORS } from '../db/seed';
import { categoryName, locale, t } from '../lib/i18n';
import { CategoryBadge } from './common';
import { showToast } from './toast';
import { IconBack, IconDown, IconUp } from './icons';

/** Символы строки, как их видит человек (эмодзи с модификаторами — один символ). */
function graphemes(s: string): string[] {
  const trimmed = s.trim();
  if ('Segmenter' in Intl) {
    return Array.from(new Intl.Segmenter(locale(), { granularity: 'grapheme' }).segment(trimmed), (x) => x.segment);
  }
  return Array.from(trimmed);
}

const firstGrapheme = (s: string) => graphemes(s)[0] ?? '';
// В поле эмодзи оставляем последний введённый символ — так новый заменяет старый.
const lastGrapheme = (s: string) => graphemes(s).at(-1) ?? '';

type FormState = { mode: 'new' } | { mode: 'edit'; category: Category };

export function Categories({ categories, onBack }: { categories: Category[]; onBack: () => void }) {
  const [form, setForm] = useState<FormState | null>(null);
  const active = categories.filter((c) => !c.archived);
  const archived = categories.filter((c) => c.archived);

  return (
    <div class="screen-body">
      <header class="nav-head">
        <button class="link nav-back" onClick={onBack}>
          <IconBack size={20} /> {t('Настройки', 'Settings', 'Impostazioni')}
        </button>
        <h1 class="nav-title">{t('Категории', 'Categories', 'Categorie')}</h1>
      </header>

      <div class="card">
        {active.map((c, i) => (
          <div class="row" key={c.id}>
            <button class="row-tap" onClick={() => setForm({ mode: 'edit', category: c })}>
              <CategoryBadge category={c} size={32} />
              <span class="row-title">{categoryName(c)}</span>
            </button>
            <button
              class="icon-btn"
              disabled={i === 0}
              onClick={() => moveCategory(c.id, -1)}
              aria-label={`${t('Поднять', 'Move up', 'Sposta su')} ${categoryName(c)}`}
            >
              <IconUp size={20} />
            </button>
            <button
              class="icon-btn"
              disabled={i === active.length - 1}
              onClick={() => moveCategory(c.id, 1)}
              aria-label={`${t('Опустить', 'Move down', 'Sposta giù')} ${categoryName(c)}`}
            >
              <IconDown size={20} />
            </button>
          </div>
        ))}
      </div>
      <button class="btn btn-plain" onClick={() => setForm({ mode: 'new' })}>
        + {t('Новая категория', 'New category', 'Nuova categoria')}
      </button>

      {archived.length > 0 && (
        <section class="group">
          <h3 class="group-head">
            <span>{t('В архиве', 'Archived', 'Archiviate')}</span>
          </h3>
          <p class="footnote">
            {t(
              'Эти категории скрыты при вводе. Старые траты сохраняются.',
              'These categories are hidden for new expenses. Past expenses are kept.',
              'Queste categorie sono nascoste per le nuove spese. Le spese precedenti restano in memoria.',
            )}
          </p>
          <div class="card">
            {archived.map((c) => (
              <div class="row" key={c.id}>
                <CategoryBadge category={c} size={32} />
                <span class="row-main row-title">{categoryName(c)}</span>
                <button
                  class="link"
                  onClick={async () => {
                    const maxOrder = Math.max(-1, ...active.map((a) => a.order));
                    await updateCategory(c.id, { archived: false, order: maxOrder + 1 });
                  }}
                >
                  {t('Вернуть', 'Restore', 'Ripristina')}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {form && <CategoryForm state={form} activeCount={active.length} onClose={() => setForm(null)} />}
    </div>
  );
}

function CategoryForm({ state, activeCount, onClose }: { state: FormState; activeCount: number; onClose: () => void }) {
  const initial = state.mode === 'edit' ? state.category : null;
  const title = initial ? t('Категория', 'Category', 'Categoria') : t('Новая категория', 'New category', 'Nuova categoria');
  const [name, setName] = useState(initial ? categoryName(initial) : '');
  const [emoji, setEmoji] = useState(initial?.emoji ?? '');
  const [color, setColor] = useState(initial?.color ?? CATEGORY_COLORS[0]);

  const save = async () => {
    const cleanName = name.trim();
    const cleanEmoji = firstGrapheme(emoji) || '🏷️';
    if (!cleanName) return showToast(t('Введи название', 'Enter a name', 'Inserisci un nome'));
    if (initial) {
      // Правка цвета или значка не должна записывать перевод вместо исходного названия.
      await updateCategory(initial.id, {
        name: cleanName === categoryName(initial) ? initial.name : cleanName,
        emoji: cleanEmoji,
        color,
      });
    } else {
      await addCategory({ name: cleanName, emoji: cleanEmoji, color });
    }
    onClose();
  };

  const archive = async () => {
    if (!initial) return;
    if (activeCount <= 1)
      return showToast(t('Должна остаться хотя бы одна категория', 'Keep at least one category active', 'Mantieni attiva almeno una categoria'));
    await updateCategory(initial.id, { archived: true });
    onClose();
    const label = categoryName(initial);
    showToast(t(`«${label}» в архиве`, `Archived “${label}”`, `«${label}» archiviata`), {
      action: t('Вернуть', 'Undo', 'Annulla'),
      onAction: () => void updateCategory(initial.id, { archived: false }),
    });
  };

  return (
    <div class="sheet" role="dialog" aria-modal="true" aria-label={title}>
      <header class="sheet-head">
        <button class="link" onClick={onClose}>
          {t('Отмена', 'Cancel', 'Annulla')}
        </button>
        <span class="sheet-title">{title}</span>
        <button class="link strong" onClick={save}>
          {t('Готово', 'Done', 'Fine')}
        </button>
      </header>
      <div class="form">
        <div class="form-preview">
          <CategoryBadge
            category={{ id: initial?.id ?? '', name, emoji: firstGrapheme(emoji) || '🏷️', color, order: 0, archived: false }}
            size={64}
          />
        </div>
        <label class="field">
          <span>{t('Название', 'Name', 'Nome')}</span>
          <input type="text" value={name} maxLength={30} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <label class="field">
          <span>{t('Эмодзи', 'Emoji', 'Emoji')}</span>
          <input
            type="text"
            value={emoji}
            placeholder={t('Переключи клавиатуру на эмодзи', 'Switch to the emoji keyboard', 'Passa alla tastiera emoji')}
            onInput={(e) => {
              const input = e.target as HTMLInputElement;
              const next = lastGrapheme(input.value);
              input.value = next;
              setEmoji(next);
            }}
          />
        </label>
        <div class="field">
          <span>{t('Цвет', 'Color', 'Colore')}</span>
          <div class="swatches">
            {CATEGORY_COLORS.map((c) => (
              <button
                key={c}
                class={`swatch ${c === color ? 'is-on' : ''}`}
                style={{ background: c }}
                onClick={() => setColor(c)}
                aria-label={`${t('Цвет', 'Color', 'Colore')} ${c}`}
                aria-pressed={c === color}
              />
            ))}
          </div>
        </div>
        {initial && (
          <button class="btn btn-danger-plain" onClick={archive}>
            {t('Убрать в архив', 'Archive category', 'Archivia categoria')}
          </button>
        )}
      </div>
    </div>
  );
}
