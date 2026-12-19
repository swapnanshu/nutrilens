# NutriLens — M5 100-Meal Benchmark & V1 Ship Gate Report

- **Generated At (UTC):** `2026-12-19T21:10:27.952Z`
- **Deterministic Math Engine:** `@nutrilens/shared` (`calculateMealNutrition`, correlated quadrature `ρ = 0.35`, `≥ 70%` micronutrient completeness)

## 1. Automated 100-Meal Catalog Calibration Suite

Evaluated **100 simulated Indian household meals** built directly from the bundled `core-in.json.gz` + `off-in.json.gz` catalog with seeded kitchen-scale weight/oil perturbations:

| Metric | Target | Measured | Status |
|---|---:|---:|---|
| Calorie Range Calibration (GT inside displayed range) | ≥ 70.0% | **93%** (93/100) | **PASS** |
| Low Friction (≤ 2 correction taps) | ≥ 90.0% | **97%** | **PASS** |
| Honest Micronutrients (zero `null` → `0` coercion) | 100% | **100%** | **PASS** |

### Breakdown by Meal Category

| Category | Meals | Within Range | Calibration % |
|---|---:|---:|---:|
| Multi-Item Indian Thalis (3–4 dishes) | 35 | 34 | 97.1% |
| Single Home-Cooked Dishes | 25 | 25 | 100% |
| Saved House Recipe Combos | 10 | 5 | 50% |
| Packaged Barcode Foods | 15 | 15 | 100% |
| Raw Produce | 10 | 10 | 100% |
| Restaurant / Street Food | 5 | 4 | 80% |

## 2. Real Family Kitchen-Scale Evaluation (Pending Physical Weighing)

To score your completed 100-meal family kitchen-scale CSV (`scripts/etl/docs/kitchen-scale-100-meal-template.csv`):

```bash
npm run benchmark:score -- --csv scripts/etl/docs/kitchen-scale-100-meal-template.csv
```
