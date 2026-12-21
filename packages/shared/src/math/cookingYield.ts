import type { FoodRecord } from '../contracts/catalog.js';

export type PreparationBasis = 'weighed_raw' | 'weighed_cooked';

export type RawCookingYieldCategory =
  | 'raw_rice_grains'
  | 'raw_oats_porridge'
  | 'raw_pulses_dal'
  | 'raw_meat_poultry_fish'
  | 'raw_leafy_greens'
  | 'raw_vegetables_sabzi'
  | 'raw_paneer_tofu_egg'
  | 'raw_eaten_raw';

export interface CookingYieldProfile {
  category: RawCookingYieldCategory;
  /** Y = cooked_g / raw_g */
  yieldFactor: number;
  /** True iff food.state === 'raw' and yieldFactor !== 1.0 */
  supportsCookedToggle: boolean;
  /** Concise UI badge text when Weighed Cooked is active, e.g. "÷2.6 cooked yield". */
  shortNote: string;
}

/**
 * Deterministic category cooking yield factors (contracts.md §3.3b).
 * Y = cooked_g / raw_g (USDA Table of Cooking Yields & Retention Factors / ICMR-NIN).
 */
export const COOKING_YIELD_FACTORS: Record<RawCookingYieldCategory, number> = {
  raw_rice_grains: 2.8,
  raw_oats_porridge: 3.5,
  raw_pulses_dal: 2.6,
  raw_meat_poultry_fish: 0.75,
  raw_leafy_greens: 0.7,
  raw_vegetables_sabzi: 0.85,
  raw_paneer_tofu_egg: 0.92,
  raw_eaten_raw: 1.0,
};

/** Conservative heat-retention multiplier for Vitamin C and Folate when cooked. */
export const HEAT_SENSITIVE_RETENTION_FACTOR = 0.75;

/** Variance widening added when converting cooked plate weight back to raw equivalent. */
export const COOKED_YIELD_VARIANCE_DELTA = 0.05;

/** Maximum allowed variance_pct after yield widening. */
export const MAX_COOKED_YIELD_VARIANCE_PCT = 0.4;

const EATEN_RAW_RE =
  /\b(apple|banana|kela|mango|aam|orange|santra|mosambi|grapes|angoor|pomegranate|anar|papaya|guava|peru|watermelon|muskmelon|pineapple|pear|plum|peach|kiwi|berry|berries|strawberry|blueberry|chikoo|sapota|fig|anjeer|dates|khajoor|coconut water|almond|badam|walnut|akhrot|cashew|kaju|peanut|groundnut|moongphali|pistachio|pista|raisin|kishmish|chia|flax|sesame|til|sunflower seed|pumpkin seed|milk|doodh|curd|dahi|yogurt|yoghurt|buttermilk|chaas|lassi|butter|ghee|oil|honey|sugar|jaggery|gur|cucumber|kakdi|carrot|gajar|tomato|tamatar|onion|pyaz|kanda|radish|mooli|lettuce|coriander|dhania|mint|pudina|lemon|nimbu|lime|ginger|adrak|garlic|lahsun|salad)\b/i;

const OATS_PORRIDGE_RE = /\b(oats|rolled oats|steel[- ]cut oats|oatmeal|porridge)\b/i;

const RICE_GRAINS_RE =
  /\b(rice|chawal|basmati|sona masoori|millet|jowar|bajra|ragi|foxtail|little millet|barnyard|kodo|quinoa|dalia|daliya|broken wheat|semolina|rava|suji|sooji|vermicelli|semiya|sevai|pasta|macaroni|noodles|barley|wheat|buckwheat|kuttu|sabudana|sago|poha|pohe|flattened rice|amaranth grain|rajgira)\b/i;

const PULSES_DAL_RE =
  /\b(dal|daal|toor|tur|arhar|red gram|moong|mung|green gram|masoor|red lentil|urad|black gram|chana|bengal gram|chickpea|rajma|kidney bean|chole|kabuli|lobia|cowpea|black[- ]eyed|moth|matki|kulith|horse gram|lentil|lentils|pulse|pulses|dry pea|vatana|soya chunk|soybean|soya bean|besan)\b/i;

