"""
Streams the official Open Food Facts bulk TSV/CSV gzip dump
(https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz, ~1.56 GB)
directly over HTTP without saving the multi-GB dump to disk, extracting ONLY
India products (en:india in countries_tags or GS1 890* barcode prefix).

Outputs scripts/etl/raw/off_india.json matching OffRawProduct[] in parsers/off-india.ts.
License: Open Food Facts ODbL (database) / DbCL (contents).
"""

import csv
import json
import sys
import time
import urllib.request
import zlib
from pathlib import Path

RAW_DIR = Path(__file__).resolve().parent.parent / "raw"
OUT_PATH = RAW_DIR / "off_india.json"
CSV_GZ_URL = "https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz"

# Allow long ingredient/tag fields in OFF TSV
csv.field_size_limit(min(sys.maxsize, 10_000_000))


def parse_float(val: str) -> float | None:
    s = (val or "").strip()
    if not s:
        return None
    try:
        n = float(s)
        return n if n >= 0 and n == n else None
    except ValueError:
        return None


def main() -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(
        CSV_GZ_URL,
        headers={"User-Agent": "NutriLens-ETL/0.1 (personal family PWA)"},
    )

    t0 = time.time()
    print(f"Streaming {CSV_GZ_URL} ...", flush=True)

    decompressor = zlib.decompressobj(16 + zlib.MAX_WBITS)
    buffer = ""
    header_map: dict[str, int] | None = None

    total_bytes = 0
    next_log_mb = 100
    total_rows = 0
    india_rows = 0
    products: list[dict[str, object]] = []
    seen_codes: set[str] = set()

    with urllib.request.urlopen(req, timeout=60) as resp:
        content_len = int(resp.headers.get("Content-Length") or 0)
        total_mb = content_len / (1024 * 1024) if content_len else 0

        while True:
            chunk = resp.read(256 * 1024)
            if not chunk:
                break
            total_bytes += len(chunk)
            mb = total_bytes / (1024 * 1024)
            if mb >= next_log_mb:
                elapsed = time.time() - t0
                rate = mb / elapsed if elapsed > 0 else 0
                pct = f" ({mb / total_mb * 100:.1f}%)" if total_mb else ""
                print(
                    f"  {mb:.0f} MB{pct} | {rate:.1f} MB/s | rows={total_rows:,} | india_valid={len(products):,}",
                    flush=True,
                )
                next_log_mb += 100

            text = decompressor.decompress(chunk).decode("utf-8", errors="replace")
            buffer += text
            lines = buffer.split("\n")
            buffer = lines.pop()

            for line in lines:
                if not line:
                    continue
                if header_map is None:
                    headers = line.rstrip("\r").split("\t")
                    header_map = {h.strip(): idx for idx, h in enumerate(headers)}
                    idx_code = header_map.get("code", -1)
                    idx_name = header_map.get("product_name", -1)
                    idx_brands = header_map.get("brands", -1)
                    idx_countries = header_map.get("countries_tags", -1)
                    idx_allergens = header_map.get("allergens_tags", -1)
                    idx_serving = header_map.get("serving_quantity", -1)
                    idx_kcal = header_map.get("energy-kcal_100g", -1)
                    idx_energy = header_map.get("energy_100g", -1)
                    idx_prot = header_map.get("proteins_100g", -1)
                    idx_carbs = header_map.get("carbohydrates_100g", -1)
                    idx_fat = header_map.get("fat_100g", -1)
                    idx_fiber = header_map.get("fiber_100g", -1)
                    idx_sodium = header_map.get("sodium_100g", -1)
                    idx_salt = header_map.get("salt_100g", -1)
                    idx_added_sugar = header_map.get("added-sugars_100g", -1)
                    idx_iron = header_map.get("iron_100g", -1)
                    idx_calcium = header_map.get("calcium_100g", -1)
                    idx_vitc = header_map.get("vitamin-c_100g", -1)
                    idx_vitb9 = header_map.get("vitamin-b9_100g", -1)
                    idx_vitb12 = header_map.get("vitamin-b12_100g", -1)
                    idx_labels = header_map.get("labels_tags", -1)
                    continue

                total_rows += 1
                # Ultra-fast substring pre-filter before splitting 200+ TSV columns
                if "india" not in line.lower() and not line.startswith("890"):
                    continue

                cols = line.rstrip("\r").split("\t")

                def col(idx: int) -> str:
                    return cols[idx].strip() if 0 <= idx < len(cols) else ""

                code = col(idx_code)
                countries_raw = col(idx_countries).lower()
                is_india = ("en:india" in countries_raw) or code.startswith("890")
                if not is_india:
                    continue

                india_rows += 1
                if not code or len(code) < 8 or code in seen_codes:
                    continue

                name = col(idx_name)
                if not name:
                    continue

                kcal = parse_float(col(idx_kcal))
                if kcal is None:
                    ekj = parse_float(col(idx_energy))
                    if ekj is not None:
                        kcal = round(ekj / 4.184, 2)
                prot = parse_float(col(idx_prot))
                carbs = parse_float(col(idx_carbs))
                fat = parse_float(col(idx_fat))
                if kcal is None or prot is None or carbs is None or fat is None:
                    continue
                if kcal > 1000 or prot > 105 or carbs > 105 or fat > 105:
                    continue

                sodium = parse_float(col(idx_sodium))
                if sodium is None:
                    salt = parse_float(col(idx_salt))
                    if salt is not None:
                        sodium = round(salt / 2.5, 6)

                labels_raw = col(idx_labels).lower()
                analysis_tags = []
                if "en:vegan" in labels_raw:
                    analysis_tags.append("en:vegan")
                elif "en:vegetarian" in labels_raw:
                    analysis_tags.append("en:vegetarian")

                c_tags = [t.strip() for t in countries_raw.split(",") if t.strip()]
                if "en:india" not in c_tags:
                    c_tags.append("en:india")

                allergens = [t.strip() for t in col(idx_allergens).split(",") if t.strip()]

                seen_codes.add(code)
                products.append(
                    {
                        "code": code,
                        "product_name": name,
                        "brands": col(idx_brands),
                        "countries_tags": c_tags,
                        "allergens_tags": allergens,
                        "ingredients_analysis_tags": analysis_tags,
                        "serving_quantity": parse_float(col(idx_serving)),
                        "nutriments": {
                            "energy-kcal_100g": kcal,
                            "proteins_100g": prot,
                            "carbohydrates_100g": carbs,
                            "fat_100g": fat,
                            "fiber_100g": parse_float(col(idx_fiber)),
                            "sodium_100g": sodium,
                            "added-sugars_100g": parse_float(col(idx_added_sugar)),
                            "iron_100g": parse_float(col(idx_iron)),
                            "calcium_100g": parse_float(col(idx_calcium)),
                            "vitamin-c_100g": parse_float(col(idx_vitc)),
                            "vitamin-b9_100g": parse_float(col(idx_vitb9)),
                            "vitamin-b12_100g": parse_float(col(idx_vitb12)),
                        },
                    }
                )

    with OUT_PATH.open("w", encoding="utf-8") as f:
        json.dump(products, f, ensure_ascii=False)

    elapsed = time.time() - t0
    print(
        f"Done in {elapsed:.1f}s! Scanned {total_rows:,} rows, found {india_rows:,} India rows, "
        f"saved {len(products):,} valid India OFF products -> {OUT_PATH}",
        flush=True,
    )


if __name__ == "__main__":
    main()
