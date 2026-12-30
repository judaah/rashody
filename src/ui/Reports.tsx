import { useState } from 'preact/hooks';
import type { Category } from '../db/db';
import { scopedBetween, type Scope } from '../db/scope';
import { OTHER_COLOR } from '../db/seed';
import { formatMonth, monthGenitive, monthOf, monthPrepositional, monthRange, monthShort, shiftMonth } from '../lib/dates';
import { categoryName, t } from '../lib/i18n';
import {
  comparePeriods,
  donutSegments,
  donutSlices,
  inRange,
  monthlyChart,
  monthsEndingAt,
  percentChange,
  REST_ID,
  sumByCategory,
  totalsByMonth,
} from '../lib/stats';
import { useLive, useToday } from '../lib/hooks';
import { EuroNotice, CategoryBadge, EmptyState } from './common';
import { useMoney } from './displayMoney';
import { IconBack, IconChevron } from './icons';

type Span = 6 | 12;

export function Reports({
  categories,
  onOpenCategory,
  scope,
}: {
  categories: Map<string, Category>;
  onOpenCategory: (categoryId: string, ym: string) => void;
  scope: Scope;
}) {
  const money = useMoney();
  const today = useToday();
  const currentYm = monthOf(today);
  const [ym, setYm] = useState(currentYm);
  const [span, setSpan] = useState<Span>(6);
  // Окно столбиков двигается только стрелками месяца — нажатие на столбик его не сдвигает.
  const [windowEnd, setWindowEnd] = useState(currentYm);
  const months = monthsEndingAt(windowEnd, span);

  const clampEnd = (m: string) => (m > currentYm ? currentYm : m);
  const goTo = (next: string) => {
    setYm(next);
    if (next > windowEnd) setWindowEnd(next);
    else if (next < months[0]) setWindowEnd(clampEnd(shiftMonth(next, span - 1)));
  };
  const changeSpan = (n: Span) => {
    setSpan(n);
    // Окно заканчивается как можно ближе к текущему месяцу, но выбранный остаётся внутри.
    setWindowEnd(clampEnd(shiftMonth(ym, n - 1)));
  };

  // Данные для сравнения нужны даже у первого столбика.
  const from = shiftMonth(months[0], -1);
  const result = useLive(
    async () => ({
      scope,
      from,
      windowEnd,
      data: await scopedBetween(monthRange(from)[0], monthRange(windowEnd)[1], scope),
    }),
    [from, windowEnd, scope],
  );
  if (result?.scope !== scope || result.from !== from || result.windowEnd !== windowEnd) return null;
  const { data } = result;

  const cmp = comparePeriods(ym, today);
  const monthExpenses = data.filter((e) => monthOf(e.date) === ym);
  const total = money.sum(monthExpenses);
  const current = data.filter((e) => inRange(e, cmp.current));
  const currentForCmp = money.sum(current);
  const previous = data.filter((e) => inRange(e, cmp.previous));
  const previousTotal = money.sum(previous);
  const change = percentChange(currentForCmp, previousTotal);

  const sums = sumByCategory(monthExpenses, money.amount);
  const currentSums = sumByCategory(current, money.amount);
  const prevSums = sumByCategory(previous, money.amount);
  const slices = donutSlices(sums, categories);
  const segments = donutSegments(slices, 1.4);
  const sliceColor = new Map<string, string>();
  for (const s of slices) for (const id of s.categoryIds) sliceColor.set(id, s.id === REST_ID ? OTHER_COLOR : s.color);
  const positiveTotal = slices.reduce((s, x) => s + x.value, 0);
  const rows = [...sums.entries()].sort((a, b) => b[1] - a[1]);

  const { columns, zero, average } = monthlyChart(months, totalsByMonth(data, money.amount), currentYm);

  const prevYm = shiftMonth(ym, -1);
  const prevMonth = formatMonth(prevYm, ym);
  const prevLabel = cmp.partial
    ? t(`за те же дни ${monthGenitive(prevYm)}`, `over the same days in ${prevMonth}`, `nello stesso periodo di ${prevMonth.toLowerCase()}`)
    : t(`в ${monthPrepositional(prevYm)}`, `in ${prevMonth}`, `a ${prevMonth.toLowerCase()}`);

  return (
    <div class="screen-body reports">
      <header class="screen-head">
        <div class="month-switch">
          <button
            class="icon-btn"
            onClick={() => goTo(shiftMonth(ym, -1))}
            aria-label={t('Предыдущий месяц', 'Previous month', 'Mese precedente')}
          >
            <IconBack />
          </button>
          <span class="month-title">{formatMonth(ym, currentYm)}</span>
          <button
            class="icon-btn"
            onClick={() => goTo(shiftMonth(ym, 1))}
            disabled={ym >= currentYm}
            aria-label={t('Следующий месяц', 'Next month', 'Mese successivo')}
          >
            <IconChevron />
          </button>
        </div>
        <div class="month-total" data-testid="report-total" aria-live="polite">
          {money.fmtDisplay(total)}
        </div>
        <div class="compare" data-testid="report-compare">
          {previous.length === 0 ? (
            <span class="muted">{t('Нет данных для сравнения', 'No data to compare', 'Nessun dato per il confronto')}</span>
          ) : (
            <>
              {change !== null && change !== 0 && (
                <span class={change > 0 ? 'danger' : 'good'}>
                  {change > 0 ? '▲' : '▼'} {Math.abs(change)}% ·{' '}
                </span>
              )}
              <span class="muted">
                {money.fmtDisplay(previousTotal)} {prevLabel}
              </span>
            </>
          )}
        </div>
      </header>
      <EuroNotice items={data} />

      {rows.length === 0 ? (
        <EmptyState
          title={t('Трат нет', 'No expenses', 'Nessuna spesa')}
          text={t(
            `В ${monthPrepositional(ym)} ничего не записано.`,
            `No expenses recorded in ${formatMonth(ym, currentYm)}.`,
            'Non ci sono spese per questo mese.',
          )}
        />
      ) : (
        <section class="card breakdown">
          {segments.length > 0 && (
            <div class="donut-wrap">
              <svg
                viewBox="0 0 120 120"
                class="donut"
                role="img"
                aria-label={t('Доли категорий за месяц', 'Monthly spending by category', 'Spese mensili per categoria')}
              >
                {segments.map((s) => (
                  <circle
                    key={s.id}
                    cx="60"
                    cy="60"
                    r="48"
                    fill="none"
                    stroke={s.color}
                    stroke-width="13"
                    pathLength={100}
                    stroke-dasharray={`${s.length} ${100 - s.length}`}
                    stroke-dashoffset={-s.offset}
                    transform="rotate(-90 60 60)"
                  />
                ))}
              </svg>
              <div class="donut-center">
                <div class="donut-value">{money.fmtDisplayCompact(positiveTotal)}</div>
                <div class="muted">{t('расходы', 'spending', 'spese')}</div>
              </div>
            </div>
          )}
          {segments.length > 0 && positiveTotal !== total && (
            <p class="footnote center">
              {t(
                'На диаграмме только категории, в которых траты превышают возвраты.',
                'The chart only shows categories where spending exceeds refunds.',
                'Il grafico mostra solo le categorie in cui le spese superano i rimborsi.',
              )}
            </p>
          )}

          <div class="breakdown-list">
            {rows.map(([id, sum]) => {
              const c = categories.get(id);
              const share = sum > 0 && positiveTotal > 0 ? Math.round((sum / positiveTotal) * 100) : null;
              const delta = percentChange(currentSums.get(id) ?? 0, prevSums.get(id) ?? 0);
              return (
                <button class="row report-row" key={id} onClick={() => onOpenCategory(id, ym)}>
                  <CategoryBadge category={c} size={38} />
                  <span class="row-main">
                    <span class="row-title">{categoryName(c)}</span>
                    <span class="row-sub">
                      <span class="swatch-dot" style={{ background: sliceColor.get(id) ?? OTHER_COLOR }} aria-hidden="true" />{' '}
                      {share !== null ? `${share}%` : sum < 0 ? t('возврат', 'refund', 'rimborso') : t('итог', 'net', 'saldo')}
                      {delta !== null && delta !== 0 && (
                        <>
                          {' · '}
                          {delta > 0 ? '▲' : '▼'} {Math.abs(delta)}%{' '}
                          {cmp.partial
                            ? t('к тем же дням', 'vs. same days', 'sugli stessi giorni')
                            : t('к прошлому месяцу', 'vs. last month', 'sul mese scorso')}
                        </>
                      )}
                    </span>
                  </span>
                  <span class={`row-amount num ${sum < 0 ? 'is-refund' : ''}`}>{money.fmtDisplay(sum)}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section class="group">
        <h3 class="group-head section-title">
          <span>{t('По месяцам', 'By month', 'Per mese')}</span>
          <span class="segmented" role="group" aria-label={t('Период', 'Period', 'Periodo')}>
            {([6, 12] as Span[]).map((n) => (
              <button key={n} class={span === n ? 'is-on' : ''} aria-pressed={span === n} onClick={() => changeSpan(n)}>
                {n} {t('мес', 'mo', 'mesi')}
              </button>
            ))}
          </span>
        </h3>
        <div class="card columns-card">
          <div class={`columns span-${span}`}>
            {columns.map(({ month: m, value, height, bottom }) => (
              <button
                key={m}
                class={`col ${m === ym ? 'is-on' : ''}`}
                onClick={() => goTo(m)}
                aria-pressed={m === ym}
                aria-label={`${formatMonth(m)}: ${money.fmtDisplay(value)}`}
              >
                <span class="col-plot">
                  {m === ym && <span class="col-value">{money.fmtDisplayCompact(value)}</span>}
                  <span style={{ position: 'relative', width: '100%', height: '100%', display: 'flex', justifyContent: 'center' }}>
                    {zero > 0 && <span class="col-zero" style={{ bottom: `${zero}%` }} />}
                    <span
                      class={`col-bar ${value < 0 ? 'is-refund' : ''}`}
                      style={{ position: 'absolute', height: `${height}%`, bottom: `${bottom}%` }}
                    />
                  </span>
                </span>
                <span class="col-label">{monthShort(m)}</span>
              </button>
            ))}
          </div>
          {average !== null && (
            <div class="row-sub columns-note">
              {t('В среднем за месяц', 'Monthly average', 'Media mensile')} · {money.fmtDisplay(average)}
            </div>
          )}
        </div>
        <details class="table-view">
          <summary>{t('Таблица по месяцам', 'Monthly table', 'Tabella mensile')}</summary>
          <div class="card">
            {[...columns].reverse().map(({ month: m, value }) => (
              <div class="row" key={m}>
                <span class="row-main row-title">{formatMonth(m, currentYm)}</span>
                <span class={`row-amount num ${value < 0 ? 'is-refund' : ''}`}>{money.fmtDisplay(value)}</span>
              </div>
            ))}
          </div>
        </details>
      </section>
    </div>
  );
}
