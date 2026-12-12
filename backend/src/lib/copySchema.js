// lib/copySchema.js
// Sales-copy schema enforcement: prefix-preserving truncators, a normalizing
// validator, and the deterministic fallback template. Pure module.
//
// Contract (design "Interfaces" + Properties 2 and 3, Requirements 9.1-9.3):
//   copySchema.limitWords(text, n)   -> prefix-preserving word truncation
//   copySchema.limitChars(text, n)   -> prefix-preserving char truncation
//   copySchema.validate(copy, config) -> { valid, copy }
//   copySchema.fallback(config)      -> constraint-conforming template copy
//
// Constraints enforced by validate():
//   voiceover_script <= 70 words
//   scenes.hook_headline <= 5 words
//   scenes.feature_pills === exactly 3 items, each <= 3 words
//   scenes.benefit_headline <= 6 words
//   scenes.cta_line <= 5 words
//   sales_copy.daraz_title <= 120 chars
//   sales_copy.instagram_caption is a non-empty string
//   sales_copy.whatsapp_broadcast contains the PKR price, and a COD line
//     when config.freeCod is true.

const LIMITS = {
  voiceoverWords: 70,
  hookWords: 5,
  pillWords: 3,
  pillCount: 3,
  benefitWords: 6,
  ctaWords: 5,
  darazChars: 120,
};

const DEFAULT_PILLS = ['Premium Quality', 'Fast Delivery', 'Best Price'];

const VIBE_PILLS = {
  luxury: ['Premium Quality', 'Luxury Finish', 'Best Price'],
  minimal: ['Clean Design', 'Everyday Use', 'Best Price'],
  festive: ['Festive Ready', 'Gift Worthy', 'Best Price'],
  streetwear: ['Street Ready', 'Bold Look', 'Best Price'],
};

