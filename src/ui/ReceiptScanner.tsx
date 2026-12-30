import { t } from '../lib/i18n';
import { parseReceiptQr, type Receipt } from '../lib/receipt';
import { QrScanSheet } from './QrScanSheet';

const scanText = () => ({
  title: t('QR-код чека', 'Receipt QR code', 'QR dello scontrino'),
  hint: t(
    'Наведи камеру на QR-код внизу чека — сумма и дата подставятся сами.',
    'Scan the QR code on a Russian receipt to fill in the amount and date.',
    'Inquadra il codice QR sullo scontrino russo per inserire importo e data.',
  ),
  wrongCode: t(
    'Это не QR кассового чека — наведи на код внизу чека',
    'Scan the fiscal QR code at the bottom of a Russian receipt.',
    'Inquadra il codice QR fiscale in fondo allo scontrino russo.',
  ),
  photoButton: t('Выбрать фото чека', 'Choose a receipt photo', 'Scegli una foto dello scontrino'),
  photoAction: t('выбери фото чека', 'choose a receipt photo', 'scegli una foto dello scontrino'),
});

export function ReceiptScanner({ onResult, onClose }: { onResult: (r: Receipt) => void; onClose: () => void }) {
  return <QrScanSheet text={scanText()} parse={parseReceiptQr} onResult={onResult} onClose={onClose} />;
}
