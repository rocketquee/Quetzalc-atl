use keyring::Entry;
use serde::Serialize;
use std::collections::HashMap;
use std::io::{ErrorKind, Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

const KEYCHAIN_SERVICE: &str = "com.quetzalcoatl.app";
const OAUTH_TIMEOUT_SECS: u64 = 180;

#[derive(Default)]
struct OAuthLoopbackState {
    listener: Mutex<Option<TcpListener>>,
    cancel_flag: Mutex<Option<Arc<AtomicBool>>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LoopbackReservation {
    port: u16,
    redirect_uri: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OAuthCallbackResult {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

fn percent_decode(input: &str) -> String {
    let mut bytes = Vec::with_capacity(input.len());
    let mut chars = input.as_bytes().iter().copied();
    while let Some(b) = chars.next() {
        match b {
            b'+' => bytes.push(b' '),
            b'%' => {
                if let (Some(h1), Some(h2)) = (chars.next(), chars.next()) {
                    if let Ok(hex) = std::str::from_utf8(&[h1, h2]) {
                        if let Ok(val) = u8::from_str_radix(hex, 16) {
                            bytes.push(val);
                            continue;
                        }
                    }
                    bytes.push(b'%');
                    bytes.push(h1);
                    bytes.push(h2);
                } else {
                    bytes.push(b'%');
                }
            }
            other => bytes.push(other),
        }
    }
    String::from_utf8_lossy(&bytes).to_string()
}

fn parse_query_params(request_line: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let target = request_line.split_whitespace().nth(1).unwrap_or_default();
    let query = match target.split_once('?') {
        Some((_, q)) => q,
        None => return map,
    };
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            map.insert(percent_decode(k), percent_decode(v));
        }
    }
    map
}

#[tauri::command]
fn keychain_set(account: String, secret: String) -> Result<(), String> {
    let entry = Entry::new(KEYCHAIN_SERVICE, &account).map_err(|e| e.to_string())?;
    entry.set_password(&secret).map_err(|e| e.to_string())
}

#[tauri::command]
fn keychain_get(account: String) -> Result<Option<String>, String> {
    let entry = Entry::new(KEYCHAIN_SERVICE, &account).map_err(|e| e.to_string())?;
    match entry.get_password() {
        Ok(password) => Ok(Some(password)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn keychain_delete(account: String) -> Result<(), String> {
    let entry = Entry::new(KEYCHAIN_SERVICE, &account).map_err(|e| e.to_string())?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// Reserves and keeps alive an ephemeral loopback TCP socket on 127.0.0.1 (RFC 8252).
#[tauri::command]
fn oauth_reserve_loopback(
    state: State<'_, OAuthLoopbackState>,
) -> Result<LoopbackReservation, String> {
    // Cancel any previous pending attempt cleanly.
    if let Some(prev_flag) = state
        .cancel_flag
        .lock()
        .map_err(|e| e.to_string())?
        .take()
    {
        prev_flag.store(true, Ordering::SeqCst);
    }

    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    listener
        .set_nonblocking(true)
        .map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();

    let mut guard = state.listener.lock().map_err(|e| e.to_string())?;
    *guard = Some(listener);

    Ok(LoopbackReservation {
        port,
        redirect_uri: format!("http://127.0.0.1:{}/callback", port),
    })
}

/// Opens authorizationUrl in the OS default browser (never an embedded WebView)
/// and waits asynchronously for the loopback redirect, supporting cancellation.
#[tauri::command]
async fn oauth_open_and_wait_callback(
    app: AppHandle,
    state: State<'_, OAuthLoopbackState>,
    authorization_url: String,
) -> Result<OAuthCallbackResult, String> {
    let listener = state
        .listener
        .lock()
        .map_err(|e| e.to_string())?
        .take()
        .ok_or_else(|| "No hay un puerto loopback OAuth reservado.".to_string())?;

    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut flag_guard = state.cancel_flag.lock().map_err(|e| e.to_string())?;
        *flag_guard = Some(Arc::clone(&cancel_flag));
    }

    app.opener()
        .open_url(&authorization_url, None::<&str>)
        .map_err(|e| format!("No se pudo abrir el navegador del sistema: {}", e))?;

    let result = tauri::async_runtime::spawn_blocking(move || {
        let deadline = Instant::now() + Duration::from_secs(OAUTH_TIMEOUT_SECS);
        loop {
            if cancel_flag.load(Ordering::SeqCst) {
                return Err("oauth_cancelled".to_string());
            }
            if Instant::now() >= deadline {
                return Err("oauth_timeout".to_string());
            }

            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                    let mut buffer = [0_u8; 8192];
                    let n = stream.read(&mut buffer).map_err(|e| e.to_string())?;
                    let request = String::from_utf8_lossy(&buffer[..n]).to_string();
                    let first_line = request.lines().next().unwrap_or_default();

                    // Ignore browser favicon probes
                    if first_line.contains("/favicon.ico") {
                        let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\n\r\n");
                        let _ = stream.flush();
                        continue;
                    }

                    let params = parse_query_params(first_line);
                    let has_error = params.contains_key("error");
                    let body = if has_error {
                        "<html><body style='font-family:Inter,system-ui,sans-serif;text-align:center;padding:56px;background:#F8FAFC;color:#0F172A'><div style='max-width:420px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;padding:32px'><h2 style='margin:0 0 8px;color:#DC2626'>Inicio de sesión cancelado</h2><p style='margin:0;font-size:14px;color:#475569'>Puedes cerrar esta pestaña y volver a Quetzalcóatl.</p></div></body></html>"
                    } else {
                        "<html><body style='font-family:Inter,system-ui,sans-serif;text-align:center;padding:56px;background:#F8FAFC;color:#0F172A'><div style='max-width:420px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;padding:32px'><h2 style='margin:0 0 8px;color:#2563EB'>Sesión recibida en Quetzalcóatl</h2><p style='margin:0;font-size:14px;color:#475569'>Ya puedes cerrar esta pestaña y volver a la aplicación de escritorio.</p></div></body></html>"
                    };
                    let response = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    let _ = stream.write_all(response.as_bytes());
                    let _ = stream.flush();

                    return Ok(OAuthCallbackResult {
                        code: params.get("code").cloned(),
                        state: params.get("state").cloned(),
                        error: params.get("error").cloned(),
                    });
                }
                Err(ref err) if err.kind() == ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(50));
                }
                Err(err) => return Err(err.to_string()),
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?;

    if let Ok(mut flag_guard) = state.cancel_flag.lock() {
        *flag_guard = None;
    }

    result
}

#[tauri::command]
fn oauth_cancel_loopback(state: State<'_, OAuthLoopbackState>) -> Result<(), String> {
    if let Some(flag) = state
        .cancel_flag
        .lock()
        .map_err(|e| e.to_string())?
        .take()
    {
        flag.store(true, Ordering::SeqCst);
    }
    if let Ok(mut listener_guard) = state.listener.lock() {
        *listener_guard = None;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(OAuthLoopbackState::default())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            keychain_set,
            keychain_get,
            keychain_delete,
            oauth_reserve_loopback,
            oauth_open_and_wait_callback,
            oauth_cancel_loopback
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar la aplicacion de escritorio Quetzalcoatl");
}
