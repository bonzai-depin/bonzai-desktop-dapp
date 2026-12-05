// Every label, notice and tooltip of the Finger Frame Director screen, in the seven languages.
// Order of a row: en, zh, ko, ja, es, fr, ru.
const rows = {
};
const locales = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
export const fingerFrameScreenMessages = Object.fromEntries(locales.map((locale, index) => [locale, {
  fingerFrameScreen: Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]])),
}]));
