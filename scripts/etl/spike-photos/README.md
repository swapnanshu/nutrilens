# M0B Vision Spike — Meal Photos Directory

Drop **10 real Indian meal photos** (`.jpg` / `.jpeg`, resized to **<=512 px** max dimension, **<=150 KB**, EXIF stripped) into this folder to run the live M0B Cloudflare Workers AI shootout.

> **Privacy Guardrail:** `.jpg`, `.jpeg`, and `.png` files in this folder are gitignored so personal meal photos are never committed to version control.

## Recommended 10-Photo Mix
1. Maharashtrian multi-item thali (poli/roti + amti/varan + bhaji + rice)
2. North Indian multi-item thali (phulka + dal tadka + sabzi + curd)
3. South Indian breakfast (idli + sambar + coconut chutney)
4. Masala dosa + sambar + chutney
5. Kanda poha (single dish)
6. Rajma chawal or dal-chawal bowl
7. Moong dal khichdi + curd
8. Home-cooked leafy sabzi / bhindi + roti
9. Restaurant gravy dish (e.g., paneer butter masala + naan)
10. Street food / snack (e.g., chole bhature or vada pav)

## Optional Ground Truth (`ground-truth.json`)
To automatically score dish recall during `npm run spike:live`, add a `ground-truth.json` file in this directory:

```json
{
  "meal-01.jpg": {
    "label": "Maharashtrian Weekday Thali",
    "expectedDishes": ["chapati", "toor dal amti", "bhindi", "steamed rice"]
  }
}
```

## Running the Live Spike (Zero Credit Card Required)
```powershell
$env:CF_ACCOUNT_ID = "<your-cloudflare-account-id>"
$env:CF_API_TOKEN  = "<token-with-Workers-AI-Read-and-KV-Edit>"
npm run spike:live
```

## Verifying No-Card Cloudflare KV (<=1 Write per Call)
```powershell
$env:CF_KV_NAMESPACE_ID = "<your-quota-kv-namespace-id>"
npm run spike:verify-kv
```
