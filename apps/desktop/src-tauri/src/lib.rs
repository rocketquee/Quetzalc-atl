use keyring::Entry;
use std::io::{Read, Write};
use std::net::TcpListener;

const KEYCHAIN_SERVICE: &str = "com.quetzalcoatl.app";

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

/// Reserves a loopback port on 127.0.0.1 (RFC 8252) and returns its redirect URI.
/// In Fase 1b, the listener waits for the OAuth authorization code redirect from the system browser.
#[tauri::command]
fn reserve_oauth_loopback() -> Result<String, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    drop(listener);
    Ok(format!("http://127.0.0.1:{}/callback", port))
}

#[tauri::command]
fn wait_oauth_callback(port: u16) -> Result<String, String> {
    let addr = format!("127.0.0.1:{}", port);
    let listener = TcpListener::bind(&addr).map_err(|e| e.to_string())?;
    let (mut stream, _) = listener.accept().map_err(|e| e.to_string())?;
    let mut buffer = [0_u8; 4096];
    let n = stream.read(&mut buffer).map_err(|e| e.to_string())?;
    let request = String::from_utf8_lossy(&buffer[..n]).to_string();
    let response = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<html><body style='font-family:sans-serif;text-align:center;padding:48px'><h2>Sesión recibida en Quetzalcóatl</h2><p>Ya puedes cerrar esta pestaña y volver a la aplicación.</p></body></html>";
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
    Ok(request.lines().next().unwrap_or_default().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            keychain_set,
            keychain_get,
            keychain_delete,
            reserve_oauth_loopback,
            wait_oauth_callback
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar la aplicacion de escritorio Quetzalcoatl");
}
