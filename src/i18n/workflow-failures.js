// What every workflow screen says when a step needs a file that is not on this device, a download does not fit, or the device is busy, in the seven languages.
// The services' own words stay in a tooltip (src/components/skills/serviceError.js).
// Order of a row: en, zh, ko, ja, es, fr, ru.
const rows = {
  missingFile: ['A file this step needs is not on this device yet. Download it under Download Required, then try again.', '此步骤所需的文件还不在本设备上。请在“需要下载”中下载，然后重试。', '이 단계에 필요한 파일이 아직 이 기기에 없습니다. ‘다운로드 필요’에서 내려받은 뒤 다시 시도하세요.', 'この手順に必要なファイルがまだこの端末にありません。「ダウンロードが必要です」からダウンロードして、もう一度お試しください。', 'Un archivo que necesita este paso aún no está en este dispositivo. Descárgalo en «Descarga necesaria» y vuelve a intentarlo.', 'Un fichier nécessaire à cette étape n’est pas encore sur cet appareil. Téléchargez-le depuis « Téléchargement requis », puis réessayez.', 'Файла, нужного для этого шага, ещё нет на этом устройстве. Скачайте его в разделе «Требуется скачивание» и повторите попытку.'],
  waitForDownload: ['The files listed under Download Required come first.', '需要先下载“需要下载”中列出的文件。', '‘다운로드 필요’에 나열된 파일을 먼저 내려받아야 합니다.', '先に「ダウンロードが必要です」に表示されたファイルをダウンロードしてください。', 'Primero hacen falta los archivos de «Descarga necesaria».', 'Les fichiers listés dans « Téléchargement requis » passent d’abord.', 'Сначала нужны файлы из раздела «Требуется скачивание».'],
  checkingFiles: ['Checking which files are on this device…', '正在检查本设备上已有哪些文件…', '이 기기에 어떤 파일이 있는지 확인하는 중…', 'このデバイスにあるファイルを確認しています…', 'Comprobando qué archivos hay en este dispositivo…', 'Vérification des fichiers présents sur cet appareil…', 'Проверяем, какие файлы есть на этом устройстве…'],
  busy: ['This device is busy with other work. Try again in a moment.', '此设备正忙于其他任务。请稍后再试。', '이 기기가 다른 작업을 하고 있습니다. 잠시 후 다시 시도하세요.', 'この端末は別の処理を実行中です。しばらくしてからもう一度お試しください。', 'Este dispositivo está ocupado con otra tarea. Vuelve a intentarlo en un momento.', 'Cet appareil est occupé par une autre tâche. Réessayez dans un instant.', 'Устройство занято другой задачей. Повторите попытку чуть позже.'],
  noSpace: ['This download does not fit in the free space on this computer. Free up some space, then try again.', '此下载超出了这台电脑的可用空间。请释放一些空间，然后重试。', '이 다운로드는 이 컴퓨터의 여유 공간에 들어가지 않습니다. 공간을 확보한 뒤 다시 시도하세요.', 'このダウンロードはこのコンピューターの空き容量に収まりません。空き容量を増やしてから、もう一度お試しください。', 'Esta descarga no cabe en el espacio libre de este equipo. Libera espacio y vuelve a intentarlo.', 'Ce téléchargement ne tient pas dans l’espace libre de cet ordinateur. Libérez de l’espace, puis réessayez.', 'Эта загрузка не помещается в свободное место на этом компьютере. Освободите место и повторите попытку.'],
};

const locales = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
export const workflowFailureMessages = Object.fromEntries(locales.map((locale, index) => [locale, {
  workflowFailure: Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]])),
}]));
