-- Folder-backed channels are bound to this installation, not portable backup data.
CREATE TABLE IF NOT EXISTS local_channels (
  channel_id TEXT PRIMARY KEY REFERENCES channels(channel_id) ON DELETE CASCADE,
  folder_path TEXT NOT NULL UNIQUE,
  last_scanned_at TEXT
);
CREATE TABLE IF NOT EXISTS local_videos (
  video_id TEXT PRIMARY KEY REFERENCES videos(video_id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES local_channels(channel_id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  modified_at_ms INTEGER NOT NULL,
  UNIQUE(channel_id, file_name)
);
CREATE INDEX IF NOT EXISTS idx_local_videos_channel ON local_videos(channel_id);
