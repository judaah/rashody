// Валюта ввода и валюта итогов принадлежат владельцу устройства и не входят в снимок пары.
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { Expense } from '../db/db';
import { db } from '../db/db';
import { getSetting, setSetting } from '../db/repo';
import { latestRate, refreshRates } from '../db/rates';
import { formatMoney, formatMoneyCompact, RUB } from '../lib/money';
import { CBR_CURRENCIES, roundMinor } from '../lib/rates';
import { t } from '../lib/i18n';
import { showToast } from './toast';

export const SETTING_DISPLAY_CURRENCY = 'displayCurrency';
export const SETTING_INPUT_CURRENCY = 'inputCurrency';

export interface DisplayCurrency {
  code: string;
  /** Рублей за 1 единицу валюты; у рубля — 1. */
  rate: number;
  rateDate: string | null;
}

export const RUB_DISPLAY: DisplayCurrency = { code: RUB, rate: 1, rateDate: null };

const preferences = createContext({ input: RUB, requested: RUB, display: RUB_DISPLAY, explicitInput: false });
export const DisplayCurrencyProvider = preferences.Provider;
export const useInputCurrency = () => useContext(preferences).input;
export const useExplicitInput = () => useContext(preferences).explicitInput;
export const useRequestedCurrency = () => useContext(preferences).requested;

const supported = (code: string) => (CBR_CURRENCIES.includes(code) ? code : RUB);

export async function currencyPreferences() {
  // До 0.3 у телефона могла быть только валюта просмотра. Если валюта ввода
  // не задана отдельно, используем выбранную валюту даже без сети.
  const stored = await getSetting<string | null>(SETTING_DISPLAY_CURRENCY, null);
  const explicit = await getSetting<string | null>(SETTING_INPUT_CURRENCY, null);
  const input = supported(explicit ?? stored ?? RUB);
  const requested = supported(stored ?? input);
  const rate = requested === RUB ? null : await latestRate(requested);
  const display = rate && Number.isFinite(rate.rate) && rate.rate > 0 ? { code: requested, rate: rate.rate, rateDate: rate.date } : RUB_DISPLAY;
  return { input, requested, display, explicitInput: explicit !== null };
}

export async function chooseCurrency(key: typeof SETTING_DISPLAY_CURRENCY | typeof SETTING_INPUT_CURRENCY, code: string, linkInput = false) {
  await db.transaction('rw', db.settings, async () => {
    if (key === SETTING_DISPLAY_CURRENCY) {
      if (linkInput) await db.settings.delete(SETTING_INPUT_CURRENCY);
      else if (!(await db.settings.get(SETTING_INPUT_CURRENCY))) {
        await setSetting(SETTING_INPUT_CURRENCY, supported(await getSetting(SETTING_DISPLAY_CURRENCY, RUB)));
      }
    }
    await setSetting(key, code);
  });
  if (code === RUB || (await latestRate(code))) return;
  if (navigator.onLine) {
    try {
      await refreshRates();
    } catch {
      // Покажем понятное предупреждение ниже.
    }
  }
  const { requested, display, input } = await currencyPreferences();
  if (code === requested && display.code !== code) {
    showToast(
      t(
        `Пока нет курса ${code}. Итоги временно в рублях.`,
        `No ${code} rate yet. Totals are temporarily in rubles.`,
        `Cambio ${code} non disponibile. Totali provvisori in rubli.`,
      ),
    );
  } else if (code === input && !(await latestRate(code))) {
    showToast(
      t('Для новой траты укажи курс вручную', 'Enter the exchange rate when adding an expense', 'Inserisci il cambio quando aggiungi una spesa'),
    );
  }
}

/** Для рублёвых лимитов и предварительного расчёта в редакторе. */
export const toDisplay = (rubMinor: number, d: DisplayCurrency) => (d.code === RUB ? rubMinor : roundMinor(rubMinor / d.rate));

/**
 * Нативную сумму (например, EUR → EUR) никогда не пропускаем через RUB повторно.
 * В рублях используем уже зафиксированную стоимость, в остальных случаях — её
 * эквивалент по последнему курсу валюты просмотра. Округляем до сложения,
 * чтобы сумма видимых строк совпадала с итогом у обоих партнёров.
 */
export function moneyFor(d: DisplayCurrency) {
  const convert = (rub: number) => toDisplay(rub, d);
  const amount = (e: Expense) => (e.currency === d.code ? e.amount : convert(e.amountRub));
  const fmtDisplay = (minor: number) => formatMoney(minor, d.code);
  const fmtDisplayCompact = (minor: number) => formatMoneyCompact(minor, d.code);
  return {
    ...d,
    amount,
    convert,
    fmtDisplay,
    fmtDisplayCompact,
    sum: (expenses: Expense[]) => expenses.reduce((total, e) => total + amount(e), 0),
    fmt: (rub: number) => fmtDisplay(convert(rub)),
    fmtCompact: (rub: number) => fmtDisplayCompact(convert(rub)),
  };
}

export function useMoney() {
  return moneyFor(useContext(preferences).display);
}
