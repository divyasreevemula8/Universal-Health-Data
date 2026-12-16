{# Read one raw landing file (written by ingest/*.py) and return one row per record. #}
{% macro bronze(name) -%}
    (select unnest(records, recursive := true), loaded_at_utc
     from read_json_auto('{{ var("bronze_path") }}/{{ name }}.json', maximum_object_size = 104857600))
{%- endmacro %}
