select
    iso3::varchar          as iso3,
    name::varchar          as country_name,
    region::varchar        as wb_region,
    income_group::varchar  as income_group
from {{ bronze("wb_countries") }}
