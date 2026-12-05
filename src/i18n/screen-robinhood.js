// Every label, notice and tooltip of the Robinhood Portfolio Council screen, in the seven languages.
// Order of a row: en, zh, ko, ja, es, fr, ru.
const rows = {
};
const locales = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
export const robinhoodScreenMessages = Object.fromEntries(locales.map((locale, index) => [locale, {
  robinhoodScreen: Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]])),
}]));
