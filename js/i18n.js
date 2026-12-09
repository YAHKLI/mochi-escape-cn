// Localization core: locale detection, string lookup with fallback chains, RTL support.
// Locale dictionaries live in js/i18n/*.js and call I18N.register({ code: { key: 'text' } }).
// Override for testing with ?lang=<code> (e.g. ?lang=ar, ?lang=pt-BR, ?lang=yue-HK).
(function () {
  const SUPPORTED = ['af', 'am', 'ar', 'ar-DZ', 'ar-EG', 'as', 'az', 'be', 'bg', 'bn', 'bs', 'ca', 'cs', 'cy', 'da', 'de', 'de-CH', 'el',
    'en', 'en-AU', 'en-CA', 'en-GB', 'en-IN', 'es', 'es-419', 'et', 'eu', 'fa', 'fi', 'fil', 'fr', 'fr-BE', 'fr-CA', 'fr-CH', 'ga', 'gl',
    'gu', 'ha', 'hi', 'hr', 'hu', 'hy', 'id', 'ig', 'is', 'it', 'iw', 'ja', 'jv', 'ka', 'kk', 'km', 'kn', 'ko', 'ky', 'lo', 'lt', 'lv',
    'mk', 'ml', 'mn', 'mr', 'ms', 'my', 'ne', 'nl', 'nl-BE', 'nn', 'no', 'or', 'pa', 'pcm', 'pl', 'ps', 'pt-BR', 'pt-PT', 'ro', 'ru',
    'sd', 'si', 'sk', 'sl', 'so', 'sq', 'sr', 'sr-Latn', 'sv', 'sw', 'ta', 'te', 'th', 'tk', 'tr', 'uk', 'ur', 'uz', 'vi', 'yo',
    'yue-HK', 'zh-CN', 'zh-HK', 'zh-TW', 'zu'];
  const RTL = new Set(['ar', 'ar-DZ', 'ar-EG', 'fa', 'iw', 'ps', 'sd', 'ur']);
  const LOWER = {};
  SUPPORTED.forEach(c => { LOWER[c.toLowerCase()] = c; });
  // legacy / alternate codes -> supported code
  const ALIASES = {
    he: 'iw', in: 'id', jw: 'jv', tl: 'fil', nb: 'no', 'no-no': 'no', 'nb-no': 'no', 'nn-no': 'nn',
    zh: 'zh-CN', 'zh-hans': 'zh-CN', 'zh-sg': 'zh-CN', 'zh-my': 'zh-CN', 'zh-hant': 'zh-TW', 'zh-mo': 'zh-HK',
    'zh-hant-hk': 'zh-HK', 'zh-hant-mo': 'zh-HK', 'zh-hant-tw': 'zh-TW', 'zh-hans-cn': 'zh-CN', 'zh-yue': 'yue-HK',
    yue: 'yue-HK', 'yue-hant': 'yue-HK', 'yue-hant-hk': 'yue-HK', pt: 'pt-BR', 'sr-latn-rs': 'sr-Latn', 'sr-latn-ba': 'sr-Latn',
    'sr-latn-me': 'sr-Latn', 'sr-cyrl': 'sr', 'de-li': 'de-CH', 'fr-lu': 'fr', 'en-nz': 'en-AU', 'en-ie': 'en-GB',
  };
  // Spanish-speaking countries of the Americas (+ US) use Latin American Spanish
  const ES_419 = new Set(['419', 'mx', 'ar', 'bo', 'cl', 'co', 'cr', 'cu', 'do', 'ec', 'gt', 'hn', 'ni', 'pa', 'pe', 'pr', 'py', 'sv', 'us', 'uy', 've']);
  // dictionary fallback chain (missing keys fall through to the parent, then English)
  const PARENT = {
    'en-AU': 'en-GB', 'en-IN': 'en-GB', 'en-GB': 'en', 'en-CA': 'en', 'es-419': 'es', 'fr-BE': 'fr', 'fr-CA': 'fr', 'fr-CH': 'fr',
    'de-CH': 'de', 'nl-BE': 'nl', 'ar-DZ': 'ar', 'ar-EG': 'ar', 'pt-PT': 'pt-BR', 'zh-HK': 'zh-TW', 'yue-HK': 'zh-HK', 'nn': 'no',
  };

  function match(tag) {
    if (!tag || typeof tag !== 'string') return null;
    const t = tag.trim().replace(/_/g, '-').toLowerCase();
    if (!t) return null;
    if (LOWER[t]) return LOWER[t];
    if (ALIASES[t]) return ALIASES[t];
    const parts = t.split('-');
    const base = parts[0];
    // language + script (e.g. zh-Hant-TW, sr-Latn-RS)
    if (parts.length > 2 && LOWER[base + '-' + parts[1]]) return LOWER[base + '-' + parts[1]];
    if (parts.length > 2 && ALIASES[base + '-' + parts[1]]) return ALIASES[base + '-' + parts[1]];
    // language + region (skip script subtag if present)
    const region = parts.find((p, i) => i > 0 && (p.length === 2 || /^\d{3}$/.test(p)));
    if (region) {
      if (LOWER[base + '-' + region]) return LOWER[base + '-' + region];
      if (ALIASES[base + '-' + region]) return ALIASES[base + '-' + region];
      if (base === 'es' && ES_419.has(region)) return 'es-419';
      if (base === 'zh') return (region === 'tw') ? 'zh-TW' : (region === 'hk' || region === 'mo') ? 'zh-HK' : 'zh-CN';
      if (base === 'pt') return region === 'br' ? 'pt-BR' : 'pt-PT';
    }
    if (LOWER[base]) return LOWER[base];
    if (ALIASES[base]) return ALIASES[base];
    return null;
  }

  // Localized build: Simplified Chinese is the default for all players.
  // ?lang=<code> still overrides explicitly (e.g. ?lang=en, ?lang=zh-TW).
  function detect() {
    try {
      const q = new URLSearchParams(window.location.search).get('lang');
      const m = match(q);
      if (m) return m;
    } catch (e) { /* no URL access */ }
    return 'zh-CN';
  }

  const DICT = {};
  const locale = detect();
  const chain = [];
  for (let c = locale; c; c = PARENT[c]) chain.push(c);
  if (chain[chain.length - 1] !== 'en') chain.push('en');

  // Scripts that need contextual shaping / conjuncts, or are RTL: never split into single letters.
  const COMPLEX = /[\u0590-\u05FF\u0600-\u06FF\u0700-\u08FF\u0900-\u0DFF\u0E00-\u0EFF\u1000-\u109F\u1780-\u17FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
  const RTL_CHARS = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

  const I18N = {
    locale,
    rtl: RTL.has(locale),
    supported: SUPPORTED.slice(),
    match,
    register(map) {
      Object.keys(map).forEach(code => { DICT[code] = Object.assign(DICT[code] || {}, map[code]); });
    },
    has(code) { return !!DICT[code]; },
    dict(code) { return DICT[code]; },
    t(key, params) {
      let s;
      for (const c of chain) { const d = DICT[c]; if (d && typeof d[key] === 'string') { s = d[key]; break; } }
      if (s === undefined) s = key;
      if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (params[k] !== undefined ? I18N.num(params[k]) : m));
      return s;
    },
    num(v) { return String(v); },
    // Units for the chunky per-letter title, in left-to-right visual order.
    // Simple scripts split into grapheme clusters; complex/RTL scripts split into whole words.
    titleUnits(str) {
      if (COMPLEX.test(str)) {
        const words = str.split(/(\s+)/).filter(w => w.length).map(w => (/^\s+$/.test(w) ? ' ' : w));
        return RTL_CHARS.test(str) ? words.reverse() : words;
      }
      try {
        if (typeof Intl !== 'undefined' && Intl.Segmenter) return [...new Intl.Segmenter(locale, { granularity: 'grapheme' }).segment(str)].map(s => s.segment);
      } catch (e) { /* fall through */ }
      return [...str];
    },
    // shrink a text/container uniformly so it fits within maxW (and optional maxH)
    fit(obj, maxW, maxH) {
      if (!obj) return obj;
      const w = obj.width || 0, h = obj.height || 0;
      let s = 1;
      if (maxW && w > maxW) s = Math.min(s, maxW / w);
      if (maxH && h > maxH) s = Math.min(s, maxH / h);
      obj.setScale(s);
      return obj;
    },
  };
  window.I18N = I18N;
  window.t = I18N.t;

  // document metadata
  const applyDoc = () => {
    try {
      document.documentElement.lang = locale;
      document.documentElement.dir = I18N.rtl ? 'rtl' : 'ltr';
      document.title = I18N.t('doc_title');
    } catch (e) { /* ignore */ }
  };
  I18N.applyDoc = applyDoc;

  // RTL locales: every Phaser text renders right-to-left (correct bidi ordering of punctuation,
  // numbers and Latin key names). Phaser forces originX = 1 for RTL text, so restore the default
  // origin; scenes still set their own origins explicitly afterwards.
  if (I18N.rtl && window.Phaser && Phaser.GameObjects && Phaser.GameObjects.GameObjectFactory) {
    const F = Phaser.GameObjects.GameObjectFactory.prototype;
    const orig = F.text;
    F.text = function (x, y, text, style) {
      const st = Object.assign({}, style || {});
      if (st.rtl === undefined) st.rtl = true;
      const o = orig.call(this, x, y, text, st);
      if (st.rtl) o.setOrigin(0, 0);
      return o;
    };
  }
})();
