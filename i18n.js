/**
 * Color palettes — نظام اللغات (i18n) المشترك بين الصفحتين
 *
 * المبدأ:
 *  - العربية هي اللغة الأساسية: نصوصها مكتوبة في ملفات HTML/JS نفسها، ولا تحتاج ملفاً.
 *  - أي لغة أخرى تُجلب من ملف languages.json (إنجليزي حالياً).
 *  - إضافة لغة جديدة = إضافة كتلة جديدة في languages.json فقط، ويظهر زرّها في الـ footer تلقائياً.
 *  - أي مفتاح ناقص في لغة ما يعود تلقائياً إلى النص العربي (لا تنكسر الصفحة).
 *
 * ربط النصوص الثابتة في HTML:
 *  data-i18n="key"                  → يستبدل textContent
 *  data-i18n-html="key"             → يستبدل innerHTML (للنصوص التي فيها وسوم مثل <span dir="ltr">)
 *  data-i18n-attr="attr:key;a2:k2"  → يستبدل قيم خصائص (aria-label, placeholder, alt, content …)
 *
 * النصوص التي يولّدها JavaScript تمرّ عبر I18n.t(key, arabicFallback, params).
 */
(function (global) {
  'use strict';

  /* =====================================================
   * 1) الثوابت والمسجّل
   * ===================================================== */

  const LOG_PREFIX = '[Color palettes · i18n]';
  const LANGUAGES_URL = 'languages.json';
  const STORAGE_KEY = 'color-palettes:lang';
  const BASE_LANGUAGE = 'ar';
  const BASE_LANGUAGE_NAME = 'العربية';
  const DIRECTION_RTL = 'rtl';
  const DIRECTION_LTR = 'ltr';
  const LANGUAGE_CODE_PATTERN = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/i;
  const PLACEHOLDER_PATTERN = /\{(\w+)\}/g;
  const SWITCH_ID = 'lang-switch';
  const SWITCH_HOST_SELECTOR = '[data-lang-host]';
  const BINDING_SEPARATOR = ';';
  const BINDING_PAIR_SEPARATOR = ':';

  const log = Object.freeze({
    warn: (...args) => console.warn(LOG_PREFIX, ...args),
    error: (...args) => console.error(LOG_PREFIX, ...args),
  });

  /**
   * @typedef {{ title?: string, short_name?: string, description?: string,
   *             product_example?: string, colors?: string[] }} PaletteText
   * @typedef {{ code: string, name: string, dir: 'rtl'|'ltr', strings: Record<string, string>,
   *             palettes: Record<string, PaletteText>, libraryColors: Record<string, string> }} Language
   */

  /* =====================================================
   * 2) دوال نقية (قابلة للاختبار بـ Node)
   * ===================================================== */

  /**
   * هل للكائن الخاصية بنفسه (وليس موروثة)؟
   * @param {object} target
   * @param {string} key
   * @returns {boolean}
   */
  function hasOwn(target, key) {
    return Object.prototype.hasOwnProperty.call(target, key);
  }

  /**
   * يستبدل {name} داخل النص بقيم params، ويترك العنصر كما هو إن لم تتوفر قيمته.
   * @param {string} template
   * @param {Record<string, string|number>} [params]
   * @returns {string}
   * @example interpolate('Hello {name}', { name: 'Ziad' }); // 'Hello Ziad'
   */
  function interpolate(template, params) {
    const values = params || {};
    return String(template).replace(PLACEHOLDER_PATTERN, (match, name) => (hasOwn(values, name) ? String(values[name]) : match));
  }

  /**
   * يبقي القيم النصية فقط من كائن.
   * @param {unknown} value
   * @returns {Record<string, string>}
   */
  function pickStringMap(value) {
    const result = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
    Object.entries(value).forEach(([key, text]) => {
      if (typeof text === 'string') result[key] = text;
    });
    return result;
  }

  /**
   * ترجمة نظام لوني واحد: يقبل الحقول النصية الصحيحة فقط.
   * @param {unknown} raw
   * @returns {PaletteText}
   */
  function normalizePaletteText(raw) {
    const text = {};
    if (!raw || typeof raw !== 'object') return text;
    ['title', 'short_name', 'description', 'product_example'].forEach((field) => {
      if (typeof raw[field] === 'string' && raw[field].trim()) text[field] = raw[field].trim();
    });
    if (Array.isArray(raw.colors)) {
      text.colors = raw.colors.map((name) => (typeof name === 'string' ? name.trim() : ''));
    }
    return text;
  }

  /**
   * @param {unknown} value الكائن { paletteId: PaletteText }
   * @returns {Record<string, PaletteText>}
   */
  function pickPaletteTexts(value) {
    const result = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
    Object.entries(value).forEach(([id, raw]) => { result[id] = normalizePaletteText(raw); });
    return result;
  }

  /** @returns {Language} اللغة الأساسية (العربية) بلا نصوص: نصوصها في الصفحة نفسها. */
  function createBaseLanguage() {
    return { code: BASE_LANGUAGE, name: BASE_LANGUAGE_NAME, dir: DIRECTION_RTL, strings: {}, palettes: {}, libraryColors: {} };
  }

  /**
   * يحوّل محتوى languages.json إلى لغات صالحة، ويتخطى الخاطئ دون إيقاف الباقي.
   * العربية تُضاف دائماً (وتأتي أولاً) حتى لو غابت من الملف.
   * @param {unknown} data الكائن { languages: { en: {...}, ... } }
   * @returns {{ languages: Record<string, Language>, errors: Array<{ code: string, message: string }> }}
   * @throws {Error} إذا لم تكن البنية كائن languages
   */
  function normalizeLanguages(data) {
    const source = data && data.languages;
    if (!source || typeof source !== 'object' || Array.isArray(source)) {
      throw new Error('الملف لا يحوي الكائن languages');
    }

    const languages = { [BASE_LANGUAGE]: createBaseLanguage() };
    const errors = [];
    Object.entries(source).forEach(([code, raw]) => {
      const name = raw && typeof raw.name === 'string' ? raw.name.trim() : '';
      if (!LANGUAGE_CODE_PATTERN.test(code)) { errors.push({ code, message: 'رمز اللغة غير صالح' }); return; }
      if (!name) { errors.push({ code, message: 'اسم اللغة (name) مطلوب' }); return; }

      const isBase = code === BASE_LANGUAGE;
      const isValidDirection = raw.dir === DIRECTION_RTL || raw.dir === DIRECTION_LTR;
      languages[code] = {
        code,
        name,
        dir: isValidDirection ? raw.dir : (isBase ? DIRECTION_RTL : DIRECTION_LTR),
        strings: pickStringMap(raw.strings),
        palettes: pickPaletteTexts(raw.palettes),
        libraryColors: pickStringMap(raw.library_colors),
      };
    });
    return { languages, errors };
  }

  /**
   * اللغات كقائمة مرتّبة: الأساسية أولاً ثم بترتيب ظهورها في الملف.
   * @param {Record<string, Language>} languages
   * @returns {Language[]}
   */
  function listLanguages(languages) {
    return Object.values(languages);
  }

  /**
   * يختار لغة صالحة من قيمة محفوظة، وإلا العربية.
   * @param {unknown} savedCode
   * @param {Record<string, Language>} languages
   * @returns {string}
   */
  function resolveLanguage(savedCode, languages) {
    return typeof savedCode === 'string' && hasOwn(languages, savedCode) ? savedCode : BASE_LANGUAGE;
  }

  /**
   * ترجمة مفتاح؛ إن لم يوجد في اللغة يُستعمل النص الاحتياطي (العربي).
   * @param {Language|undefined} language
   * @param {string} key
   * @param {string} [fallback=key]
   * @param {Record<string, string|number>} [params]
   * @returns {string}
   */
  function translate(language, key, fallback, params) {
    const base = fallback === undefined ? key : fallback;
    const text = language && hasOwn(language.strings, key) ? language.strings[key] : base;
    return interpolate(text, params);
  }

  /**
   * يحلّل قيمة data-i18n-attr مثل "aria-label:nav.aria;placeholder:lib.search".
   * @param {string|null} value
   * @returns {Array<{ attribute: string, key: string }>}
   */
  function parseAttributeBindings(value) {
    if (!value) return [];
    return value.split(BINDING_SEPARATOR)
      .map((pair) => pair.split(BINDING_PAIR_SEPARATOR).map((part) => part.trim()))
      .filter(([attribute, key]) => attribute && key)
      .map(([attribute, key]) => ({ attribute, key }));
  }

  /* =====================================================
   * 3) الحالة والتخزين
   * ===================================================== */

  const state = {
    /** @type {Record<string, Language>} */ languages: { [BASE_LANGUAGE]: createBaseLanguage() },
    current: BASE_LANGUAGE,
    /** @type {Array<(code: string) => void>} */ listeners: [],
    /** @type {Promise<void>|null} */ readyPromise: null,
  };

  /** النصوص العربية الأصلية للعناصر، تُحفظ عند أول مرور لتُستعاد عند الرجوع للعربية. */
  const originalContent = new WeakMap();
  const originalAttributes = new WeakMap();

  /**
   * @param {string} key
   * @returns {string|null}
   */
  function readStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (storageError) {
      return null;
    }
  }

  /**
   * @param {string} key
   * @param {string} value
   */
  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (storageError) {
      /* التخزين غير متاح (وضع خاص مثلاً): اللغة لن تُحفظ لكن الموقع يعمل */
    }
  }

  /**
   * يضبط اتجاه الصفحة ولغتها فوراً من اللغة المحفوظة، قبل وصول languages.json،
   * حتى لا تقفز الصفحة من RTL إلى LTR. تُصحَّح القيم لاحقاً في applyLanguage.
   * اللغات غير الأساسية المحفوظة تُفترض LTR مؤقتاً.
   */
  function applyEarlyDirection() {
    const saved = readStorage(STORAGE_KEY);
    if (!saved || saved === BASE_LANGUAGE || !LANGUAGE_CODE_PATTERN.test(saved)) return;
    document.documentElement.lang = saved;
    document.documentElement.dir = DIRECTION_LTR;
  }

  /** @returns {Language} اللغة الحالية */
  function getCurrentLanguage() {
    return state.languages[state.current];
  }

  /* =====================================================
   * 4) تطبيق اللغة على الصفحة
   * ===================================================== */

  /**
   * يطبّق data-i18n و data-i18n-html. العربية تعيد النص الأصلي المحفوظ.
   * @param {ParentNode} root
   * @param {Language} language
   */
  function applyContentBindings(root, language) {
    const isBase = language.code === BASE_LANGUAGE;
    root.querySelectorAll('[data-i18n], [data-i18n-html]').forEach((element) => {
      const usesHtml = element.hasAttribute('data-i18n-html');
      const key = element.getAttribute(usesHtml ? 'data-i18n-html' : 'data-i18n');
      if (!originalContent.has(element)) originalContent.set(element, usesHtml ? element.innerHTML : element.textContent);

      const translated = !isBase && hasOwn(language.strings, key) ? language.strings[key] : originalContent.get(element);
      if (usesHtml) {
        if (element.innerHTML !== translated) element.innerHTML = translated;
      } else if (element.textContent !== translated) {
        element.textContent = translated;
      }
    });
  }

  /**
   * يطبّق data-i18n-attr على الخصائص (aria-label, placeholder, alt, content …).
   * @param {ParentNode} root
   * @param {Language} language
   */
  function applyAttributeBindings(root, language) {
    const isBase = language.code === BASE_LANGUAGE;
    root.querySelectorAll('[data-i18n-attr]').forEach((element) => {
      const saved = originalAttributes.get(element) || {};
      originalAttributes.set(element, saved);
      parseAttributeBindings(element.getAttribute('data-i18n-attr')).forEach(({ attribute, key }) => {
        if (!hasOwn(saved, attribute)) saved[attribute] = element.getAttribute(attribute) || '';
        const translated = !isBase && hasOwn(language.strings, key) ? language.strings[key] : saved[attribute];
        element.setAttribute(attribute, translated);
      });
    });
  }

  /** يحدّث حالة أزرار اللغات (aria-pressed). */
  function updateSwitcherState() {
    const container = document.getElementById(SWITCH_ID);
    if (!container) return;
    container.querySelectorAll('.lang-btn').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.lang === state.current));
    });
  }

  /** يبني أزرار اللغات من اللغات المحمّلة، ويخفي الحاوية إن لم تتوفر لغة ثانية. */
  function renderSwitcher() {
    const container = document.getElementById(SWITCH_ID);
    if (!container) return;
    const languages = listLanguages(state.languages);
    // يُخفى الغلاف كاملاً (العنوان + الأزرار) عند توفر لغة واحدة فقط
    const host = container.closest(SWITCH_HOST_SELECTOR) || container;
    host.hidden = languages.length < 2;
    container.replaceChildren(...languages.map((language) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'lang-btn';
      button.textContent = language.name;
      button.lang = language.code;
      button.dataset.lang = language.code;
      button.addEventListener('click', () => setLanguage(language.code));
      return button;
    }));
    updateSwitcherState();
  }

  /** يطبّق اللغة الحالية: اتجاه الصفحة ولغتها ثم كل النصوص الثابتة وأزرار اللغات. */
  function applyLanguage() {
    const language = getCurrentLanguage();
    document.documentElement.lang = language.code;
    document.documentElement.dir = language.dir;
    applyContentBindings(document, language);
    applyAttributeBindings(document, language);
    updateSwitcherState();
  }

  /* =====================================================
   * 5) الواجهة العامة
   * ===================================================== */

  /**
   * يبدّل اللغة، يحفظها، ثم يُعلم المشتركين (لإعادة رسم النصوص المولَّدة).
   * @param {string} code
   * @returns {boolean} هل تغيّرت اللغة فعلاً؟
   */
  function setLanguage(code) {
    if (!hasOwn(state.languages, code)) {
      log.warn('لغة غير متاحة:', code);
      return false;
    }
    if (code === state.current) return false;
    state.current = code;
    writeStorage(STORAGE_KEY, code);
    applyLanguage();
    state.listeners.forEach((listener) => {
      try {
        listener(code);
      } catch (listenerError) {
        log.error('فشل مستمع تغيير اللغة:', listenerError);
      }
    });
    return true;
  }

  /**
   * يجلب languages.json ويطبّق اللغة المحفوظة. فشل الجلب غير حرج: يبقى الموقع بالعربية.
   * @param {typeof fetch} fetchImpl
   * @returns {Promise<void>}
   */
  async function loadAndApply(fetchImpl) {
    try {
      const response = await fetchImpl(encodeURI(LANGUAGES_URL), { cache: 'no-cache' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const { languages, errors } = normalizeLanguages(await response.json());
      errors.forEach(({ code, message }) => log.warn(`تم تخطي اللغة ${code}: ${message}`));
      state.languages = languages;
    } catch (loadError) {
      log.error('تعذّر تحميل ملف اللغات، ستبقى الصفحة بالعربية:', loadError);
    }
    state.current = resolveLanguage(readStorage(STORAGE_KEY), state.languages);
    renderSwitcher();
    applyLanguage();
  }

  /**
   * يهيّئ النظام مرة واحدة (استدعاءات لاحقة تعيد نفس الوعد). يُنتظر قبل رسم المحتوى المولَّد.
   * @param {typeof fetch} [fetchImpl]
   * @returns {Promise<void>}
   */
  function init(fetchImpl = global.fetch) {
    if (!state.readyPromise) state.readyPromise = loadAndApply(fetchImpl);
    return state.readyPromise;
  }

  const api = {
    init,
    setLanguage,
    /** @returns {string} رمز اللغة الحالية */
    getLanguage: () => state.current,
    /** @returns {'rtl'|'ltr'} */
    getDirection: () => getCurrentLanguage().dir,
    /**
     * @param {string} key
     * @param {string} [fallback] النص العربي الاحتياطي
     * @param {Record<string, string|number>} [params]
     * @returns {string}
     */
    t: (key, fallback, params) => translate(getCurrentLanguage(), key, fallback, params),
    /**
     * ترجمة نظام لوني بمعرّفه (hex-hex-hex)، أو null للعربية أو عند غياب الترجمة.
     * @param {string} paletteId
     * @returns {PaletteText|null}
     */
    getPaletteText: (paletteId) => {
      const { palettes } = getCurrentLanguage();
      return hasOwn(palettes, paletteId) ? palettes[paletteId] : null;
    },
    /**
     * اسم لون المكتبة بالكود، أو null عند غياب الترجمة.
     * @param {string} hex مثل "#E4002B"
     * @returns {string|null}
     */
    getLibraryColorName: (hex) => {
      const { libraryColors } = getCurrentLanguage();
      const key = String(hex).toUpperCase();
      return hasOwn(libraryColors, key) ? libraryColors[key] : null;
    },
    /** @param {(code: string) => void} listener يُستدعى بعد كل تبديل لغة */
    onChange: (listener) => { state.listeners.push(listener); },
  };

  /* =====================================================
   * التشغيل / التصدير للاختبارات
   * ===================================================== */

  const testUtils = {
    interpolate, normalizeLanguages, listLanguages, resolveLanguage, translate,
    parseAttributeBindings, BASE_LANGUAGE,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = testUtils;            // Node (الاختبارات)
  } else {
    global.I18n = api;
    applyEarlyDirection();
  }
})(typeof window !== 'undefined' ? window : globalThis);
