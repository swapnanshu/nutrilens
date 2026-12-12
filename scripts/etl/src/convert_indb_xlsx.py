"""
Converts official ANUVAAD_INDB_2024.xlsx into normalized CSV/JSON inputs for scripts/etl/src/build-catalog.ts.
Uses Python standard library only (zero external dependencies).
Strictly preserves missing/blank micronutrients as empty/null (never zero-fills).
"""

import csv
import json
import re
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

RAW_DIR = Path(__file__).resolve().parent.parent / "raw"
XLSX_PATH = RAW_DIR / "ANUVAAD_INDB_2024.xlsx"
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def col_idx(cell_ref: str) -> int:
    match = re.match(r"([A-Z]+)", cell_ref)
    if not match:
        return 0
    res = 0
    for ch in match.group(1):
        res = res * 26 + (ord(ch) - 64)
    return res - 1


def clean_num(val: str) -> str:
    s = (val or "").strip()
    if s == "" or s.lower() in {"na", "n/a", "null", "none", "nd", "tr", "-", "--"}:
        return ""
    try:
        num = float(s)
        if num < 0 or num != num:  # negative or NaN
            return ""
        return f"{num:.4f}".rstrip("0").rstrip(".")
    except ValueError:
        return ""


def clean_float_or_none(val: str):
    s = clean_num(val)
    return float(s) if s != "" else None


def infer_diet_tags(food_name: str, food_group: str) -> str:
    text = f"{food_name} {food_group}".lower()
    non_veg_kw = [
        "chicken", "mutton", "lamb", "goat", "beef", "pork", "fish", "prawn",
        "shrimp", "crab", "meat", "keema", "biryani, chicken", "meatball",
        "sardine", "mackerel", "pomfret", "rohu", "hilsa", "tuna", "salmon",
        "anchovy", "squid", "oyster", "mussel", "duck", "turkey", "poultry",
        "liver", "kidney", "brain", "bacon", "sausage", "ham", "salami",
    ]
    if any(k in text for k in non_veg_kw):
        return "non_veg"
    if re.search(r"\b(egg|eggs|omelette|omlette|bhurji, egg|anda)\b", text):
        return "egg"
    dairy_kw = [
        "milk", "curd", "dahi", "yogurt", "yoghurt", "paneer", "cheese",
        "butter", "ghee", "cream", "khoya", "mawa", "rabri", "lassi",
        "buttermilk", "chaas", "whey", "kheer", "payasam", "ice cream", "malai",
    ]
    if any(k in text for k in dairy_kw):
        return "veg"
    return "veg|vegan"


def compute_serving_weight_g(energy_100g: str, serving_kcal: str) -> str:
    e100 = clean_float_or_none(energy_100g)
    eserv = clean_float_or_none(serving_kcal)
    if e100 and e100 > 0 and eserv and eserv > 0:
        grams = (eserv / e100) * 100.0
        if 1.0 <= grams <= 2000.0:
            return f"{grams:.1f}"
    return ""


