-- Country dimension: WHO list (the countries the indicators use) enriched with World Bank
-- income group and region. Income group is the main slicer of the dashboard.
select
    w.iso3,
    w.country_name,
    w.who_region,
    b.wb_region,
    coalesce(b.income_group, 'Not classified') as income_group,
    case b.income_group
        when 'Low income' then 1
        when 'Lower middle income' then 2
        when 'Upper middle income' then 3
        when 'High income' then 4
        else 9
    end as income_group_order,
    p.population as population_latest,
    p.year       as population_year
from {{ ref("stg_who_countries") }} w
left join {{ ref("stg_wb_countries") }} b using (iso3)
left join (
    select iso3, population, year
    from {{ ref("stg_wb_population") }}
    qualify row_number() over (partition by iso3 order by year desc) = 1
) p using (iso3)
