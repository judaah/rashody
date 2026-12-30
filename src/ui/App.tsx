import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { db, type Expense } from '../db/db';
import { autoEuroDevice, refreshPartnerRates } from '../db/currencyFix';
import { allCategories } from '../db/repo';
import { mergeCategories, type OwnedExpense, type Scope } from '../db/scope';
import { getPairing, getPartner } from '../db/sync';
import { useLive } from '../lib/hooks';
import { ExpenseEditor, type EditorState } from './ExpenseEditor';
import { Home } from './Home';
import { History } from './History';
import { Reports } from './Reports';
import { Settings } from './Settings';
import { showToast, Toasts } from './toast';
import { autoRefreshRates, recalcStaleExpenses } from '../db/rates';
import { currencyPreferences, DisplayCurrencyProvider } from './displayMoney';
import { expenseCount, t } from '../lib/i18n';
import { UpdatePrompt } from './UpdatePrompt';
import { initialOf, PartnerExpenseView, ScopeSwitch } from './partnerUi';
import { useSyncScheduler } from './syncRunner';
import { IconChart, IconHome, IconClock, IconPlus, IconSettings } from './icons';

type Tab = 'home' | 'history' | 'reports' | 'settings';

const tabs = (): Array<{ id: Tab; label: string; icon: () => preact.JSX.Element }> => [
  { id: 'home', label: t('Главная', 'Home', 'Home'), icon: () => <IconHome /> },
  { id: 'history', label: t('История', 'History', 'Cronologia'), icon: () => <IconClock /> },
  { id: 'reports', label: t('Отчёты', 'Reports', 'Report'), icon: () => <IconChart /> },
  { id: 'settings', label: t('Настройки', 'Settings', 'Impostazioni'), icon: () => <IconSettings /> },
];

const SCOPE_KEY = 'rashody.scope';

function savedScope(): Scope {
  try {
    const v = localStorage.getItem(SCOPE_KEY);
    return v === 'partner' || v === 'together' ? v : 'me';
  } catch {
    return 'me';
  }
}

