import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { FoodRecordSchema, searchFoodsByAlias, type FoodRecord } from '@nutrilens/shared';
import { FIFTY_REGIONAL_ALIAS_TEST_CASES } from '../alias-test-terms.js';
import { MAX_CATALOG_GZIP_BYTES, buildCatalogArtifacts } from '../build-catalog.js';
import {
  buildSiglipTextPrompt,
  float32ToFloat16,
  generateSiglipTextMatrix,
} from '../generate-siglip-embeddings.js';
import { parseIfctCsv } from '../parsers/ifct.js';
import { parseIndbCsv } from '../parsers/indb.js';
import { parseOffIndiaProducts } from '../parsers/off-india.js';
import { parseUsdaRecords } from '../parsers/usda.js';

describe('ETL Source Parsers & Data Integrity Guardrails', () => {
  it('parses INDB CSV with state: cooked and preserves null for missing micronutrients (never 0-filled)', () => {
    const csv = [
      'food_code,food_name,serving_unit,unit_serving_g,energy_kcal,protein_g,carb_g,fat_g,fibre_g,sodium_mg,iron_mg,calcium_mg,vitc_mg,folate_ug,vitb12_ug',
      '0412,Toor Dal Amti,katori,150,110,5.4,14.0,3.5,3.2,240,1.5,22,NA,45,',
    ].join('\n');

    const records = parseIndbCsv(csv, 'cooked');
    expect(records).toHaveLength(1);
    const dal = records[0];
    expect(dal?.id).toBe('indb:0412');
    expect(dal?.state).toBe('cooked');
    expect(dal?.barcode).toBeUndefined();
    expect(dal?.nutrients_per_100g.vit_c_mg).toBeNull();
    expect(dal?.nutrients_per_100g.vit_b12_ug).toBeNull();
    expect(dal?.nutrients_per_100g.added_sugar_g).toBeNull();
    expect(dal?.aliases).toContain('amti');
    expect(dal?.aliases).toContain('varan');
  });

  it('parses IFCT CSV with mandatory state: raw and distinguishes explicit 0 from missing null', () => {
    const csv = [
      'code,name,enerc_kcal,protcnt,choavldf,fatce,fibtg,na,fe,ca,vitc,folsum,vitb12',
      'A003,Red Gram Dal Raw,330,21.7,55.23,1.56,9.06,18,3.9,71.7,0,229,NA',
    ].join('\n');

    const records = parseIfctCsv(csv);
    expect(records).toHaveLength(1);
    const rec = records[0];
    expect(rec?.source).toBe('ifct');
    expect(rec?.state).toBe('raw');
    expect(rec?.nutrients_per_100g.vit_c_mg).toBe(0); // Verified zero
    expect(rec?.nutrients_per_100g.vit_b12_ug).toBeNull(); // Missing -> null
  });

  it('parses USDA gap-filler records with raw/cooked state inference', () => {
    const records = parseUsdaRecords([
      {
        fdcId: 171705,
        description: 'Avocado, raw',
        nutrients: { kcal: 160, protein_g: 2, carbs_g: 8.5, fat_g: 14.7, fibre_g: 6.7 },
      },
      {
        fdcId: 172421,
        description: 'Lentils, boiled',
        nutrients: { kcal: 116, protein_g: 9, carbs_g: 20, fat_g: 0.4 },
      },
    ]);
    expect(records[0]?.state).toBe('raw');
    expect(records[1]?.state).toBe('cooked');
    expect(records[1]?.nutrients_per_100g.vit_b12_ug).toBeNull();
  });

  it('filters OFF India products, converts g->mg sodium, deduplicates barcodes, and skips empty barcodes', () => {
    const records = parseOffIndiaProducts([
      {
        code: '8901058000123',
        product_name: 'Oats Biscuit',
        brands: 'BrandA',
        countries_tags: ['en:india'],
        allergens_tags: ['en:gluten'],
        nutriments: {
          'energy-kcal_100g': 450,
          proteins_100g: 8,
          carbohydrates_100g: 70,
          fat_100g: 14,
          sodium_100g: 0.35,
        },
      },
      {
        // Duplicate barcode -> must be skipped
        code: '8901058000123',
        product_name: 'Duplicate',
        countries_tags: ['en:india'],
        nutriments: { 'energy-kcal_100g': 450, proteins_100g: 8, carbohydrates_100g: 70, fat_100g: 14 },
      },
      {
        // Non-India -> must be skipped
        code: '3017620422003',
        product_name: 'Foreign Spread',
        countries_tags: ['en:france'],
        nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, carbohydrates_100g: 57.5, fat_100g: 30.9 },
      },
      {
        // Empty barcode -> must be skipped
        code: '',
        product_name: 'No Barcode',
        countries_tags: ['en:india'],
        nutriments: { 'energy-kcal_100g': 200, proteins_100g: 5, carbohydrates_100g: 30, fat_100g: 5 },
      },
    ]);

    expect(records).toHaveLength(1);
    expect(records[0]?.barcode).toBe('8901058000123');
    expect(records[0]?.nutrients_per_100g.sodium_mg).toBe(350);
    expect(records[0]?.nutrients_per_100g.iron_mg).toBeNull();
    expect(records[0]?.allergen_tags).toEqual(['gluten']);
  });
});

