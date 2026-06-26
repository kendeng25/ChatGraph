ALTER TABLE segment_links ADD COLUMN fork_from_message_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_segment_links_fork_message
  ON segment_links(fork_from_message_id);
