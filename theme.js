/* =========================================================
   Color palettes — الوضع المظلم
   يغيّر ألوان الهيكل المحايدة فقط (عبر data-theme على <html>)،
   ولا يلمس ألوان الأنظمة 60/30/10 ولا قسم الهبوط (انظر style.css).
   يُحمَّل داخل <head> دون defer لتفادي وميض الوضع الفاتح.
   ========================================================= */
(function initThemeModule(global) {
  'use strict';

  const STORAGE_KEY = 'color-palettes:theme';
  const THEME_LIGHT = 'light';
  const THEME_DARK = 'dark';
  const TOGGLE_ID = 'theme-toggle';
  const LOG_PREFIX = '[theme]';

  /** قيم وسوم <meta> لكل وضع. «only light» يطلب من المتصفح عدم التعتيم الإجباري. */
  const META_VALUES = Object.freeze({
    [THEME_LIGHT]: Object.freeze({ 'color-scheme': 'only light', 'theme-color': '#F7F8FA' }),
    [THEME_DARK]: Object.freeze({ 'color-scheme': 'dark', 'theme-color': '#0F1115' }),
  });

  /**
   * أي قيمة غير «dark» (فارغة أو تالفة) تعني الوضع الفاتح الافتراضي.
   * @param {unknown} value
   * @returns {'light'|'dark'}
   */
  function normalizeTheme(value) {
    return value === THEME_DARK ? THEME_DARK : THEME_LIGHT;
  }

  /**
   * متحكّم الوضع، تُحقن فيه التبعيات ليسهل اختباره.
   * @example createThemeController({ doc: document, getStorage: () => localStorage }).toggle();
   * @param {{ doc: Document, getStorage: () => Storage, logger?: Console }} dependencies
   */
  function createThemeController({ doc, getStorage, logger = console }) {
    let current = THEME_LIGHT;

    /** @returns {'light'|'dark'} الوضع المحفوظ */
    function readSaved() {
      try {
        return normalizeTheme(getStorage().getItem(STORAGE_KEY));
      } catch (storageError) {
        logger.debug(LOG_PREFIX, 'التخزين غير متاح للقراءة', storageError);
        return current;
      }
    }

    /** @param {'light'|'dark'} theme */
    function save(theme) {
      try {
        getStorage().setItem(STORAGE_KEY, theme);
      } catch (storageError) {
        logger.debug(LOG_PREFIX, 'التخزين غير متاح، لن يُحفظ الاختيار', storageError);
      }
    }

    /** يطبّق الوضع على الصفحة ووسوم meta وحالة الزر. @param {string} theme */
    function apply(theme) {
      current = normalizeTheme(theme);
      doc.documentElement.dataset.theme = current;
      Object.entries(META_VALUES[current]).forEach(([name, content]) => {
        doc.querySelector(`meta[name="${name}"]`)?.setAttribute('content', content);
      });
      doc.getElementById(TOGGLE_ID)?.setAttribute('aria-pressed', String(current === THEME_DARK));
    }

    /** يبدّل الوضع ويحفظه. */
    function toggle() {
      apply(current === THEME_DARK ? THEME_LIGHT : THEME_DARK);
      save(current);
    }

    /** يطبّق الوضع المحفوظ. */
    function restore() {
      apply(readSaved());
    }

    return { apply, toggle, restore };
  }

  /** يربط زر التذييل بعد اكتمال بناء الصفحة. */
  function bootstrap() {
    const doc = global.document;
    const controller = createThemeController({ doc, getStorage: () => global.localStorage });
    controller.restore();
    doc.addEventListener('DOMContentLoaded', () => {
      const button = doc.getElementById(TOGGLE_ID);
      if (!button) {
        console.error(LOG_PREFIX, 'زر الوضع المظلم غير موجود في الصفحة');
        return;
      }
      button.addEventListener('click', controller.toggle);
      controller.restore();
    });
    // عند الرجوع بزر «السابق» تُستعاد الصفحة من الذاكرة، فنزامنها مع آخر اختيار
    global.addEventListener('pageshow', controller.restore);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { normalizeTheme, createThemeController, STORAGE_KEY };
  } else {
    bootstrap();
  }
})(typeof window !== 'undefined' ? window : globalThis);
