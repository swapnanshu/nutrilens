import type { IndbRawRow } from './parsers/indb.js';
import type { IfctRawRow } from './parsers/ifct.js';
import type { UsdaFoodInput } from './parsers/usda.js';
import type { OffRawProduct } from './parsers/off-india.js';

/**
 * Deterministic starter sample dataset used for offline ETL pipeline verification
 * and the 50-term regional transliteration alias test suite.
 * In full catalog builds, replace/augment via raw dumps in scripts/etl/raw/.
 */
export const SAMPLE_INDB_COOKED_ROWS: readonly IndbRawRow[] = [
  { food_code: 'wheat_chapati', food_name: 'Wheat Chapati', state: 'cooked', serving_unit: 'roti', unit_serving_g: 35, energy_kcal: 297, protein_g: 9.8, carb_g: 56.4, fat_g: 3.7, fibre_g: 8.2, sodium_mg: 190, iron_mg: 3.1, calcium_mg: 28, vitc_mg: 'NA', folate_ug: 24, vitb12_ug: 'NA', diet_tags: 'veg|vegan|jain_ok', cuisine_tags: 'maharashtrian|north_indian|south_indian' },
  { food_code: 'jowar_bhakri', food_name: 'Jowar Bhakri', state: 'cooked', serving_unit: 'roti', unit_serving_g: 60, energy_kcal: 255, protein_g: 7.4, carb_g: 51.2, fat_g: 1.8, fibre_g: 7.5, sodium_mg: 120, iron_mg: 3.0, calcium_mg: 22, vitc_mg: 'NA', folate_ug: 20, vitb12_ug: 'NA', diet_tags: 'veg|vegan|jain_ok', cuisine_tags: 'maharashtrian|south_indian' },
  { food_code: 'bajra_bhakri', food_name: 'Bajra Bhakri', state: 'cooked', serving_unit: 'roti', unit_serving_g: 60, energy_kcal: 270, protein_g: 8.2, carb_g: 49.5, fat_g: 3.6, fibre_g: 8.1, sodium_mg: 125, iron_mg: 4.5, calcium_mg: 26, vitc_mg: 'NA', folate_ug: 25, vitb12_ug: 'NA', diet_tags: 'veg|vegan|jain_ok', cuisine_tags: 'maharashtrian|north_indian' },
  { food_code: 'steamed_rice', food_name: 'Steamed White Rice', state: 'cooked', serving_unit: 'katori', unit_serving_g: 150, energy_kcal: 130, protein_g: 2.7, carb_g: 28.2, fat_g: 0.3, fibre_g: 0.4, sodium_mg: 2, iron_mg: 0.2, calcium_mg: 3, vitc_mg: 'NA', folate_ug: 3, vitb12_ug: 'NA', diet_tags: 'veg|vegan|jain_ok', cuisine_tags: 'maharashtrian|north_indian|south_indian' },
  { food_code: 'toor_dal_amti', food_name: 'Toor Dal Amti', state: 'cooked', serving_unit: 'katori', unit_serving_g: 150, energy_kcal: 110, protein_g: 5.4, carb_g: 14.0, fat_g: 3.5, fibre_g: 3.2, sodium_mg: 240, iron_mg: 1.5, calcium_mg: 22, vitc_mg: 2.0, folate_ug: 45, vitb12_ug: 'NA', diet_tags: 'veg|vegan', cuisine_tags: 'maharashtrian|north_indian|south_indian' },
  { food_code: 'sambar', food_name: 'South Indian Sambar', state: 'cooked', serving_unit: 'katori', unit_serving_g: 150, energy_kcal: 86, protein_g: 3.6, carb_g: 12.1, fat_g: 2.4, fibre_g: 2.9, sodium_mg: 290, iron_mg: 1.3, calcium_mg: 28, vitc_mg: 5.2, folate_ug: 36, vitb12_ug: 'NA', diet_tags: 'veg|vegan', cuisine_tags: 'south_indian' },
  { food_code: 'rasam', food_name: 'Tomato Pepper Rasam', state: 'cooked', serving_unit: 'katori', unit_serving_g: 150, energy_kcal: 38, protein_g: 1.1, carb_g: 5.8, fat_g: 1.1, fibre_g: 0.9, sodium_mg: 310, iron_mg: 0.6, calcium_mg: 16, vitc_mg: 7.4, folate_ug: 11, vitb12_ug: 'NA', diet_tags: 'veg|vegan', cuisine_tags: 'south_indian|maharashtrian' },
  { food_code: 'kanda_poha', food_name: 'Kanda Poha', state: 'cooked', serving_unit: 'katori', unit_serving_g: 150, energy_kcal: 158, protein_g: 3.5, carb_g: 26.8, fat_g: 4.1, fibre_g: 2.1, sodium_mg: 260, iron_mg: 2.8, calcium_mg: 14, vitc_mg: 6.5, folate_ug: 12, vitb12_ug: 'NA', diet_tags: 'veg|vegan', cuisine_tags: 'maharashtrian|north_indian|south_indian' },
  { food_code: 'rava_upma', food_name: 'Rava Upma', state: 'cooked', serving_unit: 'katori', unit_serving_g: 150, energy_kcal: 162, protein_g: 4.1, carb_g: 25.4, fat_g: 4.8, fibre_g: 1.9, sodium_mg: 280, iron_mg: 0.9, calcium_mg: 18, vitc_mg: 3.0, folate_ug: 14, vitb12_ug: 'NA', diet_tags: 'veg|vegan', cuisine_tags: 'maharashtrian|south_indian|north_indian' },
  { food_code: 'idli', food_name: 'Steamed Rice Idli', state: 'cooked', serving_unit: 'piece', unit_serving_g: 40, energy_kcal: 146, protein_g: 4.4, carb_g: 30.2, fat_g: 0.6, fibre_g: 1.5, sodium_mg: 195, iron_mg: 0.7, calcium_mg: 14, vitc_mg: 'NA', folate_ug: 18, vitb12_ug: 'NA', diet_tags: 'veg|vegan|jain_ok', cuisine_tags: 'south_indian' },
  { food_code: 'plain_dosa', food_name: 'Plain Rice Dosa', state: 'cooked', serving_unit: 'piece', unit_serving_g: 75, energy_kcal: 195, protein_g: 4.9, carb_g: 33.0, fat_g: 4.7, fibre_g: 1.7, sodium_mg: 240, iron_mg: 0.9, calcium_mg: 18, vitc_mg: 'NA', folate_ug: 20, vitb12_ug: 'NA', diet_tags: 'veg|vegan|jain_ok', cuisine_tags: 'south_indian' },
  { food_code: 'moong_dal_khichdi', food_name: 'Moong Dal Khichdi', state: 'cooked', serving_unit: 'katori', unit_serving_g: 150, energy_kcal: 128, protein_g: 4.8, carb_g: 20.6, fat_g: 2.7, fibre_g: 2.3, sodium_mg: 210, iron_mg: 1.2, calcium_mg: 19, vitc_mg: 'NA', folate_ug: 32, vitb12_ug: 'NA', diet_tags: 'veg|jain_ok', cuisine_tags: 'maharashtrian|north_indian|south_indian' },
  { food_code: 'curd_dahi', food_name: 'Plain Curd', state: 'cooked', serving_unit: 'katori', unit_serving_g: 150, energy_kcal: 60, protein_g: 3.1, carb_g: 4.6, fat_g: 3.2, fibre_g: 0, sodium_mg: 42, iron_mg: 0.1, calcium_mg: 149, vitc_mg: 1.0, folate_ug: 11, vitb12_ug: 0.35, diet_tags: 'veg|jain_ok', cuisine_tags: 'maharashtrian|north_indian|south_indian' },
  { food_code: 'buttermilk_chaas', food_name: 'Spiced Buttermilk', state: 'cooked', serving_unit: 'katori', unit_serving_g: 180, energy_kcal: 24, protein_g: 1.2, carb_g: 2.1, fat_g: 1.1, fibre_g: 0, sodium_mg: 140, iron_mg: 0.05, calcium_mg: 58, vitc_mg: 0.8, folate_ug: 4, vitb12_ug: 0.12, diet_tags: 'veg|jain_ok', cuisine_tags: 'maharashtrian|north_indian|south_indian' },
  { food_code: 'bhindi_sabzi', food_name: 'Okra Stir Fry', state: 'cooked', serving_unit: 'katori', unit_serving_g: 120, energy_kcal: 112, protein_g: 2.4, carb_g: 9.8, fat_g: 7.2, fibre_g: 4.1, sodium_mg: 230, iron_mg: 0.9, calcium_mg: 78, vitc_mg: 14.5, folate_ug: 46, vitb12_ug: 'NA', diet_tags: 'veg|vegan', cuisine_tags: 'maharashtrian|north_indian|south_indian' },
  { food_code: 'aloo_sabzi', food_name: 'Potato Stir Fry', state: 'cooked', serving_unit: 'katori', unit_serving_g: 140, energy_kcal: 138, protein_g: 2.3, carb_g: 20.4, fat_g: 5.2, fibre_g: 2.1, sodium_mg: 250, iron_mg: 0.7, calcium_mg: 15, vitc_mg: 11.2, folate_ug: 14, vitb12_ug: 'NA', diet_tags: 'veg|vegan', cuisine_tags: 'maharashtrian|north_indian|south_indian' },
  { food_code: 'palak_sabzi', food_name: 'Spinach Stir Fry', state: 'cooked', serving_unit: 'katori', unit_serving_g: 120, energy_kcal: 78, protein_g: 2.9, carb_g: 4.8, fat_g: 5.4, fibre_g: 2.8, sodium_mg: 215, iron_mg: 2.9, calcium_mg: 98, vitc_mg: 18.0, folate_ug: 112, vitb12_ug: 'NA', diet_tags: 'veg|vegan', cuisine_tags: 'maharashtrian|north_indian|south_indian' },
  { food_code: 'baingan_bharta', food_name: 'Roasted Eggplant Mash', state: 'cooked', serving_unit: 'katori', unit_serving_g: 130, energy_kcal: 94, protein_g: 1.8, carb_g: 8.6, fat_g: 5.9, fibre_g: 3.4, sodium_mg: 245, iron_mg: 0.6, calcium_mg: 22, vitc_mg: 6.1, folate_ug: 21, vitb12_ug: 'NA', diet_tags: 'veg|vegan', cuisine_tags: 'maharashtrian|north_indian|south_indian' },
  { food_code: 'rajma_curry', food_name: 'Kidney Bean Curry', state: 'cooked', serving_unit: 'katori', unit_serving_g: 150, energy_kcal: 134, protein_g: 6.2, carb_g: 18.2, fat_g: 4.1, fibre_g: 5.2, sodium_mg: 270, iron_mg: 2.2, calcium_mg: 38, vitc_mg: 2.4, folate_ug: 64, vitb12_ug: 'NA', diet_tags: 'veg|vegan', cuisine_tags: 'north_indian' },
  { food_code: 'chole_curry', food_name: 'Chickpea Curry', state: 'cooked', serving_unit: 'katori', unit_serving_g: 150, energy_kcal: 148, protein_g: 6.4, carb_g: 19.5, fat_g: 5.0, fibre_g: 4.9, sodium_mg: 295, iron_mg: 2.4, calcium_mg: 44, vitc_mg: 2.1, folate_ug: 68, vitb12_ug: 'NA', diet_tags: 'veg|vegan', cuisine_tags: 'north_indian|maharashtrian' },
  { food_code: 'paneer_bhurji', food_name: 'Scrambled Paneer', state: 'cooked', serving_unit: 'katori', unit_serving_g: 130, energy_kcal: 224, protein_g: 12.8, carb_g: 5.1, fat_g: 16.8, fibre_g: 1.0, sodium_mg: 280, iron_mg: 0.8, calcium_mg: 265, vitc_mg: 4.2, folate_ug: 16, vitb12_ug: 0.6, diet_tags: 'veg', cuisine_tags: 'north_indian' },
  { food_code: 'sabudana_khichdi', food_name: 'Sabudana Khichdi', state: 'cooked', serving_unit: 'katori', unit_serving_g: 150, energy_kcal: 225, protein_g: 4.1, carb_g: 36.2, fat_g: 7.4, fibre_g: 1.8, sodium_mg: 210, iron_mg: 0.9, calcium_mg: 18, vitc_mg: 2.5, folate_ug: 16, vitb12_ug: 'NA', diet_tags: 'veg|vegan', cuisine_tags: 'maharashtrian|north_indian' },
  { food_code: 'thalipeeth', food_name: 'Multigrain Thalipeeth', state: 'cooked', serving_unit: 'roti', unit_serving_g: 65, energy_kcal: 242, protein_g: 7.8, carb_g: 39.4, fat_g: 5.8, fibre_g: 6.4, sodium_mg: 260, iron_mg: 3.1, calcium_mg: 34, vitc_mg: 2.0, folate_ug: 28, vitb12_ug: 'NA', diet_tags: 'veg|vegan', cuisine_tags: 'maharashtrian' },
  { food_code: 'zunka', food_name: 'Besan Zunka', state: 'cooked', serving_unit: 'katori', unit_serving_g: 120, energy_kcal: 168, protein_g: 7.2, carb_g: 18.4, fat_g: 7.3, fibre_g: 3.6, sodium_mg: 270, iron_mg: 2.1, calcium_mg: 26, vitc_mg: 3.5, folate_ug: 48, vitb12_ug: 'NA', diet_tags: 'veg|vegan', cuisine_tags: 'maharashtrian' },
  { food_code: 'boiled_egg', food_name: 'Boiled Egg', state: 'cooked', serving_unit: 'piece', unit_serving_g: 50, energy_kcal: 155, protein_g: 12.6, carb_g: 1.1, fat_g: 10.6, fibre_g: 0, sodium_mg: 124, iron_mg: 1.2, calcium_mg: 50, vitc_mg: 0, folate_ug: 44, vitb12_ug: 1.1, diet_tags: 'egg', cuisine_tags: 'maharashtrian|north_indian|south_indian' },
];

