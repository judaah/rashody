import { db, SETTING_PARTNER, SETTING_PARTNER_FIXES, type Expense } from './db';
import { getSetting, setSetting, updateExpense } from './repo';
import { toRub } from '../lib/rates';
import { t } from '../lib/i18n';

export type CurrencyFix = Pick<Expense, 'id' | 'amount' | 'date' | 'currency' | 'rate' | 'amountRub' | 'createdAt'> & {
  euroRate: number;
  source: 'manual' | 'cbr';
};

export function canFix(e: Expense) {
  return e.source !== 'qr' && (e.currency === 'RUB' || (e.currency === 'EUR' && e.rate === 1 && e.amountRub === e.amount));
}

type LocalFixes = { device: string; items: CurrencyFix[] };

function matches(e: Expense, f: CurrencyFix) {
  return (
    e.id === f.id &&
    e.date === f.date &&
    e.createdAt === f.createdAt &&
    e.currency === f.currency &&
    e.amount === f.amount &&
    e.rate === f.rate &&
    e.amountRub === f.amountRub
  );
}

export function euroFix(e: Expense, euroRate: number, source: CurrencyFix['source']): CurrencyFix {
  const { id, amount, date, currency, rate, amountRub, createdAt } = e;
  if (!canFix(e) || !Number.isFinite(euroRate) || euroRate <= 1 || !Number.isSafeInteger(toRub(amount, euroRate))) {
    throw new Error(t('Проверь сумму и курс евро', 'Check the amount and euro rate', 'Controlla importo e cambio euro'));
  }
  return { id, amount, date, currency, rate, amountRub, createdAt, euroRate, source };
}

export async function partnerView(rows: Expense[]) {
  const fixes = await getSetting<LocalFixes | null>(SETTING_PARTNER_FIXES, null);
  if (!fixes || fixes.device !== (await getSetting<{ device: string } | null>(SETTING_PARTNER, null))?.device) return rows;
  const byId = new Map(fixes.items.map((f) => [f.id, f]));
  return rows.map((e) => {
    const fix = byId.get(e.id);
    // Как только автор уточнит валюту, дату или сумму, показываем его данные.
    if (!fix || !matches(e, fix)) return e;
    return { ...e, currency: 'EUR', rate: fix.euroRate, rateSource: fix.source, amountRub: toRub(e.amount, fix.euroRate), localFix: true };
  });
}

const changed = () =>
  new Error(t('Данные изменились. Открой список заново.', 'Data changed. Reopen the list.', 'Dati modificati. Riapri l’elenco.'));

// Собственные записи сохраняются обычным путём. Поправка к чужой записи
// существует лишь на этом телефоне и никогда не уходит в снимок пары.
export async function applyFixes(fixes: CurrencyFix[], device?: string) {
  if (!fixes.length) return;
  const table = device ? db.partnerExpenses : db.expenses;
  await db.transaction('rw', [table, db.settings], async () => {
    const ids = fixes.map((f) => f.id);
    const current = await table.bulkGet(ids);
    for (const [i, f] of fixes.entries()) {
      const e = current[i];
      if (!e || !matches(e, f)) throw changed();
      euroFix(e, f.euroRate, f.source);
    }
    if (device) {
      if ((await getSetting<{ device: string } | null>(SETTING_PARTNER, null))?.device !== device) throw changed();
      const prev = await getSetting<LocalFixes | null>(SETTING_PARTNER_FIXES, null);
      const items = prev?.device === device ? prev.items.filter((f) => !ids.includes(f.id)) : [];
      await setSetting(SETTING_PARTNER_FIXES, { device, items: [...items, ...fixes] });
    } else {
      for (const f of fixes) await updateExpense(f.id, { currency: 'EUR', rate: f.euroRate, rateSource: f.source });
    }
  });
}

export async function undoPartnerFix(device: string, id: string) {
  await db.transaction('rw', db.settings, async () => {
    const prev = await getSetting<LocalFixes | null>(SETTING_PARTNER_FIXES, null);
    if (prev?.device === device) await setSetting(SETTING_PARTNER_FIXES, { device, items: prev.items.filter((f) => f.id !== id) });
  });
}
