-- Migrate the tokens table to a hashed-only schema.
-- This must be run AFTER all existing rows have had token_hash populated.
CREATE TABLE tokens_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

INSERT INTO tokens_new (id, user_id, name, prefix, token_hash, created_at, revoked_at)
SELECT id, user_id, name, prefix, token_hash, created_at, revoked_at FROM tokens;

DROP TABLE tokens;
ALTER TABLE tokens_new RENAME TO tokens;

CREATE INDEX IF NOT EXISTS idx_tokens_user ON tokens(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tokens_hash ON tokens(token_hash);
