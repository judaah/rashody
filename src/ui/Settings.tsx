import { IconBudget, IconTemplate, IconImport, IconList } from './icons';
import { useEffect, useRef, useState } from 'preact/hooks';
import { db, type Category } from '../db/db';
import { getSetting, SETTING_LAST_BACKUP } from '../db/repo';
import { latestRateDate, recalcStaleExpenses, refreshRates, SETTING_RATES_REFRESHED } from '../db/rates';
import { RUB } from '../lib/money';
import { formatRate } from '../lib/rates';
import { setAutoEuro } from '../db/currencyFix';
import { CurrencyFixSheet } from './CurrencyFixSheet';
import { CurrencyPicker } from './CurrencyPicker';
import { LanguagePicker } from './LanguagePicker';
import { locale, setLanguage, t } from '../lib/i18n';
import {
  useMoney,
  useRequestedCurrency,
  useInputCurrency,
  chooseCurrency,
  SETTING_DISPLAY_CURRENCY,
  SETTING_INPUT_CURRENCY,
} from './displayMoney';
import { parseBackup, restoreBackup } from '../lib/backup';
import { formatShortDate, toISODate } from '../lib/dates';
import { useLive } from '../lib/hooks';
import { Budgets } from './Budgets';
import { Categories } from './Categories';
import { Import } from './Import';
import { Partner } from './Partner';
import { getPartner } from '../db/sync';
import { Templates } from './Templates';
import { saveBackupFile, saveCsvFile } from './files';
import { showToast } from './toast';
import { IconChevron, IconPartner, IconExchange, IconWallet, IconRefresh } from './icons';

function useStorageInfo() {
  const [info, setInfo] = useState<{ persisted: boolean | null; usage: number | null }>({ persisted: null, usage: null });
  useEffect(() => {
    const s = navigator.storage;
    if (!s) return;
    Promise.all([s.persisted?.() ?? Promise.resolve(null), s.estimate?.() ?? Promise.resolve(null)])
      .then(([persisted, est]) => setInfo({ persisted, usage: est?.usage ?? null }))
      .catch(() => undefined);
  }, []);
  return info;
}

/** «сегодня в 15:30» или «24 октября». */
function refreshedText(ts: number): string {
  const d = new Date(ts);
  if (toISODate(d) === toISODate(new Date()))
    return `${t('сегодня в', 'today at', 'oggi alle')} ${d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}`;
  return formatShortDate(toISODate(d));
}

const formatBytes = (b: number) =>
  b < 1024 * 1024
    ? `${Math.max(1, Math.round(b / 1024))} ${t('КБ', 'KB', 'KB')}`
    : `${(b / 1024 / 1024).toLocaleString(locale(), { maximumFractionDigits: 1 })} ${t('МБ', 'MB', 'MB')}`;

