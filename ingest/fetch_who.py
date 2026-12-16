"""Bronze: pull indicators from the WHO Global Health Observatory OData API.

Run: python ingest/fetch_who.py
"""
from common import get_json, save_bronze

BASE = "https://ghoapi.azureedge.net/api"

# code -> why it is on the dashboard
INDICATORS = {
    "UHC_INDEX_REPORTED": "Essential health service coverage index, SDG 3.8.1 (0-100)",
    "FINANCIALHARDSHIP_MILLIONOFPOP": "People facing financial hardship from health costs, SDG 3.8.2 (millions)",
    "FINANCIALHARDSHIP_PROPORTIONOFPOP": "Share of people facing financial hardship from health costs, SDG 3.8.2 (%)",
    "GHED_OOPSCHE_SHA2011": "Out-of-pocket spending as % of current health expenditure",
    "HWF_0001": "Medical doctors per 10,000 people",
    "HWF_0006": "Nursing and midwifery personnel per 10,000 people",
}

KEEP = ["IndicatorCode", "SpatialDimType", "SpatialDim", "TimeDim", "Dim1Type", "Dim1",
        "Dim2Type", "Dim2", "NumericValue", "Low", "High", "Date"]


def main():
    for code in INDICATORS:
        print(f"WHO {code}")
        url = f"{BASE}/{code}"
        rows = get_json(url)["value"]
        save_bronze(f"who_{code.lower()}", [{k: r.get(k) for k in KEEP} for r in rows], url)

    print("WHO country list")
    url = f"{BASE}/DIMENSION/COUNTRY/DimensionValues"
    save_bronze("who_countries", get_json(url)["value"], url)


if __name__ == "__main__":
    main()
