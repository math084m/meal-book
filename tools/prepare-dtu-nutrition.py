"""Extract EU labelling macros from DTU FCDB 6.1 (CC BY 4.0).

Source: https://doi.org/10.11583/DTU.32312844
Langwagen, Jakobsen and Poulsen, DTU National Food Institute, May 2026.
Usage: python tools\\prepare-dtu-nutrition.py PATH_TO_FCDB_6.1_Dataset.xlsx
Official workbook: https://ndownloader.figshare.com/files/65016537
"""

import hashlib
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
import zipfile


def extract(path):
    if hashlib.md5(path.read_bytes()).hexdigest() != "22b8de62c580f9384901a8fafd6e41f5":
        raise ValueError("Workbook does not match the published DTU FCDB 6.1 file.")
    ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(path) as workbook:
        shared = [
            "".join(text.itertext())
            for text in ET.fromstring(workbook.read("xl/sharedStrings.xml")).findall("s:si", ns)
        ]
        foods = []
        for _, row in ET.iterparse(workbook.open("xl/worksheets/sheet2.xml"), events=["end"]):
            if row.tag != "{" + ns["s"] + "}row":
                continue
            if int(row.get("r", "0")) < 5:
                row.clear()
                continue
            cells = {}
            for cell in row.findall("s:c", ns):
                column = "".join(char for char in cell.get("r", "") if char.isalpha())
                if column not in {"A", "B", "C", "G", "J", "M", "O"}:
                    continue
                value = cell.find("s:v", ns)
                if value is not None and value.text:
                    cells[column] = shared[int(value.text)] if cell.get("t") == "s" else value.text
            if not cells.get("C", "").isdigit():
                row.clear()
                continue

            def number(column, maximum):
                try:
                    value = float(cells[column])
                    return round(value, 6) if 0 <= value <= maximum else None
                except (KeyError, ValueError):
                    return None

            food_id = cells["C"]
            foods.append({
                "Id": food_id,
                "NameEn": cells["B"],
                "NameDa": cells["A"],
                "Nutrition": {
                    "BasisUnit": "g",
                    "CaloriesPer100": number("G", 1000),
                    "ProteinPer100": number("J", 100),
                    "CarbohydratesPer100": number("M", 100),
                    "FatPer100": number("O", 100),
                    "Source": "DTU FCDB 6.1, EU labelling values (CC BY 4.0)",
                    "SourceUrl": f"https://fcdb.fooddata.dk/food/11/{food_id}",
                    "SourceFoodId": food_id,
                },
            })
            row.clear()
        return foods


if __name__ == "__main__":
    foods = extract(Path(sys.argv[1]))
    target = Path(__file__).resolve().parents[1] / "src/backend/MealBook.Infrastructure/Nutrition/dtu-6.1.json"
    target.write_text(json.dumps(foods, ensure_ascii=True, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Extracted {len(foods)} foods using labelling columns G/J/M/O (not total carbohydrate).")
