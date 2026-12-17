import { describe, expect, it } from 'vitest';
import { FORBIDDEN_COPY_REGEX, QUOTA_KV_TTL_SECONDS, VLM_CONFIG } from '@nutrilens/shared';
import {
  CANDIDATE_MEAL_DECOMPOSITION_PROMPT,
  CANDIDATE_NUTRITION_LABEL_OCR_PROMPT,
  SPIKE_CANDIDATE_MODELS,
  estimateNeuronsFromTokens,
  extractJsonObject,
  validateMealSpikeOutput,
  validateOcrSpikeOutput,
} from '../vision-spike-prompts.js';
import {
  MAX_SPIKE_IMAGE_BYTES,
  TEN_MEAL_DRY_RUN_CASES,
  computePercentile,
  parseEnvFileContent,
  renderVisionSpikeReport,
  runDryRunVisionSpike,
  validateSpikePhotoBuffer,
  verifyCloudflareKvNoCard,
} from '../vision-spike.js';

describe('M0B Vision Spike Prompts & Strict JSON Guardrails', () => {
  it('locks VLM_CONFIG to the M0B shootout winner (@cf/google/gemma-4-26b-a4b-it)', () => {
    expect(VLM_CONFIG.VLM_MODEL_ID).toBe('@cf/google/gemma-4-26b-a4b-it');
    expect(VLM_CONFIG.ESTIMATED_NEURONS_PER_CALL).toBe(15);
    expect(CANDIDATE_MEAL_DECOMPOSITION_PROMPT).toBe(VLM_CONFIG.MEAL_DECOMPOSITION_PROMPT);
    expect(CANDIDATE_NUTRITION_LABEL_OCR_PROMPT).toBe(VLM_CONFIG.NUTRITION_LABEL_OCR_PROMPT);
  });

  it('ensures candidate prompts never contain forbidden clinical/safety copy', () => {
    expect(FORBIDDEN_COPY_REGEX.test(CANDIDATE_MEAL_DECOMPOSITION_PROMPT)).toBe(false);
    expect(FORBIDDEN_COPY_REGEX.test(CANDIDATE_NUTRITION_LABEL_OCR_PROMPT)).toBe(false);
    expect(CANDIDATE_MEAL_DECOMPOSITION_PROMPT).toContain('NEVER calculate or include calories');
    expect(CANDIDATE_NUTRITION_LABEL_OCR_PROMPT).toContain('NEVER guess or use 0');
  });

  it('extracts and validates fenced strict JSON for multi-dish Indian thalis', () => {
    const raw = [
      '```json',
      JSON.stringify({
        dishes: [
          {
            name: 'Toor Dal Amti',
            canonical_hint: 'toor dal amti',
            components: ['toor dal', 'tadka'],
            portion_unit: 'katori',
            portion_qty: 1,
            oil_level_guess: 'normal',
            is_restaurant_guess: false,
            confidence: 'medium',
          },
          {
            name: 'Chapati',
            canonical_hint: 'chapati',
            components: ['whole wheat flour'],
            portion_unit: 'roti',
            portion_qty: 2,
            oil_level_guess: 'light',
            is_restaurant_guess: false,
            confidence: 'high',
          },
        ],
        is_multi_item_thali: true,
      }),
      '```',
    ].join('\n');

    const res = validateMealSpikeOutput(raw, 'cloudflare_ai');
    expect(res.valid).toBe(true);
    if (res.valid) {
      expect(res.data.dishes).toHaveLength(2);
      expect(res.data.is_multi_item_thali).toBe(true);
    }
  });

  it('rejects VLM meal JSON that hallucinates kcal or macros (.strict() AI boundary)', () => {
    const hallucinated = JSON.stringify({
      dishes: [
        {
          name: 'Poha',
          canonical_hint: 'poha',
          components: ['flattened rice', 'peanuts'],
          portion_unit: 'katori',
          portion_qty: 1,
          oil_level_guess: 'normal',
          is_restaurant_guess: false,
          confidence: 'medium',
          kcal: 250, // FORBIDDEN
        },
      ],
      is_multi_item_thali: false,
    });

    const res = validateMealSpikeOutput(hallucinated, 'cloudflare_ai');
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.reason).toContain('AnalyzeMealResponseSchema');
    }
  });

  it('rejects any VLM output containing forbidden safety/diabetic claims', () => {
    const unsafe = JSON.stringify({
      dishes: [
        {
          name: 'Idli (Safe for diabetics)',
          canonical_hint: 'idli',
          components: ['rice', 'urad dal'],
          portion_unit: 'piece',
          portion_qty: 3,
          oil_level_guess: 'light',
          is_restaurant_guess: false,
          confidence: 'high',
        },
      ],
      is_multi_item_thali: false,
    });

    const res = validateMealSpikeOutput(unsafe);
    expect(res.valid).toBe(false);
    expect(res.forbiddenCopyPass).toBe(false);
  });

  it('validates OCR label JSON preserving null for unreported nutrients', () => {
    const raw = JSON.stringify({
      product_name_guess: 'Roasted Makhana',
      serving_size_g: 30,
      per_100g: {
        kcal: 380,
        protein_g: 9.5,
        carbs_g: 68,
        fat_g: 7.5,
        fibre_g: null,
        sodium_mg: 420,
        added_sugar_g: null,
      },
      veg_mark: 'veg',
      allergens_raw: [],
      date_info: {
        type: 'best_before',
        raw_text: 'BB 15/06/2027',
        iso_date: '2027-06-15',
      },
    });

    const res = validateOcrSpikeOutput(raw);
    expect(res.valid).toBe(true);
    if (res.valid) {
      expect(res.data.per_100g.fibre_g).toBeNull();
      expect(res.data.per_100g.added_sugar_g).toBeNull();
    }
    expect(extractJsonObject('no json here').ok).toBe(false);
  });
});

