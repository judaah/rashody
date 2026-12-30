import { t, locale } from '../lib/i18n';
import { useEffect, useRef, useState } from 'preact/hooks';
import { getMyName, getPairing, getPartner, joinPairing, leavePairing, setMyName, startPairing, SyncError } from '../db/sync';
import { pairLink, parsePairCode, pairCode, type PairSecret } from '../lib/pairing';
import { useLive } from '../lib/hooks';
import { QrScanSheet } from './QrScanSheet';
import { relay, runSync, SYNC_URL, useSyncStatus } from './syncRunner';
import { showToast } from './toast';
import { IconBack } from './icons';

// Адрес приложения: на него ведут QR и ссылка-приглашение.
const APP_URL = new URL(import.meta.env.BASE_URL, location.origin).href;
const WAITING_POLL_MS = 5_000;

const scanText = () => ({
  title: t('QR партнёра', 'Partner QR', 'QR del partner'),
  hint: t(
    'Наведи камеру на QR в приложении партнёра: «Настройки → Партнёр».',
    'Scan the QR code in your partner’s app under Settings → Partner.',
    'Inquadra il codice QR nell’app del partner in Impostazioni → Partner.',
  ),
  wrongCode: t(
    'Это не QR приложения «Расходы» — попроси партнёра открыть «Настройки → Партнёр»',
    'Ask your partner to show the Expenses QR code under Settings → Partner.',
    'Chiedi al partner di mostrare il codice QR di Spese in Impostazioni → Partner.',
  ),
  photoButton: t('Выбрать снимок экрана с QR', 'Choose a QR screenshot', 'Scegli uno screenshot del QR'),
  photoAction: t('выбери снимок экрана с QR', 'choose a QR screenshot', 'scegli uno screenshot del QR'),
});

function ago(ts: number, now = Date.now()): string {
  const min = Math.round((now - ts) / 60_000);
  if (min < 1) return t('только что', 'just now', 'adesso');
  if (min < 60) return t(`${min} мин назад`, `${min} min ago`, `${min} min fa`);
  const h = Math.round(min / 60);
  if (h < 24) return t(`${h} ч назад`, `${h} hr ago`, `${h} h fa`);
  return new Date(ts).toLocaleDateString(locale(), {
    day: 'numeric',
    month: 'long',
  });
}

const errorText = (err: unknown) =>
  err instanceof SyncError
    ? err.message
    : err instanceof TypeError
      ? t(
          'Нет связи с посредником. Проверь интернет и попробуй ещё раз.',
          'Couldn’t reach the server. Check your connection and try again.',
          'Impossibile raggiungere il server. Controlla la connessione e riprova.',
        )
      : t('Что-то пошло не так', 'Something went wrong', 'Si è verificato un errore');

/** QR со ссылкой-приглашением: его открывает и обычная камера айфона. Генератор грузим только здесь. */
function PairQr({ link }: { link: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    void import('qrcode')
      .then((QR) =>
        QR.toDataURL(link, {
          margin: 1,
          width: 560,
          errorCorrectionLevel: 'M',
        }),
      )
      .then(setSrc);
  }, [link]);
  return (
    <div class="pair-qr">
      {src ? (
        <img src={src} alt={t('QR-код для подключения партнёра', 'QR code for pairing', 'Codice QR per l’abbinamento')} />
      ) : (
        <span class="muted">{t('Рисую QR…', 'Creating QR code…', 'Creazione del QR…')}</span>
      )}
    </div>
  );
}

