import { useState } from 'preact/hooks';
import type { Category, Template } from '../db/db';
import { addExpenseFromTemplate, allTemplates, deleteExpense, deleteTemplate, expensesBetween, moveTemplate, saveTemplate } from '../db/repo';
import { evalAmount, formatMoney, minorToInput, RUB } from '../lib/money';
import { categoryName, language, t } from '../lib/i18n';
import { currencyName } from '../lib/rates';
import { addDays } from '../lib/dates';
import { frequentPairs, type Suggestion } from '../lib/stats';
import { useLive, useToday } from '../lib/hooks';
import { CategoryBadge } from './common';
import { useInputCurrency } from './displayMoney';
import { CurrencyPicker } from './CurrencyPicker';
import { showToast } from './toast';
import { IconBack, IconDown, IconUp } from './icons';

const SUGGEST_WINDOW_DAYS = 90;

/** Шаблоны и подсказки для главной: шаблоны с архивными категориями прячем. */
export function useQuickEntries(categories: Map<string, Category>) {
  const today = useToday();
  return useLive(async () => {
    const templates = await allTemplates();
    const recent = await expensesBetween(addDays(today, -SUGGEST_WINDOW_DAYS), addDays(today, 1));
    return {
      templates: templates.filter((t) => categories.get(t.categoryId) && !categories.get(t.categoryId)!.archived),
      suggestions: frequentPairs(recent, templates, categories),
    };
  }, [today, categories]);
}

/** Шаблон без собственного названия следует за языком стандартной категории. */
export function templateName(template: Template, category?: Category) {
  return template.name === category?.name ? categoryName(category) : template.name;
}

// Когда ждём курс из сети, ещё одно нажатие не должно задвоить трату.
const pending = new Set<string>();

export async function recordTemplate(template: Template, category: Category, date: string) {
  const key = template.id || `${template.categoryId}|${template.currency}|${template.amount}`;
  if (pending.has(key)) return;
  pending.add(key);
  try {
    const created = await addExpenseFromTemplate(template, category, date);
    const label = created.note ? `${created.note} · ${categoryName(category)}` : categoryName(category);
    showToast(`${formatMoney(created.amount, created.currency)} · ${label}`, {
      action: t('Отменить', 'Undo', 'Annulla'),
      onAction: () => void deleteExpense(created.id),
    });
  } catch (err) {
    showToast(err instanceof Error ? err.message : t('Не удалось записать трату', 'Could not save expense', 'Impossibile salvare la spesa'));
  } finally {
    pending.delete(key);
  }
}

export function suggestionAsTemplate(s: Suggestion, category: Category): Template {
  return { id: '', name: category.name, amount: s.amount, currency: s.currency ?? RUB, categoryId: s.categoryId, order: 0 };
}

// ---------- экран «Шаблоны» в настройках ----------

type FormState = { mode: 'new'; preset?: Template } | { mode: 'edit'; template: Template };

