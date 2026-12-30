import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, RashodyDB } from '../src/db/db';
import { scopedMonth, scopedSearch } from '../src/db/scope';
import { addExpense, saveTemplate, setSetting, updateExpense } from '../src/db/repo';
import { recalcStaleExpenses } from '../src/db/rates';
import { startPairing, joinPairing, syncOnce, type Transport } from '../src/db/sync';
import { memoryStore, handleSync } from '../sync-server/core';
import { DEFAULT_CATEGORIES } from '../src/db/seed';
import { categoryName, expenseCount, setLanguage } from '../src/lib/i18n';
import { formatDay, formatMonth } from '../src/lib/dates';
import { formatMoney, formatMoneyCompact } from '../src/lib/money';
import { currencyName, formatRate, toRub } from '../src/lib/rates';
import { exportBackup, restoreBackup } from '../src/lib/backup';
import { sumByCategory, totalsByMonth } from '../src/lib/stats';
import { currencyPreferences, moneyFor, RUB_DISPLAY, SETTING_DISPLAY_CURRENCY, SETTING_INPUT_CURRENCY } from '../src/ui/displayMoney';

const euros = { code: 'EUR', rate: 100, rateDate: '2026-10-15' };
const date = '2026-10-01';
const base = { date, categoryId: 'cafe', amount: 1250 };
const partner = new RashodyDB('partner-italy');
beforeEach(async () => {
  await Promise.all([db.open(), partner.open()]);
});
afterEach(async () => {
  setLanguage('ru');
  await Promise.all([db.delete(), partner.delete()]);
});

describe('Две валюты на двух устройствах', () => {
  it('разные настройки, одинаковая история после обмена, собственный курс покупки сохранён', async () => {
    const store = memoryStore();
    const relay: Transport = (request) => handleSync(store, request);
    await setSetting(SETTING_INPUT_CURRENCY, 'RUB');
    const mine = await addExpense({ ...base, amount: 120000 });
    const theirs = { ...mine, id: 'it', amount: 1250, amountRub: 121404, currency: 'EUR', rate: 97.123456, rateSource: 'manual' as const };
    await partner.settings.put({ key: SETTING_INPUT_CURRENCY, value: 'EUR' });
    await partner.expenses.add(theirs);
    const { code } = await startPairing(relay);
    await joinPairing(code, relay, partner);
    await syncOnce(relay);
    const together = await scopedMonth('2026-10', 'together');
    const rub = moneyFor(RUB_DISPLAY);
    const eur = moneyFor(euros);
    expect(together).toHaveLength(2);
    expect(rub.sum(together)).toBe(241404);
    expect(eur.sum(together)).toBe(2450);
    expect(eur.amount(theirs)).toBe(1250);
    expect(eur.sum(await scopedMonth('2026-10', 'partner'))).toBe(1250);
    expect(sumByCategory(together, eur.amount).get('cafe')).toBe(2450);
    expect(totalsByMonth(together, eur.amount).get('2026-10')).toBe(2450);
    expect(await db.partnerExpenses.get('it')).toMatchObject(theirs);
    expect(await partner.partnerExpenses.get(mine.id)).toMatchObject(mine);
    expect((await partner.settings.get(SETTING_INPUT_CURRENCY))?.value).toBe('EUR');
    expect((await currencyPreferences()).input).toBe('RUB');
    setLanguage('it');
    const categories = new Map(DEFAULT_CATEGORIES.map((c) => [c.id, c]));
    expect(await scopedSearch('ristoranti', 'together', categories)).toHaveLength(2);
  });

  it('без курса показывает рубли, с курсом возвращается к выбранной валюте, явный выбор итогов не меняет ввод', async () => {
    await setSetting(SETTING_INPUT_CURRENCY, 'EUR');
    expect(await currencyPreferences()).toMatchObject({ input: 'EUR', requested: 'EUR', display: RUB_DISPLAY });
    await db.rates.put({ currency: 'EUR', rate: 100, date });
    expect((await currencyPreferences()).display.code).toBe('EUR');
    await setSetting(SETTING_DISPLAY_CURRENCY, 'RUB');
    expect(await currencyPreferences()).toMatchObject({ input: 'EUR', requested: 'RUB', display: RUB_DISPLAY });
  });

  it('округляет каждую строку, возврат полностью компенсирует трату', async () => {
    const e = await addExpense({ ...base, amount: 50 });
    const eur = moneyFor(euros);
    expect(eur.sum([e, e])).toBe(2);
    expect(eur.sum([e, { ...e, amount: -50, amountRub: -50 }])).toBe(0);
    expect(toRub(-1, 98.5)).toBe(-99);
    expect(toRub(100, 1.005)).toBe(101);
  });

  it.each(['amount', 'manual', 'delete'] as const)('устаревший курс не перезаписывает параллельную правку %s', async (action) => {
    const when = { amount: '2026-09-22', manual: '2026-09-23', delete: '2026-09-24' }[action];
    const e = await addExpense({ ...base, date: when, currency: 'EUR', rate: 90, rateSource: 'stale' });
    const fixed = await recalcStaleExpenses({
      online: true,
      fetchImpl: async () => {
        if (action === 'amount') await updateExpense(e.id, { amount: 2000 });
        if (action === 'manual') await updateExpense(e.id, { rate: 94, rateSource: 'manual' });
        if (action === 'delete') await db.expenses.delete(e.id);
        return Response.json({ Date: when, Valute: { EUR: { CharCode: 'EUR', Value: 100, Nominal: 1 } } });
      },
    });
    const saved = await db.expenses.get(e.id);
    expect(fixed).toBe(action === 'amount' ? 1 : 0);
    if (action === 'amount') expect(saved).toMatchObject({ amount: 2000, amountRub: 200000, rate: 100, rateSource: 'cbr' });
    if (action === 'manual') expect(saved).toMatchObject({ amount: 1250, amountRub: 117500, rate: 94, rateSource: 'manual' });
    if (action === 'delete') expect(saved).toBeUndefined();
  });
});