describe('M0B Photo Validation, Neuron Math & 10-Meal Dry-Run Shootout', () => {
  it('validates JPEG magic bytes, <=150 KB size ceiling, and detects EXIF APP1 markers', () => {
    const cleanJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const exifJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10]);
    const oversizedJpeg = Buffer.alloc(MAX_SPIKE_IMAGE_BYTES + 1, 0);
    oversizedJpeg[0] = 0xff;
    oversizedJpeg[1] = 0xd8;
    oversizedJpeg[2] = 0xff;
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

    expect(validateSpikePhotoBuffer(cleanJpeg, 'a.jpg')).toMatchObject({
      valid: true,
      isJpeg: true,
      hasExifApp1: false,
    });
    expect(validateSpikePhotoBuffer(exifJpeg, 'b.jpg')).toMatchObject({
      valid: true,
      hasExifApp1: true,
    });
    expect(validateSpikePhotoBuffer(oversizedJpeg, 'big.jpg').valid).toBe(false);
    expect(validateSpikePhotoBuffer(pngBuf, 'c.png').valid).toBe(false);
  });

  it('computes accurate neuron estimates and percentiles', () => {
    const llama = SPIKE_CANDIDATE_MODELS[0]!;
    const gemma4 = SPIKE_CANDIDATE_MODELS[1]!;
    const scout = SPIKE_CANDIDATE_MODELS[2]!;

    // 1,500 input tokens + 250 output tokens
    expect(estimateNeuronsFromTokens(llama, 1_500, 250)).toBeCloseTo(21.99, 1);
    expect(estimateNeuronsFromTokens(gemma4, 1_500, 250)).toBeCloseTo(20.45, 1);
    expect(estimateNeuronsFromTokens(scout, 1_500, 250)).toBeCloseTo(56.14, 1);

    expect(computePercentile([1000, 2000, 3000, 4000, 5000], 50)).toBe(3000);
    expect(computePercentile([1000, 2000, 3000, 4000, 5000], 95)).toBe(5000);
  });

  it('runs the 10-meal dry-run shootout across all 3 candidate models and renders a clean report', () => {
    expect(TEN_MEAL_DRY_RUN_CASES).toHaveLength(10);
    const reportData = runDryRunVisionSpike();

    expect(reportData.mode).toBe('dry-run');
    expect(reportData.photoCount).toBe(10);
    expect(reportData.runs).toHaveLength(30); // 10 meals x 3 models
    expect(reportData.modelSummaries).toHaveLength(3);

    for (const summary of reportData.modelSummaries) {
      expect(summary.totalCalls).toBe(10);
      expect(summary.jsonValidityPct).toBe(100);
      expect(summary.forbiddenCopyPassPct).toBe(100);
      expect(summary.avgDishRecallPct).toBe(100);
      expect(summary.avgNeuronsPerCall).toBeGreaterThan(0);
      expect(summary.projectedDailyCallsAt9000Cap).toBeGreaterThan(100);
    }

    const md = renderVisionSpikeReport(reportData);
    expect(md).toContain('@cf/meta/llama-3.2-11b-vision-instruct');
    expect(md).toContain('@cf/google/gemma-4-26b-a4b-it');
    expect(md).toContain('@cf/meta/llama-4-scout-17b-16e-instruct');
    expect(md).toContain('gemini-3.5-flash-lite');
    expect(FORBIDDEN_COPY_REGEX.test(md)).toBe(false);
  });
});

