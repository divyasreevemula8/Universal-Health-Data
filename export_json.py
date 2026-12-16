"""Export the gold layer: one JSON file for the web dashboard, and CSV files for Power BI.

Run after `dbt build`:  python export_json.py
"""
import json
from datetime import datetime, timezone
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parent
DB = ROOT / "data" / "warehouse.duckdb"
OUT = ROOT / "web" / "data" / "universal-health.json"
CSV_DIR = ROOT / "data" / "gold_csv"
CSV_TABLES = ["gold.gold_fact_indicator", "gold.gold_dim_country", "gold.gold_country_latest",
              "gold.gold_trend", "gold.gold_hardship_by_wealth", "gold.gold_headline",
              "reference.measure_catalog", "reference.area_labels", "reference.health_literacy"]


def export_csv(con):
    """Power BI reads these with Get data > Text/CSV (or a folder query on data/gold_csv)."""
    CSV_DIR.mkdir(parents=True, exist_ok=True)
    for t in CSV_TABLES:
        path = CSV_DIR / (t.split(".")[1] + ".csv")
        con.execute(f"copy (select * from {t} order by all) to '{path.as_posix()}' (header, delimiter ',')")
    print(f"wrote {len(CSV_TABLES)} CSV files to {CSV_DIR}")


def rows(con, sql):
    cur = con.execute(sql)
    cols = [d[0] for d in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def r(v, d=2):
    return None if v is None else round(float(v), d)


def main():
    con = duckdb.connect(str(DB), read_only=True)

    measures = rows(con, "select * from reference.measure_catalog")

    trend = {}
    for x in rows(con, "select measure_code, area_code, year, value from gold.gold_trend order by year"):
        trend.setdefault(x["measure_code"], {}).setdefault(x["area_code"], []).append([x["year"], r(x["value"])])

    areas = rows(con, "select area_code, area_name, sort_order from reference.area_labels "
                      "where area_type in ('GLOBAL','WORLDBANKINCOMEGROUP') order by sort_order")

    countries = {}
    for x in rows(con, "select c.iso3, c.country_name, c.income_group, c.who_region, c.population_latest, "
                       "l.measure_code, l.year, l.value from gold.gold_dim_country c "
                       "left join gold.gold_country_latest l using (iso3) order by c.country_name"):
        c = countries.setdefault(x["iso3"], {
            "iso3": x["iso3"], "name": x["country_name"], "income_group": x["income_group"],
            "region": x["who_region"], "population": x["population_latest"], "values": {}})
        if x["measure_code"]:
            c["values"][x["measure_code"]] = [x["year"], r(x["value"])]
    countries = [c for c in countries.values() if c["values"]]

    wealth = {}
    for x in rows(con, "select iso3, year, quintile, value from gold.gold_hardship_by_wealth order by iso3, quintile"):
        w = wealth.setdefault(x["iso3"], {"year": x["year"], "q": []})
        w["q"].append(r(x["value"]))

    headline = rows(con, "select stat_key, display_value, unit_text, label, year, source_name, source_url, "
                         "api_value from gold.gold_headline order by case stat_key when 'lacking_services' then 1 when 'financial_hardship' then 2 when 'pushed_into_poverty' then 3 else 4 end")
    literacy = rows(con, "select * from reference.health_literacy")
    loaded = con.execute("select max(loaded_at) from silver.fct_observation").fetchone()[0]

    doc = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "data_loaded_at_utc": loaded.isoformat() if loaded else None,
        "headline": headline,
        "measures": measures,
        "areas": areas,
        "trend": trend,
        "countries": countries,
        "wealth": wealth,
        "literacy": literacy,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, default=str, separators=(",", ":")), encoding="utf-8")
    export_csv(con)
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB): {len(countries)} countries, "
          f"{len(wealth)} with wealth breakdown")


if __name__ == "__main__":
    main()
