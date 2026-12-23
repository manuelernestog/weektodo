PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS spaces (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    color TEXT,
    icon TEXT,
    sort_order REAL NOT NULL DEFAULT 0,
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
);

CREATE TABLE IF NOT EXISTS lists (
    id TEXT PRIMARY KEY NOT NULL,
    space_id TEXT REFERENCES spaces(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT,
    color TEXT,
    icon TEXT,
    due_date TEXT,
    sort_order REAL NOT NULL DEFAULT 0,
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
);

CREATE TABLE IF NOT EXISTS recurrence_rules (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    notes TEXT,
    rrule TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT,
    start_minute INTEGER CHECK (start_minute IS NULL OR (start_minute >= 0 AND start_minute <= 1439)),
    duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes > 0),
    color TEXT,
    reminder_offset_minutes INTEGER,
    linked_list_id TEXT REFERENCES lists(id) ON DELETE SET NULL,
    linked_space_id TEXT REFERENCES spaces(id) ON DELETE SET NULL,
    subtask_templates_json TEXT,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    CHECK (linked_list_id IS NULL OR linked_space_id IS NULL),
    CHECK (start_minute IS NULL OR duration_minutes IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY NOT NULL,
    parent_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    notes TEXT,
    completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
    completed_at INTEGER,
    scheduled_date TEXT,
    start_minute INTEGER CHECK (start_minute IS NULL OR (start_minute >= 0 AND start_minute <= 1439)),
    duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes > 0),
    color TEXT,
    reminder_at INTEGER,
    list_id TEXT REFERENCES lists(id) ON DELETE CASCADE,
    linked_list_id TEXT REFERENCES lists(id) ON DELETE SET NULL,
    linked_space_id TEXT REFERENCES spaces(id) ON DELETE SET NULL,
    recurrence_id TEXT REFERENCES recurrence_rules(id) ON DELETE SET NULL,
    occurrence_date TEXT,
    is_skipped INTEGER NOT NULL DEFAULT 0 CHECK (is_skipped IN (0, 1)),
    sort_order REAL NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    -- Contenedor único para raíces (list_id XOR scheduled_date); subtareas heredan del padre (todo NULL)
    CHECK (
        (parent_id IS NULL AND ((list_id IS NULL) != (scheduled_date IS NULL)))
        OR
        (parent_id IS NOT NULL AND list_id IS NULL AND scheduled_date IS NULL AND start_minute IS NULL AND linked_list_id IS NULL AND linked_space_id IS NULL)
    ),
    -- Bloques vinculados son mutuamente excluyentes y solo aplican a raíces agendadas
    CHECK (linked_list_id IS NULL OR linked_space_id IS NULL),
    CHECK ((linked_list_id IS NULL AND linked_space_id IS NULL) OR (parent_id IS NULL AND scheduled_date IS NOT NULL)),
    -- Bloque horario solo aplica a raíces agendadas y requiere duración positiva
    CHECK (start_minute IS NULL OR (parent_id IS NULL AND scheduled_date IS NOT NULL AND duration_minutes IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS sync_oplog (
    op_id TEXT PRIMARY KEY NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('upsert', 'delete')),
    payload_json TEXT NOT NULL,
    hlc_timestamp TEXT NOT NULL,
    device_id TEXT NOT NULL,
    synced_at INTEGER
);

CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lists_space_id ON lists(space_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_scheduled_date ON tasks(scheduled_date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_list_id ON tasks(list_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_parent_id ON tasks(parent_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_sync_oplog_pending ON sync_oplog(synced_at) WHERE synced_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_recurrence_occurrence
    ON tasks(recurrence_id, occurrence_date)
    WHERE recurrence_id IS NOT NULL AND deleted_at IS NULL;
