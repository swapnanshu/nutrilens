"""
Downloads the latest official USDA FoodData Central Foundation Foods JSON archive (CC0 Public Domain)
and merges it with any existing INDB gap-fillers into scripts/etl/raw/usda_fdc.json.
"""

import json
import re
import urllib.request
import zipfile
from pathlib import Path

RAW_DIR = Path(__file__).resolve().parent.parent / "raw"
ZIP_PATH = RAW_DIR / "usda_foundation_foods.json.zip"
OUT_PATH = RAW_DIR / "usda_fdc.json"
DOWNLOAD_PAGE = "https://fdc.nal.usda.gov/download-datasets"

# USDA Nutrient IDs -> NutriLens NutrientsPer100g keys
# 1008 = Energy (kcal), 2047 = Energy (Atwater General), 1003 = Protein, 1005 = Carbs, 1004 = Fat,
# 1079 = Fiber, 1093 = Sodium (mg), 1235 = Added Sugars (g), 1089 = Iron (mg),
# 1087 = Calcium (mg), 1162 = Vitamin C (mg), 1177 = Folate total (ug), 1178 = Vitamin B-12 (ug)
NUTRIENT_MAP = {
    1008: "kcal",
    2047: "kcal_alt",
    1003: "protein_g",
    1005: "carbs_g",
    1004: "fat_g",
    1079: "fibre_g",
    1093: "sodium_mg",
    1235: "added_sugar_g",
    1089: "iron_mg",
    1087: "calcium_mg",
    1162: "vit_c_mg",
    1177: "folate_ug",
    1178: "vit_b12_ug",
}


def find_latest_foundation_zip_url() -> str:
    req = urllib.request.Request(DOWNLOAD_PAGE, headers={"User-Agent": "NutriLens-ETL/0.1"})
    html = urllib.request.urlopen(req, timeout=20).read().decode("utf-8", errors="ignore")
    matches = sorted(
        set(
            re.findall(
                r"(?:https?://[^\s\"']+|/fdc-datasets/[^\s\"']+)foundation_food_json[^\s\"']+\.zip",
                html,
                re.I,
            )
        )
    )
    if not matches:
        raise RuntimeError("Could not locate USDA Foundation Foods JSON zip link.")
    latest = matches[-1]
    if latest.startswith("/"):
        return f"https://fdc.nal.usda.gov{latest}"
    return latest


def main() -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    url = find_latest_foundation_zip_url()
    print(f"Downloading {url} ...", flush=True)
    req = urllib.request.Request(url, headers={"User-Agent": "NutriLens-ETL/0.1"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        ZIP_PATH.write_bytes(resp.read())
    print(f"Saved {ZIP_PATH} ({ZIP_PATH.stat().st_size:,} bytes)", flush=True)

    # Preserve existing INDB gap-fillers (ukfct_* / usda_*) if present
    existing: list[dict[str, object]] = []
    seen_ids: set[str] = set()
    if OUT_PATH.exists():
        for rec in json.loads(OUT_PATH.read_text(encoding="utf-8")):
            fid = str(rec.get("fdcId", ""))
            if fid and not fid.startswith("fdc_"):
                existing.append(rec)
                seen_ids.add(fid)

    added = 0
    with zipfile.ZipFile(ZIP_PATH) as z:
        json_names = [n for n in z.namelist() if n.lower().endswith(".json")]
        if not json_names:
            raise RuntimeError("No JSON file inside USDA Foundation Foods archive.")
        data = json.loads(z.read(json_names[0]).decode("utf-8"))
        foods = data.get("FoundationFoods", [])

        for food in foods:
            fdc_id = f"fdc_{food.get('fdcId')}"
            desc = (food.get("description") or "").strip()
            if not desc or fdc_id in seen_ids:
                continue

            nutrients: dict[str, float | None] = {
                "kcal": None,
                "protein_g": None,
                "carbs_g": None,
                "fat_g": None,
                "fibre_g": None,
                "sodium_mg": None,
                "added_sugar_g": None,
                "iron_mg": None,
                "calcium_mg": None,
                "vit_c_mg": None,
                "folate_ug": None,
                "vit_b12_ug": None,
            }
            kcal_alt = None
            for fn in food.get("foodNutrients", []):
                ninfo = fn.get("nutrient") or {}
                nid = ninfo.get("id")
                amt = fn.get("amount")
                if nid in NUTRIENT_MAP and amt is not None:
                    try:
                        val = float(amt)
                        if val >= 0:
                            key = NUTRIENT_MAP[nid]
                            if key == "kcal_alt":
                                kcal_alt = val
                            else:
                                nutrients[key] = val
                    except (TypeError, ValueError):
                        pass

            if nutrients["kcal"] is None and kcal_alt is not None:
                nutrients["kcal"] = kcal_alt

            if (
                nutrients["kcal"] is None
                or nutrients["protein_g"] is None
                or nutrients["carbs_g"] is None
                or nutrients["fat_g"] is None
            ):
                continue

            existing.append(
                {
                    "fdcId": fdc_id,
                    "description": desc,
                    "nutrients": nutrients,
                }
            )
            seen_ids.add(fdc_id)
            added += 1

    OUT_PATH.write_text(json.dumps(existing, ensure_ascii=False), encoding="utf-8")
    print(f"Merged {added} USDA Foundation Foods (total {len(existing)} in {OUT_PATH})", flush=True)


if __name__ == "__main__":
    main()
