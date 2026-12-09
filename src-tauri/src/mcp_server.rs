use serde::Serialize;
use serde_json::Value;
#[cfg(desktop)]
use serde_json::json;
#[cfg(desktop)]
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
#[cfg(desktop)]
use tauri::Manager;

#[cfg(desktop)]
use std::io::{Read, Write};
#[cfg(desktop)]
use std::net::{TcpListener, TcpStream};
#[cfg(desktop)]
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
#[cfg(desktop)]
use std::sync::mpsc;
#[cfg(desktop)]
use std::time::Duration;
#[cfg(desktop)]
use tauri::Emitter;

pub const DEFAULT_MCP_PORT: u16 = 3847;
#[cfg(desktop)]
const MAX_CONCURRENT_CONNECTIONS: usize = 16;

#[cfg(desktop)]
struct McpToolReply {
    result: Value,
    is_error: bool,
}

#[cfg(desktop)]
type PendingMap = Arc<Mutex<HashMap<String, mpsc::Sender<McpToolReply>>>>;

#[derive(Default)]
pub struct McpServerState {
    inner: Mutex<McpInner>,
    shared_token: Arc<Mutex<String>>,
    #[cfg(desktop)]
    pending: PendingMap,
}

#[derive(Default)]
struct McpInner {
    running: bool,
    port: u16,
    #[cfg(desktop)]
    shutdown: Option<Arc<AtomicBool>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpStatus {
    pub running: bool,
    pub port: u16,
    pub url: String,
    pub token: String,
}

#[cfg(desktop)]
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct McpToolCallEvent {
    request_id: String,
    name: String,
    arguments: Value,
}

fn build_status(running: bool, port: u16, token: String) -> McpStatus {
    let effective_port = if port == 0 { DEFAULT_MCP_PORT } else { port };
    McpStatus {
        running,
        port: effective_port,
        url: format!("http://127.0.0.1:{}/mcp", effective_port),
        token,
    }
}

#[cfg(desktop)]
fn generate_random_hex_token() -> String {
    let mut bytes = [0u8; 16];
    let mut filled = false;
    #[cfg(unix)]
    {
        if let Ok(mut f) = std::fs::File::open("/dev/urandom") {
            if f.read_exact(&mut bytes).is_ok() {
                filled = true;
            }
        }
    }
    if !filled {
        use std::collections::hash_map::RandomState;
        use std::hash::{BuildHasher, Hasher};
        use std::time::{SystemTime, UNIX_EPOCH};

        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let mut h1 = RandomState::new().build_hasher();
        h1.write_u128(nanos);
        h1.write_u32(std::process::id());
        let p1 = h1.finish().to_le_bytes();

        let mut h2 = RandomState::new().build_hasher();
        h2.write_u64(h1.finish());
        h2.write_u128(nanos.wrapping_add(1));
        let p2 = h2.finish().to_le_bytes();

        bytes[..8].copy_from_slice(&p1);
        bytes[8..].copy_from_slice(&p2);
    }
    let mut hex = String::with_capacity(32);
    for b in bytes {
        hex.push_str(&format!("{:02x}", b));
    }
    hex
}

#[cfg(desktop)]
fn save_mcp_token(app: &tauri::AppHandle, token: &str) {
    let Ok(data_dir) = app.path().app_data_dir() else {
        return;
    };
    let token_path = data_dir.join("mcp-token");
    if std::fs::create_dir_all(&data_dir).is_ok() && std::fs::write(&token_path, token).is_ok() {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&token_path, std::fs::Permissions::from_mode(0o600));
        }
    }
}

#[cfg(desktop)]
fn load_or_create_mcp_token(app: &tauri::AppHandle) -> String {
    if let Ok(data_dir) = app.path().app_data_dir() {
        let token_path = data_dir.join("mcp-token");
        if let Ok(existing) = std::fs::read_to_string(&token_path) {
            let trimmed = existing.trim();
            if trimmed.len() >= 32 && trimmed.chars().all(|c| c.is_ascii_alphanumeric()) {
                return trimmed.to_string();
            }
        }
    }

    let token = generate_random_hex_token();
    save_mcp_token(app, &token);
    token
}

