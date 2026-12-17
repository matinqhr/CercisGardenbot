-- Shareable music delivery using Telegram file_id; no audio bytes are stored by Cercis.
CREATE TABLE IF NOT EXISTS music_share_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  share_code TEXT NOT NULL UNIQUE,
  media_type TEXT NOT NULL CHECK(media_type IN ('audio','document')),
  file_id TEXT NOT NULL,
  caption TEXT NOT NULL,
  caption_entities TEXT NOT NULL DEFAULT '[]',
  audio_title TEXT,
  audio_performer TEXT,
  file_name TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS music_share_links_created_at
ON music_share_links(created_at);
