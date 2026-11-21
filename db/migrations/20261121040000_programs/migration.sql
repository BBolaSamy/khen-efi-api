-- Programs: one per stage, versioned. A version is data (items, levels, tree, streak) and is
-- never edited after it is published: a change is a new version, so old days keep the rules
-- of their time (design sections 8 and 18). Programs are reference data: no personal data.
--
-- The seeded values are NOT E3traf's rules (its source is not in docs/reference/e3traf yet).
-- They follow the numbers of design section 8; every assumed value is in docs/assumptions.md.

CREATE TABLE program (
  id         uuid        PRIMARY KEY DEFAULT uuidv7(),
  stage      text        NOT NULL CHECK (stage IN ('primary', 'prep', 'secondary', 'university', 'servant')),
  name       text        NOT NULL,
  skin       text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT program_stage_key UNIQUE (stage)
);

CREATE TABLE program_version (
  id           uuid        PRIMARY KEY DEFAULT uuidv7(),
  program_id   uuid        NOT NULL REFERENCES program (id),
  version      integer     NOT NULL CHECK (version > 0),
  definition   jsonb       NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT program_version_program_id_version_key UNIQUE (program_id, version)
);

-- Published means frozen.
CREATE FUNCTION program_version_is_immutable() RETURNS trigger
  LANGUAGE plpgsql
  AS $$ BEGIN RAISE EXCEPTION 'program_version is immutable: publish a new version'; END $$;
CREATE TRIGGER program_version_immutable
  BEFORE UPDATE OR DELETE ON program_version
  FOR EACH ROW EXECUTE FUNCTION program_version_is_immutable();

-- A profile's place in a program. The latest started enrollment is the current one.
CREATE TABLE enrollment (
  id                 uuid        PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid        NOT NULL REFERENCES tenant (id),
  profile_id         uuid        NOT NULL,
  program_version_id uuid        NOT NULL REFERENCES program_version (id),
  level              integer     NOT NULL DEFAULT 1 CHECK (level > 0),
  part               integer     NOT NULL DEFAULT 1 CHECK (part > 0),
  level_since        date        NOT NULL,
  started_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT enrollment_profile_id_tenant_id_fkey FOREIGN KEY (profile_id, tenant_id)
    REFERENCES profile (id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT enrollment_profile_id_started_at_key UNIQUE (profile_id, started_at)
);

ALTER TABLE enrollment ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollment FORCE ROW LEVEL SECURITY;
CREATE POLICY enrollment_isolation ON enrollment
  USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
  WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
-- The profile picker shows each linked profile's stage and program.
CREATE POLICY enrollment_of_account ON enrollment
  FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM account_profile ap
     WHERE ap.profile_id = enrollment.profile_id AND ap.account_id = app_account_id()
  ));

INSERT INTO program (id, stage, name, skin) VALUES
  ('01937000-0000-7000-8000-000000001001', 'primary', 'Primary', 'skin_primary'),
  ('01937000-0000-7000-8000-000000001002', 'prep', 'Prep', 'skin_prep'),
  ('01937000-0000-7000-8000-000000001003', 'secondary', 'Secondary', 'skin_secondary'),
  ('01937000-0000-7000-8000-000000001004', 'university', 'University', 'skin_university'),
  ('01937000-0000-7000-8000-000000001005', 'servant', 'Servant', 'skin_servant');

INSERT INTO program_version (program_id, version, definition)
SELECT id, 1, '{
  "items": [
    {
      "key": "prayer_prime",
      "type": "check",
      "target": 1,
      "core": true
    },
    {
      "key": "prayer_terce",
      "type": "check",
      "target": 1,
      "core": false
    },
    {
      "key": "prayer_sext",
      "type": "check",
      "target": 1,
      "core": false
    },
    {
      "key": "prayer_none",
      "type": "check",
      "target": 1,
      "core": false
    },
    {
      "key": "prayer_vespers",
      "type": "check",
      "target": 1,
      "core": false
    },
    {
      "key": "prayer_compline",
      "type": "check",
      "target": 1,
      "core": true
    },
    {
      "key": "prayer_midnight",
      "type": "check",
      "target": 1,
      "core": false
    },
    {
      "key": "bible",
      "type": "count",
      "target": 2,
      "core": true
    },
    {
      "key": "jesus_prayer",
      "type": "count",
      "target": 50,
      "core": false
    },
    {
      "key": "metanoia",
      "type": "count",
      "target": 12,
      "core": false
    },
    {
      "key": "fasting",
      "type": "check",
      "target": 1,
      "core": false
    }
  ],
  "levels": {
    "count": 8,
    "parts_per_level": 3,
    "days_per_part": 120,
    "names": [
      "المستوى الأول",
      "المستوى الثاني",
      "المستوى الثالث",
      "المستوى الرابع",
      "المستوى الخامس",
      "المستوى السادس",
      "المستوى السابع",
      "المستوى الثامن"
    ]
  },
  "tree": {
    "stages": [
      {
        "stage": 1,
        "name": "seed",
        "from_complete_days": 0
      },
      {
        "stage": 2,
        "name": "sprout",
        "from_complete_days": 10
      },
      {
        "stage": 3,
        "name": "seedling",
        "from_complete_days": 25
      },
      {
        "stage": 4,
        "name": "young_tree",
        "from_complete_days": 45
      },
      {
        "stage": 5,
        "name": "tree",
        "from_complete_days": 70
      },
      {
        "stage": 6,
        "name": "big_tree",
        "from_complete_days": 100
      }
    ],
    "fruit_after_streak": 7
  },
  "streak": {
    "counted_items": [
      "prayer_prime",
      "prayer_compline",
      "bible"
    ],
    "milestones": {
      "first": [
        5,
        15,
        25
      ],
      "every": 10
    }
  }
}'::jsonb FROM program;
