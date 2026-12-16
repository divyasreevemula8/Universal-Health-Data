-- Financial hardship by household wealth quintile (WQ1 = poorest fifth),
-- latest survey year in which a country reports all five quintiles.
with q as (
    select area_code as iso3, year, breakdown as quintile, value
    from {{ ref("fct_observation") }}
    where measure_code = 'FH_PCT_TOTAL' and area_type = 'COUNTRY' and breakdown_type = 'WEALTHQUINTILE'
),
complete_years as (
    select iso3, year from q group by iso3, year having count(distinct quintile) = 5
),
latest as (
    select iso3, max(year) as year from complete_years group by iso3
)
select c.country_name, c.income_group, q.iso3, q.year, q.quintile, q.value
from q
join latest l using (iso3, year)
join {{ ref("dim_country") }} c using (iso3)
