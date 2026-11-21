-- Outbox: events written in the same transaction as the data they describe, delivered by a
-- worker inside the service. A platform table: payloads carry ids only, never personal content,
-- so it has tenant_id for routing but no profile RLS (the worker spans every profile).
CREATE TABLE outbox (
  id              bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id       uuid        REFERENCES tenant (id),
  type            text        NOT NULL,
  payload         jsonb       NOT NULL,
  status          text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
  attempts        integer     NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  processed_at    timestamptz
);

-- The worker's only query: due pending events in order.
CREATE INDEX outbox_pending_idx ON outbox (status, next_attempt_at, id);
