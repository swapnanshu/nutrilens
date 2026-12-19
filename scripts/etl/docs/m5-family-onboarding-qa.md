# NutriLens — Family Onboarding & Cross-Device QA Playbook (M5)

## 1. Family Cohort Onboarding (≤10 Household Members)

1. **Install as Home Screen PWA (2 steps):**
   - **Android Chrome:** Open private HTTPS Cloudflare Pages URL → tap browser menu (`⋮`) → **Install app** / **Add to Home screen**.
   - **iOS Safari (older iOS & iOS 26+):** Open URL in Safari → tap **Share** (`↑`) → **Add to Home Screen** → launch from the Home Screen icon (exempts IndexedDB & cached SigLIP weights from 7-day ITP eviction).
2. **Create Household Profile(s) (<60 s):**
   - Enter name, age group (`Under-18`, `18–59`, `60+`), optional safety modes (`Diabetes`, `BP`, `Numbers-Hidden`, `Pregnancy/CKD`), and calibrate household **katori** (`115 / 150 / 200 ml`) and **roti** (`30 / 35 / 45 g`) sizes once.
   - Additional family members on a shared phone can be added via the top-left `Profile ▾` pill → **+ Add Family Member**.
3. **Enter Family Relay Token (Optional Cloud Tier 3):**
   - Admin mints a revocable per-member token in Cloudflare KV (`tokens:v1`, default `15 calls/day`).
   - Member pastes token in **Settings → Family Relay Token** (stored strictly in local IndexedDB).
4. **Download Offline Vision Model on Wi-Fi (Optional, ≥4 GB RAM):**
   - Tap **Download on Wi-Fi (~100 MB)** on Today Home or **Settings → Offline Vision SigLIP** for ≤1.5 s offline plate recognition.
   - Devices with `<4 GB RAM` automatically skip SigLIP auto-download and run Tier 1 + Tier 3 cleanly without OOM.
5. **Monthly Encrypted Backup:**
   - **Settings → Encrypted Backup (`.nutrilens.enc.json`)** exports profiles, House Recipes, and meal logs encrypted client-side with PBKDF2 + AES-256-GCM.

---

## 2. Cross-Device QA Checklist

| Device Class | Checks to Verify | Target |
|---|---|---|
| **Android 10+ Chrome (4 GB RAM, mid-range)** | Cold start to Home/Camera; native `BarcodeDetector`; SigLIP WebGPU or WASM fallback; Airplane Mode full Tier 1 + Tier 2 flow; `.ics` import in Google Calendar | Cold start ≤ 1.5 s; Barcode ≤ 3.0 s; SigLIP ≤ 1.5 s (WebGPU) / ≤ 3.0 s (WASM) |
| **Android Flagship (WebGPU)** | WebGPU shader init + Top-5 chips; continuous rear autofocus + tap-to-focus; multi-dish thali cloud refinement | Photo → refined verdict ≤ 8.0 s p50, hard abort ≤ 15.0 s |
| **iOS Safari (Older iOS & iOS 26+ Home Screen PWA)** | Non-standalone banner hidden once installed; self-hosted `zxing-wasm` barcode scan; `getUserMedia` camera; `.ics` import in Apple Calendar | Zero 7-day storage eviction; zero CDN/CSP errors |
| **Low-End (<4 GB RAM)** | SigLIP skipped cleanly; Tier 1 search/barcode + Tier 3 cloud work with zero crashes | Zero OOM |

---

## 3. Running the 100-Meal Real Family Kitchen-Scale Evaluation

1. Weigh 100 real household meals across single dishes, saved House Recipe combos, packaged items, and Maharashtrian / North / South Indian multi-item thalis using `scripts/etl/docs/kitchen-scale-100-meal-template.csv`.
2. Score the completed CSV against all V1 Ship Gate thresholds:

```bash
npm run benchmark:score -- --csv scripts/etl/docs/kitchen-scale-100-meal-template.csv
```

3. Verify the Cloudflare dashboard shows **₹0.00 spent** and **0 payment methods on file**, and verify offline/quota-exhausted survivability by testing with Airplane Mode enabled or a depleted test token.
