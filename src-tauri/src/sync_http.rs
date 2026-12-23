use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::redirect::Policy;
use reqwest::{Client, Method, StatusCode};
use serde::Serialize;
use std::collections::HashSet;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tauri_plugin_opener::OpenerExt;

const MAX_HTTP_RESPONSE_BYTES: usize = 50 * 1024 * 1024;

#[derive(Serialize)]
pub struct HttpResponsePayload {
    pub status: u16,
    pub body: Vec<u8>,
}

#[derive(Serialize)]
pub struct OAuthCallbackPayload {
    pub code: String,
    pub redirect_uri: String,
}

static WEBDAV_CLIENT: OnceLock<Result<Client, String>> = OnceLock::new();
static GENERAL_HTTP_CLIENT: OnceLock<Result<Client, String>> = OnceLock::new();

fn webdav_client() -> Result<&'static Client, String> {
    WEBDAV_CLIENT
        .get_or_init(|| {
            Client::builder()
                .connect_timeout(Duration::from_secs(15))
                .timeout(Duration::from_secs(30))
                .redirect(Policy::none())
                .build()
                .map_err(|e| format!("Error creando cliente HTTP: {}", e))
        })
        .as_ref()
        .map_err(Clone::clone)
}

fn general_http_client() -> Result<&'static Client, String> {
    GENERAL_HTTP_CLIENT
        .get_or_init(|| {
            Client::builder()
                .connect_timeout(Duration::from_secs(15))
                .build()
                .map_err(|e| format!("Error creando cliente HTTP: {}", e))
        })
        .as_ref()
        .map_err(Clone::clone)
}

fn validate_http_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err("La URL HTTP está vacía.".to_string());
    }
    if trimmed.chars().any(|c| c == '\r' || c == '\n' || c == '\0') {
        return Err("La URL contiene caracteres de control no válidos.".to_string());
    }
    let lower = trimmed.to_ascii_lowercase();
    if !lower.starts_with("http://") && !lower.starts_with("https://") {
        return Err("Solo se permiten URLs http:// o https://.".to_string());
    }
    Ok(())
}

fn validate_google_oauth_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if trimmed.chars().any(|c| c.is_whitespace() || c == '\0') {
        return Err("La URL de autorización OAuth contiene espacios o caracteres inválidos.".to_string());
    }
    if !trimmed.starts_with("https://accounts.google.com/o/oauth2/v2/auth?") {
        return Err("URL de autorización OAuth no permitida.".to_string());
    }
    Ok(())
}

fn normalize_base_url(base_url: &str) -> Result<String, String> {
    let trimmed = base_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("La URL de WebDAV está vacía.".to_string());
    }
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return Err("La URL de WebDAV debe comenzar con http:// o https://.".to_string());
    }
    Ok(trimmed.to_string())
}

fn encode_path_segments(rel_path: &str) -> String {
    rel_path
        .trim_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .map(percent_encode_component)
        .collect::<Vec<_>>()
        .join("/")
}

