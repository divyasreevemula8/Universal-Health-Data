-- Cleaned observations at grain: measure x area x year x breakdown.
-- * Financial hardship is split into its components (total / impoverishing / large spending).
-- * Hardship breakdowns kept: wealth quintile and urban/rural (countries only).
-- * Head-of-household splits (two breakdown dimensions) are left out to keep one clear grain.
with src as (
    select * from {{ ref("stg_who_indicator") }}
    where value is not null
      and dim2 is null
      and coalesce(dim1, '') <> 'RESIDENCEAREATYPE_TOTL'
)
select
    case
        when indicator_code like 'FINANCIALHARDSHIP%' then
            case when indicator_code like '%MILLION%' then 'FH_MILLION_' else 'FH_PCT_' end
            || case when dim1_type = 'FINANCIALHARDSHIPCOMPONENT'
                    then replace(dim1, 'FINANCIALHARDSHIPCOMPONENT_COMPONENT_', '')
                    else 'TOTAL' end
        else indicator_code
    end                                                     as measure_code,
    area_type,
    area_code,
    year,
    case when dim1_type is null or dim1_type = 'FINANCIALHARDSHIPCOMPONENT'
         then 'ALL' else dim1_type end                      as breakdown_type,
    case when dim1_type is null or dim1_type = 'FINANCIALHARDSHIPCOMPONENT'
         then 'ALL' else regexp_replace(dim1, '^[A-Z_]+?_(WQ\d|URB|RUR|HH_COMP_.*)$', '\1') end
                                                            as breakdown,
    value,
    value_low,
    value_high,
    loaded_at
from src
where area_type in ('GLOBAL', 'COUNTRY', 'WORLDBANKINCOMEGROUP', 'REGION')
