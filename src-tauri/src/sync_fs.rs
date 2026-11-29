use std::fs;
use std::path::{Component, Path, PathBuf};

fn resolve_safe_path(root: &str, rel_path: &str) -> Result<PathBuf, String> {
    let trimmed_root = root.trim();
    if trimmed_root.is_empty() {
        return Err("La carpeta de sincronización está vacía.".to_string());
    }
    let rel = Path::new(rel_path);
    let mut clean = PathBuf::from(trimmed_root);
    for comp in rel.components() {
        match comp {
            Component::Normal(seg) => clean.push(seg),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!("Ruta relativa inválida: {}", rel_path));
            }
        }
    }
    Ok(clean)
}

fn collect_files(base: &Path, dir: &Path, out: &mut Vec<String>) -> Result<(), String> {
    if !dir.exists() {
        return Ok(());
    }
    let entries = fs::read_dir(dir).map_err(|e| format!("Error leyendo directorio: {}", e))?;
    for entry_res in entries {
        let entry = entry_res.map_err(|e| format!("Error leyendo entrada: {}", e))?;
        let path = entry.path();
        if path.is_dir() {
            collect_files(base, &path, out)?;
        } else if path.is_file() {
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
    let root_path = resolve_safe_path(&root, "")?;
    let target_dir = if prefix.trim().is_empty() {
        root_path.clone()
    } else {
        resolve_safe_path(&root, &prefix)?
    };
    let mut files = Vec::new();
    collect_files(&root_path, &target_dir, &mut files)?;
    files.sort();
    Ok(files)
}

#[tauri::command]
pub fn sync_fs_read(root: String, path: String) -> Result<Option<Vec<u8>>, String> {
    let full = resolve_safe_path(&root, &path)?;
    if !full.exists() {
        return Ok(None);
    }
    let bytes = fs::read(&full).map_err(|e| format!("Error leyendo archivo de sync: {}", e))?;
    Ok(Some(bytes))
}

#[tauri::command]
pub fn sync_fs_write(root: String, path: String, data: Vec<u8>) -> Result<(), String> {
    let full = resolve_safe_path(&root, &path)?;
    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Error creando carpeta de sync: {}", e))?;
    }
    let tmp_name = format!(
        "{}.tmp",
        full.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("sync_file")
    );
    let tmp_path = full.with_file_name(tmp_name);
    fs::write(&tmp_path, &data).map_err(|e| format!("Error escribiendo temporal de sync: {}", e))?;
    fs::rename(&tmp_path, &full).map_err(|e| format!("Error guardando archivo de sync: {}", e))?;
    Ok(())
}

#[tauri::command]
pub fn sync_fs_delete(root: String, path: String) -> Result<(), String> {
    let full = resolve_safe_path(&root, &path)?;
    if full.exists() {
        fs::remove_file(&full).map_err(|e| format!("Error eliminando archivo de sync: {}", e))?;
    }
    Ok(())
}
