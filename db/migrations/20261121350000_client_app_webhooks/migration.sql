-- S-079: an external project registered as a client_app may receive events, with the same
-- envelope, signature and retries as Church Admin's coreEvents. A delivery names its target.

ALTER TABLE client_app
  ADD COLUMN webhook_url    text,
  ADD COLUMN webhook_secret text,
  ADD COLUMN webhook_events text[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT client_app_webhook_complete
    CHECK (webhook_url IS NULL OR length(webhook_secret) >= 32);

-- 'church_admin', or the key of the client app the message is for.
ALTER TABLE webhook_delivery ADD COLUMN target text NOT NULL DEFAULT 'church_admin';
