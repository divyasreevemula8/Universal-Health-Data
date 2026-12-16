# Power BI report: build guide

The same gold tables that drive the web page, modelled as a star schema in Power BI Desktop (free on Windows).
Build time: about 2 hours. Save the file as `powerbi/UniversalHealth.pbix`, and export screenshots and a PDF for your portfolio.

## 1. Get the data
1. Run the pipeline first (see `../README.md`). It writes CSVs to `data/gold_csv/`.
2. Power BI Desktop → **Get data → Text/CSV**. Load these files:

| Table | Role | Grain |
|---|---|---|
| `gold_fact_indicator` | Fact | measure × area × year |
| `gold_dim_country` | Dimension | one row per country (iso3) |
| `measure_catalog` | Dimension | one row per measure_code |
| `area_labels` | Dimension | world, income groups and WHO regions |
| `gold_hardship_by_wealth` | Fact (secondary) | country × survey year × wealth quintile |
| `gold_headline` | Card data | one row per headline figure, with source |
| `health_literacy` | Card data | one row per published finding |

3. In Power Query, add a **Year** dimension: `= List.Numbers(2000, 26)` → To table → rename the column to `Year`, Whole number.
4. Check the types: `value` Decimal, `year` Whole number, `population_latest` Whole number.

## 2. Model (Model view)
- `gold_fact_indicator[measure_code]` → `measure_catalog[measure_code]`: many-to-one, single direction.
- `gold_fact_indicator[area_code]` → `gold_dim_country[iso3]`: many-to-one. Aggregate rows (GLOBAL, WB_LI and so on) have no match, which is expected. Visuals filter them with `area_type`.
- `gold_fact_indicator[year]` → `Year[Year]`: many-to-one.
- `gold_hardship_by_wealth[iso3]` → `gold_dim_country[iso3]`: many-to-one.
- Sort `gold_dim_country[income_group]` by `income_group_order`.
- Hide the key columns in report view.

## 3. DAX measures (put them in a `_Measures` table)
```DAX
Value := AVERAGE ( gold_fact_indicator[value] )

Latest Year :=
CALCULATE ( MAX ( gold_fact_indicator[year] ), REMOVEFILTERS ( 'Year' ) )

Latest Value :=
VAR y = [Latest Year]
RETURN CALCULATE ( [Value], 'Year'[Year] = y )

World Value :=
CALCULATE ( [Latest Value], gold_fact_indicator[area_type] = "GLOBAL", REMOVEFILTERS ( gold_dim_country ) )

Income Group Value :=
VAR grp = SELECTEDVALUE ( gold_dim_country[income_group] )
VAR code = SWITCH ( grp, "Low income", "WB_LI", "Lower middle income", "WB_LMI",
                         "Upper middle income", "WB_UMI", "High income", "WB_HI" )
RETURN CALCULATE ( [Latest Value], gold_fact_indicator[area_code] = code, REMOVEFILTERS ( gold_dim_country ) )

Gap vs World := [Latest Value] - [World Value]

Coverage Change since 2000 :=
VAR v2000 = CALCULATE ( [Value], 'Year'[Year] = 2000 )
RETURN DIVIDE ( [Latest Value] - v2000, v2000 )

People in Hardship (M) :=
CALCULATE ( [Latest Value], measure_catalog[measure_code] = "FH_MILLION_TOTAL",
            gold_fact_indicator[area_type] = "GLOBAL" )

Poorest vs Richest Ratio :=
DIVIDE (
    CALCULATE ( AVERAGE ( gold_hardship_by_wealth[value] ), gold_hardship_by_wealth[quintile] = "WQ1" ),
    CALCULATE ( AVERAGE ( gold_hardship_by_wealth[value] ), gold_hardship_by_wealth[quintile] = "WQ5" ) )

Source Note := "Source: " & SELECTEDVALUE ( measure_catalog[source_name] ) & " · " & [Latest Year]
```

## 4. Pages
Use the same colours as the web page:
- Blue `#257DE0`, orange `#F47230`, aqua `#00B894`.
- Income-group ramp, from low to high income: `#0E3D7E`, `#1B64BE`, `#338CED`, `#84B9F3`.
- Page `#FAF7F2`, text `#1F2A37`.
- Fonts: Segoe UI, or Source Sans 3 if it's installed.

1. **Overview:** four cards from `gold_headline` (`display_value`, `unit_text`, `label`, with the source as a subtitle) and a filled map of `UHC_INDEX_REPORTED` by country (sequential blue).
2. **Can't get care:** a bar chart of the coverage index by income group, with a World constant line, and a line chart over time (`area_type` in GLOBAL or WORLDBANKINCOMEGROUP; legend `area_name`).
3. **Too few health workers:** two bar charts (`HWF_0001`, `HWF_0006`) by income group, plus a table of the 20 countries with the fewest doctors.
4. **Paying hurts:** a stacked bar of `FH_MILLION_IMPOV` and `FH_MILLION_LARGE` by income group, `GHED_OOPSCHE_SHA2011` by income group, and a column chart from `gold_hardship_by_wealth` filtered by a country slicer.
5. **Country profile:** a country slicer (single select), a multi-row card with `Latest Value`, `Income Group Value`, `World Value` and `Gap vs World` per measure, and a tooltip page showing `Source Note`.

Add a **field parameter** (Modeling → New parameter → Fields) so one visual can switch between measures. Recruiters often ask about it.

## 5. Publish
- **Publish to web** (a public embed) needs a work or school Microsoft account. With a personal account, share the `.pbix` on GitHub along with screenshots and a PDF export. Link the public web version (`web/`) as the live demo.
- Refresh: re-run the pipeline, then Home → **Refresh**.
