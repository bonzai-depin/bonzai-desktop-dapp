// The model library (src/components/LlmModelPickerModal.vue): the language models ranked by how they fit this
// device, their downloads, loads and failures, as the owner reads them.
// Order of a row: en, zh, ko, ja, es, fr, ru.
const locales = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
const rows = {
  eyebrow: ['Model library', '模型库', '모델 라이브러리', 'モデルライブラリ', 'Biblioteca de modelos', 'Bibliothèque de modèles', 'Библиотека моделей'],
  title: ['Choose your engine.', '选择你的引擎。', '엔진을 고르세요.', 'エンジンを選びましょう。', 'Elige tu motor.', 'Choisissez votre moteur.', 'Выберите движок.'],
  intro: ['Ranked by how well each model fits the hardware in this device. The one in use reads Loaded.', '按每个模型与此设备硬件的契合程度排序。正在使用的模型标为“已加载”。', '각 모델이 이 기기의 하드웨어에 얼마나 잘 맞는지에 따라 정렬됩니다. 사용 중인 모델은 로드됨으로 표시됩니다.', '各モデルがこのデバイスのハードウェアにどれだけ合うかの順に並んでいます。使用中のモデルには「読み込み済み」と表示されます。', 'Ordenados según lo bien que cada modelo encaja en el hardware de este dispositivo. El que está en uso indica Cargado.', 'Classés selon l’adéquation de chaque modèle au matériel de cet appareil. Celui qui est utilisé indique Chargé.', 'Отсортированы по тому, насколько каждая модель подходит оборудованию этого устройства. Используемая отмечена как «Загружена».'],

  // The hardware it is ranked against
  gpu: ['GPU', 'GPU', 'GPU', 'GPU', 'GPU', 'GPU', 'GPU'],
  effectiveVram: ['Effective VRAM', '有效显存', '유효 VRAM', '実効 VRAM', 'VRAM efectiva', 'VRAM effective', 'Доступная видеопамять'],
  ramBudget: ['RAM budget', '内存预算', 'RAM 예산', 'RAM 予算', 'Presupuesto de RAM', 'Budget de RAM', 'Бюджет ОЗУ'],
  close: ['Close the model library', '关闭模型库', '모델 라이브러리 닫기', 'モデルライブラリを閉じる', 'Cerrar la biblioteca de modelos', 'Fermer la bibliothèque de modèles', 'Закрыть библиотеку моделей'],
  closeTip: ['Close (Esc)', '关闭（Esc）', '닫기 (Esc)', '閉じる（Esc）', 'Cerrar (Esc)', 'Fermer (Échap)', 'Закрыть (Esc)'],

  // Search and the fit levels
  search: ['Filter models', '筛选模型', '모델 필터', 'モデルを絞り込む', 'Filtrar modelos', 'Filtrer les modèles', 'Фильтр моделей'],
  searchPlaceholder: ['Filter by name or file…', '按名称或文件筛选…', '이름이나 파일로 필터…', '名前やファイルで絞り込む…', 'Filtrar por nombre o archivo…', 'Filtrer par nom ou fichier…', 'Фильтр по названию или файлу…'],
  searchTip: ['Shows the models whose name or file name contains what you type.', '只显示名称或文件名包含所输入内容的模型。', '입력한 내용이 이름이나 파일 이름에 들어 있는 모델만 보여 줍니다.', '名前またはファイル名に入力した文字を含むモデルだけを表示します。', 'Muestra los modelos cuyo nombre o archivo contiene lo que escribes.', 'Affiche les modèles dont le nom ou le fichier contient ce que vous tapez.', 'Показывает модели, в названии или имени файла которых есть введённый текст.'],
  count: ['{shown} of {all}', '{shown} / {all}', '{all}개 중 {shown}개', '{all} 件中 {shown} 件', '{shown} de {all}', '{shown} sur {all}', '{shown} из {all}'],
  tier0: ['Comfortable', '宽裕', '여유 있음', '余裕あり', 'Holgado', 'À l’aise', 'С запасом'],
  tier1: ['Tight', '紧张', '빠듯함', 'ぎりぎり', 'Justo', 'Juste', 'Впритык'],
  tier2: ['Offload', 'CPU 分担', 'CPU 분담', 'CPU 併用', 'Con CPU', 'Avec le CPU', 'С CPU'],
  tier3: ['Won’t fit', '放不下', '맞지 않음', '収まらない', 'No cabe', 'Trop grand', 'Не поместится'],
  tier0Tip: ['Models that fit in graphics memory with room to spare. Click to show or hide them.', '能宽裕放入显存的模型。点击显示或隐藏。', '그래픽 메모리에 여유 있게 들어가는 모델입니다. 눌러서 보이거나 숨기세요.', 'グラフィックメモリに余裕をもって収まるモデルです。クリックで表示・非表示を切り替えます。', 'Modelos que caben en la memoria gráfica con margen. Haz clic para mostrarlos u ocultarlos.', 'Les modèles qui tiennent dans la mémoire graphique avec de la marge. Cliquez pour les afficher ou les masquer.', 'Модели, которые помещаются в видеопамять с запасом. Нажмите, чтобы показать или скрыть их.'],
  tier1Tip: ['Models that fit in graphics memory with little headroom: a long conversation may run out of it. Click to show or hide them.', '能放入显存但余量很少的模型：很长的对话可能会耗尽显存。点击显示或隐藏。', '그래픽 메모리에 들어가지만 여유가 적은 모델입니다. 긴 대화에서는 부족해질 수 있습니다. 눌러서 보이거나 숨기세요.', 'グラフィックメモリに収まるものの余裕が少ないモデルです。長い会話では足りなくなることがあります。クリックで表示・非表示を切り替えます。', 'Modelos que caben en la memoria gráfica con poco margen: una conversación larga puede agotarla. Haz clic para mostrarlos u ocultarlos.', 'Les modèles qui tiennent dans la mémoire graphique avec peu de marge : une longue conversation peut l’épuiser. Cliquez pour les afficher ou les masquer.', 'Модели, которые помещаются в видеопамять почти без запаса: долгий разговор может её исчерпать. Нажмите, чтобы показать или скрыть их.'],
  tier2Tip: ['Models too large for graphics memory: part of each runs from main memory, more slowly. Click to show or hide them.', '对显存来说太大的模型：一部分从内存运行，速度较慢。点击显示或隐藏。', '그래픽 메모리에 비해 큰 모델로, 일부가 주 메모리에서 더 느리게 실행됩니다. 눌러서 보이거나 숨기세요.', 'グラフィックメモリには大きすぎるモデルです。一部がメインメモリで動くため遅くなります。クリックで表示・非表示を切り替えます。', 'Modelos demasiado grandes para la memoria gráfica: una parte se ejecuta desde la memoria principal, más despacio. Haz clic para mostrarlos u ocultarlos.', 'Les modèles trop grands pour la mémoire graphique : une partie tourne depuis la mémoire principale, plus lentement. Cliquez pour les afficher ou les masquer.', 'Модели, слишком большие для видеопамяти: часть работает из основной памяти, медленнее. Нажмите, чтобы показать или скрыть их.'],
  tier3Tip: ['Models too large for this device’s memory: they cannot load here. Click to show or hide them.', '对此设备内存来说太大的模型：无法在此加载。点击显示或隐藏。', '이 기기의 메모리에 비해 너무 커서 여기서는 로드할 수 없는 모델입니다. 눌러서 보이거나 숨기세요.', 'このデバイスのメモリには大きすぎ、ここでは読み込めないモデルです。クリックで表示・非表示を切り替えます。', 'Modelos demasiado grandes para la memoria de este dispositivo: no pueden cargarse aquí. Haz clic para mostrarlos u ocultarlos.', 'Les modèles trop grands pour la mémoire de cet appareil : ils ne peuvent pas se charger ici. Cliquez pour les afficher ou les masquer.', 'Модели, слишком большие для памяти этого устройства: здесь они не загрузятся. Нажмите, чтобы показать или скрыть их.'],
  import: ['Import a GGUF model', '导入 GGUF 模型', 'GGUF 모델 가져오기', 'GGUF モデルをインポート', 'Importar un modelo GGUF', 'Importer un modèle GGUF', 'Импортировать модель GGUF'],
  importTip: ['Adds a GGUF language model from a file on this device.', '从此设备上的文件添加 GGUF 语言模型。', '이 기기의 파일에서 GGUF 언어 모델을 추가합니다.', 'このデバイス上のファイルから GGUF 言語モデルを追加します。', 'Añade un modelo de lenguaje GGUF desde un archivo de este dispositivo.', 'Ajoute un modèle de langage GGUF depuis un fichier de cet appareil.', 'Добавляет языковую модель GGUF из файла на этом устройстве.'],

  // A model's row
  disk: ['Disk', '磁盘', '디스크', 'ディスク', 'Disco', 'Disque', 'Диск'],
  memory: ['Memory', '内存', '메모리', 'メモリ', 'Memoria', 'Mémoire', 'Память'],
  active: ['Active', '激活', '활성', 'アクティブ', 'Activos', 'Actifs', 'Активные'],
  billions: ['{n} B', '{n} B', '{n} B', '{n} B', '{n} B', '{n} B', '{n} B'],
  loaded: ['Loaded', '已加载', '로드됨', '読み込み済み', 'Cargado', 'Chargé', 'Загружена'],
  rowLabel: ['{name}. Size {disk}. Memory {memory}. {fit}. {status}.', '{name}。大小 {disk}。内存 {memory}。{fit}。{status}。', '{name}. 크기 {disk}. 메모리 {memory}. {fit}. {status}.', '{name}。サイズ {disk}。メモリ {memory}。{fit}。{status}。', '{name}. Tamaño {disk}. Memoria {memory}. {fit}. {status}.', '{name}. Taille {disk}. Mémoire {memory}. {fit}. {status}.', '{name}. Размер {disk}. Память {memory}. {fit}. {status}.'],
  rowTip: ['{status}. {fit}', '{status}。{fit}', '{status}. {fit}', '{status}。{fit}', '{status}. {fit}', '{status}. {fit}', '{status}. {fit}'],
  statusLoaded: ['In use', '正在使用', '사용 중', '使用中', 'En uso', 'Utilisé', 'Используется'],
  statusReady: ['Downloaded, ready to load', '已下载，可加载', '내려받음, 로드 가능', 'ダウンロード済み・読み込み可能', 'Descargado, listo para cargar', 'Téléchargé, prêt à charger', 'Скачана, готова к загрузке'],
  statusDownloading: ['Downloading, {percent}', '正在下载，{percent}', '다운로드 중, {percent}', 'ダウンロード中、{percent}', 'Descargando, {percent}', 'Téléchargement, {percent}', 'Скачивается, {percent}'],
  statusFailed: ['The last download failed', '上次下载失败', '지난 다운로드가 실패했습니다', '前回のダウンロードは失敗しました', 'La última descarga falló', 'Le dernier téléchargement a échoué', 'Последняя загрузка не удалась'],
  statusAvailable: ['Available to download', '可下载', '다운로드 가능', 'ダウンロード可能', 'Disponible para descargar', 'Disponible au téléchargement', 'Доступна для скачивания'],

  // How a model fits, from src/services/modelFit.service.js
  fitUnknown: ['This device’s hardware was not read, so its fit is a guess.', '未能读取此设备的硬件，因此契合度只是估计。', '이 기기의 하드웨어를 읽지 못해 적합도는 추정입니다.', 'このデバイスのハードウェアを読み取れなかったため、適合度は推定です。', 'No se leyó el hardware de este dispositivo, así que el encaje es una estimación.', 'Le matériel de cet appareil n’a pas été lu : l’adéquation est une estimation.', 'Оборудование устройства не прочитано, поэтому оценка приблизительна.'],
  fitComfortable: ['Fits in the {vram} of graphics memory with room to spare.', '能宽裕放入 {vram} 的显存。', '그래픽 메모리 {vram}에 여유 있게 들어갑니다.', '{vram} のグラフィックメモリに余裕をもって収まります。', 'Cabe con margen en los {vram} de memoria gráfica.', 'Tient avec de la marge dans les {vram} de mémoire graphique.', 'Помещается в {vram} видеопамяти с запасом.'],
  fitTight: ['Fits in graphics memory with no headroom: a long conversation may run out of it.', '能放入显存但没有余量：很长的对话可能会耗尽显存。', '그래픽 메모리에 들어가지만 여유가 없어 긴 대화에서는 부족해질 수 있습니다.', 'グラフィックメモリに収まりますが余裕がなく、長い会話では足りなくなることがあります。', 'Cabe en la memoria gráfica sin margen: una conversación larga puede agotarla.', 'Tient dans la mémoire graphique sans marge : une longue conversation peut l’épuiser.', 'Помещается в видеопамять без запаса: долгий разговор может её исчерпать.'],
  fitMoeTight: ['Its active part fits in graphics memory, but its full {need} is close to the {budget} of memory available.', '其激活部分能放入显存，但完整的 {need} 接近可用内存 {budget}。', '활성 부분은 그래픽 메모리에 들어가지만, 전체 크기({need})가 사용할 수 있는 메모리({budget})에 가깝습니다.', 'アクティブ部分はグラフィックメモリに収まりますが、全体の {need} が使えるメモリ {budget} に近いです。', 'Su parte activa cabe en la memoria gráfica, pero sus {need} completos rozan los {budget} de memoria disponibles.', 'Sa partie active tient dans la mémoire graphique, mais ses {need} complets frôlent les {budget} de mémoire disponibles.', 'Активная часть помещается в видеопамять, но полный объём {need} близок к доступной памяти {budget}.'],
  fitOffload: ['Too large for graphics memory: part of it runs from main memory, more slowly.', '对显存来说太大：一部分从内存运行，速度较慢。', '그래픽 메모리에 비해 커서 일부가 주 메모리에서 더 느리게 실행됩니다.', 'グラフィックメモリには大きすぎるため、一部がメインメモリで動き、遅くなります。', 'Demasiado grande para la memoria gráfica: una parte se ejecuta desde la memoria principal, más despacio.', 'Trop grand pour la mémoire graphique : une partie tourne depuis la mémoire principale, plus lentement.', 'Слишком велика для видеопамяти: часть работает из основной памяти, медленнее.'],
  fitMoeMemory: ['Needs {need} of memory for its full weights; this device has {budget}.', '完整权重需要 {need} 内存；此设备有 {budget}。', '전체 가중치에 필요한 메모리는 {need}, 이 기기의 메모리는 {budget}입니다.', '全体の重みに {need} のメモリが必要ですが、このデバイスには {budget} しかありません。', 'Necesita {need} de memoria para todos sus pesos; este dispositivo tiene {budget}.', 'Il lui faut {need} de mémoire pour tous ses poids ; cet appareil en a {budget}.', 'Для всех весов нужно {need} памяти; у этого устройства {budget}.'],
  fitTooLarge: ['Needs {need}; this device has {vram} of graphics memory and {budget} of memory.', '需要 {need}；此设备有 {vram} 显存和 {budget} 内存。', '필요한 메모리는 {need}, 이 기기의 그래픽 메모리는 {vram}, 메모리는 {budget}입니다.', '{need} 必要ですが、このデバイスのグラフィックメモリは {vram}、メモリは {budget} です。', 'Necesita {need}; este dispositivo tiene {vram} de memoria gráfica y {budget} de memoria.', 'Il lui faut {need} ; cet appareil a {vram} de mémoire graphique et {budget} de mémoire.', 'Нужно {need}; у этого устройства {vram} видеопамяти и {budget} памяти.'],

  // What a row's controls do
  download: ['Download', '下载', '다운로드', 'ダウンロード', 'Descargar', 'Télécharger', 'Скачать'],
  retry: ['Retry', '重试', '다시 시도', '再試行', 'Reintentar', 'Réessayer', 'Повторить'],
  cancel: ['Cancel', '取消', '취소', 'キャンセル', 'Cancelar', 'Annuler', 'Отмена'],
  load: ['Load', '加载', '로드', '読み込む', 'Cargar', 'Charger', 'Загрузить'],
  loading: ['Loading…', '加载中…', '로드 중…', '読み込み中…', 'Cargando…', 'Chargement…', 'Загрузка…'],
  downloadTip: ['Downloads this model once; it then runs on this device.', '下载一次此模型，之后它就在此设备上运行。', '이 모델을 한 번 내려받으면 이후 이 기기에서 실행됩니다.', 'このモデルを一度ダウンロードすると、以後このデバイスで動きます。', 'Descarga este modelo una vez; después se ejecuta en este dispositivo.', 'Télécharge ce modèle une fois ; il tourne ensuite sur cet appareil.', 'Скачивает модель один раз; затем она работает на этом устройстве.'],
  retryTip: ['Tries the download again.', '再次尝试下载。', '다운로드를 다시 시도합니다.', 'ダウンロードをもう一度試します。', 'Vuelve a intentar la descarga.', 'Relance le téléchargement.', 'Пробует скачать снова.'],
  cancelTip: ['Stops the download.', '停止下载。', '다운로드를 멈춥니다.', 'ダウンロードを止めます。', 'Detiene la descarga.', 'Arrête le téléchargement.', 'Останавливает загрузку.'],
  loadTip: ['Loads this model for chat and agents.', '加载此模型，供聊天和智能体使用。', '채팅과 에이전트에 쓸 이 모델을 로드합니다.', 'チャットとエージェント用にこのモデルを読み込みます。', 'Carga este modelo para el chat y los agentes.', 'Charge ce modèle pour le chat et les agents.', 'Загружает эту модель для чата и агентов.'],
  loadingTip: ['The model is loading.', '模型正在加载。', '모델을 로드하는 중입니다.', 'モデルを読み込んでいます。', 'El modelo se está cargando.', 'Le modèle se charge.', 'Модель загружается.'],
  unfitTip: ['Too large for this device: it cannot load here.', '对此设备来说太大：无法在此加载。', '이 기기에는 너무 커서 여기서 로드할 수 없습니다.', 'このデバイスには大きすぎて、ここでは読み込めません。', 'Demasiado grande para este dispositivo: no puede cargarse aquí.', 'Trop grand pour cet appareil : il ne peut pas se charger ici.', 'Слишком велика для этого устройства: здесь она не загрузится.'],
  delete: ['Delete {name}', '删除 {name}', '{name} 삭제', '{name} を削除', 'Eliminar {name}', 'Supprimer {name}', 'Удалить {name}'],
  deleteTip: ['Removes this model’s file from this device.', '从此设备删除此模型的文件。', '이 기기에서 이 모델의 파일을 삭제합니다.', 'このデバイスからこのモデルのファイルを削除します。', 'Elimina el archivo de este modelo de este dispositivo.', 'Supprime le fichier de ce modèle de cet appareil.', 'Удаляет файл этой модели с этого устройства.'],
  confirmDelete: ['Remove the downloaded copy of {name}?', '要删除 {name} 的已下载副本吗？', '{name}의 내려받은 사본을 삭제할까요?', '{name} のダウンロード済みのコピーを削除しますか？', '¿Eliminar la copia descargada de {name}?', 'Supprimer la copie téléchargée de {name} ?', 'Удалить скачанную копию {name}?'],

  // Failures, in their own words; what the system said is in the tip
  errorDetail: ['Details', '详情', '세부 정보', '詳細', 'Detalles', 'Détails', 'Подробности'],
  loadFailed: ['This model could not be loaded.', '无法加载此模型。', '이 모델을 로드하지 못했습니다.', 'このモデルを読み込めませんでした。', 'No se pudo cargar este modelo.', 'Ce modèle n’a pas pu être chargé.', 'Не удалось загрузить эту модель.'],
  downloadFailed: ['The download did not finish.', '下载未完成。', '다운로드를 마치지 못했습니다.', 'ダウンロードが完了しませんでした。', 'La descarga no terminó.', 'Le téléchargement n’a pas abouti.', 'Загрузка не завершилась.'],
  localOnly: ['This model was imported from a file. Import it again if the file is gone.', '此模型是从文件导入的。若文件已不在，请重新导入。', '이 모델은 파일에서 가져왔습니다. 파일이 없어졌다면 다시 가져오세요.', 'このモデルはファイルからインポートしたものです。ファイルがなくなっていれば、もう一度インポートしてください。', 'Este modelo se importó desde un archivo. Vuelve a importarlo si el archivo ya no está.', 'Ce modèle a été importé depuis un fichier. Importez-le à nouveau si le fichier a disparu.', 'Эта модель импортирована из файла. Если файла больше нет, импортируйте её снова.'],
  deleteFailed: ['The model’s file could not be removed.', '无法删除该模型的文件。', '모델 파일을 삭제하지 못했습니다.', 'モデルのファイルを削除できませんでした。', 'No se pudo eliminar el archivo del modelo.', 'Le fichier du modèle n’a pas pu être supprimé.', 'Не удалось удалить файл модели.'],
  importFailed: ['The model could not be imported.', '无法导入该模型。', '모델을 가져오지 못했습니다.', 'モデルをインポートできませんでした。', 'No se pudo importar el modelo.', 'Le modèle n’a pas pu être importé.', 'Не удалось импортировать модель.'],

  // Nothing to show, and the keys
  emptyTitle: ['Nothing matches that filter.', '没有符合筛选条件的模型。', '필터와 일치하는 모델이 없습니다.', '条件に合うモデルはありません。', 'Ningún modelo coincide con ese filtro.', 'Aucun modèle ne correspond à ce filtre.', 'Нет моделей, подходящих под фильтр.'],
  emptyText: ['Turn on more fit levels above, or shorten the search.', '打开上方更多的契合等级，或缩短搜索内容。', '위에서 적합도 단계를 더 켜거나 검색어를 줄여 보세요.', '上で表示する適合度を増やすか、検索語を短くしてください。', 'Activa más niveles de encaje arriba o acorta la búsqueda.', 'Activez plus de niveaux d’adéquation ci-dessus, ou raccourcissez la recherche.', 'Включите больше уровней совместимости выше или сократите запрос.'],
  escape: ['Esc', 'Esc', 'Esc', 'Esc', 'Esc', 'Échap', 'Esc'],
  toClose: ['to close', '关闭', '닫기', 'で閉じる', 'para cerrar', 'pour fermer', '— закрыть'],
  toActivate: ['to load or download the highlighted model', '加载或下载高亮的模型', '강조된 모델 로드 또는 다운로드', 'でハイライト中のモデルを読み込むかダウンロード', 'para cargar o descargar el modelo resaltado', 'pour charger ou télécharger le modèle en surbrillance', '— загрузить или скачать выделенную модель'],
};
export const modelLibraryMessages = Object.fromEntries(locales.map((locale, index) => [locale, {
  modelLibrary: Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]])),
}]));