/** inviteCode — приложение открыли по ссылке-приглашению: предлагаем подключиться к нему. */
export function Partner({ onBack, inviteCode = null }: { onBack: () => void; inviteCode?: string | null }) {
  const pairing = useLive(() => getPairing(), []);
  const partner = useLive(() => getPartner(), []);
  const savedName = useLive(() => getMyName(), []);
  const sync = useSyncStatus();
  const [name, setName] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  // QR после подключения прячется сам; показать снова — кнопкой (например, партнёр сменил телефон)
  const [showQr, setShowQr] = useState(false);
  const [manual, setManual] = useState(false);
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const manualInput = useRef<HTMLTextAreaElement>(null);

  const waiting = !!pairing && !partner;
  // Пока ждём партнёра, проверяем чаще обычного — чтобы подключение было видно сразу.
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void runSync(), WAITING_POLL_MS);
    return () => clearInterval(timer);
  }, [waiting]);

  useEffect(() => {
    if (manual) manualInput.current?.focus();
  }, [manual]);

  if (pairing === undefined || partner === undefined || savedName === undefined) return null;

  const nameValue = name ?? savedName;
  const saveName = async () => {
    if (name === null || name.trim() === savedName) return;
    await setMyName(name);
    setName(null);
    void runSync();
  };

  /** Имя нужно партнёру, чтобы понимать, чьи траты. Без него не молчим, а говорим, что делать. */
  const requireName = () => {
    if (nameValue.trim()) return true;
    setError(
      t(
        'Сначала впиши своё имя — его увидит партнёр.',
        'Enter your name first. Your partner will see it.',
        'Inserisci prima il tuo nome. Il partner lo vedrà.',
      ),
    );
    nameInput.current?.focus();
    return false;
  };

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const invite = () => {
    if (!requireName()) return;
    void run(async () => {
      await saveName();
      await startPairing(relay());
    });
  };

  const join = (secret: PairSecret | null) => {
    if (!secret) {
      setManual(true);
      setError(
        t(
          'Код не распознан. Скопируй ссылку из сообщения партнёра целиком.',
          'Invalid code. Copy the entire link from your partner’s message.',
          'Codice non riconosciuto. Copia il link completo dal messaggio del partner.',
        ),
      );
      return;
    }
    if (!requireName()) {
      setPasted(pairCode(secret));
      setManual(true);
      return;
    }
    if (partner && pairing?.pairId !== secret.pairId) {
      const who = partner.name || t('партнёр', 'your partner', 'il partner');
      const ok = window.confirm(
        t(
          `Сейчас подключён ${who}. Отключить и подключиться по новому приглашению?`,
          `You’re connected to ${who}. Disconnect and accept this invitation?`,
          `Hai già un collegamento con ${who}. Vuoi scollegarti e accettare il nuovo invito?`,
        ),
      );
      if (!ok) return;
    }
    void run(async () => {
      await saveName();
      const state = await joinPairing(pairCode(secret), relay());
      setManual(false);
      setPasted('');
      setShowQr(false);
      showToast(
        state.partner
          ? `${t('Подключено', 'Connected', 'Connessione attiva')} · ${state.partner.name || t('Партнёр', 'Partner', 'Partner')}`
          : t(
              'Подключено — ждём траты партнёра',
              'Connected. Waiting for partner expenses.',
              'Connessione attiva. In attesa delle spese del partner.',
            ),
      );
    });
  };

  // Буфер читаем по нажатию: iOS покажет кнопку «Вставить» — её надо нажать.
  const pasteAndJoin = async () => {
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      // нет доступа к буферу — вставят руками
    }
    const secret = parsePairCode(text);
    if (secret) return join(secret);
    setManual(true);
    setError(
      text
        ? t(
            'В буфере нет приглашения. Скопируй ссылку из сообщения партнёра целиком — или вставь её в поле ниже.',
            'No invitation on the clipboard. Copy the entire link or paste it below.',
            'Nessun invito negli appunti. Copia il link completo o incollalo qui sotto.',
          )
        : t(
            'Не получилось прочитать буфер. Нажми на поле ниже и выбери «Вставить».',
            'Can’t read the clipboard. Tap the field below and choose Paste.',
            'Impossibile leggere gli appunti. Tocca il campo qui sotto e scegli Incolla.',
          ),
    );
  };

  const disconnect = () =>
    run(async () => {
      const who = partner?.name ? ` (${partner.name})` : '';
      if (
        !window.confirm(
          t(
            `Отключить партнёра${who}? Обмен остановится, а траты партнёра пропадут с этого телефона.`,
            `Disconnect your partner${who}? Sharing will stop and their expenses will be removed from this phone.`,
            `Scollegare il partner${who}? La condivisione si interromperà e le sue spese verranno rimosse da questo telefono.`,
          ),
        )
      )
        return;
      await leavePairing(relay());
      setShowQr(false);
      showToast(t('Партнёр отключён', 'Partner disconnected', 'Partner scollegato'));
    });

  const share = async (link: string) => {
    const text = `${t('Подключись ко мне в «Расходах»', 'Join me in Expenses', 'Unisciti a me su Spese')} ${link}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else await copyLink(link);
    } catch {
      // закрыли меню «Поделиться»
    }
  };

  const copyLink = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      showToast(t('Ссылка скопирована', 'Link copied', 'Link copiato'));
    } catch {
      showToast(t('Не получилось скопировать', 'Couldn’t copy the link', 'Impossibile copiare il link'));
    }
  };

  const link = pairing ? pairLink(pairing, APP_URL) : null;
  // Приглашение из ссылки, которой открыли приложение. Своё же (или уже принятое) не предлагаем.
  const invited = inviteCode ? parsePairCode(inviteCode) : null;
  const offerInvite = invited && invited.pairId !== pairing?.pairId ? invited : null;

  return (
    <div class="screen-body">
      <header class="nav-head">
        <button class="link nav-back" onClick={onBack}>
          <IconBack size={20} /> {t('Настройки', 'Settings', 'Impostazioni')}
        </button>
        <h1 class="nav-title">{t('Партнёр', 'Partner', 'Partner')}</h1>
      </header>

      {!SYNC_URL ? (
        <p class="footnote lead">
          {t(
            'В этой сборке приложения обмен с партнёром не настроен.',
            'Partner sync is not configured in this build.',
            'Sincronizzazione con il partner non configurata in questa versione.',
          )}
        </p>
      ) : (
        <>
          {!pairing && !offerInvite && (
            <p class="footnote lead">
              {t(
                'Подключи партнёра, чтобы видеть траты друг друга. Каждый вводит расходы на своём телефоне в своей валюте. Данные шифруются до отправки в Yandex Cloud.',
                'Connect to see each other’s expenses. Each of you can use your own phone and currency. Data is encrypted on your phone before it reaches Yandex Cloud.',
                'Collegatevi per vedere le spese di entrambi. Ognuno può usare il proprio telefono e la propria valuta. I dati vengono cifrati sul telefono prima di essere inviati a Yandex Cloud.',
              )}
            </p>
          )}

          <label class="field">
            <span>{t('Твоё имя — его увидит партнёр', 'Your name, visible to your partner', 'Il tuo nome, visibile al partner')}</span>
            <input
              ref={nameInput}
              type="text"
              value={nameValue}
              maxLength={40}
              placeholder={t('Например, Дима', 'E.g. Alex', 'Es. Andrea')}
              enterKeyHint="done"
              onInput={(e) => {
                setName((e.target as HTMLInputElement).value);
                setError(null);
              }}
              onBlur={() => void saveName()}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              data-testid="my-name"
            />
          </label>

          {error && (
            <div class="banner banner-error" role="alert" data-testid="partner-error">
              {error}
            </div>
          )}

          {offerInvite && (
            <div class="card invite-offer" data-testid="invite-offer">
              <div class="invite-offer-title">{t('Тебя пригласили', 'You’re invited', 'Hai ricevuto un invito')}</div>
              <p class="row-sub">
                {t(
                  'Нажми «Подключиться» — и вы будете видеть траты друг друга.',
                  'Tap Connect to see each other’s expenses.',
                  'Tocca Collega per vedere le spese di entrambi.',
                )}
              </p>
              <button class="btn" disabled={busy} onClick={() => join(offerInvite)} data-testid="accept-invite">
                {busy ? t('Подключаю…', 'Connecting…', 'Connessione…') : t('Подключиться', 'Connect', 'Collega')}
              </button>
            </div>
          )}

          {partner && (
            <div class="card partner-card" data-testid="partner-status">
              <div class="partner-card-name">{partner.name || t('Партнёр', 'Partner', 'Partner')}</div>
              <div class="row-sub">
                {t('Обмен', 'Synced', 'Sincronizzazione')} {ago(partner.syncedAt)} ·{' '}
                {t('правка у партнёра', 'partner’s last edit', 'ultima modifica del partner')} {ago(partner.updatedAt)}
              </div>
              {sync.error && <div class="row-sub warn-text">{sync.error}</div>}
              <div class="partner-actions">
                <button class="btn btn-small" disabled={sync.running} onClick={() => void runSync()}>
                  {sync.running ? t('Обновляю…', 'Syncing…', 'Sincronizzazione…') : t('Обновить сейчас', 'Sync now', 'Sincronizza ora')}
                </button>
                <button class="btn btn-small btn-plain" onClick={() => setShowQr(!showQr)}>
                  {showQr ? t('Скрыть QR', 'Hide QR', 'Nascondi QR') : t('Показать QR', 'Show QR', 'Mostra QR')}
                </button>
              </div>
            </div>
          )}

          {!pairing && !offerInvite && (
            <button class="btn" disabled={busy} onClick={invite} data-testid="start-invite">
              {busy ? t('Создаю…', 'Creating…', 'Creazione…') : t('Пригласить партнёра', 'Invite partner', 'Invita il partner')}
            </button>
          )}

          {link && (waiting || showQr) && (
            <section class="group" data-testid="invite">
              <h3 class="group-head">
                <span>
                  {waiting
                    ? t('Покажи этот QR партнёру', 'Show this QR code to your partner', 'Mostra questo codice QR al partner')
                    : t('QR для подключения', 'Pairing QR code', 'QR per l’abbinamento')}
                </span>
              </h3>
              <div class="card invite-card">
                <PairQr link={link} />
                <ol class="invite-steps">
                  <li>
                    {t(
                      'Пусть партнёр отсканирует QR обычной камерой iPhone и откроет ссылку с инструкцией по установке и подключению.',
                      'Ask your partner to scan with the iPhone Camera app and open the link for setup instructions.',
                      'Chiedi al partner di inquadrare il codice QR con la fotocamera di iPhone e aprire il link con le istruzioni.',
                    )}
                  </li>
                  <li>
                    {t(
                      'Если «Расходы» у партнёра уже стоят: «Настройки → Партнёр» → «Отсканировать QR».',
                      'Already using Expenses? Go to Settings → Partner → Scan QR code.',
                      'Se il partner usa già Spese, basta aprire Impostazioni → Partner → Scansiona QR.',
                    )}
                  </li>
                </ol>
                <div class="invite-actions">
                  <button class="btn btn-small" onClick={() => void share(link)} data-testid="share-invite">
                    {t('Отправить', 'Share', 'Condividi')}
                  </button>
                  <button class="btn btn-small btn-plain" onClick={() => void copyLink(link)}>
                    {t('Скопировать', 'Copy', 'Copia')}
                  </button>
                </div>
                <p class="footnote">
                  {t(
                    'QR и ссылка дают доступ к вашим тратам. Отправляй их только партнёру.',
                    'The QR code and link give access to your expenses. Only share them with your partner.',
                    'Il codice QR e il link danno accesso alle vostre spese. Condividili solo con il partner.',
                  )}{' '}
                  {waiting &&
                    t(
                      'Когда партнёр подключится, это появится здесь само.',
                      'Their name will appear here when they connect.',
                      'Quando il partner si collega, il suo nome apparirà qui.',
                    )}
                </p>
              </div>
            </section>
          )}

          {!partner && !offerInvite && (
            <section class="group" data-testid="join">
              <h3 class="group-head">
                <span>
                  {pairing
                    ? t('Или партнёр уже пригласил тебя?', 'Or have an invitation already?', 'Oppure hai già un invito?')
                    : t('Партнёр уже пригласил тебя?', 'Already have an invitation?', 'Hai già un invito?')}
                </span>
              </h3>
              <div class="card join-card">
                <button class="row" disabled={busy} onClick={() => void pasteAndJoin()} data-testid="paste-invite">
                  <span class="row-main">
                    <span class="row-title accent">{t('Вставить ссылку или код', 'Paste link or code', 'Incolla link o codice')}</span>
                    <span class="row-sub">
                      {t(
                        'скопируй ссылку от партнёра и нажми сюда',
                        'Copy the invitation link and tap here',
                        'Copia il link di invito e tocca qui',
                      )}
                    </span>
                  </span>
                </button>
                <button class="row" disabled={busy} onClick={() => setScanning(true)} data-testid="scan-invite">
                  <span class="row-main">
                    <span class="row-title accent">{t('Отсканировать QR', 'Scan QR code', 'Scansiona QR')}</span>
                    <span class="row-sub">{t('с экрана телефона партнёра', 'From your partner’s phone', 'Dallo schermo del partner')}</span>
                  </span>
                </button>
              </div>
              {!manual ? (
                <button class="link join-manual-toggle" onClick={() => setManual(true)}>
                  {t('Ввести код вручную', 'Enter code manually', 'Inserisci il codice manualmente')}
                </button>
              ) : (
                <>
                  <label class="field paste-field">
                    <span>{t('Ссылка или код приглашения', 'Invitation link or code', 'Link o codice di invito')}</span>
                    <textarea
                      ref={manualInput}
                      rows={3}
                      value={pasted}
                      placeholder={t('https://…#join=rsh1… или rsh1.…', 'https://…#join=rsh1… or rsh1.…', 'https://…#join=rsh1… o rsh1.…')}
                      onInput={(e) => {
                        setPasted((e.target as HTMLTextAreaElement).value);
                        setError(null);
                      }}
                      data-testid="pair-code"
                    />
                  </label>
                  <button class="btn" disabled={busy || !pasted.trim()} onClick={() => join(parsePairCode(pasted))} data-testid="join-manual">
                    {busy ? t('Подключаю…', 'Connecting…', 'Connessione…') : t('Подключиться', 'Connect', 'Collega')}
                  </button>
                </>
              )}
            </section>
          )}

          {pairing && (
            <div class="card partner-danger">
              <button class="row" disabled={busy} onClick={() => void disconnect()}>
                <span class="row-main row-title danger">
                  {partner
                    ? t('Отключить партнёра', 'Disconnect partner', 'Scollega il partner')
                    : t('Отменить приглашение', 'Cancel invitation', 'Annulla invito')}
                </span>
              </button>
            </div>
          )}
        </>
      )}

      {scanning && (
        <QrScanSheet
          text={scanText()}
          parse={parsePairCode}
          onResult={(secret) => {
            setScanning(false);
            join(secret);
          }}
          onClose={() => setScanning(false)}
        />
      )}
    </div>
  );
}
