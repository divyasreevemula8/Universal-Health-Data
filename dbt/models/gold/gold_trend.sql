-- Time series for the world and the four World Bank income groups.
select
    f.measure_code,
    f.area_code,
    f.area_name,
    a.sort_order,
    f.year,
    f.value
from {{ ref("gold_fact_indicator") }} f
join {{ ref("area_labels") }} a using (area_type, area_code)
where f.area_type in ('GLOBAL', 'WORLDBANKINCOMEGROUP')
