// Reviewed wording for team start-up and sample mode, in catalog order.
const order = ['zh', 'ko', 'ja', 'es', 'fr', 'ru']
const phrases = {
  'Sample team': ['示例团队', '샘플 팀', 'サンプルチーム', 'Equipo de muestra', 'Équipe d’exemple', 'Демонстрационная команда'],
  'Its activity is scripted. Files you import are analysed as in any team.': ['其活动为预设脚本。您导入的文件会像在其他团队中一样被分析。', '활동은 미리 작성된 예시입니다. 가져온 파일은 다른 팀과 마찬가지로 분석됩니다.', '活動はあらかじめ用意された例です。取り込んだファイルは他のチームと同じように解析されます。', 'Su actividad está guionizada. Los archivos que importe se analizan como en cualquier equipo.', 'Son activité est scénarisée. Les fichiers que vous importez sont analysés comme dans toute équipe.', 'Её действия заданы сценарием. Импортированные вами файлы анализируются, как в любой команде.'],
  'Switch to real work': ['切换到真实工作', '실제 작업으로 전환', '実際の作業に切り替える', 'Pasar al trabajo real', 'Passer au travail réel', 'Перейти к реальной работе'],
  'Could not update this team: {error}': ['无法更新此团队：{error}', '이 팀을 업데이트할 수 없습니다: {error}', 'このチームを更新できませんでした：{error}', 'No se pudo actualizar este equipo: {error}', 'Impossible de mettre à jour cette équipe : {error}', 'Не удалось обновить команду: {error}'],
}
export const teamReliabilityPhrases = Object.fromEntries(order.map((code, index) => [code, Object.fromEntries(Object.entries(phrases).map(([source, values]) => [source, values[index]]))]))
