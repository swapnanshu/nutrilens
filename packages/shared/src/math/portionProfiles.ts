import type { HouseholdUnit, OilLevel } from '../contracts/ai.js';
import {
  DEFAULT_VESSEL_CALIBRATION,
  type FoodRecord,
  type VesselCalibration,
} from '../contracts/catalog.js';
import { resolveCookingYieldProfile } from './cookingYield.js';
import { resolveGramsPerUnit } from './nutrition.js';

export type FoodArchetype =
  | 'sliced_bread'
  | 'plain_flatbread'
  | 'cooked_flatbread'
  | 'beverage'
  | 'curd_dairy'
  | 'dal_curry_sabzi'
  | 'steamed_plain_grain'
  | 'cooked_rice_tiffin'
  | 'countable_steamed'
  | 'countable_cooked'
  | 'biscuit_sweet'
  | 'spread_condiment_nut'
  | 'fruit_salad'
  | 'packaged_general'
  | 'raw_ingredient'
  | 'cooked_general';

export type FatControlMode = 'cooking_oil' | 'optional_topping' | 'none';

export interface UnitOptionSpec {
  unit: HouseholdUnit;
  label: string;
  gramsPerUnit: number;
  step: number;
  min: number;
  max: number;
}

export interface FoodPortionProfile {
  archetype: FoodArchetype;
  defaultUnit: HouseholdUnit;
  defaultQty: number;
  unitOptions: UnitOptionSpec[];
  fatMode: FatControlMode;
  defaultOilLevel: OilLevel;
  defaultOilTspOverride: number | undefined;
}

const SPREAD_CONDIMENT_NUT_RE =
  /\b(peanut butter|almond butter|cashew butter|nut butter|bread spread|cheese spread|butter spread|margarine|ghee|cooking oil|mustard oil|coconut oil|olive oil|sunflower oil|groundnut oil|jam|marmalade|honey|mayo|mayonnaise|ketchup|tomato sauce|soy sauce|chutney|pickle|achar|achaar|papad|almond|almonds|walnut|walnuts|cashew|cashews|peanut|peanuts|pistachio|raisin|raisins|flax ?seed|chia ?seed|pumpkin ?seed|sunflower ?seed|sesame|sugar|jaggery|gur)\b/i;

const DISH_WITH_BUTTER_IN_NAME_RE =
  /\b(butter chicken|butter paneer|butter naan|butter roti|butter garlic|bread and butter|peanut chutney|peanut chikki|honey chilli)\b/i;

const BEVERAGE_RE =
  /\b(chai|tea|coffee|espresso|espreso|latte|cappuccino|milk|lassi|chaas|buttermilk|juice|milkshake|shake|smoothie|sharbat|nimbu pani|coconut water|soda|cola|soft drink|energy drink|egg nog|soup|broth|rasam|kanji|kawha|kahwa|badam milk|haldi doodh|doodh)\b/i;

const NOT_A_BEVERAGE_RE =
  /\b(milk bread|milk chocolate|milk cake|milk barfi|milk powder|condensed milk|cornflakes with milk|tea biscuit|tea cake|coffee cake|coconut chutney|coconut barfi|coconut ladoo)\b/i;

const COMPOUND_BREAD_UPMA_RE = /\b(bread upma|bread poha)\b/i;
const COMPOUND_BREAD_FRIED_RE = /\b(bread pakora|bread pakoda|bread roll|bread cutlet)\b/i;
const COMPOUND_BREAD_DESSERT_RE = /\b(bread pudding|bread and butter pudding|shahi tukda)\b/i;
const SANDWICH_WRAP_RE = /\b(sandwich|burger|wrap|frankie|kathi roll|shawarma|hot dog|sub)\b/i;
const BISCUIT_SWEET_RE =
  /\b(shortbread|ginger ?bread|breadstick|biscuit|biscuits|cookie|cookies|cracker|crackers|rusk|khakhra|ladoo|laddu|barfi|burfi|peda|jalebi|gulab jamun|rasgulla|halwa|chocolate|candy|toffee|protein bar|energy bar|granola bar|cake|pastry|muffin|donut|doughnut|brownie|chikki|mysore pak|soan papdi|mithai)\b/i;

const COOKED_FLATBREAD_RE =
  /\b(paratha|parantha|thepla|puri|poori|bhatura|kulcha|naan|lachha|stuffed.*bread|aloo paratha|gobi paratha|methi paratha)\b/i;

