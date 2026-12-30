import { t, categoryName } from './i18n';
import {
  db,
  DEVICE_ONLY_SETTINGS,
  SETTING_PAIRING,
  SETTING_PARTNER,
  SETTING_PARTNER_FIXES,
  TABLE_NAMES,
  type Category,
  type Expense,
  type Setting,
  type TableName,
} from '../db/db';
import { SETTING_LAST_BACKUP } from '../db/repo';

export const BACKUP_APP = 'rashody';
export const BACKUP_FORMAT = 1;

export interface BackupFile {
  app: typeof BACKUP_APP;
  format: number;
  exportedAt: string;
  tables: Record<TableName, unknown[]>;
}

const DAY = 24 * 60 * 60 * 1000;
export const BACKUP_REMIND_DAYS = 14;

export async function exportBackup(now: Date = new Date()): Promise<BackupFile> {
  return db.transaction('r', db.tables, async () => {
    const tables = {} as Record<TableName, unknown[]>;
    for (const name of TABLE_NAMES) tables[name] = await db.table(name).toArray();
    // Дата бэкапа внутри самого бэкапа бессмысленна, а ключ пары в файле в iCloud — лишний риск.
    tables.settings = (tables.settings as Array<{ key: string }>).filter(
      (s) => s.key !== SETTING_LAST_BACKUP && !DEVICE_ONLY_SETTINGS.includes(s.key),
    );
    return { app: BACKUP_APP, format: BACKUP_FORMAT, exportedAt: now.toISOString(), tables };
  });
}

export function backupFileName(now: Date = new Date()): string {
  const d = now.toISOString().slice(0, 10);
  return `rashody-backup-${d}.json`;
}

class BackupError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

function checkExpense(e: unknown, i: number): asserts e is Expense {
  const n = i + 1;
  const where = t(`Файл повреждён: трата №${n}`, `Damaged file: expense #${n}`, `File danneggiato: spesa n. ${n}`);
  const error = (ru: string, en: string, it: string) => new BackupError(where + t(ru, en, it));
  if (!isObj(e)) throw new BackupError(where);
  if (!isStr(e.id) || !e.id) throw error(' без id', ' is missing its ID', ' senza ID');
  if (!isInt(e.amount) || !isInt(e.amountRub)) throw error(', сумма не в копейках', ', invalid amount', ', importo non valido');
  if (!isStr(e.currency) || !/^[A-Z]{3}$/.test(e.currency) || typeof e.rate !== 'number' || !Number.isFinite(e.rate) || e.rate <= 0)
    throw error(', валюта или курс', ', invalid currency or rate', ', valuta o cambio non valido');
  if (!isStr(e.categoryId)) throw error(', категория', ', invalid category', ', categoria non valida');
  if (!isStr(e.date) || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) throw error(', дата', ', invalid date', ', data non valida');
  if (!isStr(e.note) || !isStr(e.source)) throw new BackupError(where);
  if (!isInt(e.createdAt) || !isInt(e.updatedAt)) throw error(', время', ', invalid time', ', orario non valido');
}

function checkCategory(c: unknown, i: number): asserts c is Category {
  if (!isObj(c) || !isStr(c.id) || !isStr(c.name) || !isStr(c.emoji) || !isStr(c.color) || !isInt(c.order) || typeof c.archived !== 'boolean') {
    throw new BackupError(
      t(`Файл повреждён: категория №${i + 1}`, `Damaged file: category #${i + 1}`, `File danneggiato: categoria n. ${i + 1}`),
    );
  }
}

