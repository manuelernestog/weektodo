mod backup;
mod mcp_server;
mod sync_fs;
mod sync_http;

use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(desktop)]
use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

static ERROR_REPORTING_ENABLED: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn set_error_reporting_enabled(enabled: bool) {
    ERROR_REPORTING_ENABLED.store(enabled, Ordering::Relaxed);
}

#[cfg(all(desktop, not(target_os = "macos")))]
fn tray_icon_for_theme(theme: Option<tauri::Theme>) -> tauri::Result<tauri::image::Image<'static>> {
    match theme {
        Some(tauri::Theme::Dark) => {
            tauri::image::Image::from_bytes(include_bytes!("../icons/tray-icon-light.png"))
        }
        _ => tauri::image::Image::from_bytes(include_bytes!("../icons/tray-icon-dark.png")),
    }
}

#[cfg(desktop)]
fn show_main_window(app: &tauri::AppHandle) {
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn prepare_print_page(landscape: bool) {
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::{NSPaperOrientation, NSPrintInfo};
        let info = NSPrintInfo::sharedPrintInfo();
        info.setOrientation(if landscape {
            NSPaperOrientation::Landscape
        } else {
            NSPaperOrientation::Portrait
        });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = landscape;
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let sentry_dsn = std::env::var("SENTRY_DSN")
        .ok()
        .or_else(|| option_env!("SENTRY_DSN").map(String::from));
    let _sentry_guard = if cfg!(debug_assertions) {
        None
    } else {
        sentry_dsn
            .as_deref()
            .filter(|dsn| !dsn.is_empty())
            .map(|dsn| {
                sentry::init(
                    sentry::ClientOptions::new()
                        .dsn(dsn)
                        .maybe_release(sentry::release_name!())
                        .environment("production")
                        .traces_sample_rate(0.1)
                        .before_send(|event| {
                            if ERROR_REPORTING_ENABLED.load(Ordering::Relaxed) {
                                Some(event)
                            } else {
                                None
                            }
                        }),
                )
            })
    };

    let migrations = vec![
        Migration {
            version: 1,
            description: "create_initial_schema",
            sql: include_str!("../migrations/001_initial.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "add_task_kind",
            sql: include_str!("../migrations/002_task_kind.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "add_recurrence_kind",
            sql: include_str!("../migrations/003_recurrence_kind.sql"),
            kind: MigrationKind::Up,
        },
    ];

    let builder = tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:weektodo.db", migrations)
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(mobile)]
    let builder = builder.setup(|app| {
        if let Some(window_config) = app.config().app.windows.first() {
            tauri::WebviewWindowBuilder::from_config(app.handle(), window_config)?.build()?;
        }
        Ok(())
    });

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .setup(|app| {
            use tauri::menu::{Menu, MenuItem};
            use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

            if let Some(window_config) = app.config().app.windows.first() {
                #[allow(unused_mut)]
                let mut win_builder =
                    tauri::WebviewWindowBuilder::from_config(app.handle(), window_config)?;
                #[cfg(target_os = "linux")]
                {
                    win_builder = win_builder.transparent(true).decorations(false);
                }
                #[cfg(target_os = "windows")]
                {
                    win_builder = win_builder.decorations(false);
                }
                win_builder.build()?;
            }

            let show_item = MenuItem::with_id(app, "show", "Abrir WeekToDo", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&menu)
                .tooltip("WeekToDo")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            #[cfg(target_os = "macos")]
            {
                let tray_icon = tauri::image::Image::from_bytes(include_bytes!(
                    "../icons/tray-icon-template.png"
                ))?;
                tray_builder = tray_builder.icon(tray_icon).icon_as_template(true);
            }

            #[cfg(not(target_os = "macos"))]
            {
                let theme = app
                    .get_webview_window("main")
                    .and_then(|window| window.theme().ok());
                tray_builder = tray_builder.icon(tray_icon_for_theme(theme)?);
            }

            tray_builder.build(app)?;

            if std::env::args().any(|arg| arg == "--autostart") {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
                #[cfg(target_os = "macos")]
                let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            }

            Ok(())
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let _ = window.hide();
                #[cfg(target_os = "macos")]
                let _ = window
                    .app_handle()
                    .set_activation_policy(tauri::ActivationPolicy::Accessory);
            }
            #[cfg(not(target_os = "macos"))]
            tauri::WindowEvent::ThemeChanged(theme) => {
                if let Some(tray) = window.app_handle().tray_by_id("main-tray") {
                    if let Ok(icon) = tray_icon_for_theme(Some(*theme)) {
                        let _ = tray.set_icon(Some(icon));
                    }
                }
            }
            _ => {}
        });

    let app = builder
        .manage(mcp_server::McpServerState::default())
        .invoke_handler(tauri::generate_handler![
            mcp_server::mcp_start,
            mcp_server::mcp_stop,
            mcp_server::mcp_status,
            mcp_server::mcp_regenerate_token,
            mcp_server::mcp_tool_response,
            sync_fs::sync_fs_list,
            sync_fs::sync_fs_read,
            sync_fs::sync_fs_write,
            sync_fs::sync_fs_delete,
            sync_http::sync_webdav_test,
            sync_http::sync_webdav_list,
            sync_http::sync_webdav_read,
            sync_http::sync_webdav_write,
            sync_http::sync_webdav_delete,
            sync_http::sync_http_request,
            sync_http::sync_oauth_loopback,
            backup::backup_default_dir,
            backup::backup_ensure_dir,
            backup::backup_remove_file_if_exists,
            backup::backup_list,
            backup::backup_prune,
            backup::backup_open_folder,
            backup::backup_read_text_file,
            backup::backup_restore_db,
            prepare_print_page,
            set_error_reporting_enabled
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|_app_handle, _event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen {
            has_visible_windows,
            ..
        } = _event
        {
            if !has_visible_windows {
                show_main_window(_app_handle);
            }
        }
    });
}
