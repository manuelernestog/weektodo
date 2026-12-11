#[cfg(desktop)]
use std::io::{Read, Write};
#[cfg(desktop)]
use std::net::TcpStream;
#[cfg(desktop)]
use std::time::Duration;

#[cfg(desktop)]
const MAX_MCP_BODY_BYTES: usize = 4 * 1024 * 1024;

#[cfg(desktop)]
pub(super) struct ParsedHttpRequest {
    pub(super) method: String,
    pub(super) path: String,
    pub(super) host: Option<String>,
    pub(super) origin: Option<String>,
    pub(super) authorization: Option<String>,
    pub(super) body: Vec<u8>,
}

#[cfg(desktop)]
pub(super) fn write_http_response(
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
pub(super) fn validate_mcp_headers(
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
pub(super) fn read_http_request(stream: &mut TcpStream) -> Option<ParsedHttpRequest> {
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
