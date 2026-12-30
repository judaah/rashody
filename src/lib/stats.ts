// Чистые расчёты для главной, бюджетов и отчётов — без базы и без интерфейса.

import type { Budget, Category, Expense, Template } from '../db/db';
import { OTHER_CATEGORY_ID, OTHER_COLOR } from '../db/seed';
import { addDays, daysBetween, daysInMonth, monthOf, monthRange, shiftMonth } from './dates';
import { RUB } from './money';
import { roundMinor } from './rates';

type Amount = (expense: Expense) => number;
const rubMinor: Amount = (e) => e.amountRub;

/** Пересчитываем каждую операцию до сложения, в минорных единицах выбранной валюты. */
export function sumByCategory(expenses: Expense[], amount: Amount = rubMinor): Map<string, number> {
  const sums = new Map<string, number>();
  for (const e of expenses) sums.set(e.categoryId, (sums.get(e.categoryId) ?? 0) + amount(e));
  return sums;
}

export const sumRub = (expenses: Expense[]) => expenses.reduce((s, e) => s + e.amountRub, 0);

// ---------- пончик ----------

export interface Slice {
  /** id категории или 'rest' для свёрнутого хвоста. */
  id: string;
  color: string;
  value: number;
  share: number;
  /** Какие категории вошли в срез (у «Остальное» — несколько). */
  categoryIds: string[];
}

export const REST_ID = 'rest';

/**
 * Срезы пончика: самые крупные категории, а хвост и «Другое» сворачиваются в
 * серое «Остальное» — больше 6 цветов на одном графике уже не различить.
 */
export function donutSlices(sums: Map<string, number>, categories: Map<string, Category>, maxSlices = 5): Slice[] {
  const positive = [...sums.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const total = positive.reduce((s, [, v]) => s + v, 0);
  if (total === 0) return [];
  const named = positive.filter(([id]) => id !== OTHER_CATEGORY_ID).slice(0, maxSlices);
  const namedIds = new Set(named.map(([id]) => id));
  const rest = positive.filter(([id]) => !namedIds.has(id));
  const slices: Slice[] = named.map(([id, value]) => ({
    id,
    color: categories.get(id)?.color ?? OTHER_COLOR,
    value,
    share: value / total,
    categoryIds: [id],
  }));
  const restValue = rest.reduce((s, [, v]) => s + v, 0);
  if (restValue > 0) {
    slices.push({ id: REST_ID, color: OTHER_COLOR, value: restValue, share: restValue / total, categoryIds: rest.map(([id]) => id) });
  }
  return slices;
}

export interface Segment {
  id: string;
  color: string;
  /** Длина и сдвиг в долях окружности длиной 100 (для stroke-dasharray). */
  length: number;
  offset: number;
}

/** Дуги пончика с зазором между соседями; один срез — сплошное кольцо без зазора. */
export function donutSegments(slices: Slice[], gap = 0.8): Segment[] {
  if (slices.length === 1) return [{ id: slices[0].id, color: slices[0].color, length: 100, offset: 0 }];
  let start = 0;
  return slices.map((s) => {
    const full = s.share * 100;
    const seg = { id: s.id, color: s.color, length: Math.max(full - gap, full / 2), offset: start };
    start += full;
    return seg;
  });
}

// ---------- сравнение с прошлым периодом ----------

export interface Comparison {
  /** Диапазон текущего периода [start, end). */
  current: [string, string];
  /** Диапазон периода для сравнения [start, end). */
  previous: [string, string];
  /** true — оба месяца сравниваем за одинаковый неполный период. */
  partial: boolean;
}

export function comparePeriods(ym: string, todayIso: string): Comparison {
  const prevYm = shiftMonth(ym, -1);
  const [prevStart, prevEnd] = monthRange(prevYm);
  const day = Number(todayIso.slice(8, 10));
  if (ym !== monthOf(todayIso) || day === daysInMonth(ym)) {
    return { current: monthRange(ym), previous: [prevStart, prevEnd], partial: false };
  }
  const partial = day < daysInMonth(prevYm);
  return {
    current: [monthRange(ym)[0], addDays(todayIso, 1)],
    previous: [prevStart, partial ? addDays(prevStart, day) : prevEnd],
    partial,
  };
}

/** Изменение в процентах; null — сравнивать не с чем. */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

export const inRange = (e: Expense, [start, end]: [string, string]) => e.date >= start && e.date < end;

/** Итоги по месяцам, включая возвраты и месяцы с нулевым балансом. */
export function totalsByMonth(expenses: Expense[], amount: Amount = rubMinor): Map<string, number> {
  const totals = new Map<string, number>();
  for (const e of expenses) {
    const ym = monthOf(e.date);
    totals.set(ym, (totals.get(ym) ?? 0) + amount(e));
  }
  return totals;
}

/** Последние n месяцев, заканчивая ym включительно, от старых к новым. */
export function monthsEndingAt(ym: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => shiftMonth(ym, i - n + 1));
}