/** Проверяет разобранный JSON и возвращает его как бэкап, иначе бросает ошибку с понятным текстом. */
export function validateBackup(data: unknown): BackupFile {
  if (!isObj(data) || data.app !== BACKUP_APP)
    throw new BackupError(t('Это не бэкап приложения «Расходы»', 'This is not an Expenses backup.', 'Questo file non è un backup di Spese.'));
  if (!isInt(data.format))
    throw new BackupError(
      t('Файл повреждён: нет версии формата', 'Damaged file: missing format version.', 'File danneggiato: manca la versione del formato.'),
    );
  if (data.format > BACKUP_FORMAT)
    throw new BackupError(
      t(
        'Бэкап сделан более новой версией приложения — сначала обнови приложение',
        'A newer version created this backup. Update the app first.',
        'Questo backup proviene da una versione più recente. Aggiorna prima l’app.',
      ),
    );
  if (!isStr(data.exportedAt) || !Number.isFinite(Date.parse(data.exportedAt)) || !isObj(data.tables))
    throw new BackupError(t('Файл повреждён', 'Damaged file', 'File danneggiato'));
  const tables = data.tables;
  for (const name of TABLE_NAMES) {
    if (tables[name] === undefined && name !== 'expenses' && name !== 'categories') tables[name] = [];
    if (!Array.isArray(tables[name]))
      throw new BackupError(t(`Файл повреждён: раздел ${name}`, `Damaged file: section ${name}`, `File danneggiato: sezione ${name}`));
  }
  const categories = tables.categories as unknown[];
  const expenses = tables.expenses as unknown[];
  categories.forEach(checkCategory);
  expenses.forEach(checkExpense);
  if (categories.length === 0)
    throw new BackupError(t('В бэкапе нет категорий', 'The backup has no categories.', 'Il backup non contiene categorie.'));
  const catIds = new Set((categories as Category[]).map((c) => c.id));
  const expenseIds = new Set((expenses as Expense[]).map((e) => e.id));
  if (catIds.size !== categories.length || expenseIds.size !== expenses.length)
    throw new BackupError(t('В копии повторяются идентификаторы', 'Duplicate IDs in the backup', 'ID duplicati nel backup'));
  const templateIds = new Set<string>();
  for (const entry of tables.templates as unknown[]) {
    if (
      !isObj(entry) ||
      !isStr(entry.id) ||
      !entry.id ||
      templateIds.has(entry.id) ||
      !isStr(entry.categoryId) ||
      !catIds.has(entry.categoryId) ||
      !isStr(entry.name) ||
      !isInt(entry.amount) ||
      !isInt(entry.order) ||
      (entry.currency !== undefined && (!isStr(entry.currency) || !/^[A-Z]{3}$/.test(entry.currency)))
    )
      throw new BackupError(t('Файл повреждён: шаблоны', 'Damaged file: templates', 'File danneggiato: modelli'));
    entry.currency ??= 'RUB';
    templateIds.add(entry.id);
  }
  for (const entry of tables.rates as unknown[]) {
    if (
      !isObj(entry) ||
      !isStr(entry.currency) ||
      !/^[A-Z]{3}$/.test(entry.currency) ||
      !isStr(entry.date) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) ||
      typeof entry.rate !== 'number' ||
      !Number.isFinite(entry.rate) ||
      entry.rate <= 0
    )
      throw new BackupError(t('Файл повреждён: курсы валют', 'Damaged file: exchange rates', 'File danneggiato: cambi'));
  }
  const orphan = (expenses as Expense[]).find((e) => !catIds.has(e.categoryId));
  if (orphan)
    throw new BackupError(
      t(
        `Файл повреждён: трата от ${orphan.date} ссылается на несуществующую категорию`,
        `Damaged file: the expense on ${orphan.date} refers to a missing category.`,
        `File danneggiato: la spesa del ${orphan.date} fa riferimento a una categoria inesistente.`,
      ),
    );
  return data as unknown as BackupFile;
}

export function parseBackup(text: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError(
      t('Файл не читается: это не JSON', 'Unreadable file. Select a JSON backup.', 'File illeggibile. Scegli un backup JSON.'),
    );
  }
  return validateBackup(data);
}

/** Полностью заменяет мои данные на содержимое бэкапа. Связь с партнёром остаётся. */
export async function restoreBackup(backup: BackupFile): Promise<void> {
  validateBackup(backup);
  await db.transaction('rw', db.tables, async () => {
    const pairing = await db.settings.get(SETTING_PAIRING);
    const partner = await db.settings.get(SETTING_PARTNER);
    const fixes = await db.settings.get(SETTING_PARTNER_FIXES);
    for (const name of TABLE_NAMES) {
      const table = db.table(name);
      await table.clear();
      await table.bulkPut(
        name === 'settings' ? backup.tables.settings.filter((s) => !DEVICE_ONLY_SETTINGS.includes((s as Setting).key)) : backup.tables[name],
      );
    }
    if (pairing) await db.settings.put(pairing);
    if (partner) await db.settings.put(partner);
    if (fixes) await db.settings.put(fixes);
    // отпечаток последней отправки не восстанавливаем — данные поменялись, пусть уйдут партнёру
    await db.settings.put({ key: SETTING_LAST_BACKUP, value: Date.parse(backup.exportedAt) });
  });
}

/**
 * Пора ли напомнить про бэкап: последний был больше 14 дней назад,
 * а если не было ни одного — прошло 14 дней с первой траты.
 */
export function needsBackupReminder(lastBackupAt: number | null, firstExpenseAt: number | null, now: number = Date.now()): boolean {
  if (firstExpenseAt === null) return false;
  const since = lastBackupAt ?? firstExpenseAt;
  return now - since > BACKUP_REMIND_DAYS * DAY;
}

const csvCell = (v: string) => (/[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csvAmount = (minor: number) => (minor / 100).toFixed(2).replace('.', ',');

/** CSV для Excel/Numbers: разделитель «;», запятая в дробях, BOM для кириллицы. */
export function expensesToCsv(expenses: Expense[], categories: Category[]): string {
  const names = new Map(categories.map((c) => [c.id, categoryName(c)]));
  const header = t(
    'Дата;Сумма;Валюта;Сумма в рублях;Категория;Заметка;Источник',
    'Date;Amount;Currency;Amount in RUB;Category;Note;Source',
    'Data;Importo;Valuta;Importo in RUB;Categoria;Nota;Origine',
  );
  const rows = [...expenses]
    .sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1))
    .map((e) =>
      [e.date, csvAmount(e.amount), e.currency, csvAmount(e.amountRub), names.get(e.categoryId) ?? '', e.note, e.source].map(csvCell).join(';'),
    );
  return '﻿' + [header, ...rows].join('\r\n') + '\r\n';
}