fn percent_encode_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*byte as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", byte));
            }
        }
    }
    out
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                char::from(bytes[i + 1]).to_digit(16),
                char::from(bytes[i + 2]).to_digit(16),
            ) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        if bytes[i] == b'+' {
            out.push(b' ');
        } else {
            out.push(bytes[i]);
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn url_path_only(url_or_href: &str) -> String {
    let without_query = url_or_href.split('?').next().unwrap_or(url_or_href);
    let trimmed = without_query.trim();
    if let Some(scheme_pos) = trimmed.find("://") {
        let rest = &trimmed[scheme_pos + 3..];
        if let Some(slash_pos) = rest.find('/') {
            return percent_decode(&rest[slash_pos..]);
        }
        return "/".to_string();
    }
    percent_decode(trimmed)
}

fn extract_hrefs_from_propfind(xml: &str) -> Vec<String> {
    let lower = xml.to_ascii_lowercase();
    let bytes = lower.as_bytes();
    let mut hrefs = Vec::new();
    let mut i = 0;

    while i < bytes.len() {
        if bytes[i] == b'<' {
            if let Some(gt_rel) = lower[i..].find('>') {
                let tag = &lower[i + 1..i + gt_rel];
                let tag_name = tag.split_whitespace().next().unwrap_or("");
                let is_open_href = !tag_name.starts_with('/')
                    && !tag.ends_with('/')
                    && (tag_name == "href" || tag_name.ends_with(":href"));
                if is_open_href {
                    let content_start = i + gt_rel + 1;
                    // Buscar etiqueta de cierre correspondiente (</href> o </d:href> o </D:href>)
                    if let Some(close_rel) = lower[content_start..].find("</") {
                        let close_tag_start = content_start + close_rel;
                        if let Some(close_gt_rel) = lower[close_tag_start..].find('>') {
                            let close_name = &lower[close_tag_start + 2..close_tag_start + close_gt_rel]
                                .trim();
                            if *close_name == "href" || close_name.ends_with(":href") {
                                let value = xml[content_start..close_tag_start].trim();
                                if !value.is_empty() {
                                    hrefs.push(value.to_string());
                                }
                                i = close_tag_start + close_gt_rel + 1;
                                continue;
                            }
                        }
                    }
                }
                i += gt_rel + 1;
                continue;
            }
        }
        i += 1;
    }

    hrefs
}

fn apply_basic_auth(
    req: reqwest::RequestBuilder,
    username: &str,
    password: &str,
) -> reqwest::RequestBuilder {
    if username.is_empty() && password.is_empty() {
        req
    } else {
        req.basic_auth(username, Some(password))
    }
}

async fn ensure_webdav_parent_dirs(
    client: &Client,
    base: &str,
    username: &str,
    password: &str,
    rel_path: &str,
) -> Result<(), String> {
    let mkcol = Method::from_bytes(b"MKCOL").map_err(|e| e.to_string())?;
    let segments: Vec<&str> = rel_path
        .trim_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    if segments.len() <= 1 {
        return Ok(());
    }

    let mut current = base.to_string();
    for seg in &segments[..segments.len() - 1] {
        current.push('/');
        current.push_str(&percent_encode_component(seg));
        let resp = apply_basic_auth(client.request(mkcol.clone(), &current), username, password)
            .send()
            .await
            .map_err(|e| format!("Error creando carpeta WebDAV {}: {}", current, e))?;
        let status = resp.status();
        if !(status.is_success()
            || status == StatusCode::MOVED_PERMANENTLY
            || status == StatusCode::METHOD_NOT_ALLOWED
            || status == StatusCode::CONFLICT)
        {
            return Err(format!("MKCOL {} devolvió estado {}", current, status));
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn sync_webdav_test(
    base_url: String,
    username: String,
    password: String,
) -> Result<(), String> {
    let base = normalize_base_url(&base_url)?;
    let client = webdav_client()?;
    let propfind = Method::from_bytes(b"PROPFIND").map_err(|e| e.to_string())?;
    let url = format!("{}/", base);
    let resp = apply_basic_auth(client.request(propfind, &url), &username, &password)
        .header("Depth", "0")
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar con WebDAV: {}", e))?;

    let status = resp.status();
    if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
        return Err("Credenciales de WebDAV incorrectas o acceso denegado.".to_string());
    }
    if !(status.is_success() || status.as_u16() == 207) {
        return Err(format!("WebDAV respondió con estado HTTP {}.", status.as_u16()));
    }
    Ok(())
}

#[tauri::command]
pub async fn sync_webdav_list(
    base_url: String,
    username: String,
    password: String,
    prefix: String,
) -> Result<Vec<String>, String> {
    let base = normalize_base_url(&base_url)?;
    let base_path = url_path_only(&base).trim_end_matches('/').to_string();
    let client = webdav_client()?;
    let propfind = Method::from_bytes(b"PROPFIND").map_err(|e| e.to_string())?;

    let clean_prefix = prefix.trim_matches('/').to_string();
    let start_rel = if clean_prefix.is_empty() {
        String::new()
    } else {
        clean_prefix
    };

    let mut visited_dirs: HashSet<String> = HashSet::new();
    let mut dir_queue: Vec<(String, usize)> = vec![(start_rel, 0)];
    let mut files: Vec<String> = Vec::new();

    while let Some((rel_dir, depth)) = dir_queue.pop() {
        if depth > 6 || visited_dirs.contains(&rel_dir) {
            continue;
        }
        visited_dirs.insert(rel_dir.clone());

        let encoded_dir = encode_path_segments(&rel_dir);
        let dir_url = if encoded_dir.is_empty() {
            format!("{}/", base)
        } else {
            format!("{}/{}/", base, encoded_dir)
        };

        let resp = apply_basic_auth(client.request(propfind.clone(), &dir_url), &username, &password)
            .header("Depth", "1")
            .send()
            .await
            .map_err(|e| format!("Error listando WebDAV: {}", e))?;

        if resp.status() == StatusCode::NOT_FOUND {
            continue;
        }
        if !(resp.status().is_success() || resp.status().as_u16() == 207) {
            return Err(format!(
                "Error PROPFIND {} (HTTP {})",
                dir_url,
                resp.status().as_u16()
            ));
        }

        if resp
            .content_length()
            .is_some_and(|len| len > MAX_HTTP_RESPONSE_BYTES as u64)
        {
            return Err("La respuesta WebDAV supera el tamaño máximo permitido (50 MB).".to_string());
        }
        let xml_bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Error leyendo respuesta WebDAV: {}", e))?;
        if xml_bytes.len() > MAX_HTTP_RESPONSE_BYTES {
            return Err("La respuesta WebDAV supera el tamaño máximo permitido (50 MB).".to_string());
        }
        let xml = String::from_utf8_lossy(&xml_bytes);
        let current_dir_decoded = url_path_only(&dir_url).trim_end_matches('/').to_string();

        for raw_href in extract_hrefs_from_propfind(&xml) {
            let decoded_href = url_path_only(&raw_href);
            let is_dir = decoded_href.ends_with('/');
            let trimmed_href = decoded_href.trim_end_matches('/');

            if trimmed_href == current_dir_decoded {
                continue;
            }

            let rel_item = if !base_path.is_empty() {
                if let Some(stripped) = trimmed_href.strip_prefix(&base_path) {
                    stripped.trim_start_matches('/').to_string()
                } else {
                    continue;
                }
            } else {
                trimmed_href.trim_start_matches('/').to_string()
            };

            if rel_item.is_empty() || rel_item == rel_dir {
                continue;
            }

            if is_dir {
                if !visited_dirs.contains(&rel_item) {
                    dir_queue.push((rel_item, depth + 1));
                }
            } else if !rel_item.ends_with(".tmp") {
                files.push(rel_item);
            }
        }
    }

    files.sort();
    files.dedup();
    Ok(files)
}

#[tauri::command]
pub async fn sync_webdav_read(
    base_url: String,
    username: String,
    password: String,
    path: String,
) -> Result<Option<Vec<u8>>, String> {
    let base = normalize_base_url(&base_url)?;
    let encoded = encode_path_segments(&path);
    if encoded.is_empty() {
        return Err("Ruta WebDAV vacía.".to_string());
    }
    let client = webdav_client()?;
    let url = format!("{}/{}", base, encoded);
    let resp = apply_basic_auth(client.get(&url), &username, &password)
        .send()
        .await
        .map_err(|e| format!("Error leyendo WebDAV: {}", e))?;

    if resp.status() == StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(format!(
            "Error GET {} (HTTP {})",
            url,
            resp.status().as_u16()
        ));
    }
    if resp
        .content_length()
        .is_some_and(|len| len > MAX_HTTP_RESPONSE_BYTES as u64)
    {
        return Err("El archivo WebDAV supera el tamaño máximo permitido (50 MB).".to_string());
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Error descargando WebDAV: {}", e))?;
    if bytes.len() > MAX_HTTP_RESPONSE_BYTES {
        return Err("El archivo WebDAV supera el tamaño máximo permitido (50 MB).".to_string());
    }
    Ok(Some(bytes.to_vec()))
}

#[tauri::command]
pub async fn sync_webdav_write(
    base_url: String,
    username: String,
    password: String,
    path: String,
    data: Vec<u8>,
) -> Result<(), String> {
    let base = normalize_base_url(&base_url)?;
    let encoded = encode_path_segments(&path);
    if encoded.is_empty() {
        return Err("Ruta WebDAV vacía.".to_string());
    }
    let client = webdav_client()?;
    ensure_webdav_parent_dirs(client, &base, &username, &password, &path).await?;

    let url = format!("{}/{}", base, encoded);
    let resp = apply_basic_auth(client.put(&url), &username, &password)
        .body(data)
        .send()
        .await
        .map_err(|e| format!("Error escribiendo WebDAV: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Error PUT {} (HTTP {})",
            url,
            resp.status().as_u16()
        ));
    }
    Ok(())
}

#[tauri::command]
pub async fn sync_webdav_delete(
    base_url: String,
    username: String,
    password: String,
    path: String,
) -> Result<(), String> {
    let base = normalize_base_url(&base_url)?;
    let encoded = encode_path_segments(&path);
    if encoded.is_empty() {
        return Ok(());
    }
    let client = webdav_client()?;
    let url = format!("{}/{}", base, encoded);
    let resp = apply_basic_auth(client.delete(&url), &username, &password)
        .send()
        .await
        .map_err(|e| format!("Error eliminando WebDAV: {}", e))?;

    if resp.status() == StatusCode::NOT_FOUND || resp.status().is_success() {
        return Ok(());
    }
    Err(format!(
        "Error DELETE {} (HTTP {})",
        url,
        resp.status().as_u16()
    ))
}

#[tauri::command]
pub async fn sync_http_request(
    method: String,
    url: String,
    headers: Vec<(String, String)>,
    body: Option<Vec<u8>>,
    timeout_secs: Option<u64>,
) -> Result<HttpResponsePayload, String> {
    validate_http_url(&url)?;
    let client = general_http_client()?;
    let parsed_method = Method::from_bytes(method.trim().to_ascii_uppercase().as_bytes())
        .map_err(|e| format!("Método HTTP inválido: {}", e))?;

    let mut header_map = HeaderMap::new();
    for (k, v) in headers {
        let name = HeaderName::from_bytes(k.as_bytes())
            .map_err(|e| format!("Cabecera HTTP inválida '{}': {}", k, e))?;
        let val = HeaderValue::from_str(&v)
            .map_err(|e| format!("Valor de cabecera inválido para '{}': {}", k, e))?;
        header_map.insert(name, val);
    }

    let mut req = client
        .request(parsed_method, url.trim())
        .timeout(Duration::from_secs(timeout_secs.unwrap_or(180)))
        .headers(header_map);
    if let Some(bytes) = body {
        req = req.body(bytes);
    }

    let resp = req.send().await.map_err(|e| {
        if e.is_timeout() {
            "Tiempo de espera agotado esperando la respuesta del servidor.".to_string()
        } else {
            format!("Error en petición HTTP: {}", e.without_url())
        }
    })?;
    let status = resp.status().as_u16();
    if resp
        .content_length()
        .is_some_and(|len| len > MAX_HTTP_RESPONSE_BYTES as u64)
    {
        return Err("La respuesta HTTP supera el tamaño máximo permitido (50 MB).".to_string());
    }
    let resp_bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Error leyendo respuesta HTTP: {}", e.without_url()))?;
    if resp_bytes.len() > MAX_HTTP_RESPONSE_BYTES {
        return Err("La respuesta HTTP supera el tamaño máximo permitido (50 MB).".to_string());
    }

    Ok(HttpResponsePayload {
        status,
        body: resp_bytes.to_vec(),
    })
}

#[tauri::command]
pub async fn sync_oauth_loopback(
    app: tauri::AppHandle,
    auth_url_template: String,
    expected_state: String,
) -> Result<OAuthCallbackPayload, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let listener = TcpListener::bind("127.0.0.1:0")
            .map_err(|e| format!("No se pudo abrir puerto local para OAuth: {}", e))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Error leyendo puerto OAuth: {}", e))?
            .port();
        listener
            .set_nonblocking(true)
            .map_err(|e| format!("Error configurando socket OAuth: {}", e))?;

        let redirect_uri = format!("http://127.0.0.1:{}/callback", port);
        let auth_url =
            auth_url_template.replace("{redirect_uri}", &percent_encode_component(&redirect_uri));
        validate_google_oauth_url(&auth_url)?;

        app.opener()
            .open_url(&auth_url, None::<&str>)
            .map_err(|e| format!("No se pudo abrir el navegador: {}", e))?;

        let deadline = Instant::now() + Duration::from_secs(180);
        let mut stream = loop {
            match listener.accept() {
                Ok((s, _)) => break s,
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    if Instant::now() >= deadline {
                        return Err(
                            "Tiempo de espera agotado al conectar con Google Drive.".to_string()
                        );
                    }
                    std::thread::sleep(Duration::from_millis(120));
                }
                Err(e) => return Err(format!("Error aceptando callback OAuth: {}", e)),
            }
        };

        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
        let mut buf = [0u8; 8192];
        let n = stream
            .read(&mut buf)
            .map_err(|e| format!("Error leyendo respuesta OAuth: {}", e))?;
        let req_text = String::from_utf8_lossy(&buf[..n]);
        let first_line = req_text.lines().next().unwrap_or("");
        let req_target = first_line.split_whitespace().nth(1).unwrap_or("");

        let query = req_target.split('?').nth(1).unwrap_or("");
        let mut code: Option<String> = None;
        let mut state: Option<String> = None;
        let mut error_param: Option<String> = None;

        for pair in query.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                let decoded_val = percent_decode(v);
                match k {
                    "code" => code = Some(decoded_val),
                    "state" => state = Some(decoded_val),
                    "error" => error_param = Some(decoded_val),
                    _ => {}
                }
            }
        }

        let is_ok = error_param.is_none()
            && state.as_deref() == Some(expected_state.as_str())
            && code.as_ref().is_some_and(|c| !c.is_empty());

        let html_body = if is_ok {
            "<!doctype html><html><body style=\"font-family:system-ui;text-align:center;padding:48px\"><h2>WeekToDo conectado a Google Drive</h2><p>Ya puedes cerrar esta ventana y volver a la app.</p></body></html>"
        } else {
            "<!doctype html><html><body style=\"font-family:system-ui;text-align:center;padding:48px\"><h2>No se pudo completar la autorización</h2><p>Vuelve a WeekToDo e inténtalo de nuevo.</p></body></html>"
        };

        let http_resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            html_body.len(),
            html_body
        );
        let _ = stream.write_all(http_resp.as_bytes());
        let _ = stream.flush();

        if let Some(err) = error_param {
            return Err(format!("Autorización de Google cancelada o fallida: {}", err));
        }
        if state.as_deref() != Some(expected_state.as_str()) {
            return Err("El parámetro de seguridad state no coincide.".to_string());
        }
        let final_code = code.ok_or_else(|| "Google no devolvió ningún código de autorización.".to_string())?;

        Ok(OAuthCallbackPayload {
            code: final_code,
            redirect_uri,
        })
    })
    .await
    .map_err(|e| format!("Error interno en tarea OAuth: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::{validate_google_oauth_url, validate_http_url};

    #[test]
    fn validates_http_and_google_oauth_urls() {
        assert!(validate_http_url("https://api.openai.com/v1/chat/completions").is_ok());
        assert!(validate_http_url("http://127.0.0.1:11434/v1").is_ok());
        assert!(validate_http_url("file:///etc/passwd").is_err());
        assert!(validate_http_url("javascript:alert(1)").is_err());
        assert!(validate_http_url("https://example.com\r\nEvil: 1").is_err());

        assert!(validate_google_oauth_url(
            "https://accounts.google.com/o/oauth2/v2/auth?client_id=abc&state=123"
        )
        .is_ok());
        assert!(validate_google_oauth_url("https://evil.com/auth?client_id=abc").is_err());
        assert!(validate_google_oauth_url(
            "https://accounts.google.com/o/oauth2/v2/auth?a=1&cmd=calc.exe & whoami"
        )
        .is_err());
    }
}
