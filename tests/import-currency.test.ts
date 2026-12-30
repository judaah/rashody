import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../src/db/db';
import { importExpenses, importRates, ImportError, type ImportItem, learnRules, saveImportProfile } from '../src/db/imports';
import { addExpense } from '../src/db/repo';
import { addDays } from '../src/lib/dates';
import { expensesToCsv, parseBackup } from '../src/lib/backup';
import { setLanguage } from '../src/lib/i18n';
import { findTable, guessMapping, importIds, matchManual, parseCsv, parseRows, statementCurrency } from '../src/lib/statement';
import { readSnapshot } from '../src/lib/snapshot';

function review(csv: string) {
  const table = findTable(parseCsv(csv))!;
  const { mapping } = guessMapping(table);
  const { rows } = parseRows(table, mapping);
  return { rows, mapping, currency: statementCurrency(table, mapping, rows) };
}

const eur = 'Data operazione;Importo;Divisa;Descrizione;Stato\n24/10/2026;-10,25;EUR;Pranzo;OK\n24/10/2026;-2,30;EUR;Caffè;Rifiutata';
const item: ImportItem = { date: '2026-10-24', amount: 1025, categoryId: 'cafe', note: 'Pranzo', externalId: 'imp:a' };

describe('Валюта выписки', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('итальянская выписка в евро, отказы пропускаются', () => {
    const { rows, currency } = review(eur);
    expect(rows).toMatchObject([{ date: item.date, amount: item.amount, description: item.note }]);
    expect(currency).toBe('EUR');
  });

  it('у Т-Банка используется валюта платежа, даже если операция в другой валюте', () => {
    const { rows, currency } = review(
      'Дата;Сумма операции;Валюта операции;Сумма платежа;Валюта платежа;Описание\n24.10.2026;-10;EUR;-980;RUB;Test',
    );
    expect(currency).toBe('RUB');
    expect(rows[0].amount).toBe(98000);
  });

  it('поддерживает английскую шапку, знак евро и ручной выбор при отсутствии валюты', () => {
    expect(review('Transaction date,Amount,Description\n2026-10-24,-€10.25,Lunch').currency).toBe('EUR');
    expect(review('Date,Amount (EUR),Description\n2026-10-24,-10.25,Lunch').currency).toBe('EUR');
    expect(review('Date,Amount,Description\n2026-10-24,-10.25,Lunch').currency).toBeNull();
  });

  it('не подменяет рублями смешанную или неизвестную валюту', () => {
    expect(review(eur + '\n25/10/2026;-7,50;RUB;Cena;OK').currency).toBe('mixed');
    expect(review(eur.replaceAll('EUR', 'ZZZ')).currency).toBe('unknown');
  });

  it.each(['-10,20 руб.', '-10.20 руб.', '-10,20 р.', '-10,20 РУБ.', '−10,20 ₽'])('сумма %s сохраняет копейки', (raw) => {
    const { rows, currency } = review(`Дата;Сумма;Описание\n24.10.2026;${raw};Обед`);
    expect(rows[0].amount).toBe(1020);
    expect(currency).toBe('RUB');
  });

  it.each(['-$12', '-12 £', '-12 ₸', '-12 ¥', '-12 руб.', '-USD12', '-12 ZZZ'])('не складывает € и %s как евро', (raw) => {
    const { rows, currency } = review(`Date;Amount;Description\n2026-10-24;-€10;Lunch\n2026-10-24;${raw};Tea`);
    expect(rows.map((r) => r.amount)).toEqual([1000, 1200]);
    expect(currency).toBe('mixed');
  });

  it('учитывает обозначения внутри суммы, в заголовке и в колонке валюты', () => {
    expect(review('Date;Amount;Description\n2026-10-24;-$10;Lunch').currency).toBe('USD');
    expect(review('Date;Amount;Description\n2026-10-24;-€10;Lunch\n2026-10-24;-EUR12;Tea').currency).toBe('EUR');
    expect(review('Date;Amount (CAD);Description\n2026-10-24;-$10;Lunch').currency).toBe('CAD');
    expect(review('Date;Amount (EUR);Description\n2026-10-24;-$10;Lunch').currency).toBe('mixed');
    expect(review('Date;Amount;Currency;Description\n2026-10-24;-€10;RUB;Lunch').currency).toBe('mixed');
  });

  it('не переносит валюту соседней строки на строку без валюты', () => {
    expect(review('Date;Amount;Description\n2026-10-24;-€10;Lunch\n2026-10-24;-12;Tea').currency).toBe('unknown');
    expect(review('Date;Amount (EUR);Description\n2026-10-24;-€10;Lunch\n2026-10-24;-12;Tea').currency).toBe('EUR');
    expect(review('Date;Amount;Description\n2026-10-24;-CA$10;Lunch\n2026-10-24;-$12;Tea').currency).toBe('mixed');
  });

  it('валюта участвует в поиске дублей, рублёвые ключи не меняются', async () => {
    const { rows } = review(eur);
    const rub = await addExpense({ ...item, amount: item.amount });
    const euro = await addExpense({ ...item, currency: 'EUR', rate: 100 });
    expect(importIds(rows, 'RUB')).toEqual(importIds(rows));
    expect(importIds(rows, 'EUR')).not.toEqual(importIds(rows, 'RUB'));
    expect(matchManual(rows, [rub, euro], 'EUR').get(0)).toEqual(euro);
    expect(matchManual(rows, [rub, euro], 'RUB').get(0)).toEqual(rub);
  });

  it('берёт курс на дату каждой траты и записывает выбор колонок и категории вместе с расходами', async () => {
    const items = [item, { ...item, date: '2026-10-25', externalId: 'imp:b' }];
    await db.rates.bulkPut([
      { date: item.date, currency: 'EUR', rate: 100 },
      { date: '2026-10-25', currency: 'EUR', rate: 101 },
    ]);
    const rates = await importRates(items, 'EUR');
    await db.transaction('rw', [db.expenses, db.rules, db.importProfiles], async () => {
      await importExpenses(items, 'EUR', rates);
      await learnRules([{ description: 'Pranzo', categoryId: 'cafe' }]);
      await saveImportProfile('test', 'test', review(eur).mapping);
    });
    expect(await db.expenses.orderBy('date').toArray()).toMatchObject([
      { currency: 'EUR', amount: 1025, rateSource: 'cbr', rate: 100, amountRub: 102500 },
      { currency: 'EUR', amount: 1025, rateSource: 'cbr', rate: 101, amountRub: 103525 },
    ]);
    expect(await db.rules.count()).toBe(1);
    expect(await db.importProfiles.count()).toBe(1);
    await expect(importExpenses(items, 'EUR', rates)).rejects.toThrow(ImportError);
    expect(await db.expenses.count()).toBe(2);
  });

  it('не сохраняет валютный импорт частично при отсутствии курса и принимает ручной курс', async () => {
    const items = [item, { ...item, date: '2026-10-25', externalId: 'imp:b' }];
    const incomplete = await importRates([item], 'EUR', 98);
    await expect(importExpenses(items, 'EUR', incomplete)).rejects.toThrow(ImportError);
    await expect(importRates(items, 'EUR', 0)).rejects.toThrow(ImportError);
    expect(await db.expenses.count()).toBe(0);
    await importExpenses(items, 'EUR', await importRates(items, 'EUR', 98));
    expect(await db.expenses.toArray()).toMatchObject([
      { currency: 'EUR', rateSource: 'manual', amountRub: 100450 },
      { currency: 'EUR', rateSource: 'manual', amountRub: 100450 },
    ]);
  });

  it('в большой выписке использует локальные курсы, сообщает о прогрессе и обрабатывает отмену', async () => {
    const items = Array.from({ length: 40 }, (_, i) => ({ ...item, date: addDays(item.date, i) }));
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    try {
      await db.rates.bulkPut(items.map(({ date }) => ({ date, currency: 'EUR', rate: 95 })));
      const ctrl = new AbortController();
      const progress = vi.fn(() => ctrl.abort());
      expect((await importRates(items, 'EUR', undefined, ctrl.signal, progress)).size).toBe(1);
      expect(progress).toHaveBeenCalledWith(1);
      expect((await importRates(items, 'EUR')).size).toBe(40);
      expect((await importRates(items, 'EUR', 98)).size).toBe(40);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('не использует неизвестную валюту из снимка партнёра', async () => {
    const expense = await addExpense({ ...item });
    expect(readSnapshot({ v: 1, categories: [], expenses: [{ ...expense, currency: '€' }, expense] }).expenses).toEqual([expense]);
  });

  it('переводит сообщения и CSV, сохраняя введённые пользователем названия', async () => {
    const expense = await addExpense({ ...item });
    const cats = await db.categories.toArray();
    try {
      setLanguage('it');
      expect(() => parseBackup('bad')).toThrow('File illeggibile');
      expect(expensesToCsv([expense], cats)).toContain('Data;Importo;Valuta');
      expect(expensesToCsv([expense], cats)).toContain('Bar e ristoranti;Pranzo');
      setLanguage('en');
      expect(() => parseBackup('bad')).toThrow('Unreadable file');
      expect(
        expensesToCsv(
          [expense],
          cats.map((c) => ({ ...c, name: 'My Place' })),
        ),
      ).toContain('My Place;Pranzo');
    } finally {
      setLanguage('ru');
    }
  });
});
