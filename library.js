/**
 * Color palettes — منطق صفحة «مكتبة الألوان»
 *
 * الهيكل:
 *  1) الثوابت والمسجّل
 *  2) دوال الألوان والبحث النقية (قابلة للاختبار بـ Node)
 *  3) تحميل البيانات والتحقق منها (من colors library.json)
 *  4) دوال الواجهة (DOM)
 *  5) المتحكّم الرئيسي
 *
 * إضافة لون جديد = إضافة عنصر في colors library.json فقط، دون لمس هذا الملف.
 */
(function (global) {
  'use strict';

  /* =====================================================
   * 1) الثوابت والمسجّل
   * ===================================================== */

  const LOG_PREFIX = '[Color palettes · library]';
  const LIBRARY_URL = 'colors library.json';
  const PALETTES_URL = 'color palettes.json';
  const ACTIVE_PALETTE_KEY = 'color-palettes:active';   // نفس مفاتيح الصفحة الرئيسية
  const FORMAT_STORAGE_KEY = 'color-palettes:format';

  const WHITE = '#FFFFFF';
  const INK = '#111827';
  const MIN_TEXT_CONTRAST = 4.5;
  const DARKEN_STEP = 0.06;
  const MAX_DARKEN_STEPS = 16;

  const RGB_CHANNEL_MAX = 255;
  const HUE_MAX = 360;
  const PERCENT_MAX = 100;
  const HUE_SECTOR_DEGREES = 60;
  const HEX_SHORT_LENGTH = 3;
  const MIN_PARTIAL_HEX_LENGTH = 2;
  const WHEEL_STOP_STEP = 30;            // درجات بين كل لونين في تدرّج العجلة
  const WHEEL_RING_MID_RATIO = 0.395;    // نصف قطر منتصف الحلقة كنسبة من عرض العجلة (يطابق القناع في CSS)
  const INITIAL_VISIBLE_COUNT = 6;
  const LOAD_MORE_STEP = 6;
  const TOAST_DURATION_MS = 2200;
  const COPIED_FLASH_MS = 1400;
  const DEFAULT_HSL = Object.freeze({ h: 349, s: 100, l: 45 });

  const DEFAULT_FORMAT = 'hex';
  const COLOR_FORMATS = Object.freeze(['hex', 'rgb', 'hsl']);
  const INPUT_TYPE_AUTO = 'auto';
  const INPUT_TYPES = Object.freeze([INPUT_TYPE_AUTO, ...COLOR_FORMATS]);
  const FORMAT_LABELS = Object.freeze({ auto: 'تلقائي', hex: 'HEX', rgb: 'RGB', hsl: 'HSL' });

  const HEX_FULL_PATTERN = /^#?([0-9a-f]{6})$/i;
  const HEX_SHORT_PATTERN = /^#?([0-9a-f]{3})$/i;
  const HEX_PARTIAL_PATTERN = /^#?([0-9a-f]+)$/i;
  const HEX_STRICT_PATTERN = /^#[0-9a-f]{6}$/i;
  const NUMBER_PATTERN = /-?\d+(?:\.\d+)?/g;

  const HINT_DEFAULT = 'اكتب اسماً أو كوداً. «تلقائي» يتعرّف على الصيغة بنفسه.';
  const PLACEHOLDER_PARAM_PATTERN = /\{(\w+)\}/g;

  const log = Object.freeze({
    debug: (...args) => console.debug(LOG_PREFIX, ...args),
    info: (...args) => console.info(LOG_PREFIX, ...args),
    warn: (...args) => console.warn(LOG_PREFIX, ...args),
    error: (...args) => console.error(LOG_PREFIX, ...args),
  });

  /**
   * @typedef {{ name: string, hex: string, aliases?: string[] }} LibraryColor   aliases: أسماء بديلة يشملها البحث (الاسم العربي عند عرض لغة أخرى)
   * @typedef {{ r: number, g: number, b: number }} Rgb
   * @typedef {{ h: number, s: number, l: number }} Hsl
   */

  /* ---------- الترجمة ---------- */

  /**
   * يترجم مفتاحاً عبر i18n.js. إن لم يُحمَّل النظام أو غاب المفتاح يُستعمل النص العربي الاحتياطي،
   * فلا تنكسر الصفحة أبداً.
   * @param {string} key مفتاح في languages.json
   * @param {string} fallback النص العربي (يقبل {name} للمتغيّرات)
   * @param {Record<string, string|number>} [params]
   * @returns {string}
   * @example translate('lib.more_n', 'المزيد ({n})', { n: 12 }); // 'More (12)' بالإنجليزية
   */
  function translate(key, fallback, params = {}) {
    if (global.I18n) return global.I18n.t(key, fallback, params);
    return fallback.replace(PLACEHOLDER_PARAM_PATTERN, (match, name) => (name in params ? String(params[name]) : match));
  }

  /**
   * ألوان المكتبة بأسماء اللغة الحالية. الاسم العربي يبقى اسماً بديلاً حتى يعمل البحث باللغتين.
   * @param {LibraryColor[]} baseColors الألوان بأسمائها العربية الأصلية
   * @returns {LibraryColor[]}
   */
  function localizeColors(baseColors) {
    if (!global.I18n) return baseColors;
    return baseColors.map((color) => {
      const translatedName = global.I18n.getLibraryColorName(color.hex);
      return translatedName && translatedName !== color.name
        ? { ...color, name: translatedName, aliases: [color.name] }
        : color;
    });
  }

  /**
   * تسمية زر في عنصر التحكم المقسّم (تلقائي تُترجم؛ HEX/RGB/HSL أسماء تقنية ثابتة).
   * @param {string} value
   * @returns {string}
   */
  function getFormatLabel(value) {
    return value === INPUT_TYPE_AUTO ? translate('lib.type_auto', FORMAT_LABELS.auto) : FORMAT_LABELS[value];
  }

  /* =====================================================
   * 2) دوال الألوان والبحث النقية
   * ===================================================== */

  /**
   * يتحقق من كود HEX كامل بصيغة #RRGGBB.
   * @param {unknown} value
   * @returns {boolean}
   */
  function isStrictHex(value) {
    return typeof value === 'string' && HEX_STRICT_PATTERN.test(value.trim());
  }

  /**
   * يحوّل HEX (#RRGGBB) إلى RGB.
   * @param {string} hex
   * @returns {Rgb}
   * @throws {Error} إذا كان الكود غير صالح
   */
  function hexToRgb(hex) {
    if (!isStrictHex(hex)) throw new Error('كود HEX غير صالح: ' + String(hex));
    const digits = hex.trim().slice(1);
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
    };
  }

  /**
   * يحوّل RGB إلى HEX بأحرف كبيرة (القنوات تُقصّ إلى 0–255).
   * @param {Rgb} rgb
   * @returns {string}
   */
  function rgbToHex({ r, g, b }) {
    return '#' + [r, g, b]
      .map((channel) => Math.max(0, Math.min(RGB_CHANNEL_MAX, Math.round(channel))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }

  /**
   * يحوّل RGB إلى HSL: الصبغة بالدرجات، والتشبّع والإضاءة نسب مئوية صحيحة.
   * @param {Rgb} rgb
   * @returns {Hsl}
   * @example rgbToHsl({ r: 255, g: 0, b: 0 }); // { h: 0, s: 100, l: 50 }
   */
  function rgbToHsl({ r, g, b }) {
    const [red, green, blue] = [r, g, b].map((channel) => channel / RGB_CHANNEL_MAX);
    const max = Math.max(red, green, blue);
    const min = Math.min(red, green, blue);
    const delta = max - min;
    const lightness = (max + min) / 2;
    const toPercent = (fraction) => Math.round(fraction * PERCENT_MAX);
    if (delta === 0) return { h: 0, s: 0, l: toPercent(lightness) };

    const saturation = delta / (1 - Math.abs(2 * lightness - 1));
    let sector;
    if (max === red) sector = ((green - blue) / delta) % 6;
    else if (max === green) sector = (blue - red) / delta + 2;
    else sector = (red - green) / delta + 4;
    const degrees = sector * HUE_SECTOR_DEGREES;
    const hue = degrees < 0 ? degrees + HUE_MAX : degrees;
    return { h: Math.round(hue) % HUE_MAX, s: toPercent(saturation), l: toPercent(lightness) };
  }

  /**
   * يحوّل HSL إلى RGB.
   * @param {Hsl} hsl الصبغة 0–360، التشبّع والإضاءة 0–100
   * @returns {Rgb}
   * @example hslToRgb({ h: 120, s: 100, l: 50 }); // { r: 0, g: 255, b: 0 }
   */
  function hslToRgb({ h, s, l }) {
    const saturation = s / PERCENT_MAX;
    const lightness = l / PERCENT_MAX;
    const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
    const sector = (((h % HUE_MAX) + HUE_MAX) % HUE_MAX) / HUE_SECTOR_DEGREES;
    const second = chroma * (1 - Math.abs((sector % 2) - 1));
    const sectors = [
      [chroma, second, 0], [second, chroma, 0], [0, chroma, second],
      [0, second, chroma], [second, 0, chroma], [chroma, 0, second],
    ];
    const [red, green, blue] = sectors[Math.floor(sector) % sectors.length];
    const offset = lightness - chroma / 2;
    const toChannel = (value) => Math.round((value + offset) * RGB_CHANNEL_MAX);
    return { r: toChannel(red), g: toChannel(green), b: toChannel(blue) };
  }

  /** منسّقات الأكواد؛ إضافة صيغة = إضافة مفتاح هنا وفي COLOR_FORMATS. */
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
   * @param {string} hex
   * @param {'hex'|'rgb'|'hsl'} [format='hex']
   * @returns {string}
   * @throws {Error} إذا كان الكود أو الصيغة غير صالحين
   * @example formatColor('#E4002B', 'rgb'); // 'rgb(228, 0, 43)'
   */
  function formatColor(hex, format = DEFAULT_FORMAT) {
    if (!Object.prototype.hasOwnProperty.call(COLOR_FORMATTERS, format)) {
      throw new Error('صيغة لون غير مدعومة: ' + String(format));
    }
    return COLOR_FORMATTERS[format](hexToRgb(hex));
  }

  /**
   * السطوع النسبي حسب WCAG 2.x.
   * @param {string} hex
   * @returns {number}
   */
  function relativeLuminance(hex) {
    const { r, g, b } = hexToRgb(hex);
    const [lr, lg, lb] = [r, g, b].map((channel) => {
      const srgb = channel / RGB_CHANNEL_MAX;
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
   * الأبيض أو الحبر، أيّهما أوضح فوق الخلفية.
   * @param {string} backgroundHex
   * @returns {string}
   */
  function pickReadableOn(backgroundHex) {
    return contrastRatio(backgroundHex, WHITE) >= contrastRatio(backgroundHex, INK) ? WHITE : INK;
  }

  /**
   * يغمّق اللون تدريجياً حتى يصبح نصاً مقروءاً على الأبيض.
   * @param {string} colorHex
   * @returns {string}
   */
  function ensureReadableText(colorHex) {
    let candidate = colorHex.toUpperCase();
    for (let step = 0; step < MAX_DARKEN_STEPS; step += 1) {
      if (contrastRatio(candidate, WHITE) >= MIN_TEXT_CONTRAST) return candidate;
      const { r, g, b } = hexToRgb(candidate);
      const keep = 1 - DARKEN_STEP;
      candidate = rgbToHex({ r: r * keep, g: g * keep, b: b * keep });
    }
    return candidate;
  }

  /**
   * يطبّع نصاً عربياً للمقارنة: يوحّد الهمزات والياء والتاء المربوطة ويزيل التشكيل.
   * @param {string} text
   * @returns {string}
   */
  function normalizeText(text) {
    return String(text)
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .trim();
  }

  /**
   * يخمّن صيغة كود مُدخل.
   * @param {string} text
   * @returns {'hex'|'rgb'|'hsl'|null}
   */
  function detectCodeType(text) {
    const value = text.trim();
    if (/^rgba?\b/i.test(value)) return 'rgb';
    if (/^hsla?\b/i.test(value)) return 'hsl';
    if (HEX_FULL_PATTERN.test(value) || HEX_SHORT_PATTERN.test(value)) return 'hex';
    if ((value.match(NUMBER_PATTERN) || []).length === 3 && /^[\d\s.,%°()-]+$/.test(value)) return 'rgb';
    return null;
  }

  /**
   * @param {string} text
   * @returns {string|null}
   */
  function parseHexText(text) {
    const value = text.trim();
    const full = HEX_FULL_PATTERN.exec(value);
    if (full) return '#' + full[1].toUpperCase();
    const short = HEX_SHORT_PATTERN.exec(value);
    if (!short) return null;
    return '#' + short[1].split('').map((digit) => digit + digit).join('').toUpperCase();
  }

  /**
   * يستخرج ثلاثة أرقام ضمن حدود، أو null.
   * @param {string} text
   * @param {number[]} limits الحد الأعلى لكل رقم
   * @returns {number[]|null}
   */
  function parseTriple(text, limits) {
    const numbers = (text.match(NUMBER_PATTERN) || []).map(Number);
    if (numbers.length !== limits.length) return null;
    const isValid = numbers.every((value, index) => Number.isFinite(value) && value >= 0 && value <= limits[index]);
    return isValid ? numbers : null;
  }

  /**
   * يحوّل كوداً مكتوباً (HEX / RGB / HSL) إلى HEX، أو null إن لم يكن كوداً صالحاً.
   * @param {string} text
   * @param {'auto'|'hex'|'rgb'|'hsl'} [inputType='auto']
   * @returns {string|null}
   * @example parseColorInput('rgb(228, 0, 43)'); // '#E4002B'
   */
  function parseColorInput(text, inputType = INPUT_TYPE_AUTO) {
    if (typeof text !== 'string' || !text.trim()) return null;
    const type = inputType === INPUT_TYPE_AUTO ? detectCodeType(text) : inputType;
    if (type === 'hex') return parseHexText(text);
    if (type === 'rgb') {
      const channels = parseTriple(text, [RGB_CHANNEL_MAX, RGB_CHANNEL_MAX, RGB_CHANNEL_MAX]);
      return channels ? rgbToHex({ r: channels[0], g: channels[1], b: channels[2] }) : null;
    }
    if (type === 'hsl') {
      const parts = parseTriple(text, [HUE_MAX, PERCENT_MAX, PERCENT_MAX]);
      return parts ? rgbToHex(hslToRgb({ h: parts[0], s: parts[1], l: parts[2] })) : null;
    }
    return null;
  }

  /**
   * أقرب لون في المكتبة (مسافة مربعة في RGB).
   * @param {LibraryColor[]} colors
   * @param {string} hex
   * @returns {LibraryColor|null}
   */
  function findNearestColor(colors, hex) {
    if (colors.length === 0) return null;
    const target = hexToRgb(hex);
    let best = null;
    let bestDistance = Infinity;
    colors.forEach((color) => {
      const rgb = hexToRgb(color.hex);
      const distance = (rgb.r - target.r) ** 2 + (rgb.g - target.g) ** 2 + (rgb.b - target.b) ** 2;
      if (distance < bestDistance) { bestDistance = distance; best = color; }
    });
    return best;
  }

  /**
   * يبحث في المكتبة بالاسم أو بالكود. إن كان الكود صالحاً ولا يطابق لوناً تماماً يُعاد أقرب لون.
   * @param {LibraryColor[]} colors
   * @param {string} query
   * @param {'auto'|'hex'|'rgb'|'hsl'} [inputType='auto']
   * @returns {{ colors: LibraryColor[], isNearest: boolean, parsedHex: string|null }}
   */
  function searchColors(colors, query, inputType = INPUT_TYPE_AUTO) {
    const text = typeof query === 'string' ? query.trim() : '';
    if (!text) return { colors, isNearest: false, parsedHex: null };

    const needle = normalizeText(text);
    const parsedHex = parseColorInput(text, inputType);
    const partial = HEX_PARTIAL_PATTERN.exec(text);
    const canMatchPartialHex = !parsedHex && partial && partial[1].length >= MIN_PARTIAL_HEX_LENGTH
      && (inputType === INPUT_TYPE_AUTO || inputType === 'hex');
    const partialDigits = canMatchPartialHex ? partial[1].toUpperCase() : '';

    const matches = colors.filter((color) => {
      const names = [color.name, ...(color.aliases || [])];
      if (names.some((name) => normalizeText(name).includes(needle))) return true;
      if (parsedHex) return color.hex === parsedHex;
      return Boolean(partialDigits) && color.hex.slice(1).includes(partialDigits);
    });
    if (matches.length > 0 || !parsedHex) return { colors: matches, isNearest: false, parsedHex };

    const nearest = findNearestColor(colors, parsedHex);
    return { colors: nearest ? [nearest] : [], isNearest: Boolean(nearest), parsedHex };
  }

  /**
   * ألوان عجلة الألوان: ترس من الصبغات بتشبّع وسطوع معيّنين.
   * @param {number} saturation 0–100
   * @param {number} lightness 0–100
   * @returns {string[]} قائمة ألوان hsl()
   */
  function buildHueStops(saturation, lightness) {
    const stops = [];
    for (let hue = 0; hue <= HUE_MAX; hue += WHEEL_STOP_STEP) stops.push(`hsl(${hue}, ${saturation}%, ${lightness}%)`);
    return stops;
  }

  /**
   * الصبغة (بالدرجات مع عقارب الساعة من الأعلى) لنقطة بالنسبة لمركز العجلة.
   * @param {number} offsetX إزاحة أفقية عن المركز
   * @param {number} offsetY إزاحة رأسية عن المركز (للأسفل موجبة)
   * @returns {number} 0 إلى أقل من 360
   */
  function hueFromOffset(offsetX, offsetY) {
    const degrees = (Math.atan2(offsetX, -offsetY) * 180) / Math.PI;
    return Math.round((degrees + HUE_MAX) % HUE_MAX) % HUE_MAX;
  }

  /* =====================================================
   * 3) تحميل البيانات والتحقق منها
   * ===================================================== */

  /**
   * يحوّل JSON المكتبة إلى ألوان صالحة، ويتخطى العناصر الخاطئة دون إيقاف الباقي.
   * @param {unknown} data الكائن { colors: [...] } أو مصفوفة مباشرة
   * @returns {{ colors: LibraryColor[], errors: Array<{ index: number, message: string }> }}
   * @throws {Error} إذا لم تكن البنية قائمة ألوان
   */
  function normalizeLibrary(data) {
    const list = Array.isArray(data) ? data : data && data.colors;
    if (!Array.isArray(list)) throw new Error('الملف لا يحوي القائمة colors');

    const colors = [];
    const errors = [];
    list.forEach((raw, index) => {
      const name = raw && typeof raw.name === 'string' ? raw.name.trim() : '';
      if (!name) { errors.push({ index, message: 'الاسم مطلوب' }); return; }
      if (!isStrictHex(raw.hex)) { errors.push({ index, message: `كود HEX غير صالح (${String(raw.hex)})` }); return; }
      colors.push({ name, hex: raw.hex.trim().toUpperCase() });
    });
    return { colors, errors };
  }

  /**
   * يجلب مكتبة الألوان ويتحقق منها. يُمرَّر fetch كوسيط ليسهل اختباره.
   * @param {string} [url=LIBRARY_URL]
   * @param {typeof fetch} [fetchImpl]
   * @returns {Promise<{ colors: LibraryColor[], errors: Array<{ index: number, message: string }> }>}
   * @throws {Error} عند فشل الشبكة أو الاستجابة أو التحليل
   */
  async function fetchLibrary(url = LIBRARY_URL, fetchImpl = global.fetch) {
    const response = await fetchImpl(encodeURI(url), { cache: 'no-cache' });
    if (!response.ok) throw new Error(`تعذّر تحميل ${url} (HTTP ${response.status})`);
    const result = normalizeLibrary(await response.json());
    if (result.colors.length === 0) throw new Error('لا توجد ألوان صالحة في الملف');
    return result;
  }

  /* =====================================================
   * 4) دوال DOM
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
   * يبني عنصر تحكم مقسّماً (radiogroup) مع تنقّل بالأسهم يراعي RTL.
   * @param {HTMLElement} container
   * @param {string[]} values
   * @param {string} current
   * @param {(value: string) => void} onSelect
   * @returns {{ setValue: (value: string) => void, refreshLabels: () => void }}
   */
  function createSegmented(container, values, current, onSelect) {
    const buttons = values.map((value) => {
      const button = createElement('button', {
        type: 'button', role: 'radio', class: 'seg-btn' + (value === INPUT_TYPE_AUTO ? '' : ' is-latin'),
      }, getFormatLabel(value));
      button.dataset.value = value;
      return button;
    });

    /** يعيد كتابة نص كل زر بلغة الصفحة الحالية. */
    const refreshLabels = () => buttons.forEach((button) => { button.textContent = getFormatLabel(button.dataset.value); });

    const setValue = (value) => {
      buttons.forEach((button) => {
        const isOn = button.dataset.value === value;
        button.setAttribute('aria-checked', String(isOn));
        button.tabIndex = isOn ? 0 : -1;
      });
    };

    buttons.forEach((button, index) => {
      button.addEventListener('click', () => { setValue(button.dataset.value); onSelect(button.dataset.value); });
      button.addEventListener('keydown', (event) => {
        const isRtl = window.getComputedStyle(container).direction === 'rtl';
        const step = { ArrowRight: isRtl ? -1 : 1, ArrowLeft: isRtl ? 1 : -1, ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const target = buttons[(index + step + buttons.length) % buttons.length];
        target.focus();
        target.click();
      });
    });

    container.replaceChildren(...buttons);
    setValue(current);
    return { setValue, refreshLabels };
  }

  /**
   * يربط قائمة الجوال في الترويسة.
   * @returns {() => void} دالة تحدّث تسمية الزر بلغة الصفحة (تُستدعى عند تبديل اللغة)
   */
  function bindNavigation() {
    const toggle = document.getElementById('nav-toggle');
    const nav = document.getElementById('main-nav');
    if (!toggle || !nav) return () => {};
    const syncLabel = () => {
      const isOpen = nav.classList.contains('is-open');
      toggle.setAttribute('aria-label', isOpen ? translate('nav.close', 'إغلاق القائمة') : translate('nav.open', 'فتح القائمة'));
    };
    const setOpen = (isOpen) => {
      nav.classList.toggle('is-open', isOpen);
      toggle.setAttribute('aria-expanded', String(isOpen));
      syncLabel();
      toggle.replaceChildren(createIcon(isOpen ? 'i-close' : 'i-menu'));
    };
    toggle.addEventListener('click', () => setOpen(!nav.classList.contains('is-open')));
    nav.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => setOpen(false)));
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') setOpen(false); });
    return syncLabel;
  }

  /**
   * يطبّق النظام اللوني الذي اختاره الزائر في الصفحة الرئيسية (إن وُجد)،
   * فتبقى ألوان الأزرار والتمييز موحّدة بين الصفحتين. الفشل هنا غير حرج.
   * @param {typeof fetch} [fetchImpl]
   * @returns {Promise<void>}
   */
  async function applyStoredPalette(fetchImpl = global.fetch) {
    const savedId = readStorage(ACTIVE_PALETTE_KEY);
    if (!savedId) return;
    try {
      const response = await fetchImpl(encodeURI(PALETTES_URL), { cache: 'no-cache' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const { color_palettes: palettes } = await response.json();
      const match = (palettes || []).find((palette) => {
        const hexes = (palette.colors || []).slice(0, 3).map((color) => String(color.hex).slice(1).toLowerCase());
        return (palette.id || hexes.join('-')) === savedId;
      });
      if (!match) return;
      const [accent] = match.colors.slice(2, 3).map((color) => color.hex.toUpperCase());
      const root = document.documentElement.style;
      const [dominant, secondary] = match.colors.map((color) => color.hex.toUpperCase());
      root.setProperty('--c-dominant', dominant);
      root.setProperty('--c-secondary', secondary);
      root.setProperty('--c-accent', accent);
      root.setProperty('--c-on-dominant', pickReadableOn(dominant));
      root.setProperty('--c-on-secondary', pickReadableOn(secondary));
      root.setProperty('--c-on-accent', pickReadableOn(accent));
      root.setProperty('--c-accent-text', ensureReadableText(accent));
    } catch (paletteError) {
      log.warn('تعذّر تطبيق النظام اللوني المحفوظ:', paletteError);
    }
  }

  /* =====================================================
   * 5) المتحكّم الرئيسي
   * ===================================================== */

  /** التطبيق: يحتفظ بالحالة ويربط الأحداث. */
  function createApp() {
    const dom = {
      form: document.getElementById('search-form'),
      input: document.getElementById('search-input'),
      clear: document.getElementById('search-clear'),
      hint: document.getElementById('search-hint'),
      inputType: document.getElementById('input-type'),
      displayFormat: document.getElementById('display-format'),
      gridTitle: document.getElementById('grid-title'),
      grid: document.getElementById('color-grid'),
      empty: document.getElementById('empty-state'),
      moreButton: document.getElementById('more-btn'),
      moreLabel: document.getElementById('more-label'),
      loadError: document.getElementById('load-error'),
      wheel: document.getElementById('wheel'),
      wheelRing: document.getElementById('wheel-ring'),
      wheelMarker: document.getElementById('wheel-marker'),
      wheelCard: document.querySelector('.wheel-card'),
      hueRange: document.getElementById('hue-range'),
      satRange: document.getElementById('sat-range'),
      lightRange: document.getElementById('light-range'),
      hueOut: document.getElementById('hue-out'),
      satOut: document.getElementById('sat-out'),
      lightOut: document.getElementById('light-out'),
      resultCodes: document.getElementById('result-codes'),
      toast: document.getElementById('toast'),
      toastText: document.getElementById('toast-text'),
    };

    const state = {
      /** @type {LibraryColor[]} */ baseColors: [],     // الأسماء العربية الأصلية من JSON
      /** @type {LibraryColor[]} */ colors: [],         // بأسماء لغة الصفحة الحالية
      query: '',
      inputType: INPUT_TYPE_AUTO,
      /** @type {'hex'|'rgb'|'hsl'} */ displayFormat: DEFAULT_FORMAT,
      visibleCount: INITIAL_VISIBLE_COUNT,
      /** @type {{ colors: LibraryColor[], isNearest: boolean, parsedHex: string|null }} */
      results: { colors: [], isNearest: false, parsedHex: null },
      hsl: { ...DEFAULT_HSL },
      isDraggingWheel: false,
      toastTimer: 0,
      /** @type {{ inputType: { refreshLabels: () => void }|null, displayFormat: { refreshLabels: () => void }|null }} */
      segmented: { inputType: null, displayFormat: null },
      syncNavLabel: () => {},
    };

    /* ---------- النسخ والإشعارات ---------- */

    /**
     * @param {string} message
     * @param {string} [code]
     */
    function showToast(message, code = '') {
      dom.toastText.textContent = '';
      dom.toastText.append(message + ' ');
      if (code) dom.toastText.appendChild(createElement('span', { class: 'hex' }, code));
      dom.toast.classList.remove('is-error');
      dom.toast.hidden = false;
      window.clearTimeout(state.toastTimer);
      state.toastTimer = window.setTimeout(() => { dom.toast.hidden = true; }, TOAST_DURATION_MS);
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
     * @param {string} text
     * @returns {Promise<boolean>}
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
     * ينسخ كوداً ويُظهر النتيجة، ويوسم العنصر مؤقتاً.
     * @param {string} code
     * @param {HTMLElement|null} [flashTarget]
     * @returns {Promise<void>}
     */
    async function copyCode(code, flashTarget = null) {
      const copied = await writeToClipboard(code);
      if (!copied) {
        dom.toastText.textContent = translate('toast.copy_failed', 'تعذّر النسخ، انسخ الكود يدوياً');
        dom.toast.classList.add('is-error');
        dom.toast.hidden = false;
        return;
      }
      showToast(translate('toast.copied', 'تم نسخ الكود:'), code);
      if (flashTarget) {
        flashTarget.classList.add('is-copied');
        window.setTimeout(() => flashTarget.classList.remove('is-copied'), COPIED_FLASH_MS);
      }
    }

    /* ---------- البحث وقائمة المربعات ---------- */

    /** @returns {boolean} هل يوجد نص بحث؟ */
    function isSearching() {
      return state.query.trim().length > 0;
    }

    /** @returns {LibraryColor[]} الألوان الظاهرة الآن (الترقيم يُطبَّق عند عدم البحث فقط) */
    function getVisibleColors() {
      const { colors } = state.results;
      return isSearching() ? colors : colors.slice(0, state.visibleCount);
    }

    /**
     * مربع لون قابل للنسخ.
     * @param {LibraryColor} color
     * @param {string} [note]
     * @returns {HTMLButtonElement}
     */
    function createColorCard(color, note = '') {
      const code = formatColor(color.hex, state.displayFormat);
      const card = createElement('button', {
        type: 'button', class: 'color-card', 'data-format': state.displayFormat,
        'aria-label': translate('aria.copy', 'نسخ {name} {code}', { name: color.name, code }),
      });
      card.style.backgroundColor = color.hex;
      card.style.color = pickReadableOn(color.hex);

      const codeRow = createElement('span', { class: 'color-card-code' });
      codeRow.append(createElement('span', {}, code), createIcon('i-copy'));
      card.append(createElement('span', { class: 'color-card-name' }, color.name), codeRow);
      if (note) card.appendChild(createElement('span', { class: 'color-card-note' }, note));
      card.addEventListener('click', () => copyCode(code, card));
      return card;
    }

    /** @returns {string} ملاحظة «الأقرب» للمربع عند غياب تطابق تام */
    function getNearestNote() {
      return state.results.isNearest ? translate('lib.nearest_note', 'الأقرب إلى {hex}', { hex: state.results.parsedHex }) : '';
    }

    /** يحدّث زر «المزيد» وحالة الفراغ والعنوان. */
    function updateGridChrome() {
      const total = state.results.colors.length;
      const remaining = total - state.visibleCount;
      const canLoadMore = !isSearching() && remaining > 0;
      dom.moreButton.hidden = !canLoadMore;
      dom.moreLabel.textContent = canLoadMore ? translate('lib.more_n', 'المزيد ({n})', { n: remaining }) : translate('lib.more', 'المزيد');
      dom.empty.hidden = total > 0;
      dom.gridTitle.textContent = isSearching()
        ? translate('lib.grid_search', 'نتائج البحث ({n})', { n: total })
        : translate('lib.grid_all', 'الألوان ({n})', { n: total });
    }

    /**
     * يرسم المربعات من جديد.
     * @param {boolean} [animate=true] تشغيل حركة الدخول
     */
    function renderGrid(animate = true) {
      dom.grid.classList.toggle('is-static', !animate);
      const note = getNearestNote();
      dom.grid.replaceChildren(...getVisibleColors().map((color) => createColorCard(color, note)));
      updateGridChrome();
    }

    /** يُظهر ست ألوان إضافية دون إعادة رسم الموجود. */
    function showMore() {
      const previous = state.visibleCount;
      state.visibleCount += LOAD_MORE_STEP;
      dom.grid.classList.remove('is-static');
      const added = state.results.colors.slice(previous, state.visibleCount).map((color) => createColorCard(color));
      dom.grid.append(...added);
      updateGridChrome();
      if (dom.moreButton.hidden && added[0]) added[0].focus();
    }

    /**
     * رسالة الحالة تحت خانة البحث.
     * @returns {string}
     */
    function buildHint() {
      const { colors, isNearest, parsedHex } = state.results;
      if (!isSearching()) return translate('lib.hint_default', HINT_DEFAULT);
      if (isNearest) return translate('lib.hint_nearest', 'لا يوجد تطابق تام مع {hex}، وهذا أقرب لون في المكتبة.', { hex: parsedHex });
      if (colors.length === 0) return translate('lib.hint_none', 'لا توجد نتائج.');
      return colors.length === 1
        ? translate('lib.hint_one', '{n} نتيجة.', { n: colors.length })
        : translate('lib.hint_many', '{n} نتائج.', { n: colors.length });
    }

    /** يعيد حساب النتائج حسب النص ونوع الكود ثم يرسم. */
    function runSearch() {
      state.results = searchColors(state.colors, state.query, state.inputType);
      state.visibleCount = INITIAL_VISIBLE_COUNT;
      dom.clear.hidden = !isSearching();
      dom.hint.textContent = buildHint();
      renderGrid();
    }

    /** @param {string} format */
    function setDisplayFormat(format) {
      if (!COLOR_FORMATS.includes(format)) {
        log.error('صيغة عرض غير معروفة:', format);
        return;
      }
      state.displayFormat = format;
      writeStorage(FORMAT_STORAGE_KEY, format);
      renderGrid(false);
      renderResult();
    }

    /** @param {string} type */
    function setInputType(type) {
      if (!INPUT_TYPES.includes(type)) {
        log.error('نوع إدخال غير معروف:', type);
        return;
      }
      state.inputType = type;
      runSearch();
    }

    /** يربط خانة البحث وأزرار الصيغ وزر المزيد. */
    function bindLibrary() {
      const savedFormat = readStorage(FORMAT_STORAGE_KEY);
      state.displayFormat = COLOR_FORMATS.includes(savedFormat) ? savedFormat : DEFAULT_FORMAT;

      state.segmented.inputType = createSegmented(dom.inputType, INPUT_TYPES, state.inputType, setInputType);
      state.segmented.displayFormat = createSegmented(dom.displayFormat, COLOR_FORMATS, state.displayFormat, setDisplayFormat);

      dom.input.addEventListener('input', () => { state.query = dom.input.value; runSearch(); });
      dom.form.addEventListener('submit', (event) => event.preventDefault());
      dom.clear.addEventListener('click', () => {
        dom.input.value = '';
        state.query = '';
        runSearch();
        dom.input.focus();
      });
      dom.moreButton.addEventListener('click', showMore);
    }

    /* ---------- عجلة الألوان ---------- */

    /** @returns {string} HEX اللون الحالي في العجلة */
    function getWheelHex() {
      return rgbToHex(hslToRgb(state.hsl));
    }

    /** يحدّث عناصر الأكواد الثلاثة في المربع الكبير. */
    function renderResult() {
      const hex = getWheelHex();
      dom.wheelCard.style.setProperty('--result-bg', hex);
      dom.wheelCard.style.setProperty('--result-ink', pickReadableOn(hex));
      dom.resultCodes.querySelectorAll('.result-code').forEach((button) => {
        const code = formatColor(hex, button.dataset.kind);
        button.querySelector('.code-text').textContent = code;
        button.dataset.code = code;
        button.setAttribute('aria-label', translate('aria.copy_kind', 'نسخ {kind} {code}', { kind: button.dataset.kind.toUpperCase(), code }));
      });
    }

    /** يبني أزرار HEX / RGB / HSL مرة واحدة. */
    function buildResultCodes() {
      const buttons = COLOR_FORMATS.map((kind) => {
        const button = createElement('button', { type: 'button', class: 'result-code' });
        button.dataset.kind = kind;
        const main = createElement('span', { class: 'code-main' });
        main.append(createElement('span', { class: 'code-text' }), createIcon('i-copy'));
        button.append(createElement('span', { class: 'code-kind' }, kind.toUpperCase()), main);
        button.addEventListener('click', () => copyCode(button.dataset.code, button));
        return button;
      });
      dom.resultCodes.replaceChildren(...buttons);
    }

    /** يحدّث العجلة والأشرطة والمربع الكبير من الحالة الحالية. */
    function renderWheel() {
      const { h, s, l } = state.hsl;
      const hex = getWheelHex();

      dom.wheelRing.style.background = `conic-gradient(from 0deg, ${buildHueStops(s, l).join(', ')})`;
      const radians = (h * Math.PI) / 180;
      dom.wheelMarker.style.left = `${50 + Math.sin(radians) * WHEEL_RING_MID_RATIO * PERCENT_MAX}%`;
      dom.wheelMarker.style.top = `${50 - Math.cos(radians) * WHEEL_RING_MID_RATIO * PERCENT_MAX}%`;
      dom.wheelMarker.style.setProperty('--marker-bg', `hsl(${h}, ${s}%, ${l}%)`);

      dom.hueRange.value = String(h);
      dom.satRange.value = String(s);
      dom.lightRange.value = String(l);
      dom.hueOut.textContent = `${h}°`;
      dom.satOut.textContent = `${s}%`;
      dom.lightOut.textContent = `${l}%`;

      dom.hueRange.style.setProperty('--track', `linear-gradient(to right, ${buildHueStops(s, l).join(', ')})`);
      dom.satRange.style.setProperty('--track', `linear-gradient(to right, hsl(${h}, 0%, ${l}%), hsl(${h}, 100%, ${l}%))`);
      dom.lightRange.style.setProperty('--track', `linear-gradient(to right, hsl(${h}, ${s}%, 0%), hsl(${h}, ${s}%, 50%), hsl(${h}, ${s}%, 100%))`);
      [dom.hueRange, dom.satRange, dom.lightRange].forEach((range) => range.style.setProperty('--thumb', hex));

      renderResult();
    }

    /**
     * @param {Partial<Hsl>} patch
     */
    function updateHsl(patch) {
      state.hsl = { ...state.hsl, ...patch };
      renderWheel();
    }

    /**
     * يحوّل موضع المؤشر على العجلة إلى صبغة.
     * @param {PointerEvent} event
     */
    function updateHueFromPointer(event) {
      const bounds = dom.wheel.getBoundingClientRect();
      const offsetX = event.clientX - (bounds.left + bounds.width / 2);
      const offsetY = event.clientY - (bounds.top + bounds.height / 2);
      updateHsl({ h: hueFromOffset(offsetX, offsetY) });
    }

    /** يربط السحب على العجلة والأشرطة الثلاثة. */
    function bindWheel() {
      buildResultCodes();

      dom.wheel.addEventListener('pointerdown', (event) => {
        state.isDraggingWheel = true;
        dom.wheel.setPointerCapture(event.pointerId);
        updateHueFromPointer(event);
      });
      dom.wheel.addEventListener('pointermove', (event) => { if (state.isDraggingWheel) updateHueFromPointer(event); });
      ['pointerup', 'pointercancel'].forEach((type) => dom.wheel.addEventListener(type, () => { state.isDraggingWheel = false; }));

      dom.hueRange.addEventListener('input', () => updateHsl({ h: Number(dom.hueRange.value) }));
      dom.satRange.addEventListener('input', () => updateHsl({ s: Number(dom.satRange.value) }));
      dom.lightRange.addEventListener('input', () => updateHsl({ l: Number(dom.lightRange.value) }));
      renderWheel();
    }

    /** رسالة واضحة عند فشل تحميل المكتبة (التفاصيل تذهب إلى وحدة التحكم). */
    function renderLoadError() {
      dom.loadError.hidden = false;
      dom.empty.hidden = true;
      dom.moreButton.hidden = true;
      dom.form.hidden = true;
    }

    /**
     * يعيد رسم النصوص المولَّدة بلغة الصفحة الجديدة (النصوص الثابتة يتولاها i18n.js).
     * يبقي نص البحث وعدد المربعات الظاهرة كما هما.
     */
    function refreshLanguage() {
      state.syncNavLabel();
      state.segmented.inputType?.refreshLabels();
      state.segmented.displayFormat?.refreshLabels();
      renderResult();
      if (state.baseColors.length === 0) return;
      state.colors = localizeColors(state.baseColors);
      state.results = searchColors(state.colors, state.query, state.inputType);
      dom.hint.textContent = buildHint();
      renderGrid(false);
    }

    /** يجهّز نظام اللغات: ينتظر languages.json ثم يشترك في تبديل اللغة. فشله غير حرج. */
    async function initLanguage() {
      if (!global.I18n) {
        log.warn('i18n.js غير محمّل: تبقى الصفحة بالعربية.');
        return;
      }
      try {
        await global.I18n.init();
        global.I18n.onChange(refreshLanguage);
      } catch (languageError) {
        log.error('تعذّر تجهيز اللغات، ستبقى الصفحة بالعربية:', languageError);
      }
    }

    /** نقطة البدء. */
    async function init() {
      await initLanguage();
      state.syncNavLabel = bindNavigation();
      state.syncNavLabel();
      bindWheel();
      bindLibrary();
      applyStoredPalette();

      try {
        const { colors, errors } = await fetchLibrary();
        errors.forEach(({ index, message }) => log.warn(`تم تخطي اللون رقم ${index + 1}: ${message}`));
        state.baseColors = colors;
        state.colors = localizeColors(colors);
        log.info(`تم تحميل ${colors.length} لوناً`);
      } catch (loadError) {
        log.error('فشل تحميل مكتبة الألوان:', loadError);
        renderLoadError();
        return;
      }
      runSearch();
    }

    return { init };
  }

  /* =====================================================
   * التشغيل / التصدير للاختبارات
   * ===================================================== */

  const libraryUtils = {
    hexToRgb, rgbToHex, rgbToHsl, hslToRgb, formatColor,
    pickReadableOn, normalizeText, detectCodeType, parseColorInput,
    findNearestColor, searchColors, buildHueStops, hueFromOffset,
    normalizeLibrary, fetchLibrary,
    COLOR_FORMATS, INPUT_TYPES,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = libraryUtils;          // Node (الاختبارات)
  } else {
    global.ColorLibrary = libraryUtils;
    try {
      createApp().init().catch((initError) => log.error('فشل تشغيل الصفحة:', initError));
    } catch (setupError) {
      log.error('فشل تجهيز الصفحة:', setupError);
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
