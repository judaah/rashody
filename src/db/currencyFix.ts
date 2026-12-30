import { db, SETTING_PARTNER, SETTING_PARTNER_FIXES, type Expense } from './db';
import { getSetting, setSetting, updateExpense } from './repo';
import { resolveRate } from './rates';
import { today } from '../lib/dates';
import { toRub } from '../lib/rates';
import { t } from '../lib/i18n';

export type CurrencyFix = Pick<Expense, 'id' | 'amount' | 'date' | 'currency' | 'rate' | 'amountRub' | 'createdAt'> & {
  euroRate: number;
  source: 'manual' | 'cbr';
};

export function canFix(e: Expense) {
  return e.source !== 'qr' && needsEuro(e);
}

type LocalFixes = { device: string; items: CurrencyFix[]; autoEuro?: boolean };
export type PartnerAmount = Expense & { localFix?: boolean; autoEuro?: boolean; pendingRate?: boolean };

export async function autoEuroDevice() {
  const saved = await getSetting<LocalFixes | null>(SETTING_PARTNER_FIXES, null);
  return saved?.autoEuro ? saved.device : null;
}

export async function setAutoEuro(device: string, enabled: boolean) {
  await db.transaction('rw', db.settings, async () => {
    if (!device || (await getSetting<{ device: string } | null>(SETTING_PARTNER, null))?.device !== device) throw changed();
    const saved = await getSetting<LocalFixes | null>(SETTING_PARTNER_FIXES, null);
    await setSetting(SETTING_PARTNER_FIXES, { device, items: saved?.device === device ? saved.items : [], autoEuro: enabled });
  });
}

// Правило включается явно для конкретного партнёра. Суммы, уже пересчитанные
// автором, и записи в других валютах не переоцениваем.
function needsEuro(e: Expense) {
  return e.currency === 'RUB' || (e.currency === 'EUR' && e.rate === 1 && e.amountRub === e.amount);
}

// Сеть работает отдельно от liveQuery. Сначала загружаем самые свежие даты,
// один запрос за раз, в том числе после получения нового снимка.
export async function refreshPartnerRates(active: () => boolean) {
  const dates = new Set((await db.partnerExpenses.toArray()).filter(needsEuro).map((e) => e.date));
  const known = new Set((await db.rates.where('currency').equals('EUR').toArray()).map((r) => r.date));
  for (const date of [...dates].sort().reverse()) {
    if (!active() || !navigator.onLine) return;
    if (!known.has(date)) await resolveRate('EUR', date);
  }
}

async function ratesForDates(rows: Expense[]) {
  const rates = (await db.rates.where('currency').equals('EUR').sortBy('date')).filter((r) => Number.isFinite(r.rate) && r.rate > 1);
  const byDate = new Map<string, (typeof rates)[number]>();
  if (!rates.length) return byDate;
  const dates = [...new Set(rows.filter(needsEuro).map((e) => e.date))].sort();
  const now = today();
  const fallback = rates.filter((r) => r.date <= now).at(-1) ?? rates[0];
  let idx = -1;
  for (const date of dates) {
    while (idx + 1 < rates.length && rates[idx + 1].date <= date) idx++;
    byDate.set(date, idx < 0 ? fallback : rates[idx]);
  }
  return byDate;
}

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

export async function partnerView(rows: Expense[]): Promise<PartnerAmount[]> {
  const fixes = await getSetting<LocalFixes | null>(SETTING_PARTNER_FIXES, null);
  if (!fixes || fixes.device !== (await getSetting<{ device: string } | null>(SETTING_PARTNER, null))?.device) return rows;
  const byId = new Map(fixes.items.map((f) => [f.id, f]));
  const rates = fixes.autoEuro ? await ratesForDates(rows) : null;
  return rows.map((e) => {
    const fix = byId.get(e.id);
    if (fix && matches(e, fix))
      return { ...e, currency: 'EUR', rate: fix.euroRate, rateSource: fix.source, amountRub: toRub(e.amount, fix.euroRate), localFix: true };
    if (!rates || !needsEuro(e)) return e;
    const quote = rates.get(e.date);
    // Без курса оставляем сумму в евро и явно помечаем неполный итог.
    if (!quote) return { ...e, currency: 'EUR', amountRub: 0, rate: 0, pendingRate: true, autoEuro: true };
    return {
      ...e,
      currency: 'EUR',
      amountRub: toRub(e.amount, quote.rate),
      rate: quote.rate,
      rateSource: quote.date === e.date ? 'cbr' : 'stale',
      autoEuro: true,
    };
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
      await setSetting(SETTING_PARTNER_FIXES, { device, autoEuro: prev?.device === device && prev.autoEuro, items: [...items, ...fixes] });
    } else {
      for (const f of fixes) await updateExpense(f.id, { currency: 'EUR', rate: f.euroRate, rateSource: f.source });
    }
  });
}

export async function undoPartnerFix(device: string, id: string) {
  await db.transaction('rw', db.settings, async () => {
    const prev = await getSetting<LocalFixes | null>(SETTING_PARTNER_FIXES, null);
    if (prev?.device === device) await setSetting(SETTING_PARTNER_FIXES, { ...prev, items: prev.items.filter((f) => f.id !== id) });
  });
}