function words(text) {
  return String(text ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function limitWords(text, n) {
  const source = String(text ?? '');
  const parts = words(source);
  if (parts.length <= n) return source.trim();
  return parts.slice(0, Math.max(0, n)).join(' ');
}

function limitChars(text, n) {
  const source = String(text ?? '');
  const max = Math.max(0, n);
  if (source.length <= max) return source;
  return source.slice(0, max).replace(/\s+$/, '');
}

function formatPkr(pricePkr) {
  const n = Number(pricePkr);
  const safe = Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
  const grouped = String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `Rs. ${grouped}`;
}

function normalizeConfig(config) {
  const cfg = config && typeof config === 'object' ? config : {};
  const language = cfg.language === 'ur' ? 'ur' : 'en';
  const vibe = ['luxury', 'minimal', 'festive', 'streetwear'].includes(cfg.vibe)
    ? cfg.vibe
    : 'minimal';
  return {
    brandName:
      typeof cfg.brandName === 'string' && cfg.brandName.trim() ? cfg.brandName.trim() : 'Your Brand',
    pricePkr: Number.isFinite(Number(cfg.pricePkr)) ? Number(cfg.pricePkr) : 0,
    freeCod: cfg.freeCod === true || cfg.freeCod === 'true',
    language,
    vibe,
  };
}

function asString(value, fallbackValue) {
  return typeof value === 'string' && value.trim() ? value : fallbackValue;
}

function codLine(language, brandName) {
  return language === 'ur'
    ? `${brandName} par Cash on Delivery (COD) bilkul free hai — ghar baithe order karein.`
    : `${brandName} offers Cash on Delivery (COD) — order now, pay at your door.`;
}

function whatsappBase(language, brandName, vibe, priceStr) {
  return language === 'ur'
    ? `${brandName} ka naya ${vibe} collection available hai! Sirf ${priceStr} mein order karein.`
    : `${brandName} just dropped its new ${vibe} collection — order now for only ${priceStr}.`;
}

function conforms(copy, config) {
  if (!copy || typeof copy !== 'object' || Array.isArray(copy)) return false;
  const cfg = normalizeConfig(config);
  const priceStr = formatPkr(cfg.pricePkr);
  if (typeof copy.voiceover_script !== 'string') return false;
  if (words(copy.voiceover_script).length > LIMITS.voiceoverWords) return false;
  const scenes = copy.scenes;
  if (!scenes || typeof scenes !== 'object' || Array.isArray(scenes)) return false;
  if (typeof scenes.hook_headline !== 'string') return false;
  if (words(scenes.hook_headline).length > LIMITS.hookWords) return false;
  if (!Array.isArray(scenes.feature_pills) || scenes.feature_pills.length !== LIMITS.pillCount) {
    return false;
  }
  if (scenes.feature_pills.some((pill) => typeof pill !== 'string' || words(pill).length > LIMITS.pillWords)) {
    return false;
  }
  if (typeof scenes.benefit_headline !== 'string') return false;
  if (words(scenes.benefit_headline).length > LIMITS.benefitWords) return false;
  if (typeof scenes.cta_line !== 'string') return false;
  if (words(scenes.cta_line).length > LIMITS.ctaWords) return false;
  const sales = copy.sales_copy;
  if (!sales || typeof sales !== 'object' || Array.isArray(sales)) return false;
  if (typeof sales.daraz_title !== 'string' || sales.daraz_title.length > LIMITS.darazChars) {
    return false;
  }
  if (typeof sales.instagram_caption !== 'string' || !sales.instagram_caption.trim()) return false;
  if (typeof sales.whatsapp_broadcast !== 'string') return false;
  if (!sales.whatsapp_broadcast.includes(priceStr)) return false;
  if (cfg.freeCod && !/cash\s+on\s+delivery|\bcod\b/i.test(sales.whatsapp_broadcast)) return false;
  return true;
}

function normalizePills(candidate, cfg) {
  const defaults = VIBE_PILLS[cfg.vibe] || DEFAULT_PILLS;
  const source = Array.isArray(candidate)
    ? candidate.map((pill) => limitWords(String(pill ?? ''), LIMITS.pillWords))
    : [];
  const usable = source.filter((pill) => pill.length > 0).slice(0, LIMITS.pillCount);
  for (const filler of [...defaults, ...DEFAULT_PILLS]) {
    if (usable.length >= LIMITS.pillCount) break;
    if (!usable.includes(filler)) usable.push(filler);
  }
  while (usable.length < LIMITS.pillCount) usable.push(DEFAULT_PILLS[usable.length % DEFAULT_PILLS.length]);
  return usable.slice(0, LIMITS.pillCount);
}

function validate(copy, config) {
  const cfg = normalizeConfig(config);
  const priceStr = formatPkr(cfg.pricePkr);
  const brandName = cfg.brandName;
  const src = copy && typeof copy === 'object' && !Array.isArray(copy) ? copy : {};
  const srcScenes = src.scenes && typeof src.scenes === 'object' && !Array.isArray(src.scenes) ? src.scenes : {};
  const srcSales = src.sales_copy && typeof src.sales_copy === 'object' && !Array.isArray(src.sales_copy) ? src.sales_copy : {};

  const fallbackScenes = fallbackSceneTexts(cfg);
  const fallbackSales = fallbackSalesTexts(cfg);

  const normalized = {
    voiceover_script: limitWords(
      asString(src.voiceover_script, fallbackVoiceover(cfg)),
      LIMITS.voiceoverWords,
    ),
    scenes: {
      hook_headline: limitWords(asString(srcScenes.hook_headline, fallbackScenes.hook_headline), LIMITS.hookWords),
      feature_pills: normalizePills(srcScenes.feature_pills, cfg),
      benefit_headline: limitWords(
        asString(srcScenes.benefit_headline, fallbackScenes.benefit_headline),
        LIMITS.benefitWords,
      ),
      cta_line: limitWords(asString(srcScenes.cta_line, fallbackScenes.cta_line), LIMITS.ctaWords),
    },
    sales_copy: {
      daraz_title: limitChars(asString(srcSales.daraz_title, fallbackSales.daraz_title), LIMITS.darazChars),
      instagram_caption: asString(srcSales.instagram_caption, fallbackSales.instagram_caption),
      whatsapp_broadcast: ensureWhatsapp(asString(srcSales.whatsapp_broadcast, fallbackSales.whatsapp_broadcast), cfg, priceStr),
    },
  };

  return { valid: conforms(normalized, config), copy: normalized };
}

function ensureWhatsapp(text, cfg, priceStr) {
  let out = String(text ?? '');
  if (!out.includes(priceStr)) out = `${out} ${priceStr} only.`.trim();
  if (cfg.freeCod && !/cash\s+on\s+delivery|\bcod\b/i.test(out)) {
    out = `${out} ${codLine(cfg.language, cfg.brandName)}`.trim();
  }
  return out;
}

function fallbackVoiceover(cfg) {
  const priceStr = formatPkr(cfg.pricePkr);
  if (cfg.language === 'ur') {
    return [
      `${cfg.brandName} ka naya ${cfg.vibe} collection ab available hai.`,
      `Sirf ${priceStr} mein — best quality, full value for money.`,
      cfg.freeCod
        ? 'Cash on Delivery bilkul free hai, poore Pakistan mein ghar tak delivery milti hai.'
        : 'Delivery poore Pakistan mein available hai.',
      'Abhi order karein aur asaan tareeqe se shopping karein.',
    ].join(' ');
  }
  return [
    `${cfg.brandName} brings you its new ${cfg.vibe} collection.`,
    `Yours for just ${priceStr} — premium quality, honest pricing.`,
    cfg.freeCod
      ? 'Cash on Delivery is completely free, with doorstep delivery across Pakistan.'
      : 'Fast doorstep delivery across Pakistan.',
    'Order today from your phone.',
  ].join(' ');
}

function fallbackSceneTexts(cfg) {
  const pills = VIBE_PILLS[cfg.vibe] || DEFAULT_PILLS;
  return {
    hook_headline: `${cfg.brandName} New Season Drop`,
    feature_pills: [...pills],
    benefit_headline: 'Style and trust in one drop',
    cta_line: cfg.language === 'ur' ? 'Abhi order karein' : 'Order now on Daraz',
  };
}

function fallbackSalesTexts(cfg) {
  const priceStr = formatPkr(cfg.pricePkr);
  const whatsapp = whatsappBase(cfg.language, cfg.brandName, cfg.vibe, priceStr);
  return {
    daraz_title: `${cfg.brandName} | ${cfg.vibe} Edition | Original Quality | ${priceStr} | Cash on Delivery Available`,
    instagram_caption: `${cfg.brandName} drop is live — ${priceStr} with fast delivery across Pakistan. #dukandar #pakistan #${cfg.vibe} #onlineshopping`,
    whatsapp_broadcast: cfg.freeCod
      ? `${whatsapp} ${codLine(cfg.language, cfg.brandName)}`
      : whatsapp,
  };
}

function fallback(config) {
  const cfg = normalizeConfig(config);
  const scenes = fallbackSceneTexts(cfg);
  const sales = fallbackSalesTexts(cfg);
  const raw = {
    voiceover_script: fallbackVoiceover(cfg),
    scenes: {
      hook_headline: scenes.hook_headline,
      feature_pills: scenes.feature_pills,
      benefit_headline: scenes.benefit_headline,
      cta_line: scenes.cta_line,
    },
    sales_copy: {
      daraz_title: sales.daraz_title,
      instagram_caption: sales.instagram_caption,
      whatsapp_broadcast: sales.whatsapp_broadcast,
    },
  };
  // Route the template through the same validator so the fallback is
  // guaranteed equivalent to validated Paranine output (Property 3).
  const { copy } = validate(raw, config);
  return copy;
}

export const copySchema = {
  LIMITS,
  limitWords,
  limitChars,
  formatPkr,
  validate,
  conforms,
  fallback,
};
export default copySchema;

export { limitWords, limitChars, validate, fallback };
