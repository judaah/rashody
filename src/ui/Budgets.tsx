import { useState } from 'preact/hooks';
import type { Category } from '../db/db';
import { allBudgets, expensesOfMonth, setBudget } from '../db/repo';
import { evalAmount, minorToInput, RUB } from '../lib/money';
import { formatRate, toRub } from '../lib/rates';
import { categoryName, language, t } from '../lib/i18n';
import { formatMonth, monthOf } from '../lib/dates';
import { activeBudgets, budgetState, budgetTotal, sumByCategory, type BudgetState } from '../lib/stats';
import { useLive, useToday } from '../lib/hooks';
import { CategoryBadge } from './common';
import { useMoney } from './displayMoney';
import { IconBack, IconChevron } from './icons';

/** Полоска бюджета: цвет заливки — состояние, дорожка — светлый тон того же цвета. */
export function BudgetMeter({ state }: { state: BudgetState }) {
  const labels = {
    ok: t('В пределах бюджета', 'Within budget', 'Entro il budget'),
    warn: t('Бюджет почти исчерпан', 'Close to the limit', 'Limite quasi raggiunto'),
    over: t('Перерасход', 'Over budget', 'Budget superato'),
  };
  return (
    <span
      class={`meter level-${state.level}`}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(Math.round(state.ratio * 100), 100)}
      aria-valuetext={`${Math.round(state.ratio * 100)}%`}
      aria-label={labels[state.level]}
    >
      <span style={{ width: `${Math.min(state.ratio, 1) * 100}%` }} />
    </span>
  );
}

/** «осталось 3 200 ₽» / «перерасход 1 200 ₽» — текст рядом с полоской, чтобы смысл не держался на цвете. */
export function budgetCaption(state: BudgetState, fmt: (minor: number) => string, withLimit = true): string {
  const value = fmt(Math.abs(state.left));
  if (state.left < 0) return t(`перерасход ${value}`, `${value} over budget`, `${value} oltre il limite`);
  const left = t(`осталось ${value}`, `${value} left`, `${value} disponibili`);
  return withLimit ? `${left} ${t('из', 'of', 'su')} ${fmt(state.limit)}` : left;
}

interface BudgetDraft {
  category: Category;
  current: number | null;
  spent: number;
  money: ReturnType<typeof useMoney>;
}