#[cfg(desktop)]
fn ensure_mcp_token(app: &tauri::AppHandle, state: &tauri::State<'_, McpServerState>) -> String {
    {
        let tok = state.shared_token.lock().unwrap_or_else(|e| e.into_inner());
        if !tok.is_empty() {
            return tok.clone();
        }
    }
    let loaded = load_or_create_mcp_token(app);
    let mut tok = state.shared_token.lock().unwrap_or_else(|e| e.into_inner());
    if tok.is_empty() {
        *tok = loaded;
    }
    tok.clone()
}

#[tauri::command]
pub fn mcp_status(
    #[allow(unused_variables)] app: tauri::AppHandle,
    state: tauri::State<'_, McpServerState>,
) -> McpStatus {
    #[cfg(desktop)]
    let token = ensure_mcp_token(&app, &state);
    #[cfg(not(desktop))]
    let token = String::new();

    let inner = state.inner.lock().unwrap_or_else(|e| e.into_inner());
    build_status(inner.running, inner.port, token)
}

#[tauri::command]
pub fn mcp_regenerate_token(
    #[allow(unused_variables)] app: tauri::AppHandle,
    state: tauri::State<'_, McpServerState>,
) -> Result<McpStatus, String> {
    #[cfg(not(desktop))]
    {
        let _ = state;
        return Err("El servidor MCP local solo está disponible en Desktop.".to_string());
    }

    #[cfg(desktop)]
    {
        let new_token = generate_random_hex_token();
        save_mcp_token(&app, &new_token);
        {
            let mut tok = state.shared_token.lock().unwrap_or_else(|e| e.into_inner());
            *tok = new_token.clone();
        }
        let inner = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        Ok(build_status(inner.running, inner.port, new_token))
    }
}

#[tauri::command]
pub fn mcp_start(
    port: Option<u16>,
    #[allow(unused_variables)] app: tauri::AppHandle,
    state: tauri::State<'_, McpServerState>,
) -> Result<McpStatus, String> {
    #[cfg(not(desktop))]
    {
        let _ = (port, state);
        return Err("El servidor MCP local solo está disponible en Desktop.".to_string());
    }

    #[cfg(desktop)]
    {
        let target_port = port.filter(|p| *p > 0).unwrap_or(DEFAULT_MCP_PORT);
        let token = ensure_mcp_token(&app, &state);
        let mut inner = state.inner.lock().unwrap_or_else(|e| e.into_inner());

        if inner.running && inner.port == target_port {
            return Ok(build_status(true, target_port, token));
        }

        if let Some(flag) = inner.shutdown.take() {
            flag.store(true, Ordering::SeqCst);
        }
        inner.running = false;
        drop(inner);

        if target_port != 0 {
            std::thread::sleep(Duration::from_millis(60));
        }

        let listener = TcpListener::bind(("127.0.0.1", target_port))
            .map_err(|e| format!("No se pudo iniciar MCP en 127.0.0.1:{}: {}", target_port, e))?;
        listener
            .set_nonblocking(true)
            .map_err(|e| format!("Error configurando socket MCP: {}", e))?;

        let actual_port = listener.local_addr().map(|a| a.port()).unwrap_or(target_port);
        let shutdown = Arc::new(AtomicBool::new(false));
        let shutdown_thread = Arc::clone(&shutdown);
        let pending_thread = Arc::clone(&state.pending);
        let req_seq = Arc::new(std::sync::atomic::AtomicU64::new(1));
        let active_conns = Arc::new(AtomicUsize::new(0));
        let token_ref = Arc::clone(&state.shared_token);

        {
            let mut inner = state.inner.lock().unwrap_or_else(|e| e.into_inner());
            inner.running = true;
            inner.port = actual_port;
            inner.shutdown = Some(shutdown);
        }

        std::thread::spawn(move || {
            while !shutdown_thread.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((mut stream, _addr)) => {
                        let prev = active_conns.fetch_add(1, Ordering::SeqCst);
                        if prev >= MAX_CONCURRENT_CONNECTIONS {
                            active_conns.fetch_sub(1, Ordering::SeqCst);
                            write_http_response(
                                &mut stream,
                                "503 Service Unavailable",
                                &[("Content-Type", "application/json")],
                                Some(r#"{"error":"Too many concurrent MCP connections"}"#),
                            );
                            continue;
                        }
                        let app_clone = app.clone();
                        let pending_clone = Arc::clone(&pending_thread);
                        let id_num = req_seq.fetch_add(1, Ordering::Relaxed);
                        let conns_clone = Arc::clone(&active_conns);
                        let expected_token = token_ref.lock().unwrap_or_else(|e| e.into_inner()).clone();
                        std::thread::spawn(move || {
                            struct ConnGuard(Arc<AtomicUsize>);
                            impl Drop for ConnGuard {
                                fn drop(&mut self) {
                                    self.0.fetch_sub(1, Ordering::SeqCst);
                                }
                            }
                            let _guard = ConnGuard(conns_clone);
                            handle_connection(
                                stream,
                                app_clone,
                                pending_clone,
                                id_num,
                                actual_port,
                                &expected_token,
                            );
                        });
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(40));
                    }
                    Err(_) => {
                        std::thread::sleep(Duration::from_millis(80));
                    }
                }
            }
        });

        Ok(build_status(true, actual_port, token))
    }
}