export const SAMPLE_IFCT_RAW_ROWS: readonly IfctRawRow[] = [
  { code: 'A001', name: 'Wheat Flour Whole (Atta) Raw', enerc_kcal: 320, protcnt: 10.57, choavldf: 64.17, fatce: 1.53, fibtg: 11.36, na: 2.04, fe: 4.1, ca: 30.94, vitc: 0, folsum: 29.22, vitb12: 'NA', diet_tags: 'veg|vegan|jain_ok', aliases: 'atta|gehu atta|kanik' },
  { code: 'B014', name: 'Red Gram Dal (Toor Dal) Raw', enerc_kcal: 330, protcnt: 21.7, choavldf: 55.23, fatce: 1.56, fibtg: 9.06, na: 18.0, fe: 3.9, ca: 71.7, vitc: 0, folsum: 229, vitb12: 'NA', diet_tags: 'veg|vegan|jain_ok', aliases: 'toor dal raw|tuvar dal raw' },
  { code: 'E008', name: 'Banana Ripe Robusta', enerc_kcal: 105, protcnt: 1.25, choavldf: 23.8, fatce: 0.32, fibtg: 2.21, na: 1.2, fe: 0.4, ca: 6.77, vitc: 8.06, folsum: 16.4, vitb12: 'NA', diet_tags: 'veg|vegan|jain_ok', aliases: 'kela|kele|vazhaipazham|balehannu' },
];