const PLAIN_FLATBREAD_RE =
  /\b(roti|chapati|chapatti|phulka|poli|bhakri|jowar roti|bajra roti|makki roti|akki roti|pav|bun|pita|tortilla|puran ?poli)\b/i;

const SLICED_BREAD_RE =
  /\b(bread|toast|loaf|sourdough|baguette|multigrain|whole wheat bread|brown bread|white bread|milk bread|atta bread)\b/i;

const CURD_DAIRY_RE =
  /\b(curd|dahi|yogurt|yoghurt|raita|shrikhand|misti doi|mishti doi|kheer|payasam|pudding|ice cream|custard|kulfi|paneer bhurji)\b/i;

const COUNTABLE_STEAMED_RE =
  /\b(idli|idly|dhokla|khaman|boiled egg|poached egg|ubla anda|modak|momo|momos|steamed)\b/i;

const COUNTABLE_COOKED_RE =
  /\b(dosa|dosai|uttapam|uthappam|pesarattu|chilla|cheela|thalipeeth|vada|wada|medu vada|batata vada|samosa|kachori|pakora|pakoda|bhajiya|bhajji|cutlet|tikki|omelette|omlette|fried egg|scrambled egg|kebab|kabab|appam|paniyaram|kofta|bondas?|bonda|patra|aluchiwadi|kothimbir vadi)\b/i;

const PLAIN_GRAIN_RE =
  /\b(steamed rice|boiled rice|plain rice|white rice|brown rice|cooked rice|bhaat|saadam|sadam|chawal|plain oats|rolled oats|porridge|daliya|dalia|quinoa)\b/i;

const COOKED_RICE_TIFFIN_RE =
  /\b(poha|pohe|upma|khichdi|khichadi|pulao|pulav|biryani|fried rice|jeera rice|lemon rice|curd rice|tamarind rice|puliyogare|bisi bele|pongal|noodles|maggi|pasta|macaroni|vermicelli|semiya|sevai|sabudana|muesli|cornflakes|chiwda|chivda|murmura|bhel)\b/i;

const DAL_CURRY_SABZI_RE =
  /\b(dal|daal|amti|varan|sambar|sambhar|kadhi|sabzi|subzi|bhaji|curry|masala|korma|paneer|chole|chana|rajma|usal|misal|matki|palak|baingan|bhindi|aloo|gobi|matar|chicken|mutton|fish|prawn|egg curry|gravy|stew|stir fry|poriyal|thoran|avial|kootu|pithla|zunka|bharit|bhartha|kuzhambu)\b/i;

const CUT_FRUIT_SALAD_RE =
  /\b(grapes|angoor|pomegranate|anar|berries|strawberry|blueberry|salad|koshimbir|sprouts|papaya|watermelon|muskmelon|pineapple|fruit bowl|fruit chaat)\b/i;

const WHOLE_FRUIT_VEG_RE =
  /\b(banana|kela|apple|seb|mango|aam|orange|santra|guava|peru|chikoo|sapota|pear|plum|peach|kiwi|cucumber|kakdi|carrot|gajar|tomato|onion|radish|fig|anjeer|dates|khajoor)\b/i;

function makeWeightOption(unit: 'g' | 'ml', fine = false): UnitOptionSpec {
  return {
    unit,
    label: unit,
    gramsPerUnit: 1,
    step: fine ? 5 : unit === 'ml' ? 25 : 10,
    min: fine ? 5 : unit === 'ml' ? 25 : 10,
    max: 2000,
  };
}

function inferPieceLabel(text: string): string {
  if (/\bidli|idly\b/i.test(text)) return 'Idli';
  if (/\bdosa|dosai\b/i.test(text)) return 'Dosa';
  if (/\begg|anda|omelette|omlette\b/i.test(text)) return 'Egg';
  if (/\bsandwich\b/i.test(text)) return 'Sandwich';
  if (/\bburger\b/i.test(text)) return 'Burger';
  if (/\bparatha|parantha\b/i.test(text)) return 'Paratha';
  if (/\bthepla\b/i.test(text)) return 'Thepla';
  if (/\bpuri|poori\b/i.test(text)) return 'Puri';
  if (/\bnaan|kulcha\b/i.test(text)) return 'Naan';
  if (/\bvada|wada\b/i.test(text)) return 'Vada';
  if (/\bsamosa\b/i.test(text)) return 'Samosa';
  if (/\bpakora|pakoda\b/i.test(text)) return 'Pakora';
  if (/\bdhokla|khaman\b/i.test(text)) return 'Piece';
  if (/\bbiscuit|cookie|cracker\b/i.test(text)) return 'Biscuit';
  if (/\bkhakhra\b/i.test(text)) return 'Khakhra';
  if (/\bladoo|laddu\b/i.test(text)) return 'Ladoo';
  if (/\bbanana|kela\b/i.test(text)) return 'Banana';
  if (/\bapple|seb\b/i.test(text)) return 'Apple';
  if (/\bmango|aam\b/i.test(text)) return 'Mango';
  if (/\bpav|bun\b/i.test(text)) return 'Pav';
  return 'Piece';
}

