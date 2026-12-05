// Every label, notice and tooltip of the Polymarket Top Performers screen, in the seven languages.
// Order of a row: en, zh, ko, ja, es, fr, ru.
const rows = {
};
const locales = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
export const polymarketScreenMessages = Object.fromEntries(locales.map((locale, index) => [locale, {
  polymarketScreen: Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]])),
}]));
