-- Version 3 of every program: version 2 plus the Arabic notification templates (one per kind)
-- and the periods of the Sunday reminders. The owner's first name is put before each text.
-- Placeholder texts, NOT final: the owner provides the real ones (docs/assumptions.md).
INSERT INTO program_version (program_id, version, definition)
SELECT program_id, 3,
       definition || jsonb_build_object(
         'notifications', jsonb_build_object(
           'tree_reminder', 'شجرتك مستنياك النهارده، يلا نكمل يومنا سوا',
           'level_up', 'مبروك! وصلت المستوى {level}، الجزء {part}',
           'medal', 'مبروك! كسبت ميدالية جديدة',
           'medals', 'مبروك! كسبت {count} ميداليات جديدة النهارده',
           'link', 'اتربطت بفصلك، أهلاً بيك معانا',
           'encouragement', 'خادمك بيشجعك: كمل يا بطل',
           'communion_reminder', 'القداس الجاي مستنيك، ربنا يفرح قلبك بالتناول',
           'confession_reminder', 'وقت حلو للاعتراف الشهر ده، أب اعترافك مستنيك'),
         'reminders', jsonb_build_object('communion_days', 7, 'confession_days', 30))
  FROM program_version
 WHERE version = 2;
