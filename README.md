# Universal Health: world health access in numbers

An end-to-end data project showing how many people worldwide **can't get** health care, **can't afford** it, or **can't understand** it. Open data from the WHO Global Health Observatory and the World Bank goes through a tested pipeline into two front ends: a Power BI report and a public web dashboard.

**Live dashboard:** https://health.itsdivyasree.com

**Walkthrough video (77 s):** [docs/video/universal-health-walkthrough.mp4](docs/video/universal-health-walkthrough.mp4), recorded by `docs/video/record.js` (Puppeteer + ffmpeg)

## Architecture
```mermaid
flowchart LR
  A[WHO GHO OData API] --> I[Python ingest<br/>requests + retries]
  B[World Bank API] --> I
  I --> BR[(Bronze<br/>raw JSON + load time)]
  BR --> ST[dbt staging views<br/>typed, renamed]
  ST --> SI[(Silver<br/>dim_country, fct_observation)]
  SD[dbt seeds<br/>catalog, cited headlines] --> SI
  SI --> GO[(Gold<br/>star schema + marts)]
  GO --> T{{dbt tests<br/>18 checks}}
  GO --> J[export JSON / CSV]
  J --> W[Web dashboard<br/>HTML + SVG, no libraries]
  J --> P[Power BI report<br/>star schema + DAX]
  GH[GitHub Actions<br/>monthly cron] -.runs.-> I
```

| Layer | Where | What |
|---|---|---|
| Bronze | `data/bronze/*.json` | Raw API records, untouched, with `loaded_at_utc` |
| Staging | `dbt/models/staging` | Views: typing and renaming only |
| Silver | `dbt/models/silver` | `dim_country` (WHO and World Bank join: income group, region, population) and `fct_observation` (grain: measure × area × year × breakdown) |
| Gold | `dbt/models/gold` | `gold_fact_indicator` (Power BI fact), `gold_country_latest`, `gold_trend`, `gold_hardship_by_wealth`, `gold_headline` |
| Seeds | `dbt/seeds` | Measure catalog, area labels, report headline figures and health-literacy findings, each with its source URL |

**Data quality (dbt tests, 18 checks):**
- Unique and not-null keys, accepted values, and the fact → catalog relationship.
- A grain-uniqueness test.
- Range checks: percentages and the index stay within 0–100.
- A freshness check: the world coverage index is no more than 5 years old.
- A check that the report headline figures agree with the API data within 5%.

## Run it
Use Python 3.12. dbt does not support 3.15 yet.
```powershell
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python run_pipeline.py
node web\serve.js
```
Then open http://localhost:5179.

To browse the dbt lineage graph and docs: `cd dbt`, then `..\.venv\Scripts\dbt docs generate --profiles-dir .` and `..\.venv\Scripts\dbt docs serve --profiles-dir .`

Power BI: see [powerbi/README.md](powerbi/README.md) for the model, relationships, DAX and page plan.

## What the dashboard shows
- **Headline figures:**
  - 4.6 billion people lack essential health services (2023).
  - 2.1 billion face financial hardship from health costs (2022).
  - 1.6 billion are pushed into or further into poverty (2022).
  - 25–75% of adults have limited health literacy (17 European countries).
- **01 Can't get care:** the UHC service coverage index by income group, 2000–2023.
- **02 Too few health workers:** doctors and nurses per 10,000 people.
- **03 Paying hurts:** financial hardship (SDG 3.8.2, 2025 definition) and the out-of-pocket share of health spending.
- **04 Not understanding:** published health-literacy surveys (there is no worldwide series).
- **05 Country lookup:** any of 199 countries against its income group and the world, with hardship by household wealth.

Every figure on the page shows its source and year, and each chart has a "Show table" view.

## Notes on the data
- All values are modelled estimates published by WHO and the World Bank. The latest year differs by indicator and country.
- Financial hardship uses the SDG 3.8.2 definition adopted in 2025. It is not comparable with figures published under the 2017 definition.
- The World Bank API is sometimes slow, so the ingest retries with backoff.

## Files
```
ingest/            Python: fetch_who.py, fetch_worldbank.py, common.py
dbt/               dbt project (DuckDB): models, seeds, tests, macros
export_json.py     gold -> web/data/universal-health.json and data/gold_csv/*.csv
run_pipeline.py    ingest -> dbt build -> export, stops on any failure
web/               the dashboard (index.html, styles.css, app.js, serve.js)
powerbi/           Power BI build guide
.github/workflows  monthly refresh
```
