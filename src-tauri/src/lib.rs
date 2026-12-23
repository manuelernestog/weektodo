mod backup;
mod mcp_server;
mod sync_fs;
mod sync_http;

use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(target_os = "macos")]
use std::sync::atomic::AtomicU64;
#[cfg(desktop)]
use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

static ERROR_REPORTING_ENABLED: AtomicBool = AtomicBool::new(false);
#[cfg(target_os = "macos")]
static TRAFFIC_LIGHT_Y_BITS: AtomicU64 = AtomicU64::new(28.0_f64.to_bits());

#[cfg(target_os = "macos")]
const BASE_TRAFFIC_LIGHT_X: f64 = 18.0;
#[cfg(target_os = "macos")]
const BASE_TRAFFIC_LIGHT_Y: f64 = 28.0;
#[cfg(target_os = "macos")]
const BASE_TOPBAR_HALF_HEIGHT: f64 = 26.0;

#[cfg(target_os = "macos")]
fn apply_mac_traffic_light_y(window: tauri::Window, y: f64) {
    let win = window.clone();
    let _ = window.run_on_main_thread(move || {
        let Ok(ns_win_ptr) = win.ns_window() else {
            return;
        };
        if ns_win_ptr.is_null() {
            return;
        }
        unsafe {
            use objc2_app_kit::{NSView, NSWindow, NSWindowButton};
            let ns_window = &*(ns_win_ptr as *const NSWindow);
            let Some(close) = ns_window.standardWindowButton(NSWindowButton::CloseButton) else {
                return;
            };
            let Some(miniaturize) =
                ns_window.standardWindowButton(NSWindowButton::MiniaturizeButton)
            else {
                return;
            };
            let Some(zoom) = ns_window.standardWindowButton(NSWindowButton::ZoomButton) else {
                return;
            };
            let Some(title_bar_view) = close.superview() else {
                return;
            };
            let Some(title_bar_container) = title_bar_view.superview() else {
                return;
            };

            let close_rect = NSView::frame(&close);
            let title_bar_frame_height = close_rect.size.height + y;
            let mut title_bar_rect = NSView::frame(&title_bar_container);
            title_bar_rect.size.height = title_bar_frame_height;
            title_bar_rect.origin.y = ns_window.frame().size.height - title_bar_frame_height;
            title_bar_container.setFrame(title_bar_rect);

            let space_between = NSView::frame(&miniaturize).origin.x - close_rect.origin.x;
            for (i, button) in [close, miniaturize, zoom].into_iter().enumerate() {
                let mut rect = NSView::frame(&button);
                rect.origin.x = BASE_TRAFFIC_LIGHT_X + (i as f64 * space_between);
                button.setFrameOrigin(rect.origin);
            }
        }
    });
}

#[tauri::command]
fn set_traffic_light_zoom(window: tauri::WebviewWindow, zoom_level: f64) {
    #[cfg(target_os = "macos")]
    {
        let scale = (zoom_level / 100.0).clamp(0.5, 3.0);
        let y = BASE_TRAFFIC_LIGHT_Y + BASE_TOPBAR_HALF_HEIGHT * (scale - 1.0);
        TRAFFIC_LIGHT_Y_BITS.store(y.to_bits(), Ordering::Relaxed);
        apply_mac_traffic_light_y(window.as_ref().window().clone(), y);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (window, zoom_level);
}

#[tauri::command]
fn set_error_reporting_enabled(enabled: bool) {
    ERROR_REPORTING_ENABLED.store(enabled, Ordering::Relaxed);
}

#[cfg(target_os = "windows")]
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

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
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

            #[cfg(target_os = "windows")]
            {
                let theme = app
                    .get_webview_window("main")
                    .and_then(|window| window.theme().ok());
                tray_builder = tray_builder.icon(tray_icon_for_theme(theme)?);
            }

            #[cfg(target_os = "linux")]
            {
                // Ubuntu/GNOME top bars stay dark even in light mode, so keep the light tray icon.
                let tray_icon = tauri::image::Image::from_bytes(include_bytes!(
                    "../icons/tray-icon-light.png"
                ))?;
                tray_builder = tray_builder.icon(tray_icon);
            }

            tray_builder.build(app)?;

            #[cfg(target_os = "windows")]
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_decorations(false);
            }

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
            #[cfg(target_os = "windows")]
            tauri::WindowEvent::ThemeChanged(theme) => {
                if let Some(tray) = window.app_handle().tray_by_id("main-tray") {
                    if let Ok(icon) = tray_icon_for_theme(Some(*theme)) {
                        let _ = tray.set_icon(Some(icon));
                    }
                }
            }
            #[cfg(target_os = "macos")]
            tauri::WindowEvent::Resized(_) => {
                let y = f64::from_bits(TRAFFIC_LIGHT_Y_BITS.load(Ordering::Relaxed));
                if (y - BASE_TRAFFIC_LIGHT_Y).abs() > f64::EPSILON {
                    apply_mac_traffic_light_y(window.clone(), y);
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
            set_error_reporting_enabled,
            set_traffic_light_zoom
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
