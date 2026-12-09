/**
 * Color palettes — منطق صفحة «المدونة»
 *
 * المحتوى ثابت في HTML (أفضل للأرشفة)، وهذا الملف يتولى فقط:
 *  1) قائمة الجوال
 *  2) تجهيز نظام اللغات
 *  3) تطبيق النظام اللوني الذي اختاره الزائر في الصفحة الرئيسية
 */
(function (global) {
  'use strict';

  /* =====================================================
   * 1) الثوابت والمسجّل
   * ===================================================== */

  const LOG_PREFIX = '[Color palettes · blog]';
  const PALETTES_URL = 'color palettes.json';
  const ACTIVE_PALETTE_KEY = 'color-palettes:active';   // نفس مفتاح الصفحة الرئيسية
  const WHITE = '#FFFFFF';
  const INK = '#111827';
  const MIN_TEXT_CONTRAST = 4.5;
  const DARKEN_STEP = 0.06;
  const MAX_DARKEN_STEPS = 16;
  const RGB_CHANNEL_MAX = 255;
  const HEX_PATTERN = /^#[0-9a-f]{6}$/i;
  const PALETTE_COLOR_COUNT = 3;

  const log = Object.freeze({
    warn: (...args) => console.warn(LOG_PREFIX, ...args),
    error: (...args) => console.error(LOG_PREFIX, ...args),
  });

  /* =====================================================
   * 2) دوال الألوان النقية
   * ===================================================== */

  /**
   * @param {string} hex بصيغة #RRGGBB
   * @returns {number[]} [r, g, b]
   * @throws {Error} إذا كان الكود غير صالح
   */
  function hexToChannels(hex) {
    if (!HEX_PATTERN.test(hex)) throw new Error('كود HEX غير صالح: ' + String(hex));
    return [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  }

  /**
   * @param {number[]} channels [r, g, b]
   * @returns {string}
   */
  function channelsToHex(channels) {
    return '#' + channels
      .map((value) => Math.max(0, Math.min(RGB_CHANNEL_MAX, Math.round(value))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }

  /**
   * السطوع النسبي حسب WCAG 2.x.
   * @param {string} hex
   * @returns {number}
   */
  function relativeLuminance(hex) {
    const [red, green, blue] = hexToChannels(hex).map((channel) => {
      const srgb = channel / RGB_CHANNEL_MAX;
      return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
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
      candidate = channelsToHex(hexToChannels(candidate).map((value) => value * (1 - DARKEN_STEP)));
    }
    return candidate;
  }

  /**
   * معرّف النظام كما تشتقه الصفحة الرئيسية: أكواد HEX الثلاثة صغيرة بينها شرطة.
   * @param {{ id?: string, colors?: Array<{ hex: string }> }} palette
   * @returns {string}
   */
  function derivePaletteId(palette) {
    const hexes = (palette.colors || []).slice(0, PALETTE_COLOR_COUNT).map((color) => String(color.hex).slice(1).toLowerCase());
    return palette.id || hexes.join('-');
  }

  /* =====================================================
   * 3) دوال الصفحة (DOM)
   * ===================================================== */

  /**
   * @param {string} key
   * @returns {string|null}
   */
  function readStorage(key) {
    try {
      return global.localStorage.getItem(key);
    } catch (storageError) {
      return null;
    }
  }

  /**
   * @param {string} key
   * @param {string} fallback
   * @returns {string}
   */
  function translate(key, fallback) {
    return global.I18n ? global.I18n.t(key, fallback) : fallback;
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
   * يربط قائمة الجوال.
   * @returns {() => void} دالة تحدّث تسمية الزر عند تبديل اللغة
   */
  function bindNavigation() {
    const toggle = document.getElementById('nav-toggle');
    const nav = document.getElementById('main-nav');
    if (!toggle || !nav) {
      log.warn('عناصر القائمة غير موجودة.');
      return () => {};
    }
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
   * يطبّق النظام اللوني المحفوظ من الصفحة الرئيسية. الفشل هنا غير حرج.
   * @returns {Promise<void>}
   */
  async function applyStoredPalette() {
    const savedId = readStorage(ACTIVE_PALETTE_KEY);
    if (!savedId) return;
    try {
      const response = await global.fetch(encodeURI(PALETTES_URL), { cache: 'no-cache' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const { color_palettes: palettes } = await response.json();
      const match = (palettes || []).find((palette) => derivePaletteId(palette) === savedId);
      if (!match) return;

      const [dominant, secondary, accent] = match.colors.slice(0, PALETTE_COLOR_COUNT).map((color) => color.hex.toUpperCase());
      const root = document.documentElement.style;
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

  /**
   * ينتظر languages.json ويشترك في تبديل اللغة. فشله غير حرج.
   * @param {() => void} onLanguageChange
   * @returns {Promise<void>}
   */
  async function initLanguage(onLanguageChange) {
    if (!global.I18n) {
      log.warn('i18n.js غير محمّل: تبقى الصفحة بالعربية.');
      return;
    }
    try {
      await global.I18n.init();
      global.I18n.onChange(onLanguageChange);
    } catch (languageError) {
      log.error('تعذّر تجهيز اللغات، ستبقى الصفحة بالعربية:', languageError);
    }
  }

  /** نقطة البدء. */
  async function init() {
    let syncNavLabel = () => {};
    await initLanguage(() => syncNavLabel());
    syncNavLabel = bindNavigation();
    syncNavLabel();
    applyStoredPalette();
  }

  /* =====================================================
   * التشغيل / التصدير للاختبارات
   * ===================================================== */

  const blogUtils = { hexToChannels, channelsToHex, contrastRatio, pickReadableOn, ensureReadableText, derivePaletteId };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = blogUtils;             // Node (الاختبارات)
  } else {
    init().catch((initError) => log.error('فشل تشغيل صفحة المدونة:', initError));
  }
})(typeof window !== 'undefined' ? window : globalThis);
