import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../src/db/db';
import { addExpense, addExpenseFromTemplate, saveTemplate, searchExpenses, updateExpense } from '../src/db/repo';
import { DEFAULT_CATEGORIES } from '../src/db/seed';
import { categoryName, setLanguage } from '../src/lib/i18n';
import { parseManualRate } from '../src/ui/ExpenseEditor';
import { suggestionAsTemplate, templateName } from '../src/ui/Templates';

const date = '2026-10-24';
const cafe = DEFAULT_CATEGORIES.find((c) => c.id === 'cafe')!;
const base = { amount: 1250, categoryId: cafe.id, date, currency: 'EUR' };

beforeEach(async () => {
  vi.stubGlobal('navigator', { onLine: false });
  await db.delete();
  await db.open();
});

afterEach(() => {
  vi.unstubAllGlobals();
  setLanguage('ru');
});

describe('валюта траты', () => {
  it('ручной курс сохраняет точность и учитывает номинал, принимает точку и запятую', () => {
    expect(parseManualRate(' 97,123456 ', 1)).toBe(97.123456);
    expect(parseManualRate('97.123456', 1)).toBe(97.123456);
    expect(parseManualRate('31,427', 10_000)).toBeCloseTo(0.0031427, 10);
    for (const v of ['', '0', '-2', '2+', '9.8.1', '1e5', 'Infinity']) expect(parseManualRate(v, 1)).toBeNull();
  });

  it('смена заметки сохраняет курс, категории и суммы не зависят от языка', async () => {
    const expense = await addExpense({ ...base, rate: 97.123456, rateSource: 'manual' });
    setLanguage('it');
    await updateExpense(expense.id, { note: 'Aperitivo' });
    const results = await searchExpenses(categoryName(cafe), DEFAULT_CATEGORIES);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ ...base, amountRub: 121404, rate: 97.123456, rateSource: 'manual', note: 'Aperitivo' });
    await updateExpense(expense.id, { amount: 1500 });
    expect(await db.expenses.get(expense.id)).toMatchObject({ amountRub: 145685, rate: 97.123456, currency: 'EUR' });
  });

  it('курс от другой даты или валюты не применяется, для рубля курс всегда 1', async () => {
    const expense = await addExpense({ ...base, rate: 97, rateSource: 'cbr' });
    await expect(updateExpense(expense.id, { date: '2026-10-23' })).rejects.toThrow('Нет курса');
    await expect(updateExpense(expense.id, { currency: 'USD' })).rejects.toThrow('Нет курса');
    for (const rate of [0, -1, Infinity, NaN]) {
      await expect(updateExpense(expense.id, { rate })).rejects.toThrow('Нет курса');
      await expect(addExpense({ ...base, rate })).rejects.toThrow('Нет курса');
    }
    expect(await db.expenses.get(expense.id)).toEqual(expense);
    await updateExpense(expense.id, { currency: 'USD', rate: 80 });
    expect(await db.expenses.get(expense.id)).toMatchObject({ rate: 80, rateSource: 'manual', amountRub: 100000 });
    await updateExpense(expense.id, { currency: 'RUB' });
    const rubles = await db.expenses.get(expense.id);
    expect(rubles).toMatchObject({ rate: 1, amountRub: 1250, currency: 'RUB' });
    expect(rubles).not.toHaveProperty('rateSource');
  });
});

describe('валютные шаблоны', () => {
  it('шаблон хранит валюту, а каждая новая трата использует курс своего дня', async () => {
    const template = await saveTemplate({ name: 'Latte', amount: 250, categoryId: cafe.id, currency: 'EUR' });
    const edited = await saveTemplate({ id: template.id, name: 'Latte', amount: 300, categoryId: cafe.id });
    expect(edited.currency).toBe('EUR');
    await expect(addExpenseFromTemplate(edited, cafe, date)).rejects.toThrow('Нет курса');
    expect(await db.expenses.count()).toBe(0);
    await db.rates.put({ date, currency: 'EUR', rate: 97.12 });
    const first = await addExpenseFromTemplate(edited, cafe, date);
    expect(first).toMatchObject({ amount: 300, currency: 'EUR', amountRub: 29136, source: 'template', rateSource: 'cbr' });
    const second = await addExpenseFromTemplate(edited, cafe, '2026-10-25');
    expect(second).toMatchObject({ amountRub: 29136, rateSource: 'stale' });
    await db.rates.put({ date: '2026-10-26', currency: 'EUR', rate: 98 });
    expect(await addExpenseFromTemplate(edited, cafe, '2026-10-26')).toMatchObject({ rate: 98, amountRub: 29400 });
    const rubles = await saveTemplate({ ...edited, currency: 'RUB' });
    expect(await addExpenseFromTemplate(rubles, cafe, date)).toMatchObject({ currency: 'RUB', amountRub: 300, rate: 1 });
  });

  it('подсказка берёт валюту из траты, а перевод стандартного имени не меняет данные', () => {
    const suggestion = suggestionAsTemplate({ amount: 250, categoryId: cafe.id, count: 3, currency: 'EUR' }, cafe);
    expect(suggestion).toMatchObject({ currency: 'EUR', name: cafe.name });
    setLanguage('it');
    expect(templateName(suggestion, cafe)).toBe(categoryName(cafe));
    expect(templateName({ ...suggestion, name: 'Кофе' }, cafe)).toBe('Кофе');
    expect(suggestion.name).toBe('Кафе');
  });
});