export function Settings({
  categoryList,
  categories,
  onShowHistory,
  autoEuro,
  onEuroEnabled,
  inviteCode = null,
}: {
  categoryList: Category[];
  categories: Map<string, Category>;
  onShowHistory: () => void;
  autoEuro: boolean;
  onEuroEnabled: () => void;
  inviteCode?: string | null;
}) {
  const [screen, setScreen] = useState<'main' | 'categories' | 'templates' | 'budgets' | 'import' | 'partner'>(inviteCode ? 'partner' : 'main');
  const partner = useLive(() => getPartner(), []);
  const lastBackup = useLive(() => getSetting<number | null>(SETTING_LAST_BACKUP, null), []);
  const counts = useLive(
    async () => ({ expenses: await db.expenses.count(), templates: await db.templates.count(), budgets: await db.budgets.count() }),
    [],
  );
  const count = counts?.expenses;
  const displayCode = useRequestedCurrency();
  const inputCode = useInputCurrency();
  const money = useMoney();
  useEffect(() => {
    document.querySelector('.screen')?.scrollTo(0, 0);
  }, [screen]);
  const rates = useLive(
    async () => ({
      date: await latestRateDate(),
      refreshedAt: await getSetting<number | null>(SETTING_RATES_REFRESHED, null),
    }),
    [],
  );
  const [picker, setPicker] = useState<typeof SETTING_INPUT_CURRENCY | typeof SETTING_DISPLAY_CURRENCY | null>(null);
  const [fix, setFix] = useState(false);
  const [ratesBusy, setRatesBusy] = useState(false);
  const storage = useStorageInfo();
  const fileInput = useRef<HTMLInputElement>(null);

  const back = () => setScreen('main');
  if (screen === 'categories') return <Categories categories={categoryList} onBack={back} />;
  if (screen === 'templates') return <Templates categories={categories} categoryList={categoryList} onBack={back} />;
  if (screen === 'budgets') return <Budgets categories={categories} categoryList={categoryList} onBack={back} />;
  if (screen === 'partner') return <Partner onBack={back} inviteCode={inviteCode} />;
  if (screen === 'import') return <Import categoryList={categoryList} onBack={back} onShowHistory={onShowHistory} />;

  const run = (fn: () => Promise<void>) => () =>
    fn().catch((err) => {
      console.error(err);
      showToast(err instanceof Error ? err.message : t('Что-то пошло не так', 'Something went wrong', 'Si è verificato un errore'));
    });

  const onRestoreFile = run(async () => {
    const input = fileInput.current;
    const file = input?.files?.[0];
    if (!input || !file) return;
    input.value = '';
    const backup = parseBackup(await file.text());
    const date = formatShortDate(toISODate(new Date(backup.exportedAt)));
    const n = backup.tables.expenses.length;
    const ok = window.confirm(
      t(
        `Восстановить копию от ${date}? Текущие данные будут удалены. Сейчас трат: ${count ?? 0}, в копии: ${n}.`,
        `Restore the backup from ${date}? This will replace all current data. Expenses now: ${count ?? 0}. In backup: ${n}.`,
        `Ripristinare il backup del ${date}? I dati attuali saranno sostituiti. Spese attuali: ${count ?? 0}. Nel backup: ${n}.`,
      ),
    );
    if (!ok) return;
    await restoreBackup(backup);
    showToast(t(`Восстановлено трат: ${n}`, `Expenses restored: ${n}`, `Spese ripristinate: ${n}`));
  });

  const updateRates = async () => {
    setRatesBusy(true);
    try {
      const date = await refreshRates();
      const fixed = await recalcStaleExpenses();
      const label = t('Курсы ЦБ', 'Exchange rates', 'Tassi di cambio');
      const updated = t('Обновлено трат', 'Expenses updated', 'Spese aggiornate');
      showToast(
        date
          ? `${label} · ${formatShortDate(date)}${fixed ? ` · ${updated}: ${fixed}` : ''}`
          : t('Курсы недоступны', 'Rates unavailable', 'Cambi non disponibili'),
      );
    } catch {
      showToast(
        t(
          'Не удалось обновить курсы. Проверь соединение.',
          'Could not update rates. Check your connection.',
          'Impossibile aggiornare i cambi. Controlla la connessione.',
        ),
      );
    } finally {
      setRatesBusy(false);
    }
  };

  const wipe = run(async () => {
    if (
      !window.confirm(
        t(
          'Удалить все траты, категории и настройки? Это действие необратимо.',
          'Permanently delete all expenses, categories and settings?',
          'Eliminare definitivamente tutte le spese, le categorie e le impostazioni?',
        ),
      )
    )
      return;
    if (
      !window.confirm(
        t(
          'Точно удалить? Без копии данные пропадут навсегда.',
          'Are you sure? Without a backup, your data will be lost forever.',
          'Confermi? Senza un backup i dati andranno persi per sempre.',
        ),
      )
    )
      return;
    await db.delete();
    setLanguage('ru');
    try {
      localStorage.removeItem('rashody.scope');
    } catch {
      /* приватный режим */
    }
    location.reload();
  });

  const toolIcons = { categories: IconList, templates: IconTemplate, budgets: IconBudget, import: IconImport };
  const tools = [
    ['categories', t('Категории', 'Categories', 'Categorie'), categoryList.filter((c) => !c.archived).length],
    ['templates', t('Шаблоны', 'Templates', 'Modelli'), counts?.templates],
    ['budgets', t('Бюджеты', 'Budgets', 'Budget'), counts?.budgets],
    ['import', t('Импорт выписки', 'Import statement', 'Importa estratto conto'), 'CSV, Excel'],
  ] as const;

  return (
    <div class="screen-body settings">
      <header class="screen-head">
        <h1 class="screen-title">{t('Настройки', 'Settings', 'Impostazioni')}</h1>
      </header>
      <div class="card">
        <LanguagePicker />
        <button class="row" onClick={() => setScreen('partner')} data-testid="open-partner">
          <IconPartner size={20} />
          <span class="row-main">
            <span class="row-title">{t('Партнёр', 'Partner', 'Partner')}</span>
            <span class="row-sub">
              {partner
                ? partner.name || t('Подключён', 'Connected', 'Connesso')
                : t('Видеть траты друг друга', 'See each other’s expenses', 'Condividi le spese')}
            </span>
          </span>
          <IconChevron size={18} />
        </button>
      </div>

      <section class="group">
        <h2 class="group-head">{t('Валюта и курсы', 'Currencies and rates', 'Valute e cambi')}</h2>
        <div class="card">
          <button class="row" onClick={() => setPicker(SETTING_INPUT_CURRENCY)} data-testid="input-currency">
            <IconWallet size={20} />
            <span class="row-main">
              <span class="row-title">{t('Моя валюта', 'My currency', 'La mia valuta')}</span>
              <span class="row-sub">{t('Для новых трат и шаблонов', 'New expenses and templates', 'Nuove spese e modelli')}</span>
            </span>
            <span class="currency-tag">{inputCode}</span>
            <IconChevron size={18} />
          </button>
          <button class="row" onClick={() => setPicker(SETTING_DISPLAY_CURRENCY)} data-testid="display-currency">
            <IconExchange size={20} />
            <span class="row-main">
              <span class="row-title">{t('Валюта итогов', 'Totals currency', 'Valuta dei totali')}</span>
              <span class="row-sub">
                {displayCode === RUB
                  ? t('По курсу каждой траты', 'Using each recorded rate', 'Cambio di ogni spesa')
                  : displayCode === money.code
                    ? formatRate(money.rate, displayCode, 6)
                    : t('Пока нет курса. Итоги в рублях', 'No rate yet. Totals in rubles', 'Cambio assente. Totali in rubli')}
              </span>
            </span>
            <span class="currency-tag">{displayCode}</span>
            <IconChevron size={18} />
          </button>
          {partner && (
            <button
              class="row euro-auto"
              role="switch"
              aria-checked={autoEuro}
              data-testid="partner-euro"
              onClick={run(async () => {
                await setAutoEuro(partner.device, !autoEuro);
                if (!autoEuro) {
                  if (displayCode !== RUB) await chooseCurrency(SETTING_DISPLAY_CURRENCY, RUB);
                  onEuroEnabled();
                }
              })}
            >
              <IconPartner size={20} />
              <span class="row-main">
                <span class="row-title">{t('Траты партнёра в евро', 'Partner expenses in euros', 'Spese del partner in euro')}</span>
                <span class="row-sub">
                  {t(
                    'Считать все суммы партнёра со знаком ₽ расходами в евро. Общий итог в рублях только на этом устройстве.',
                    'Treat every partner amount marked ₽ as euros and add it to my total in rubles. Only on this device.',
                    'Considera in euro tutte le spese del partner indicate in ₽ e sommale alle mie in rubli. Solo su questo dispositivo.',
                  )}
                </span>
              </span>
              <span aria-hidden="true" class="euro-toggle" />
            </button>
          )}
          {!!count && (
            <button class="row" onClick={() => setFix(true)}>
              <IconExchange size={20} />
              <span class="row-main">
                <span class="row-title">{t('Исправить валюту трат', 'Correct expense currency', 'Correggi valuta delle spese')}</span>
                <span class="row-sub">
                  {t('Покупки в евро, записанные в рублях', 'Euro purchases recorded as rubles', 'Acquisti in euro registrati in rubli')}
                </span>
              </span>
              <IconChevron size={18} />
            </button>
          )}
          <button class="row" onClick={run(updateRates)} disabled={ratesBusy}>
            <IconRefresh size={20} />
            <span class="row-main">
              <span class="row-title accent">
                {ratesBusy ? t('Загружаю…', 'Loading…', 'Caricamento…') : t('Обновить курсы ЦБ', 'Update rates', 'Aggiorna cambi')}
              </span>
              <span class="row-sub">
                {rates?.date
                  ? formatShortDate(rates.date) +
                    (rates.refreshedAt ? ' · ' + t('проверено', 'checked', 'verifica') + ' ' + refreshedText(rates.refreshedAt) : '')
                  : t('Курсы ещё не загружались', 'No rates downloaded yet', 'Nessun cambio scaricato')}
              </span>
            </span>
          </button>
        </div>
        <p class="footnote">
          {displayCode === RUB
            ? t(
                'У каждого своя валюта. В рублёвых итогах учитывается курс, сохранённый с каждой тратой.',
                'Each partner chooses a currency. Ruble totals use the rate saved with each expense.',
                'Ogni partner sceglie la propria valuta. In rubli si usa il cambio registrato per ogni spesa.',
              )
            : t(
                `Траты в ${displayCode} сохраняют исходную сумму. Остальные пересчитываются из рублей по последнему курсу ЦБ.`,
                `Expenses in ${displayCode} keep their original amount. Other expenses are converted from rubles at the latest Bank of Russia rate.`,
                `Le spese in ${displayCode} restano invariate. Le altre sono convertite dai rubli all’ultimo cambio della Banca di Russia.`,
              )}
        </p>
        {fix && <CurrencyFixSheet categories={categories} onClose={() => setFix(false)} onDone={() => setFix(false)} />}
        {picker && (
          <CurrencyPicker
            value={picker === SETTING_INPUT_CURRENCY ? inputCode : displayCode}
            onPick={(code) => void run(() => chooseCurrency(picker, code))()}
            onClose={() => setPicker(null)}
          />
        )}
      </section>

      <section class="group">
        <h2 class="group-head">{t('Учёт расходов', 'Manage expenses', 'Gestione spese')}</h2>
        <div class="card">
          {tools.map(([id, name, value]) => (
            <button key={id} class="row" onClick={() => setScreen(id)}>
              {toolIcons[id]({ size: 20 })}
              <span class="row-main row-title">{name}</span>
              <span class="row-value">{value ?? '…'}</span>
              <IconChevron size={18} />
            </button>
          ))}
        </div>
      </section>

      <section class="group">
        <h2 class="group-head">{t('Резервная копия', 'Backup', 'Backup')}</h2>
        <div class="card">
          <button class="row" onClick={run(saveBackupFile)}>
            <span class="row-main">
              <span class="row-title accent">{t('Сохранить бэкап', 'Save backup', 'Salva backup')}</span>
              <span class="row-sub">
                {lastBackup
                  ? t('Последняя копия', 'Last backup', 'Ultimo backup') + ' · ' + formatShortDate(toISODate(new Date(lastBackup)))
                  : t('Копий ещё нет', 'No backups yet', 'Nessun backup')}
              </span>
            </span>
          </button>
          <button class="row" onClick={() => fileInput.current?.click()}>
            <span class="row-main row-title accent">{t('Восстановить из файла', 'Restore from file', 'Ripristina da file')}</span>
          </button>
          <button class="row" onClick={run(saveCsvFile)}>
            <span class="row-main row-title accent">{t('Выгрузить траты в CSV', 'Export expenses to CSV', 'Esporta spese in CSV')}</span>
          </button>
        </div>
        <p class="footnote">
          {t(
            'Траты хранятся на этом устройстве. Сохрани копию в «Файлы» перед удалением приложения. В копии только твои данные.',
            'Expenses are stored on this device. Save a backup to Files before deleting the app. Backups include only your own data.',
            'Le spese sono salvate sul dispositivo. Prima di eliminare l’app, salva un backup in File. Il backup contiene solo i tuoi dati.',
          )}
        </p>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={onRestoreFile} />
      </section>

      <section class="group">
        <h2 class="group-head">{t('Хранилище', 'Storage', 'Spazio di archiviazione')}</h2>
        <div class="card">
          <div class="row">
            <span class="row-main row-title">{t('Трат записано', 'Expenses saved', 'Spese registrate')}</span>
            <span class="row-value num">{count ?? '…'}</span>
          </div>
          {storage.usage !== null && (
            <div class="row">
              <span class="row-main row-title">{t('Занято', 'Space used', 'Spazio utilizzato')}</span>
              <span class="row-value">{formatBytes(storage.usage)}</span>
            </div>
          )}
          {storage.persisted !== null && (
            <div class="row">
              <span class="row-main row-title">{t('Защита от очистки', 'Persistent storage', 'Archiviazione persistente')}</span>
              <span class="row-value">{storage.persisted ? t('включена', 'on', 'attiva') : t('нет', 'off', 'no')}</span>
            </div>
          )}
        </div>
      </section>
      <section class="group">
        <div class="card">
          <button class="row" onClick={wipe}>
            <span class="row-main row-title danger">{t('Удалить все данные', 'Delete all data', 'Elimina tutti i dati')}</span>
          </button>
        </div>
        <p class="footnote center">
          {t('Расходы', 'Expenses', 'Spese')} {__APP_VERSION__} · {__BUILD_DATE__}
        </p>
      </section>
    </div>
  );
}
