/**
 * Color palettes — تنزيل النمط اللوني كصورة PNG (تُرسم محلياً على canvas دون أي خادم).
 *
 * الاستخدام:
 *   const exporter = PaletteImage.createExporter({ doc: document, loadImage, pickTextColor, toRgb });
 *   await exporter.download({ palette, imageUrl, direction: 'rtl', labels });
 */
(function (global) {
  'use strict';

  /* ---------- الثوابت: الهوية ---------- */

  const BRAND_AR = 'طيف للألوان';
  const BRAND_EN = 'Taif Color Palettes';
  const DEFAULT_SITE_URL = 'https://color-palettes-seven.vercel.app/';
  const FILE_PREFIX = 'taif-palette';
  const PNG_TYPE = 'image/png';
  const LOG_PREFIX = '[Color palettes · export]';
  const REVOKE_DELAY_MS = 10000;

  /* ---------- الثوابت: القياسات (بالبكسل) ---------- */

  const CANVAS = Object.freeze({ width: 1080, height: 1500 });
  const PAGE_MARGIN = 48;
  const CONTENT_WIDTH = CANVAS.width - PAGE_MARGIN * 2;
  const HEADER = Object.freeze({ baseline: 92, ruleY: 124 });
  const TITLE = Object.freeze({ baseline: 188, lineHeight: 52, maxLines: 2 });
  const FRAME = Object.freeze({ y: 276, height: 720, radius: 32, padding: 20, imageRadius: 20 });
  const RATIO_BAR = Object.freeze({ y: 1024, height: 36, gap: 6 });
  const CARD = Object.freeze({ y: 1084, height: 300, gap: 24, radius: 24, swatchHeight: 120, inset: 24,
    rows: Object.freeze({ percent: 74, name: 164, role: 196, hex: 248, rgb: 280 }),
  });
  const FOOTER = Object.freeze({ y: 1408, height: 64, radius: 32, inset: 32, textOffset: 8 });

  /* ---------- الثوابت: المظهر ---------- */

  const COLORS = Object.freeze({
    page: '#F7F8FA', surface: '#FFFFFF', ink: '#111827', muted: '#4B5563', line: '#E5E7EB',
  });
  const FRAME_TINT_ALPHA = 0.28;
  const FONT_DISPLAY = '"Cairo", system-ui, sans-serif';
  const FONT_BODY = '"IBM Plex Sans Arabic", system-ui, sans-serif';
  const FONT_MONO = '"JetBrains Mono", ui-monospace, monospace';
  const FONTS = Object.freeze({
    brand: `800 40px ${FONT_DISPLAY}`,
    brandEn: `600 24px ${FONT_MONO}`,
    title: `700 36px ${FONT_DISPLAY}`,
    percent: `600 40px ${FONT_MONO}`,
    name: `700 28px ${FONT_DISPLAY}`,
    role: `500 20px ${FONT_BODY}`,
    hex: `600 36px ${FONT_MONO}`,
    rgb: `500 18px ${FONT_MONO}`,
    footer: `700 22px ${FONT_DISPLAY}`,
    url: `500 20px ${FONT_MONO}`,
  });
  /** عيّنة تضمن تحميل أجزاء الخط العربية واللاتينية معاً قبل الرسم. */
  const FONT_SAMPLE = 'طيف للألوان Taif #0123456789%';

  /* ---------- دوال نقية (قابلة للاختبار بـ Node) ---------- */

  /**
   * اسم ملف آمن للتنزيل.
   * @param {unknown} paletteId
   * @returns {string}
   * @example buildFileName('f2f4f7-b7d0e2'); // 'taif-palette-f2f4f7-b7d0e2.png'
   */
  function buildFileName(paletteId) {
    const safeId = String(paletteId ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    return safeId ? `${FILE_PREFIX}-${safeId}.png` : `${FILE_PREFIX}.png`;
  }

  /**
   * أكبر مستطيل بنسبة أبعاد المصدر يتّسع داخل الصندوق ومتمركز فيه (دون قص).
   * @param {{ width: number, height: number }} source
   * @param {{ x: number, y: number, width: number, height: number }} box
   * @returns {{ x: number, y: number, width: number, height: number }}
   * @throws {RangeError} إذا كانت أبعاد المصدر غير موجبة
   */
  function fitContain(source, box) {
    if (!(source.width > 0 && source.height > 0)) throw new RangeError('أبعاد الصورة غير صالحة');
    const scale = Math.min(box.width / source.width, box.height / source.height);
    const width = source.width * scale;
    const height = source.height * scale;
    return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
  }

  /**
   * يقسم عرضاً على حصص متناسبة، مرتَّبة حسب اتجاه القراءة.
   * @param {number[]} shares مثل [60, 30, 10]
   * @param {{ x: number, width: number, gap: number, direction: 'rtl'|'ltr' }} track
   * @returns {Array<{ x: number, width: number }>}
   */
  function splitTrack(shares, { x, width, gap, direction }) {
    const total = shares.reduce((sum, share) => sum + share, 0);
    if (!(total > 0)) throw new RangeError('مجموع النسب يجب أن يكون موجباً');
    const usable = width - gap * (shares.length - 1);
    let offset = 0;
    return shares.map((share) => {
      const partWidth = (usable * share) / total;
      const partX = direction === 'rtl' ? x + width - offset - partWidth : x + offset;
      offset += partWidth + gap;
      return { x: partX, width: partWidth };
    });
  }

  /**
   * يلفّ النص على أسطر، ويختم آخر سطر بـ «…» إن تجاوز الحد.
   * @param {string} text
   * @param {{ maxWidth: number, maxLines: number, measure: (value: string) => number }} options
   * @returns {string[]}
   */
  function wrapText(text, { maxWidth, maxLines, measure }) {
    const lines = [];
    String(text ?? '').split(/\s+/).filter(Boolean).forEach((word) => {
      const candidate = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
      if (lines.length && measure(candidate) <= maxWidth) lines[lines.length - 1] = candidate;
      else lines.push(word);
    });
    if (lines.length <= maxLines) return lines;
    const visible = lines.slice(0, maxLines);
    visible[maxLines - 1] += '…';
    return visible;
  }

  /* ---------- أدوات الرسم ---------- */

  /** مستطيل بزوايا دائرية مع تعبئة وحدّ اختياري. */
  function fillBox(context, box, radius, fill, stroke = '') {
    context.beginPath();
    context.roundRect(box.x, box.y, box.width, box.height, radius);
    context.fillStyle = fill;
    context.fill();
    if (!stroke) return;
    context.strokeStyle = stroke;
    context.lineWidth = 2;
    context.stroke();
  }

  /** يرسم سطر نص؛ maxWidth يضغط النص الطويل بدل خروجه عن حدوده. */
  function drawText(context, text, { x, y, font, color, align, direction = 'ltr', maxWidth = CONTENT_WIDTH }) {
    context.font = font;
    context.fillStyle = color;
    context.textAlign = align;
    context.direction = direction;
    context.fillText(text, x, y, maxWidth);
  }

  /* ---------- أقسام الصورة ---------- */

  function drawHeader(context) {
    context.fillStyle = COLORS.page;
    context.fillRect(0, 0, CANVAS.width, CANVAS.height);
    drawText(context, BRAND_AR, {
      x: CANVAS.width - PAGE_MARGIN, y: HEADER.baseline, font: FONTS.brand,
      color: COLORS.ink, align: 'right', direction: 'rtl',
    });
    drawText(context, BRAND_EN, {
      x: PAGE_MARGIN, y: HEADER.baseline, font: FONTS.brandEn, color: COLORS.muted, align: 'left',
    });
    context.fillStyle = COLORS.line;
    context.fillRect(PAGE_MARGIN, HEADER.ruleY, CONTENT_WIDTH, 2);
  }

  function drawTitle(context, title, direction) {
    context.font = FONTS.title;
    const lines = wrapText(title, {
      maxWidth: CONTENT_WIDTH, maxLines: TITLE.maxLines, measure: (value) => context.measureText(value).width,
    });
    // العنوان القصير يُوسَّط رأسياً في المساحة المخصّصة لسطرين
    const centering = ((TITLE.maxLines - lines.length) * TITLE.lineHeight) / 2;
    lines.forEach((line, index) => drawText(context, line, {
      x: CANVAS.width / 2, y: TITLE.baseline + centering + index * TITLE.lineHeight,
      font: FONTS.title, color: COLORS.ink, align: 'center', direction,
    }));
  }

  /** إطار بلمسة خفيفة من اللون الأساسي، وداخله صورة المنتج كاملة (إن توفّرت). */
  function drawProduct(context, image, dominantHex) {
    const frame = { x: PAGE_MARGIN, y: FRAME.y, width: CONTENT_WIDTH, height: FRAME.height };
    fillBox(context, frame, FRAME.radius, COLORS.surface, COLORS.line);
    context.globalAlpha = FRAME_TINT_ALPHA;
    fillBox(context, frame, FRAME.radius, dominantHex);
    context.globalAlpha = 1;
    if (!image) return;

    const inner = {
      x: frame.x + FRAME.padding, y: frame.y + FRAME.padding,
      width: frame.width - FRAME.padding * 2, height: frame.height - FRAME.padding * 2,
    };
    const target = fitContain({ width: image.naturalWidth, height: image.naturalHeight }, inner);
    context.save();
    context.beginPath();
    context.roundRect(target.x, target.y, target.width, target.height, FRAME.imageRadius);
    context.clip();
    context.drawImage(image, target.x, target.y, target.width, target.height);
    context.restore();
  }

  function drawRatioBar(context, colors, direction) {
    const parts = splitTrack(colors.map((color) => color.percentage), {
      x: PAGE_MARGIN, width: CONTENT_WIDTH, gap: RATIO_BAR.gap, direction,
    });
    parts.forEach((part, index) => {
      const box = { x: part.x, y: RATIO_BAR.y, width: part.width, height: RATIO_BAR.height };
      fillBox(context, box, RATIO_BAR.height / 2, colors[index].hex, COLORS.line);
    });
  }

  /** بطاقة لون: عيّنة بالنسبة، ثم الاسم والدور وكود HEX وRGB. */
  function drawCard(context, color, box, { direction, textOnSwatch, rgbText }) {
    fillBox(context, box, CARD.radius, COLORS.surface, COLORS.line);
    const swatch = { x: box.x, y: box.y, width: box.width, height: CARD.swatchHeight };
    fillBox(context, swatch, [CARD.radius, CARD.radius, 0, 0], color.hex, COLORS.line);

    const center = box.x + box.width / 2;
    const maxWidth = box.width - CARD.inset * 2;
    const line = (text, offsetY, font, fill, textDirection = 'ltr') => drawText(context, text, {
      x: center, y: box.y + offsetY, font, color: fill, align: 'center', direction: textDirection, maxWidth,
    });
    line(`${color.percentage}%`, CARD.rows.percent, FONTS.percent, textOnSwatch);
    line(color.name, CARD.rows.name, FONTS.name, COLORS.ink, direction);
    line(color.role, CARD.rows.role, FONTS.role, COLORS.muted, direction);
    line(color.hex, CARD.rows.hex, FONTS.hex, COLORS.ink);
    line(rgbText, CARD.rows.rgb, FONTS.rgb, COLORS.muted);
  }

  function drawCards(context, colors, { direction, pickTextColor, toRgb }) {
    const columns = splitTrack(colors.map(() => 1), {
      x: PAGE_MARGIN, width: CONTENT_WIDTH, gap: CARD.gap, direction,
    });
    columns.forEach((column, index) => {
      const color = colors[index];
      const { r, g, b } = toRgb(color.hex);
      const box = { x: column.x, y: CARD.y, width: column.width, height: CARD.height };
      drawCard(context, color, box, {
        direction, textOnSwatch: pickTextColor(color.hex), rgbText: `RGB ${r}, ${g}, ${b}`,
      });
    });
  }

  /** شريط سفلي باسم الموقع ورابطه. */
  function drawFooter(context, siteUrl) {
    const box = { x: PAGE_MARGIN, y: FOOTER.y, width: CONTENT_WIDTH, height: FOOTER.height };
    fillBox(context, box, FOOTER.radius, COLORS.ink);
    const baseline = FOOTER.y + FOOTER.height / 2 + FOOTER.textOffset;
    drawText(context, BRAND_AR, {
      x: box.x + box.width - FOOTER.inset, y: baseline, font: FONTS.footer,
      color: COLORS.surface, align: 'right', direction: 'rtl',
    });
    drawText(context, siteUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''), {
      x: box.x + FOOTER.inset, y: baseline, font: FONTS.url, color: COLORS.surface, align: 'left',
    });
  }

  /* ---------- المُصدِّر ---------- */

  /**
   * ينشئ مُصدِّر الصور؛ تُحقن التبعيات ليسهل اختباره واستبدالها.
   * @param {{ doc: Document,
   *           loadImage: (url: string) => Promise<HTMLImageElement>,
   *           pickTextColor: (hex: string) => string,
   *           toRgb: (hex: string) => { r: number, g: number, b: number },
   *           logger?: Console }} dependencies
   */
  function createExporter({ doc, loadImage, pickTextColor, toRgb, logger = console }) {
    /** غياب الخط أو الصورة لا يمنع التنزيل: نكتفي بالبديل ونسجّل السبب. */
    async function loadFonts() {
      try {
        await Promise.all(Object.values(FONTS).map((font) => doc.fonts.load(font, FONT_SAMPLE)));
      } catch (fontError) {
        logger.warn(LOG_PREFIX, 'تعذّر تحميل الخطوط، سيُستخدم خط النظام:', fontError);
      }
    }

    async function loadProduct(imageUrl) {
      if (!imageUrl) return null;
      try {
        return await loadImage(imageUrl);
      } catch (imageError) {
        logger.warn(LOG_PREFIX, 'تعذّر تحميل صورة المنتج، ستُصدَّر البطاقة دونها:', imageError);
        return null;
      }
    }

    async function render({ palette, imageUrl, direction, siteUrl }) {
      const [, image] = await Promise.all([loadFonts(), loadProduct(imageUrl)]);
      const canvas = doc.createElement('canvas');
      canvas.width = CANVAS.width;
      canvas.height = CANVAS.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('المتصفح لا يدعم رسم الصور');
      drawHeader(context);
      drawTitle(context, palette.title, direction);
      drawProduct(context, image, palette.colors[0].hex);
      drawRatioBar(context, palette.colors, direction);
      drawCards(context, palette.colors, { direction, pickTextColor, toRgb });
      drawFooter(context, siteUrl);
      return canvas;
    }

    function toBlob(canvas) {
      return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('تعذّر إنشاء ملف PNG'))), PNG_TYPE);
      });
    }

    function saveBlob(blob, fileName) {
      const url = URL.createObjectURL(blob);
      const link = doc.createElement('a');
      link.href = url;
      link.download = fileName;
      doc.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
    }

    /**
     * يرسم النمط وينزّله ملف PNG.
     * @param {{ palette: { id: string, title: string,
     *             colors: Array<{ hex: string, name: string, role: string, percentage: number }> },
     *           imageUrl?: string, direction?: 'rtl'|'ltr', siteUrl?: string }} request
     * @returns {Promise<string>} اسم الملف المنزَّل
     * @throws {Error} إذا كان النظام ناقصاً أو فشل الرسم
     */
    async function download({ palette, imageUrl = '', direction = 'rtl', siteUrl = DEFAULT_SITE_URL }) {
      if (!palette?.colors?.length) throw new TypeError('لا يوجد نظام لوني للتنزيل');
      const canvas = await render({ palette, imageUrl, direction, siteUrl });
      const fileName = buildFileName(palette.id);
      saveBlob(await toBlob(canvas), fileName);
      return fileName;
    }

    return { download };
  }

  const api = Object.freeze({ createExporter, buildFileName, fitContain, splitTrack, wrapText });

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PaletteImage = api;
})(typeof window !== 'undefined' ? window : globalThis);
