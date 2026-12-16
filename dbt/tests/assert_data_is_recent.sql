-- Freshness: the world service-coverage index should have a value from the last 5 years.
select max(year) as latest_year
from {{ ref("gold_fact_indicator") }}
where measure_code = 'UHC_INDEX_REPORTED' and area_type = 'GLOBAL'
having max(year) < extract(year from current_date) - 5
