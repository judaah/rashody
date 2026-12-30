import { t } from '../lib/i18n';
import { RUB } from '../lib/money';
import { CBR_CURRENCIES, toRub } from '../lib/rates';
import { resolveRate, type RateInfo } from './rates';
import { db, type Expense, type Rule } from './db';
import { addDays } from '../lib/dates';
import { merchantKey } from '../lib/autocat';
import type { Mapping } from '../lib/statement';

export async function allRules(): Promise<Rule[]> {
  return db.rules.toArray();
}

/** Запомнить «этот магазин → эта категория». Ключ правила — сам магазин, новое правило заменяет старое. */
export async function learnRules(items: Array<{ description: string; categoryId: string }>): Promise<number> {
  const rules = new Map<string, Rule>();
  for (const { description, categoryId } of items) {
    const pattern = merchantKey(description);
    if (pattern.length < 3) continue;
    rules.set(pattern, { id: `r:${pattern}`, pattern, categoryId });
  }
  await db.rules.bulkPut([...rules.values()]);
  return rules.size;
}

/** Настройка колонок, сохранённая для выписки с такой же шапкой. */
export async function findImportProfile(signature: string): Promise<Mapping | null> {
  const profile = await db.importProfiles.where('signature').equals(signature).first();
  return profile ? (profile.mapping as unknown as Mapping) : null;
}

export async function saveImportProfile(signature: string, name: string, mapping: Mapping): Promise<void> {
  await db.importProfiles.put({ id: `p:${signature}`, name, signature, mapping: { ...mapping } });
}

/** Какие строки этой выписки уже загружались раньше. */
export async function alreadyImported(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const found = await db.expenses.where('externalId').anyOf(ids).toArray();
  return new Set(found.map((e) => e.externalId!));
}

/** Траты рядом с периодом выписки (±1 день) — кандидаты на совпадение с ручными записями. */
export async function expensesNear(from: string, to: string): Promise<Expense[]> {
  return db.expenses.where('date').between(addDays(from, -1), addDays(to, 2), true, false).toArray();
}

export interface ImportItem {
  date: string;
  amount: number;
  categoryId: string;
  note: string;
  externalId: string;
}

export class ImportError extends Error {}

// Курсы загружаем только после подтверждения, один раз для каждой даты и до начала транзакции.
export async function importRates(
  items: ImportItem[],
  currency: string,
  manual?: number,
  signal?: AbortSignal,
  progress?: (count: number) => void,
) {
  const rates = new Map<string, RateInfo>();
  if (currency === RUB) return rates;
  if (!CBR_CURRENCIES.includes(currency) || (manual !== undefined && (!Number.isFinite(manual) || manual <= 0))) {
    throw new ImportError(t('Проверь валюту и курс', 'Check the currency and exchange rate', 'Verifica valuta e tasso di cambio'));
  }
  const dates = new Set(items.map((item) => item.date));
  for (const date of dates) {
    if (signal?.aborted) break;
    const info = manual === undefined ? await resolveRate(currency, date) : { date, rate: manual, source: 'manual' as const };
    if (!info || info.source === 'stale')
      throw new ImportError(
        t(
          `Нет курса ${currency} за ${date}. Проверь интернет или укажи единый курс.`,
          `No ${currency} rate for ${date}. Check your connection or enter a single rate.`,
          `Cambio ${currency} non disponibile per il ${date}. Controlla la connessione o indica un cambio unico.`,
        ),
      );
    if (signal?.aborted) break;
    rates.set(date, info);
    progress?.(rates.size);
  }
  return rates;
}

/** Все строки — одной транзакцией: либо загрузились все, либо ни одной. */
export async function importExpenses(items: ImportItem[], currency = RUB, rates = new Map<string, RateInfo>()): Promise<number> {
  const now = Date.now();
  // Внутри дня траты показываются по времени создания. Банки пишут выписку то сверху вниз
  // от новых к старым, то наоборот — подстраиваемся, чтобы порядок совпал с выпиской.
  const newestFirst = items.length > 1 && items[0].date > items[items.length - 1].date;
  const rows: Expense[] = items.map((it, i) => {
    const info = currency === RUB ? undefined : rates.get(it.date);
    const rate = currency === RUB ? 1 : info?.rate;
    if (!rate || rate <= 0 || !Number.isSafeInteger(it.amount) || !Number.isSafeInteger(toRub(it.amount, rate))) {
      throw new ImportError(t('Проверь сумму и курс', 'Check the amount and exchange rate', 'Verifica importo e tasso di cambio'));
    }
    return {
      id: crypto.randomUUID(),
      amount: it.amount,
      currency,
      amountRub: toRub(it.amount, rate),
      rate,
      ...(info ? { rateSource: info.source } : {}),
      categoryId: it.categoryId,
      date: it.date,
      note: it.note,
      source: 'import',
      externalId: it.externalId,
      createdAt: now + (newestFirst ? items.length - i : i),
      updatedAt: now,
    };
  });
  await db.transaction('rw', db.expenses, async () => {
    const ids = items.map((item) => item.externalId);
    if (new Set(ids).size !== ids.length || (await alreadyImported(ids)).size)
      throw new ImportError(
        t(
          'Выписка уже загружена. Выбери файл заново для проверки.',
          'Already imported. Select the file again to review it.',
          'Importazione già eseguita. Seleziona di nuovo il file per controllarlo.',
        ),
      );
    await db.expenses.bulkAdd(rows);
  });
  return rows.length;
}
