-- Harden public.backup_restore(jsonb) so:
-- 1) Restoring app_settings cleans up any newer auto-created singleton row not in the backup,
--    ensuring the restored settings row is selected by `.order('updated_at', { ascending: false }).limit(1)`.
-- 2) Serial / identity sequences (e.g. contracting_companies.id) are advanced via setval
--    after OVERRIDING SYSTEM VALUE inserts so subsequent inserts never hit duplicate PK errors.

CREATE OR REPLACE FUNCTION public.backup_restore(_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  t record;
  tbl regclass;
  pk text[];
  cols text[];
  col_list text;
  upd_list text;
  n bigint;
  seq_name text;
  summary jsonb := '{}'::jsonb;
  tables jsonb := _payload -> 'tables';
BEGIN
  IF _payload ->> 'format' IS DISTINCT FROM 'barrada-backup-v1' OR jsonb_typeof(tables) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'ملف النسخة الاحتياطية غير صالح';
  END IF;

  SET LOCAL session_replication_role = replica;

  FOR t IN SELECT key AS name, value AS rows FROM jsonb_each(tables) ORDER BY key LOOP
    tbl := to_regclass(format('public.%I', t.name));
    IF t.name = 'payment_gateway_secrets' OR tbl IS NULL
       OR jsonb_typeof(t.rows) IS DISTINCT FROM 'array' OR jsonb_array_length(t.rows) = 0 THEN
      CONTINUE;
    END IF;

    SELECT array_agg(a.attname::text ORDER BY array_position(i.indkey::int2[], a.attnum))
      INTO pk
      FROM pg_catalog.pg_index i
      JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey::int2[])
      WHERE i.indrelid = tbl AND i.indisprimary;
    IF pk IS NULL THEN
      summary := summary || jsonb_build_object(t.name, 'skipped: no primary key');
      CONTINUE;
    END IF;

    SELECT array_agg(a.attname::text ORDER BY a.attnum)
      INTO cols
      FROM pg_catalog.pg_attribute a
      WHERE a.attrelid = tbl AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(t.rows) e WHERE e ? a.attname::text);
    IF cols IS NULL OR NOT pk <@ cols THEN
      summary := summary || jsonb_build_object(t.name, 'skipped: columns do not match');
      CONTINUE;
    END IF;

    IF t.name = 'app_settings' THEN
      DELETE FROM public.app_settings
      WHERE id::text NOT IN (
        SELECT e ->> 'id'
        FROM jsonb_array_elements(t.rows) e
        WHERE e ? 'id' AND coalesce(e ->> 'id', '') <> ''
      );
    END IF;

    SELECT string_agg(quote_ident(c), ', ') INTO col_list FROM unnest(cols) c;
    SELECT string_agg(format('%I = EXCLUDED.%I', c, c), ', ') INTO upd_list FROM unnest(cols) c WHERE c <> ALL (pk);

    EXECUTE format(
      'INSERT INTO %s (%s) OVERRIDING SYSTEM VALUE SELECT %s FROM jsonb_populate_recordset(NULL::%s, $1) ON CONFLICT (%s) DO %s',
      tbl, col_list, col_list, tbl,
      (SELECT string_agg(quote_ident(c), ', ') FROM unnest(pk) c),
      CASE WHEN upd_list IS NULL THEN 'NOTHING' ELSE 'UPDATE SET ' || upd_list END
    ) USING t.rows;
    GET DIAGNOSTICS n = ROW_COUNT;
    summary := summary || jsonb_build_object(t.name, n);

    seq_name := pg_catalog.pg_get_serial_sequence(format('public.%I', t.name), 'id');
    IF seq_name IS NOT NULL THEN
      EXECUTE format(
        'SELECT pg_catalog.setval($1, GREATEST(COALESCE(MAX(id), 1), 1), MAX(id) IS NOT NULL) FROM %s',
        tbl
      ) USING seq_name;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('restored', summary, 'backup_date', _payload ->> 'exported_at');
END;
$$;

REVOKE ALL ON FUNCTION public.backup_restore(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.backup_restore(jsonb) TO service_role;
