-- READ-ONLY. One SELECT, no writes. See docs/phase-1/20-production-comparison.md (script 03).
-- Checks: every column of every public BASE TABLE (type, nullability, default, length/precision, identity).
-- Ordered by table + column name, NOT by ordinal position (ordinal order legitimately differs between databases).
select c.table_name,
       c.column_name,
       c.data_type,
       c.udt_name,
       c.is_nullable,
       coalesce(c.column_default, '') as column_default,
       coalesce(c.character_maximum_length::text, '') as max_length,
       coalesce(c.numeric_precision::text, '') || '/' || coalesce(c.numeric_scale::text, '') as numeric_precision_scale,
       c.is_identity,
       coalesce(c.generation_expression, '') as generation_expression
from information_schema.columns c
join information_schema.tables t
  on t.table_schema = c.table_schema and t.table_name = c.table_name
where c.table_schema = 'public'
  and t.table_type = 'BASE TABLE'
order by c.table_name, c.column_name;
