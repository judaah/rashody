import { describe, expect, it } from 'vitest';
import type { Category, Expense, Template } from '../src/db/db';
import { DEFAULT_CATEGORIES, OTHER_COLOR } from '../src/db/seed';
import { moneyFor } from '../src/ui/displayMoney';
import {
  budgetState,
  budgetTotal,
  activeBudgets,
  comparePeriods,
  dailyAllowance,
  donutSegments,
  donutSlices,
  frequentPairs,
  monthlyChart,
  monthsEndingAt,
  percentChange,
  REST_ID,
  sumByCategory,
  totalsByMonth,
} from '../src/lib/stats';

const cats = new Map<string, Category>(DEFAULT_CATEGORIES.map((c) => [c.id, c]));

let seq = 0;
const exp = (categoryId: string, amountRub: number, date = '2026-10-10', extra: Partial<Expense> = {}): Expense => ({
  id: String(++seq),
  amount: amountRub,
  currency: 'RUB',
  amountRub,
  rate: 1,
  categoryId,
  date,
  note: '',
  source: 'manual',
  createdAt: seq,
  updatedAt: seq,
  ...extra,
});

describe('пончик', () => {
  it('крупные категории отдельно, хвост и «Другое» — в сером «Остальное»', () => {
    const sums = sumByCategory([
      exp('groceries', 600),
      exp('cafe', 500),
      exp('transport', 400),
      exp('taxi', 300),
      exp('home', 200),
      exp('health', 100),
      exp('other', 900), // крупное, но «Другое» всё равно уходит в хвост
      exp('fun', -50), // возврат не рисуется
    ]);
    const slices = donutSlices(sums, cats);
    expect(slices.map((s) => s.id)).toEqual(['groceries', 'cafe', 'transport', 'taxi', 'home', REST_ID]);
    const rest = slices.at(-1)!;
    expect(rest.color).toBe(OTHER_COLOR);
    expect(rest.categoryIds.sort()).toEqual(['health', 'other']);
    expect(rest.value).toBe(1000);
    expect(slices.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1);
  });

  it('без трат — пусто, одна категория — сплошное кольцо', () => {
    expect(donutSlices(new Map(), cats)).toEqual([]);
    const one = donutSlices(new Map([['cafe', 100]]), cats);
    expect(donutSegments(one)).toEqual([{ id: 'cafe', color: cats.get('cafe')!.color, length: 100, offset: 0 }]);
  });

  it('дуги идут подряд с зазором и не вылезают за круг', () => {
    const slices = donutSlices(
      new Map([
        ['cafe', 750],
        ['taxi', 250],
      ]),
      cats,
    );
    const [a, b] = donutSegments(slices, 1);
    expect(a.offset).toBe(0);
    expect(a.length).toBeCloseTo(74);
    expect(b.offset).toBeCloseTo(75);
    expect(b.offset + b.length).toBeLessThanOrEqual(100);
  });

  it('крохотные категории не перекрывают соседние срезы', () => {
    const slices = donutSlices(
      new Map([
        ['cafe', 100000],
        ['taxi', 1],
        ['home', 1],
      ]),
      cats,
    );
    const [, b, c] = donutSegments(slices);
    expect(b.length).toBeGreaterThan(0);
    expect(b.offset + b.length).toBeLessThanOrEqual(c.offset);
    expect(c.offset + c.length).toBeLessThanOrEqual(100);
  });
});