const MEAT_POULTRY_FISH_RE =
  /\b(chicken|mutton|goat|lamb|beef|pork|fish|rohu|katla|catla|pomfret|mackerel|bangda|surmai|kingfish|salmon|tuna|sardine|hilsa|prawn|prawns|shrimp|crab|squid|poultry|turkey|duck|meat|keema|mince)\b/i;

const LEAFY_GREENS_RE =
  /\b(palak|spinach|methi|fenugreek leaves|amaranth leaves|chaulai|bathua|sarson|mustard greens|drumstick leaves|moringa leaves|colocasia leaves|arbi leaves|gongura|sorrel|kale|swiss chard|saag|leafy greens)\b/i;

const PANEER_TOFU_EGG_RE = /\b(paneer|cottage cheese|tofu|soya paneer|egg|eggs|anda)\b/i;

const VEGETABLES_SABZI_RE =
  /\b(bhindi|bhendi|okra|lady'?s finger|gobhi|gobi|cauliflower|aloo|potato|baingan|brinjal|eggplant|vangi|french bean|beans|gawar|cluster bean|lauki|bottle gourd|dudhi|tori|turai|ridge gourd|tinda|karela|bitter gourd|parwal|pointed gourd|tindora|tendli|ivy gourd|pumpkin|kaddu|cabbage|patta gobi|kobi|capsicum|bell pepper|shimla mirch|peas|matar|mushroom|broccoli|zucchini|yam|suran|arbi|taro|sweet potato|shakarkandi|beetroot|drumstick|sahjan|jackfruit|kathal|raw banana|plantain|turnip|knol khol|chayote|ash gourd|snake gourd)\b/i;

function formatYieldShortNote(yieldFactor: number): string {
  const formatted = Number.isInteger(yieldFactor)
    ? String(yieldFactor)
    : String(yieldFactor);
  return `÷${formatted} cooked yield`;
}

/**
 * Classifies a FoodRecord into one of the 8 deterministic §3.3b yield categories.
 * Cooked foods or raw items normally eaten raw return Y = 1.0 with supportsCookedToggle = false.
 */
export function resolveCookingYieldProfile(
  food: Pick<FoodRecord, 'state' | 'name_en' | 'aliases'>,
): CookingYieldProfile {
  if (food.state !== 'raw') {
    return {
      category: 'raw_eaten_raw',
      yieldFactor: 1.0,
      supportsCookedToggle: false,
      shortNote: '',
    };
  }

  const text = `${food.name_en} ${food.aliases.join(' ')}`.toLowerCase();

  let category: RawCookingYieldCategory = 'raw_eaten_raw';

  if (OATS_PORRIDGE_RE.test(text)) {
    category = 'raw_oats_porridge';
  } else if (LEAFY_GREENS_RE.test(text)) {
    category = 'raw_leafy_greens';
  } else if (MEAT_POULTRY_FISH_RE.test(text)) {
    category = 'raw_meat_poultry_fish';
  } else if (PANEER_TOFU_EGG_RE.test(text)) {
    category = 'raw_paneer_tofu_egg';
  } else if (PULSES_DAL_RE.test(text)) {
    category = 'raw_pulses_dal';
  } else if (RICE_GRAINS_RE.test(text)) {
    category = 'raw_rice_grains';
  } else if (VEGETABLES_SABZI_RE.test(text)) {
    category = 'raw_vegetables_sabzi';
  } else if (EATEN_RAW_RE.test(text)) {
    category = 'raw_eaten_raw';
  }

  const yieldFactor = COOKING_YIELD_FACTORS[category];
  const supportsCookedToggle = yieldFactor !== 1.0;

  return {
    category,
    yieldFactor,
    supportsCookedToggle,
    shortNote: supportsCookedToggle ? formatYieldShortNote(yieldFactor) : '',
  };
}
