-- The rounded report figures must agree with the WHO API within 5%. Catches a stale or mistyped headline.
select stat_key, check_value_raw, api_value, api_diff_pct
from {{ ref("gold_headline") }}
where check_measure_code is not null
  and (api_value is null or api_diff_pct > 5)
