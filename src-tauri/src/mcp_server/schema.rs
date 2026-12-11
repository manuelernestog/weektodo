use serde_json::{json, Value};

pub(super) const MCP_SERVER_INSTRUCTIONS: &str = "\
WeekToDo is a personal weekly planner and task board. Follow these agenda management rules whenever managing the user's calendar or tasks:
1. Inspect first: Before scheduling, moving, or reorganizing tasks, call get_schedule_availability (for target dates) and get_ai_memory (for durable user facts, preferences, and scheduling rules).
2. Respect tiers (minimum disruption):
   - Events (kind=\"event\"): immovable unless the user explicitly asks to move, edit, or delete events. Never move an event to resolve a conflict, and never assign clock times to all-day events (startMinute: null) when organizing untimed tasks.
   - Existing timed tasks (kind=\"task\" with startMinute != null): keep untouched by default. Never silently move, squeeze, or shorten already-scheduled blocks on a target day to force new items in unless the user explicitly asks to reorganize or tighten them.
3. Ask and suggest BEFORE calling mutating tools whenever:
   - A requested exact time overlaps an existing event or timed task: explain what is already there and suggest 1-2 open alternatives from freeSlots instead of forcing an overlap or moving existing blocks.
   - A request contradicts a rule in get_ai_memory, falls on an inactive planning day, or is earlier than currentTime today: note the constraint and ask whether to make a one-off exception or pick another slot.
   - Requested tasks do not fit into freeSlots without overlapping or rearranging existing timed blocks: explain what fits vs. what does not and offer concrete options before mutating.
   - Target names are ambiguous, a recurring item edit/delete does not clarify scope (\"single\" vs \"future\" vs \"all\"), or before deleting a non-empty list.
   - Once the user confirms an exception, overlap, scope, or reorganization, execute it without asking again.
4. Scheduling discipline:
   - Place timed blocks strictly inside freeSlots and leave at least planningConfig.bufferMinutes between multiple blocks placed inside the same slot.
   - Cross-check freeSlots against User Memory rules and preferences (the calendar is the source of truth for scheduled items; Memory provides user constraints and preferences).
   - Watch planningConfig.maxDailyHours including new blocks you schedule.
   - Never save one-off tasks or fixed recurring calendar events in update_ai_memory (fixed recurring items belong in the calendar via create_task with rrule).";

pub(super) fn mcp_tools_schema() -> Value {
    json!([
        {
            "name": "get_planner_overview",
            "description": "Get today's date, overdue count, spaces, an index of all task lists (with pending/completed counts), and scheduled tasks for the current week (defaults to today's week, independent of the active UI view; use get_list_tasks or get_overdue_tasks to inspect list items or overdue tasks).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "anchorDate": { "type": "string", "description": "Optional YYYY-MM-DD date to inspect that week (defaults to today)." },
                    "startDate": { "type": "string", "description": "Optional YYYY-MM-DD start date to inspect a custom range instead of a week." },
                    "endDate": { "type": "string", "description": "Optional YYYY-MM-DD end date (defaults to startDate when startDate is given)." }
                }
            }
        },
        {
            "name": "get_list_tasks",
            "description": "Get tasks and subtasks inside custom lists (filtered by listId, listTitle, spaceId, spaceTitle, or all lists if omitted).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "listId": { "type": "string", "description": "Optional list UUID." },
                    "listTitle": { "type": "string", "description": "Optional list title." },
                    "spaceId": { "type": "string", "description": "Optional space UUID." },
                    "spaceTitle": { "type": "string", "description": "Optional space title." },
                    "includeCompleted": { "type": "boolean", "description": "Include already completed tasks (default false)." }
                }
            }
        },
        {
            "name": "get_overdue_tasks",
            "description": "Get all pending overdue tasks scheduled before today.",
            "inputSchema": {
                "type": "object",
                "properties": {}
            }
        },
        {
            "name": "get_tasks_in_range",
            "description": "Get scheduled tasks (including recurring occurrences and subtasks) for any specific day or date range YYYY-MM-DD, independent of the active UI view.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "startDate": { "type": "string", "description": "Start date YYYY-MM-DD (inclusive)." },
                    "endDate": { "type": "string", "description": "Optional end date YYYY-MM-DD (inclusive; defaults to startDate for a single day)." },
                    "includeOverdue": { "type": "boolean", "description": "Optional: include pending overdue tasks scheduled before today." }
                },
                "required": ["startDate"]
            }
        },
        {
            "name": "search_tasks",
            "description": "Search tasks and lists in WeekToDo by text query.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Search query text." },
                    "limit": { "type": "number", "description": "Optional max results (default 30)." }
                },
                "required": ["query"]
            }
        },
        {
            "name": "create_task",
            "description": "Create a new task or calendar event in a specific day (with optional time block, linked list/space, or recurrence) OR a task in a custom list (by listId or listTitle). Check get_schedule_availability and get_ai_memory before scheduling timed blocks, and ask the user with alternatives before creating an overlapping block or breaking a user rule.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "kind": { "type": "string", "enum": ["task", "event"], "description": "Optional item kind: 'task' (default) or 'event'. Events have no completion checkbox, no subtasks, and must use scheduledDate (never listId/listTitle)." },
                    "title": { "type": "string", "description": "Task or event title." },
                    "scheduledDate": { "type": "string", "description": "YYYY-MM-DD day container (mutually exclusive with listId/listTitle)." },
                    "startMinute": { "type": "number", "description": "Start minute 0..1439 (e.g. 540 for 09:00) to schedule a time block." },
                    "durationMinutes": { "type": "number", "description": "Duration in minutes (> 0, default 60 when startMinute is provided)." },
                    "reminderMinute": { "type": ["number", "null"], "description": "Optional reminder minute of day 0..1439 (only for scheduled tasks)." },
                    "reminderOffsetMinutes": { "type": ["number", "null"], "description": "Optional reminder offset in minutes before startMinute (e.g. 15)." },
                    "listId": { "type": "string", "description": "Target list UUID (mutually exclusive with scheduledDate)." },
                    "listTitle": { "type": "string", "description": "Target list title (resolved automatically if listId is omitted)." },
                    "linkedListId": { "type": "string", "description": "Optional linked list UUID for a scheduled focus block (mutually exclusive with linkedSpace* and listId)." },
                    "linkedListTitle": { "type": "string", "description": "Optional linked list title for a scheduled focus block." },
                    "linkedSpaceId": { "type": "string", "description": "Optional linked space UUID for a scheduled focus block (mutually exclusive with linkedList* and listId)." },
                    "linkedSpaceTitle": { "type": "string", "description": "Optional linked space title for a scheduled focus block." },
                    "notes": { "type": "string" },
                    "color": { "type": "string" },
                    "subtasks": { "type": "array", "items": { "type": "string" } },
                    "rrule": { "type": "string", "description": "Optional RRULE (e.g. FREQ=DAILY, FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR)." },
                    "recurrenceEndDate": { "type": "string", "description": "Optional YYYY-MM-DD recurrence end date." }
                },
                "required": ["title"]
            }
        },
        {
            "name": "update_task",
            "description": "Update an existing task's title, notes, time block, reminder, linked list/space, color, or recurrence rule. Confirm scope ('single' | 'future' | 'all') with the user if unclear on a recurring item, and avoid moving existing timed blocks or events without explicit user permission.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "taskId": { "type": "string" },
                    "title": { "type": "string" },
                    "notes": { "type": ["string", "null"] },
                    "startMinute": { "type": ["number", "null"] },
                    "durationMinutes": { "type": ["number", "null"] },
                    "reminderMinute": { "type": ["number", "null"], "description": "Reminder minute of day 0..1439, or null to clear." },
                    "reminderOffsetMinutes": { "type": ["number", "null"], "description": "Minutes before startMinute, or null to clear." },
                    "color": { "type": ["string", "null"] },
                    "linkedListId": { "type": ["string", "null"] },
                    "linkedListTitle": { "type": ["string", "null"] },
                    "linkedSpaceId": { "type": ["string", "null"] },
                    "linkedSpaceTitle": { "type": ["string", "null"] },
                    "rrule": { "type": ["string", "null"] },
                    "recurrenceEndDate": { "type": ["string", "null"] },
                    "scope": { "type": "string", "enum": ["single", "future", "all"], "description": "Optional scope when updating a recurring task." }
                },
                "required": ["taskId"]
            }
        },
        {
            "name": "complete_task",
            "description": "Mark a task or subtask as completed or pending (not valid for events).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "taskId": { "type": "string" },
                    "completed": { "type": "boolean" }
                },
                "required": ["taskId", "completed"]
            }
        },
        {
            "name": "move_task",
            "description": "Move a root task or event to another day (scheduledDate + optional startMinute/durationMinutes), OR move a task to a list (listId/listTitle). Leave kind='event' and existing timed blocks on the target day untouched unless explicitly asked; check get_schedule_availability first and ask the user if tasks do not fit.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "taskId": { "type": "string" },
                    "scheduledDate": { "type": "string" },
                    "startMinute": { "type": ["number", "null"] },
                    "durationMinutes": { "type": ["number", "null"] },
                    "listId": { "type": "string" },
                    "listTitle": { "type": "string" }
                },
                "required": ["taskId"]
            }
        },
        {
            "name": "delete_task",
            "description": "Soft-delete a task or subtask by its id (with optional recurrence scope). Confirm scope ('single' | 'future' | 'all') with the user if unclear on a recurring item.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "taskId": { "type": "string" },
                    "scope": { "type": "string", "enum": ["single", "future", "all"], "description": "Optional scope when deleting a recurring occurrence." }
                },
                "required": ["taskId"]
            }
        },
        {
            "name": "create_space",
            "description": "Create a new space in WeekToDo.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string" }
                },
                "required": ["title"]
            }
        },
        {
            "name": "create_list",
            "description": "Create a new board list in WeekToDo.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string" },
                    "spaceId": { "type": ["string", "null"] },
                    "spaceTitle": { "type": ["string", "null"] }
                },
                "required": ["title"]
            }
        },
        {
            "name": "update_list",
            "description": "Rename a list or move it to another space (use spaceId: null to move to Principal).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "listId": { "type": "string" },
                    "listTitle": { "type": "string" },
                    "title": { "type": "string" },
                    "spaceId": { "type": ["string", "null"] },
                    "spaceTitle": { "type": ["string", "null"] }
                }
            }
        },
        {
            "name": "delete_list",
            "description": "Soft-delete a board list by its id or title.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "listId": { "type": "string" },
                    "listTitle": { "type": "string" }
                }
            }
        },
        {
            "name": "create_subtask",
            "description": "Create a subtask inside a root task (max depth 1).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "parentTaskId": { "type": "string" },
                    "title": { "type": "string" }
                },
                "required": ["parentTaskId", "title"]
            }
        },
        {
            "name": "rollover_overdue",
            "description": "Move all overdue pending tasks from past dates to today.",
            "inputSchema": {
                "type": "object",
                "properties": {}
            }
        },
        {
            "name": "get_schedule_availability",
            "description": "Analyze schedule availability for any date range YYYY-MM-DD using the user planning window, buffer, and daily limit: returns freeSlots, busy/free minutes, untimed counts, and overlaps per day.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "startDate": { "type": "string", "description": "Start date YYYY-MM-DD (inclusive)." },
                    "endDate": { "type": "string", "description": "Optional end date YYYY-MM-DD (defaults to startDate)." },
                    "minSlotMinutes": { "type": "number", "description": "Optional minimum free slot length in minutes (default 15)." },
                    "respectCurrentTime": { "type": "boolean", "description": "If true (default), exclude past hours when startDate includes today." }
                },
                "required": ["startDate"]
            }
        },
        {
            "name": "get_ai_memory",
            "description": "Read the user's editable AI planning memory (Markdown facts, preferences, and rules) and planning behavior configuration. Consult alongside get_schedule_availability before making scheduling decisions.",
            "inputSchema": {
                "type": "object",
                "properties": {}
            }
        },
        {
            "name": "update_ai_memory",
            "description": "Update the user's AI planning memory (Markdown) either by replacing the full Markdown text or applying structured bullet updates.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "memoryMarkdown": { "type": "string", "description": "Optional full Markdown text to replace the memory document." },
                    "updates": {
                        "type": "array",
                        "description": "Optional list of bullet operations (add, replace, remove).",
                        "items": {
                            "type": "object",
                            "properties": {
                                "op": { "type": "string", "enum": ["add", "replace", "remove"] },
                                "section": { "type": "string", "enum": ["facts", "preferences", "rules"] },
                                "text": { "type": "string" },
                                "match": { "type": "string" }
                            },
                            "required": ["op"]
                        }
                    }
                }
            }
        }
    ])
}
