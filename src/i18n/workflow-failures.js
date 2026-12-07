// What every workflow screen says when a step needs a file that is not on this device, in the seven languages.
// The services' own words stay in a tooltip (src/components/skills/serviceError.js).
// Order of a row: en, zh, ko, ja, es, fr, ru.
const rows = {
  missingFile: ['A file this step needs is not on this device yet. Download it under Download Required, then try again.', '此步骤所需的文件还不在本设备上。请在“需要下载”中下载，然后重试。', '이 단계에 필요한 파일이 아직 이 기기에 없습니다. ‘다운로드 필요’에서 내려받은 뒤 다시 시도하세요.', 'この手順に必要なファイルがまだこの端末にありません。「ダウンロードが必要です」からダウンロードして、もう一度お試しください。', 'Un archivo que necesita este paso aún no está en este dispositivo. Descárgalo en «Descarga necesaria» y vuelve a intentarlo.', 'Un fichier nécessaire à cette étape n’est pas encore sur cet appareil. Téléchargez-le depuis « Téléchargement requis », puis réessayez.', 'Файла, нужного для этого шага, ещё нет на этом устройстве. Скачайте его в разделе «Требуется скачивание» и повторите попытку.'],
  waitForDownload: ['The files listed under Download Required come first.', '需要先下载“需要下载”中列出的文件。', '‘다운로드 필요’에 나열된 파일을 먼저 내려받아야 합니다.', '先に「ダウンロードが必要です」に表示されたファイルをダウンロードしてください。', 'Primero hacen falta los archivos de «Descarga necesaria».', 'Les fichiers listés dans « Téléchargement requis » passent d’abord.', 'Сначала нужны файлы из раздела «Требуется скачивание».'],
};

const locales = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
export const workflowFailureMessages = Object.fromEntries(locales.map((locale, index) => [locale, {
  workflowFailure: Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]])),
}]));
