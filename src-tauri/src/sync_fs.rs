use std::fs;
use std::path::{Component, Path, PathBuf};

const MAX_SYNC_FILE_BYTES: usize = 50 * 1024 * 1024;

fn validate_sync_rel_path(rel_path: &str, require_wtd_file: bool) -> Result<PathBuf, String> {
    let trimmed = rel_path.trim();
    if trimmed.is_empty() {
        return Err("La ruta de sincronización está vacía.".to_string());
    }
    let rel = Path::new(trimmed);
    let mut clean = PathBuf::new();
    let mut first_segment: Option<String> = None;

    for comp in rel.components() {
        match comp {
            Component::Normal(seg) => {
                let seg_str = seg
                    .to_str()
                    .ok_or_else(|| format!("Ruta relativa inválida: {}", rel_path))?;
                if first_segment.is_none() {
                    first_segment = Some(seg_str.to_string());
                }
                clean.push(seg);
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!("Ruta relativa inválida: {}", rel_path));
            }
        }
    }

    match first_segment.as_deref() {
        Some("deltas") | Some("snapshots") => {}
        _ => return Err(format!("Ruta de sincronización fuera de ámbito: {}", rel_path)),
    }

    if require_wtd_file {
        let is_wtd = clean
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.eq_ignore_ascii_case("wtd"))
            .unwrap_or(false);
        if !is_wtd {
            return Err(format!("Extensión de archivo de sync no permitida: {}", rel_path));
        }
    }

    Ok(clean)
}

fn canonicalize_root(root: &str) -> Result<PathBuf, String> {
    let trimmed_root = root.trim();
    if trimmed_root.is_empty() {
        return Err("La carpeta de sincronización está vacía.".to_string());
    }
    fs::canonicalize(Path::new(trimmed_root))
        .map_err(|e| format!("Carpeta de sincronización inválida: {}", e))
}

fn ensure_within_canonical_root(root_canon: &Path, candidate: &Path) -> Result<(), String> {
    if let Ok(meta) = fs::symlink_metadata(candidate) {
        if meta.file_type().is_symlink() {
            return Err("No se permiten enlaces simbólicos en la carpeta de sincronización.".to_string());
        }
    }
    let mut probe = candidate;
    while !probe.exists() {
        probe = probe
            .parent()
            .ok_or_else(|| "Ruta de sincronización inválida.".to_string())?;
    }
    let canon_existing =
        fs::canonicalize(probe).map_err(|e| format!("Error validando ruta de sync: {}", e))?;
    if !canon_existing.starts_with(root_canon) {
        return Err("Acceso denegado fuera de la carpeta de sincronización.".to_string());
    }
    Ok(())
}

fn collect_files(base: &Path, dir: &Path, out: &mut Vec<String>) -> Result<(), String> {
    if !dir.exists() {
        return Ok(());
    }
    let entries = fs::read_dir(dir).map_err(|e| format!("Error leyendo directorio: {}", e))?;
    for entry_res in entries {
        let entry = entry_res.map_err(|e| format!("Error leyendo entrada: {}", e))?;
        let file_type = match entry.file_type() {
            Ok(ft) => ft,
            Err(_) => continue,
        };
        if file_type.is_symlink() {
            continue;
        }
        let path = entry.path();
        if file_type.is_dir() {
            collect_files(base, &path, out)?;
        } else if file_type.is_file() {
            if path.extension().and_then(|s| s.to_str()) == Some("tmp") {
                continue;
            }
            if let Ok(rel) = path.strip_prefix(base) {
                let normalized = rel
                    .components()
                    .filter_map(|c| match c {
                        Component::Normal(s) => s.to_str(),
                        _ => None,
                    })
                    .collect::<Vec<_>>()
                    .join("/");
                if !normalized.is_empty() {
                    out.push(normalized);
                }
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn sync_fs_list(root: String, prefix: String) -> Result<Vec<String>, String> {
    let root_canon = canonicalize_root(&root)?;
    let target_dir = if prefix.trim().is_empty() {
        root_canon.clone()
    } else {
        let rel = validate_sync_rel_path(&prefix, false)?;
        let candidate = root_canon.join(rel);
        ensure_within_canonical_root(&root_canon, &candidate)?;
        candidate
    };
    let mut files = Vec::new();
    collect_files(&root_canon, &target_dir, &mut files)?;
    files.sort();
    Ok(files)
}

#[tauri::command]
pub fn sync_fs_read(root: String, path: String) -> Result<Option<Vec<u8>>, String> {
    let root_canon = canonicalize_root(&root)?;
    let rel = validate_sync_rel_path(&path, true)?;
    let full = root_canon.join(rel);
    ensure_within_canonical_root(&root_canon, &full)?;
    if !full.exists() {
        return Ok(None);
    }
    let meta = fs::metadata(&full).map_err(|e| format!("Error leyendo archivo de sync: {}", e))?;
    if !meta.is_file() {
        return Err("La ruta de sync no es un archivo regular.".to_string());
    }
    if meta.len() > MAX_SYNC_FILE_BYTES as u64 {
        return Err("El archivo de sincronización supera el tamaño máximo permitido (50 MB).".to_string());
    }
    let bytes = fs::read(&full).map_err(|e| format!("Error leyendo archivo de sync: {}", e))?;
    Ok(Some(bytes))
}

#[tauri::command]
pub fn sync_fs_write(root: String, path: String, data: Vec<u8>) -> Result<(), String> {
    if data.len() > MAX_SYNC_FILE_BYTES {
        return Err("Los datos de sincronización superan el límite de 50 MB.".to_string());
    }
    let root_canon = canonicalize_root(&root)?;
    let rel = validate_sync_rel_path(&path, true)?;
    let full = root_canon.join(rel);
    ensure_within_canonical_root(&root_canon, &full)?;
    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Error creando carpeta de sync: {}", e))?;
        ensure_within_canonical_root(&root_canon, parent)?;
    }
    let tmp_name = format!(
        "{}.tmp",
        full.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("sync_file")
    );
    let tmp_path = full.with_file_name(tmp_name);
    ensure_within_canonical_root(&root_canon, &tmp_path)?;
    fs::write(&tmp_path, &data).map_err(|e| format!("Error escribiendo temporal de sync: {}", e))?;
    fs::rename(&tmp_path, &full).map_err(|e| format!("Error guardando archivo de sync: {}", e))?;
    Ok(())
}

#[tauri::command]
pub fn sync_fs_delete(root: String, path: String) -> Result<(), String> {
    let root_canon = canonicalize_root(&root)?;
    let rel = validate_sync_rel_path(&path, true)?;
    let full = root_canon.join(rel);
    ensure_within_canonical_root(&root_canon, &full)?;
    if full.exists() {
        fs::remove_file(&full).map_err(|e| format!("Error eliminando archivo de sync: {}", e))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate_sync_rel_path;

    #[test]
    fn allows_valid_sync_paths_and_rejects_traversal_or_invalid_ext() {
        assert!(validate_sync_rel_path("deltas/dev1/0001-abc.wtd", true).is_ok());
        assert!(validate_sync_rel_path("snapshots/latest.wtd", true).is_ok());
        assert!(validate_sync_rel_path("deltas", false).is_ok());

        assert!(validate_sync_rel_path("../secret.wtd", true).is_err());
        assert!(validate_sync_rel_path("deltas/../secret.wtd", true).is_err());
        assert!(validate_sync_rel_path(".ssh/id_rsa", true).is_err());
        assert!(validate_sync_rel_path("deltas/file.txt", true).is_err());
        assert!(validate_sync_rel_path("", true).is_err());
    }
}
