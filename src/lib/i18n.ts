import type { Category } from '../db/db';
import { DEFAULT_CATEGORIES } from '../db/seed';

export const LANGUAGES = { ru: 'Русский', en: 'English', it: 'Italiano' } as const;
export type Language = keyof typeof LANGUAGES;
const locales = { ru: 'ru-RU', en: 'en-US', it: 'it-IT' };
const key = 'rashody.language';

function savedLanguage(): Language {
  try {
    const value = window.localStorage.getItem(key);
    if (value === 'it' || value === 'en') return value;
  } catch {
    // Без доступа к хранилищу язык можно менять до закрытия приложения.
  }
  return 'ru';
}

let current = savedLanguage();
export const language = () => current;
export const locale = () => locales[current];
export const t = (ru: string, en: string, it: string) => (current === 'ru' ? ru : current === 'it' ? it : en);

const listeners = new Set<(lang: Language) => void>();
export function watchLanguage(listener: (lang: Language) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setLanguage(lang: Language) {
  current = lang;
  try {
    window.localStorage.setItem(key, lang);
  } catch {
    // Приватный режим.
  }
  listeners.forEach((listener) => listener(lang));
}

const seeds = new Map(DEFAULT_CATEGORIES.map((c) => [c.id, c.name]));
const translations: Record<string, [string, string]> = {
  groceries: ['Groceries', 'Alimentari'],
  cafe: ['Cafés', 'Bar e ristoranti'],
  transport: ['Transport', 'Trasporti'],
  taxi: ['Taxi', 'Taxi'],
  home: ['Home & utilities', 'Casa e bollette'],
  subscriptions: ['Phone & subscriptions', 'Telefono e abbonamenti'],
  health: ['Health', 'Salute'],
  clothes: ['Clothing', 'Abbigliamento'],
  fun: ['Entertainment', 'Svago'],
  gifts: ['Gifts', 'Regali'],
  other: ['Other', 'Altro'],
};

/** Переводим только неизменённые стартовые названия. В базе и у партнёра они остаются прежними. */
export function categoryName(c?: Category): string {
  if (!c) return t('Без категории', 'Uncategorized', 'Senza categoria');
  if (seeds.get(c.id) !== c.name || !translations[c.id]) return c.name;
  return t(c.name, ...translations[c.id]);
}

const pluralRules = new Intl.PluralRules('ru-RU');
export function expenseCount(n: number) {
  const form = pluralRules.select(n);
  return (
    n + ' ' + t(form === 'one' ? 'трата' : form === 'few' ? 'траты' : 'трат', n === 1 ? 'expense' : 'expenses', n === 1 ? 'spesa' : 'spese')
  );
}