describe('Catalog Build Pipeline, SigLIP Dry-Run & 50 Regional Alias Accuracy', () => {
  it('builds valid gzipped catalog <15 MB where 100% of records pass FoodRecordSchema and state rules', () => {
    const tempOut = mkdtempSync(join(tmpdir(), 'nutrilens-etl-test-'));
    try {
      const result = buildCatalogArtifacts({ sample: true, outDir: tempOut, version: '2026-12-11' });

      expect(result.manifest.bytes_gzipped.total).toBeLessThan(MAX_CATALOG_GZIP_BYTES);
      expect(result.manifest.guardrails.all_records_have_valid_state).toBe(true);
      expect(result.manifest.guardrails.unique_non_empty_barcodes).toBe(true);
      expect(result.manifest.counts.core_cooked).toBeGreaterThan(0);
      expect(result.manifest.counts.core_raw).toBeGreaterThan(0);

      // Verify gzipped artifacts round-trip cleanly and validate with Zod
      const coreRoundTrip = JSON.parse(
        gunzipSync(readFileSync(result.coreGzPath)).toString('utf8'),
      ) as FoodRecord[];
      const offRoundTrip = JSON.parse(
        gunzipSync(readFileSync(result.offGzPath)).toString('utf8'),
      ) as FoodRecord[];

      for (const rec of [...coreRoundTrip, ...offRoundTrip]) {
        const parsed = FoodRecordSchema.parse(rec);
        expect(['raw', 'cooked']).toContain(parsed.state);
      }

      // Verify SigLIP dry-run binary matrix generation
      const emb = generateSiglipTextMatrix({
        coreGzPath: result.coreGzPath,
        outDir: tempOut,
        dim: 64,
        dryRun: true,
      });
      expect(emb.meta.count).toBe(coreRoundTrip.length);
      expect(readFileSync(emb.binPath).byteLength).toBe(coreRoundTrip.length * 64 * 2);
      expect(float32ToFloat16(1.0)).toBe(0x3c00);
      expect(buildSiglipTextPrompt(coreRoundTrip[0]!)).toContain(coreRoundTrip[0]!.name_en);
    } finally {
      rmSync(tempOut, { recursive: true, force: true });
    }
  });

  it('maps all 50 regional transliteration test terms accurately (50/50)', () => {
    expect(FIFTY_REGIONAL_ALIAS_TEST_CASES).toHaveLength(50);

    const tempOut = mkdtempSync(join(tmpdir(), 'nutrilens-alias-test-'));
    try {
      const { coreRecords } = buildCatalogArtifacts({ sample: true, outDir: tempOut });

      for (const testCase of FIFTY_REGIONAL_ALIAS_TEST_CASES) {
        const matches = searchFoodsByAlias(testCase.term, coreRecords, {
          limit: 3,
          preferredState: 'cooked',
        });
        expect(
          matches[0]?.food.id,
          `Expected "${testCase.term}" (${testCase.language}) to rank ${testCase.expectedFoodId} #1, got ${matches[0]?.food.id ?? 'none'}`,
        ).toBe(testCase.expectedFoodId);
      }
    } finally {
      rmSync(tempOut, { recursive: true, force: true });
    }
  });
});