function realisticPieceWeight(food: FoodRecord, text: string): number {
  // Use DB grams_per_unit if it's a plausible single-piece weight
  if (food.default_unit === 'piece' && food.grams_per_unit >= 8 && food.grams_per_unit <= 250) {
    // Some INDB rows store recipe batch weight (e.g. Boiled egg = 151g for 3 eggs); guard egg weight
    if (/\b(boiled egg|poached egg|ubla anda|fried egg)\b/i.test(text) && food.grams_per_unit > 90) {
      return 50;
    }
    return Math.round(food.grams_per_unit);
  }
  if ((food.source === 'off' || food.source === 'user_label') && food.grams_per_unit >= 8 && food.grams_per_unit < 100) {
    return Math.round(food.grams_per_unit);
  }
  if (/\b(biscuit|cookie|cracker)\b/i.test(text)) return 12;
  if (/\b(egg|anda)\b/i.test(text)) return 50;
  if (/\bidli|idly\b/i.test(text)) return 40;
  if (/\bdosa|dosai|uttapam|chilla|cheela\b/i.test(text)) return 80;
  if (/\bparatha|parantha|naan|kulcha\b/i.test(text)) return 70;
  if (/\bpuri|poori|thepla|khakhra\b/i.test(text)) return 25;
  if (/\bpav|bun\b/i.test(text)) return 40;
  if (/\bsandwich\b/i.test(text)) return 90;
  if (/\bsamosa|kachori|vada|wada\b/i.test(text)) return 55;
  if (/\bpakora|pakoda|bhajiya\b/i.test(text)) return 25;
  if (/\bbanana|kela\b/i.test(text)) return 100;
  if (/\bapple|seb|orange|guava\b/i.test(text)) return 130;
  if (/\bmango|aam\b/i.test(text)) return 180;
  return 50;
}

/**
 * Deterministically classifies any FoodRecord into its household portion units
 * and scientifically appropriate fat/oil control mode.
 */
