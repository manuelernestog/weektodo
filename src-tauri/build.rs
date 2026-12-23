fn main() {
    println!("cargo:rerun-if-changed=../.env");
    if std::env::var_os("SENTRY_DSN").is_none() {
        if let Ok(contents) = std::fs::read_to_string("../.env") {
            for line in contents.lines() {
                if let Some(value) = line.strip_prefix("SENTRY_DSN=") {
                    let trimmed = value.trim().trim_matches('"').trim_matches('\'');
                    if !trimmed.is_empty() {
                        println!("cargo:rustc-env=SENTRY_DSN={trimmed}");
                    }
                    break;
                }
            }
        }
    }
    tauri_build::build()
}
