-- One row per raw WHO observation, all indicators stacked, columns renamed and typed.
{% set files = ["who_uhc_index_reported", "who_financialhardship_millionofpop",
                "who_financialhardship_proportionofpop", "who_ghed_oopsche_sha2011",
                "who_hwf_0001", "who_hwf_0006"] %}
{% for f in files %}
select
    IndicatorCode::varchar          as indicator_code,
    SpatialDimType::varchar         as area_type,
    SpatialDim::varchar             as area_code,
    TimeDim::integer                as year,
    Dim1Type::varchar               as dim1_type,
    Dim1::varchar                   as dim1,
    Dim2Type::varchar               as dim2_type,
    Dim2::varchar                   as dim2,
    NumericValue::double            as value,
    Low::double                     as value_low,
    High::double                    as value_high,
    loaded_at_utc::timestamp        as loaded_at
from {{ bronze(f) }}
{% if not loop.last %}union all{% endif %}
{% endfor %}