export function resolveFoodPortionProfile(
  food: FoodRecord,
  vessel: VesselCalibration = DEFAULT_VESSEL_CALIBRATION,
): FoodPortionProfile {
  const text = `${food.name_en} ${food.aliases.join(' ')}`;
  const katoriG = Math.round(
    food.default_unit === 'katori' && food.grams_per_unit >= 60 && food.grams_per_unit <= 260
      ? resolveGramsPerUnit(food, 'katori', vessel)
      : vessel.katori_ml,
  );
  const ladleG = Math.round(vessel.ladle_ml);
  const plateG = Math.round(vessel.katori_ml * 2);
  const rotiG = Math.round(
    food.default_unit === 'roti' && food.grams_per_unit >= 20 && food.grams_per_unit <= 80
      ? resolveGramsPerUnit(food, 'roti', vessel)
      : vessel.roti_g,
  );

  // 1. Spreads, Oils, Condiments & Nuts/Seeds
  if (SPREAD_CONDIMENT_NUT_RE.test(text) && !DISH_WITH_BUTTER_IN_NAME_RE.test(text)) {
    const isSmallSpoonDefault = /\b(ghee|oil|sugar|jaggery|honey|pickle|achar|salt)\b/i.test(text);
    return {
      archetype: 'spread_condiment_nut',
      defaultUnit: isSmallSpoonDefault ? 'tsp' : 'tbsp',
      defaultQty: 1,
      unitOptions: [
        { unit: 'tsp', label: 'Tsp', gramsPerUnit: 5, step: 0.5, min: 0.5, max: 20 },
        { unit: 'tbsp', label: 'Tbsp', gramsPerUnit: 15, step: 0.5, min: 0.5, max: 20 },
        makeWeightOption('g', true),
      ],
      fatMode: 'none',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: 0,
    };
  }

  // 2. Beverages & Liquids
  if (BEVERAGE_RE.test(text) && !NOT_A_BEVERAGE_RE.test(text)) {
    const isCupDefault = /\b(chai|tea|coffee|espresso|espreso|latte|cappuccino|soup|broth|rasam|kahwa)\b/i.test(text);
    const isRasamOrSoup = /\b(soup|rasam)\b/i.test(text);
    return {
      archetype: 'beverage',
      defaultUnit: isCupDefault ? 'cup' : 'glass',
      defaultQty: 1,
      unitOptions: [
        { unit: 'cup', label: 'Cup', gramsPerUnit: 150, step: 0.5, min: 0.5, max: 10 },
        { unit: 'glass', label: 'Glass', gramsPerUnit: 250, step: 0.5, min: 0.5, max: 10 },
        makeWeightOption('ml'),
      ],
      fatMode: isRasamOrSoup ? 'cooking_oil' : 'none',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: isRasamOrSoup ? undefined : 0,
    };
  }

  // 3. Compound Bread Dishes (must precede Sliced Bread)
  if (COMPOUND_BREAD_UPMA_RE.test(text)) {
    return {
      archetype: 'cooked_rice_tiffin',
      defaultUnit: 'katori',
      defaultQty: 1,
      unitOptions: [
        { unit: 'katori', label: 'Katori', gramsPerUnit: katoriG, step: 0.5, min: 0.5, max: 10 },
        { unit: 'plate', label: 'Plate', gramsPerUnit: plateG, step: 0.5, min: 0.5, max: 6 },
        makeWeightOption('g'),
      ],
      fatMode: 'cooking_oil',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: undefined,
    };
  }

  if (COMPOUND_BREAD_FRIED_RE.test(text)) {
    const pieceG = realisticPieceWeight(food, text);
    return {
      archetype: 'countable_cooked',
      defaultUnit: 'piece',
      defaultQty: 1,
      unitOptions: [
        { unit: 'piece', label: inferPieceLabel(text), gramsPerUnit: pieceG, step: 0.5, min: 0.5, max: 15 },
        makeWeightOption('g'),
      ],
      fatMode: 'cooking_oil',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: undefined,
    };
  }

  if (COMPOUND_BREAD_DESSERT_RE.test(text)) {
    return {
      archetype: 'curd_dairy',
      defaultUnit: 'katori',
      defaultQty: 1,
      unitOptions: [
        { unit: 'katori', label: 'Katori', gramsPerUnit: katoriG, step: 0.5, min: 0.5, max: 10 },
        { unit: 'tbsp', label: 'Tbsp', gramsPerUnit: 15, step: 0.5, min: 0.5, max: 20 },
        makeWeightOption('g'),
      ],
      fatMode: 'none',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: 0,
    };
  }

  if (SANDWICH_WRAP_RE.test(text)) {
    const pieceG = realisticPieceWeight(food, text);
    return {
      archetype: 'countable_steamed',
      defaultUnit: 'piece',
      defaultQty: 1,
      unitOptions: [
        { unit: 'piece', label: inferPieceLabel(text), gramsPerUnit: pieceG, step: 0.5, min: 0.5, max: 10 },
        makeWeightOption('g'),
      ],
      fatMode: 'optional_topping',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: 0,
    };
  }

  if (BISCUIT_SWEET_RE.test(text)) {
    const pieceG = realisticPieceWeight(food, text);
    const isKhakhra = /\bkhakhra\b/i.test(text);
    return {
      archetype: 'biscuit_sweet',
      defaultUnit: 'piece',
      defaultQty: /\b(biscuit|cookie|cracker)\b/i.test(text) ? 2 : 1,
      unitOptions: [
        { unit: 'piece', label: inferPieceLabel(text), gramsPerUnit: pieceG, step: 1, min: 0.5, max: 20 },
        makeWeightOption('g'),
      ],
      fatMode: isKhakhra ? 'optional_topping' : 'none',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: 0,
    };
  }

  // 4. Cooked Flatbreads (Paratha, Thepla, Puri, Naan)
  if (COOKED_FLATBREAD_RE.test(text)) {
    const pieceG = realisticPieceWeight(food, text);
    return {
      archetype: 'cooked_flatbread',
      defaultUnit: 'piece',
      defaultQty: 1,
      unitOptions: [
        { unit: 'piece', label: inferPieceLabel(text), gramsPerUnit: pieceG, step: 0.5, min: 0.5, max: 12 },
        makeWeightOption('g'),
      ],
      fatMode: 'cooking_oil',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: undefined,
    };
  }

  // 5. Plain Flatbreads (Roti, Poli, Chapati, Phulka, Bhakri, Pav)
  if (PLAIN_FLATBREAD_RE.test(text)) {
    const isPav = /\b(pav|bun)\b/i.test(text);
    return {
      archetype: 'plain_flatbread',
      defaultUnit: isPav ? 'piece' : 'roti',
      defaultQty: 2,
      unitOptions: isPav
        ? [
            { unit: 'piece', label: 'Pav', gramsPerUnit: 40, step: 0.5, min: 0.5, max: 12 },
            makeWeightOption('g'),
          ]
        : [
            { unit: 'roti', label: 'Roti', gramsPerUnit: rotiG, step: 0.5, min: 0.5, max: 12 },
            makeWeightOption('g'),
          ],
      fatMode: 'optional_topping',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: 0,
    };
  }

  // 6. Sliced Bread & Toast (English Oven Whole Wheat Bread, Brown/Multigrain Bread, Toast)
  if (SLICED_BREAD_RE.test(text)) {
    const sliceG =
      (food.source === 'off' || food.source === 'user_label') &&
      food.grams_per_unit >= 20 &&
      food.grams_per_unit <= 45
        ? Math.round(food.grams_per_unit)
        : 30;
    return {
      archetype: 'sliced_bread',
      defaultUnit: 'slice',
      defaultQty: 2,
      unitOptions: [
        { unit: 'slice', label: 'Slice', gramsPerUnit: sliceG, step: 1, min: 0.5, max: 12 },
        makeWeightOption('g'),
      ],
      fatMode: 'optional_topping',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: 0,
    };
  }

  // 7. Curd, Raita & Plain Dairy
  if (CURD_DAIRY_RE.test(text) && !/\bpaneer bhurji\b/i.test(text)) {
    return {
      archetype: 'curd_dairy',
      defaultUnit: 'katori',
      defaultQty: 1,
      unitOptions: [
        { unit: 'katori', label: 'Katori', gramsPerUnit: katoriG, step: 0.5, min: 0.5, max: 10 },
        { unit: 'tbsp', label: 'Tbsp', gramsPerUnit: 15, step: 0.5, min: 0.5, max: 20 },
        makeWeightOption('g'),
      ],
      fatMode: 'none',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: 0,
    };
  }

  // 8. Countable Steamed / Boiled (Idli, Dhokla, Boiled Egg, Momo)
  if (COUNTABLE_STEAMED_RE.test(text)) {
    const pieceG = realisticPieceWeight(food, text);
    return {
      archetype: 'countable_steamed',
      defaultUnit: 'piece',
      defaultQty: /\bidli|idly\b/i.test(text) ? 2 : 1,
      unitOptions: [
        { unit: 'piece', label: inferPieceLabel(text), gramsPerUnit: pieceG, step: 0.5, min: 0.5, max: 15 },
        makeWeightOption('g'),
      ],
      fatMode: 'optional_topping',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: 0,
    };
  }

  // 9. Countable Cooked / Fried (Dosa, Vada, Samosa, Pakora, Omelette)
  if (COUNTABLE_COOKED_RE.test(text)) {
    const pieceG = realisticPieceWeight(food, text);
    return {
      archetype: 'countable_cooked',
      defaultUnit: 'piece',
      defaultQty: 1,
      unitOptions: [
        { unit: 'piece', label: inferPieceLabel(text), gramsPerUnit: pieceG, step: 0.5, min: 0.5, max: 15 },
        makeWeightOption('g'),
      ],
      fatMode: 'cooking_oil',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: undefined,
    };
  }

  // 10. Plain Steamed Rice / Plain Oats / Porridge
  if (PLAIN_GRAIN_RE.test(text) && !COOKED_RICE_TIFFIN_RE.test(text)) {
    return {
      archetype: 'steamed_plain_grain',
      defaultUnit: 'katori',
      defaultQty: 1,
      unitOptions: [
        { unit: 'katori', label: 'Katori', gramsPerUnit: katoriG, step: 0.5, min: 0.5, max: 10 },
        { unit: 'plate', label: 'Plate', gramsPerUnit: plateG, step: 0.5, min: 0.5, max: 6 },
        { unit: 'tbsp', label: 'Tbsp', gramsPerUnit: 15, step: 0.5, min: 0.5, max: 20 },
        makeWeightOption('g'),
      ],
      fatMode: 'optional_topping',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: 0,
    };
  }

  // 11. Cooked Rice & Tiffin (Poha, Upma, Khichdi, Pulao, Biryani, Noodles)
  if (COOKED_RICE_TIFFIN_RE.test(text)) {
    const isDryCereal = /\b(muesli|cornflakes|chiwda|chivda|murmura)\b/i.test(text);
    return {
      archetype: 'cooked_rice_tiffin',
      defaultUnit: 'katori',
      defaultQty: 1,
      unitOptions: [
        { unit: 'katori', label: 'Katori', gramsPerUnit: katoriG, step: 0.5, min: 0.5, max: 10 },
        { unit: 'plate', label: 'Plate', gramsPerUnit: plateG, step: 0.5, min: 0.5, max: 6 },
        { unit: 'tbsp', label: 'Tbsp', gramsPerUnit: 15, step: 0.5, min: 0.5, max: 20 },
        makeWeightOption('g'),
      ],
      fatMode: isDryCereal ? 'none' : 'cooking_oil',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: isDryCereal ? 0 : undefined,
    };
  }

  // 12. Cooked Dals, Gravies, Curries & Sabzi
  if (food.state === 'cooked' && DAL_CURRY_SABZI_RE.test(text)) {
    return {
      archetype: 'dal_curry_sabzi',
      defaultUnit: 'katori',
      defaultQty: 1,
      unitOptions: [
        { unit: 'katori', label: 'Katori', gramsPerUnit: katoriG, step: 0.5, min: 0.5, max: 10 },
        { unit: 'ladle', label: 'Ladle', gramsPerUnit: ladleG, step: 0.5, min: 0.5, max: 12 },
        { unit: 'tbsp', label: 'Tbsp', gramsPerUnit: 15, step: 0.5, min: 0.5, max: 20 },
        makeWeightOption('g'),
      ],
      fatMode: 'cooking_oil',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: undefined,
    };
  }

  // 13. Fruits, Salads & Raw Whole Vegetables
  if (CUT_FRUIT_SALAD_RE.test(text) && !DAL_CURRY_SABZI_RE.test(text)) {
    return {
      archetype: 'fruit_salad',
      defaultUnit: 'katori',
      defaultQty: 1,
      unitOptions: [
        { unit: 'katori', label: 'Katori', gramsPerUnit: katoriG, step: 0.5, min: 0.5, max: 10 },
        makeWeightOption('g'),
      ],
      fatMode: 'none',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: 0,
    };
  }

  if (WHOLE_FRUIT_VEG_RE.test(text) && !DAL_CURRY_SABZI_RE.test(text)) {
    const pieceG = realisticPieceWeight(food, text);
    return {
      archetype: 'fruit_salad',
      defaultUnit: 'piece',
      defaultQty: 1,
      unitOptions: [
        { unit: 'piece', label: inferPieceLabel(text), gramsPerUnit: pieceG, step: 0.5, min: 0.5, max: 10 },
        { unit: 'katori', label: 'Katori', gramsPerUnit: katoriG, step: 0.5, min: 0.5, max: 10 },
        makeWeightOption('g'),
      ],
      fatMode: 'none',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: 0,
    };
  }

  // 14. Packaged Foods General Fallback (OFF / user_label)
  if (food.source === 'off' || food.source === 'user_label') {
    const hasSpecificServing = food.grams_per_unit >= 10 && food.grams_per_unit < 100;
    if (hasSpecificServing) {
      const servingG = Math.round(food.grams_per_unit);
      return {
        archetype: 'packaged_general',
        defaultUnit: 'serving',
        defaultQty: 1,
        unitOptions: [
          { unit: 'serving', label: `Serving (${servingG}g)`, gramsPerUnit: servingG, step: 0.5, min: 0.5, max: 10 },
          { unit: 'katori', label: 'Katori', gramsPerUnit: katoriG, step: 0.5, min: 0.5, max: 10 },
          makeWeightOption('g'),
        ],
        fatMode: 'none',
        defaultOilLevel: 'normal',
        defaultOilTspOverride: 0,
      };
    }

    return {
      archetype: 'packaged_general',
      defaultUnit: 'g',
      defaultQty: 50,
      unitOptions: [
        makeWeightOption('g'),
        { unit: 'katori', label: 'Katori', gramsPerUnit: katoriG, step: 0.5, min: 0.5, max: 10 },
        { unit: 'piece', label: 'Piece', gramsPerUnit: 30, step: 0.5, min: 0.5, max: 20 },
      ],
      fatMode: 'none',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: 0,
    };
  }

  // 15. Raw Ingredients Fallback (IFCT / USDA raw)
  if (food.state === 'raw') {
    const cookable = resolveCookingYieldProfile(food).supportsCookedToggle;
    return {
      archetype: 'raw_ingredient',
      defaultUnit: 'g',
      defaultQty: 50,
      unitOptions: [
        makeWeightOption('g'),
        { unit: 'tbsp', label: 'Tbsp', gramsPerUnit: 15, step: 0.5, min: 0.5, max: 20 },
        { unit: 'katori', label: 'Katori', gramsPerUnit: katoriG, step: 0.5, min: 0.5, max: 10 },
      ],
      fatMode: cookable ? 'cooking_oil' : 'none',
      defaultOilLevel: 'none',
      defaultOilTspOverride: cookable ? undefined : 0,
    };
  }

  // 16. Cooked INDB/USDA Fallback
  if (food.default_unit === 'piece') {
    const pieceG = realisticPieceWeight(food, text);
    return {
      archetype: 'cooked_general',
      defaultUnit: 'piece',
      defaultQty: 1,
      unitOptions: [
        { unit: 'piece', label: 'Piece', gramsPerUnit: pieceG, step: 0.5, min: 0.5, max: 15 },
        makeWeightOption('g'),
      ],
      fatMode: 'cooking_oil',
      defaultOilLevel: 'normal',
      defaultOilTspOverride: undefined,
    };
  }

  return {
    archetype: 'cooked_general',
    defaultUnit: 'katori',
    defaultQty: 1,
    unitOptions: [
      { unit: 'katori', label: 'Katori', gramsPerUnit: katoriG, step: 0.5, min: 0.5, max: 10 },
      { unit: 'ladle', label: 'Ladle', gramsPerUnit: ladleG, step: 0.5, min: 0.5, max: 12 },
      { unit: 'tbsp', label: 'Tbsp', gramsPerUnit: 15, step: 0.5, min: 0.5, max: 20 },
      makeWeightOption('g'),
    ],
    fatMode: 'cooking_oil',
    defaultOilLevel: 'normal',
    defaultOilTspOverride: undefined,
  };
}

