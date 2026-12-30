import { useState } from 'preact/hooks';
import type { Category, Expense } from '../db/db';
import { db } from '../db/db';
import { allBudgets, getSetting, SETTING_LAST_BACKUP } from '../db/repo';
import { scopedFirstDate, scopedMonth, scopedRecent, type OwnedExpense, type Scope } from '../db/scope';
import { categoryName, expenseCount, t } from '../lib/i18n';
import { formatMoney, RUB } from '../lib/money';
import { daysBetween, formatMonth, monthOf, monthRange } from '../lib/dates';
import { useLive, useToday } from '../lib/hooks';
import { needsBackupReminder } from '../lib/backup';
import { activeBudgets, budgetState, budgetTotal, dailyAllowance, sumByCategory } from '../lib/stats';
import { CategoryBadge, DayGroups } from './common';
import { BudgetMeter, budgetCaption } from './Budgets';
import { recordTemplate, suggestionAsTemplate, TemplateForm, templateName, useQuickEntries } from './Templates';
import { saveBackupFile } from './files';
import { IconDown, IconPlus, IconQr, IconWallet } from './icons';
import { CurrencyPicker } from './CurrencyPicker';
import { LanguagePicker } from './LanguagePicker';
import { chooseCurrency, SETTING_DISPLAY_CURRENCY, useMoney, useRequestedCurrency } from './displayMoney';

const RECENT_LIMIT = 15;

