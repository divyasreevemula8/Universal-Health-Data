select
    iso3::varchar      as iso3,
    year::integer      as year,
    population::bigint as population
from {{ bronze("wb_population") }}
