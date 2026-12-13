//! Stick Havoc desktop app.
//!
//! Double-click the app: it starts the game server (the bundled Node runtime running the bundled `server.js`) on a
//! free local port, waits for it to say it's ready, then shows the game. The server runs in LAN mode, so friends on
//! the same Wi-Fi can join this computer too; the launcher screen also offers Host Online Room (through your public
//! relay) and Join by Code.
//!
//! No orphan processes: the child is killed when the app exits, and the server also watches the app's process id
//! (and its stdin), so if the app is killed outright the server notices within ~1.5 s and stops by itself.
use std::net::TcpListener;
use std::sync::Mutex;

use tauri::{Manager, RunEvent, WebviewUrl};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;
use tauri_plugin_updater::UpdaterExt;

struct Server(Mutex<Option<CommandChild>>);

/// A free TCP port: 3000 if it's free (the address friends already know), otherwise whatever the OS gives.
fn free_port() -> u16 {
    if TcpListener::bind(("0.0.0.0", 3000)).is_ok() {
        return 3000;
    }
    TcpListener::bind(("127.0.0.1", 0))
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .unwrap_or(3000)
}

fn start_server(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let port = free_port();
    let root = app.path().resource_dir()?.join("app");
    let script = root.join("server.js");
    let feedback = app.path().app_data_dir()?.join("feedback.json");
    let _ = std::fs::create_dir_all(app.path().app_data_dir()?);
    let (mut rx, child) = app
        .shell()
        .sidecar("node")?
        .args([script.to_string_lossy().to_string()])
        .current_dir(root)
        .env("PORT", port.to_string())
        .env("HOST_MODE", "lan")
        .env("STICK_HAVOC_PARENT_STDIN", "1")
        .env("STICK_HAVOC_PARENT_PID", std::process::id().to_string())
        .env("FEEDBACK_FILE", feedback.to_string_lossy().to_string())
        .spawn()?;
    app.manage(Server(Mutex::new(Some(child))));

    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut shown = false;
        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stdout(line) => {
                    let line = String::from_utf8_lossy(&line);
                    if !shown && line.contains("STICK_HAVOC_READY") {
                        shown = true;
                        let url = format!("http://127.0.0.1:{port}/?desktop=1");
                        if let Some(w) = handle.get_webview_window("main") {
                            let _ = w.navigate(url.parse().expect("a local URL"));
                        }
                    }
                }
                CommandEvent::Stderr(line) => eprintln!("[server] {}", String::from_utf8_lossy(&line)),
                CommandEvent::Terminated(t) => {
                    eprintln!("[server] stopped: {:?}", t.code);
                    if !shown {
                        handle
                            .dialog()
                            .message("The game server couldn't start. Is another copy of Stick Havoc running?")
                            .title("Stick Havoc")
                            .blocking_show();
                        handle.exit(1);
                    }
                    break;
                }
                _ => {}
            }
        }
    });
    Ok(())
}

fn stop_server(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<Server>() {
        if let Ok(mut guard) = state.0.lock() {
            if let Some(child) = guard.take() {
                let _ = child.kill();
            }
        }
    }
}

/// Checks GitHub Releases for a signed update (latest.json) and offers to install it.
async fn check_update(app: tauri::AppHandle) {
    let Ok(updater) = app.updater() else { return };
    let Ok(Some(update)) = updater.check().await else { return };
    let ask = app
        .dialog()
        .message(format!(
            "Stick Havoc {} is out (you have {}). Update now? The app restarts when it's done.",
            update.version, update.current_version
        ))
        .title("Update available")
        .buttons(MessageDialogButtons::OkCancelCustom("Update".into(), "Later".into()))
        .blocking_show();
    if ask && update.download_and_install(|_, _| {}, || {}).await.is_ok() {
        stop_server(&app);
        app.restart();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            tauri::WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Stick Havoc")
                .inner_size(1280.0, 760.0)
                .min_inner_size(800.0, 480.0)
                .center()
                .build()?;
            start_server(app.handle())?;
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(check_update(handle));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Stick Havoc");
    app.run(|app, event| {
        if let RunEvent::Exit | RunEvent::ExitRequested { .. } = event {
            stop_server(app);
        }
    });
}