/**
 * Converts quantity cleanly by weight when switching between two units on the same dish
 * (e.g., 2 slices <-> 60 g, 1 katori <-> 150 g), rounded to the target unit's step.
 */
export function convertUnitQuantity(params: {
  currentUnit: HouseholdUnit;
  currentQty: number;
  currentGramsPerUnit?: number;
  nextUnit: HouseholdUnit;
  profile: FoodPortionProfile;
}): { qty: number; gramsPerUnit: number } {
  const { currentUnit, currentQty, currentGramsPerUnit, nextUnit, profile } = params;
  const currentOpt = profile.unitOptions.find((o) => o.unit === currentUnit);
  const nextOpt = profile.unitOptions.find((o) => o.unit === nextUnit);

  const fromGramsPerUnit = currentGramsPerUnit ?? currentOpt?.gramsPerUnit ?? 1;
  const toGramsPerUnit = nextOpt?.gramsPerUnit ?? 1;
  const step = nextOpt?.step ?? (nextUnit === 'g' || nextUnit === 'ml' ? 10 : 0.5);
  const min = nextOpt?.min ?? step;
  const max = nextOpt?.max ?? (nextUnit === 'g' || nextUnit === 'ml' ? 2000 : 20);

  const currentTotalGrams = currentQty * fromGramsPerUnit;
  const rawNextQty = currentTotalGrams / Math.max(0.01, toGramsPerUnit);
  const snapped = Math.round(rawNextQty / step) * step;
  const clamped = Math.min(max, Math.max(min, snapped));

  // Avoid floating point noise like 1.5000000000002
  const cleanQty = Math.round(clamped * 100) / 100;
  return { qty: cleanQty, gramsPerUnit: toGramsPerUnit };
}
