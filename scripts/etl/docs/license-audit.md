# NutriLens — M0 Dataset License Audit Checklist

| Dataset | Role in NutriLens | Source / Ingestion Method | License / Terms | V1 Personal/Family Posture (<=10 Users) | Pre-Condition Before Any Public / Commercial Launch |
|---|---|---|---|---|---|
| **INDB 2024 (Anuvaad)** | Primary Indian cooked recipes (`state: 'cooked'`) & raw items (`state: 'raw'`) | Direct CSV/XLSX ingestion via `scripts/etl/src/parsers/indb.ts` | Anuvaad / INDB portal terms | Permitted for personal, non-commercial family use | Verify and clear Anuvaad portal commercial/redistribution license terms |
| **IFCT 2017 (ICMR-NIN)** | Primary raw Indian ingredients & micronutrients (`state: 'raw'`) | Direct table ingestion via `scripts/etl/src/parsers/ifct.ts` (**zero** AGPL-3.0 `nodef/ifct2017` npm wrapper) | Official ICMR-NIN composition tables | Permitted for personal, non-commercial family use; avoids AGPL copyleft | Clear ICMR-NIN redistribution terms before public release |
| **Open Food Facts (India Subset)** | Packaged food barcodes (`&barcode`), allergens, veg/non-veg hints | Monthly ETL subset (`scripts/etl/src/parsers/off-india.ts`) + throttled live API fallback (`<=15 req/min`, custom `User-Agent`) | **ODbL** (database) / **DbCL** (contents) | Compliant; display ODbL attribution in App Settings -> Data Sources | Maintain ODbL attribution and share-alike compliance for derived DB |
| **USDA FoodData Central** | Secondary global/raw gap-filler | Direct JSON ingestion via `scripts/etl/src/parsers/usda.ts` | **CC0 1.0 Public Domain** | Zero licensing friction | Zero licensing friction |
| **ICMR-NIN DGI 2024 & RDA/EAR 2020** | Reference plate proportions & baseline nutrient targets | Cited formulas & guardrails in `packages/shared/src/math/targets.ts` | Public ICMR-NIN dietary guidelines | Transparent citation in app Info sheet | Keep citation updated if ICMR-NIN publishes revisions |

## Automated Guardrail Verification
- [x] Zero AGPL-3.0 third-party food-table npm packages in `package.json` / lockfile.
- [x] Zero paid APIs or third-party tracking/analytics packages.
- [x] Every catalog record carries validated `state: 'raw' | 'cooked'`.
- [x] Missing micronutrients remain `null` (never coerced to `0`).
