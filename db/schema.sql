CREATE TABLE users (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE api_keys (                 -- client -> gateway
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id),
  key_hash    TEXT NOT NULL UNIQUE,     -- sha256 of the key, never the raw key
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE upstream_tokens (          -- gateway -> MCP server, per user
  user_id     INT NOT NULL REFERENCES users(id),
  upstream    TEXT NOT NULL,            -- e.g. 'demo-server'
  token       TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, upstream)
);