#[tauri::command]
pub fn mcp_stop(state: tauri::State<'_, McpServerState>) -> Result<McpStatus, String> {
    let token = state.shared_token.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let mut inner = state.inner.lock().unwrap_or_else(|e| e.into_inner());
    #[cfg(desktop)]
    if let Some(flag) = inner.shutdown.take() {
        flag.store(true, Ordering::SeqCst);
    }
    inner.running = false;
    Ok(build_status(false, inner.port, token))
}

#[tauri::command]
pub fn mcp_tool_response(
    request_id: String,
    result: Value,
    is_error: bool,
    state: tauri::State<'_, McpServerState>,
) -> Result<(), String> {
    #[cfg(not(desktop))]
    {
        let _ = (request_id, result, is_error, state);
        return Ok(());
    }

    #[cfg(desktop)]
    {
        let tx = {
            let mut pending = state.pending.lock().unwrap_or_else(|e| e.into_inner());
            pending.remove(&request_id)
        };
        if let Some(sender) = tx {
            let _ = sender.send(McpToolReply { result, is_error });
        }
        Ok(())
    }
}

#[cfg(desktop)]
fn write_http_response(
    stream: &mut TcpStream,
    status: &str,
    extra_headers: &[(&str, &str)],
    body: Option<&str>,
) {
    let payload = body.unwrap_or("");
    let mut resp = format!(
        "HTTP/1.1 {}\r\nContent-Length: {}\r\nConnection: close\r\n",
        status,
        payload.len()
    );
    for (k, v) in extra_headers {
        resp.push_str(&format!("{}: {}\r\n", k, v));
    }
    resp.push_str("\r\n");
    let _ = stream.write_all(resp.as_bytes());
    if !payload.is_empty() {
        let _ = stream.write_all(payload.as_bytes());
    }
    let _ = stream.flush();
}

#[cfg(any(desktop, test))]
fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

#[cfg(any(desktop, test))]
fn validate_mcp_headers(
    host: Option<&str>,
    origin: Option<&str>,
    authorization: Option<&str>,
    port: u16,
    expected_token: &str,
) -> Result<(), (&'static str, &'static str)> {
    let host_val = host.map(str::trim).unwrap_or("");
    let valid_host = host_val.eq_ignore_ascii_case(&format!("127.0.0.1:{}", port))
        || host_val.eq_ignore_ascii_case(&format!("localhost:{}", port))
        || host_val.eq_ignore_ascii_case(&format!("[::1]:{}", port));
    if !valid_host {
        return Err(("403 Forbidden", "Invalid Host header"));
    }

    if let Some(raw_origin) = origin {
        let origin_val = raw_origin.trim();
        if !origin_val.is_empty() {
            let valid_origin = origin_val.eq_ignore_ascii_case(&format!("http://127.0.0.1:{}", port))
                || origin_val.eq_ignore_ascii_case(&format!("http://localhost:{}", port));
            if !valid_origin {
                return Err(("403 Forbidden", "Cross-origin requests are not allowed"));
            }
        }
    }

    if !expected_token.is_empty() {
        let auth_val = authorization.map(str::trim).unwrap_or("");
        let mut parts = auth_val.splitn(2, char::is_whitespace);
        let scheme = parts.next().unwrap_or("");
        let provided = parts.next().map(str::trim).unwrap_or("");
        if !scheme.eq_ignore_ascii_case("bearer")
            || !constant_time_eq(provided.as_bytes(), expected_token.as_bytes())
        {
            return Err(("401 Unauthorized", "Missing or invalid Bearer token"));
        }
    }

    Ok(())
}

