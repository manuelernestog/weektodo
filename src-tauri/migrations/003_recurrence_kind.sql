ALTER TABLE recurrence_rules ADD COLUMN kind TEXT NOT NULL DEFAULT 'task' CHECK (kind IN ('task', 'event'));
