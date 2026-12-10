-- The connector for agents on this device (TEAM_OUTCOMES standard 8). It is off until the owner switches it on,
-- listens on this device only, and serves read-only company context to an agent that presents the owner's
-- token. A team whose records stay on this device is never served. Only a hash of the token is kept. Every call
-- is listed with what it served, from which team, and which teams it withheld. Both tables and the index are new:
-- nothing here can meet a row an existing database holds.
CREATE TABLE agent_connector (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0,
  port INTEGER NOT NULL,
  token_hash TEXT,
  updated_at INTEGER NOT NULL
);
CREATE TABLE agent_connector_served (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  client TEXT NOT NULL,
  tool TEXT NOT NULL,
  query TEXT NOT NULL,
  served TEXT NOT NULL,
  withheld TEXT NOT NULL
);
CREATE INDEX agent_connector_served_at ON agent_connector_served(at);
