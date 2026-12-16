-- Fails if the fact has more than one row per measure, area, year and breakdown.
select measure_code, area_type, area_code, year, breakdown_type, breakdown, count(*) as n
from {{ ref("fct_observation") }}
group by all
having count(*) > 1
