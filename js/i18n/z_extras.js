// English defaults (and optional translations) for newly added keys across all 103+ supported locales.
(function () {
  const en = I18N.dict('en') || {};
  const extras = {
    de: { btn_back: 'ZUR\u00dcCK' },
    'de-CH': { btn_back: 'ZUR\u00dcCK' },
    es: { btn_back: 'VOLVER' },
    'es-419': { btn_back: 'VOLVER' },
    fr: { btn_back: 'RETOUR' },
    'fr-BE': { btn_back: 'RETOUR' },
    'fr-CA': { btn_back: 'RETOUR' },
    'fr-CH': { btn_back: 'RETOUR' },
    it: { btn_back: 'INDIETRO' },
    'pt-BR': { btn_back: 'VOLTAR' },
    'pt-PT': { btn_back: 'VOLTAR' },
    nl: { btn_back: 'TERUG' },
    'nl-BE': { btn_back: 'TERUG' },
    ja: { btn_back: '\u3082\u3069\u308b' },
    ko: { btn_back: '\ub4a4\ub85c' },
    'zh-CN': { btn_back: '\u8fd4\u56de' },
    'zh-TW': { btn_back: '\u8fd4\u56de' },
    'zh-HK': { btn_back: '\u8fd4\u56de' },
    'yue-HK': { btn_back: '\u8fd4\u56de' },
    ar: { btn_back: '\u0631\u062c\u0648\u0639' },
    ru: { btn_back: '\u041d\u0410\u0417\u0410\u0414' },
  };
  // Ending-screen Dev Note (title, body) — merged into the overrides above
  const endNote = {
    de: ['Entwickler-Notiz', 'Vielen Dank, dass du diese Demo gespielt hast! Mochi weiß das sehr zu schätzen! Klick gern oben auf den Remix-Button und mach sie zu deiner eigenen.'],
    es: ['Nota del desarrollador', '¡Muchísimas gracias por jugar esta demo! ¡Mochi te lo agradece! Siéntete libre de pulsar el botón de remix de arriba y hacerla tuya.'],
    fr: ['Note du dév', 'Merci beaucoup d’avoir joué à cette démo ! Mochi t’en est reconnaissant ! N’hésite pas à cliquer sur le bouton remix en haut pour te l’approprier.'],
    it: ['Nota dello sviluppatore', 'Grazie mille per aver giocato a questa demo! Mochi lo apprezza tanto! Sentiti libero di cliccare il pulsante remix in alto e renderla tua.'],
    'pt-BR': ['Nota do dev', 'Muito obrigado por jogar esta demo! O Mochi agradece! Fique à vontade para clicar no botão de remix lá em cima e deixá-la do seu jeito.'],
    'pt-PT': ['Nota do programador', 'Muito obrigado por jogares esta demo! O Mochi agradece! Está à vontade para clicar no botão de remix no topo e torná-la tua.'],
    nl: ['Notitie van de maker', 'Heel erg bedankt voor het spelen van deze demo! Mochi waardeert het enorm! Klik gerust op de remixknop bovenaan en maak hem je eigen.'],
    ja: ['開発者メモ', 'このデモを遊んでくれて本当にありがとう！モチもとっても喜んでいます！上のリミックスボタンを押して、自由にあなただけの作品にしてね。'],
    ko: ['개발자 노트', '이 데모를 플레이해 주셔서 정말 고마워요! 모찌도 정말 고마워해요! 위쪽의 리믹스 버튼을 눌러 마음껏 나만의 게임으로 만들어 보세요.'],
    'zh-CN': ['开发者留言', '非常感谢你游玩这个试玩版！麻薯也很感激你！欢迎点击上方的改编按钮，把它变成你自己的作品。'],
    'zh-TW': ['開發者留言', '非常感謝你遊玩這個試玩版！麻糬也很感激你！歡迎點擊上方的改編按鈕，把它變成你自己的作品。'],
    ar: ['ملاحظة المطوّر', 'شكرًا جزيلًا لتجربتك هذا العرض! موتشي يقدّر ذلك كثيرًا! لا تتردد في الضغط على زر إعادة المزج في الأعلى وجعله خاصًا بك.'],
    ru: ['Заметка разработчика', 'Огромное спасибо, что сыграли в это демо! Моти очень ценит это! Смело нажимайте кнопку ремикса вверху и превращайте его в своё.'],
  };
  const endAlias = { 'de-CH': 'de', 'es-419': 'es', 'fr-BE': 'fr', 'fr-CA': 'fr', 'fr-CH': 'fr', 'nl-BE': 'nl', 'zh-HK': 'zh-TW', 'yue-HK': 'zh-TW', 'ar-DZ': 'ar', 'ar-EG': 'ar' };
  for (const code of Object.keys(endNote).concat(Object.keys(endAlias))) {
    const [title, body] = endNote[endAlias[code] || code];
    extras[code] = Object.assign(extras[code] || {}, { end_note_title: title, end_note_body: body });
  }
  const patch = {};
  for (const code of I18N.supported) {
    const existing = I18N.dict(code) || {};
    const ov = extras[code] || {};
    const add = {};
    for (const k of Object.keys(en)) {
      if (typeof existing[k] !== 'string' || !existing[k].trim()) {
        add[k] = typeof ov[k] === 'string' ? ov[k] : en[k];
      }
    }
    if (Object.keys(add).length) patch[code] = add;
  }
  I18N.register(patch);
})();
