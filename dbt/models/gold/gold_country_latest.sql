-- Latest available value per country and measure (years differ by country: shown on the dashboard).
select
    f.area_code as iso3,
    c.country_name,
    c.income_group,
    c.who_region,
    f.measure_code,
    f.year,
    f.value
from {{ ref("gold_fact_indicator") }} f
join {{ ref("dim_country") }} c on c.iso3 = f.area_code
where f.area_type = 'COUNTRY'
qualify row_number() over (partition by f.area_code, f.measure_code order by f.year desc) = 1