def main() -> None:
    if not XLSX_PATH.exists():
        raise FileNotFoundError(f"Missing {XLSX_PATH}")

    with zipfile.ZipFile(XLSX_PATH) as z:
        sst: list[str] = []
        if "xl/sharedStrings.xml" in z.namelist():
            root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root.findall("m:si", NS):
                sst.append("".join(t.text or "" for t in si.findall(".//m:t", NS)))

        sheet = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
        rows = sheet.findall(".//m:sheetData/m:row", NS)

    def parse_row(r: ET.Element) -> dict[int, str]:
        vals: dict[int, str] = {}
        for c in r.findall("m:c", NS):
            idx = col_idx(c.attrib["r"])
            t = c.attrib.get("t")
            v = c.find("m:v", NS)
            if v is None:
                is_el = c.find("m:is", NS)
                vals[idx] = "".join(x.text or "" for x in is_el.findall(".//m:t", NS)) if is_el is not None else ""
            elif t == "s":
                vals[idx] = sst[int(v.text or "0")]
            else:
                vals[idx] = v.text or ""
        return vals

    header_row = parse_row(rows[0])
    hmap = {v.strip(): k for k, v in header_row.items()}

    def get(row_dict: dict[int, str], col_name: str) -> str:
        idx = hmap.get(col_name)
        return row_dict.get(idx, "").strip() if idx is not None else ""

    indb_cooked_rows: list[dict[str, str]] = []
    ifct_raw_rows: list[dict[str, str]] = []
    usda_records: list[dict[str, object]] = []

    cooked_sources = {"asc_manual", "bfp_manual", "open_source_recipes"}
    ifct_sources = {"ifct2017", "ifct2004"}

    for r in rows[1:]:
        d = parse_row(r)
        code = get(d, "food_code")
        name = get(d, "food_name")
        src = get(d, "primarysource").lower()
        group = get(d, "food_group_nin")
        if not code or not name:
            continue

        kcal = clean_num(get(d, "energy_kcal"))
        protein = clean_num(get(d, "protein_g"))
        carbs = clean_num(get(d, "carb_g"))
        fat = clean_num(get(d, "fat_g"))
        if not (kcal and protein != "" and carbs != "" and fat != ""):
            continue

        fibre = clean_num(get(d, "fibre_g"))
        sodium = clean_num(get(d, "sodium_mg"))
        iron = clean_num(get(d, "iron_mg"))
        calcium = clean_num(get(d, "calcium_mg"))
        vitc = clean_num(get(d, "vitc_mg"))
        folate = clean_num(get(d, "folate_ug")) or clean_num(get(d, "vitb9_ug"))
        # INDB 2024 does not include vitb12_ug column -> keep empty (null, never 0)
        vitb12 = ""
        diet_tags = infer_diet_tags(name, group)

        if src in cooked_sources:
            serv_unit = get(d, "servings_unit")
            serv_g = compute_serving_weight_g(kcal, get(d, "unit_serving_energy_kcal"))
            indb_cooked_rows.append(
                {
                    "food_code": code,
                    "food_name": name,
                    "state": "cooked",
                    "serving_unit": serv_unit,
                    "unit_serving_g": serv_g,
                    "energy_kcal": kcal,
                    "protein_g": protein,
                    "carb_g": carbs,
                    "fat_g": fat,
                    "fibre_g": fibre,
                    "sodium_mg": sodium,
                    "iron_mg": iron,
                    "calcium_mg": calcium,
                    "vitc_mg": vitc,
                    "folate_ug": folate,
                    "vitb12_ug": vitb12,
                    "diet_tags": diet_tags,
                    "cuisine_tags": "north_indian|maharashtrian|south_indian",
                }
            )
        elif src in ifct_sources:
            ifct_raw_rows.append(
                {
                    "code": code,
                    "name": name,
                    "enerc_kcal": kcal,
                    "protcnt": protein,
                    "choavldf": carbs,
                    "fatce": fat,
                    "fibtg": fibre,
                    "na": sodium,
                    "fe": iron,
                    "ca": calcium,
                    "vitc": vitc,
                    "folsum": folate,
                    "vitb12": vitb12,
                    "diet_tags": diet_tags,
                }
            )
        else:
            # usda / ukfct gap-fillers from INDB raw table
            usda_records.append(
                {
                    "fdcId": f"{src}_{code}",
                    "description": name,
                    "state": "raw",
                    "nutrients": {
                        "kcal": float(kcal),
                        "protein_g": float(protein),
                        "carbs_g": float(carbs),
                        "fat_g": float(fat),
                        "fibre_g": clean_float_or_none(fibre),
                        "sodium_mg": clean_float_or_none(sodium),
                        "added_sugar_g": None,
                        "iron_mg": clean_float_or_none(iron),
                        "calcium_mg": clean_float_or_none(calcium),
                        "vit_c_mg": clean_float_or_none(vitc),
                        "folate_ug": clean_float_or_none(folate),
                        "vit_b12_ug": None,
                    },
                }
            )

    indb_out = RAW_DIR / "indb_2024_cooked.csv"
    ifct_out = RAW_DIR / "ifct_2017_raw.csv"
    usda_out = RAW_DIR / "usda_fdc.json"

    with indb_out.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(indb_cooked_rows[0].keys()))
        writer.writeheader()
        writer.writerows(indb_cooked_rows)

    with ifct_out.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(ifct_raw_rows[0].keys()))
        writer.writeheader()
        writer.writerows(ifct_raw_rows)

    with usda_out.open("w", encoding="utf-8") as f:
        json.dump(usda_records, f, ensure_ascii=False)

    print(
        f"Converted INDB 2024: cooked={len(indb_cooked_rows)}, "
        f"ifct_raw={len(ifct_raw_rows)}, gap_fillers={len(usda_records)}"
    )


if __name__ == "__main__":
    main()
