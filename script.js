/**
 * Color palettes — منطق التفاعل
 *
 * الهيكل:
 *  1) الثوابت وبيانات الأنظمة اللونية
 *  2) دوال الألوان النقية (قابلة للاختبار بـ Node)
 *  3) دوال العرض (DOM)
 *  4) المتحكّم الرئيسي
 */
(function (global) {
  'use strict';

  /* =====================================================
   * 1) الثوابت والبيانات
   * ===================================================== */

  const HEX_PATTERN = /^#([0-9a-f]{6})$/i;
  const WHITE = '#FFFFFF';
  const INK = '#111827';
  const MIN_TEXT_CONTRAST = 4.5;          // WCAG AA للنص العادي
  const DARKEN_STEP = 0.06;               // خطوة التغميق عند تحسين القراءة
  const MAX_DARKEN_STEPS = 16;
  const TOAST_DURATION_MS = 2200;
  const COPIED_FLASH_MS = 1400;
  const IMAGE_SWAP_MS = 220;
  const REVEAL_THRESHOLD = 0.12;
  const STORAGE_KEY = 'color-palettes:active';
  const IMAGES_DIR = 'images/';
  const PREVIEW_LABEL = 'معاينة';

  /** الأدوار الثلاثة بترتيب النسب */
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
   * ملاحظة: حقل image هو اسم الملف كما هو داخل مجلد images (بما فيه المسافات والامتداد).
   */

  /** @type {ReadonlyArray<Palette>} الأنظمة الستة (الأكواد من ملف color palettes.json) */
  const PALETTES = Object.freeze([
    {
      id: 'white-blue-red',
      title: 'أبيض وأزرق فاتح مع لمسة أحمر لافت',
      shortName: 'أبيض • أزرق فاتح • أحمر',
      description: 'تباين نقي يمنح إحساساً بالحيوية والوضوح، مثالي للمنتجات الرياضية والتطبيقات الحديثة.',
      product: 'سماعات لاسلكية (NAGAM)',
      image: 'screen_1 White.jpg',
      imageAlt: 'سماعات لاسلكية بعلبة زرقاء فاتحة وسدادات حمراء على خلفية بيضاء',
      colors: [
        { role: 'أساسي', percentage: 60, name: 'أبيض', hex: '#F2F4F7' },
        { role: 'ثانوي', percentage: 30, name: 'أزرق فاتح', hex: '#B7D0E2' },
        { role: 'لافت', percentage: 10, name: 'أحمر', hex: '#E4002B' },
      ],
    },
    {
      id: 'sandy-olive-yellow',
      title: 'رملي وزيتي مع لمسة أصفر فاقع لافت',
      shortName: 'رملي • زيتي • أصفر',
      description: 'تناغم طبيعي دافئ يجمع بين هدوء الرمل وعمق الزيتي مع إشراقة الأصفر لإبراز التفاصيل.',
      product: 'سماعات لاسلكية (NAGAM)',
      image: 'screen_2 Brown.jpg',
      imageAlt: 'سماعات لاسلكية بعلبة زيتية وسدادات صفراء على خلفية رملية',
      colors: [
        { role: 'أساسي', percentage: 60, name: 'رملي', hex: '#D8C6A5' },
        { role: 'ثانوي', percentage: 30, name: 'زيتي', hex: '#6E7353' },
        { role: 'لافت', percentage: 10, name: 'أصفر فاقع', hex: '#FFD21F' },
      ],
    },
    {
      id: 'gray-black-orange',
      title: 'رمادي غامق وأسود هادئ مع لمسة برتقالي فاقع لافت',
      shortName: 'رمادي • أسود • برتقالي',
      description: 'طابع تقني احترافي يرتكز على درجات الفحم الهادئة مع ومضة برتقالية جريئة للتوجيه والتنبيه.',
      product: 'سماعات لاسلكية (NAGAM)',
      image: 'screen_3 Grey.jpg',
      imageAlt: 'سماعات لاسلكية بعلبة سوداء وسدادات برتقالية على خلفية رمادية غامقة',
      colors: [
        { role: 'أساسي', percentage: 60, name: 'رمادي غامق', hex: '#5E6266' },
        { role: 'ثانوي', percentage: 30, name: 'أسود هادئ', hex: '#2B2E30' },
        { role: 'لافت', percentage: 10, name: 'برتقالي فاقع', hex: '#FF5F00' },
      ],
    },
    {
      id: 'blue-white-gold',
      title: 'أزرق وأبيض مع لمسة أصفر غامق لافت',
      shortName: 'أزرق • أبيض • أصفر غامق',
      description: 'هوية كلاسيكية موثوقة تدمج رصانة الأزرق ونظافة الأبيض مع لمسة ذهبية دافئة.',
      product: 'سماعات لاسلكية (NAGAM)',
      image: 'screen_4 Blue.jpg',
      imageAlt: 'سماعات لاسلكية بعلبة بيضاء وسدادات صفراء على خلفية زرقاء',
      colors: [
        { role: 'أساسي', percentage: 60, name: 'أزرق', hex: '#345995' },
        { role: 'ثانوي', percentage: 30, name: 'أبيض', hex: '#F5F6F8' },
        { role: 'لافت', percentage: 10, name: 'أصفر غامق', hex: '#FFB000' },
      ],
    },
    {
      id: 'cream-brown-green',
      title: 'كريمي وبني غامق مع لمسة أخضر فاقع لافت',
      shortName: 'كريمي • بني • أخضر',
      description: 'مزيج عضوي أنيق يوازن بين نعومة الكريمي وفخامة البني مع حيوية الأخضر الفاقع.',
      product: 'سماعات لاسلكية (NAGAM)',
      image: 'screen_5 Dark Brown.jpg',
      imageAlt: 'سماعات لاسلكية بعلبة بنية وسدادات خضراء على خلفية كريمية',
      colors: [
        { role: 'أساسي', percentage: 60, name: 'كريمي', hex: '#EFECE1' },
        { role: 'ثانوي', percentage: 30, name: 'بني غامق', hex: '#4A352A' },
        { role: 'لافت', percentage: 10, name: 'أخضر فاقع', hex: '#1FD15A' },
      ],
    },
    {
      id: 'black-silver-pink',
      title: 'أسود وفضي مع لمسة زهري فاقع لافت',
      shortName: 'أسود • فضي • زهري',
      description: 'مظهر عصري فاخر يجمع بين عمق الأسود ولمعان الفضي مع نبض زهري فاقع يخطف الأنظار.',
      product: 'سماعات لاسلكية (NAGAM)',
      image: 'screen_6 Black.jpg',
      imageAlt: 'سماعات لاسلكية بعلبة فضية وسدادات زهرية على خلفية سوداء',
      colors: [
        { role: 'أساسي', percentage: 60, name: 'أسود', hex: '#1A1E1D' },
        { role: 'ثانوي', percentage: 30, name: 'فضي', hex: '#C8C9C7' },
        { role: 'لافت', percentage: 10, name: 'زهري فاقع', hex: '#FF3B5C' },
      ],
    },
  ]);

  /**
   * يبني مسار صورة النظام. يرمّز اسم الملف حتى تعمل الأسماء التي تحوي مسافات
   * (مثل "screen_1 White.jpg" ← "screen_1%20White.jpg").
   * @param {Palette} palette
   * @returns {string}
   */
  function getImageUrl(palette) {
    return IMAGES_DIR + encodeURIComponent(palette.image);
  }

  /* =====================================================
   * 2) دوال الألوان النقية
   * ===================================================== */

  /**
   * يحوّل كود HEX إلى مكوّنات RGB.
   * @param {string} hex مثل "#E4002B"
   * @returns {{ r: number, g: number, b: number }}
   * @throws {Error} إذا كان الكود غير صالح
   */
  function hexToRgb(hex) {
    if (typeof hex !== 'string' || !HEX_PATTERN.test(hex.trim())) {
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

  /* =====================================================
   * 3) دوال DOM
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
   * 4) المتحكّم الرئيسي
   * ===================================================== */

  /** التطبيق: يحتفظ بالحالة ويربط الأحداث. */
  function createApp() {
    const dom = {
      root: document.documentElement,
      tablist: document.getElementById('palette-tablist'),
      panel: document.getElementById('showcase-panel'),
      grid: document.getElementById('palette-grid'),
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

    const state = { activeIndex: 0, toastTimer: 0, swapTimer: 0 };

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
        console.warn('تعذّر النسخ عبر Clipboard API، سيتم استخدام الطريقة البديلة:', primaryError);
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
        console.error('فشل النسخ البديل:', legacyError);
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
      PALETTES.forEach((palette, index) => {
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
      const lastIndex = PALETTES.length - 1;
      const moves = {
        ArrowRight: index - 1, ArrowLeft: index + 1,
        Home: 0, End: lastIndex,
      };
      if (!(event.key in moves)) return;
      event.preventDefault();
      const target = (moves[event.key] + PALETTES.length) % PALETTES.length;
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
      palette.colors.forEach((color, index) => {
        const segment = createElement('button', {
          type: 'button', class: 'ratio-seg',
          'aria-label': `${color.percentage}% ${color.name} — نسخ ${color.hex}`,
          title: color.hex,
        });
        segment.style.flexBasis = color.percentage + '%';
        segment.style.backgroundColor = color.hex;
        segment.style.color = buildCssVariables(palette)['--c-on-' + ROLES[index].key];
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

    /** يرسم شبكة الأنظمة الستة. */
    function renderGrid() {
      dom.grid.replaceChildren();
      PALETTES.forEach((palette, index) => {
        const isActive = index === state.activeIndex;
        const card = createElement('button', {
          type: 'button', class: 'palette-card', 'aria-pressed': String(isActive),
        });

        const thumb = createElement('span', { class: 'palette-thumb' });
        thumb.appendChild(createElement('img', {
          src: getImageUrl(palette), alt: palette.imageAlt, loading: 'lazy', width: '992', height: '1071',
        }));

        const head = createElement('span', { class: 'palette-card-head' });
        head.appendChild(createElement('h4', {}, palette.shortName));
        if (isActive) head.appendChild(createElement('span', { class: 'palette-active-tag' }, 'نشط'));

        const foot = createElement('span', { class: 'palette-card-foot' });
        foot.append(
          createElement('span', {}, 'معاينة النظام'),
          createElement('span', { class: 'mono' }, palette.colors.map((c) => c.hex).join(' ')),
        );
        card.append(thumb, head, createMiniBar(palette), foot);
        card.addEventListener('click', () => {
          selectPalette(index);
          document.getElementById('palette-tablist').scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        dom.grid.appendChild(card);
      });
    }

    /**
     * يبدّل صورة المنتج بانتقال لطيف.
     * @param {Palette} palette
     */
    function swapImage(palette) {
      const nextSrc = getImageUrl(palette);
      dom.image.alt = palette.imageAlt;
      if (dom.image.getAttribute('src') === nextSrc) return;
      window.clearTimeout(state.swapTimer);
      dom.image.classList.add('is-swapping');
      state.swapTimer = window.setTimeout(() => {
        dom.image.src = nextSrc;
        dom.image.classList.remove('is-swapping');
      }, IMAGE_SWAP_MS);
    }

    /* ---------- التحديد ---------- */

    /**
     * يحفظ آخر اختيار (اختياري: يتجاهل غياب التخزين).
     * @param {string} id
     */
    function persist(id) {
      try { window.localStorage.setItem(STORAGE_KEY, id); } catch (storageError) { /* التخزين غير متاح */ }
    }

    /** يقرأ آخر نظام محفوظ. @returns {number} */
    function restoreIndex() {
      try {
        const savedId = window.localStorage.getItem(STORAGE_KEY);
        const index = PALETTES.findIndex((palette) => palette.id === savedId);
        return index >= 0 ? index : 0;
      } catch (storageError) {
        return 0;
      }
    }

    /**
     * يطبّق نظاماً لونياً على كامل الموقع.
     * @param {number} index
     */
    function selectPalette(index) {
      const palette = PALETTES[index];
      if (!palette) {
        console.error('نظام لوني غير موجود، الفهرس:', index);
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
      renderTabs();
      renderRuleStack(palette);
      renderRatioBar(palette);
      renderSwatches(palette);
      renderGrid();
      persist(palette.id);
    }

    /* ---------- المعاينة بكامل الشاشة ---------- */

    /** يفتح صورة النظام الحالي بكامل الشاشة. */
    function openPreview() {
      const palette = PALETTES[state.activeIndex];
      dom.lightbox.image.src = getImageUrl(palette);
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
        console.error('تعذّر تحميل الصورة:', dom.lightbox.image.src);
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
      dom.copyCssButton.addEventListener('click', () =>
        copyWithFeedback(buildCssSnippet(PALETTES[state.activeIndex]), 'تم نسخ متغيّرات CSS'));
      dom.copyAllButton.addEventListener('click', () => {
        const codes = PALETTES[state.activeIndex].colors.map((color) => color.hex).join(', ');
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

    /** نقطة البدء. */
    function init() {
      document.querySelectorAll('.section-head, .rule-item, .showcase, .client-card, .all-palettes')
        .forEach((element) => element.classList.add('reveal'));
      document.documentElement.classList.add('js');
      selectPalette(restoreIndex());
      bindCopyButtons();
      bindPreview();
      bindNavigation();
      bindScrollEffects();
    }

    return { init };
  }

  /* =====================================================
   * التشغيل / التصدير للاختبارات
   * ===================================================== */

  const colorUtils = {
    hexToRgb, rgbToHex, relativeLuminance, contrastRatio, pickReadableOn,
    mixColors, ensureReadableText, buildCssVariables, buildCssSnippet, getImageUrl,
    PALETTES, MIN_TEXT_CONTRAST,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = colorUtils;           // Node (الاختبارات)
  } else {
    global.ColorPalettes = colorUtils;
    try {
      createApp().init();
    } catch (initError) {
      console.error('فشل تشغيل الموقع:', initError);
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
