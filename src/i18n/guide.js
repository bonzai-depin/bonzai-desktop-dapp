// The words of the app's guide, in the seven languages: the tour card's buttons, the "Guided tour"
// control every view shows in the same place, and each view's tour (src/services/guide/tours.js).
// Order of a row: en, zh, ko, ja, es, fr, ru. The team screens keep their own (operations catalog).
const guide = {
  tour: ['Guided tour', '导览', '가이드 투어', 'ガイドツアー', 'Visita guiada', 'Visite guidée', 'Экскурсия'],
  previous: ['Previous', '上一步', '이전', '前へ', 'Anterior', 'Précédent', 'Назад'],
  next: ['Next', '下一步', '다음', '次へ', 'Siguiente', 'Suivant', 'Далее'],
  done: ['Finish', '完成', '완료', '完了', 'Terminar', 'Terminer', 'Завершить'],
  close: ['Close the tour', '关闭导览', '투어 닫기', 'ツアーを閉じる', 'Cerrar la visita', 'Fermer la visite', 'Закрыть экскурсию'],
  step: ['Step {n} of {total}', '第 {n} 步，共 {total} 步', '{total}단계 중 {n}단계', 'ステップ {n}/{total}', 'Paso {n} de {total}', 'Étape {n} sur {total}', 'Шаг {n} из {total}'],
  stepOnly: ['Step {n}', '第 {n} 步', '{n}단계', 'ステップ {n}', 'Paso {n}', 'Étape {n}', 'Шаг {n}'],
  click: ['Click the highlighted element, or Next.', '点击高亮显示的元素，或点击“下一步”。', '강조 표시된 요소를 클릭하거나 ‘다음’을 클릭하세요.', 'ハイライトされた要素をクリックするか、「次へ」をクリックしてください。', 'Haz clic en el elemento resaltado o en Siguiente.', 'Cliquez sur l’élément en surbrillance, ou sur Suivant.', 'Нажмите на выделенный элемент или на «Далее».'],
  later: ['Later', '稍后', '나중에', '後で', 'Más tarde', 'Plus tard', 'Позже'],
};

