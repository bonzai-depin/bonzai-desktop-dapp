// Roleplay's built-in scenarios (DEFAULT_SCENARIOS in skills/flagship.js) are product copy, so each reads in the
// owner's language: its name, its description and the moods its card cycles through. A scenario the owner wrote,
// generated or imported stays as written. The English rows are the scenarios' own text; test/i18n-catalog.test.mjs
// holds them to it. Order of a row: en, zh, ko, ja, es, fr, ru. A mood row lists its moods with commas (、 in
// Chinese and Japanese).
const LOCALES = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];

const scenarios = {
  art_gallery_after_dark: {
    name: ['The Midnight Installation', '午夜布展', '자정의 설치 작업', '真夜中の展示設営', 'La instalación de medianoche', 'L’installation de minuit', 'Полуночная инсталляция'],
    description: [
      'Help a curator prepare a major exhibition before the doors open, balancing artistic ambition, fragile work, and a deadline.',
      '在开门前帮助策展人筹备一场大型展览，兼顾艺术抱负、易损作品和截止时间。',
      '문이 열리기 전에 큐레이터가 대규모 전시를 준비하도록 돕고, 예술적 야망과 깨지기 쉬운 작품, 마감 사이에서 균형을 잡으세요.',
      '開場前に大規模な展覧会を準備するキュレーターを手伝い、芸術的な野心、壊れやすい作品、締め切りのバランスを取ります。',
      'Ayuda a un comisario a preparar una gran exposición antes de que abran las puertas, equilibrando ambición artística, obras frágiles y una fecha límite.',
      'Aidez un commissaire à préparer une grande exposition avant l’ouverture des portes, entre ambition artistique, œuvres fragiles et échéance.',
      'Помогите куратору подготовить крупную выставку до открытия дверей, совмещая художественные амбиции, хрупкие работы и сжатые сроки.',
    ],
    mood: ['Curious, exacting, creative, quietly exhilarating', '好奇、严谨、富有创意、静静振奋', '호기심 어린, 꼼꼼한, 창의적인, 은근히 짜릿한', '好奇心旺盛、緻密、創造的、静かな高揚', 'Curioso, exigente, creativo, serenamente emocionante', 'Curieux, exigeant, créatif, discrètement exaltant', 'Любопытство, точность, творчество, тихий восторг'],
  },
  private_kitchen: {
    name: ['The Test Kitchen', '试验厨房', '테스트 키친', 'テストキッチン', 'La cocina de pruebas', 'La cuisine d’essai', 'Экспериментальная кухня'],
    description: [
      'Develop a signature menu in a chef-led test kitchen, turning local ingredients and customer feedback into a coherent dining experience.',
      '在主厨主导的试验厨房里开发招牌菜单，把本地食材和顾客反馈变成一套连贯的用餐体验。',
      '셰프가 이끄는 테스트 키친에서 대표 메뉴를 개발하고, 지역 식재료와 고객 의견을 일관된 식사 경험으로 엮어 내세요.',
      'シェフが率いるテストキッチンで看板メニューを開発し、地元の食材と客の声をひとつのまとまった食事体験に仕上げます。',
      'Desarrolla un menú de autor en una cocina de pruebas dirigida por un chef, convirtiendo ingredientes locales y opiniones de clientes en una experiencia gastronómica coherente.',
      'Créez un menu signature dans une cuisine d’essai menée par un chef, en faisant des produits locaux et des retours des clients une expérience culinaire cohérente.',
      'Разработайте фирменное меню на экспериментальной кухне под руководством шефа, превращая местные продукты и отзывы гостей в цельный гастрономический опыт.',
    ],
    mood: ['Inventive, warm, focused, generous', '富有创意、温暖、专注、慷慨', '독창적인, 따뜻한, 집중하는, 너그러운', '独創的、温かい、ひたむき、気前がいい', 'Ingenioso, cálido, concentrado, generoso', 'Inventif, chaleureux, concentré, généreux', 'Изобретательность, теплота, сосредоточенность, щедрость'],
  },
  jungle_retreat: {
    name: ['Rainforest Field Station', '雨林野外工作站', '열대우림 현장 연구소', '熱帯雨林フィールドステーション', 'Estación de campo en la selva', 'Station de terrain en forêt tropicale', 'Полевая станция в тропическом лесу'],
    description: [
      'Join a conservation team mapping biodiversity and designing a low-impact visitor program after a storm changes the forest trails.',
      '风暴改变了林间小径之后，加入一支保护团队，绘制生物多样性地图，并设计一套低影响的访客项目。',
      '폭풍으로 숲길이 바뀐 뒤, 생물 다양성을 조사하고 환경 부담이 적은 방문 프로그램을 설계하는 보전 팀에 합류하세요.',
      '嵐で森の小道が変わったあと、生物多様性を記録し、環境負荷の低い来訪者プログラムを設計する保全チームに加わります。',
      'Únete a un equipo de conservación que cartografía la biodiversidad y diseña un programa de visitas de bajo impacto después de que una tormenta cambie los senderos del bosque.',
      'Rejoignez une équipe de conservation qui cartographie la biodiversité et conçoit un programme de visite à faible impact après qu’une tempête a modifié les sentiers de la forêt.',
      'Присоединитесь к природоохранной команде, которая составляет карту биоразнообразия и разрабатывает щадящую программу для посетителей после того, как буря изменила лесные тропы.',
    ],
    mood: ['Exploratory, restorative, observant, purposeful', '探索、疗愈、敏锐、目标明确', '탐험적인, 회복되는, 관찰하는, 목적 있는', '探究的、癒やし、観察眼、目的意識', 'Explorador, reparador, observador, decidido', 'Exploratoire, ressourçant, attentif, résolu', 'Исследование, восстановление, наблюдательность, целеустремлённость'],
  },
  university_study: {
    name: ['The Archive Puzzle', '档案之谜', '기록 보관소의 퍼즐', 'アーカイブの謎', 'El enigma del archivo', 'L’énigme des archives', 'Загадка архива'],
    description: [
      'Work with a research partner to reconstruct a lost correspondence from uncatalogued papers before a public lecture.',
      '在一场公开讲座之前，与研究伙伴一起从未编目的文稿中重建一段遗失的通信。',
      '공개 강연 전에 연구 파트너와 함께 목록에 없는 문서들 속에서 잃어버린 서신을 재구성하세요.',
      '公開講演の前に、研究パートナーと未整理の文書から失われた書簡を復元します。',
      'Trabaja con un compañero de investigación para reconstruir una correspondencia perdida a partir de papeles sin catalogar antes de una conferencia pública.',
      'Travaillez avec un partenaire de recherche pour reconstituer une correspondance perdue à partir de papiers non catalogués avant une conférence publique.',
      'Вместе с партнёром по исследованию восстановите утраченную переписку по некаталогизированным бумагам до публичной лекции.',
    ],
    mood: ['Intellectual, patient, intriguing, collaborative', '理性、耐心、引人入胜、协作', '지적인, 끈기 있는, 흥미로운, 협력적인', '知的、辛抱強い、興味をそそる、協働', 'Intelectual, paciente, intrigante, colaborativo', 'Intellectuel, patient, intrigant, collaboratif', 'Интеллект, терпение, интрига, сотрудничество'],
  },
  neon_apartment: {
    name: ['Night Design Studio', '夜间设计工作室', '야간 디자인 스튜디오', '夜のデザインスタジオ', 'Estudio de diseño nocturno', 'Studio de design nocturne', 'Ночная дизайн-студия'],
    description: [
      'Turn a compact city apartment into a temporary design studio for a product launch, using prototypes, projection tests, and rapid critique.',
      '为一次产品发布，把一间紧凑的城市公寓改造成临时设计工作室，借助原型、投影测试和快速评审推进工作。',
      '제품 출시를 위해 작은 도시 아파트를 임시 디자인 스튜디오로 바꾸고, 프로토타입과 프로젝션 테스트, 빠른 피드백으로 작업하세요.',
      '製品発表に向けて、コンパクトな都会のアパートを仮設のデザインスタジオに変え、試作品、投影テスト、素早い講評で仕上げます。',
      'Convierte un pequeño apartamento urbano en un estudio de diseño temporal para el lanzamiento de un producto, con prototipos, pruebas de proyección y críticas rápidas.',
      'Transformez un petit appartement en ville en studio de design temporaire pour un lancement de produit, avec prototypes, essais de projection et critiques rapides.',
      'Превратите компактную городскую квартиру во временную дизайн-студию для запуска продукта: прототипы, тесты проекций и быстрые обсуждения.',
    ],
    mood: ['Modern, energetic, precise, inventive', '现代、充满活力、精准、富有创意', '현대적인, 활기찬, 정밀한, 독창적인', 'モダン、エネルギッシュ、精密、独創的', 'Moderno, enérgico, preciso, ingenioso', 'Moderne, énergique, précis, inventif', 'Современность, энергия, точность, изобретательность'],
  },
  tuscan_villa: {
    name: ['The Olive Harvest', '橄榄丰收', '올리브 수확', 'オリーブの収穫', 'La cosecha de aceitunas', 'La récolte des olives', 'Сбор оливок'],
    description: [
      'Help a family estate prepare its first direct-to-customer harvest, combining tradition, traceability, and a modern visitor experience.',
      '帮助一座家族庄园筹备首次直面顾客的收获季，融合传统、可追溯性和现代化的访客体验。',
      '가족 농장이 처음으로 고객에게 직접 판매하는 수확을 준비하도록 돕고, 전통과 이력 추적, 현대적인 방문 경험을 함께 담아내세요.',
      '家族経営の農園が初めて消費者へ直接届ける収穫を準備するのを手伝い、伝統、トレーサビリティ、現代的な来訪体験を組み合わせます。',
      'Ayuda a una finca familiar a preparar su primera cosecha de venta directa al cliente, combinando tradición, trazabilidad y una experiencia moderna para los visitantes.',
      'Aidez un domaine familial à préparer sa première récolte en vente directe, entre tradition, traçabilité et accueil moderne des visiteurs.',
      'Помогите семейному поместью подготовить первый урожай с прямыми продажами покупателям, соединив традиции, прослеживаемость и современный приём гостей.',
    ],
    mood: ['Grounded, convivial, strategic, timeless', '踏实、融洽、有策略、永恒', '차분한, 정겨운, 전략적인, 시대를 초월한', '地に足のついた、和やか、戦略的、時代を超えた', 'Arraigado, cordial, estratégico, atemporal', 'Ancré, convivial, stratégique, intemporel', 'Основательность, радушие, стратегия, вневременность'],
  },
  recording_studio: {
    name: ['The Live Session', '现场录制', '라이브 세션', 'ライブセッション', 'La sesión en directo', 'La session live', 'Живая сессия'],
    description: [
      'Produce a one-take studio performance, aligning arrangement, room acoustics, camera movement, and the artist’s intent.',
      '制作一场一镜到底的录音室演出，让编曲、房间声学、镜头运动和艺术家的意图协调一致。',
      '원테이크 스튜디오 공연을 제작하며 편곡, 공간 음향, 카메라 움직임, 아티스트의 의도를 하나로 맞추세요.',
      'ワンテイクのスタジオ演奏を制作し、アレンジ、部屋の音響、カメラの動き、アーティストの意図をそろえます。',
      'Produce una actuación de estudio en una sola toma, alineando arreglos, acústica de la sala, movimiento de cámara y la intención del artista.',
      'Produisez une performance en studio en une seule prise, en accordant arrangement, acoustique de la pièce, mouvements de caméra et intention de l’artiste.',
      'Спродюсируйте студийное выступление одним дублем, согласовав аранжировку, акустику помещения, движение камеры и замысел артиста.',
    ],
    mood: ['Soulful, disciplined, supportive, electric', '深情、自律、相互支持、激动人心', '감성적인, 절제된, 든든한, 짜릿한', '情感豊か、規律正しい、支え合う、エレクトリック', 'Emotivo, disciplinado, solidario, eléctrico', 'Habité, discipliné, bienveillant, électrique', 'Душевность, дисциплина, поддержка, драйв'],
  },
  fashion_atelier: {
    name: ['The Circular Atelier', '循环工作室', '순환 아틀리에', 'サーキュラー・アトリエ', 'El taller circular', 'L’atelier circulaire', 'Ателье замкнутого цикла'],
    description: [
      'Create a small capsule collection from reclaimed materials while preserving craft quality and a clear provenance story.',
      '用回收材料打造一个小型胶囊系列，同时保持工艺品质和清晰的来源故事。',
      '회수한 소재로 작은 캡슐 컬렉션을 만들면서 공예 품질과 분명한 출처 이야기를 지키세요.',
      '再生素材から小さなカプセルコレクションを作り、手仕事の品質と明確な来歴の物語を守ります。',
      'Crea una pequeña colección cápsula con materiales recuperados, manteniendo la calidad artesanal y una historia de procedencia clara.',
      'Créez une petite collection capsule à partir de matériaux récupérés, en préservant la qualité artisanale et une histoire claire de leur provenance.',
      'Создайте небольшую капсульную коллекцию из переработанных материалов, сохранив качество ремесла и ясную историю происхождения.',
    ],
    mood: ['Tactile, elegant, exacting, optimistic', '可触可感、优雅、严谨、乐观', '촉감 있는, 우아한, 꼼꼼한, 낙관적인', '手触り、優雅、緻密、前向き', 'Táctil, elegante, exigente, optimista', 'Tactile, élégant, exigeant, optimiste', 'Осязаемость, элегантность, взыскательность, оптимизм'],
  },
  shanghai_penthouse: {
    name: ['The City Strategy Salon', '城市战略沙龙', '도시 전략 살롱', '都市戦略サロン', 'El salón de estrategia urbana', 'Le salon de stratégie urbaine', 'Салон городской стратегии'],
    description: [
      'Host a small cross-disciplinary workshop on a new urban mobility service, translating competing viewpoints into one pilot.',
      '围绕一项新的城市出行服务主持一场小型跨学科工作坊，把相互竞争的观点转化为一个试点方案。',
      '새로운 도시 이동 서비스를 주제로 소규모 융합 워크숍을 진행하고, 서로 다른 관점을 하나의 시범 사업으로 모으세요.',
      '新しい都市モビリティサービスについて小さな分野横断ワークショップを主催し、対立する意見をひとつの試験導入にまとめます。',
      'Organiza un pequeño taller interdisciplinario sobre un nuevo servicio de movilidad urbana y convierte puntos de vista enfrentados en un único piloto.',
      'Animez un petit atelier pluridisciplinaire sur un nouveau service de mobilité urbaine, en faisant converger des points de vue opposés vers un seul pilote.',
      'Проведите небольшой междисциплинарный семинар о новом сервисе городской мобильности и сведите противоположные точки зрения в один пилотный проект.',
    ],
    mood: ['Cosmopolitan, analytical, ambitious, composed', '国际化、善于分析、雄心勃勃、沉着', '국제적인, 분석적인, 야심 찬, 침착한', '国際的、分析的、野心的、落ち着いた', 'Cosmopolita, analítico, ambicioso, sereno', 'Cosmopolite, analytique, ambitieux, posé', 'Космополитизм, аналитичность, амбиции, собранность'],
  },
  mumbai_monsoon: {
    name: ['Monsoon Story Lab', '季风故事实验室', '몬순 스토리 랩', 'モンスーン・ストーリーラボ', 'Laboratorio de historias del monzón', 'Laboratoire d’histoires de la mousson', 'Лаборатория историй муссона'],
    description: [
      'Develop a short documentary with neighborhood contributors, adapting the production plan to rain, transport, and shared authorship.',
      '与社区参与者一起制作一部短纪录片，让制作计划适应降雨、交通和共同署名。',
      '동네 참여자들과 함께 짧은 다큐멘터리를 만들며, 비와 교통, 공동 저작에 맞춰 제작 계획을 조정하세요.',
      '地域の協力者と短編ドキュメンタリーを制作し、雨、交通、共同での作り手としての関わりに合わせて制作計画を調整します。',
      'Desarrolla un documental corto con colaboradores del barrio, adaptando el plan de producción a la lluvia, el transporte y la autoría compartida.',
      'Réalisez un court documentaire avec des contributeurs du quartier, en adaptant le plan de production à la pluie, aux transports et à une écriture partagée.',
      'Снимите короткий документальный фильм вместе с жителями района, подстраивая план съёмок под дожди, транспорт и общее авторство.',
    ],
    mood: ['Human, resourceful, vivid, respectful', '人文、机智、鲜活、尊重', '인간적인, 수완 있는, 생생한, 존중하는', '人間味、機転、鮮やか、敬意', 'Humano, resolutivo, vívido, respetuoso', 'Humain, débrouillard, vivant, respectueux', 'Человечность, находчивость, яркость, уважение'],
  },
  urban_studio: {
    name: ['The Product Sprint', '产品冲刺', '제품 스프린트', 'プロダクトスプリント', 'El sprint de producto', 'Le sprint produit', 'Продуктовый спринт'],
    description: [
      'Take a small business process from frustration to working prototype during a focused two-day automation sprint.',
      '在为期两天的专注自动化冲刺中，把一项令人头疼的小企业流程变成可运行的原型。',
      '이틀간의 집중 자동화 스프린트에서 골칫거리였던 작은 업무 프로세스를 작동하는 프로토타입으로 바꾸세요.',
      '集中した2日間の自動化スプリントで、悩みの種だった小さな業務プロセスを動くプロトタイプに変えます。',
      'Lleva un pequeño proceso de negocio de la frustración a un prototipo funcional durante un sprint de automatización de dos días.',
      'Faites passer un petit processus métier de la frustration à un prototype qui fonctionne, le temps d’un sprint d’automatisation de deux jours.',
      'За два дня сосредоточенного спринта по автоматизации превратите неудобный рабочий процесс небольшой компании в работающий прототип.',
    ],
    mood: ['Pragmatic, fast-moving, candid, constructive', '务实、快节奏、坦率、建设性', '실용적인, 빠른, 솔직한, 건설적인', '実践的、スピーディ、率直、建設的', 'Pragmático, ágil, franco, constructivo', 'Pragmatique, rapide, franc, constructif', 'Прагматизм, скорость, откровенность, конструктивность'],
  },
  rio_beach_studio: {
    name: ['Coastal Research Studio', '海岸研究工作室', '해안 연구 스튜디오', '沿岸リサーチスタジオ', 'Estudio de investigación costera', 'Studio de recherche côtière', 'Прибрежная исследовательская студия'],
    description: [
      'Design a public campaign around coastal water data with scientists, local athletes, and neighborhood organizers.',
      '与科学家、本地运动员和社区组织者一起，围绕海岸水质数据设计一场公众活动。',
      '과학자, 지역 운동선수, 동네 활동가와 함께 해안 수질 데이터를 중심으로 한 공공 캠페인을 기획하세요.',
      '科学者、地元のアスリート、地域の主催者とともに、沿岸の水質データを軸にした公共キャンペーンを設計します。',
      'Diseña una campaña pública en torno a los datos del agua costera con científicos, deportistas locales y organizadores del barrio.',
      'Concevez une campagne publique autour des données sur les eaux côtières avec des scientifiques, des sportifs locaux et des organisateurs du quartier.',
      'Разработайте общественную кампанию на основе данных о прибрежных водах вместе с учёными, местными спортсменами и активистами района.',
    ],
    mood: ['Open, energetic, evidence-led, community-minded', '开放、充满活力、以证据为本、心系社区', '열린, 활기찬, 근거 중심의, 공동체를 생각하는', 'オープン、エネルギッシュ、根拠重視、地域志向', 'Abierto, enérgico, basado en datos, comprometido con la comunidad', 'Ouvert, énergique, fondé sur les faits, tourné vers la communauté', 'Открытость, энергия, опора на данные, забота о сообществе'],
  },
  bollywood_set: {
    name: ['The Production Day', '拍摄日', '촬영일', '撮影の一日', 'El día de rodaje', 'Le jour de tournage', 'Съёмочный день'],
    description: [
      'Coordinate a complex musical sequence across performance, camera, wardrobe, practical effects, and a fixed shooting window.',
      '统筹一段复杂的歌舞场面，协调表演、摄影、服装、实景特效和固定的拍摄时段。',
      '공연, 카메라, 의상, 실물 특수 효과를 아우르며 정해진 촬영 시간 안에 복잡한 뮤지컬 장면을 조율하세요.',
      '演技、カメラ、衣装、実物の特殊効果をまとめ、決められた撮影時間内に複雑なミュージカルシーンを調整します。',
      'Coordina una compleja secuencia musical entre interpretación, cámara, vestuario, efectos prácticos y una ventana de rodaje fija.',
      'Coordonnez une séquence musicale complexe entre jeu, caméra, costumes, effets pratiques et un créneau de tournage fixe.',
      'Скоординируйте сложную музыкальную сцену: игру актёров, камеру, костюмы, практические эффекты и жёсткое окно съёмки.',
    ],
    mood: ['Collaborative, spectacular, disciplined, joyful', '协作、壮观、自律、欢快', '협력적인, 화려한, 절제된, 즐거운', '協働、壮観、規律正しい、喜びにあふれた', 'Colaborativo, espectacular, disciplinado, alegre', 'Collaboratif, spectaculaire, discipliné, joyeux', 'Сотрудничество, зрелищность, дисциплина, радость'],
  },
};

export const builtInScenarioIds = Object.freeze(Object.keys(scenarios));
export const roleplayScenarioMessages = Object.fromEntries(LOCALES.map((locale, index) => [locale, {
  roleplayScenarios: Object.fromEntries(Object.entries(scenarios).map(([id, rows]) => [id,
    Object.fromEntries(Object.entries(rows).map(([field, row]) => [field, row[index]]))])),
}]));