#[cfg(desktop)]
const MAX_MCP_BODY_BYTES: usize = 4 * 1024 * 1024;

#[cfg(any(desktop, test))]
fn decode_chunked_body(raw: &[u8], max_bytes: usize) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut pos = 0usize;

    loop {
        let rel_crlf = raw[pos..].windows(2).position(|w| w == b"\r\n")?;
        let size_line = std::str::from_utf8(&raw[pos..pos + rel_crlf]).ok()?;
        let hex_part = size_line.split(';').next()?.trim();
        if hex_part.is_empty() {
            return None;
        }
        let chunk_size = usize::from_str_radix(hex_part, 16).ok()?;
        pos += rel_crlf + 2;

        if chunk_size == 0 {
            if raw[pos..].starts_with(b"\r\n") {
                return Some(out);
            }
            // Optional trailing headers ending in \r\n\r\n
            if raw[pos..].windows(4).any(|w| w == b"\r\n\r\n") {
                return Some(out);
            }
            return None;
        }

        if out.len().checked_add(chunk_size)? > max_bytes {
            return None;
        }
        let chunk_end = pos.checked_add(chunk_size)?;
        if chunk_end.checked_add(2)? > raw.len() {
            return None;
        }
        if &raw[chunk_end..chunk_end + 2] != b"\r\n" {
            return None;
        }
        out.extend_from_slice(&raw[pos..chunk_end]);
        pos = chunk_end + 2;
    }
}

#[cfg(desktop)]
struct ParsedHttpRequest {
    method: String,
    path: String,
    host: Option<String>,
    origin: Option<String>,
    authorization: Option<String>,
    body: Vec<u8>,
}

#[cfg(desktop)]
fn read_http_request(stream: &mut TcpStream) -> Option<ParsedHttpRequest> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut buf = Vec::with_capacity(4096);
    let mut tmp = [0u8; 2048];
    let header_end;

    loop {
        match stream.read(&mut tmp) {
            Ok(0) => return None,
            Ok(n) => {
                buf.extend_from_slice(&tmp[..n]);
                if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                    header_end = pos;
                    break;
                }
                if buf.len() > 64 * 1024 {
                    return None;
                }
            }
            Err(_) => return None,
        }
    }

    let header_str = String::from_utf8_lossy(&buf[..header_end]);
    let mut lines = header_str.lines();
    let request_line = lines.next()?.trim();
    let mut parts = request_line.split_whitespace();
    let method = parts.next()?.to_uppercase();
    let path = parts.next()?.split('?').next().unwrap_or("/").to_string();

    let mut content_length: usize = 0;
    let mut is_chunked = false;
    let mut host: Option<String> = None;
    let mut origin: Option<String> = None;
    let mut authorization: Option<String> = None;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim();
            let val = v.trim();
            if key.eq_ignore_ascii_case("content-length") {
                content_length = val.parse::<usize>().unwrap_or(0);
            } else if key.eq_ignore_ascii_case("transfer-encoding")
                && val.to_ascii_lowercase().contains("chunked")
            {
                is_chunked = true;
            } else if key.eq_ignore_ascii_case("host") {
                host = Some(val.to_string());
            } else if key.eq_ignore_ascii_case("origin") {
                origin = Some(val.to_string());
            } else if key.eq_ignore_ascii_case("authorization") {
                authorization = Some(val.to_string());
            }
        }
    }

    let body_start = header_end + 4;
    let mut body = buf[body_start..].to_vec();

    if is_chunked {
        loop {
            if body.len() > MAX_MCP_BODY_BYTES + 64 * 1024 {
                return None;
            }
            if let Some(decoded) = decode_chunked_body(&body, MAX_MCP_BODY_BYTES) {
                return Some(ParsedHttpRequest {
                    method,
                    path,
                    host,
                    origin,
                    authorization,
                    body: decoded,
                });
            }
            match stream.read(&mut tmp) {
                Ok(0) => return None,
                Ok(n) => body.extend_from_slice(&tmp[..n]),
                Err(_) => return None,
            }
        }
    }

    if content_length > MAX_MCP_BODY_BYTES {
        return None;
    }

    while body.len() < content_length {
        match stream.read(&mut tmp) {
            Ok(0) => break,
            Ok(n) => body.extend_from_slice(&tmp[..n]),
            Err(_) => break,
        }
        if body.len() > MAX_MCP_BODY_BYTES {
            return None;
        }
    }
    body.truncate(content_length);

    Some(ParsedHttpRequest {
        method,
        path,
        host,
        origin,
        authorization,
        body,
    })
}