/** inviteCode — открыли по ссылке-приглашению прямо в приложении: сразу показываем «Партнёр». */
export function App({ inviteCode = null }: { inviteCode?: string | null }) {
  const categoryList = useLive(() => allCategories(), []);
  const partnerCategories = useLive(() => db.partnerCategories.toArray(), []);
  const pairing = useLive(() => getPairing(), []);
  const partner = useLive(() => getPartner(), []);
  // Мои категории + свои категории партнёра: чтобы его траты показывались с его значками.
  const allCats = useMemo(() => mergeCategories(categoryList ?? [], partnerCategories ?? []), [categoryList, partnerCategories]);
  const categories = useMemo(() => new Map(allCats.map((c) => [c.id, c])), [allCats]);
  const [scopeChoice, setScopeChoice] = useState<Scope>(savedScope);
  const [partnerView, setPartnerView] = useState<OwnedExpense | null>(null);
  useSyncScheduler(!!pairing);
  const [tab, setTab] = useState<Tab>(inviteCode ? 'settings' : 'home');
  const [editor, setEditor] = useState<EditorState | null>(null);
  // key заставляет «Историю» начать заново с нужным фильтром категории и месяцем.
  const [historyView, setHistoryView] = useState<{ category: string | null; month: string | null; key: number }>({
    category: null,
    month: null,
    key: 0,
  });
  const scroller = useRef<HTMLElement>(null);

  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
  }, [tab, historyView.key]);

  // Курсы ЦБ обновляются сами (не чаще раза в 6 часов), а траты, записанные без сети
  // по старому курсу, пересчитываются, как только курс на их дату доступен.
  useEffect(() => {
    const tick = () =>
      void autoRefreshRates()
        .then(() => recalcStaleExpenses())
        .then(
          (n) =>
            n > 0 &&
            showToast(
              t(
                `По курсу ЦБ пересчитано: ${expenseCount(n)}`,
                `Updated exchange rates for ${expenseCount(n)}`,
                `Cambio aggiornato per ${expenseCount(n)}`,
              ),
            ),
        )
        .catch((err) => console.warn('rates', err));
    const onVisible = () => document.visibilityState === 'visible' && tick();
    tick();
    const timer = setInterval(tick, 60 * 60 * 1000);
    window.addEventListener('online', tick);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', tick);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const euroDevice = useLive(autoEuroDevice, []);
  const autoEuro = !!partner && euroDevice === partner.device;
  useEffect(() => {
    if (!autoEuro) return;
    let active = true;
    let busy = false;
    const tick = async () => {
      if (busy || !navigator.onLine || document.visibilityState === 'hidden') return;
      busy = true;
      try {
        await refreshPartnerRates(() => active && document.visibilityState !== 'hidden');
      } catch (err) {
        console.warn('EUR', err);
      } finally {
        busy = false;
      }
    };
    void tick();
    const timer = setInterval(tick, 60 * 60 * 1000);
    window.addEventListener('online', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('online', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [autoEuro, partner?.etag]);
  const currencies = useLive(currencyPreferences, []);

  if (!categoryList || !currencies) return null;

  // Переключатель «Я / Партнёр / Вместе» есть, только когда партнёр подключён.
  const hasPartner = !!partner;
  const scope: Scope = hasPartner ? scopeChoice : 'me';
  const partnerName = partner?.name || t('Партнёр', 'Partner', 'Partner');
  const setScope = (s: Scope) => {
    setScopeChoice(s);
    try {
      localStorage.setItem(SCOPE_KEY, s);
    } catch {
      // приватный режим — просто не запомним выбор
    }
  };

  const openExpense = (expense: Expense | OwnedExpense) =>
    'owner' in expense && expense.owner === 'partner' ? setPartnerView(expense) : setEditor({ mode: 'edit', expense });
  const showHistory = (category: string | null, month: string | null = null) => {
    setHistoryView((v) => ({ category, month, key: v.key + 1 }));
    setTab('history');
  };

  const add = (scan = false) => {
    if (scope === 'partner') setScope(autoEuro ? 'together' : 'me');
    setEditor({ mode: 'add', scan });
  };
  const addLabel = t('Добавить трату', 'Add expense', 'Aggiungi spesa');

  const scopeSwitch = hasPartner ? <ScopeSwitch scope={scope} onChange={setScope} partnerName={partnerName} /> : null;
  return (
    <DisplayCurrencyProvider value={currencies}>
      <div class="app">
        <main class="screen" ref={scroller}>
          <UpdatePrompt />
          {(tab === 'history' || tab === 'reports') && scopeSwitch}
          {tab === 'home' && (
            <Home
              key={scope}
              scopeSwitch={scopeSwitch}
              categories={categories}
              categoryList={categoryList}
              onOpen={openExpense}
              onOpenCategory={(id) => showHistory(id)}
              onShowHistory={() => showHistory(null)}
              onScanReceipt={() => add(true)}
              onAdd={() => add()}
              scope={scope}
              partnerName={partnerName}
              partnerMark={initialOf(partnerName)}
            />
          )}
          {tab === 'history' && (
            <History
              key={historyView.key}
              categories={categories}
              categoryList={allCats}
              initialCategory={historyView.category}
              initialMonth={historyView.month}
              onOpen={openExpense}
              scope={scope}
              partnerMark={initialOf(partnerName)}
            />
          )}
          {tab === 'reports' && <Reports categories={categories} onOpenCategory={(id, ym) => showHistory(id, ym)} scope={scope} />}
          {tab === 'settings' && (
            <Settings
              autoEuro={autoEuro}
              onEuroEnabled={() => {
                setScope('together');
                setTab('home');
              }}
              categoryList={categoryList}
              categories={categories}
              onShowHistory={() => showHistory(null)}
              inviteCode={inviteCode}
            />
          )}
        </main>

        <nav class="tabbar" aria-label={t('Навигация', 'Navigation', 'Navigazione')}>
          {tabs().map((item) => (
            <button
              key={item.id}
              class={`tab ${tab === item.id ? 'is-on' : ''}`}
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => (item.id === 'history' ? showHistory(null) : setTab(item.id))}
            >
              {item.icon()}
              <span>{item.label}</span>
            </button>
          ))}
          <button class="fab" onClick={() => add()} aria-label={addLabel}>
            <IconPlus size={30} />
          </button>
        </nav>

        {editor && <ExpenseEditor state={editor} categories={categoryList} onClose={() => setEditor(null)} />}
        {partnerView && (
          <PartnerExpenseView
            device={partner?.device}
            categories={categories}
            expense={partnerView}
            category={categories.get(partnerView.categoryId)}
            partnerName={partnerName}
            onClose={() => setPartnerView(null)}
          />
        )}
        <Toasts />
      </div>
    </DisplayCurrencyProvider>
  );
}
