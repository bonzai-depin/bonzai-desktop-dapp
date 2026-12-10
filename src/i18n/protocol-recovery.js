// Protocol Recovery's receipts: each transaction journal status (src/services/transactionJournal.js) as the owner
// reads it, never the journal's own word. Order of a row: en, zh, ko, ja, es, fr, ru.
const locales = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
const rows = {
  statusPending: ['Awaiting confirmation', '等待确认', '확인 대기 중', '確認待ち', 'Esperando confirmación', 'En attente de confirmation', 'Ожидает подтверждения'],
  statusConfirmed: ['Confirmed', '已确认', '확인됨', '確認済み', 'Confirmada', 'Confirmée', 'Подтверждена'],
  // The network ran it and it failed: nothing it was to do was done.
  statusReverted: ['Failed on the network', '在网络上失败', '네트워크에서 실패함', 'ネットワーク上で失敗', 'Fallida en la red', 'Échouée sur le réseau', 'Не прошла в сети'],
  // Another transaction from the wallet took its place (sped up, or sent over it).
  statusReplaced: ['Replaced in the wallet', '已在钱包中替换', '지갑에서 대체됨', 'ウォレットで置き換え済み', 'Reemplazada en el monedero', 'Remplacée dans le portefeuille', 'Заменена в кошельке'],
  statusCancelled: ['Cancelled in the wallet', '已在钱包中取消', '지갑에서 취소됨', 'ウォレットでキャンセル済み', 'Cancelada en el monedero', 'Annulée dans le portefeuille', 'Отменена в кошельке'],
};
export const protocolRecoveryMessages = Object.fromEntries(locales.map((locale, index) => [locale, {
  protocolRecovery: Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]])),
}]));