export function Home({
  categories,
  categoryList,
  onOpen,
  onOpenCategory,
  onShowHistory,
  onScanReceipt,
  onAdd,
  scope,
  partnerName,
  partnerMark,
}: {
  categories: Map<string, Category>;
  categoryList: Category[];
  onOpen: (e: Expense | OwnedExpense) => void;
  onOpenCategory: (categoryId: string) => void;
  onShowHistory: () => void;
  onScanReceipt: () => void;
  onAdd: () => void;
  scope: Scope;
  partnerName: string;
  partnerMark: string;
}) {
  const money = useMoney();
  const today = useToday();
  const ym = monthOf(today);
  const [templateForm, setTemplateForm] = useState(false);
  const requested = useRequestedCurrency();
  const [picker, setPicker] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const month = useLive(() => scopedMonth(ym, scope), [ym, scope]);
  const recent = useLive(() => scopedRecent(RECENT_LIMIT, scope), [scope]);
  // Шаблоны, бюджет и быстрая запись — про мои траты, в других режимах их не показываем.
  const mine = scope === 'me';
  const quick = useQuickEntries(categories);
  const meta = useLive(async () => {
    const firstCreated = await db.expenses.orderBy('createdAt').first();
    const lastBackup = await getSetting<number | null>(SETTING_LAST_BACKUP, null);
    return {
      backupDue: needsBackupReminder(lastBackup, firstCreated?.createdAt ?? null),
      firstDate: await scopedFirstDate(scope),
      budgets: mine ? await allBudgets() : [],
    };
  }, [scope]);

  if (!month || !recent || !meta) return null;

  const total = money.sum(month);
  const todayTotal = money.sum(month.filter((e) => e.date === today));
  const myTotal = scope === 'together' ? money.sum(month.filter((e) => e.owner === 'me')) : 0;
  const [monthStart] = monthRange(ym);
  const countFrom = meta.firstDate && meta.firstDate > monthStart ? meta.firstDate : monthStart;
  const trackedDays = daysBetween(countFrom, today) + 1;
  const perDay = trackedDays >= 2 && total > 0 ? Math.round(total / trackedDays) : null;
  const fmt = money.fmtDisplay;
  const sums = sumByCategory(month, money.amount);
  const budgets = activeBudgets(meta.budgets, categories).map((b) => ({ ...b, limit: money.convert(b.limit) }));
  const limits = new Map(budgets.map((b) => [b.categoryId, b.limit]));
  const budget = budgetTotal(budgets, sums);

  const ids = new Set([...sums.keys(), ...limits.keys()]);
  const ranking = [...ids].map((id) => [id, sums.get(id) ?? 0] as const).sort((a, b) => b[1] - a[1]);
  const positive = ranking.reduce((sum, [, value]) => sum + Math.max(0, value), 0);
  const empty = recent.length === 0;
  const together = scope === 'together';
  const mainValue = fmt(total);

  return (
    <div class="screen-body home">
      <div class="home-title">
        <h1 class="screen-title">{t('Расходы', 'Expenses', 'Spese')}</h1>
        <LanguagePicker compact />
      </div>
      <header class="hero">
        <svg class="hero-waves" viewBox="0 0 320 180" preserveAspectRatio="none" aria-hidden="true">
          {Array.from({ length: 19 }, (_, i) => (
            <path key={i} d={`M${50 - i * 4} 194 C ${248 - i * 3} ${160 - i * 10}, ${218 + i * 3} ${-22 + i * 10}, 340 ${2 + i * 6}`} />
          ))}
        </svg>
        <div class="hero-month">
          <span>{formatMonth(ym)}</span>
          <button
            class="hero-code"
            aria-label={t('Валюта итогов', 'Totals currency', 'Valuta dei totali') + ' · ' + money.code}
            onClick={() => setPicker(true)}
          >
            {money.code} <IconDown size={17} />
          </button>
        </div>
        <div class="hero-total num" data-testid="month-total" style={{ '--digits': Math.max(10, mainValue.length) }}>
          {mainValue}
        </div>
        <div class="hero-stats">
          <div>
            <span>{together ? t('Я', 'Me', 'Io') : t('Сегодня', 'Today', 'Oggi')}</span>
            <b>{fmt(together ? myTotal : todayTotal)}</b>
          </div>
          <div>
            <span>
              {together
                ? partnerName
                : perDay !== null
                  ? t('В среднем в день', 'Daily average', 'Media al giorno')
                  : t('За месяц', 'This month', 'Questo mese')}
            </span>
            <b>{together ? fmt(total - myTotal) : perDay !== null ? fmt(perDay) : expenseCount(month.length)}</b>
          </div>
        </div>
      </header>
      {requested !== money.code && (
        <p class="footnote" role="status">
          {t(
            `Нет курса ${requested}. Временно показываем итоги в рублях.`,
            `No ${requested} rate yet. Totals are in rubles for now.`,
            `Cambio ${requested} non disponibile. Totali provvisori in rubli.`,
          )}
        </p>
      )}

      {quick && mine && (
        <div class="chips-scroll quick-row" aria-label={t('Быстрая запись', 'Quick entry', 'Inserimento rapido')}>
          <button class="chip quick-chip chip-scan" onClick={onScanReceipt}>
            <IconQr size={18} /> {t('Сканировать чек', 'Scan receipt', 'Scansiona scontrino')}
          </button>
          {quick.templates.map((item) => {
            const c = categories.get(item.categoryId)!;
            return (
              <button key={item.id} class="chip quick-chip" onClick={() => void recordTemplate(item, c, today)}>
                <span aria-hidden="true">{c.emoji}</span> {templateName(item, c)} <b class="num">{formatMoney(item.amount, item.currency)}</b>
              </button>
            );
          })}
          {quick.suggestions.map((s) => {
            const c = categories.get(s.categoryId)!;
            return (
              <button
                key={`${s.categoryId}|${s.amount}|${s.currency ?? RUB}`}
                class="chip quick-chip chip-suggest"
                aria-label={t('Записать', 'Add', 'Aggiungi') + ' ' + formatMoney(s.amount, s.currency) + ' · ' + categoryName(c)}
                onClick={() => void recordTemplate(suggestionAsTemplate(s, c), c, today)}
              >
                <span aria-hidden="true">{c.emoji}</span> <b class="num">{formatMoney(s.amount, s.currency)}</b>
              </button>
            );
          })}
          <button class="chip quick-chip chip-add" onClick={() => setTemplateForm(true)}>
            <IconPlus size={18} /> {t('Шаблон', 'Template', 'Modello')}
          </button>
        </div>
      )}

      {budget && (
        <div class="card budget-card">
          <div class="budget-line">
            <span>
              {budget.left >= 0 ? t('Осталось по бюджету', 'Budget left', 'Budget residuo') : t('Перерасход', 'Over budget', 'Oltre il budget')}
            </span>
            <b class={budget.left < 0 ? 'danger' : ''}>{fmt(Math.abs(budget.left))}</b>
          </div>
          <BudgetMeter state={budget} />
          <div class="row-sub">
            {t('Потрачено', 'Spent', 'Spese')} {fmt(budget.spent)} {t('из', 'of', 'su')} {fmt(budget.limit)}
            {budget.left > 0 && (
              <>
                {' '}
                · ≈ {fmt(dailyAllowance(budget.left, today, 1))} {t('в день', 'per day', 'al giorno')}
              </>
            )}
          </div>
        </div>
      )}

      {meta.backupDue && mine && (
        <div class="banner">
          <div>
            {t(
              'Пора сохранить резервную копию на случай потери телефона.',
              'Back up your expenses in case you lose your phone.',
              'Fai un backup delle spese in caso di smarrimento del telefono.',
            )}
          </div>
          <button class="btn btn-small" onClick={() => void saveBackupFile()}>
            {t('Сохранить', 'Back up', 'Salva')}
          </button>
        </div>
      )}

      {ranking.length > 0 && (
        <section class="group">
          <h2 class="group-head section-title">
            <span>{t('По категориям', 'By category', 'Per categoria')}</span>
            {ranking.length > 4 && (
              <button class="link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? t('Свернуть', 'Show less', 'Riduci') : t('Все', 'All', 'Tutte') + ' · ' + ranking.length}
              </button>
            )}
          </h2>
          <div class="card">
            {(expanded ? ranking : ranking.slice(0, 4)).map(([id, sum]) => {
              const c = categories.get(id);
              const limit = limits.get(id);
              const state = limit !== undefined ? budgetState(Math.max(0, sum), limit) : null;
              return (
                <button class="row cat-row" key={id} onClick={() => onOpenCategory(id)}>
                  <CategoryBadge category={c} size={38} />
                  <span class="row-main">
                    <span class="row-title">{categoryName(c)}</span>
                    {state ? (
                      <>
                        <BudgetMeter state={state} />
                        <span class="row-sub">{budgetCaption(state, fmt, false)}</span>
                      </>
                    ) : sum > 0 ? (
                      <span class="bar">
                        <span style={{ width: `${(sum / positive) * 100}%`, background: c?.color }} />
                      </span>
                    ) : sum < 0 ? (
                      <span class="row-sub">{t('Возврат', 'Refund', 'Rimborso')}</span>
                    ) : null}
                  </span>
                  <span class={`row-amount num ${sum < 0 ? 'is-refund' : ''}`}>{fmt(sum)}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {empty ? (
        <section class="card welcome">
          <span class="welcome-icon">
            <IconWallet size={30} />
          </span>
          <h2>{t('Пока нет трат', 'No expenses yet', 'Nessuna spesa')}</h2>
          {scope === 'partner' ? (
            <p>
              {t(
                'Здесь появятся траты партнёра после синхронизации.',
                'Your partner’s expenses will appear here after syncing.',
                'Qui vedrai le spese del partner dopo la sincronizzazione.',
              )}
            </p>
          ) : (
            <>
              <p>
                {t(
                  'Введи сумму и выбери категорию. Итоги за день и месяц появятся здесь.',
                  'Enter an amount and choose a category to see your daily and monthly totals.',
                  'Inserisci un importo e scegli una categoria per vedere i totali giornalieri e mensili.',
                )}
              </p>
              <button class="btn" onClick={onAdd}>
                {t('Добавить первую трату', 'Add your first expense', 'Aggiungi la prima spesa')}
              </button>
            </>
          )}
        </section>
      ) : (
        <>
          <h2 class="group-head section-title recent-title">
            <span>{t('Последние траты', 'Recent expenses', 'Spese recenti')}</span>
            <button class="link" onClick={onShowHistory}>
              {t('Вся история', 'View all', 'Vedi tutte')}
            </button>
          </h2>
          <DayGroups expenses={recent} categories={categories} today={today} onOpen={onOpen} partnerMark={together ? partnerMark : undefined} />
        </>
      )}
      {templateForm && <TemplateForm state={{ mode: 'new' }} categoryList={categoryList} onClose={() => setTemplateForm(false)} />}
      {picker && (
        <CurrencyPicker
          value={requested}
          onPick={(code) => void chooseCurrency(SETTING_DISPLAY_CURRENCY, code)}
          onClose={() => setPicker(false)}
        />
      )}
    </div>
  );
}