/** Координаты считаются снизу в процентах. Возвраты ниже нулевой линии. */
export function monthlyChart(months: string[], totals: Map<string, number>, currentYm: string) {
  const values = months.map((m) => totals.get(m) ?? 0);
  const min = Math.min(0, ...values);
  const range = Math.max(0, ...values) - min || 1;
  const percent = (value: number) => (value / range) * 100;
  // Только завершённые месяцы с операциями, даже если возвраты покрыли все траты.
  const complete = values.filter((_, i) => months[i] !== currentYm && totals.has(months[i]));
  return {
    zero: percent(-min),
    columns: months.map((month, i) => ({
      month,
      value: values[i],
      height: percent(Math.abs(values[i])),
      bottom: percent(Math.min(0, values[i]) - min),
    })),
    average: complete.length ? roundMinor(complete.reduce((sum, value) => sum + value, 0) / complete.length) : null,
  };
}

// ---------- бюджеты ----------

export type BudgetLevel = 'ok' | 'warn' | 'over';
export const BUDGET_WARN_RATIO = 0.8;

export interface BudgetState {
  limit: number;
  spent: number;
  left: number;
  ratio: number;
  level: BudgetLevel;
}

export function budgetState(spent: number, limit: number): BudgetState {
  // При пересчёте очень маленький лимит может округлиться до нуля.
  const ratio = limit > 0 ? spent / limit : spent > 0 ? 1 : 0;
  const level: BudgetLevel = spent > limit ? 'over' : ratio >= BUDGET_WARN_RATIO ? 'warn' : 'ok';
  return { limit, spent, left: limit - spent, ratio, level };
}

/** Лимиты только по активным категориям с лимитом больше нуля. */
export function activeBudgets(budgets: Budget[], categories: Map<string, Category>): Budget[] {
  return budgets.filter((b) => b.limit > 0 && categories.get(b.categoryId) && !categories.get(b.categoryId)!.archived);
}

/** Общий бюджет месяца: сумма лимитов против трат в категориях с лимитом. */
export function budgetTotal(budgets: Budget[], sums: Map<string, number>): BudgetState | null {
  if (budgets.length === 0) return null;
  const limit = budgets.reduce((s, b) => s + b.limit, 0);
  const spent = budgets.reduce((s, b) => s + Math.max(0, sums.get(b.categoryId) ?? 0), 0);
  return budgetState(spent, limit);
}

/** Сколько можно тратить в день до конца месяца, считая сегодняшний день. */
export function dailyAllowance(left: number, todayIso: string, step: 1 | 100 = 100): number {
  if (left <= 0) return 0;
  const ym = monthOf(todayIso);
  const lastDay = `${ym}-${String(daysInMonth(ym)).padStart(2, '0')}`;
  const daysLeft = daysBetween(todayIso, lastDay) + 1;
  return Math.floor(left / daysLeft / step) * step; // округляем вниз, чтобы не обещать лишнего
}

// ---------- подсказки шаблонов ----------

export interface Suggestion {
  categoryId: string;
  amount: number;
  /** Отсутствие валюты у старых подсказок означает RUB. */
  currency?: string;
  count: number;
}

/**
 * Частые пары «категория + сумма в исходной валюте», которых ещё нет среди шаблонов.
 * Берутся траты, введённые руками (импорт и чеки — не привычки).
 */
export function frequentPairs(
  expenses: Expense[],
  templates: Template[],
  categories: Map<string, Category>,
  { minCount = 3, limit = 3 } = {},
): Suggestion[] {
  const keyOf = (item: Expense | Template) => `${item.categoryId}|${item.currency ?? RUB}|${item.amount}`;
  const existing = new Set(templates.map(keyOf));
  const pairs = new Map<string, Suggestion & { last: string }>();
  for (const e of expenses) {
    if (e.amount <= 0 || e.source !== 'manual') continue;
    const cat = categories.get(e.categoryId);
    if (!cat || cat.archived) continue;
    const key = keyOf(e);
    if (existing.has(key)) continue;
    const p = pairs.get(key) ?? {
      categoryId: e.categoryId,
      amount: e.amount,
      ...(e.currency !== RUB && { currency: e.currency }),
      count: 0,
      last: '',
    };
    p.count += 1;
    if (e.date > p.last) p.last = e.date;
    pairs.set(key, p);
  }
  return [...pairs.values()]
    .filter((p) => p.count >= minCount)
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map(({ last: _last, ...suggestion }) => suggestion);
}
