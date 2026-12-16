-- Percentages and the 0-100 index must stay within 0-100; densities and counts must not be negative.
select f.*
from {{ ref("fct_observation") }} f
join {{ ref("measure_catalog") }} m using (measure_code)
where value < 0
   or (m.unit in ('%', 'index 0-100') and value > 100)
