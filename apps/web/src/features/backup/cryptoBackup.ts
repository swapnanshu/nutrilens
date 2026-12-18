import { z } from 'zod';
import {
  DietTagSchema,
  FoodRecordSchema,
  FreshnessTimerRecordSchema,
  HouseRecipeItemSchema,
  MealLogRecordSchema,
  OilLevelSchema,
  ProfileRecordSchema,
  type HouseRecipeRecord,
} from '@nutrilens/shared';
import { normalizeFoodForStorage, type NutriLensDB } from '../../db/schema.js';

const DEFAULT_PBKDF2_ITERATIONS = 210_000;

const EncryptedBackupEnvelopeSchema = z
  .object({
    format: z.literal('nutrilens-backup-v1'),
    kdf: z.literal('PBKDF2-SHA256'),
    iterations: z.number().int().min(10_000).max(1_000_000),
    cipher: z.literal('AES-256-GCM'),
    salt_b64: z.string().min(16),
    iv_b64: z.string().min(12),
    ciphertext_b64: z.string().min(16),
    exported_at: z.string().min(1),
  })
  .strict();

const SerializedHouseRecipeSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).max(120),
    kind: z.enum(['dish', 'meal_combo']),
    items: z.array(HouseRecipeItemSchema).min(1),
    default_oil_level: OilLevelSchema.optional(),
    diet_tags: z.array(DietTagSchema),
    image_embedding: z.array(z.number().finite()).optional(),
    usage_count: z.number().int().min(0),
    updated_at: z.number().int().min(0),
  })
  .strict();

const BackupPayloadSchema = z
  .object({
    schema_version: z.literal(1),
    profiles: z.array(ProfileRecordSchema),
    house_recipes: z.array(SerializedHouseRecipeSchema),
    meal_logs: z.array(MealLogRecordSchema),
    freshness_timers: z.array(FreshnessTimerRecordSchema),
    user_label_foods: z.array(FoodRecordSchema),
    launch_to_camera: z.boolean().optional(),
  })
  .strict();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API is unavailable in this browser context');
  }
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

export interface BackupCryptoOptions {
  iterations?: number;
}

/**
 * Exports all personal local data (profiles, House Recipes, meal logs, freshness timers,
 * custom user_label foods, and launch_to_camera preference) as a PBKDF2 + AES-256-GCM
 * encrypted `.nutrilens.enc.json` string.
 */
export async function createEncryptedBackup(
  db: NutriLensDB,
  passphrase: string,
  options: BackupCryptoOptions = {},
): Promise<string> {
  if (passphrase.trim().length < 6) {
    throw new Error('Passphrase must be at least 6 characters.');
  }

  const [profiles, houseRecipes, mealLogs, freshnessTimers, userLabelFoods, launchSetting] =
    await Promise.all([
      db.profiles.toArray(),
      db.house_recipes.toArray(),
      db.meal_logs.toArray(),
      db.freshness_timers.toArray(),
      db.foods.where('source').equals('user_label').toArray(),
      db.settings.get('launch_to_camera'),
    ]);

  const payload = BackupPayloadSchema.parse({
    schema_version: 1,
    profiles,
    house_recipes: houseRecipes.map((r) => ({
      ...r,
      image_embedding: r.image_embedding ? Array.from(r.image_embedding) : undefined,
    })),
    meal_logs: mealLogs,
    freshness_timers: freshnessTimers,
    user_label_foods: userLabelFoods,
    launch_to_camera: typeof launchSetting?.value === 'boolean' ? launchSetting.value : undefined,
  });

  const iterations = options.iterations ?? DEFAULT_PBKDF2_ITERATIONS;
  const salt = new Uint8Array(new ArrayBuffer(16));
  const iv = new Uint8Array(new ArrayBuffer(12));
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveAesKey(passphrase, salt, iterations, ['encrypt']);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertextBuffer = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plaintext,
  );

  const envelope = EncryptedBackupEnvelopeSchema.parse({
    format: 'nutrilens-backup-v1',
    kdf: 'PBKDF2-SHA256',
    iterations,
    cipher: 'AES-256-GCM',
    salt_b64: bytesToBase64(salt),
    iv_b64: bytesToBase64(iv),
    ciphertext_b64: bytesToBase64(new Uint8Array(ciphertextBuffer)),
    exported_at: new Date().toISOString(),
  });

  return JSON.stringify(envelope, null, 2);
}

export interface RestoreBackupSummary {
  profiles: number;
  houseRecipes: number;
  mealLogs: number;
  freshnessTimers: number;
  userLabels: number;
}

/**
 * Decrypts, strictly validates, and atomically restores a `.nutrilens.enc.json` backup.
 */
export async function restoreEncryptedBackup(
  db: NutriLensDB,
  encryptedJson: string,
  passphrase: string,
): Promise<RestoreBackupSummary> {
  let rawEnvelope: unknown;
  try {
    rawEnvelope = JSON.parse(encryptedJson);
  } catch {
    throw new Error('Invalid backup file (not valid JSON).');
  }

  const parsedEnvelope = EncryptedBackupEnvelopeSchema.safeParse(rawEnvelope);
  if (!parsedEnvelope.success) {
    throw new Error('Unrecognized NutriLens backup format.');
  }

  const env = parsedEnvelope.data;
  const salt = base64ToBytes(env.salt_b64);
  const iv = base64ToBytes(env.iv_b64);
  const ciphertext = base64ToBytes(env.ciphertext_b64);

  const key = await deriveAesKey(passphrase, salt, env.iterations, ['decrypt']);
  let plainBuffer: ArrayBuffer;
  try {
    plainBuffer = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ciphertext,
    );
  } catch {
    throw new Error('Incorrect passphrase or corrupted backup file.');
  }

  let parsedPayloadRaw: unknown;
  try {
    parsedPayloadRaw = JSON.parse(new TextDecoder().decode(plainBuffer));
  } catch {
    throw new Error('Decrypted backup payload is not valid JSON.');
  }

  const payload = BackupPayloadSchema.parse(parsedPayloadRaw);
  const restoredRecipes: HouseRecipeRecord[] = payload.house_recipes.map((r) => ({
    ...r,
    image_embedding: r.image_embedding ? new Float32Array(r.image_embedding) : undefined,
  }));
  const restoredLabels = payload.user_label_foods.map((f) => normalizeFoodForStorage(f));

  await db.transaction(
    'rw',
    [db.profiles, db.house_recipes, db.meal_logs, db.freshness_timers, db.foods, db.settings],
    async () => {
      if (payload.profiles.length > 0) {
        await db.profiles.bulkPut(payload.profiles);
      }
      if (restoredRecipes.length > 0) {
        await db.house_recipes.bulkPut(restoredRecipes);
      }
      if (payload.meal_logs.length > 0) {
        await db.meal_logs.bulkPut(payload.meal_logs);
      }
      if (payload.freshness_timers.length > 0) {
        await db.freshness_timers.bulkPut(payload.freshness_timers);
      }
      if (restoredLabels.length > 0) {
        await db.foods.bulkPut(restoredLabels);
      }
      if (typeof payload.launch_to_camera === 'boolean') {
        await db.settings.put({ key: 'launch_to_camera', value: payload.launch_to_camera });
      }
    },
  );

  return {
    profiles: payload.profiles.length,
    houseRecipes: restoredRecipes.length,
    mealLogs: payload.meal_logs.length,
    freshnessTimers: payload.freshness_timers.length,
    userLabels: restoredLabels.length,
  };
}