#[cfg(desktop)]
const MCP_SERVER_INSTRUCTIONS: &str = "\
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

#[cfg(desktop)]
fn mcp_tools_schema() -> Value {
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

#[cfg(desktop)]
fn handle_connection(
    mut stream: TcpStream,
    app: tauri::AppHandle,
    pending: PendingMap,
    seq: u64,
    port: u16,
    expected_token: &str,
) {
    let Some(req_http) = read_http_request(&mut stream) else {
        return;
    };

    if let Err((status, msg)) = validate_mcp_headers(
        req_http.host.as_deref(),
        req_http.origin.as_deref(),
        req_http.authorization.as_deref(),
        port,
        expected_token,
    ) {
        let err = json!({ "error": msg });
        write_http_response(
            &mut stream,
            status,
            &[("Content-Type", "application/json")],
            Some(&err.to_string()),
        );
        return;
    }

    let method = req_http.method;
    let path = req_http.path;
    let body = req_http.body;

    if method == "OPTIONS" {
        write_http_response(&mut stream, "204 No Content", &[("Allow", "POST, OPTIONS")], None);
        return;
    }

    if path != "/mcp" && path != "/" {
        write_http_response(
            &mut stream,
            "404 Not Found",
            &[("Content-Type", "application/json")],
            Some(r#"{"error":"Use /mcp endpoint"}"#),
        );
        return;
    }

    if method == "GET" {
        write_http_response(
            &mut stream,
            "405 Method Not Allowed",
            &[("Allow", "POST, OPTIONS")],
            None,
        );
        return;
    }

    if method != "POST" {
        write_http_response(&mut stream, "405 Method Not Allowed", &[("Allow", "POST, OPTIONS")], None);
        return;
    }

    let req: Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            let err = json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32700, "message": format!("Parse error: {}", e) }
            });
            write_http_response(
                &mut stream,
                "400 Bad Request",
                &[("Content-Type", "application/json")],
                Some(&err.to_string()),
            );
            return;
        }
    };

    let id = req.get("id").cloned();
    let rpc_method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");

    // Notifications (no id) -> 202 Accepted
    if id.is_none() || id == Some(Value::Null) {
        write_http_response(&mut stream, "202 Accepted", &[], None);
        return;
    }
    let id = id.unwrap();

    let response = match rpc_method {
        "initialize" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "protocolVersion": "2025-03-26",
                "capabilities": {
                    "tools": { "listChanged": false }
                },
                "serverInfo": {
                    "name": "weektodo",
                    "version": "3.0.0"
                },
                "instructions": MCP_SERVER_INSTRUCTIONS
            }
        }),
        "ping" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {}
        }),
        "tools/list" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "tools": mcp_tools_schema()
            }
        }),
        "tools/call" => {
            let params = req.get("params").cloned().unwrap_or_else(|| json!({}));
            let tool_name = params
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let arguments = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            let request_id = format!("mcp-{}", seq);

            let (tx, rx) = mpsc::channel::<McpToolReply>();
            {
                let mut map = pending.lock().unwrap_or_else(|e| e.into_inner());
                map.insert(request_id.clone(), tx);
            }

            let emit_res = app.emit(
                "mcp-tool-call",
                McpToolCallEvent {
                    request_id: request_id.clone(),
                    name: tool_name.clone(),
                    arguments,
                },
            );

            if let Err(e) = emit_res {
                let mut map = pending.lock().unwrap_or_else(|e| e.into_inner());
                map.remove(&request_id);
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "content": [{ "type": "text", "text": format!("Failed to dispatch tool '{}': {}", tool_name, e) }],
                        "isError": true
                    }
                })
            } else {
                match rx.recv_timeout(Duration::from_secs(30)) {
                    Ok(reply) => {
                        let text = if let Some(s) = reply.result.as_str() {
                            s.to_string()
                        } else {
                            serde_json::to_string_pretty(&reply.result)
                                .unwrap_or_else(|_| reply.result.to_string())
                        };
                        json!({
                            "jsonrpc": "2.0",
                            "id": id,
                            "result": {
                                "content": [{ "type": "text", "text": text }],
                                "isError": reply.is_error
                            }
                        })
                    }
                    Err(_) => {
                        let mut map = pending.lock().unwrap_or_else(|e| e.into_inner());
                        map.remove(&request_id);
                        json!({
                            "jsonrpc": "2.0",
                            "id": id,
                            "result": {
                                "content": [{ "type": "text", "text": format!("Timeout waiting for WeekToDo frontend to execute tool '{}'", tool_name) }],
                                "isError": true
                            }
                        })
                    }
                }
            }
        }
        _ => json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": {
                "code": -32601,
                "message": format!("Method not found: {}", rpc_method)
            }
        }),
    };

    write_http_response(
        &mut stream,
        "200 OK",
        &[("Content-Type", "application/json")],
        Some(&response.to_string()),
    );
}

