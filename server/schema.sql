CREATE TABLE IF NOT EXISTS butter_players (
  id TEXT PRIMARY KEY,
  credential TEXT NOT NULL UNIQUE,
  nickname TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS butter_runs (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES butter_players(id),
  created_at BIGINT NOT NULL,
  touched BIGINT NOT NULL,
  started_at BIGINT,
  next_stage INTEGER NOT NULL DEFAULT 0,
  invalid INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS butter_runs_player ON butter_runs(player_id,created_at);
CREATE TABLE IF NOT EXISTS butter_scores (
  run_id TEXT NOT NULL REFERENCES butter_runs(id),
  player_id TEXT NOT NULL REFERENCES butter_players(id),
  stage INTEGER NOT NULL,
  centis INTEGER NOT NULL,
  achieved BIGINT NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (run_id,stage)
);
CREATE INDEX IF NOT EXISTS butter_rank ON butter_scores(stage,removed,centis,achieved,player_id);
CREATE INDEX IF NOT EXISTS butter_records ON butter_scores(player_id,stage,removed,centis);
CREATE TABLE IF NOT EXISTS butter_limits (
  quota_key TEXT PRIMARY KEY,
  period BIGINT NOT NULL,
  actions INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS butter_admin_log (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  created_at BIGINT NOT NULL
);

