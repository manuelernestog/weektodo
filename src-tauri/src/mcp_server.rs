#[cfg(any(desktop, test))]
mod http;
#[cfg(desktop)]
mod schema;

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
use std::io::Read;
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

#[cfg(desktop)]
use http::{read_http_request, validate_mcp_headers, write_http_response};
#[cfg(desktop)]
use schema::{mcp_tools_schema, MCP_SERVER_INSTRUCTIONS};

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