#[cfg(test)]
mod tests {
    use super::{decode_chunked_body, validate_mcp_headers};

    #[test]
    fn decodes_single_and_multi_chunk_with_extensions() {
        let single = b"5\r\nhello\r\n0\r\n\r\n";
        assert_eq!(decode_chunked_body(single, 1024), Some(b"hello".to_vec()));

        let multi = b"5;ext=1\r\nhello\r\n6\r\n world\r\n0\r\n\r\n";
        assert_eq!(decode_chunked_body(multi, 1024), Some(b"hello world".to_vec()));
    }

    #[test]
    fn rejects_oversized_or_incomplete_chunks() {
        let oversized = b"6\r\n123456\r\n0\r\n\r\n";
        assert_eq!(decode_chunked_body(oversized, 5), None);

        let incomplete = b"5\r\nhel";
        assert_eq!(decode_chunked_body(incomplete, 1024), None);
    }

    #[test]
    fn validates_host_origin_and_bearer_token() {
        let token = "0123456789abcdef0123456789abcdef";
        assert!(validate_mcp_headers(
            Some("127.0.0.1:3847"),
            None,
            Some("Bearer 0123456789abcdef0123456789abcdef"),
            3847,
            token
        )
        .is_ok());

        // DNS rebinding Host rejected
        assert!(validate_mcp_headers(
            Some("evil.example:3847"),
            None,
            Some("Bearer 0123456789abcdef0123456789abcdef"),
            3847,
            token
        )
        .is_err());

        // Foreign Origin rejected
        assert!(validate_mcp_headers(
            Some("localhost:3847"),
            Some("https://evil.example"),
            Some("Bearer 0123456789abcdef0123456789abcdef"),
            3847,
            token
        )
        .is_err());

        // Missing or wrong Bearer token rejected
        assert!(validate_mcp_headers(Some("127.0.0.1:3847"), None, None, 3847, token).is_err());
        assert!(validate_mcp_headers(
            Some("127.0.0.1:3847"),
            None,
            Some("Bearer wrong"),
            3847,
            token
        )
        .is_err());
    }
}
