import { t } from '../lib/i18n';
import { LanguagePicker } from './LanguagePicker';
import { useState } from 'preact/hooks';

/** Открыто ли приложение с домашнего экрана (а не во вкладке Safari). */
export function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

/**
 * Страница, на которую ведут QR и ссылка-приглашение, если их открыли в Safari (камерой айфона
 * или из мессенджера). Подключиться прямо здесь нельзя: у приложения на домашнем экране своё
 * хранилище, отдельное от Safari. Поэтому — скопировать код и вставить его в приложении.
 */
export function JoinLanding({ code, onContinue }: { code: string; onContinue: () => void }) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  };

  return (
    <div class="app">
      <main class="screen">
        <div class="screen-body join-landing" data-testid="join-landing">
          <LanguagePicker compact />
          <img class="join-logo" src={`${import.meta.env.BASE_URL}pwa-192x192.png`} alt="" width={72} height={72} />
          <h1 class="join-title">{t('Тебя приглашают в «Расходы»', 'You’re invited to Expenses', 'Hai ricevuto un invito a Spese')}</h1>
          <p class="join-lead">
            {t(
              'Вы будете видеть траты друг друга: каждый записывает со своего телефона.',
              'Each of you can log expenses on your own phone and see what the other spends.',
              'Ognuno registra le spese sul proprio telefono ed entrambi vedete tutte le spese.',
            )}
          </p>

          <ol class="join-steps">
            <li>
              <b>{t('Установи приложение', 'Install the app', 'Installa l’app')}</b>{' '}
              {t(
                'через Safari, если его ещё нет. Нажми «Поделиться» → «На экран Домой» → «Добавить».',
                'if you haven’t already. In Safari, tap Share → Add to Home Screen → Add.',
                'se non l’hai già fatto. In Safari tocca Condividi → Aggiungi alla schermata Home → Aggiungi.',
              )}
            </li>
            <li>
              <b>{t('Скопируй код приглашения:', 'Copy the invitation code', 'Copia il codice di invito')}</b>
              <button class={`btn ${copied === 'yes' ? 'btn-done' : ''}`} onClick={() => void copy()} data-testid="copy-code">
                {copied === 'yes'
                  ? t('Код скопирован ✓', 'Code copied ✓', 'Codice copiato ✓')
                  : t('Скопировать код', 'Copy code', 'Copia codice')}
              </button>
              {copied === 'failed' && (
                <span class="join-manual">
                  {t(
                    'Не получилось скопировать автоматически. Выдели код ниже и скопируй вручную:',
                    'Couldn’t copy automatically. Select and copy the code below.',
                    'Copia automatica non riuscita. Seleziona e copia il codice qui sotto.',
                  )}
                  <code class="join-code">{code}</code>
                </span>
              )}
            </li>
            <li>
              <b>{t('Открой «Расходы» с иконки', 'Open Expenses from the Home Screen', 'Apri Spese dalla schermata Home')}</b>
              {t(
                ' → «Настройки» → «Партнёр» → «Вставить ссылку или код».',
                ' → Settings → Partner → Paste link or code.',
                ' → Impostazioni → Partner → Incolla link o codice.',
              )}
            </li>
          </ol>

          <p class="footnote">
            {t(
              'У приложения на домашнем экране своё хранилище, отдельно от Safari. Подключись через иконку, чтобы видеть общие траты в приложении.',
              'Safari and the app store data separately. To see shared expenses in the app, connect from the Home Screen.',
              'Safari e l’app salvano i dati separatamente. Per vedere le spese condivise nell’app, collegati dalla schermata Home.',
            )}
          </p>
          <button class="link join-continue" onClick={onContinue} data-testid="join-in-browser">
            {t('Пользоваться прямо в браузере', 'Continue in the browser', 'Continua nel browser')}
          </button>
        </div>
      </main>
    </div>
  );
}