export function Budgets({
  categoryList,
  categories,
  onBack,
}: {
  categoryList: Category[];
  categories: Map<string, Category>;
  onBack: () => void;
}) {
  const money = useMoney();
  const today = useToday();
  const ym = monthOf(today);
  const [editing, setEditing] = useState<BudgetDraft | null>(null);
  const data = useLive(async () => ({ budgets: await allBudgets(), month: await expensesOfMonth(ym) }), [ym]);
  if (!data) return null;

  const sums = sumByCategory(data.month, money.amount);
  const budgets = activeBudgets(data.budgets, categories).map((b) => ({ ...b, limit: money.convert(b.limit) }));
  const limits = new Map(budgets.map((b) => [b.categoryId, b.limit]));
  const total = budgetTotal(budgets, sums);
  const active = categoryList.filter((c) => !c.archived);

  return (
    <div class="screen-body">
      <header class="nav-head">
        <button class="link nav-back" onClick={onBack}>
          <IconBack size={20} /> {t('Настройки', 'Settings', 'Impostazioni')}
        </button>
        <h1 class="nav-title">{t('Бюджеты', 'Budgets', 'Budget')}</h1>
      </header>
      <p class="footnote lead">
        {t(
          'Выбери категорию, чтобы задать лимит на месяц. На 80% полоска станет жёлтой, при перерасходе красной.',
          'Choose a category to set a monthly limit. The bar turns yellow at 80% and red over the limit.',
          'Scegli una categoria per impostare un limite mensile. La barra diventa gialla all’80% e rossa oltre il limite.',
        )}
      </p>

      {total && (
        <div class="card budget-card">
          <div class="budget-line">
            <span>
              {t('Общий лимит', 'Total budget', 'Budget totale')} · {formatMonth(ym, ym)}
            </span>
            <b>{money.fmtDisplay(total.limit)}</b>
          </div>
          <BudgetMeter state={total} />
          <div class="row-sub">
            {t('Потрачено', 'Spent', 'Spese')} {money.fmtDisplay(total.spent)} · {budgetCaption(total, money.fmtDisplay, false)}
          </div>
        </div>
      )}

      <div class="card">
        {active.map((c) => {
          const limit = limits.get(c.id);
          const spent = Math.max(0, sums.get(c.id) ?? 0);
          const state = limit !== undefined ? budgetState(spent, limit) : null;
          return (
            <button class="row cat-row" key={c.id} onClick={() => setEditing({ category: c, current: limit ?? null, spent, money })}>
              <CategoryBadge category={c} size={32} />
              <span class="row-main">
                <span class="row-title">{categoryName(c)}</span>
                {state ? (
                  <>
                    <BudgetMeter state={state} />
                    <span class="row-sub">{budgetCaption(state, money.fmtDisplay, false)}</span>
                  </>
                ) : (
                  <span class="row-sub">
                    {t('За месяц', 'This month', 'Questo mese')} {money.fmtDisplay(spent)}
                  </span>
                )}
              </span>
              <span class="row-value">{limit !== undefined ? money.fmtDisplay(limit) : t('без лимита', 'No limit', 'Nessun limite')}</span>
              <IconChevron size={18} />
            </button>
          );
        })}
      </div>

      {editing && <BudgetForm {...editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function BudgetForm({ category, current, spent, money, onClose }: BudgetDraft & { onClose: () => void }) {
  const initial = current !== null ? minorToInput(current) : '';
  const [text, setText] = useState(language() === 'en' ? initial.replace(',', '.') : initial);
  const [error, setError] = useState<string | null>(null);
  const title = t('Бюджет', 'Budget', 'Budget');

  const save = async () => {
    const trimmed = text.replace(/\s/g, '');
    if (trimmed === '') {
      await setBudget(category.id, null);
      return onClose();
    }
    const limit = evalAmount(trimmed);
    // Не меняем исходные копейки из-за округления при открытии и закрытии без правок.
    if (limit !== null && limit === current) return onClose();
    const rub = limit === null ? 0 : toRub(limit, money.rate);
    if (limit === null || !Number.isSafeInteger(limit) || !Number.isSafeInteger(rub) || rub <= 0) {
      return setError(
        t(
          'Введи сумму от одной копейки в пересчёте на рубли или оставь поле пустым.',
          'Enter an amount worth at least 0.01 RUB or leave the field empty.',
          'Inserisci un importo equivalente ad almeno 0,01 RUB o lascia il campo vuoto.',
        ),
      );
    }
    await setBudget(category.id, rub);
    onClose();
  };

  return (
    <div class="sheet" role="dialog" aria-modal="true" aria-label={`${title} · ${categoryName(category)}`}>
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
          <CategoryBadge category={category} size={64} />
          <div class="form-preview-title">{categoryName(category)}</div>
          <div class="row-sub">
            {t('Потрачено за месяц', 'Spent this month', 'Spese del mese')} · {money.fmtDisplay(spent)}
          </div>
        </div>
        <label class="field">
          <span>
            {t('Лимит в месяц', 'Monthly limit', 'Limite mensile')} · {money.code}
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={text}
            placeholder={t('Без лимита', 'No limit', 'Nessun limite')}
            onInput={(e) => {
              setError(null);
              setText((e.target as HTMLInputElement).value);
            }}
            onKeyDown={(e) => e.key === 'Enter' && void save()}
          />
        </label>
        {money.code !== RUB && (
          <p class="footnote">
            {t('Лимит сохраняется в рублях.', 'Limits are saved in rubles.', 'Il limite viene salvato in rubli.')}{' '}
            {formatRate(money.rate, money.code)}
          </p>
        )}
        {error && (
          <div class="hint is-error" role="alert">
            {error}
          </div>
        )}
        {current !== null && (
          <button
            class="btn btn-danger-plain"
            onClick={async () => {
              await setBudget(category.id, null);
              onClose();
            }}
          >
            {t('Убрать лимит', 'Remove limit', 'Rimuovi limite')}
          </button>
        )}
      </div>
    </div>
  );
}
