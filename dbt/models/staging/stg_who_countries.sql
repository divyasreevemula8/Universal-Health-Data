select
    Code::varchar        as iso3,
    Title::varchar       as country_name,
    ParentCode::varchar  as who_region_code,
    ParentTitle::varchar as who_region
from {{ bronze("who_countries") }}