describe('сравнение периодов', () => {
  it('идущий месяц сравнивается с тем же числом дней прошлого', () => {
    expect(comparePeriods('2026-10', '2026-10-26')).toEqual({
      current: ['2026-10-01', '2026-10-27'],
      previous: ['2026-09-01', '2026-09-27'],
      partial: true,
    });
  });

  it('31-е число против 30-дневного месяца — весь прошлый месяц', () => {
    expect(comparePeriods('2026-10', '2026-10-31').previous).toEqual(['2026-09-01', '2026-10-01']);
    expect(comparePeriods('2026-03', '2026-03-30').previous).toEqual(['2026-02-01', '2026-03-01']);
  });

  it('в последний день февраля сравнивает с январём целиком', () => {
    expect(comparePeriods('2026-02', '2026-02-28')).toEqual({
      current: ['2026-02-01', '2026-03-01'],
      previous: ['2026-01-01', '2026-02-01'],
      partial: false,
    });
  });

  it('прошедший месяц сравнивается целиком', () => {
    expect(comparePeriods('2026-09', '2026-10-26')).toEqual({
      current: ['2026-09-01', '2026-10-01'],
      previous: ['2026-08-01', '2026-09-01'],
      partial: false,
    });
  });

  it('процент изменения', () => {
    expect(percentChange(110, 100)).toBe(10);
    expect(percentChange(88, 100)).toBe(-12);
    expect(percentChange(100, 0)).toBeNull();
    expect(percentChange(100, -20)).toBeNull();
  });

  it('итоги по месяцам и окно месяцев', () => {
    const totals = totalsByMonth([exp('cafe', 100, '2026-09-30'), exp('cafe', 50, '2026-10-01'), exp('taxi', 25, '2026-10-31')]);
    expect(Object.fromEntries(totals)).toEqual({ '2026-09': 100, '2026-10': 75 });
    expect(monthsEndingAt('2026-02', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });

  it('в валюте просмотра пересчитывает до сложения, включая возвраты и нулевые месяцы', () => {
    const expenses = [
      exp('cafe', 90000, '2026-09-30', { amount: 1000, currency: 'EUR', rate: 90 }),
      exp('cafe', 10000, '2026-09-30'),
      exp('cafe', -22000, '2026-10-01', { amount: -200, currency: 'EUR', rate: 110 }),
      exp('taxi', 20000, '2026-10-01'),
      exp('cafe', -10000, '2026-11-01'),
    ];
    const euro = moneyFor({ code: 'EUR', rate: 100, rateDate: '2026-11-01' });
    expect(euro.sum(expenses)).toBe(1000);
    expect(Object.fromEntries(totalsByMonth(expenses, euro.amount))).toEqual({ '2026-09': 1100, '2026-10': 0, '2026-11': -100 });
    expect(Object.fromEntries(sumByCategory(expenses, euro.amount))).toEqual({ cafe: 800, taxi: 200 });
    expect(Object.fromEntries(sumByCategory(expenses))).toEqual({ cafe: 68000, taxi: 20000 });
  });

  it('рисует возвраты ниже нуля, в среднем не учитывает пустые месяцы и текущий', () => {
    const months = monthsEndingAt('2026-10', 5);
    const totals = new Map([
      ['2026-06', 300],
      ['2026-07', -100],
      ['2026-08', 0],
      ['2026-10', 200],
    ]);
    const chart = monthlyChart(months, totals, '2026-10');
    expect(chart.average).toBe(67); // (300 – 100 + 0) / 3
    expect(chart.zero).toBe(25);
    expect(chart.columns[0]).toMatchObject({ value: 300, bottom: 25, height: 75 });
    expect(chart.columns[1]).toMatchObject({ value: -100, bottom: 0, height: 25 });
    expect(chart.columns[3]).toMatchObject({ value: 0, bottom: 25, height: 0 });
  });

  it('без расходов не делит на ноль, при одних возвратах показывает отрицательное среднее', () => {
    const months = monthsEndingAt('2026-09', 2);
    const empty = monthlyChart(months, new Map(), '2026-10');
    expect(empty.average).toBeNull();
    expect(empty.columns[0].height).toBe(0);
    const chart = monthlyChart(
      months,
      new Map([
        ['2026-08', -100],
        ['2026-09', -101],
      ]),
      '2026-10',
    );
    expect(chart.zero).toBe(100);
    expect(chart.average).toBe(-101);
  });
});

describe('бюджеты', () => {
  it('сравнивает переведённый лимит с исходной суммой расходов в евро', () => {
    const euro = moneyFor({ code: 'EUR', rate: 100, rateDate: '2026-11-01' });
    const budget = { categoryId: 'cafe', limit: euro.convert(100000) };
    const sums = sumByCategory(
      [exp('cafe', 72000, '2026-11-01', { currency: 'EUR', amount: 800, rate: 90 }), exp('cafe', 21000, '2026-11-02')],
      euro.amount,
    );
    expect(budgetTotal([budget], sums)).toMatchObject({ spent: 1010, left: -10, level: 'over' });
  });

  it('уровни: норма, 80% — предупреждение, сверх лимита — перерасход', () => {
    expect(budgetState(7900, 10000).level).toBe('ok');
    expect(budgetState(8000, 10000).level).toBe('warn');
    expect(budgetState(10000, 10000).level).toBe('warn');
    expect(budgetState(10001, 10000)).toMatchObject({ level: 'over', left: -1 });
    expect(budgetState(1, 0)).toMatchObject({ level: 'over', ratio: 1 });
  });

  it('общий бюджет считает только категории с лимитом, архивные не учитываются', () => {
    const withArchived = new Map(cats);
    withArchived.set('taxi', { ...cats.get('taxi')!, archived: true });
    const budgets = activeBudgets(
      [
        { categoryId: 'cafe', limit: 10000 },
        { categoryId: 'groceries', limit: 20000 },
        { categoryId: 'taxi', limit: 5000 },
        { categoryId: 'fun', limit: 0 },
      ],
      withArchived,
    );
    expect(budgets.map((b) => b.categoryId)).toEqual(['cafe', 'groceries']);
    const sums = new Map([
      ['cafe', 12000],
      ['groceries', 5000],
      ['transport', 99999],
    ]);
    expect(budgetTotal(budgets, sums)).toMatchObject({ limit: 30000, spent: 17000, left: 13000, level: 'ok' });
    expect(budgetTotal([], sums)).toBeNull();
  });

  it('сколько можно тратить в день до конца месяца', () => {
    expect(dailyAllowance(600000, '2026-10-26')).toBe(100000); // 26–31 октября = 6 дней
    expect(dailyAllowance(100, '2026-10-31')).toBe(100);
    expect(dailyAllowance(100050, '2026-10-30')).toBe(50000); // 500,25 ₽ → 500 ₽
    expect(dailyAllowance(101, '2026-10-30', 1)).toBe(50); // 1,01 € → 0,50 €
    expect(dailyAllowance(-5, '2026-10-01')).toBe(0);
  });
});

describe('подсказки шаблонов', () => {
  it('не смешивает рубли и евро, даже при одинаковой сумме и категории', () => {
    const expenses = [
      ...[90, 100, 110].map((rate) => exp('cafe', 500 * rate, undefined, { amount: 500, currency: 'EUR', rate })),
      exp('cafe', 500),
      exp('cafe', 500),
    ];
    const template = { id: 't', name: 'Кофе', amount: 500, currency: 'RUB', categoryId: 'cafe', order: 0 };
    const euro = [{ categoryId: 'cafe', amount: 500, currency: 'EUR', count: 3 }];
    expect(frequentPairs(expenses, [], cats)).toEqual(euro);
    expect(frequentPairs(expenses, [template], cats)).toEqual(euro);
    expect(frequentPairs(expenses, [{ ...template, currency: 'EUR' }], cats)).toEqual([]);
  });

  it('частые пары, без уже существующих шаблонов, импорта и возвратов', () => {
    const expenses = [
      ...Array.from({ length: 5 }, (_, i) => exp('cafe', 25000, `2026-10-0${i + 1}`)),
      ...Array.from({ length: 3 }, () => exp('transport', 7000)),
      ...Array.from({ length: 4 }, () => exp('groceries', 100000, '2026-10-10', { source: 'import' })),
      ...Array.from({ length: 2 }, () => exp('taxi', 50000)),
      ...Array.from({ length: 3 }, () => exp('taxi', -50000)),
    ];
    const templates: Template[] = [];
    expect(frequentPairs(expenses, templates, cats)).toEqual([
      { categoryId: 'cafe', amount: 25000, count: 5 },
      { categoryId: 'transport', amount: 7000, count: 3 },
    ]);
    templates.push({ id: 't', name: 'Кофе', amount: 25000, currency: 'RUB', categoryId: 'cafe', order: 0 });
    expect(frequentPairs(expenses, templates, cats).map((s) => s.categoryId)).toEqual(['transport']);
  });
});
