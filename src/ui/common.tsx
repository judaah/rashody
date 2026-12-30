import { CategorySymbol } from './CategorySymbol';
import type { PartnerAmount } from '../db/currencyFix';
import type { Category, Expense } from '../db/db';
import { formatMoney } from '../lib/money';
import { categoryName, t } from '../lib/i18n';
import { formatDay } from '../lib/dates';
import { useMoney } from './displayMoney';

/** size не задан — размер берётся из CSS (так сетка ввода ужимается на маленьких экранах). */
export function CategoryBadge({ category, size }: { category?: Category; size?: number }) {
  const dims = size ? { width: size, height: size, fontSize: size * 0.5 } : {};
  return (
    <span class="cat-badge" style={{ ...dims, '--cat': category?.color ?? '#8e8e93' }} aria-hidden="true">
      <CategorySymbol category={category} />
    </span>
  );
}

/** У трат партнёра в режиме «Вместе» — его инициал на значке категории. */
export function ExpenseRow({
  expense,
  category,
  onClick,
  ownerMark,
}: {
  expense: PartnerAmount;
  category?: Category;
  onClick: () => void;
  ownerMark?: string;
}) {
  const money = useMoney();
  return (
    <button class="row expense-row" onClick={onClick}>
      <span class="badge-wrap">
        <CategoryBadge category={category} size={40} />
        {ownerMark && (
          <span class="owner-mark" aria-label={t('Трата партнёра', 'Partner’s expense', 'Spesa del partner')}>
            {ownerMark}
          </span>
        )}
      </span>
      <span class="row-main">
        <span class="row-title">{categoryName(category)}</span>
        {expense.note && <span class="row-sub">{expense.note}</span>}
      </span>
      <span class={`row-amount ${expense.amount < 0 ? 'is-refund' : ''}`}>
        {expense.pendingRate ? (
          <>
            {formatMoney(expense.amount, 'EUR')}
            <span class="row-sub">{t('Ждём курс', 'Rate pending', 'In attesa del cambio')}</span>
          </>
        ) : (
          <>
            {money.fmtDisplay(money.amount(expense))}
            {expense.currency !== money.code && <span class="row-sub">{formatMoney(expense.amount, expense.currency)}</span>}
          </>
        )}
      </span>
    </button>
  );
}

/** Список трат, сгруппированный по дням, с итогом за день. Ожидает траты от новых к старым. */
export function DayGroups<T extends Expense & { owner?: 'me' | 'partner' }>({
  expenses,
  categories,
  today,
  onOpen,
  partnerMark,
}: {
  expenses: T[];
  categories: Map<string, Category>;
  today: string;
  onOpen: (e: T) => void;
  /** Инициал партнёра — показывается на его тратах; не задан — не показывается. */
  partnerMark?: string;
}) {
  const money = useMoney();
  const groups: Array<{ date: string; items: T[]; total: number }> = [];
  for (const e of expenses) {
    let g = groups[groups.length - 1];
    if (!g || g.date !== e.date) {
      g = { date: e.date, items: [], total: 0 };
      groups.push(g);
    }
    g.items.push(e);
    g.total += money.amount(e);
  }
  return (
    <>
      {groups.map((g) => (
        <section class="group day-section" key={g.date}>
          <h3 class="group-head">
            <span>{formatDay(g.date, today)}</span>
            <span class="num">{money.fmtDisplay(g.total)}</span>
          </h3>
          <div class="card">
            {g.items.map((e) => (
              <ExpenseRow
                key={`${e.owner ?? 'me'}:${e.id}`}
                expense={e}
                category={categories.get(e.categoryId)}
                onClick={() => onOpen(e)}
                ownerMark={e.owner === 'partner' ? partnerMark : undefined}
              />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

export function EuroNotice({ items }: { items: PartnerAmount[] }) {
  if (!items.some((e) => e.pendingRate)) return null;
  return (
    <p role="status" class="footnote danger">
      {t(
        'Итог неполный. Траты с пометкой «Ждём курс» добавятся автоматически, когда загрузится курс евро.',
        'Partial total. Expenses marked “Rate pending” will be included automatically when the euro rate loads.',
        'Totale parziale. Le spese in attesa del cambio saranno incluse automaticamente quando il cambio euro sarà disponibile.',
      )}
    </p>
  );
}

export function EmptyState({ title, text }: { title: string; text: string }) {
  return (
    <div class="empty">
      <div class="empty-title">{title}</div>
      <div class="empty-text">{text}</div>
    </div>
  );
}
