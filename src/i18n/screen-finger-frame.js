// Every label, notice and tooltip of the Finger Frame Director screen, in the seven languages.
// Order of a row: en, zh, ko, ja, es, fr, ru.
const rows = {
  // Where the effect stands
  stateEmpty: ['No clip yet', '尚未选择片段', '아직 클립이 없습니다', 'クリップはまだありません', 'Aún no hay clip', 'Pas encore de clip', 'Клипа пока нет'],
  stateReady: ['Clip ready', '片段已就绪', '클립 준비됨', 'クリップの準備完了', 'Clip listo', 'Clip prêt', 'Клип готов'],
  stateRunning: ['Creating the effect', '正在制作特效', '효과 제작 중', 'エフェクトを作成中', 'Creando el efecto', 'Création de l’effet', 'Создание эффекта'],
  stateDone: ['Effect ready for review', '特效待审阅', '효과 검토 대기', 'エフェクトは確認待ち', 'Efecto listo para revisar', 'Effet prêt à vérifier', 'Эффект готов к проверке'],
  statePartial: ['Partial effect', '特效不完整', '부분 효과', '部分的なエフェクト', 'Efecto parcial', 'Effet partiel', 'Частичный эффект'],
  stateFailed: ['Effect not created', '特效未生成', '효과가 만들어지지 않았습니다', 'エフェクトは作成されませんでした', 'Efecto no creado', 'Effet non créé', 'Эффект не создан'],
  nowEmpty: ['Choose a clip in which two hands hold a frame, in one continuous shot.', '请选择一段双手比出取景框的连续镜头。', '두 손으로 프레임을 만든, 끊김 없는 한 컷의 클립을 선택하세요.', '両手でフレームを作ったワンカットのクリップを選んでください。', 'Elige un clip en el que dos manos formen un marco, en una sola toma continua.', 'Choisissez un clip où deux mains forment un cadre, en un seul plan continu.', 'Выберите клип, где две руки держат рамку, снятый одним непрерывным планом.'],
  nowReady: ['Choose a style, describe the world, then create the effect.', '选择风格，描述这个世界，然后生成特效。', '스타일을 고르고 세계를 묘사한 다음 효과를 만드세요.', 'スタイルを選んで世界を描写し、エフェクトを作成します。', 'Elige un estilo, describe el mundo y crea el efecto.', 'Choisissez un style, décrivez le monde, puis créez l’effet.', 'Выберите стиль, опишите мир и создайте эффект.'],
  nowDone: ['The effect and its generated scene are saved for review. Watch it before you approve it.', '特效及其生成的场景已保存待审阅。请先观看再批准。', '효과와 생성된 장면이 검토용으로 저장되었습니다. 승인하기 전에 확인하세요.', 'エフェクトと生成されたシーンは確認用に保存されました。承認する前にご覧ください。', 'El efecto y la escena generada están guardados para revisión. Míralo antes de aprobarlo.', 'L’effet et sa scène générée sont enregistrés pour vérification. Regardez-le avant de l’approuver.', 'Эффект и созданная сцена сохранены для проверки. Посмотрите его, прежде чем одобрить.'],
  nowPartial: ['The frame was found in less than half of the clip: the world appears only part of the time. The result is saved as it is.', '取景框只在不到一半的片段中被识别：画中世界只在部分时间出现。结果已按原样保存。', '프레임이 클립의 절반 미만에서만 인식되어 세계가 일부 구간에만 나타납니다. 결과는 그대로 저장되었습니다.', 'フレームを検出できたのはクリップの半分未満のため、世界は一部の時間しか現れません。結果はそのまま保存されています。', 'El marco se detectó en menos de la mitad del clip: el mundo solo aparece una parte del tiempo. El resultado se guardó tal cual.', 'Le cadre a été repéré sur moins de la moitié du clip : le monde n’apparaît qu’une partie du temps. Le résultat est enregistré tel quel.', 'Рамка найдена менее чем в половине клипа: мир виден лишь часть времени. Результат сохранён как есть.'],
  nowFailed: ['Nothing was saved. Run it again once the cause below is fixed.', '未保存任何内容。解决下方的问题后请重试。', '저장된 것이 없습니다. 아래 원인을 해결한 뒤 다시 실행하세요.', '何も保存されていません。下記の原因を解消してから、もう一度実行してください。', 'No se guardó nada. Vuelve a lanzarlo cuando la causa indicada abajo esté resuelta.', 'Rien n’a été enregistré. Relancez une fois la cause ci-dessous corrigée.', 'Ничего не сохранено. Запустите снова, когда причина ниже будет устранена.'],
  // The picture
  chooseTitle: ['Choose a gesture clip', '选择手势片段', '제스처 클립 선택', 'ジェスチャーのクリップを選ぶ', 'Elegir un clip del gesto', 'Choisir un clip du geste', 'Выбрать клип с жестом'],
  videoSource: ['Source clip', '源片段', '원본 클립', '元のクリップ', 'Clip de origen', 'Clip source', 'Исходный клип'],
  videoResult: ['Finished effect', '完成的特效', '완성된 효과', '完成したエフェクト', 'Efecto terminado', 'Effet terminé', 'Готовый эффект'],
  replace: ['Replace clip', '更换片段', '클립 교체', 'クリップを差し替える', 'Cambiar de clip', 'Remplacer le clip', 'Заменить клип'],
  save: ['Save video', '保存视频', '비디오 저장', '動画を保存', 'Guardar vídeo', 'Enregistrer la vidéo', 'Сохранить видео'],
  // Figures
  stepTip: ['Step reached out of three: finding the hand frame, generating the world, placing it in the gesture. The bar moves at each step, not in between.', '三个步骤中当前所处的步骤：识别手势取景框、生成世界、将其放入手势中。进度条只在每一步推进，中间不动。', '세 단계 중 현재 단계입니다: 손 프레임 찾기, 세계 생성, 제스처 안에 배치. 막대는 단계가 바뀔 때만 움직입니다.', '全3ステップのうち現在のステップです：手のフレームの検出、世界の生成、ジェスチャーへの合成。バーはステップごとに進み、途中では動きません。', 'Paso alcanzado de tres: localizar el marco de las manos, generar el mundo y colocarlo en el gesto. La barra avanza en cada paso, no entre ellos.', 'Étape atteinte sur trois : repérer le cadre des mains, générer le monde, le placer dans le geste. La barre avance à chaque étape, pas entre deux.', 'Текущий шаг из трёх: поиск рамки из рук, создание мира, размещение его в жесте. Полоса сдвигается на каждом шаге, а не между ними.'],
  coverageLabel: ['Share of the clip with the frame tracked', '识别到取景框的片段占比', '프레임이 인식된 클립 비율', 'フレームを検出できたクリップの割合', 'Parte del clip con el marco detectado', 'Part du clip où le cadre est repéré', 'Доля клипа с найденной рамкой'],
  coverageTip: ['Frames in which the hand frame was found, divided by all frames of the clip. Below 50% the effect is shown as partial.', '识别到手势取景框的帧数除以片段总帧数。低于 50% 时，特效显示为不完整。', '손 프레임이 인식된 프레임 수를 클립 전체 프레임 수로 나눈 값입니다. 50% 미만이면 부분 효과로 표시됩니다.', '手のフレームを検出できたフレーム数を、クリップの全フレーム数で割った値です。50% 未満の場合は部分的なエフェクトとして表示されます。', 'Fotogramas en los que se detectó el marco de las manos, divididos entre todos los del clip. Por debajo del 50 %, el efecto se muestra como parcial.', 'Images où le cadre des mains a été repéré, divisées par toutes les images du clip. Sous 50 %, l’effet est présenté comme partiel.', 'Число кадров, где найдена рамка из рук, делённое на все кадры клипа. Ниже 50 % эффект показывается как частичный.'],
  // The world inside the frame
  formTitle: ['The world inside the frame', '取景框里的世界', '프레임 속 세계', 'フレームの中の世界', 'El mundo dentro del marco', 'Le monde dans le cadre', 'Мир внутри рамки'],
  worldLabel: ['Style', '风格', '스타일', 'スタイル', 'Estilo', 'Style', 'Стиль'],
  styleAnime: ['Ink anime', '水墨动画', '수묵 애니메이션', '墨絵アニメ', 'Anime a tinta', 'Anime à l’encre', 'Аниме тушью'],
  styleUkiyo: ['Ukiyo-e dream', '浮世绘之梦', '우키요에의 꿈', '浮世絵の夢', 'Sueño ukiyo-e', 'Rêve ukiyo-e', 'Сон укиё-э'],
  styleCinematic: ['Cinematic', '电影感', '시네마틱', 'シネマティック', 'Cinematográfico', 'Cinéma', 'Кино'],
  styleClay: ['Clay studio', '黏土工作室', '클레이 스튜디오', 'クレイスタジオ', 'Estudio de plastilina', 'Studio d’argile', 'Пластилиновая студия'],
  styleWatercolor: ['Watercolour', '水彩', '수채화', '水彩画', 'Acuarela', 'Aquarelle', 'Акварель'],
  renderLabel: ['Render', '渲染', '렌더링', 'レンダリング', 'Renderizado', 'Rendu', 'Рендер'],
  renderFast: ['Fast', '快速', '빠르게', '高速', 'Rápido', 'Rapide', 'Быстро'],
  renderQuality: ['Quality', '高质量', '고품질', '高品質', 'Calidad', 'Qualité', 'Качество'],
  directionLabel: ['Direction', '导演指示', '연출 지시', '演出の指示', 'Dirección', 'Mise en scène', 'Режиссура'],
  directionPlaceholder: ['Describe what comes alive inside the frame', '描述取景框里活起来的画面', '프레임 안에서 살아나는 것을 묘사하세요', 'フレームの中で動き出すものを書いてください', 'Describe lo que cobra vida dentro del marco', 'Décrivez ce qui prend vie dans le cadre', 'Опишите, что оживает внутри рамки'],
  directionDefault: ['A hidden world awakens beyond the hands, alive with depth and purposeful motion.', '一个隐秘的世界在双手之后苏醒，富有纵深，动势分明。', '두 손 너머로 숨겨진 세계가 깨어나, 깊이와 뚜렷한 움직임으로 살아 숨 쉽니다.', '両手の向こうで隠れた世界が目覚め、奥行きと意志のある動きに満ちている。', 'Un mundo oculto despierta más allá de las manos, lleno de profundidad y de movimiento con intención.', 'Un monde caché s’éveille au-delà des mains, plein de profondeur et de mouvements voulus.', 'За руками пробуждается скрытый мир, полный глубины и осмысленного движения.'],
  // Before the run
  networkNotice: ['If the hand-tracking model is not on this device yet, the run downloads it from storage.googleapis.com. The download sends nothing from your clip.', '如果本设备上还没有手部追踪模型，运行时会从 storage.googleapis.com 下载。下载过程不会发送您片段中的任何内容。', '이 기기에 손 추적 모델이 아직 없으면 실행 시 storage.googleapis.com에서 내려받습니다. 이 다운로드는 클립의 어떤 내용도 전송하지 않습니다.', 'ハンドトラッキングのモデルがこの端末にまだない場合、実行時に storage.googleapis.com からダウンロードします。このダウンロードでクリップの内容が送信されることはありません。', 'Si el modelo de seguimiento de manos aún no está en este dispositivo, la ejecución lo descarga de storage.googleapis.com. La descarga no envía nada de tu clip.', 'Si le modèle de suivi des mains n’est pas encore sur cet appareil, l’exécution le télécharge depuis storage.googleapis.com. Ce téléchargement n’envoie rien de votre clip.', 'Если модели отслеживания рук ещё нет на этом устройстве, при запуске она загружается с storage.googleapis.com. При загрузке ничего из вашего клипа не отправляется.'],
  create: ['Create effect', '生成特效', '효과 만들기', 'エフェクトを作成', 'Crear efecto', 'Créer l’effet', 'Создать эффект'],
  creating: ['Directing…', '制作中…', '연출 중…', '演出中…', 'Dirigiendo…', 'Réalisation…', 'Идёт создание…'],
  createNeedsClip: ['Choose a clip first: the effect is built on it.', '请先选择片段：特效以它为基础。', '먼저 클립을 선택하세요. 효과는 그 위에 만들어집니다.', '先にクリップを選んでください。エフェクトはその上に作られます。', 'Elige primero un clip: el efecto se construye sobre él.', 'Choisissez d’abord un clip : l’effet se construit dessus.', 'Сначала выберите клип: эффект строится на нём.'],
  lockedTip: ['Available again when the effect in progress is finished.', '当前特效完成后可再次使用。', '진행 중인 효과가 끝나면 다시 사용할 수 있습니다.', '作成中のエフェクトが終わると再び使えます。', 'Vuelve a estar disponible cuando termine el efecto en curso.', 'De nouveau disponible quand l’effet en cours est terminé.', 'Снова доступно, когда текущий эффект будет готов.'],
  // Steps of a run
  stageFinding: ['Finding the hand frame', '正在识别手势取景框', '손 프레임을 찾는 중', '手のフレームを検出中', 'Localizando el marco de las manos', 'Repérage du cadre des mains', 'Поиск рамки из рук'],
  stageGenerating: ['Generating the world', '正在生成世界', '세계를 생성하는 중', '世界を生成中', 'Generando el mundo', 'Génération du monde', 'Создание мира'],
  stageProjecting: ['Placing the world in the gesture', '正在将世界放入手势', '세계를 제스처 안에 배치하는 중', '世界をジェスチャーに合成中', 'Colocando el mundo en el gesto', 'Mise en place du monde dans le geste', 'Размещение мира в жесте'],
  stageReady: ['Effect ready', '特效已完成', '효과 완성', 'エフェクト完成', 'Efecto listo', 'Effet prêt', 'Эффект готов'],
  // What went wrong
  errorDownloading: ['The video model for this render is still downloading. Run the effect again when it is ready.', '此渲染所需的视频模型仍在下载。就绪后请再次生成特效。', '이 렌더링에 필요한 비디오 모델을 아직 내려받는 중입니다. 준비되면 효과를 다시 만드세요.', 'このレンダリングに必要な動画モデルはまだダウンロード中です。準備ができたら、もう一度作成してください。', 'El modelo de vídeo de este renderizado aún se está descargando. Vuelve a crear el efecto cuando esté listo.', 'Le modèle vidéo de ce rendu est encore en téléchargement. Relancez l’effet quand il sera prêt.', 'Видеомодель для этого рендера ещё загружается. Запустите эффект снова, когда она будет готова.'],
  errorWorkflow: ['The step failed ({status}).', '该步骤失败（{status}）。', '단계가 실패했습니다({status}).', 'ステップが失敗しました（{status}）。', 'El paso ha fallado ({status}).', 'L’étape a échoué ({status}).', 'Шаг завершился ошибкой ({status}).'],
  errorNoScene: ['The video model returned no generated scene. Run the effect again.', '视频模型没有返回生成的场景。请再次生成特效。', '비디오 모델이 생성된 장면을 반환하지 않았습니다. 효과를 다시 만드세요.', '動画モデルから生成シーンが返されませんでした。もう一度作成してください。', 'El modelo de vídeo no devolvió ninguna escena generada. Vuelve a crear el efecto.', 'Le modèle vidéo n’a renvoyé aucune scène générée. Relancez l’effet.', 'Видеомодель не вернула созданную сцену. Запустите эффект снова.'],
  errorNoComposite: ['Compositing returned no video. Run the effect again.', '合成步骤没有返回视频。请再次生成特效。', '합성 단계에서 비디오가 반환되지 않았습니다. 효과를 다시 만드세요.', '合成ステップから動画が返されませんでした。もう一度作成してください。', 'La composición no devolvió ningún vídeo. Vuelve a crear el efecto.', 'Le compositing n’a renvoyé aucune vidéo. Relancez l’effet.', 'Композитинг не вернул видео. Запустите эффект снова.'],
  errorGeneric: ['The effect could not be created.', '无法生成特效。', '효과를 만들 수 없습니다.', 'エフェクトを作成できませんでした。', 'No se pudo crear el efecto.', 'L’effet n’a pas pu être créé.', 'Не удалось создать эффект.'],
};
const locales = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
export const fingerFrameScreenMessages = Object.fromEntries(locales.map((locale, index) => [locale, {
  fingerFrameScreen: Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]])),
}]));