it('смена языка обновляет дату, деньги и встроенные категории, но не изменяет пользовательские данные', () => {
  const cafe = DEFAULT_CATEGORIES.find((c) => c.id === 'cafe')!;
  for (const [lang, month, day, name, count, amount] of [
    ['it', 'Ottobre', 'Oggi', 'Bar e ristoranti', '2 spese', '12,50'],
    ['en', 'October', 'Today', 'Cafés', '2 expenses', '12.50'],
    ['ru', 'Октябрь', 'Сегодня', 'Кафе', '2 траты', '12,50'],
  ] as const) {
    setLanguage(lang);
    expect(formatMonth('2026-10')).toContain(month);
    expect(formatDay(date, date)).toBe(day);
    expect(expenseCount(2)).toBe(count);
    expect(categoryName(cafe)).toBe(name);
    expect(categoryName({ ...cafe, name: 'Мой бар' })).toBe('Мой бар');
    expect(formatMoney(1250, 'EUR')).toContain(amount);
    expect(formatMoneyCompact(1250, 'EUR')).toContain(amount);
    expect(formatRate(12.5, 'EUR')).toContain(amount);
    expect(currencyName('EUR').toLowerCase()).toContain(lang === 'ru' ? 'евро' : 'euro');
  }
});

it('не заменяет данные при неполной копии, дубликатах или повреждённом шаблоне', async () => {
  const expense = await addExpense(base);
  const template = await saveTemplate({ ...base, name: 'Lunch', currency: 'EUR' });
  const original = await exportBackup();
  for (const patch of [
    { expenses: undefined },
    { expenses: [expense, expense] },
    { categories: [DEFAULT_CATEGORIES[1], DEFAULT_CATEGORIES[1]] },
    { templates: [{ ...template, currency: '€' }] },
    { rates: [{ currency: 'EUR', date, rate: 0 }] },
  ]) {
    const broken = JSON.parse(JSON.stringify({ ...original, tables: { ...original.tables, ...patch } }));
    await expect(restoreBackup(broken)).rejects.toThrow();
    expect(await db.expenses.get(expense.id)).toEqual(expense);
  }
});
