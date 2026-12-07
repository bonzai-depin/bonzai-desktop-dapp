// The pieces every generation view shares (src/components/generative/, the download card, the task rows,
// the access gate), in the seven languages. Order of a row: en, zh, ko, ja, es, fr, ru.
const rows = {
  // Prompt box
  prompt: ['Prompt', '提示词', '프롬프트', 'プロンプト', 'Instrucción', 'Demande', 'Запрос'],
  modesLocked: ['Modes lock while a generation runs.', '生成进行时无法切换模式。', '생성 중에는 모드가 잠깁니다.', '生成中はモードを切り替えられません。', 'Los modos se bloquean mientras se genera.', 'Les modes sont verrouillés pendant une génération.', 'Режимы заблокированы, пока идёт генерация.'],
  submitEmpty: ['Describe what to make first.', '请先描述要生成的内容。', '먼저 만들 것을 설명하세요.', '先に作りたいものを書いてください。', 'Describe primero lo que quieres crear.', 'Décrivez d’abord ce qu’il faut créer.', 'Сначала опишите, что создать.'],
  submitBusy: ['Wait for the current generation to finish.', '请等待当前生成完成。', '지금 생성이 끝나기를 기다리세요.', '今の生成が終わるまでお待ちください。', 'Espera a que termine la generación en curso.', 'Attendez la fin de la génération en cours.', 'Дождитесь окончания текущей генерации.'],
  submitTip: ['Starts the generation. Shortcut: {keys}', '开始生成。快捷键：{keys}', '생성을 시작합니다. 단축키: {keys}', '生成を始めます。ショートカット：{keys}', 'Empieza la generación. Atajo: {keys}', 'Lance la génération. Raccourci : {keys}', 'Запускает генерацию. Сочетание клавиш: {keys}'],
  submitTipRemote: ['Sends the prompt to the remote provider. Shortcut: {keys}', '将提示词发送给远程提供方。快捷键：{keys}', '프롬프트를 원격 제공자에게 보냅니다. 단축키: {keys}', 'プロンプトをリモートのプロバイダーに送ります。ショートカット：{keys}', 'Envía la instrucción al proveedor remoto. Atajo: {keys}', 'Envoie la demande au fournisseur distant. Raccourci : {keys}', 'Отправляет запрос удалённому провайдеру. Сочетание клавиш: {keys}'],
  generate: ['Generate', '生成', '생성', '生成', 'Generar', 'Générer', 'Создать'],
  starting: ['Starting…', '正在开始…', '시작하는 중…', '開始しています…', 'Empezando…', 'Démarrage…', 'Запуск…'],
  generating: ['Generating', '生成中', '생성 중', '生成中', 'Generando', 'Génération', 'Создаётся'],
  crafting: ['Crafting…', '制作中…', '만드는 중…', '制作中…', 'Creando…', 'Création…', 'Создаётся…'],
  // Task rows: generations that have not reached their end, at the head of a history (TaskHistoryRows.vue)
  taskList: ['Unfinished generations', '未完成的生成', '끝나지 않은 생성', '未完了の生成', 'Generaciones sin terminar', 'Générations inachevées', 'Незавершённые генерации'],
  taskTokens: ['{count} tokens', '{count} 个词元', '토큰 {count}개', '{count} トークン', '{count} tokens', '{count} jetons', 'Токенов: {count}'],
  taskInterrupted: ['Interrupted before it finished', '在完成前中断', '끝나기 전에 중단됨', '完了前に中断されました', 'Interrumpida antes de terminar', 'Interrompue avant la fin', 'Прервано до завершения'],
  taskInterruptedAt: ['Interrupted at “{stage}”', '中断于“{stage}”', '“{stage}” 단계에서 중단됨', '「{stage}」で中断されました', 'Interrumpida en «{stage}»', 'Interrompue à l’étape « {stage} »', 'Прервано на этапе «{stage}»'],
  taskReady: ['Written and waiting to be built', '已写好，等待构建', '작성됨, 빌드를 기다리는 중', '書き終わり、ビルド待ちです', 'Escrita, esperando a construirse', 'Écrite, en attente de construction', 'Написано, ждёт сборки'],
  taskFailed: ['Stopped by an error', '因出错而停止', '오류로 멈췄습니다', 'エラーで停止しました', 'Se detuvo por un error', 'Arrêtée par une erreur', 'Остановлено из-за ошибки'],
  taskNoReason: ['No reason was given.', '未给出原因。', '이유가 제공되지 않았습니다.', '理由は示されませんでした。', 'No se indicó ningún motivo.', 'Aucune raison indiquée.', 'Причина не указана.'],
  taskResume: ['Resume', '继续', '재개', '再開', 'Reanudar', 'Reprendre', 'Продолжить'],
  taskRetry: ['Try again', '重试', '다시 시도', 'もう一度試す', 'Reintentar', 'Réessayer', 'Повторить'],
  taskDismiss: ['Remove from history', '从历史中移除', '기록에서 제거', '履歴から削除', 'Quitar del historial', 'Retirer de l’historique', 'Убрать из истории'],
  taskBusy: ['Available when the current generation ends.', '当前生成结束后可用。', '지금 생성이 끝나면 사용할 수 있습니다.', '今の生成が終わると使えます。', 'Disponible cuando termine la generación en curso.', 'Disponible à la fin de la génération en cours.', 'Доступно после окончания текущей генерации.'],
  // Drafts
  draftsOpen: ['Open drafts', '打开草稿', '초안 열기', '下書きを開く', 'Abrir los borradores', 'Ouvrir les brouillons', 'Открыть черновики'],
  draftsOpenTip: ['Prompts and settings you saved here, on this device.', '你在这里保存的提示词和设置，存于此设备。', '여기서 저장한 프롬프트와 설정으로, 이 기기에 있습니다.', 'ここで保存したプロンプトと設定で、このデバイスにあります。', 'Las instrucciones y ajustes que guardaste aquí, en este dispositivo.', 'Les demandes et réglages enregistrés ici, sur cet appareil.', 'Сохранённые здесь запросы и настройки, на этом устройстве.'],
  draftsLocked: ['Drafts open once the generation ends.', '生成结束后才能打开草稿。', '생성이 끝나면 초안을 열 수 있습니다.', '生成が終わると下書きを開けます。', 'Los borradores se abren cuando termina la generación.', 'Les brouillons s’ouvrent à la fin de la génération.', 'Черновики откроются после окончания генерации.'],
  draftSaveTip: ['Keeps this prompt and its settings on this device, to pick up later.', '将此提示词及其设置保存在此设备上，以便稍后继续。', '이 프롬프트와 설정을 이 기기에 보관해 나중에 이어 갑니다.', 'このプロンプトと設定をこのデバイスに残し、あとで続けられます。', 'Guarda esta instrucción y sus ajustes en este dispositivo para retomarlos luego.', 'Garde cette demande et ses réglages sur cet appareil, pour plus tard.', 'Сохраняет запрос и настройки на этом устройстве, чтобы вернуться позже.'],
  draftSaving: ['Saving the draft…', '正在保存草稿…', '초안을 저장하는 중…', '下書きを保存しています…', 'Guardando el borrador…', 'Enregistrement du brouillon…', 'Черновик сохраняется…'],
  draftDelete: ['Delete draft', '删除草稿', '초안 삭제', '下書きを削除', 'Eliminar el borrador', 'Supprimer le brouillon', 'Удалить черновик'],
  draftDeleteTip: ['Deletes this draft from this device at once.', '立即从此设备删除此草稿。', '이 초안을 이 기기에서 바로 삭제합니다.', 'この下書きをこのデバイスからすぐに削除します。', 'Elimina este borrador de este dispositivo al instante.', 'Supprime aussitôt ce brouillon de cet appareil.', 'Сразу удаляет черновик с этого устройства.'],
  close: ['Close', '关闭', '닫기', '閉じる', 'Cerrar', 'Fermer', 'Закрыть'],
  // Download card
  downloadTip: ['Downloads these files to this device once; they stay for every later use.', '将这些文件下载到此设备一次，之后一直可用。', '이 파일들을 이 기기에 한 번 내려받으며, 이후 계속 쓸 수 있습니다.', 'これらのファイルをこのデバイスに一度ダウンロードし、以後ずっと使えます。', 'Descarga estos archivos a este dispositivo una vez; se quedan para siempre.', 'Télécharge ces fichiers sur cet appareil une fois ; ils restent pour la suite.', 'Скачивает эти файлы на устройство один раз; они остаются для дальнейшей работы.'],
  downloadCancelling: ['Stopping the download…', '正在停止下载…', '다운로드를 멈추는 중…', 'ダウンロードを停止しています…', 'Deteniendo la descarga…', 'Arrêt du téléchargement…', 'Загрузка останавливается…'],
  downloadCancelTip: ['Stops the download. You can start it again from here.', '停止下载。之后可以在这里重新开始。', '다운로드를 멈춥니다. 여기서 다시 시작할 수 있습니다.', 'ダウンロードを止めます。ここからもう一度始められます。', 'Detiene la descarga. Puedes reanudarla desde aquí.', 'Arrête le téléchargement. Vous pourrez le relancer d’ici.', 'Останавливает загрузку. Её можно снова запустить отсюда.'],
  // Access gate
  accessRequired: ['Access required', '需要权限', '권한 필요', 'アクセスが必要です', 'Acceso necesario', 'Accès requis', 'Нужен доступ'],
  connectToUnlock: ['Connect your wallet to unlock this module.', '连接钱包以解锁此模块。', '이 모듈을 잠금 해제하려면 지갑을 연결하세요.', 'このモジュールを解放するにはウォレットを接続してください。', 'Conecta tu cartera para desbloquear este módulo.', 'Connectez votre portefeuille pour débloquer ce module.', 'Подключите кошелёк, чтобы открыть этот модуль.'],
  checkingAccess: ['Checking access…', '正在检查权限…', '권한을 확인하는 중…', 'アクセスを確認しています…', 'Comprobando el acceso…', 'Vérification de l’accès…', 'Проверка доступа…'],
  allUnlocked: ['All levels unlocked.', '所有等级已解锁。', '모든 레벨이 잠금 해제되었습니다.', 'すべてのレベルが解放されています。', 'Todos los niveles desbloqueados.', 'Tous les niveaux sont débloqués.', 'Все уровни открыты.'],
  stakeToUnlock: ['Stake {amount}+ BONZAI to unlock this minting level.', '质押 {amount}+ BONZAI 以解锁此铸造等级。', '{amount}+ BONZAI를 스테이킹하면 이 민팅 레벨이 열립니다.', '{amount}+ BONZAI をステークすると、このミントレベルが解放されます。', 'Haz staking de {amount}+ BONZAI para desbloquear este nivel de acuñación.', 'Stakez {amount}+ BONZAI pour débloquer ce niveau de frappe.', 'Застейкайте {amount}+ BONZAI, чтобы открыть этот уровень выпуска.'],
  connectWallet: ['Connect Wallet', '连接钱包', '지갑 연결', 'ウォレットを接続', 'Conectar la cartera', 'Connecter le portefeuille', 'Подключить кошелёк'],
  connecting: ['Connecting…', '正在连接…', '연결하는 중…', '接続しています…', 'Conectando…', 'Connexion…', 'Подключение…'],
  connectingTip: ['Waiting for your wallet.', '正在等待你的钱包。', '지갑을 기다리는 중입니다.', 'ウォレットを待っています。', 'Esperando a tu cartera.', 'En attente de votre portefeuille.', 'Ожидание кошелька.'],
  checking: ['Checking…', '检查中…', '확인 중…', '確認中…', 'Comprobando…', 'Vérification…', 'Проверка…'],
  stake: ['Stake BONZAI', '质押 BONZAI', 'BONZAI 스테이킹', 'BONZAI をステーク', 'Hacer staking de BONZAI', 'Staker des BONZAI', 'Застейкать BONZAI'],
};
const locales = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
export const generationScreenMessages = Object.fromEntries(locales.map((locale, index) => [locale, {
  genScreen: Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]])),
}]));
export const generationScreenRows = rows;
