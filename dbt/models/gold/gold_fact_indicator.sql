-- Star-schema fact for Power BI: one value per measure x area x year (no breakdowns).
-- Relate to gold_dim_country (area_code = iso3, countries only) and measure_catalog.
select
    o.measure_code,
    o.area_type,
    o.area_code,
    coalesce(a.area_name, c.country_name, o.area_code) as area_name,
    o.year,
    o.value,
    o.value_low,
    o.value_high
from {{ ref("fct_observation") }} o
left join {{ ref("area_labels") }} a using (area_type, area_code)
left join {{ ref("dim_country") }} c on o.area_type = 'COUNTRY' and c.iso3 = o.area_code
where o.breakdown_type = 'ALL'
  and (o.area_type <> 'REGION' or a.area_code is not null)
