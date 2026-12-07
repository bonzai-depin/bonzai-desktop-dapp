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
const tours = {};

const locales = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
const pick = (rows, index) => Object.fromEntries(Object.entries(rows).map(([key, value]) => [key, Array.isArray(value) ? value[index] : pick(value, index)]));
export const guideMessages = Object.fromEntries(locales.map((locale, index) => [locale, { guide: pick(guide, index), guideTours: pick(tours, index) }]));
/** The rows themselves, for the test that every one has its seven languages. */
export const guideRows = { guide, guideTours: tours };
