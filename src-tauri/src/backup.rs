use serde::Serialize;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

const SQLITE_HEADER: &[u8; 16] = b"SQLite format 3\0";
const DB_FILENAME: &str = "weektodo.db";
const AUTO_BACKUP_PREFIX: &str = "weektodo-backup-";
const MAX_BACKUP_TEXT_BYTES: u64 = 50 * 1024 * 1024;

fn validate_allowed_extension(path: &Path, allowed: &[&str]) -> Result<(), String> {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if allowed.iter().any(|a| *a == ext) {
        Ok(())
    } else {
        Err("Extensión de archivo no permitida para esta operación.".to_string())
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFileInfo {
    pub filename: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_at: u64,
}

fn find_live_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let mut candidates = Vec::new();
    if let Ok(dir) = app.path().app_config_dir() {
        candidates.push(dir.join(DB_FILENAME));
    }
    if let Ok(dir) = app.path().app_data_dir() {
        candidates.push(dir.join(DB_FILENAME));
    }
    for path in &candidates {
        if path.exists() {
            return Ok(path.clone());
        }
    }
    candidates
        .into_iter()
        .next()
        .ok_or_else(|| "No se pudo determinar la ruta de la base de datos.".to_string())
}

fn validate_sqlite_file(path: &Path) -> Result<(), String> {
    if !path.exists() || !path.is_file() {
        return Err("El archivo de copia de seguridad no existe.".to_string());
    }
    let mut file = File::open(path).map_err(|e| format!("Error leyendo el archivo: {}", e))?;
    let mut header = [0u8; 16];
    file.read_exact(&mut header)
        .map_err(|_| "El archivo seleccionado no es una base de datos SQLite válida.".to_string())?;
    if &header != SQLITE_HEADER {
        return Err("El archivo seleccionado no es una base de datos SQLite válida.".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn backup_default_dir(app: AppHandle) -> Result<String, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo obtener app_data_dir: {}", e))?;
    let dir = base.join("backups");
    fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear la carpeta de copias: {}", e))?;
    Ok(dir.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn backup_ensure_dir(dir: String) -> Result<(), String> {
    let trimmed = dir.trim();
    if trimmed.is_empty() {
        return Err("La carpeta de copias está vacía.".to_string());
    }
    fs::create_dir_all(Path::new(trimmed))
        .map_err(|e| format!("No se pudo crear la carpeta de copias: {}", e))
}

#[tauri::command]
pub fn backup_remove_file_if_exists(path: String) -> Result<(), String> {
    let p = Path::new(path.trim());
    validate_allowed_extension(p, &["db", "json"])?;
    if p.exists() && p.is_file() {
        fs::remove_file(p).map_err(|e| format!("No se pudo sobrescribir el archivo: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub fn backup_list(dir: String) -> Result<Vec<BackupFileInfo>, String> {
    let target = Path::new(dir.trim());
    if !target.exists() || !target.is_dir() {
        return Ok(Vec::new());
    }
    let entries = fs::read_dir(target).map_err(|e| format!("Error leyendo copias: {}", e))?;
    let mut items = Vec::new();
    for entry_res in entries {
        let entry = match entry_res {
            Ok(e) => e,
            Err(_) => continue,
        };
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let is_db = path
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.eq_ignore_ascii_case("db"))
            .unwrap_or(false);
        if !is_db {
            continue;
        }
        let filename = match path.file_name().and_then(|s| s.to_str()) {
            Some(name) => name.to_string(),
            None => continue,
        };
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let modified_at = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        items.push(BackupFileInfo {
            filename,
            path: path.to_string_lossy().into_owned(),
            size_bytes: meta.len(),
            modified_at,
        });
    }
    items.sort_by(|a, b| b.modified_at.cmp(&a.modified_at).then_with(|| b.filename.cmp(&a.filename)));
    Ok(items)
}

#[tauri::command]
pub fn backup_prune(dir: String, keep_count: usize) -> Result<usize, String> {
    if keep_count == 0 {
        return Ok(0);
    }
    let items = backup_list(dir)?;
    let auto_items: Vec<BackupFileInfo> = items
        .into_iter()
        .filter(|item| item.filename.starts_with(AUTO_BACKUP_PREFIX))
        .collect();
    let mut removed = 0;
    for old in auto_items.into_iter().skip(keep_count) {
        if fs::remove_file(&old.path).is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

#[tauri::command]
pub fn backup_open_folder(app: AppHandle, dir: String) -> Result<(), String> {
    let target = Path::new(dir.trim());
    if !target.exists() {
        fs::create_dir_all(target)
            .map_err(|e| format!("No se pudo crear la carpeta de copias: {}", e))?;
    }
    app.opener()
        .open_path(target.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|e| format!("No se pudo abrir la carpeta: {}", e))
}

#[tauri::command]
pub fn backup_read_text_file(path: String) -> Result<String, String> {
    let p = Path::new(path.trim());
    validate_allowed_extension(p, &["json"])?;
    let meta = fs::metadata(p).map_err(|e| format!("Error leyendo el archivo: {}", e))?;
    if !meta.is_file() {
        return Err("La ruta seleccionada no es un archivo válido.".to_string());
    }
    if meta.len() > MAX_BACKUP_TEXT_BYTES {
        return Err("El archivo de copia de seguridad supera el límite permitido (50 MB).".to_string());
    }
    fs::read_to_string(p).map_err(|e| format!("Error leyendo el archivo: {}", e))
}

#[tauri::command]
pub fn backup_restore_db(app: AppHandle, source_path: String) -> Result<(), String> {
    let src = Path::new(source_path.trim());
    validate_sqlite_file(src)?;

    let live_db = find_live_db_path(&app)?;
    if let Some(parent) = live_db.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("No se pudo preparar la carpeta de la base de datos: {}", e))?;
    }

    let wal_path = PathBuf::from(format!("{}-wal", live_db.display()));
    let shm_path = PathBuf::from(format!("{}-shm", live_db.display()));
    if wal_path.exists() {
        let _ = fs::remove_file(&wal_path);
    }
    if shm_path.exists() {
        let _ = fs::remove_file(&shm_path);
    }

    let tmp_path = live_db.with_extension("db.restore.tmp");
    fs::copy(src, &tmp_path).map_err(|e| format!("Error copiando la base de datos: {}", e))?;
    fs::rename(&tmp_path, &live_db)
        .map_err(|e| format!("Error restaurando la base de datos: {}", e))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate_allowed_extension;
    use std::path::Path;

    #[test]
    fn validates_backup_extensions() {
        assert!(validate_allowed_extension(Path::new("/tmp/backup.JSON"), &["json"]).is_ok());
        assert!(validate_allowed_extension(Path::new("/tmp/backup.db"), &["db", "json"]).is_ok());
        assert!(validate_allowed_extension(Path::new("/tmp/script.sh"), &["db", "json"]).is_err());
        assert!(validate_allowed_extension(Path::new("/tmp/.env"), &["json"]).is_err());
        assert!(validate_allowed_extension(Path::new("/tmp/noext"), &["json"]).is_err());
    }
}
