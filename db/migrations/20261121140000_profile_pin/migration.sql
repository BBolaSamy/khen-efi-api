-- An optional PIN per profile (design section 7, "Isolation"): stored hashed, with a growing
-- lock after wrong tries. An unlock belongs to one session and expires.

ALTER TABLE profile
  ADD COLUMN pin_hash         text,
  ADD COLUMN pin_failures     integer NOT NULL DEFAULT 0 CHECK (pin_failures >= 0),
  ADD COLUMN pin_locked_until timestamptz;

-- Holds no personal data: which session opened which profile, until when.
CREATE TABLE profile_unlock (
  session_id uuid        NOT NULL REFERENCES session (id) ON DELETE CASCADE,
  profile_id uuid        NOT NULL REFERENCES profile (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  CONSTRAINT profile_unlock_pkey PRIMARY KEY (session_id, profile_id)
);