export function Templates({
  categories,
  categoryList,
  onBack,
}: {
  categories: Map<string, Category>;
  categoryList: Category[];
  onBack: () => void;
}) {
  const [form, setForm] = useState<FormState | null>(null);
  const templates = useLive(() => allTemplates(), []);
  const quick = useQuickEntries(categories);
  if (!templates) return null;

  return (
    <div class="screen-body">
      <header class="nav-head">
        <button class="link nav-back" onClick={onBack}>
          <IconBack size={20} /> {t('Настройки', 'Settings', 'Impostazioni')}
        </button>
        <h1 class="nav-title">{t('Шаблоны', 'Templates', 'Modelli')}</h1>
      </header>
      <p class="footnote lead">
        {t(
          'Нажми на шаблон на главной, чтобы записать трату за сегодня.',
          'Tap a template on Home to record an expense for today.',
          'Tocca un modello nella schermata iniziale per aggiungere una spesa di oggi.',
        )}
      </p>

      {templates.length > 0 && (
        <div class="card">
          {templates.map((template, i) => {
            const c = categories.get(template.categoryId);
            const name = templateName(template, c);
            return (
              <div class="row" key={template.id}>
                <button class="row-tap" onClick={() => setForm({ mode: 'edit', template })}>
                  <CategoryBadge category={c} size={32} />
                  <span class="row-main">
                    <span class="row-title">{name}</span>
                    <span class="row-sub">
                      {categoryName(c)}
                      {c?.archived ? t(' · категория в архиве', ' · archived category', ' · categoria archiviata') : ''}
                    </span>
                  </span>
                  <span class="row-amount num">{formatMoney(template.amount, template.currency)}</span>
                </button>
                <button
                  class="icon-btn"
                  disabled={i === 0}
                  onClick={() => moveTemplate(template.id, -1)}
                  aria-label={`${t('Поднять', 'Move up', 'Sposta su')} ${name}`}
                >
                  <IconUp size={20} />
                </button>
                <button
                  class="icon-btn"
                  disabled={i === templates.length - 1}
                  onClick={() => moveTemplate(template.id, 1)}
                  aria-label={`${t('Опустить', 'Move down', 'Sposta giù')} ${name}`}
                >
                  <IconDown size={20} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      <button class="btn btn-plain" onClick={() => setForm({ mode: 'new' })}>
        + {t('Новый шаблон', 'New template', 'Nuovo modello')}
      </button>

      {quick && quick.suggestions.length > 0 && (
        <section class="group">
          <h3 class="group-head">
            <span>{t('Часто повторяются', 'Frequent expenses', 'Spese frequenti')}</span>
          </h3>
          <div class="card">
            {quick.suggestions.map((s) => {
              const c = categories.get(s.categoryId)!;
              return (
                <div class="row" key={`${s.categoryId}|${s.amount}|${s.currency}`}>
                  <CategoryBadge category={c} size={32} />
                  <span class="row-main">
                    <span class="row-title">
                      {categoryName(c)} · <span class="num">{formatMoney(s.amount, s.currency)}</span>
                    </span>
                    <span class="row-sub">{t(`${s.count} раз за 3 месяца`, `${s.count} times in 3 months`, `${s.count} volte in 3 mesi`)}</span>
                  </span>
                  <button class="link strong" onClick={() => setForm({ mode: 'new', preset: suggestionAsTemplate(s, c) })}>
                    {t('Добавить', 'Add', 'Aggiungi')}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {form && <TemplateForm state={form} categoryList={categoryList} onClose={() => setForm(null)} />}
    </div>
  );
}

export function TemplateForm({ state, categoryList, onClose }: { state: FormState; categoryList: Category[]; onClose: () => void }) {
  const initial = state.mode === 'edit' ? state.template : (state.preset ?? null);
  const inputCurrency = useInputCurrency();
  const [currency, setCurrency] = useState(initial?.currency ?? inputCurrency);
  const [picker, setPicker] = useState(false);
  const initialCategory = categoryList.find((c) => c.id === initial?.categoryId);
  const [name, setName] = useState(initial ? templateName(initial, initialCategory) : '');
  const [amountText, setAmountText] = useState(initial ? minorToInput(initial.amount).replace(',', language() === 'en' ? '.' : ',') : '');
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '');
  const [error, setError] = useState<string | null>(null);
  const editingId = state.mode === 'edit' ? state.template.id : undefined;
  const title = editingId ? t('Шаблон', 'Template', 'Modello') : t('Новый шаблон', 'New template', 'Nuovo modello');
  const visible = categoryList.filter((c) => !c.archived || c.id === categoryId);

  const save = async () => {
    const amount = evalAmount(amountText.replace(/\s/g, ''));
    const category = categoryList.find((c) => c.id === categoryId);
    if (amount === null || amount <= 0 || !Number.isSafeInteger(amount)) {
      return setError(t('Введи сумму больше нуля', 'Enter an amount greater than zero', 'Inserisci un importo maggiore di zero'));
    }
    if (!category) return setError(t('Выбери категорию', 'Choose a category', 'Scegli una categoria'));
    const clean = name.trim();
    const autoName = initial && initial.name === initialCategory?.name && clean === categoryName(initialCategory);
    await saveTemplate({ id: editingId, name: autoName || !clean ? category.name : clean, amount, categoryId, currency });
    onClose();
  };

  const remove = async () => {
    if (!editingId) return;
    await deleteTemplate(editingId);
    onClose();
    showToast(t('Шаблон удалён', 'Template deleted', 'Modello eliminato'));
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
        <label class="field">
          <span>{t('Название', 'Name', 'Nome')}</span>
          <input
            type="text"
            value={name}
            maxLength={24}
            placeholder={t('Например, Кофе', 'e.g. Coffee', 'Ad esempio, Caffè')}
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
          />
        </label>
        <label class="field">
          <span>
            {t('Сумма', 'Amount', 'Importo')} · {currency}
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={amountText}
            placeholder="0"
            onInput={(e) => {
              setError(null);
              setAmountText((e.target as HTMLInputElement).value);
            }}
          />
        </label>
        <div class="field">
          <span>{t('Валюта', 'Currency', 'Valuta')}</span>
          <button class="row card" onClick={() => setPicker(true)}>
            <span class="row-main row-title">{currencyName(currency)}</span>
            <span class="row-value">{currency} ›</span>
          </button>
        </div>
        <div class="field">
          <span>{t('Категория', 'Category', 'Categoria')}</span>
          <div class="cat-grid cat-grid-static">
            {visible.map((c) => (
              <button
                key={c.id}
                class={`cat-cell ${c.id === categoryId ? 'is-on' : ''}`}
                onClick={() => {
                  setError(null);
                  setCategoryId(c.id);
                }}
              >
                <CategoryBadge category={c} />
                <span class="cat-name">{categoryName(c)}</span>
              </button>
            ))}
          </div>
        </div>
        {error && (
          <div class="hint is-error" role="alert">
            {error}
          </div>
        )}
        {editingId && (
          <button class="btn btn-danger-plain" onClick={remove}>
            {t('Удалить шаблон', 'Delete template', 'Elimina modello')}
          </button>
        )}
      </div>
      {picker && <CurrencyPicker value={currency} onPick={setCurrency} onClose={() => setPicker(false)} />}
    </div>
  );
}