export const SAMPLE_USDA_RECORDS: readonly UsdaFoodInput[] = [
  {
    fdcId: 171705,
    description: 'Avocado, raw',
    state: 'raw',
    nutrients: {
      kcal: 160,
      protein_g: 2.0,
      carbs_g: 8.5,
      fat_g: 14.7,
      fibre_g: 6.7,
      sodium_mg: 7,
      added_sugar_g: null,
      iron_mg: 0.55,
      calcium_mg: 12,
      vit_c_mg: 10,
      folate_ug: 81,
      vit_b12_ug: 0,
    },
    aliases: ['butter fruit', 'makhanphal'],
  },
];

export const SAMPLE_OFF_INDIA_PRODUCTS: readonly OffRawProduct[] = [
  {
    code: '8901058000123',
    product_name: 'Whole Wheat Marie Biscuits',
    brands: 'Sample India Bakery',
    countries_tags: ['en:india'],
    allergens_tags: ['en:gluten', 'en:milk'],
    ingredients_analysis_tags: ['en:vegetarian'],
    serving_quantity: 25,
    nutriments: {
      'energy-kcal_100g': 442,
      proteins_100g: 8.1,
      carbohydrates_100g: 76.5,
      fat_100g: 11.4,
      fiber_100g: 3.2,
      sodium_100g: 0.34, // 340 mg
      'added-sugars_100g': 18.5,
      iron_100g: null,
      calcium_100g: null,
      'vitamin-c_100g': null,
      'vitamin-b9_100g': null,
      'vitamin-b12_100g': null,
    },
  },
  {
    code: '8901262010016',
    product_name: 'Pasteurized Toned Milk',
    brands: 'Sample Dairy India',
    countries_tags: ['en:india'],
    allergens_tags: ['en:milk'],
    ingredients_analysis_tags: ['en:vegetarian'],
    serving_quantity: 200,
    nutriments: {
      'energy-kcal_100g': 59,
      proteins_100g: 3.0,
      carbohydrates_100g: 4.8,
      fat_100g: 3.0,
      fiber_100g: 0,
      sodium_100g: 0.044, // 44 mg
      'added-sugars_100g': 0,
      iron_100g: null,
      calcium_100g: 0.12, // 120 mg
      'vitamin-c_100g': null,
      'vitamin-b9_100g': null,
      'vitamin-b12_100g': null,
    },
  },
];
