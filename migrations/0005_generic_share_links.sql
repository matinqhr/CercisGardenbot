-- Generic share links reference a Telegram message; Cercis never stores the message body or media bytes.
CREATE TABLE IF NOT EXISTS share_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  share_code TEXT NOT NULL UNIQUE,
  source_chat_id TEXT NOT NULL,
  source_message_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS share_links_created_at
ON share_links(created_at);

CREATE TABLE IF NOT EXISTS share_link_sessions (
  user_id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  rejected_media_group_id TEXT
);
