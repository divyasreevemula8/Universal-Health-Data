"""Bronze: country metadata (income group, region) and population from the World Bank API.

Run: python ingest/fetch_worldbank.py
"""
from common import get_json, save_bronze

BASE = "https://api.worldbank.org/v2"


def main():
    print("World Bank countries")
    url = f"{BASE}/country"
    meta, rows = get_json(url, {"format": "json", "per_page": 400})
    countries = [
        {
            "iso3": r["id"],
            "name": r["name"],
            "region": r["region"]["value"],
            "income_group": r["incomeLevel"]["value"],
        }
        for r in rows
        if r["region"]["value"] != "Aggregates"
    ]
    save_bronze("wb_countries", countries, url)

    print("World Bank population (SP.POP.TOTL)")
    url = f"{BASE}/country/all/indicator/SP.POP.TOTL"
    records, page = [], 1
    while True:
        meta, rows = get_json(url, {"format": "json", "per_page": 20000, "date": "2000:2025", "page": page})
        records += [
            {"iso3": r["countryiso3code"], "year": int(r["date"]), "population": r["value"]}
            for r in rows or []
            if r["countryiso3code"] and r["value"] is not None
        ]
        if page >= meta["pages"]:
            break
        page += 1
    save_bronze("wb_population", records, url)


if __name__ == "__main__":
    main()
