import { CategorySymbol } from './CategorySymbol';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Category, Expense } from '../db/db';
import { scopedMonth, scopedSearch, type OwnedExpense, type Scope } from '../db/scope';
import { formatMonth, monthOf, shiftMonth } from '../lib/dates';
import { categoryName, t } from '../lib/i18n';
import { useLive, useToday } from '../lib/hooks';
import { EuroNotice, DayGroups, EmptyState } from './common';
import { useMoney } from './displayMoney';
import { IconBack, IconChevron, IconSearch } from './icons';

export function History({
  categories,
  categoryList,
  initialCategory,
  initialMonth,
  onOpen,
  scope,
  partnerMark,
}: {
  categories: Map<string, Category>;
  categoryList: Category[];
  initialCategory: string | null;
  initialMonth: string | null;
  onOpen: (e: Expense | OwnedExpense) => void;
  scope: Scope;
  partnerMark: string;
}) {
  const today = useToday();
  const currentYm = monthOf(today);
  const [ym, setYm] = useState(initialMonth ?? currentYm);
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(initialCategory);
  const selected = useRef<HTMLButtonElement>(null);

  // При переходе из отчёта выбранная категория может быть далеко за краем экрана.
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [categoryId]);

  const money = useMoney();
  const search = query.trim();
  const searching = search !== '';
  const result = useLive(
    async () => ({
      search,
      ym,
      scope,
      items: searching ? await scopedSearch(search, scope, categories) : await scopedMonth(ym, scope),
    }),
    [search, ym, categories, scope],
  );
  const items = result?.scope === scope && result.ym === ym && result.search === search ? result.items : undefined;
  const shown = (items ?? []).filter((e) => !categoryId || e.categoryId === categoryId);
  const total = money.sum(shown);
  const used = new Set(items?.map((e) => e.categoryId));
  const searchLabel = t('Поиск по заметкам и категориям', 'Search notes and categories', 'Cerca nelle note e categorie');

  return (
    <div class="screen-body history">
      <header class="screen-head">
        {searching ? (
          <div class="month-switch">
            <span class="month-title">
              {t('За всё время', 'All time', 'Tutto il periodo')} · {items ? shown.length : '…'}
            </span>
          </div>
        ) : (
          <div class="month-switch">
            <button
              class="icon-btn"
              onClick={() => setYm(shiftMonth(ym, -1))}
              aria-label={t('Предыдущий месяц', 'Previous month', 'Mese precedente')}
            >
              <IconBack />
            </button>
            <span class="month-title">{formatMonth(ym, currentYm)}</span>
            <button
              class="icon-btn"
              onClick={() => setYm(shiftMonth(ym, 1))}
              disabled={ym >= currentYm}
              aria-label={t('Следующий месяц', 'Next month', 'Mese successivo')}
            >
              <IconChevron />
            </button>
          </div>
        )}
        <div class="month-total" data-testid="history-total" aria-live="polite">
          {items ? money.fmtDisplay(total) : '…'}
        </div>
      </header>
      <EuroNotice items={shown} />

      <label class="search">
        <IconSearch size={18} />
        <input
          type="search"
          aria-label={searchLabel}
          placeholder={searchLabel}
          value={query}
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
        />
      </label>

      <div class="chips-scroll" role="group" aria-label={t('Категория', 'Category', 'Categoria')}>
        <button
          class={`chip ${categoryId === null ? 'is-on' : ''}`}
          aria-pressed={categoryId === null}
          ref={categoryId === null ? selected : undefined}
          onClick={() => setCategoryId(null)}
        >
          {t('Все', 'All', 'Tutte')}
        </button>
        {categoryList
          .filter((c) => !c.archived || c.id === categoryId || used.has(c.id))
          .map((c) => (
            <button
              key={c.id}
              ref={categoryId === c.id ? selected : undefined}
              aria-pressed={categoryId === c.id}
              class={`chip ${categoryId === c.id ? 'is-on' : ''}`}
              onClick={() => setCategoryId(categoryId === c.id ? null : c.id)}
            >
              <CategorySymbol category={c} /> {categoryName(c)}
            </button>
          ))}
      </div>

      {items && shown.length === 0 ? (
        <EmptyState
          title={searching ? t('Ничего не нашлось', 'No results', 'Nessun risultato') : t('Трат нет', 'No expenses', 'Nessuna spesa')}
          text={
            categoryId
              ? t(
                  'Попробуй другую категорию или выбери «Все».',
                  'Try another category or select All.',
                  'Prova un’altra categoria o seleziona Tutte.',
                )
              : searching
                ? t('Попробуй другое слово.', 'Try a different keyword.', 'Prova con un’altra parola.')
                : t('За этот месяц ничего не записано.', 'No expenses recorded this month.', 'Non ci sono spese per questo mese.')
          }
        />
      ) : (
        <DayGroups
          expenses={shown}
          categories={categories}
          today={today}
          onOpen={onOpen}
          partnerMark={scope === 'together' ? partnerMark : undefined}
        />
      )}
    </div>
  );
}
