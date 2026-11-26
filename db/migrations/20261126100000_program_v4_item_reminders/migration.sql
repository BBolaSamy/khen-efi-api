-- Version 4 of every program: version 3 plus a default push reminder time per item and the
-- text of that reminder (design section 13, as changed on 26 November 2026: every reminder is
-- a push from the server; nothing is scheduled on the device). Times are whole hours in Cairo.
-- Placeholder times and text, NOT E3traf's: the owner provides the real ones (assumptions).
INSERT INTO program_version (program_id, version, definition)
SELECT program_id, 4,
       jsonb_set(
         definition || jsonb_build_object(
           'notifications', (definition -> 'notifications')
             || jsonb_build_object('item_reminder', 'وقت قانونك جه، يلا نكمل سوا')),
         '{items}',
         (SELECT jsonb_agg(
                   item || jsonb_build_object('reminder_time', CASE item ->> 'key'
                     WHEN 'prayer_prime' THEN '06:00'
                     WHEN 'prayer_terce' THEN '09:00'
                     WHEN 'prayer_sext' THEN '12:00'
                     WHEN 'prayer_none' THEN '15:00'
                     WHEN 'prayer_vespers' THEN '17:00'
                     WHEN 'prayer_compline' THEN '19:00'
                     WHEN 'prayer_midnight' THEN '23:00'
                     WHEN 'bible' THEN '21:00'
                   END)
                   ORDER BY position)
            FROM jsonb_array_elements(definition -> 'items') WITH ORDINALITY AS t(item, position)))
  FROM program_version
 WHERE version = 3;