describe('M0B No-Card Cloudflare KV Verification Helper', () => {
  it('executes exactly 2 reads and 1 write with 48h TTL on valid token', async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      calls.push({ url, method });

      if (url.includes('tokens%3Av1')) {
        return new Response(
          JSON.stringify({
            tokens: { 'fam-01': { label: 'Self', active: true, daily_limit: 15 } },
          }),
          { status: 200 },
        );
      }
      if (method === 'GET' && url.includes('quota%3A')) {
        return new Response('Not found', { status: 404 });
      }
      if (method === 'PUT' && url.includes(`expiration_ttl=${QUOTA_KV_TTL_SECONDS}`)) {
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      return new Response('Unexpected', { status: 500 });
    };

    const res = await verifyCloudflareKvNoCard({
      accountId: 'acc-test',
      apiToken: 'tok-test',
      namespaceId: 'ns-test',
      testTokenId: 'fam-01',
      nowMs: Date.UTC(2026, 11, 12, 6, 0, 0),
      fetchImpl: mockFetch,
    });

    expect(res.passed).toBe(true);
    expect(res.kvReads).toBe(2);
    expect(res.kvWrites).toBe(1);
    expect(res.quotaKey).toBe('quota:2026-12-12');
    expect(calls).toHaveLength(3);
  });

  it('performs 0 KV writes when token is revoked or missing', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('tokens%3Av1')) {
        return new Response(
          JSON.stringify({
            tokens: { 'fam-revoked': { label: 'Old', active: false, daily_limit: 15 } },
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    };

    const res = await verifyCloudflareKvNoCard({
      accountId: 'acc-test',
      apiToken: 'tok-test',
      namespaceId: 'ns-test',
      testTokenId: 'fam-revoked',
      fetchImpl: mockFetch,
    });

    expect(res.passed).toBe(false);
    expect(res.kvWrites).toBe(0);
    expect(res.message).toContain('INVALID_TOKEN');
  });

  it('parses both standard .env and PowerShell $env: syntax from .env.local', () => {
    const parsed = parseEnvFileContent(
      [
        '# comment',
        '$env:CF_ACCOUNT_ID = "acc123"',
        '$env:CF_API_TOKEN="tok456"',
        'CF_KV_NAMESPACE_ID=ns789',
        "export EXTRA_KEY='val'",
      ].join('\n'),
    );
    expect(parsed).toEqual({
      CF_ACCOUNT_ID: 'acc123',
      CF_API_TOKEN: 'tok456',
      CF_KV_NAMESPACE_ID: 'ns789',
      EXTRA_KEY: 'val',
    });
  });
});
