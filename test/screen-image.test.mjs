import test from 'node:test';
import assert from 'node:assert/strict';
import { imageScreenRows } from '../src/i18n/screen-image.js';
import { chatScreenRows } from '../src/i18n/screen-chat.js';

const LOCALES = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
// "Nothing is signed or paid until you confirm there", as each language says it.
const NOTHING_SIGNED = [
  /nothing is signed or paid until you confirm/i,
  /不会签名或付款/,
  /서명도 결제도 없습니다/,
  /署名も支払いもありません/,
  /no se firma ni se paga nada/i,
  /rien n’est signé ni payé/i,
  /ничего не подписывается и не оплачивается/i,
];

// Tokenizing opens a form that signs and pays. Before it is pressed, Image says what Chat says: pressing it alone
// commits nothing, in every language.
test('the Tokenize tip says nothing is signed or paid until the mint form is confirmed', () => {
  LOCALES.forEach((locale, i) => {
    assert.match(imageScreenRows.tokenizeTip[i], NOTHING_SIGNED[i], `Image, ${locale}`);
    assert.match(chatScreenRows.tokenizeTip[i], NOTHING_SIGNED[i], `Chat, ${locale}`);
  });
});
