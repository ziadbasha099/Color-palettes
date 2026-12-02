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
  const AAA_MIN_RATIO = 7;                // WCAG AAA للنص العادي
  const AA_MIN_RATIO = 4.5;               // WCAG AA للنص العادي
  const MIN_TEXT_CONTRAST = AA_MIN_RATIO;          // WCAG AA للنص العادي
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
  /* النصوص العربية الأساسية؛ تُستبدل بترجمتها من languages.json عبر translate() */
  const PREVIEW_LABEL = 'معاينة';
  const PLACEHOLDER_LABEL = 'الصورة قريباً';
  const IMAGE_ERROR_LABEL = 'تعذّر تحميل الصورة';
  const PLACEHOLDER_PARAM_PATTERN = /\{(\w+)\}/g;
  const LOG_PREFIX = '[Color palettes]';
  const GRID_INITIAL_VISIBLE = 6;         // عدد بطاقات الأنظمة الظاهرة أولاً
  const GRID_LOAD_MORE_STEP = 6;          // عدد البطاقات المضافة عند كل «عرض المزيد»

  /* ثوابت الميزات الجديدة: فاحص التباين، صيغ اللون، عمى الألوان */
  const FORMAT_STORAGE_KEY = 'color-palettes:format';   // مفتاح مستقل عن النظام النشط
  const RGB_CHANNEL_MAX = 255;
  const HUE_FULL_TURN = 360;
  const HUE_SECTOR_DEGREES = 60;
  const PERCENT_MAX = 100;
  const CONTRAST_DECIMALS = 2;
  const DEFAULT_COLOR_FORMAT = 'hex';
  const COLOR_FORMATS = Object.freeze(['hex', 'rgb', 'hsl']);
  const CVD_NONE = 'none';

  /* ثوابت استخراج الألوان من الصور */
  const BYTES_PER_MEGABYTE = 1024 * 1024;
  const MAX_UPLOAD_MEGABYTES = 4;
  const MAX_UPLOAD_BYTES = MAX_UPLOAD_MEGABYTES * BYTES_PER_MEGABYTE;
  const ACCEPTED_IMAGE_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
  const SAMPLE_MAX_DIMENSION = 120;       // أكبر بعد للصورة المصغّرة المحلَّلة (يكفي للدقة ويحفظ السرعة)
  const OPAQUE_ALPHA_MIN = 125;           // البكسلات الأشفّ من هذا تُتجاهل
  const RGBA_CHANNELS = 4;
  const EXTRACT_COUNT_OPTIONS = Object.freeze([4, 6, 8, 10]);
  const DEFAULT_EXTRACT_COUNT = 6;
  const SHARE_DECIMALS = 1;
  const REFINE_ITERATIONS = 6;            // جولات k-means لصقل مراكز Median Cut (ألوان أنقى)
  const MIN_LABELED_SHARE = 0.08;         // أصغر نسبة يُكتب نصها داخل شريط النسب

  /** أوضاع محاكاة عمى الألوان؛ المفتاح يطابق data-cvd في CSS ومعرّف الفلتر cvd-* في index.html. */
  const CVD_MODES = Object.freeze([
    { key: CVD_NONE, label: 'بدون', i18nKey: 'menu.cvd_none' },
    { key: 'protanopia', label: 'Protanopia' },
    { key: 'deuteranopia', label: 'Deuteranopia' },
    { key: 'tritanopia', label: 'Tritanopia' },
  ]);

  const WCAG_LEVEL = Object.freeze({ AAA: 'AAA', AA: 'AA', FAIL: 'FAIL' });
  const WCAG_LEVEL_LABELS = Object.freeze({ AAA: 'AAA', AA: 'AA', FAIL: 'لا يجتاز' });

  /** الخلفيات/النصوص المرجعية التي يُقاس التباين معها في كل بطاقة لون. */
  const CONTRAST_REFERENCES = Object.freeze([
    { key: 'white', label: 'مع الأبيض', hex: WHITE },
    { key: 'ink', label: 'مع الحبر', hex: INK },
  ]);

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

  /* ---------- الترجمة ---------- */

  /**
   * يترجم مفتاحاً عبر i18n.js. إن لم يُحمَّل النظام أو غاب المفتاح يُستعمل النص العربي الاحتياطي،
   * فلا تنكسر الصفحة أبداً.
   * @param {string} key مفتاح في languages.json
   * @param {string} fallback النص العربي (يقبل {name} للمتغيّرات)
   * @param {Record<string, string|number>} [params]
   * @returns {string}
   * @example translate('toast.copied', 'تم نسخ الكود:'); // 'Code copied:' بالإنجليزية
   */
  function translate(key, fallback, params = {}) {
    if (global.I18n) return global.I18n.t(key, fallback, params);
    return fallback.replace(PLACEHOLDER_PARAM_PATTERN, (match, name) => (name in params ? String(params[name]) : match));
  }

  /**
   * خطأ يحمل رمزاً ثابتاً ليُترجم رسالته المستخدم لاحقاً (extract.error.<CODE>).
   * @param {string} code
   * @param {string} message الرسالة العربية الافتراضية
   * @param {Record<string, string|number>} [params]
   * @returns {Error & { code: string, params: Record<string, string|number> }}
   */
  function createCodedError(code, message, params = {}) {
    return Object.assign(new Error(message), { code, params });
  }

  /**
   * نص رسالة خطأ بلغة الصفحة الحالية (للأخطاء ذات الرمز)، أو رسالتها الأصلية.
   * @param {Error & { code?: string, params?: Record<string, string|number> }} error
   * @returns {string}
   */
  function describeError(error) {
    return error.code ? translate('extract.error.' + error.code, error.message, error.params) : error.message;
  }

  /**
   * تسمية مستوى WCAG بلغة الصفحة.
   * @param {'AAA'|'AA'|'FAIL'} level
   * @returns {string}
   */
  function getWcagLevelLabel(level) {
    return level === WCAG_LEVEL.FAIL ? translate('wcag.fail', WCAG_LEVEL_LABELS.FAIL) : WCAG_LEVEL_LABELS[level];
  }

  /**
   * تسمية وضع محاكاة عمى الألوان (أسماء الأنواع علمية وتبقى كما هي).
   * @param {{ label: string, i18nKey?: string }} mode
   * @returns {string}
   */
  function getCvdLabel(mode) {
    return mode.i18nKey ? translate(mode.i18nKey, mode.label) : mode.label;
  }

  /**
   * ينسخ النظام اللوني مع نصوصه المترجمة (العنوان والوصف والمنتج وأسماء الألوان وأدوارها).
   * ما غابت ترجمته يبقى بالعربية. معرّف النظام وألوانه لا تتغير.
   * @param {Palette} basePalette النسخة العربية الأصلية
   * @returns {Palette}
   */
  function localizePalette(basePalette) {
    const text = global.I18n ? global.I18n.getPaletteText(basePalette.id) : null;
    const colors = basePalette.colors.map((color, index) => ({
      ...color,
      name: (text && text.colors && text.colors[index]) || color.name,
      role: translate('role.' + ROLES[index].key, color.role),
    }));
    if (!text) return { ...basePalette, colors };

    const title = text.title || basePalette.title;
    const product = text.product_example || basePalette.product;
    return {
      ...basePalette,
      title,
      shortName: text.short_name || basePalette.shortName,
      description: text.description || basePalette.description,
      product,
      imageAlt: translate('palette.image_alt', basePalette.imageAlt, { product, title }),
      colors,
    };
  }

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

  /* ---------- فاحص التباين (WCAG) ---------- */

  /**
   * يحدّد مستوى WCAG لنسبة تباين النص العادي.
   * @param {number} ratio نسبة التباين (1 إلى 21)
   * @returns {'AAA'|'AA'|'FAIL'}
   * @throws {TypeError} إذا لم تكن النسبة رقماً منتهياً
   * @example getWcagLevel(4.5); // 'AA'
   */
  function getWcagLevel(ratio) {
    if (!Number.isFinite(ratio)) {
      throw new TypeError('نسبة التباين يجب أن تكون رقماً صالحاً: ' + String(ratio));
    }
    if (ratio >= AAA_MIN_RATIO) return WCAG_LEVEL.AAA;
    if (ratio >= AA_MIN_RATIO) return WCAG_LEVEL.AA;
    return WCAG_LEVEL.FAIL;
  }

  /**
   * تقرير التباين للون مع الأبيض والحبر.
   * @param {string} hex
   * @returns {Array<{ key: string, label: string, ratio: number, level: 'AAA'|'AA'|'FAIL' }>}
   * @throws {Error} إذا كان كود HEX غير صالح
   */
  function buildContrastReport(hex) {
    return CONTRAST_REFERENCES.map((reference) => {
      const ratio = contrastRatio(hex, reference.hex);
      return { key: reference.key, label: reference.label, ratio, level: getWcagLevel(ratio) };
    });
  }

  /* ---------- صيغ اللون (HEX / RGB / HSL) ---------- */

  /**
   * يتأكد أن قنوات RGB أرقام ضمن 0–255.
   * @param {{ r: number, g: number, b: number }} rgb
   * @throws {Error} إذا كانت إحدى القنوات غير صالحة
   */
  function assertRgbChannels(rgb) {
    const channels = [rgb && rgb.r, rgb && rgb.g, rgb && rgb.b];
    const isValid = channels.every((channel) => Number.isFinite(channel) && channel >= 0 && channel <= RGB_CHANNEL_MAX);
    if (!isValid) throw new Error('قيم RGB غير صالحة: ' + JSON.stringify(rgb));
  }

  /**
   * درجة الصبغة (0 إلى أقل من 360) لقنوات معيارية، بشرط delta > 0.
   * @param {number} red 0..1
   * @param {number} green 0..1
   * @param {number} blue 0..1
   * @param {number} max أكبر قناة
   * @param {number} delta الفرق بين أكبر قناة وأصغرها
   * @returns {number}
   */
  function computeHue(red, green, blue, max, delta) {
    let sector;
    if (max === red) sector = ((green - blue) / delta) % 6;
    else if (max === green) sector = (blue - red) / delta + 2;
    else sector = (red - green) / delta + 4;
    const degrees = sector * HUE_SECTOR_DEGREES;
    return degrees < 0 ? degrees + HUE_FULL_TURN : degrees;
  }

  /**
   * يحوّل RGB إلى HSL: الصبغة بالدرجات (0–359)، والتشبّع والإضاءة نسب مئوية صحيحة.
   * @param {{ r: number, g: number, b: number }} rgb
   * @returns {{ h: number, s: number, l: number }}
   * @throws {Error} إذا كانت القنوات غير صالحة
   * @example rgbToHsl({ r: 255, g: 0, b: 0 }); // { h: 0, s: 100, l: 50 }
   */
  function rgbToHsl(rgb) {
    assertRgbChannels(rgb);
    const [red, green, blue] = [rgb.r, rgb.g, rgb.b].map((channel) => channel / RGB_CHANNEL_MAX);
    const max = Math.max(red, green, blue);
    const delta = max - Math.min(red, green, blue);
    const lightness = (max + Math.min(red, green, blue)) / 2;
    const toPercent = (fraction) => Math.round(fraction * PERCENT_MAX);
    if (delta === 0) return { h: 0, s: 0, l: toPercent(lightness) };

    const saturation = delta / (1 - Math.abs(2 * lightness - 1));
    const hue = computeHue(red, green, blue, max, delta);
    return { h: Math.round(hue) % HUE_FULL_TURN, s: toPercent(saturation), l: toPercent(lightness) };
  }

  /** منسّقات الألوان لكل صيغة؛ إضافة صيغة = إضافة مفتاح هنا وفي COLOR_FORMATS. */
  const COLOR_FORMATTERS = Object.freeze({
    hex: (rgb) => rgbToHex(rgb),
    rgb: ({ r, g, b }) => `rgb(${r}, ${g}, ${b})`,
    hsl: (rgb) => {
      const { h, s, l } = rgbToHsl(rgb);
      return `hsl(${h}, ${s}%, ${l}%)`;
    },
  });

  /**
   * ينسّق لوناً بالصيغة المطلوبة.
   * @param {string} hex مثل "#E4002B"
   * @param {'hex'|'rgb'|'hsl'} [format='hex']
   * @returns {string} مثل "rgb(228, 0, 43)"
   * @throws {Error} إذا كان الكود أو الصيغة غير صالحين
   * @example formatColor('#E4002B', 'hsl'); // 'hsl(349, 100%, 45%)'
   */
  function formatColor(hex, format = DEFAULT_COLOR_FORMAT) {
    const isKnown = Object.prototype.hasOwnProperty.call(COLOR_FORMATTERS, format);
    if (!isKnown) throw new Error('صيغة لون غير مدعومة: ' + String(format));
    return COLOR_FORMATTERS[format](hexToRgb(hex));
  }

  /* ---------- التصدير بصيغ متعددة ---------- */

  /**
   * يطبّق دالة على كل لون مع دوره (الأساسي/الثانوي/اللافت).
   * @template T
   * @param {Palette} palette
   * @param {(color: PaletteColor, role: { key: string, label: string }) => T} mapper
   * @returns {T[]}
   */
  function mapRoles(palette, mapper) {
    return palette.colors.map((color, index) => mapper(color, ROLES[index]));
  }

  /**
   * متغيّرات SCSS جاهزة للنسخ.
   * @param {Palette} palette
   * @returns {string}
   */
  function buildScssSnippet(palette) {
    return mapRoles(palette, (color, role) =>
      `$color-${role.key}: ${color.hex}; // ${color.percentage}% ${color.name}`).join('\n');
  }

  /**
   * إعداد Tailwind (theme.extend.colors) جاهز للنسخ.
   * @param {Palette} palette
   * @returns {string}
   */
  function buildTailwindSnippet(palette) {
    const colorLines = mapRoles(palette, (color, role) =>
      `        ${role.key}: '${color.hex}', // ${color.percentage}% ${color.name}`);
    return [
      '// tailwind.config.js',
      'module.exports = {',
      '  theme: {',
      '    extend: {',
      '      colors: {',
      ...colorLines,
      '      },',
      '    },',
      '  },',
      '};',
    ].join('\n');
  }

  /**
   * JSON صالح للتحليل يصف النظام وألوانه بالترتيب.
   * @param {Palette} palette
   * @returns {string}
   */
  function buildJsonSnippet(palette) {
    const colors = mapRoles(palette, (color, role) => ({
      role: role.key, percentage: color.percentage, name: color.name, hex: color.hex,
    }));
    return JSON.stringify({ title: palette.title, colors }, null, 2);
  }

  /**
   * سجل صيغ التصدير بترتيب ظهورها في القائمة (Open/Closed):
   * إضافة صيغة جديدة = إضافة عنصر هنا فقط، دون تعديل منطق القائمة.
   * @type {Readonly<Record<string, { label: string, build: (palette: Palette) => string }>>}
   */
  const EXPORT_FORMATS = Object.freeze({
    css: { label: 'CSS variables', build: buildCssSnippet },
    scss: { label: 'SCSS variables', build: buildScssSnippet },
    tailwind: { label: 'Tailwind config', build: buildTailwindSnippet },
    json: { label: 'JSON', build: buildJsonSnippet },
  });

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

  /* ---------- استخراج الألوان الغالبة (Median Cut) ---------- */

  /**
   * يجمع البكسلات المعتمة من بيانات RGBA كمصفوفات [r, g, b].
   * @param {ArrayLike<number>} rgbaData بيانات ImageData (4 قنوات لكل بكسل)
   * @returns {number[][]}
   */
  function collectOpaquePixels(rgbaData) {
    const pixels = [];
    for (let offset = 0; offset + RGBA_CHANNELS <= rgbaData.length; offset += RGBA_CHANNELS) {
      if (rgbaData[offset + 3] >= OPAQUE_ALPHA_MIN) {
        pixels.push([rgbaData[offset], rgbaData[offset + 1], rgbaData[offset + 2]]);
      }
    }
    return pixels;
  }

  /**
   * القناة الأوسع مدى داخل مجموعة بكسلات.
   * @param {number[][]} bucket
   * @returns {{ channel: number, range: number }}
   */
  function widestChannel(bucket) {
    let best = { channel: 0, range: -1 };
    for (let channel = 0; channel < 3; channel += 1) {
      let min = RGB_CHANNEL_MAX;
      let max = 0;
      bucket.forEach((pixel) => {
        if (pixel[channel] < min) min = pixel[channel];
        if (pixel[channel] > max) max = pixel[channel];
      });
      if (max - min > best.range) best = { channel, range: max - min };
    }
    return best;
  }

  /**
   * يقسم المجموعة نصفين عند وسيط القناة الأوسع مدى.
   * @param {number[][]} bucket
   * @param {number} channel
   * @returns {[number[][], number[][]]}
   */
  function splitBucket(bucket, channel) {
    const sorted = [...bucket].sort((a, b) => a[channel] - b[channel]);
    const middle = Math.floor(sorted.length / 2);
    return [sorted.slice(0, middle), sorted.slice(middle)];
  }

  /**
   * يختار أكبر مجموعة قابلة للتقسيم (أكثر من بكسل ولها تدرّج لوني).
   * @param {Array<{ pixels: number[][], channel: number, range: number }>} buckets
   * @returns {number} الفهرس أو -1
   */
  function pickBucketToSplit(buckets) {
    let bestIndex = -1;
    buckets.forEach((bucket, index) => {
      const isSplittable = bucket.pixels.length > 1 && bucket.range > 0;
      if (isSplittable && (bestIndex < 0 || bucket.pixels.length > buckets[bestIndex].pixels.length)) bestIndex = index;
    });
    return bestIndex;
  }

  /**
   * يستخرج الألوان الأبرز من بيانات صورة بخوارزمية Median Cut.
   * @param {ArrayLike<number>} rgbaData بيانات RGBA
   * @param {number} [count=DEFAULT_EXTRACT_COUNT] عدد الألوان المطلوب (صحيح ≥ 1)
   * @returns {Array<{ hex: string, share: number }>} مرتّبة تنازلياً بالحصة (0..1)؛ قد تقلّ عن count للصور قليلة الألوان
   * @throws {Error} إذا كانت المدخلات غير صالحة أو الصورة شفافة بالكامل
   * @example extractDominantColors(imageData.data, 5); // [{ hex: '#1B46C2', share: 0.41 }, ...]
   */
  function extractDominantColors(rgbaData, count = DEFAULT_EXTRACT_COUNT) {
    if (!rgbaData || typeof rgbaData.length !== 'number') throw new Error('بيانات الصورة غير صالحة');
    if (!Number.isInteger(count) || count < 1) throw new Error('عدد الألوان يجب أن يكون عدداً صحيحاً موجباً');
    const pixels = collectOpaquePixels(rgbaData);
    if (pixels.length === 0) throw createCodedError('TRANSPARENT', 'الصورة شفافة بالكامل ولا تحتوي ألواناً');

    const makeBucket = (bucketPixels) => ({ pixels: bucketPixels, ...widestChannel(bucketPixels) });
    const buckets = [makeBucket(pixels)];
    while (buckets.length < count) {
      const index = pickBucketToSplit(buckets);
      if (index < 0) break;
      const [lower, upper] = splitBucket(buckets[index].pixels, buckets[index].channel);
      buckets.splice(index, 1, makeBucket(lower), makeBucket(upper));
    }
    const seeds = buckets.map((bucket) => averageBucket(bucket.pixels));
    return refineClusters(pixels, seeds)
      .map((cluster) => ({ hex: rgbToHex({ r: cluster.center[0], g: cluster.center[1], b: cluster.center[2] }), share: cluster.size / pixels.length }))
      .sort((a, b) => b.share - a.share);
  }

  /**
   * متوسط قنوات المجموعة.
   * @param {number[][]} bucket غير فارغة
   * @returns {number[]} [r, g, b]
   */
  function averageBucket(bucket) {
    const sums = bucket.reduce((total, pixel) => [total[0] + pixel[0], total[1] + pixel[1], total[2] + pixel[2]], [0, 0, 0]);
    return sums.map((sum) => sum / bucket.length);
  }

  /**
   * فهرس أقرب مركز لبكسل (مسافة مربعة في RGB).
   * @param {number[]} pixel
   * @param {number[][]} centers
   * @returns {number}
   */
  function nearestCenterIndex(pixel, centers) {
    let bestIndex = 0;
    let bestDistance = Infinity;
    centers.forEach((center, index) => {
      const distance = (pixel[0] - center[0]) ** 2 + (pixel[1] - center[1]) ** 2 + (pixel[2] - center[2]) ** 2;
      if (distance < bestDistance) { bestDistance = distance; bestIndex = index; }
    });
    return bestIndex;
  }

  /**
   * يصقل المراكز بجولات k-means: Median Cut يقسم بالعدد فقط فيخلط ألواناً متباعدة،
   * وهذا الصقل يعيد كل بكسل لأقرب مركز فتصبح الألوان نقية وحصصها دقيقة.
   * @param {number[][]} pixels
   * @param {number[][]} seeds مراكز البداية
   * @returns {Array<{ center: number[], size: number }>} العناقيد غير الفارغة فقط
   */
  function refineClusters(pixels, seeds) {
    let centers = seeds;
    let sizes = [];
    for (let round = 0; round < REFINE_ITERATIONS; round += 1) {
      const groups = centers.map(() => []);
      pixels.forEach((pixel) => groups[nearestCenterIndex(pixel, centers)].push(pixel));
      const kept = groups.filter((group) => group.length > 0);
      centers = kept.map(averageBucket);
      sizes = kept.map((group) => group.length);
    }
    return centers.map((center, index) => ({ center, size: sizes[index] }));
  }

  /**
   * يتحقق من ملف الصورة المرفوع (النوع والحجم).
   * @param {{ type: string, size: number }|null|undefined} file
   * @throws {Error} برسالة عربية مناسبة للمستخدم
   */
  function validateImageFile(file) {
    if (!file) throw createCodedError('NO_FILE', 'لم يتم اختيار ملف');
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      throw createCodedError('BAD_TYPE', 'نوع الملف غير مدعوم. اختر صورة JPG أو PNG أو WebP أو GIF');
    }
    if (file.size <= 0) throw createCodedError('EMPTY', 'الملف فارغ');
    if (file.size > MAX_UPLOAD_BYTES) {
      throw createCodedError('TOO_LARGE', `حجم الصورة يتجاوز ${MAX_UPLOAD_MEGABYTES} ميجابايت`, { mb: MAX_UPLOAD_MEGABYTES });
    }
  }

  /**
   * يعرض حصة اللون كنسبة مئوية نصية.
   * @param {number} share من 0 إلى 1
   * @returns {string} مثل "41.2"
   */
  function formatShare(share) {
    return (share * PERCENT_MAX).toFixed(SHARE_DECIMALS);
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
   * قائمة صفوف التباين (نسبة + شارة نتيجة بالنص) داخل بطاقة اللون.
   * @param {Array<{ label: string, ratio: number, level: 'AAA'|'AA'|'FAIL' }>} report
   * @returns {HTMLElement}
   */
  function createContrastList(report) {
    const list = createElement('span', { class: 'swatch-wcag' });
    report.forEach((entry) => {
      const row = createElement('span', { class: 'wcag-row' });
      row.append(
        createElement('span', { class: 'wcag-label' }, translate('contrast.' + entry.key, entry.label)),
        createElement('span', { class: 'wcag-ratio', dir: 'ltr' }, entry.ratio.toFixed(CONTRAST_DECIMALS) + ':1'),
        createElement('span', { class: 'wcag-badge wcag-badge--' + entry.level.toLowerCase() }, getWcagLevelLabel(entry.level)),
      );
      list.appendChild(row);
    });
    return list;
  }

  /**
   * عنصر قائمة (menuitem / menuitemradio) بأيقونة ونص.
   * @param {string} label
   * @param {'menuitem'|'menuitemradio'} role
   * @param {string} iconId معرّف رمز SVG
   * @returns {HTMLButtonElement}
   */
  function createMenuItem(label, role, iconId) {
    const item = createElement('button', { type: 'button', role, class: 'menu-item', tabindex: '-1' });
    if (role === 'menuitemradio') item.setAttribute('aria-checked', 'false');
    item.append(createIcon(iconId), createElement('span', {}, label));
    return item;
  }

  /**
   * مجموعة داخل القائمة بعنوان مرتبط بها (role="group").
   * @param {string} titleId معرّف عنصر العنوان
   * @param {string} title
   * @returns {HTMLElement}
   */
  function createMenuGroup(titleId, title) {
    const group = createElement('div', { role: 'group', 'aria-labelledby': titleId, class: 'menu-group' });
    group.appendChild(createElement('span', { id: titleId, class: 'menu-group-title', role: 'presentation' }, title));
    return group;
  }

  /**
   * يقرأ قيمة من التخزين المحلي، ويعيد null إن كان غير متاح.
   * @param {string} key
   * @returns {string|null}
   */
  function readStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (storageError) {
      log.debug('التخزين غير متاح', storageError);
      return null;
    }
  }

  /**
   * يكتب قيمة في التخزين المحلي ويتجاهل غيابه بأمان.
   * @param {string} key
   * @param {string} value
   */
  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (storageError) {
      log.debug('التخزين غير متاح', storageError);
    }
  }

  /**
   * عنصر بديل يظهر مكان الصورة الفارغة أو المعطوبة، بألوان النظام نفسه.
   * @param {Palette} palette
   * @param {string} [label] الافتراضي: «الصورة قريباً» بلغة الصفحة
   * @returns {HTMLElement}
   */
  function createPlaceholder(palette, label = translate('showcase.no_image', PLACEHOLDER_LABEL)) {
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
   * يفك ترميز صورة من رابط محلي (blob).
   * @param {string} url
   * @returns {Promise<HTMLImageElement>}
   * @throws {Error} إذا كانت الصورة تالفة أو غير قابلة للقراءة
   */
  function loadImageElement(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(createCodedError('IMAGE_UNREADABLE', 'تعذّر قراءة الصورة، قد تكون تالفة'));
      image.src = url;
    });
  }

  /**
   * يرسم الصورة مصغّرة على canvas ويعيد بياناتها (RGBA) لتحليلها محلياً.
   * @param {HTMLImageElement} image
   * @returns {Uint8ClampedArray}
   * @throws {Error} إذا كانت أبعاد الصورة صفرية أو تعذّر إنشاء canvas
   */
  function readImagePixels(image) {
    const { naturalWidth, naturalHeight } = image;
    if (!naturalWidth || !naturalHeight) throw createCodedError('IMAGE_DIMENSIONS', 'أبعاد الصورة غير صالحة');
    const scale = Math.min(1, SAMPLE_MAX_DIMENSION / Math.max(naturalWidth, naturalHeight));
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw createCodedError('NO_CANVAS', 'المتصفح لا يدعم معالجة الصور');
    context.drawImage(image, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  }

  /**
   * ينشئ طبقة المعاينة بكامل الشاشة ويضيفها إلى الصفحة (مخفيّة افتراضياً).
   * @returns {{ root: HTMLElement, image: HTMLImageElement, closeButton: HTMLButtonElement }}
   */
  function createLightbox() {
    const root = createElement('div', {
      class: 'lightbox', id: 'lightbox', role: 'dialog',
      'aria-modal': 'true', 'aria-label': translate('showcase.preview_dialog', 'معاينة الصورة'), hidden: '',
    });
    const closeButton = createElement('button', {
      type: 'button', class: 'lightbox-close', 'aria-label': translate('showcase.preview_close', 'إغلاق المعاينة'),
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
      moreButton: document.getElementById('palette-more-btn'),
      moreLabel: document.getElementById('palette-more-label'),
      swatches: document.getElementById('swatches'),
      ratioBar: document.getElementById('ratio-bar'),
      ruleStack: document.getElementById('rule-stack'),
      image: document.getElementById('showcase-image'),
      product: document.getElementById('showcase-product'),
      title: document.getElementById('showcase-title'),
      description: document.getElementById('showcase-description'),
      toast: document.getElementById('toast'),
      toastText: document.getElementById('toast-text'),
      toolbar: document.getElementById('showcase-toolbar'),
      menuRoot: document.getElementById('settings-menu'),
      menuTrigger: document.getElementById('settings-trigger'),
      menuPopup: document.getElementById('settings-popup'),
      simBanner: document.getElementById('sim-banner'),
      simLabel: document.getElementById('sim-banner-label'),
      simStopButton: document.getElementById('sim-stop-btn'),
      copyAllButton: document.getElementById('copy-all-btn'),
      miniButton: document.getElementById('mini-ui-btn'),
      navToggle: document.getElementById('nav-toggle'),
      nav: document.getElementById('main-nav'),
      lightbox: createLightbox(),
      extractRoot: document.getElementById('extract'),
      extractDropzone: document.getElementById('extract-dropzone'),
      extractFile: document.getElementById('extract-file'),
      extractError: document.getElementById('extract-error'),
      extractPreviewFigure: document.getElementById('extract-preview-figure'),
      extractPreview: document.getElementById('extract-preview'),
      extractFileName: document.getElementById('extract-file-name'),
      extractResults: document.getElementById('extract-results'),
      extractCount: document.getElementById('extract-count'),
      extractCopyAll: document.getElementById('extract-copy-all'),
      extractSimNote: document.getElementById('extract-sim-note'),
      extractSimLabel: document.getElementById('extract-sim-label'),
      extractBar: document.getElementById('extract-bar'),
      extractSwatches: document.getElementById('extract-swatches'),
    };

    const lazyLoader = createLazyImageLoader();
    const state = {
      gridVisibleCount: GRID_INITIAL_VISIBLE,
      /** @type {Palette[]} */ basePalettes: [],     // النسخة العربية الأصلية من JSON
      /** @type {Palette[]} */ palettes: [],         // نسخة بلغة الصفحة الحالية
      hasLoadError: false,
      /** @type {Error|null} */ extractError: null,
      activeIndex: 0,
      /** @type {'hex'|'rgb'|'hsl'} */ colorFormat: DEFAULT_COLOR_FORMAT,
      cvdMode: CVD_NONE,      // لا يُحفظ: يعود لـ"بدون" عند إعادة التحميل
      /** @type {Uint8ClampedArray|null} */ extractedPixels: null,
      /** @type {Array<{ hex: string, share: number }>} */ extractedColors: [],
      extractCount: DEFAULT_EXTRACT_COUNT,
      previewUrl: '',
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
        showToast(translate('toast.copy_failed', 'تعذّر النسخ، انسخ الكود يدوياً'), true);
        return;
      }
      showToast(successMessage, false, displayHex);
      if (flashTarget) {
        flashTarget.classList.add('is-copied');
        window.setTimeout(() => flashTarget.classList.remove('is-copied'), COPIED_FLASH_MS);
      }
    }

    /**
     * كود اللون بالصيغة المختارة حالياً.
     * @param {PaletteColor} color
     * @returns {string}
     */
    function getColorCode(color) {
      return formatColor(color.hex, state.colorFormat);
    }

    /**
     * ينسخ كود اللون بالصيغة المختارة مع إشعار.
     * @param {PaletteColor} color
     * @param {HTMLElement|null} [flashTarget]
     * @returns {Promise<void>}
     */
    function copyColorCode(color, flashTarget = null) {
      const code = getColorCode(color);
      return copyWithFeedback(code, translate('toast.copied', 'تم نسخ الكود:'), code, flashTarget);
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
     * تنقّل بالأسهم بين التبويبات (مع مراعاة اتجاه الصفحة الحالي: RTL أو LTR).
     * @param {KeyboardEvent} event
     * @param {number} index
     */
    function handleTabKeys(event, index) {
      const total = state.palettes.length;
      const step = document.documentElement.dir === 'rtl' ? 1 : -1;
      const moves = {
        ArrowRight: index - step, ArrowLeft: index + step,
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
          'aria-label': translate('aria.copy', 'نسخ {name} {code}', { name: color.name, code: getColorCode(color) }),
        });
        const roleLabel = translate('role.' + role.key, role.label);
        const label = createElement('span', { class: 'rule-block-label' }, `${role.percentage}% ${roleLabel}`);
        label.appendChild(createElement('small', {}, color.name));
        block.append(label, createElement('span', { class: 'rule-block-hex' }, getColorCode(color)));
        block.addEventListener('click', () => copyColorCode(color));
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
          'aria-label': translate('aria.copy_ratio', '{percent}% {name} — نسخ {code}', {
            percent: color.percentage, name: color.name, code: getColorCode(color),
          }),
          title: getColorCode(color),
        });
        segment.style.flexBasis = color.percentage + '%';
        segment.style.backgroundColor = color.hex;
        segment.style.color = variables['--c-on-' + ROLES[index].key];
        segment.textContent = color.percentage + '%';
        segment.addEventListener('click', () => copyColorCode(color));
        dom.ratioBar.appendChild(segment);
      });
    }

    /**
     * يرسم بطاقات الألوان الثلاث.
     * @param {Palette} palette
     */
    function renderSwatches(palette) {
      dom.swatches.replaceChildren();
      dom.swatches.dataset.format = state.colorFormat;
      palette.colors.forEach((color) => {
        dom.swatches.appendChild(createSwatchButton(color, `${color.percentage}% ${color.role}`));
      });
    }

    /**
     * بطاقة لون قابلة للنسخ (تُستخدم للأنظمة والألوان المستخرجة معاً).
     * @param {{ hex: string, name: string }} color
     * @param {string} roleText النص الصغير فوق الاسم (الدور/النسبة)
     * @returns {HTMLButtonElement}
     */
    function createSwatchButton(color, roleText) {
      const report = buildContrastReport(color.hex);
      const contrastSummary = report
        .map((entry) => `${translate('contrast.' + entry.key, entry.label)} ${entry.ratio.toFixed(CONTRAST_DECIMALS)} ${getWcagLevelLabel(entry.level)}`)
        .join(translate('list.sep', '، '));
      const button = createElement('button', {
        type: 'button', class: 'swatch',
        'aria-label': translate('aria.copy_swatch', 'نسخ {name} {code} — التباين: {summary}', {
          name: color.name, code: getColorCode(color), summary: contrastSummary,
        }),
      });

      const preview = createElement('span', { class: 'swatch-color' });
      preview.style.backgroundColor = color.hex;
      preview.style.color = pickReadableOn(color.hex);
      preview.append(createElement('span', { dir: 'ltr' }, getColorCode(color)), createIcon('i-copy'));

      const meta = createElement('span', { class: 'swatch-meta' });
      meta.append(
        createElement('span', { class: 'swatch-role' }, roleText),
        createElement('span', { class: 'swatch-name' }, color.name),
        createElement('span', { class: 'swatch-hex' }, getColorCode(color)),
        createContrastList(report),
      );
      button.append(preview, meta);
      button.addEventListener('click', () => copyColorCode(color, button));
      return button;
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
        image.replaceWith(createPlaceholder(palette, translate('showcase.image_error', IMAGE_ERROR_LABEL)));
      });
      thumb.appendChild(image);
      lazyLoader.watch(image);
      return thumb;
    }

    /** يبني شبكة الأنظمة مرة واحدة (حتى لا تُعاد طلبات الصور عند كل اختيار). */
    function buildGrid() {
      dom.grid.replaceChildren();
      dom.gridTitle.textContent = translate('showcase.all_palettes', 'جميع الأنظمة اللونية ({count})', { count: state.palettes.length });
      state.palettes.forEach((palette, index) => {
        const card = createElement('button', { type: 'button', class: 'palette-card', 'aria-pressed': 'false' });
        const head = createElement('span', { class: 'palette-card-head' });
        head.appendChild(createElement('h4', {}, palette.shortName));

        const foot = createElement('span', { class: 'palette-card-foot' });
        foot.append(
          createElement('span', {}, translate('showcase.card_foot', 'معاينة النظام')),
          createElement('span', { class: 'mono' }, palette.colors.map((color) => color.hex).join(' ')),
        );
        card.append(createThumbnail(palette), head, createMiniBar(palette), foot);
        card.addEventListener('click', () => {
          selectPalette(index);
          dom.tablist.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        dom.grid.appendChild(card);
      });
      applyGridVisibility();
    }

    /** يُظهر أول N بطاقة (مع ضمان ظهور النشطة) ويحدّث نص الزر وحالته. */
    function applyGridVisibility() {
      const cards = Array.from(dom.grid.children);
      const requiredCount = state.activeIndex >= 0 ? state.activeIndex + 1 : 0;
      state.gridVisibleCount = Math.min(cards.length, Math.max(state.gridVisibleCount, requiredCount));
      cards.forEach((card, index) => { card.hidden = index >= state.gridVisibleCount; });
      if (!dom.moreButton || !dom.moreLabel) return;
      const remaining = cards.length - state.gridVisibleCount;
      dom.moreButton.hidden = remaining <= 0;
      dom.moreLabel.textContent = translate('showcase.more', 'عرض المزيد ({count})', { count: Math.max(remaining, 0) });
    }

    /** يُظهر الدفعة التالية من البطاقات وينقل التركيز لأول بطاقة جديدة. */
    function showMoreCards() {
      const previousCount = state.gridVisibleCount;
      state.gridVisibleCount += GRID_LOAD_MORE_STEP;
      applyGridVisibility();
      dom.grid.children[previousCount]?.focus();
    }

    /** يحدّث بطاقة النظام النشط في الشبكة دون إعادة بنائها. */
    function updateGridActiveState() {
      Array.from(dom.grid.children).forEach((card, index) => {
        const isActive = index === state.activeIndex;
        card.setAttribute('aria-pressed', String(isActive));
        card.querySelector('.palette-active-tag')?.remove();
        if (isActive) {
          card.querySelector('.palette-card-head').appendChild(
            createElement('span', { class: 'palette-active-tag' }, translate('showcase.active', 'نشط')),
          );
        }
      });
      applyGridVisibility();
    }

    /**
     * يعيد رسم كل العناصر التي تعرض أكواد الألوان (تتأثر بالنظام وبصيغة اللون).
     * @param {Palette} palette
     */
    function renderColorViews(palette) {
      renderRuleStack(palette);
      renderRatioBar(palette);
      renderSwatches(palette);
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
        showShowcasePlaceholder(palette, translate('showcase.no_image', PLACEHOLDER_LABEL));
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
      showShowcasePlaceholder(palette, translate('showcase.image_error', IMAGE_ERROR_LABEL));
    }

    /**
     * زر المعاينة يعمل فقط عند وجود صورة.
     * @param {Palette} palette
     */
    function updatePreviewAvailability(palette) {
      const hasImage = Boolean(palette.image);
      dom.miniButton.disabled = !hasImage;
      dom.miniButton.title = hasImage ? '' : translate('showcase.no_image', PLACEHOLDER_LABEL);
    }

    /* ---------- التحديد ---------- */

    /**
     * يحفظ آخر اختيار (اختياري: يتجاهل غياب التخزين).
     * @param {string} id
     */
    function persist(id) {
      writeStorage(STORAGE_KEY, id);
    }

    /** يقرأ آخر نظام محفوظ. @returns {number} */
    function restoreIndex() {
      const savedId = readStorage(STORAGE_KEY);
      const index = state.palettes.findIndex((palette) => palette.id === savedId);
      return index >= 0 ? index : 0;
    }

    /** يقرأ صيغة اللون المحفوظة (HEX افتراضياً). @returns {'hex'|'rgb'|'hsl'} */
    function restoreColorFormat() {
      const savedFormat = readStorage(FORMAT_STORAGE_KEY);
      return COLOR_FORMATS.includes(savedFormat) ? savedFormat : DEFAULT_COLOR_FORMAT;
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
      dom.product.textContent = translate('showcase.product_prefix', 'المنتج: {product}', { product: palette.product });
      dom.panel.setAttribute('aria-labelledby', 'tab-' + palette.id);

      swapImage(palette);
      updatePreviewAvailability(palette);
      renderTabs();
      renderColorViews(palette);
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
      dom.miniButton.addEventListener('click', openPreview);
      dom.lightbox.closeButton.addEventListener('click', closePreview);
      dom.lightbox.root.addEventListener('click', (event) => {
        if (event.target === dom.lightbox.root) closePreview();
      });
      dom.lightbox.image.addEventListener('error', () => {
        log.error('تعذّر تحميل الصورة:', dom.lightbox.image.src);
        closePreview();
        showToast(translate('toast.image_failed', 'تعذّر تحميل الصورة، تحقق من اسمها في مجلد images'), true);
      });
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !dom.lightbox.root.hidden) closePreview();
      });
    }

    /* ---------- قائمة الإعدادات (تصدير · صيغة اللون · عمى الألوان) ---------- */

    /** @returns {HTMLElement[]} عناصر القائمة بترتيبها في الصفحة */
    function getMenuItems() {
      return Array.from(dom.menuPopup.querySelectorAll('[role^="menuitem"]'));
    }

    /**
     * يجعل عنصراً واحداً قابلاً للتركيز (roving tabindex) وينقل التركيز إليه.
     * @param {number} index
     */
    function focusMenuItem(index) {
      const items = getMenuItems();
      items.forEach((item, position) => { item.tabIndex = position === index ? 0 : -1; });
      items[index]?.focus();
    }

    /** @param {'first'|'last'} [startAt='first'] العنصر الذي يبدأ منه التركيز */
    function openMenu(startAt = 'first') {
      dom.menuPopup.hidden = false;
      dom.menuTrigger.setAttribute('aria-expanded', 'true');
      focusMenuItem(startAt === 'last' ? getMenuItems().length - 1 : 0);
    }

    /** @param {boolean} [shouldRestoreFocus=false] يعيد التركيز إلى زر القائمة */
    function closeMenu(shouldRestoreFocus = false) {
      if (dom.menuPopup.hidden) return;
      dom.menuPopup.hidden = true;
      dom.menuTrigger.setAttribute('aria-expanded', 'false');
      if (shouldRestoreFocus) dom.menuTrigger.focus();
    }

    /** يزامن aria-checked لعناصر الاختيار مع الحالة الحالية. */
    function refreshMenuChecks() {
      const current = { format: state.colorFormat, cvd: state.cvdMode };
      dom.menuPopup.querySelectorAll('[role="menuitemradio"]').forEach((item) => {
        item.setAttribute('aria-checked', String(current[item.dataset.setting] === item.dataset.value));
      });
    }

    /**
     * ينسخ النظام النشط بصيغة تصدير من EXPORT_FORMATS.
     * @param {string} formatKey
     * @returns {Promise<void>}
     */
    async function exportPalette(formatKey) {
      const palette = getActivePalette();
      const format = Object.prototype.hasOwnProperty.call(EXPORT_FORMATS, formatKey) ? EXPORT_FORMATS[formatKey] : null;
      if (!palette || !format) {
        log.error('تعذّر التصدير، صيغة أو نظام غير معروف:', formatKey);
        return;
      }
      await copyWithFeedback(format.build(palette), translate('toast.copied_format', 'تم نسخ {label}', { label: format.label }));
    }

    /**
     * يغيّر صيغة عرض الألوان ويحفظها ويعيد الرسم.
     * @param {string} format
     */
    function setColorFormat(format) {
      if (!COLOR_FORMATS.includes(format)) {
        log.error('صيغة لون غير معروفة:', format);
        return;
      }
      state.colorFormat = format;
      writeStorage(FORMAT_STORAGE_KEY, format);
      refreshMenuChecks();
      const palette = getActivePalette();
      if (palette) renderColorViews(palette);
      renderExtractedColors();
    }

    /**
     * يفعّل محاكاة عمى الألوان أو يوقفها (لا يُحفظ في التخزين).
     * @param {string} mode أحد مفاتيح CVD_MODES
     */
    function setCvdMode(mode) {
      const entry = CVD_MODES.find((candidate) => candidate.key === mode);
      if (!entry) {
        log.error('وضع محاكاة غير معروف:', mode);
        return;
      }
      const isActive = mode !== CVD_NONE;
      state.cvdMode = mode;
      if (isActive) dom.panel.dataset.cvd = mode; else delete dom.panel.dataset.cvd;
      dom.simBanner.hidden = !isActive;
      syncCvdLabels();
      refreshMenuChecks();
    }

    /** يحدّث اسم وضع المحاكاة في الشريط وقسم الاستخراج بلغة الصفحة. */
    function syncCvdLabels() {
      const entry = CVD_MODES.find((candidate) => candidate.key === state.cvdMode);
      if (!entry) return;
      const label = getCvdLabel(entry);
      dom.simLabel.textContent = label;
      syncExtractCvd(state.cvdMode, label);
    }

    /** @returns {HTMLElement} مجموعة عناصر التصدير مبنية من EXPORT_FORMATS */
    function buildExportGroup() {
      const group = createMenuGroup('menu-title-export', translate('menu.export', 'نسخ / تصدير'));
      Object.entries(EXPORT_FORMATS).forEach(([key, format]) => {
        const item = createMenuItem(format.label, 'menuitem', 'i-code');
        item.addEventListener('click', () => {
          closeMenu(true);
          exportPalette(key);
        });
        group.appendChild(item);
      });
      return group;
    }

    /**
     * مجموعة خيارات مفردة (menuitemradio).
     * @param {string} setting اسم الإعداد (يطابق مفتاح refreshMenuChecks)
     * @param {string} title
     * @param {Array<{ value: string, label: string }>} options
     * @param {(value: string) => void} onSelect
     * @returns {HTMLElement}
     */
    function buildRadioGroup(setting, title, options, onSelect) {
      const group = createMenuGroup('menu-title-' + setting, title);
      options.forEach(({ value, label }) => {
        const item = createMenuItem(label, 'menuitemradio', 'i-check');
        item.dataset.setting = setting;
        item.dataset.value = value;
        item.addEventListener('click', () => onSelect(value));
        group.appendChild(item);
      });
      return group;
    }

    /** يبني محتوى القائمة مرة واحدة. */
    function buildSettingsMenu() {
      const formatOptions = COLOR_FORMATS.map((value) => ({ value, label: value.toUpperCase() }));
      const cvdOptions = CVD_MODES.map((mode) => ({ value: mode.key, label: getCvdLabel(mode) }));
      dom.menuPopup.replaceChildren(
        buildExportGroup(),
        buildRadioGroup('format', translate('menu.format', 'صيغة اللون'), formatOptions, setColorFormat),
        buildRadioGroup('cvd', translate('menu.cvd', 'محاكاة عمى الألوان'), cvdOptions, setCvdMode),
      );
      refreshMenuChecks();
    }

    /**
     * التنقل داخل القائمة بالأسهم وHome/End (Tab يغلقها).
     * @param {KeyboardEvent} event
     */
    function handleMenuKeys(event) {
      if (event.key === 'Tab') {
        closeMenu(false);
        return;
      }
      const items = getMenuItems();
      const current = items.indexOf(document.activeElement);
      const moves = { ArrowDown: current + 1, ArrowUp: current - 1, Home: 0, End: items.length - 1 };
      if (!(event.key in moves)) return;
      event.preventDefault();
      focusMenuItem((moves[event.key] + items.length) % items.length);
    }

    /**
     * فتح القائمة من الزر بالسهمين (النقر/Enter/Space يعالجها حدث click).
     * @param {KeyboardEvent} event
     */
    function handleTriggerKeys(event) {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      openMenu(event.key === 'ArrowUp' ? 'last' : 'first');
    }

    /** يبني القائمة ويربط أحداثها وشريط وضع المحاكاة. */
    function bindSettingsMenu() {
      buildSettingsMenu();
      dom.menuTrigger.addEventListener('click', () => (dom.menuPopup.hidden ? openMenu() : closeMenu(false)));
      dom.menuTrigger.addEventListener('keydown', handleTriggerKeys);
      dom.menuPopup.addEventListener('keydown', handleMenuKeys);
      dom.simStopButton.addEventListener('click', () => {
        setCvdMode(CVD_NONE);
        dom.menuTrigger.focus();
      });
      document.addEventListener('click', (event) => {
        if (!dom.menuRoot.contains(event.target)) closeMenu(false);
      });
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeMenu(true);
      });
    }

    /* ---------- استخراج الألوان من صورة ---------- */

    /**
     * يرسم شريط النسب وبطاقات الألوان المستخرجة بصيغة اللون الحالية.
     * لا يفعل شيئاً إن لم تُستخرج ألوان بعد.
     */
    function renderExtractedColors() {
      const { extractedColors } = state;
      if (extractedColors.length === 0) return;
      dom.extractBar.replaceChildren();
      dom.extractSwatches.replaceChildren();
      dom.extractSwatches.dataset.format = state.colorFormat;

      extractedColors.forEach((extracted, index) => {
        const color = { ...extracted, name: translate('extract.color_n', 'لون {n}', { n: index + 1 }) };
        const percent = formatShare(color.share);
        const code = getColorCode(color);
        const segment = createElement('button', {
          type: 'button', class: 'ratio-seg',
          'aria-label': translate('aria.copy_ratio', '{percent}% {name} — نسخ {code}', { percent, name: color.name, code }),
          title: code,
        });
        segment.style.flexBasis = color.share * PERCENT_MAX + '%';
        segment.style.backgroundColor = color.hex;
        segment.style.color = pickReadableOn(color.hex);
        if (color.share >= MIN_LABELED_SHARE) segment.textContent = percent + '%';
        segment.addEventListener('click', () => copyColorCode(extracted));
        dom.extractBar.appendChild(segment);
        dom.extractSwatches.appendChild(createSwatchButton(color, `${percent}%`));
      });
    }

    /** يستخرج الألوان من آخر صورة محمّلة بالعدد المختار ويعرضها. */
    function runExtraction() {
      if (!state.extractedPixels) return;
      const colors = extractDominantColors(state.extractedPixels, state.extractCount);
      state.extractedColors = colors;
      dom.extractResults.hidden = false;
      renderExtractedColors();
    }

    /**
     * يعرض رسالة خطأ في قسم الاستخراج أو يخفيها.
     * @param {string} [message='']
     */
    function setExtractError(message = '') {
      dom.extractError.textContent = message;
      dom.extractError.hidden = !message;
    }

    /**
     * يعرض خطأ الاستخراج بلغة الصفحة ويحفظه لإعادة عرضه عند تبديل اللغة.
     * @param {Error|null} [error=null] null لإخفاء الرسالة
     */
    function showExtractError(error = null) {
      state.extractError = error;
      setExtractError(error ? describeError(error) : '');
    }

    /**
     * يعرض الصورة المرفوعة ويحرّر رابط الصورة السابقة من الذاكرة.
     * @param {string} url رابط blob
     * @param {string} fileName
     */
    function showPreview(url, fileName) {
      if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
      state.previewUrl = url;
      dom.extractPreview.src = url;
      dom.extractFileName.textContent = fileName;
      dom.extractPreviewFigure.hidden = false;
    }

    /**
     * يعالج ملفاً مرفوعاً: تحقق → فك ترميز → استخراج. الأخطاء تظهر للمستخدم بلا إيقاف التطبيق.
     * @param {File|undefined} file
     * @returns {Promise<void>}
     */
    async function handleImageFile(file) {
      showExtractError();
      let url = '';
      try {
        validateImageFile(file);
        url = URL.createObjectURL(file);
        const pixels = readImagePixels(await loadImageElement(url));
        state.extractedPixels = pixels;
        showPreview(url, file.name);
        url = '';                       // انتقلت ملكية الرابط إلى showPreview
        runExtraction();
      } catch (extractError) {
        log.error('فشل استخراج الألوان:', extractError);
        showExtractError(extractError);
      } finally {
        if (url) URL.revokeObjectURL(url);
      }
    }

    /** ينسخ أكواد كل الألوان المستخرجة بالصيغة المختارة. */
    function copyExtractedCodes() {
      if (state.extractedColors.length === 0) return;
      const codes = state.extractedColors.map(getColorCode).join(', ');
      copyWithFeedback(codes, translate('toast.copied_many', 'تم نسخ الأكواد:'), codes);
    }

    /**
     * يحدّث وسم data-cvd ورسالة التنبيه في قسم الاستخراج.
     * @param {string} mode
     * @param {string} label
     */
    function syncExtractCvd(mode, label) {
      const isActive = mode !== CVD_NONE;
      if (isActive) dom.extractRoot.dataset.cvd = mode; else delete dom.extractRoot.dataset.cvd;
      dom.extractSimLabel.textContent = label;
      dom.extractSimNote.hidden = !isActive;
    }

    /** يربط رفع الملف والسحب والإفلات وقائمة عدد الألوان. */
    function bindExtraction() {
      EXTRACT_COUNT_OPTIONS.forEach((count) => {
        const option = createElement('option', { value: String(count) }, String(count));
        option.selected = count === state.extractCount;
        dom.extractCount.appendChild(option);
      });
      dom.extractCount.addEventListener('change', () => {
        state.extractCount = Number(dom.extractCount.value);
        runExtraction();
      });
      dom.extractFile.addEventListener('change', () => {
        handleImageFile(dom.extractFile.files[0]);
        dom.extractFile.value = '';     // يسمح باختيار الملف نفسه مرة أخرى
      });
      ['dragenter', 'dragover'].forEach((type) => dom.extractDropzone.addEventListener(type, (event) => {
        event.preventDefault();
        dom.extractDropzone.classList.add('is-dragging');
      }));
      ['dragleave', 'drop'].forEach((type) => dom.extractDropzone.addEventListener(type, (event) => {
        event.preventDefault();
        dom.extractDropzone.classList.remove('is-dragging');
      }));
      dom.extractDropzone.addEventListener('drop', (event) => handleImageFile(event.dataTransfer.files[0]));
      dom.extractCopyAll.addEventListener('click', copyExtractedCodes);
    }

    /* ---------- الأحداث ---------- */

    /** أزرار نسخ المتغيّرات والأكواد الثلاثة. */
    function bindCopyButtons() {
      dom.copyAllButton.addEventListener('click', () => {
        const palette = getActivePalette();
        if (!palette) return;
        const codes = palette.colors.map((color) => color.hex).join(', ');
        copyWithFeedback(codes, translate('toast.copied_many', 'تم نسخ الأكواد:'), codes);
      });
    }

    /** تسمية زر قائمة الجوال حسب حالتها (مفتوحة/مغلقة) وبلغة الصفحة. */
    function syncNavToggleLabel() {
      const isOpen = dom.nav.classList.contains('is-open');
      dom.navToggle.setAttribute('aria-label', isOpen
        ? translate('nav.close', 'إغلاق القائمة')
        : translate('nav.open', 'فتح القائمة'));
    }

    /** قائمة الجوال. */
    function bindNavigation() {
      const setOpen = (isOpen) => {
        dom.nav.classList.toggle('is-open', isOpen);
        dom.navToggle.setAttribute('aria-expanded', String(isOpen));
        syncNavToggleLabel();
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
        translate('load.error', 'تعذّر تحميل الأنظمة اللونية. شغّل الموقع عبر خادم محلي (وليس بفتح الملف مباشرة) وتأكد من وجود ملف color palettes.json بجانب index.html.'),
      ));
      state.hasLoadError = true;
      dom.panel.hidden = true;
      dom.toolbar.hidden = true;
    }

    /** يحدّث النصوص الثابتة التي يضبطها هذا الملف بنفسه (لا data-i18n) بلغة الصفحة. */
    function syncDynamicLabels() {
      dom.miniButton.textContent = translate('showcase.preview', PREVIEW_LABEL);
      dom.lightbox.root.setAttribute('aria-label', translate('showcase.preview_dialog', 'معاينة الصورة'));
      dom.lightbox.closeButton.setAttribute('aria-label', translate('showcase.preview_close', 'إغلاق المعاينة'));
      syncNavToggleLabel();
    }

    /**
     * يعيد رسم كل المحتوى المولَّد بلغة الصفحة الجديدة (النصوص الثابتة يتولاها i18n.js).
     * يحافظ على النظام النشط وصيغة اللون وعدد البطاقات الظاهرة.
     */
    function refreshLanguage() {
      closeMenu(false);
      syncDynamicLabels();
      buildSettingsMenu();
      syncCvdLabels();
      showExtractError(state.extractError);
      renderExtractedColors();
      if (state.hasLoadError) {
        renderLoadError();
        return;
      }
      if (state.basePalettes.length === 0) return;
      state.palettes = state.basePalettes.map(localizePalette);
      buildGrid();
      selectPalette(state.activeIndex);
    }

    /** يجهّز نظام اللغات: ينتظر languages.json ثم يشترك في تبديل اللغة. فشله غير حرج. */
    async function initLanguage() {
      if (!global.I18n) {
        log.warn('i18n.js غير محمّل: يبقى الموقع بالعربية.');
        return;
      }
      try {
        await global.I18n.init();
        global.I18n.onChange(refreshLanguage);
      } catch (languageError) {
        log.error('تعذّر تجهيز اللغات، سيبقى الموقع بالعربية:', languageError);
      }
    }

    /** نقطة البدء. */
    async function init() {
      document.querySelectorAll('.section-head, .rule-item, .showcase, .extract-card, .client-card, .all-palettes')
        .forEach((element) => element.classList.add('reveal'));
      document.documentElement.classList.add('js');
      await initLanguage();
      dom.image.addEventListener('error', handleShowcaseImageError);
      dom.moreButton?.addEventListener('click', showMoreCards);
      bindCopyButtons();
      bindPreview();
      bindSettingsMenu();
      bindExtraction();
      bindNavigation();
      bindScrollEffects();
      syncDynamicLabels();

      try {
        const { palettes, errors } = await fetchPalettes();
        errors.forEach(({ index, message }) => log.warn(`تم تخطي النظام رقم ${index + 1}: ${message}`));
        state.basePalettes = palettes;
        state.palettes = palettes.map(localizePalette);
        log.info(`تم تحميل ${palettes.length} نظام لوني`);
      } catch (loadError) {
        log.error('فشل تحميل الأنظمة اللونية:', loadError);
        renderLoadError();
        return;
      }

      state.colorFormat = restoreColorFormat();
      refreshMenuChecks();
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
    getWcagLevel, buildContrastReport, rgbToHsl, formatColor,
    buildScssSnippet, buildTailwindSnippet, buildJsonSnippet,
    extractDominantColors, validateImageFile, formatShare,
    EXPORT_FORMATS, COLOR_FORMATS, CVD_MODES, MAX_UPLOAD_BYTES,
    MIN_TEXT_CONTRAST, AAA_MIN_RATIO, AA_MIN_RATIO,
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

/**
 * ===== صفحة الهبوط (Landing) =====
 * عدّاد 60/30/10 · زر النظام العشوائي · إمالة المنصّة · إيقاف الحركة خارج الشاشة.
 * كتلة مستقلة لا تلمس منطق التطبيق أعلاه؛ تبدّل النظام بالنقر على تبويباته.
 */
(function (global) {
  'use strict';

  /* ---------- الثوابت ---------- */
  const LOG_PREFIX = '[Color palettes · landing]';
  const COUNT_DURATION_MS = 900;
  const COUNT_START_DELAY_MS = 300;
  const MAX_TILT_DEGREES = 4;
  const TILT_FULL_SCALE = 2;                       // يحوّل الإحداثي المعياري (0..1) إلى (-1..1)
  const TILT_RESET_DEGREES = '0deg';
  const OFFSCREEN_THRESHOLD = 0;
  const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
  const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)';
  const TAB_SELECTOR = '#palette-tablist [role="tab"]';

  const log = Object.freeze({
    warn: (...args) => console.warn(LOG_PREFIX, ...args),
    error: (...args) => console.error(LOG_PREFIX, ...args),
  });

  /* ---------- دوال نقية (قابلة للاختبار بـ Node) ---------- */

  /**
   * منحنى تباطؤ تكعيبي.
   * @param {number} progress من 0 إلى 1
   * @returns {number}
   */
  function easeOutCubic(progress) {
    const clamped = Math.min(1, Math.max(0, progress));
    return 1 - Math.pow(1 - clamped, 3);
  }

  /**
   * يختار فهرساً عشوائياً مختلفاً عن الحالي.
   * @param {number} total عدد العناصر (صحيح ≥ 1)
   * @param {number} currentIndex الفهرس الحالي (قد يكون -1 إن لم يُعرف)
   * @returns {number}
   * @throws {RangeError} إذا كان total غير صالح
   * @example pickRandomIndex(5, 2); // 0 أو 1 أو 3 أو 4
   */
  function pickRandomIndex(total, currentIndex) {
    if (!Number.isInteger(total) || total < 1) {
      throw new RangeError('عدد الأنظمة يجب أن يكون عدداً صحيحاً موجباً: ' + String(total));
    }
    const isCurrentValid = Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < total;
    if (!isCurrentValid) return Math.floor(Math.random() * total);
    if (total === 1) return currentIndex;
    const offset = 1 + Math.floor(Math.random() * (total - 1));
    return (currentIndex + offset) % total;
  }

  /**
   * ينقل إحداثيات المؤشر إلى زوايا إمالة.
   * @param {number} normalizedX 0..1 داخل القسم
   * @param {number} normalizedY 0..1 داخل القسم
   * @returns {{ tiltX: number, tiltY: number }} بالدرجات
   */
  function computeTilt(normalizedX, normalizedY) {
    const centeredX = (normalizedX - 0.5) * TILT_FULL_SCALE;
    const centeredY = (normalizedY - 0.5) * TILT_FULL_SCALE;
    return { tiltX: -centeredY * MAX_TILT_DEGREES, tiltY: centeredX * MAX_TILT_DEGREES };
  }

  /* ---------- دوال DOM ---------- */

  /** @returns {boolean} هل يفضّل المستخدم تقليل الحركة؟ */
  function prefersReducedMotion() {
    return global.matchMedia(REDUCED_MOTION_QUERY).matches;
  }

  /**
   * يحرّك رقماً من 0 إلى قيمته النهائية.
   * @param {HTMLElement} element عنصر يحمل data-count
   */
  function animateCounter(element) {
    const target = Number(element.dataset.count);
    if (!Number.isFinite(target)) {
      log.warn('قيمة data-count غير صالحة:', element.dataset.count);
      return;
    }
    element.textContent = '0';
    const startTime = global.performance.now() + COUNT_START_DELAY_MS;

    const step = (now) => {
      const progress = (now - startTime) / COUNT_DURATION_MS;
      element.textContent = String(Math.round(target * easeOutCubic(progress)));
      if (progress < 1) global.requestAnimationFrame(step);
    };
    global.requestAnimationFrame(step);
  }

  /** يشغّل العدّادات (تُترك الأرقام النهائية كما هي عند تقليل الحركة). */
  function initCounters() {
    if (prefersReducedMotion()) return;
    document.querySelectorAll('.hero [data-count]').forEach(animateCounter);
  }

  /** زر النظام العشوائي: ينقر تبويباً آخر ليتغيّر الموقع كله. */
  function initShuffleButton() {
    const button = document.getElementById('hero-shuffle');
    if (!button) return;

    button.addEventListener('click', () => {
      const tabs = Array.from(document.querySelectorAll(TAB_SELECTOR));
      if (tabs.length === 0) {
        log.warn('لا توجد تبويبات أنظمة بعد (لم يكتمل تحميل البيانات).');
        return;
      }
      const currentIndex = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
      tabs[pickRandomIndex(tabs.length, currentIndex)].click();
    });
  }

  /**
   * إمالة المنصّة مع المؤشر، مع تحديث واحد لكل إطار (rAF).
   * @param {HTMLElement} hero
   * @param {HTMLElement} stage
   */
  function initTilt(hero, stage) {
    const canTilt = global.matchMedia(FINE_POINTER_QUERY).matches && !prefersReducedMotion();
    if (!canTilt) return;

    stage.classList.add('has-tilt');
    let frameId = 0;
    let latestEvent = null;

    const applyTilt = () => {
      frameId = 0;
      const bounds = hero.getBoundingClientRect();
      const { tiltX, tiltY } = computeTilt(
        (latestEvent.clientX - bounds.left) / bounds.width,
        (latestEvent.clientY - bounds.top) / bounds.height,
      );
      stage.style.setProperty('--tilt-x', tiltX.toFixed(2) + 'deg');
      stage.style.setProperty('--tilt-y', tiltY.toFixed(2) + 'deg');
    };

    hero.addEventListener('pointermove', (event) => {
      latestEvent = event;
      if (!frameId) frameId = global.requestAnimationFrame(applyTilt);
    });
    hero.addEventListener('pointerleave', () => {
      stage.style.setProperty('--tilt-x', TILT_RESET_DEGREES);
      stage.style.setProperty('--tilt-y', TILT_RESET_DEGREES);
    });
  }

  /**
   * يوقف الحركات المستمرة عندما يكون القسم خارج الشاشة (توفير للبطارية والمعالج).
   * @param {HTMLElement} hero
   */
  function initOffscreenPause(hero) {
    if (!('IntersectionObserver' in global)) return;
    const observer = new IntersectionObserver(([entry]) => {
      hero.classList.toggle('is-offscreen', !entry.isIntersecting);
    }, { threshold: OFFSCREEN_THRESHOLD });
    observer.observe(hero);
  }

  /** نقطة البدء. */
  function init() {
    const hero = document.getElementById('hero');
    const stage = document.getElementById('hero-stage');
    if (!hero || !stage) {
      log.error('عناصر صفحة الهبوط غير موجودة (#hero / #hero-stage).');
      return;
    }
    initCounters();
    initShuffleButton();
    initTilt(hero, stage);
    initOffscreenPause(hero);
  }

  /* ---------- التشغيل / التصدير للاختبارات ---------- */
  const landingUtils = { easeOutCubic, pickRandomIndex, computeTilt };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports.landing = landingUtils;  // Node: يُضاف إلى تصدير الكتلة الرئيسية أعلاه
  } else {
    try {
      init();
    } catch (setupError) {
      log.error('فشل تجهيز صفحة الهبوط:', setupError);
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
