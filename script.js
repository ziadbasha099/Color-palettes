/**
 * Color palettes — منطق التفاعل
 *
 * الهيكل:
 *  1) الثوابت والمسجّل (Logger)
 *  2) دوال الألوان النقية (قابلة للاختبار بـ Node)
 *  3) تحميل البيانات والتحقق منها (من color palettes.json)
 *  4) دوال العرض (DOM) والتحميل الكسول للصور
 *  5) المتحكّم الرئيسي
 *
 * إضافة نظام لوني جديد = إضافة عنصر في color palettes.json فقط، دون لمس هذا الملف.
 */
(function (global) {
  'use strict';

  /* =====================================================
   * 1) الثوابت والمسجّل
   * ===================================================== */

  const HEX_PATTERN = /^#([0-9a-f]{6})$/i;
  const SAFE_FILE_NAME_PATTERN = /^[^/\\]+$/;   // اسم ملف فقط، بلا مسارات
  const WHITE = '#FFFFFF';
  const INK = '#111827';
  const MIN_TEXT_CONTRAST = 4.5;          // WCAG AA للنص العادي
  const DARKEN_STEP = 0.06;               // خطوة التغميق عند تحسين القراءة
  const MAX_DARKEN_STEPS = 16;
  const REQUIRED_COLORS_COUNT = 3;
  const TOAST_DURATION_MS = 2200;
  const COPIED_FLASH_MS = 1400;
  const IMAGE_SWAP_MS = 220;
  const REVEAL_THRESHOLD = 0.12;
  const LAZY_ROOT_MARGIN = '240px 0px'; // يبدأ تحميل الصورة قبل ظهورها بقليل
  const STORAGE_KEY = 'color-palettes:active';
  const PALETTES_URL = 'color palettes.json';
  const IMAGES_DIR = 'images/';
  const PREVIEW_LABEL = 'معاينة';
  const PLACEHOLDER_LABEL = 'الصورة قريباً';
  const IMAGE_ERROR_LABEL = 'تعذّر تحميل الصورة';
  const LOG_PREFIX = '[Color palettes]';

  /** الأدوار الثلاثة بترتيب النسب (تُستخدم كقيم افتراضية إن غابت من JSON) */
  const ROLES = Object.freeze([
    { key: 'dominant', label: 'أساسي', percentage: 60 },
    { key: 'secondary', label: 'ثانوي', percentage: 30 },
    { key: 'accent', label: 'لافت', percentage: 10 },
  ]);

  /**
   * @typedef {{ role: string, percentage: number, name: string, hex: string }} PaletteColor
   * @typedef {{ id: string, title: string, shortName: string, description: string,
   *             product: string, image: string, imageAlt: string, colors: PaletteColor[] }} Palette
   *
   * ملاحظة: حقل image اسم ملف داخل مجلد images، وقيمته فارغة إن لم تتوفر الصورة بعد.
   */

  /** مسجّل بسيط بمستويات واضحة بدل استدعاء console مباشرة. */
  const log = Object.freeze({
    debug: (...args) => console.debug(LOG_PREFIX, ...args),
    info: (...args) => console.info(LOG_PREFIX, ...args),
    warn: (...args) => console.warn(LOG_PREFIX, ...args),
    error: (...args) => console.error(LOG_PREFIX, ...args),
  });

  /* =====================================================
   * 2) دوال الألوان النقية
   * ===================================================== */

  /**
   * يتحقق من كود HEX.
   * @param {unknown} value
   * @returns {boolean}
   */
  function isValidHex(value) {
    return typeof value === 'string' && HEX_PATTERN.test(value.trim());
  }

  /**
   * يحوّل كود HEX إلى مكوّنات RGB.
   * @param {string} hex مثل "#E4002B"
   * @returns {{ r: number, g: number, b: number }}
   * @throws {Error} إذا كان الكود غير صالح
   */
  function hexToRgb(hex) {
    if (!isValidHex(hex)) {
      throw new Error('كود HEX غير صالح: ' + String(hex));
    }
    const digits = hex.trim().slice(1);
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
    };
  }

  /**
   * يحوّل مكوّنات RGB إلى HEX بأحرف كبيرة.
   * @param {{ r: number, g: number, b: number }} rgb
   * @returns {string}
   */
  function rgbToHex({ r, g, b }) {
    return '#' + [r, g, b]
      .map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }

  /**
   * السطوع النسبي حسب WCAG 2.x.
   * @param {string} hex
   * @returns {number} قيمة بين 0 و1
   */
  function relativeLuminance(hex) {
    const { r, g, b } = hexToRgb(hex);
    const [lr, lg, lb] = [r, g, b].map((channel) => {
      const srgb = channel / 255;
      return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
  }

  /**
   * نسبة التباين بين لونين (1 إلى 21).
   * @param {string} hexA
   * @param {string} hexB
   * @returns {number}
   */
  function contrastRatio(hexA, hexB) {
    const [lighter, darker] = [relativeLuminance(hexA), relativeLuminance(hexB)].sort((a, b) => b - a);
    return (lighter + 0.05) / (darker + 0.05);
  }

  /**
   * يختار الأبيض أو الحبر الداكن، أيّهما أوضح فوق الخلفية.
   * @param {string} backgroundHex
   * @returns {string}
   */
  function pickReadableOn(backgroundHex) {
    return contrastRatio(backgroundHex, WHITE) >= contrastRatio(backgroundHex, INK) ? WHITE : INK;
  }

  /**
   * يمزج لونين بنسبة معيّنة.
   * @param {string} fromHex
   * @param {string} toHex
   * @param {number} amount من 0 (الأول) إلى 1 (الثاني)
   * @returns {string}
   */
  function mixColors(fromHex, toHex, amount) {
    const from = hexToRgb(fromHex);
    const to = hexToRgb(toHex);
    return rgbToHex({
      r: from.r + (to.r - from.r) * amount,
      g: from.g + (to.g - from.g) * amount,
      b: from.b + (to.b - from.b) * amount,
    });
  }

  /**
   * يغمّق اللون تدريجياً حتى يصبح نصاً مقروءاً فوق الخلفية.
   * @param {string} colorHex
   * @param {string} [backgroundHex=WHITE]
   * @param {number} [minRatio=MIN_TEXT_CONTRAST]
   * @returns {string}
   */
  function ensureReadableText(colorHex, backgroundHex = WHITE, minRatio = MIN_TEXT_CONTRAST) {
    let candidate = colorHex.toUpperCase();
    for (let step = 0; step < MAX_DARKEN_STEPS; step += 1) {
      if (contrastRatio(candidate, backgroundHex) >= minRatio) return candidate;
      candidate = mixColors(candidate, '#000000', DARKEN_STEP);
    }
    return candidate;
  }

  /**
   * يشتق كل متغيّرات CSS الخاصة بنظام لوني.
   * @param {Palette} palette
   * @returns {Record<string, string>}
   */
  function buildCssVariables(palette) {
    const [dominant, secondary, accent] = palette.colors.map((color) => color.hex);
    return {
      '--c-dominant': dominant,
      '--c-secondary': secondary,
      '--c-accent': accent,
      '--c-on-dominant': pickReadableOn(dominant),
      '--c-on-secondary': pickReadableOn(secondary),
      '--c-on-accent': pickReadableOn(accent),
      '--c-accent-text': ensureReadableText(accent),
    };
  }

  /**
   * نص متغيّرات CSS جاهز للنسخ.
   * @param {Palette} palette
   * @returns {string}
   */
  function buildCssSnippet(palette) {
    const [dominant, secondary, accent] = palette.colors;
    return [
      ':root {',
      `  --color-dominant: ${dominant.hex};   /* 60% ${dominant.name} */`,
      `  --color-secondary: ${secondary.hex}; /* 30% ${secondary.name} */`,
      `  --color-accent: ${accent.hex};    /* 10% ${accent.name} */`,
      '}',
    ].join('\n');
  }

  /**
   * يبني مسار صورة النظام، أو نصاً فارغاً إن لم تتوفر صورة.
   * يرمّز اسم الملف حتى تعمل الأسماء التي تحوي مسافات ("screen_1 White.jpg").
   * @param {Palette} palette
   * @returns {string}
   */
  function getImageUrl(palette) {
    return palette.image ? IMAGES_DIR + encodeURIComponent(palette.image) : '';
  }

  /**
   * تدرّج عمودي يحاكي النسب 60/30/10 (يُستخدم في العناصر البديلة للصور).
   * @param {Palette} palette
   * @returns {string}
   */
  function buildProportionGradient(palette) {
    const [dominant, secondary, accent] = palette.colors.map((color) => color.hex);
    const [dominantShare, secondaryShare] = ROLES;
    const secondaryStart = dominantShare.percentage;
    const accentStart = secondaryStart + secondaryShare.percentage;
    return `linear-gradient(to bottom, ${dominant} 0 ${secondaryStart}%, ` +
      `${secondary} ${secondaryStart}% ${accentStart}%, ${accent} ${accentStart}% 100%)`;
  }

  /* =====================================================
   * 3) تحميل البيانات والتحقق منها
   * ===================================================== */

  /**
   * يقصّ نصاً اختيارياً ويعيد قيمة افتراضية إن لم يكن نصاً.
   * @param {unknown} value
   * @param {string} [fallback='']
   * @returns {string}
   */
  function cleanText(value, fallback = '') {
    return typeof value === 'string' && value.trim() ? value.trim() : fallback;
  }

  /**
   * يتحقق من اسم ملف الصورة: اسم فقط بلا مسارات (حماية من ../ وما شابه).
   * @param {unknown} value
   * @returns {string} الاسم أو نص فارغ إن كان غير صالح
   */
  function sanitizeImageName(value) {
    const name = cleanText(value);
    if (!name) return '';
    if (!SAFE_FILE_NAME_PATTERN.test(name) || name === '.' || name === '..') {
      log.warn('اسم صورة غير مسموح (يجب أن يكون اسم ملف فقط):', name);
      return '';
    }
    return name;
  }

  /**
   * يحوّل لوناً خاماً من JSON إلى PaletteColor، مع قيم افتراضية للدور والنسبة.
   * @param {Record<string, unknown>} rawColor
   * @param {number} position 0 أساسي، 1 ثانوي، 2 لافت
   * @returns {PaletteColor}
   * @throws {Error} إذا كان كود HEX غير صالح
   */
  function normalizeColor(rawColor, position) {
    const role = ROLES[position];
    if (!rawColor || !isValidHex(rawColor.hex)) {
      throw new Error(`اللون رقم ${position + 1}: كود HEX غير صالح (${String(rawColor && rawColor.hex)})`);
    }
    const hex = rawColor.hex.trim().toUpperCase();
    const percentage = Number.isFinite(rawColor.percentage) && rawColor.percentage > 0
      ? rawColor.percentage
      : role.percentage;
    return {
      role: cleanText(rawColor.role, role.label),
      percentage,
      name: cleanText(rawColor.name, hex),
      hex,
    };
  }

  /**
   * معرّف ثابت مشتق من ألوان النظام، حتى لا يتغيّر عند إعادة ترتيب القائمة.
   * @param {PaletteColor[]} colors
   * @returns {string}
   */
  function deriveId(colors) {
    return colors.map((color) => color.hex.slice(1).toLowerCase()).join('-');
  }

  /**
   * يحوّل عنصراً خاماً من JSON إلى Palette كاملة الحقول.
   * @param {Record<string, unknown>} raw
   * @returns {Palette}
   * @throws {Error} إذا كانت البيانات الأساسية ناقصة أو غير صالحة
   */
  function normalizePalette(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('عنصر النظام ليس كائناً');
    const title = cleanText(raw.title);
    if (!title) throw new Error('الحقل title مطلوب');
    if (!Array.isArray(raw.colors) || raw.colors.length < REQUIRED_COLORS_COUNT) {
      throw new Error(`الحقل colors يجب أن يحوي ${REQUIRED_COLORS_COUNT} ألوان على الأقل`);
    }

    const colors = raw.colors.slice(0, REQUIRED_COLORS_COUNT).map(normalizeColor);
    const [dominant, secondary, accent] = colors;
    const product = cleanText(raw.product_example);

    return {
      id: cleanText(raw.id, deriveId(colors)),
      title,
      shortName: cleanText(raw.short_name, colors.map((color) => color.name).join(' • ')),
      description: cleanText(
        raw.description,
        `${dominant.name} كلون أساسي، و${secondary.name} كلون ثانوي، مع ${accent.name} كلون لافت.`,
      ),
      product: product || 'نموذج تطبيقي',
      image: sanitizeImageName(raw.image),
      imageAlt: `نموذج ${product || 'تطبيقي'} بنظام ${title}`,
      colors,
    };
  }

  /**
   * يحوّل محتوى JSON الكامل إلى قائمة أنظمة صالحة، ويتخطى الأنظمة الخاطئة دون إيقاف الباقي.
   * @param {unknown} data الكائن { color_palettes: [...] } أو مصفوفة مباشرة
   * @returns {{ palettes: Palette[], errors: Array<{ index: number, message: string }> }}
   * @throws {Error} إذا لم تكن البنية قائمة أنظمة
   */
  function normalizePalettes(data) {
    const list = Array.isArray(data) ? data : data && data.color_palettes;
    if (!Array.isArray(list)) throw new Error('الملف لا يحوي القائمة color_palettes');

    const palettes = [];
    const errors = [];
    const usedIds = new Set();

    list.forEach((raw, index) => {
      try {
        const palette = normalizePalette(raw);
        if (usedIds.has(palette.id)) palette.id = `${palette.id}-${index}`;
        usedIds.add(palette.id);
        palettes.push(palette);
      } catch (error) {
        errors.push({ index, message: error.message });
      }
    });
    return { palettes, errors };
  }

  /**
   * يجلب ملف الأنظمة ويتحقق منه. يُمرَّر fetch كوسيط ليسهل اختباره (Dependency Injection).
   * @param {string} [url=PALETTES_URL]
   * @param {typeof fetch} [fetchImpl]
   * @returns {Promise<{ palettes: Palette[], errors: Array<{ index: number, message: string }> }>}
   * @throws {Error} عند فشل الشبكة أو الاستجابة أو التحليل
   */
  async function fetchPalettes(url = PALETTES_URL, fetchImpl = global.fetch) {
    const response = await fetchImpl(encodeURI(url), { cache: 'no-cache' });
    if (!response.ok) throw new Error(`تعذّر تحميل ${url} (HTTP ${response.status})`);
    const result = normalizePalettes(await response.json());
    if (result.palettes.length === 0) throw new Error('لا توجد أنظمة صالحة في الملف');
    return result;
  }

  /* =====================================================
   * 4) دوال DOM والتحميل الكسول
   * ===================================================== */

  /**
   * إنشاء عنصر بسرعة.
   * @param {string} tag
   * @param {Record<string, string>} [attrs]
   * @param {string} [text]
   * @returns {HTMLElement}
   */
  function createElement(tag, attrs = {}, text = '') {
    const element = document.createElement(tag);
    Object.entries(attrs).forEach(([name, value]) => element.setAttribute(name, value));
    if (text) element.textContent = text;
    return element;
  }

  /**
   * أيقونة SVG من المجموعة المعرّفة في الصفحة.
   * @param {string} symbolId
   * @returns {SVGElement}
   */
  function createIcon(symbolId) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#' + symbolId);
    svg.appendChild(use);
    return svg;
  }

  /**
   * ثلاث نقاط صغيرة تمثّل ألوان النظام.
   * @param {Palette} palette
   * @returns {HTMLElement}
   */
  function createDots(palette) {
    const wrapper = createElement('span', { class: 'dots', 'aria-hidden': 'true' });
    palette.colors.forEach((color) => {
      const dot = createElement('i');
      dot.style.backgroundColor = color.hex;
      wrapper.appendChild(dot);
    });
    return wrapper;
  }

  /**
   * شريط نسب مصغّر (للبطاقات).
   * @param {Palette} palette
   * @returns {HTMLElement}
   */
  function createMiniBar(palette) {
    const bar = createElement('div', { class: 'mini-bar', 'aria-hidden': 'true' });
    palette.colors.forEach((color) => {
      const segment = createElement('div');
      segment.style.flexBasis = color.percentage + '%';
      segment.style.backgroundColor = color.hex;
      bar.appendChild(segment);
    });
    return bar;
  }

  /**
   * عنصر بديل يظهر مكان الصورة الفارغة أو المعطوبة، بألوان النظام نفسه.
   * @param {Palette} palette
   * @param {string} [label=PLACEHOLDER_LABEL]
   * @returns {HTMLElement}
   */
  function createPlaceholder(palette, label = PLACEHOLDER_LABEL) {
    const placeholder = createElement('span', { class: 'image-placeholder', role: 'img', 'aria-label': label });
    placeholder.style.background = buildProportionGradient(palette);
    placeholder.style.color = pickReadableOn(palette.colors[0].hex);
    placeholder.appendChild(createElement('span', { class: 'image-placeholder-label' }, label));
    return placeholder;
  }

  /**
   * يحمّل الصورة فعلياً من data-src (إن وُجد).
   * @param {HTMLImageElement} image
   */
  function loadImageNow(image) {
    const source = image.dataset.src;
    if (!source) return;
    image.src = source;
    delete image.dataset.src;
  }

  /**
   * مراقب التحميل الكسول: لا تُطلب الصورة من الشبكة إلا عند اقترابها من الشاشة.
   * يعود للتحميل الفوري في المتصفحات التي لا تدعم IntersectionObserver.
   * @returns {{ watch: (image: HTMLImageElement) => void }}
   */
  function createLazyImageLoader() {
    if (!('IntersectionObserver' in window)) return { watch: loadImageNow };
    const observer = new IntersectionObserver((entries, activeObserver) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        loadImageNow(entry.target);
        activeObserver.unobserve(entry.target);
      });
    }, { rootMargin: LAZY_ROOT_MARGIN });
    return { watch: (image) => observer.observe(image) };
  }

  /**
   * ينشئ طبقة المعاينة بكامل الشاشة ويضيفها إلى الصفحة (مخفيّة افتراضياً).
   * @returns {{ root: HTMLElement, image: HTMLImageElement, closeButton: HTMLButtonElement }}
   */
  function createLightbox() {
    const root = createElement('div', {
      class: 'lightbox', id: 'lightbox', role: 'dialog',
      'aria-modal': 'true', 'aria-label': 'معاينة الصورة', hidden: '',
    });
    const closeButton = createElement('button', {
      type: 'button', class: 'lightbox-close', 'aria-label': 'إغلاق المعاينة',
    });
    closeButton.appendChild(createIcon('i-close'));
    const image = createElement('img', { class: 'lightbox-image', alt: '' });
    root.append(closeButton, image);
    document.body.appendChild(root);
    return { root, image, closeButton };
  }

  /* =====================================================
   * 5) المتحكّم الرئيسي
   * ===================================================== */

  /** التطبيق: يحتفظ بالحالة ويربط الأحداث. */
  function createApp() {
    const dom = {
      root: document.documentElement,
      tablist: document.getElementById('palette-tablist'),
      panel: document.getElementById('showcase-panel'),
      grid: document.getElementById('palette-grid'),
      gridTitle: document.getElementById('palette-grid-title'),
      swatches: document.getElementById('swatches'),
      ratioBar: document.getElementById('ratio-bar'),
      ruleStack: document.getElementById('rule-stack'),
      image: document.getElementById('showcase-image'),
      product: document.getElementById('showcase-product'),
      title: document.getElementById('showcase-title'),
      description: document.getElementById('showcase-description'),
      toast: document.getElementById('toast'),
      toastText: document.getElementById('toast-text'),
      copyCssButton: document.getElementById('copy-css-btn'),
      copyAllButton: document.getElementById('copy-all-btn'),
      miniButton: document.getElementById('mini-ui-btn'),
      navToggle: document.getElementById('nav-toggle'),
      nav: document.getElementById('main-nav'),
      lightbox: createLightbox(),
    };

    const lazyLoader = createLazyImageLoader();
    const state = {
      /** @type {Palette[]} */ palettes: [],
      activeIndex: 0,
      toastTimer: 0,
      swapTimer: 0,
    };

    /** @returns {Palette|undefined} النظام النشط حالياً */
    function getActivePalette() {
      return state.palettes[state.activeIndex];
    }

    /* ---------- النسخ والإشعارات ---------- */

    /**
     * يعرض إشعاراً مؤقتاً.
     * @param {string} message
     * @param {boolean} [isError=false]
     * @param {string} [hex] كود يُعرض بخط ثابت داخل الرسالة
     */
    function showToast(message, isError = false, hex = '') {
      dom.toastText.textContent = '';
      dom.toastText.append(message + ' ');
      if (hex) dom.toastText.appendChild(createElement('span', { class: 'hex' }, hex));
      dom.toast.classList.toggle('is-error', isError);
      dom.toast.hidden = false;
      window.clearTimeout(state.toastTimer);
      state.toastTimer = window.setTimeout(() => { dom.toast.hidden = true; }, TOAST_DURATION_MS);
    }

    /**
     * ينسخ نصاً إلى الحافظة، مع بديل للمتصفحات القديمة.
     * @param {string} text
     * @returns {Promise<boolean>} نجاح العملية
     */
    async function writeToClipboard(text) {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          return true;
        }
        throw new Error('Clipboard API غير متاحة');
      } catch (primaryError) {
        log.warn('تعذّر النسخ عبر Clipboard API، سيتم استخدام الطريقة البديلة:', primaryError);
        return legacyCopy(text);
      }
    }

    /**
     * طريقة النسخ البديلة عبر عنصر نصي مؤقت.
     * @param {string} text
     * @returns {boolean}
     */
    function legacyCopy(text) {
      const area = createElement('textarea', { readonly: '', 'aria-hidden': 'true' });
      area.value = text;
      area.style.cssText = 'position:fixed;top:-100px;opacity:0';
      document.body.appendChild(area);
      area.select();
      try {
        return document.execCommand('copy');
      } catch (legacyError) {
        log.error('فشل النسخ البديل:', legacyError);
        return false;
      } finally {
        area.remove();
      }
    }

    /**
     * ينسخ ويُظهر النتيجة للمستخدم.
     * @param {string} text
     * @param {string} successMessage
     * @param {string} [displayHex]
     * @param {HTMLElement|null} [flashTarget] عنصر يُوسَم مؤقتاً بـ is-copied
     */
    async function copyWithFeedback(text, successMessage, displayHex = '', flashTarget = null) {
      const copied = await writeToClipboard(text);
      if (!copied) {
        showToast('تعذّر النسخ، انسخ الكود يدوياً', true);
        return;
      }
      showToast(successMessage, false, displayHex);
      if (flashTarget) {
        flashTarget.classList.add('is-copied');
        window.setTimeout(() => flashTarget.classList.remove('is-copied'), COPIED_FLASH_MS);
      }
    }

    /* ---------- التصيير ---------- */

    /** يرسم تبويبات الأنظمة. */
    function renderTabs() {
      dom.tablist.replaceChildren();
      state.palettes.forEach((palette, index) => {
        const isSelected = index === state.activeIndex;
        const tab = createElement('button', {
          type: 'button', role: 'tab', id: 'tab-' + palette.id,
          'aria-selected': String(isSelected), 'aria-controls': 'showcase-panel',
          tabindex: isSelected ? '0' : '-1',
          class: 'tab',
        });
        tab.append(createDots(palette), palette.shortName);
        tab.addEventListener('click', () => selectPalette(index));
        tab.addEventListener('keydown', (event) => handleTabKeys(event, index));
        dom.tablist.appendChild(tab);
      });
    }

    /**
     * تنقّل بالأسهم بين التبويبات (مع مراعاة RTL).
     * @param {KeyboardEvent} event
     * @param {number} index
     */
    function handleTabKeys(event, index) {
      const total = state.palettes.length;
      const moves = {
        ArrowRight: index - 1, ArrowLeft: index + 1,
        Home: 0, End: total - 1,
      };
      if (!(event.key in moves)) return;
      event.preventDefault();
      const target = (moves[event.key] + total) % total;
      selectPalette(target);
      dom.tablist.children[target].focus();
    }

    /**
     * يرسم كتل بطاقة المعادلة (الهبوط).
     * @param {Palette} palette
     */
    function renderRuleStack(palette) {
      dom.ruleStack.replaceChildren();
      ROLES.forEach((role, index) => {
        const color = palette.colors[index];
        const block = createElement('button', {
          type: 'button', class: 'rule-block rule-block--' + role.key,
          'aria-label': `نسخ ${color.name} ${color.hex}`,
        });
        const label = createElement('span', { class: 'rule-block-label' }, `${role.percentage}% ${role.label}`);
        label.appendChild(createElement('small', {}, color.name));
        block.append(label, createElement('span', { class: 'rule-block-hex' }, color.hex));
        block.addEventListener('click', () => copyWithFeedback(color.hex, 'تم نسخ الكود:', color.hex));
        dom.ruleStack.appendChild(block);
      });
    }

    /**
     * يرسم شريط النسب.
     * @param {Palette} palette
     */
    function renderRatioBar(palette) {
      dom.ratioBar.replaceChildren();
      const variables = buildCssVariables(palette);
      palette.colors.forEach((color, index) => {
        const segment = createElement('button', {
          type: 'button', class: 'ratio-seg',
          'aria-label': `${color.percentage}% ${color.name} — نسخ ${color.hex}`,
          title: color.hex,
        });
        segment.style.flexBasis = color.percentage + '%';
        segment.style.backgroundColor = color.hex;
        segment.style.color = variables['--c-on-' + ROLES[index].key];
        segment.textContent = color.percentage + '%';
        segment.addEventListener('click', () => copyWithFeedback(color.hex, 'تم نسخ الكود:', color.hex));
        dom.ratioBar.appendChild(segment);
      });
    }

    /**
     * يرسم بطاقات الألوان الثلاث.
     * @param {Palette} palette
     */
    function renderSwatches(palette) {
      dom.swatches.replaceChildren();
      const variables = buildCssVariables(palette);
      palette.colors.forEach((color, index) => {
        const role = ROLES[index];
        const button = createElement('button', {
          type: 'button', class: 'swatch', 'aria-label': `نسخ ${color.name} ${color.hex}`,
        });

        const preview = createElement('span', { class: 'swatch-color' });
        preview.style.backgroundColor = color.hex;
        preview.style.color = variables['--c-on-' + role.key];
        preview.append(createElement('span', { dir: 'ltr' }, color.hex), createIcon('i-copy'));

        const meta = createElement('span', { class: 'swatch-meta' });
        meta.append(
          createElement('span', { class: 'swatch-role' }, `${color.percentage}% ${color.role}`),
          createElement('span', { class: 'swatch-name' }, color.name),
          createElement('span', { class: 'swatch-hex' }, color.hex),
        );
        button.append(preview, meta);
        button.addEventListener('click', () => copyWithFeedback(color.hex, 'تم نسخ الكود:', color.hex, button));
        dom.swatches.appendChild(button);
      });
    }

    /**
     * صورة مصغّرة كسولة لبطاقة النظام: لا تُحمَّل إلا عند اقترابها من الشاشة.
     * تعرض عنصراً بديلاً إن كانت الصورة فارغة أو فشل تحميلها.
     * @param {Palette} palette
     * @returns {HTMLElement}
     */
    function createThumbnail(palette) {
      const thumb = createElement('span', { class: 'palette-thumb' });
      const url = getImageUrl(palette);
      if (!url) {
        thumb.appendChild(createPlaceholder(palette));
        return thumb;
      }
      const image = createElement('img', {
        alt: palette.imageAlt, decoding: 'async', width: '992', height: '1071',
      });
      image.dataset.src = url;
      image.addEventListener('error', () => {
        log.warn('تعذّر تحميل الصورة المصغّرة:', url);
        image.replaceWith(createPlaceholder(palette, IMAGE_ERROR_LABEL));
      });
      thumb.appendChild(image);
      lazyLoader.watch(image);
      return thumb;
    }

    /** يبني شبكة الأنظمة مرة واحدة (حتى لا تُعاد طلبات الصور عند كل اختيار). */
    function buildGrid() {
      dom.grid.replaceChildren();
      dom.gridTitle.textContent = `جميع الأنظمة اللونية (${state.palettes.length})`;
      state.palettes.forEach((palette, index) => {
        const card = createElement('button', { type: 'button', class: 'palette-card', 'aria-pressed': 'false' });
        const head = createElement('span', { class: 'palette-card-head' });
        head.appendChild(createElement('h4', {}, palette.shortName));

        const foot = createElement('span', { class: 'palette-card-foot' });
        foot.append(
          createElement('span', {}, 'معاينة النظام'),
          createElement('span', { class: 'mono' }, palette.colors.map((color) => color.hex).join(' ')),
        );
        card.append(createThumbnail(palette), head, createMiniBar(palette), foot);
        card.addEventListener('click', () => {
          selectPalette(index);
          dom.tablist.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        dom.grid.appendChild(card);
      });
    }

    /** يحدّث بطاقة النظام النشط في الشبكة دون إعادة بنائها. */
    function updateGridActiveState() {
      Array.from(dom.grid.children).forEach((card, index) => {
        const isActive = index === state.activeIndex;
        card.setAttribute('aria-pressed', String(isActive));
        card.querySelector('.palette-active-tag')?.remove();
        if (isActive) {
          card.querySelector('.palette-card-head').appendChild(
            createElement('span', { class: 'palette-active-tag' }, 'نشط'),
          );
        }
      });
    }

    /* ---------- صورة العرض الرئيسية ---------- */

    /** يزيل العنصر البديل ويُظهر الصورة الحقيقية. */
    function clearShowcasePlaceholder() {
      dom.image.parentElement.querySelector('.image-placeholder')?.remove();
      dom.image.hidden = false;
    }

    /**
     * يعرض العنصر البديل بدل صورة العرض.
     * @param {Palette} palette
     * @param {string} label
     */
    function showShowcasePlaceholder(palette, label) {
      clearShowcasePlaceholder();
      dom.image.hidden = true;
      dom.image.after(createPlaceholder(palette, label));
    }

    /**
     * يبدّل صورة المنتج بانتقال لطيف (أو يعرض العنصر البديل إن لم تتوفر صورة).
     * @param {Palette} palette
     */
    function swapImage(palette) {
      window.clearTimeout(state.swapTimer);
      dom.image.alt = palette.imageAlt;
      const nextSrc = getImageUrl(palette);
      if (!nextSrc) {
        showShowcasePlaceholder(palette, PLACEHOLDER_LABEL);
        return;
      }
      clearShowcasePlaceholder();
      if (dom.image.getAttribute('src') === nextSrc) {
        dom.image.classList.remove('is-swapping');
        return;
      }
      dom.image.classList.add('is-swapping');
      state.swapTimer = window.setTimeout(() => {
        dom.image.src = nextSrc;
        dom.image.classList.remove('is-swapping');
      }, IMAGE_SWAP_MS);
    }

    /** يعرض عنصراً بديلاً إذا فشل تحميل صورة العرض. */
    function handleShowcaseImageError() {
      const palette = getActivePalette();
      if (!palette || !dom.image.getAttribute('src')) return;
      log.warn('تعذّر تحميل صورة العرض:', dom.image.src);
      showShowcasePlaceholder(palette, IMAGE_ERROR_LABEL);
    }

    /**
     * زر المعاينة يعمل فقط عند وجود صورة.
     * @param {Palette} palette
     */
    function updatePreviewAvailability(palette) {
      const hasImage = Boolean(palette.image);
      dom.miniButton.disabled = !hasImage;
      dom.miniButton.title = hasImage ? '' : PLACEHOLDER_LABEL;
    }

    /* ---------- التحديد ---------- */

    /**
     * يحفظ آخر اختيار (اختياري: يتجاهل غياب التخزين).
     * @param {string} id
     */
    function persist(id) {
      try { window.localStorage.setItem(STORAGE_KEY, id); } catch (storageError) { log.debug('التخزين غير متاح', storageError); }
    }

    /** يقرأ آخر نظام محفوظ. @returns {number} */
    function restoreIndex() {
      try {
        const savedId = window.localStorage.getItem(STORAGE_KEY);
        const index = state.palettes.findIndex((palette) => palette.id === savedId);
        return index >= 0 ? index : 0;
      } catch (storageError) {
        log.debug('التخزين غير متاح', storageError);
        return 0;
      }
    }

    /**
     * يطبّق نظاماً لونياً على كامل الموقع.
     * @param {number} index
     */
    function selectPalette(index) {
      const palette = state.palettes[index];
      if (!palette) {
        log.error('نظام لوني غير موجود، الفهرس:', index);
        return;
      }
      state.activeIndex = index;

      Object.entries(buildCssVariables(palette)).forEach(([name, value]) => dom.root.style.setProperty(name, value));
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#F7F8FA');

      dom.title.textContent = palette.title;
      dom.description.textContent = palette.description;
      dom.product.textContent = 'المنتج: ' + palette.product;
      dom.panel.setAttribute('aria-labelledby', 'tab-' + palette.id);

      swapImage(palette);
      updatePreviewAvailability(palette);
      renderTabs();
      renderRuleStack(palette);
      renderRatioBar(palette);
      renderSwatches(palette);
      updateGridActiveState();
      persist(palette.id);
    }

    /* ---------- المعاينة بكامل الشاشة ---------- */

    /** يفتح صورة النظام الحالي بكامل الشاشة (إن وُجدت). */
    function openPreview() {
      const palette = getActivePalette();
      const url = palette && getImageUrl(palette);
      if (!url) return;
      dom.lightbox.image.src = url;
      dom.lightbox.image.alt = palette.imageAlt;
      dom.lightbox.root.hidden = false;
      document.body.classList.add('is-lightbox-open');
      dom.lightbox.closeButton.focus();
    }

    /** يغلق المعاينة ويعيد التركيز إلى زر المعاينة. */
    function closePreview() {
      dom.lightbox.root.hidden = true;
      document.body.classList.remove('is-lightbox-open');
      dom.miniButton.focus();
    }

    /** يربط أحداث المعاينة: الفتح، والإغلاق بالزر أو بالنقر على الخلفية أو بمفتاح Esc. */
    function bindPreview() {
      dom.miniButton.textContent = PREVIEW_LABEL;
      dom.miniButton.addEventListener('click', openPreview);
      dom.lightbox.closeButton.addEventListener('click', closePreview);
      dom.lightbox.root.addEventListener('click', (event) => {
        if (event.target === dom.lightbox.root) closePreview();
      });
      dom.lightbox.image.addEventListener('error', () => {
        log.error('تعذّر تحميل الصورة:', dom.lightbox.image.src);
        closePreview();
        showToast('تعذّر تحميل الصورة، تحقق من اسمها في مجلد images', true);
      });
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !dom.lightbox.root.hidden) closePreview();
      });
    }

    /* ---------- الأحداث ---------- */

    /** أزرار نسخ المتغيّرات والأكواد الثلاثة. */
    function bindCopyButtons() {
      dom.copyCssButton.addEventListener('click', () => {
        const palette = getActivePalette();
        if (palette) copyWithFeedback(buildCssSnippet(palette), 'تم نسخ متغيّرات CSS');
      });
      dom.copyAllButton.addEventListener('click', () => {
        const palette = getActivePalette();
        if (!palette) return;
        const codes = palette.colors.map((color) => color.hex).join(', ');
        copyWithFeedback(codes, 'تم نسخ الأكواد:', codes);
      });
    }

    /** قائمة الجوال. */
    function bindNavigation() {
      const setOpen = (isOpen) => {
        dom.nav.classList.toggle('is-open', isOpen);
        dom.navToggle.setAttribute('aria-expanded', String(isOpen));
        dom.navToggle.setAttribute('aria-label', isOpen ? 'إغلاق القائمة' : 'فتح القائمة');
        dom.navToggle.replaceChildren(createIcon(isOpen ? 'i-close' : 'i-menu'));
      };
      dom.navToggle.addEventListener('click', () => setOpen(!dom.nav.classList.contains('is-open')));
      dom.nav.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => setOpen(false)));
      document.addEventListener('keydown', (event) => { if (event.key === 'Escape') setOpen(false); });
    }

    /** تمييز رابط القسم الحالي + ظهور تدريجي. */
    function bindScrollEffects() {
      if (!('IntersectionObserver' in window)) return;

      const links = new Map([...dom.nav.querySelectorAll('a')].map((link) => [link.getAttribute('href').slice(1), link]));
      const sectionObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          links.forEach((link) => link.classList.remove('is-active'));
          links.get(entry.target.id)?.classList.add('is-active');
        });
      }, { rootMargin: '-45% 0px -50% 0px' });
      links.forEach((_, id) => { const section = document.getElementById(id); if (section) sectionObserver.observe(section); });

      const revealObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        });
      }, { threshold: REVEAL_THRESHOLD });
      document.querySelectorAll('.reveal').forEach((element) => revealObserver.observe(element));
    }

    /**
     * يعرض رسالة خطأ واضحة بدل معرض فارغ عند فشل تحميل ملف الأنظمة.
     * (لا تسرّب تفاصيل تقنية للمستخدم؛ التفاصيل تذهب إلى وحدة التحكم.)
     */
    function renderLoadError() {
      dom.tablist.replaceChildren(createElement(
        'p',
        { class: 'load-error', role: 'alert' },
        'تعذّر تحميل الأنظمة اللونية. شغّل الموقع عبر خادم محلي (وليس بفتح الملف مباشرة) وتأكد من وجود ملف color palettes.json بجانب index.html.',
      ));
      dom.panel.hidden = true;
    }

    /** نقطة البدء. */
    async function init() {
      document.querySelectorAll('.section-head, .rule-item, .showcase, .client-card, .all-palettes')
        .forEach((element) => element.classList.add('reveal'));
      document.documentElement.classList.add('js');
      dom.image.addEventListener('error', handleShowcaseImageError);
      bindCopyButtons();
      bindPreview();
      bindNavigation();
      bindScrollEffects();

      try {
        const { palettes, errors } = await fetchPalettes();
        errors.forEach(({ index, message }) => log.warn(`تم تخطي النظام رقم ${index + 1}: ${message}`));
        state.palettes = palettes;
        log.info(`تم تحميل ${palettes.length} نظام لوني`);
      } catch (loadError) {
        log.error('فشل تحميل الأنظمة اللونية:', loadError);
        renderLoadError();
        return;
      }

      buildGrid();
      selectPalette(restoreIndex());
    }

    return { init };
  }

  /* =====================================================
   * التشغيل / التصدير للاختبارات
   * ===================================================== */

  const colorUtils = {
    hexToRgb, rgbToHex, relativeLuminance, contrastRatio, pickReadableOn,
    mixColors, ensureReadableText, buildCssVariables, buildCssSnippet, getImageUrl,
    buildProportionGradient, normalizePalette, normalizePalettes, fetchPalettes,
    MIN_TEXT_CONTRAST,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = colorUtils;           // Node (الاختبارات)
  } else {
    global.ColorPalettes = colorUtils;
    try {
      createApp().init().catch((initError) => log.error('فشل تشغيل الموقع:', initError));
    } catch (setupError) {
      log.error('فشل تجهيز الموقع:', setupError);
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