// One group per tour of src/services/guide/tours.js: `title`, then `<step>Title` and `<step>Text`.
const tours = {
  shell: {
    title: ['Getting around BonzAI', '认识 BonzAI', 'BonzAI 둘러보기', 'BonzAI の使い方', 'Moverse por BonzAI', 'Se repérer dans BonzAI', 'Как устроен BonzAI'],
    purposeTitle: ['Make, automate and own', '创作、自动化、拥有', '만들고, 자동화하고, 소유하세요', '作る、自動化する、所有する', 'Crea, automatiza y sé dueño', 'Créer, automatiser, posséder', 'Создавайте, автоматизируйте, владейте'],
    purposeText: ['Create images, music, video, 3D and chat with models on this device, and put agent teams to work. What you make stays here unless you publish or send it.', '用此设备上的模型创作图像、音乐、视频、3D 和聊天，并让智能体团队开展工作。除非你发布或发送，你创作的内容都留在这里。', '이 기기의 모델로 이미지, 음악, 영상, 3D, 채팅을 만들고 에이전트 팀에게 일을 맡기세요. 게시하거나 보내지 않는 한 만든 것은 여기에 남습니다.', 'このデバイスのモデルで画像・音楽・動画・3D・チャットを作り、エージェントのチームを働かせます。公開や送信をしない限り、作ったものはここに残ります。', 'Crea imágenes, música, vídeo, 3D y conversaciones con modelos de este dispositivo, y pon a trabajar equipos de agentes. Lo que haces se queda aquí salvo que lo publiques o lo envíes.', 'Créez images, musique, vidéo, 3D et conversations avec des modèles de cet appareil, et mettez des équipes d’agents au travail. Ce que vous faites reste ici, sauf si vous le publiez ou l’envoyez.', 'Создавайте изображения, музыку, видео, 3D и общайтесь с моделями на этом устройстве, поручайте работу командам агентов. Всё созданное остаётся здесь, пока вы сами не опубликуете или не отправите.'],
    modelTitle: ['Choose a model', '选择模型', '모델 고르기', 'モデルを選ぶ', 'Elige un modelo', 'Choisissez un modèle', 'Выберите модель'],
    modelText: ['Chat and agents use the language model named here. Open the library to pick one: it downloads once, then runs on this device.', '聊天和智能体使用这里显示的语言模型。打开模型库选择一个：只需下载一次，之后在此设备上运行。', '채팅과 에이전트는 여기 표시된 언어 모델을 씁니다. 라이브러리를 열어 고르세요: 한 번 내려받으면 이 기기에서 실행됩니다.', 'チャットとエージェントはここに表示された言語モデルを使います。ライブラリを開いて選びましょう。一度ダウンロードすれば、このデバイスで動きます。', 'El chat y los agentes usan el modelo de lenguaje que aparece aquí. Abre la biblioteca para elegir uno: se descarga una vez y luego funciona en este dispositivo.', 'Le chat et les agents utilisent le modèle de langage indiqué ici. Ouvrez la bibliothèque pour en choisir un : il se télécharge une fois, puis tourne sur cet appareil.', 'Чат и агенты используют языковую модель, указанную здесь. Откройте библиотеку и выберите: модель скачивается один раз и работает на этом устройстве.'],
    activityTitle: ['Where work shows up', '工作进展在这里', '작업이 보이는 곳', '作業が表示される場所', 'Dónde aparece el trabajo', 'Où le travail apparaît', 'Где видна работа'],
    activityText: ['Every generation, download and team run appears in this bar while it works. Open it for stages and logs, or to go to the result.', '每一次生成、下载和团队运行，在进行时都会出现在这一栏。打开它可查看阶段和日志，或前往结果。', '생성, 다운로드, 팀 실행은 진행되는 동안 이 막대에 나타납니다. 열어서 단계와 로그를 보거나 결과로 이동하세요.', '生成、ダウンロード、チームの実行は、動いている間このバーに表示されます。開くと段階やログを確認でき、結果へ移動できます。', 'Cada generación, descarga y ejecución de equipo aparece en esta barra mientras trabaja. Ábrela para ver etapas y registros, o para ir al resultado.', 'Chaque génération, téléchargement et travail d’équipe apparaît dans cette barre pendant qu’il tourne. Ouvrez-la pour les étapes et les journaux, ou pour aller au résultat.', 'Каждая генерация, загрузка и работа команды видна на этой панели, пока выполняется. Откройте её, чтобы увидеть этапы и журналы или перейти к результату.'],
    attentionTitle: ['What needs you', '需要你处理的事项', '확인이 필요한 일', '対応が必要なもの', 'Lo que te necesita', 'Ce qui vous attend', 'Что требует вас'],
    attentionText: ['Failures and decisions that wait for you are counted here. Click to open the first.', '失败和等待你决定的事项会在这里计数。点击打开第一项。', '실패와 결정을 기다리는 일이 여기에 집계됩니다. 클릭하면 첫 항목이 열립니다.', '失敗と判断待ちの件数がここに表示されます。クリックすると最初の項目が開きます。', 'Aquí se cuentan los fallos y las decisiones que te esperan. Haz clic para abrir la primera.', 'Les échecs et les décisions qui vous attendent sont comptés ici. Cliquez pour ouvrir le premier.', 'Здесь считаются сбои и решения, которые ждут вас. Нажмите, чтобы открыть первое.'],
    connectTitle: ['Sign in to publish', '登录后即可发布', '게시하려면 로그인', '公開するにはサインイン', 'Inicia sesión para publicar', 'Connectez-vous pour publier', 'Войдите, чтобы публиковать'],
    connectText: ['A wallet or an email lets you publish, own and earn from what you make. Everything else works without signing in.', '使用钱包或电子邮件，你就能发布作品、拥有它们并从中获得收益。其他功能无需登录即可使用。', '지갑이나 이메일이 있으면 만든 것을 게시하고, 소유하고, 수익을 얻을 수 있습니다. 나머지는 로그인 없이 모두 됩니다.', 'ウォレットかメールがあれば、作ったものを公開・所有・収益化できます。それ以外はサインインなしで使えます。', 'Una cartera o un correo te permiten publicar, poseer y ganar con lo que haces. Todo lo demás funciona sin iniciar sesión.', 'Un portefeuille ou un e-mail vous permet de publier, posséder et gagner avec ce que vous créez. Tout le reste fonctionne sans connexion.', 'Кошелёк или электронная почта позволяют публиковать созданное, владеть им и зарабатывать. Всё остальное работает без входа.'],
    replayTitle: ['Replay a tour', '重新观看导览', '투어 다시 보기', 'ツアーをもう一度', 'Repetir un recorrido', 'Rejouer une visite', 'Повторить обзор'],
    replayText: ['Start the tour of the screen you are on from here, whenever you like. A screen without a tour of its own shows this one.', '随时可从这里开始当前页面的导览。没有专属导览的页面会显示这个导览。', '언제든 여기서 지금 화면의 투어를 시작하세요. 자체 투어가 없는 화면은 이 투어를 보여 줍니다.', 'いつでもここから今の画面のツアーを始められます。専用のツアーがない画面では、このツアーが表示されます。', 'Empieza aquí el recorrido de la pantalla en la que estás, cuando quieras. Una pantalla sin recorrido propio muestra este.', 'Lancez d’ici la visite de l’écran où vous êtes, quand vous voulez. Un écran sans visite à lui affiche celle-ci.', 'Запускайте отсюда обзор текущего экрана, когда захотите. Экран без собственного обзора покажет этот.'],
  },
};

const locales = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
const pick = (rows, index) => Object.fromEntries(Object.entries(rows).map(([key, value]) => [key, Array.isArray(value) ? value[index] : pick(value, index)]));
export const guideMessages = Object.fromEntries(locales.map((locale, index) => [locale, { guide: pick(guide, index), guideTours: pick(tours, index) }]));
/** The rows themselves, for the test that every one has its seven languages. */
export const guideRows = { guide, guideTours: tours };
