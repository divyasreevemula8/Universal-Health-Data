-- Headline figures from the cited reports, cross-checked against the API where the API has the same measure.
select
    h.*,
    f.value                                       as api_value,
    round(100 * abs(f.value - h.check_value_raw) / h.check_value_raw, 1) as api_diff_pct
from {{ ref("headline_stats") }} h
left join {{ ref("gold_fact_indicator") }} f
    on f.measure_code = h.check_measure_code
   and f.area_type = 'GLOBAL'
   and f.year = h.year
