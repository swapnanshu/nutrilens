import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { FoodRecord } from '@nutrilens/shared';
import {
  evaluateShipGate,
  formatBenchmarkMarkdownReport,
  groupRowsIntoMeals,
  parseKitchenScaleCsv,
  runCatalogCalibration100Meals,
  type EvaluatedMeal,
} from '../benchmark-100-meals.js';

describe('M5 100-Meal Benchmark & V1 Ship Gate Evaluator', () => {
  it('parses the kitchen-scale CSV template and groups multi-item thalis by meal_id', () => {
    const templatePath = resolve(__dirname, '../../docs/kitchen-scale-100-meal-template.csv');
    const csv = readFileSync(templatePath, 'utf-8');
    const rows = parseKitchenScaleCsv(csv);
    expect(rows.length).toBe(4);

    const meals = groupRowsIntoMeals(rows);
    expect(meals.length).toBe(3);

    const m001 = meals.find((m) => m.meal_id === 'M001');
    expect(m001).toBeDefined();
    expect(m001?.is_multi_item_thali).toBe(true);
    expect(m001?.item_count).toBe(2);
    expect(m001?.ground_truth_kcal).toBe(373);
  });

  it('evaluates V1 Ship Gate PASS when all thresholds are met', () => {
    const meals: EvaluatedMeal[] = [];
    // 50 single/saved-combo meals: 42/50 (84%) Tier 2 hit, 40/50 (80%) within kcal range, 48/50 (96%) <=2 taps
    for (let i = 0; i < 50; i += 1) {
      meals.push({
        meal_id: `S-${i}`,
        date_iso: '2026-12-20',
        cuisine_region: 'maharashtrian',
        meal_type: 'home_cooked',
        is_multi_item_thali: false,
        is_saved_house_recipe: i < 15,
        item_count: 1,
        ground_truth_kcal: 300,
        displayed_kcal_min: 250,
        displayed_kcal_max: 350,
        gt_within_range: i < 40,
        tier2_top5_hit: i < 42,
        tier3_item_recall_pct: null,
        tier3_json_valid: null,
        correction_taps: i < 48 ? 1 : 3,
      });
    }
    // 50 multi-item thalis: 86% item recall, 49/50 (98%) valid JSON, 38/50 (76%) within kcal range, 46/50 (92%) <=2 taps
    for (let i = 0; i < 50; i += 1) {
      meals.push({
        meal_id: `T-${i}`,
        date_iso: '2026-12-20',
        cuisine_region: 'north_indian',
        meal_type: 'home_cooked',
        is_multi_item_thali: true,
        is_saved_house_recipe: false,
        item_count: 3,
        ground_truth_kcal: 620,
        displayed_kcal_min: 520,
        displayed_kcal_max: 720,
        gt_within_range: i < 38,
        tier2_top5_hit: null,
        tier3_item_recall_pct: 86,
        tier3_json_valid: i < 49,
        correction_taps: i < 46 ? 2 : 3,
      });
    }

    const report = evaluateShipGate(
      meals,
      {
        cold_start_p50_ms: 950,
        barcode_verdict_p50_ms: 1400,
        photo_verdict_p50_ms: 3400,
        photo_verdict_p95_ms: 11200,
      },
      {
        total_spent_inr: 0,
        cards_on_file: 0,
        offline_quota_exhausted_pass: true,
      },
    );

    expect(report.overall_status).toBe('PASS');
    expect(report.tier2_recall_pct).toBe(84);
    expect(report.tier3_item_recall_pct).toBe(86);
    expect(report.tier3_json_valid_pct).toBe(98);
    expect(report.calorie_calibration_pct).toBe(78);
    expect(report.low_friction_pct).toBe(94);
    expect(report.criteria.every((c) => c.status === 'PASS')).toBe(true);
  });

  it('flags FAIL when any V1 Ship Gate threshold is violated', () => {
    const meals: EvaluatedMeal[] = [
      {
        meal_id: 'F-1',
        date_iso: '2026-12-20',
        cuisine_region: 'south_indian',
        meal_type: 'home_cooked',
        is_multi_item_thali: true,
        is_saved_house_recipe: false,
        item_count: 3,
        ground_truth_kcal: 800,
        displayed_kcal_min: 400,
        displayed_kcal_max: 550,
        gt_within_range: false,
        tier2_top5_hit: null,
        tier3_item_recall_pct: 60,
        tier3_json_valid: false,
        correction_taps: 4,
      },
    ];

    const report = evaluateShipGate(
      meals,
      {
        cold_start_p50_ms: 2200,
        barcode_verdict_p50_ms: 3800,
        photo_verdict_p50_ms: 9500,
        photo_verdict_p95_ms: 16200,
      },
      {
        total_spent_inr: 10,
        cards_on_file: 1,
        offline_quota_exhausted_pass: false,
      },
    );

    expect(report.overall_status).toBe('FAIL');
    expect(report.criteria.filter((c) => c.status === 'FAIL').length).toBeGreaterThanOrEqual(7);
  });

  it('passes the 100-meal automated catalog calibration suite against bundled INDB/IFCT/OFF data', () => {
    const coreGz = readFileSync(resolve(__dirname, '../../out/core-in.json.gz'));
    const offGz = readFileSync(resolve(__dirname, '../../out/off-in.json.gz'));
    const coreFoods = JSON.parse(gunzipSync(coreGz).toString('utf-8')) as FoodRecord[];
    const offFoods = JSON.parse(gunzipSync(offGz).toString('utf-8')) as FoodRecord[];

    const result = runCatalogCalibration100Meals([...coreFoods, ...offFoods]);

    expect(result.total_meals).toBe(100);
    expect(result.calibration_pct).toBeGreaterThanOrEqual(70);
    expect(result.low_friction_pct).toBeGreaterThanOrEqual(90);
    expect(result.null_preservation_pass).toBe(true);
    expect(result.by_category.thali.total).toBe(35);
    expect(result.by_category.single_home.total).toBe(25);
    expect(result.by_category.house_recipe_combo.total).toBe(10);
    expect(result.by_category.packaged.total).toBe(15);
    expect(result.by_category.raw_produce.total).toBe(10);
    expect(result.by_category.restaurant.total).toBe(5);

    const md = formatBenchmarkMarkdownReport({
      calibration: result,
      generatedAtIso: '2026-12-20T00:00:00.000Z',
    });
    expect(md).toContain('Automated 100-Meal Catalog Calibration Suite');
    expect(md).toContain('PASS');
  });
});
