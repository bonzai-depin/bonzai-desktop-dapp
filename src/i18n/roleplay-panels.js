// The panels Roleplay opens beside a conversation: the story a companion and the owner share
// (roleplay/RelationshipJourney.vue), the companion's public sessions on X (chat/PublicAgentSession.vue) and a team's
// result in a chat (chat/ChatWorkflowResult.vue). Order of a row: en, zh, ko, ja, es, fr, ru.
const LOCALES = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];

const roleplayJourney = {
  eyebrow: ['Your story together', '你们共同的故事', '함께하는 이야기', 'ふたりの物語', 'Vuestra historia', 'Votre histoire commune', 'Ваша общая история'],
};

const publicSession = {
  eyebrow: ['Customer delivery', '客户交付', '고객 전달', '顧客への提供', 'Entrega al cliente', 'Livraison client', 'Работа с клиентами'],
  title: ['Deliver with your team.', '与你的团队一起交付。', '팀과 함께 전달하세요.', 'チームと一緒に届けましょう。', 'Entrega con tu equipo.', 'Livrez avec votre équipe.', 'Работайте вместе с командой.'],
  identity: ['Public identity', '公开身份', '공개 신원', '公開アイデンティティ', 'Identidad pública', 'Identité publique', 'Публичный профиль'],
  xApp: ['X developer app', 'X 开发者应用', 'X 개발자 앱', 'X 開発者アプリ', 'App de desarrollador de X', 'Application développeur X', 'Приложение разработчика X'],
  replies: ['Reply capabilities', '回复能力', '답장 기능', '返信の機能', 'Capacidades de respuesta', 'Capacités de réponse', 'Возможности ответа'],
  teams: ['Team workflows', '团队工作流', '팀 워크플로', 'チームのワークフロー', 'Flujos del equipo', 'Workflows de l’équipe', 'Процессы команды'],
  mentionsEyebrow: ['Mentions & results', '提及与结果', '멘션과 결과', 'メンションと結果', 'Menciones y resultados', 'Mentions et résultats', 'Упоминания и результаты'],
  conversations: ['Conversations on X', 'X 上的对话', 'X의 대화', 'X での会話', 'Conversaciones en X', 'Conversations sur X', 'Разговоры в X'],
  emptyTitle: ['A mention becomes something real.', '一次提及，就能变成真正的成果。', '멘션 하나가 실제 결과가 됩니다.', 'メンションが本物の成果になります。', 'Una mención se convierte en algo real.', 'Une mention devient quelque chose de concret.', 'Упоминание превращается в реальный результат.'],
};

const chatResult = {
  eyebrow: ['Local result', '本地结果', '로컬 결과', 'ローカルの結果', 'Resultado local', 'Résultat local', 'Локальный результат'],
  transcript: ['Transcript', '文字记录', '기록', '書き起こし', 'Transcripción', 'Transcription', 'Расшифровка'],
};

const rowsOf = (rows, index) => Object.fromEntries(Object.entries(rows).map(([key, row]) => [key, row[index]]));
export const roleplayPanelMessages = Object.fromEntries(LOCALES.map((locale, index) => [locale, {
  roleplayJourney: rowsOf(roleplayJourney, index),
  publicSession: rowsOf(publicSession, index),
  chatResult: rowsOf(chatResult, index),
}]));
