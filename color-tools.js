/**
 * أدوات ألوان الصور: استخراج الألوان الغالبة، والتقاط لون أي نقطة من الصورة.
 * كل المعالجة داخل المتصفح، ولا تُرسل الصورة إلى أي خادم.
 *
 *  1) الاستخراج (دوال نقية): مدرّج تكراري ← بذور متباعدة (OKLab) ← k-means ← دمج المتشابه.
 *  2) أداة الالتقاط (DOM): بالفأرة أو اللمس أو لوحة المفاتيح.
 */
(function (global) {
  'use strict';

  /* ===================== 1) استخراج الألوان ===================== */

  const RGBA_CHANNELS = 4;
  const OPAQUE_ALPHA_MIN = 125;       // البكسلات الأشفّ من هذا تُتجاهل
  const HISTOGRAM_BITS = 5;           // 32 مستوى لكل قناة
  const HISTOGRAM_SHIFT = 8 - HISTOGRAM_BITS;
  const DEFAULT_COUNT = 8;
  const MIN_SEED_SHARE = 0.001;       // أقل من 0.1% يُعد ضجيجاً ولا يبدأ مجموعة
  const MIN_COLOR_DISTANCE = 0.06;    // أقل مسافة OKLab بين لونين مستقلين
  const REFINE_ITERATIONS = 10;
  const SRGB_LINEAR_LIMIT = 0.04045;

  /** يحوّل قناة sRGB (0..255) إلى قيمة خطية. */
  function toLinear(channel) {
    const value = channel / 255;
    return value <= SRGB_LINEAR_LIMIT ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }

  /**
   * RGB إلى OKLab: فضاء تقارب فيه المسافةُ إدراكَ العين (معاملات التحويل قياسية).
   * @param {number[]} rgb [r, g, b]
   * @returns {number[]} [L, a, b]
   */
  function rgbToOklab([red, green, blue]) {
    const [r, g, b] = [toLinear(red), toLinear(green), toLinear(blue)];
    const long = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const medium = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const short = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * long + 0.7936177850 * medium - 0.0040720468 * short,
      1.9779984951 * long - 2.4285922050 * medium + 0.4505937099 * short,
      0.0259040371 * long + 0.7827717662 * medium - 0.8086757660 * short,
    ];
  }

  /** المسافة الإقليدية بين لونين في OKLab. */
  function colorDistance(first, second) {
    return Math.hypot(first[0] - second[0], first[1] - second[1], first[2] - second[2]);
  }

  /**
   * يجمع البكسلات المعتمة في خانات لونية متقاربة.
   * @param {ArrayLike<number>} rgbaData
   * @returns {Array<{ rgb: number[], lab: number[], weight: number }>} مرتّبة تنازلياً بالوزن
   */
  function buildHistogram(rgbaData) {
    const bins = new Map();
    for (let offset = 0; offset + RGBA_CHANNELS <= rgbaData.length; offset += RGBA_CHANNELS) {
      if (rgbaData[offset + 3] < OPAQUE_ALPHA_MIN) continue;
      const red = rgbaData[offset];
      const green = rgbaData[offset + 1];
      const blue = rgbaData[offset + 2];
      const key = ((red >> HISTOGRAM_SHIFT) << (HISTOGRAM_BITS * 2))
        | ((green >> HISTOGRAM_SHIFT) << HISTOGRAM_BITS) | (blue >> HISTOGRAM_SHIFT);
      let bin = bins.get(key);
      if (!bin) bins.set(key, bin = [0, 0, 0, 0]);
      bin[0] += red;
      bin[1] += green;
      bin[2] += blue;
      bin[3] += 1;
    }
    return Array.from(bins.values(), ([red, green, blue, weight]) => {
      const rgb = [red / weight, green / weight, blue / weight];
      return { rgb, lab: rgbToOklab(rgb), weight };
    }).sort((a, b) => b.weight - a.weight);
  }

  /**
   * يبدأ بأكثر لون تكراراً ثم يضيف الأبعد عن المختارة (مرجّحاً بانتشاره)،
   * فلا تضيع الألوان الصغيرة المميزة داخل المساحات الكبيرة.
   */
  function pickSeeds(histogram, count, totalWeight) {
    const seeds = [histogram[0].lab];
    const nearest = histogram.map((bin) => colorDistance(bin.lab, seeds[0]));
    while (seeds.length < count) {
      let bestIndex = -1;
      let bestScore = 0;
      histogram.forEach((bin, index) => {
        if (nearest[index] < MIN_COLOR_DISTANCE || bin.weight < totalWeight * MIN_SEED_SHARE) return;
        const score = nearest[index] * Math.sqrt(bin.weight);
        if (score > bestScore) [bestIndex, bestScore] = [index, score];
      });
      if (bestIndex < 0) break;
      const seed = histogram[bestIndex].lab;
      seeds.push(seed);
      histogram.forEach((bin, index) => { nearest[index] = Math.min(nearest[index], colorDistance(bin.lab, seed)); });
    }
    return seeds;
  }

  /** يوزّع الخانات على أقرب مركز. */
  function assignBins(histogram, centers) {
    const groups = centers.map(() => []);
    histogram.forEach((bin) => {
      let bestIndex = 0;
      let bestDistance = Infinity;
      centers.forEach((center, index) => {
        const distance = colorDistance(bin.lab, center);
        if (distance < bestDistance) [bestIndex, bestDistance] = [index, distance];
      });
      groups[bestIndex].push(bin);
    });
    return groups.filter((group) => group.length > 0);
  }

  /** مركز المجموعة المرجّح بالوزن في OKLab. */
  function weightedCenter(group) {
    const sums = [0, 0, 0];
    let total = 0;
    group.forEach(({ lab, weight }) => {
      lab.forEach((value, axis) => { sums[axis] += value * weight; });
      total += weight;
    });
    return sums.map((sum) => sum / total);
  }

  /** جولات k-means لصقل المراكز. */
  function refineCenters(histogram, seeds) {
    let centers = seeds;
    for (let round = 0; round < REFINE_ITERATIONS; round += 1) {
      centers = assignBins(histogram, centers).map(weightedCenter);
    }
    return centers;
  }

  /** يلخّص مجموعة: لونها الممثِّل (أثقل خانة) ووزنها. */
  function summarizeGroup(group) {
    const mode = group.reduce((best, bin) => (bin.weight > best.weight ? bin : best));
    return { rgb: mode.rgb, lab: mode.lab, weight: group.reduce((sum, bin) => sum + bin.weight, 0) };
  }

  /** يدمج المجموعات التي يصعب على العين التمييز بين ألوانها. */
  function mergeSimilar(clusters) {
    const merged = [];
    [...clusters].sort((a, b) => b.weight - a.weight).forEach((cluster) => {
      const twin = merged.find((kept) => colorDistance(kept.lab, cluster.lab) < MIN_COLOR_DISTANCE);
      if (twin) twin.weight += cluster.weight;
      else merged.push({ ...cluster });
    });
    return merged.sort((a, b) => b.weight - a.weight);
  }

  /** يحوّل [r, g, b] إلى "#RRGGBB". */
  function toHex(rgb) {
    return '#' + rgb.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  /**
   * يستخرج الألوان الأبرز من بيانات صورة.
   * @param {ArrayLike<number>} rgbaData بيانات ImageData
   * @param {number} [count=8] الحد الأعلى لعدد الألوان (صحيح ≥ 1)
   * @returns {Array<{ hex: string, share: number }>} مرتّبة بالحصة؛ قد تقل عن count
   * @throws {Error} للمدخلات غير الصالحة، أو برمز TRANSPARENT للصورة الشفافة
   * @example extractDominantColors(imageData.data, 6); // [{ hex: '#1B46C2', share: 0.41 }, ...]
   */
  function extractDominantColors(rgbaData, count = DEFAULT_COUNT) {
    if (!rgbaData || typeof rgbaData.length !== 'number') throw new Error('بيانات الصورة غير صالحة');
    if (!Number.isInteger(count) || count < 1) throw new Error('عدد الألوان يجب أن يكون عدداً صحيحاً موجباً');
    const histogram = buildHistogram(rgbaData);
    if (histogram.length === 0) {
      throw Object.assign(new Error('الصورة شفافة بالكامل ولا تحتوي ألواناً'), { code: 'TRANSPARENT', params: {} });
    }
    const totalWeight = histogram.reduce((sum, bin) => sum + bin.weight, 0);
    const centers = refineCenters(histogram, pickSeeds(histogram, count, totalWeight));
    const clusters = assignBins(histogram, centers).map(summarizeGroup);
    return mergeSimilar(clusters).map((cluster) => ({ hex: toHex(cluster.rgb), share: cluster.weight / totalWeight }));
  }

  /* ===================== 2) التقاط اللون ===================== */

  const MAX_SOURCE_DIMENSION = 4096;  // حد آمن لذاكرة canvas على الجوال
  const LOUPE_SOURCE_PIXELS = 11;     // عدد البكسلات الظاهرة في المكبّر (فردي ليكون له مركز)
  const KEY_STEP = 1;
  const KEY_STEP_FAST = 10;
  const ARROW_MOVES = Object.freeze({
    ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
  });

  /** يحصر قيمة بين حدّين. */
  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  /**
   * يحوّل موضع المؤشر إلى إحداثي بكسل داخل الصورة الأصلية.
   * @param {{ x: number, y: number }} pointer إحداثيات الشاشة
   * @param {{ left: number, top: number, width: number, height: number }} box مساحة الصورة المعروضة
   * @param {{ width: number, height: number }} source أبعاد الصورة المقروءة
   * @returns {{ x: number, y: number }}
   * @example toSourcePoint({ x: 50, y: 50 }, { left: 0, top: 0, width: 100, height: 100 }, { width: 400, height: 400 });
   */
  function toSourcePoint(pointer, box, source) {
    if (!box.width || !box.height) return { x: 0, y: 0 };
    return {
      x: clamp(Math.floor(((pointer.x - box.left) / box.width) * source.width), 0, source.width - 1),
      y: clamp(Math.floor(((pointer.y - box.top) / box.height) * source.height), 0, source.height - 1),
    };
  }

  /** يرسم الصورة على canvas للقراءة منها لاحقاً. */
  function createSourceCanvas(image) {
    const scale = Math.min(1, MAX_SOURCE_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw Object.assign(new Error('المتصفح لا يدعم معالجة الصور'), { code: 'NO_CANVAS', params: {} });
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { canvas, context };
  }

  /**
   * ينشئ أداة الالتقاط.
   * @param {{ image: HTMLImageElement, marker: HTMLElement, panel: HTMLElement, loupe: HTMLCanvasElement,
   *           chip: HTMLElement, code: HTMLElement, button: HTMLButtonElement }} elements
   * @param {{ toHex: (rgb: number[]) => string, formatCode: (hex: string) => string,
   *           onCopy: (hex: string) => void }} services
   * @returns {{ load: (image: HTMLImageElement) => void, refresh: () => void }}
   */
  function createImagePicker(elements, services) {
    const { image, marker, panel, loupe, chip, code, button } = elements;
    let source = null;
    let point = { x: 0, y: 0 };
    let hex = '';
    let isDragging = false;

    /** يرسم المكبّر حول النقطة المختارة. */
    function drawLoupe() {
      const context = loupe.getContext('2d');
      const half = Math.floor(LOUPE_SOURCE_PIXELS / 2);
      const cell = loupe.width / LOUPE_SOURCE_PIXELS;
      context.imageSmoothingEnabled = false;
      context.clearRect(0, 0, loupe.width, loupe.height);
      context.drawImage(source.canvas, point.x - half, point.y - half, LOUPE_SOURCE_PIXELS, LOUPE_SOURCE_PIXELS,
        0, 0, loupe.width, loupe.height);
      context.strokeStyle = '#FFFFFF';
      context.lineWidth = 2;
      context.strokeRect(half * cell, half * cell, cell, cell);
    }

    /** يعرض كود اللون الحالي بالصيغة المختارة. */
    function refresh() {
      if (!hex) return;
      code.textContent = services.formatCode(hex);
      chip.style.backgroundColor = hex;
    }

    /** يقرأ لون البكسل المحدد ويحدّث الواجهة. */
    function select(nextPoint) {
      point = nextPoint;
      const [red, green, blue, alpha] = source.context.getImageData(point.x, point.y, 1, 1).data;
      marker.hidden = false;
      marker.style.left = image.offsetLeft + image.clientLeft + ((point.x + 0.5) / source.canvas.width) * image.clientWidth + 'px';
      marker.style.top = image.offsetTop + image.clientTop + ((point.y + 0.5) / source.canvas.height) * image.clientHeight + 'px';
      panel.hidden = false;
      drawLoupe();
      if (alpha === 0) return;        // بكسل شفاف تماماً: لا لون له
      hex = services.toHex([red, green, blue]);
      refresh();
    }

    /** يختار النقطة الواقعة تحت المؤشر. */
    function selectFromPointer(event) {
      if (!source) return;
      const rect = image.getBoundingClientRect();
      const box = {
        left: rect.left + image.clientLeft, top: rect.top + image.clientTop,
        width: image.clientWidth, height: image.clientHeight,
      };
      select(toSourcePoint({ x: event.clientX, y: event.clientY }, box, source.canvas));
    }

    /** تحريك النقطة بالأسهم (Shift للخطوة الكبيرة) ونسخ اللون بـ Enter. */
    function handleKeys(event) {
      if (!source) return;
      if (event.key === 'Enter' && hex) {
        services.onCopy(hex);
        return;
      }
      const move = ARROW_MOVES[event.key];
      if (!move) return;
      event.preventDefault();
      const step = event.shiftKey ? KEY_STEP_FAST : KEY_STEP;
      select({
        x: clamp(point.x + move[0] * step, 0, source.canvas.width - 1),
        y: clamp(point.y + move[1] * step, 0, source.canvas.height - 1),
      });
    }

    /** يجهّز صورة جديدة ويخفي الاختيار السابق. */
    function load(nextImage) {
      source = createSourceCanvas(nextImage);
      hex = '';
      point = { x: 0, y: 0 };
      marker.hidden = true;
      panel.hidden = true;
    }

    image.addEventListener('pointerdown', (event) => {
      isDragging = true;
      image.setPointerCapture(event.pointerId);
      selectFromPointer(event);
    });
    image.addEventListener('pointermove', (event) => { if (isDragging) selectFromPointer(event); });
    ['pointerup', 'pointercancel'].forEach((type) => image.addEventListener(type, () => { isDragging = false; }));
    image.addEventListener('keydown', handleKeys);
    button.addEventListener('click', () => { if (hex) services.onCopy(hex); });
    global.addEventListener('resize', () => { if (source && !marker.hidden) select(point); });

    return { load, refresh };
  }

  /* ===================== التصدير ===================== */

  const extractApi = Object.freeze({ extractDominantColors, rgbToOklab, colorDistance, toHex });
  const pickerApi = Object.freeze({ createImagePicker, toSourcePoint });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Object.freeze({ ...extractApi, ...pickerApi });   // Node (الاختبارات)
  } else {
    global.ColorExtract = extractApi;
    global.ColorPicker = pickerApi;
  }
})(typeof window !== 'undefined' ? window : globalThis);
