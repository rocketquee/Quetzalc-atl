use keyring::Entry;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::env;
use std::fs;
use std::io::{BufRead, BufReader, ErrorKind, Read, Write};
use std::net::TcpListener;
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_opener::OpenerExt;

const KEYCHAIN_SERVICE: &str = "com.quetzalcoatl.app";
const OAUTH_TIMEOUT_SECS: u64 = 180;
const TERMINAL_TIMEOUT_SECS: u64 = 120;
const TERMINAL_MAX_CAPTURE_BYTES: usize = 128 * 1024;
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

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

// ---------------------------------------------------------------------------
// Integrated System Terminal & Skills IPC (zero extra Cargo dependencies)
// ---------------------------------------------------------------------------

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct TerminalOutputChunk {
    run_id: String,
    stream: String,
    line: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct TerminalExecResult {
    run_id: String,
    exit_code: i32,
    stdout: String,
    stderr: String,
    duration_ms: u64,
    cwd: String,
    timed_out: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct InstalledSkillInfo {
    id: String,
    name: String,
    description: String,
    source_path: String,
    scope: String,
    has_scripts: bool,
    risk_level: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct SkillPreviewInfo {
    slug: String,
    name: String,
    description: String,
    source_type: String,
    files: Vec<String>,
    has_scripts: bool,
    risk_level: String,
    risk_notes: Vec<String>,
}

fn detect_destructive_command(command: &str) -> Option<&'static str> {
    let lower = command.to_lowercase();
    let patterns: &[(&str, &str)] = &[
        ("rm -rf", "Eliminación recursiva forzada (rm -rf)"),
        ("rm -fr", "Eliminación recursiva forzada (rm -fr)"),
        ("remove-item", "Eliminación de archivos o carpetas (Remove-Item)"),
        ("del /s", "Eliminación recursiva de archivos (del /s)"),
        ("rmdir /s", "Eliminación recursiva de directorios (rmdir /s)"),
        ("format ", "Formateo de unidad"),
        ("diskpart", "Modificación de particiones de disco"),
        ("clear-disk", "Borrado de disco"),
        ("shutdown", "Apagado o reinicio del sistema"),
        ("restart-computer", "Reinicio del equipo"),
        ("stop-computer", "Apagado del equipo"),
        ("git push --force", "Push forzado en Git (--force)"),
        ("git push -f", "Push forzado en Git (-f)"),
        ("git reset --hard", "Reinicio destructivo del árbol Git (--hard)"),
        ("drop table", "Eliminación de tabla SQL (DROP TABLE)"),
        ("drop database", "Eliminación de base de datos SQL (DROP DATABASE)"),
        ("truncate ", "Truncado de datos (TRUNCATE)"),
        ("reg delete", "Eliminación de clave del Registro de Windows"),
        ("bcdedit", "Modificación de arranque del sistema (bcdedit)"),
    ];
    for (needle, reason) in patterns {
        if lower.contains(needle) {
            if *needle == "remove-item"
                && !lower.contains("-recurse")
                && !lower.contains("-force")
            {
                continue;
            }
            return Some(reason);
        }
    }
    None
}

fn find_workspace_root() -> PathBuf {
    let start = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let mut cursor: Option<&Path> = Some(start.as_path());
    while let Some(dir) = cursor {
        if dir.join(".agents").join("skills").is_dir() || dir.join("pnpm-workspace.yaml").is_file() {
            return dir.to_path_buf();
        }
        cursor = dir.parent();
    }
    start
}

fn user_home_dir() -> Option<PathBuf> {
    env::var_os("USERPROFILE")
        .or_else(|| env::var_os("HOME"))
        .map(PathBuf::from)
}

fn resolve_cwd(cwd: Option<String>) -> PathBuf {
    if let Some(raw) = cwd {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let candidate = PathBuf::from(trimmed);
            if candidate.is_dir() {
                return candidate;
            }
        }
    }
    find_workspace_root()
}

fn append_capped(target: &mut String, line: &str) {
    if target.len() >= TERMINAL_MAX_CAPTURE_BYTES {
        return;
    }
    if !target.is_empty() {
        target.push('\n');
    }
    target.push_str(line);
}

#[tauri::command]
fn terminal_get_default_cwd() -> Result<String, String> {
    Ok(find_workspace_root().to_string_lossy().to_string())
}

#[tauri::command]
async fn terminal_exec_command(
    app: AppHandle,
    run_id: String,
    command: String,
    cwd: Option<String>,
    allow_destructive: bool,
) -> Result<TerminalExecResult, String> {
    let trimmed = command.trim().to_string();
    if trimmed.is_empty() {
        return Err("El comando está vacío.".to_string());
    }

    if let Some(reason) = detect_destructive_command(&trimmed) {
        if !allow_destructive {
            return Err(format!("CONFIRMATION_REQUIRED:{}", reason));
        }
    }

    let resolved_cwd = resolve_cwd(cwd);
    let cwd_str = resolved_cwd.to_string_lossy().to_string();

    tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();

        #[cfg(target_os = "windows")]
        let mut cmd = {
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-NonInteractive", "-Command", &trimmed]);
            c.creation_flags(CREATE_NO_WINDOW);
            c
        };

        #[cfg(not(target_os = "windows"))]
        let mut cmd = {
            let mut c = Command::new("sh");
            c.args(["-c", &trimmed]);
            c
        };

        cmd.current_dir(&resolved_cwd)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("No se pudo iniciar la shell del sistema: {}", e))?;

        let stdout_handle = child.stdout.take();
        let stderr_handle = child.stderr.take();

        let stdout_buf = Arc::new(Mutex::new(String::new()));
        let stderr_buf = Arc::new(Mutex::new(String::new()));

        let app_out = app.clone();
        let run_out = run_id.clone();
        let buf_out = Arc::clone(&stdout_buf);
        let out_thread = thread::spawn(move || {
            if let Some(stream) = stdout_handle {
                let reader = BufReader::new(stream);
                for line in reader.lines().map_while(Result::ok) {
                    if let Ok(mut g) = buf_out.lock() {
                        append_capped(&mut g, &line);
                    }
                    let _ = app_out.emit(
                        "terminal://output",
                        TerminalOutputChunk {
                            run_id: run_out.clone(),
                            stream: "stdout".to_string(),
                            line,
                        },
                    );
                }
            }
        });

        let app_err = app.clone();
        let run_err = run_id.clone();
        let buf_err = Arc::clone(&stderr_buf);
        let err_thread = thread::spawn(move || {
            if let Some(stream) = stderr_handle {
                let reader = BufReader::new(stream);
                for line in reader.lines().map_while(Result::ok) {
                    if let Ok(mut g) = buf_err.lock() {
                        append_capped(&mut g, &line);
                    }
                    let _ = app_err.emit(
                        "terminal://output",
                        TerminalOutputChunk {
                            run_id: run_err.clone(),
                            stream: "stderr".to_string(),
                            line,
                        },
                    );
                }
            }
        });

        let deadline = Instant::now() + Duration::from_secs(TERMINAL_TIMEOUT_SECS);
        let mut timed_out = false;
        let exit_code: i32;

        loop {
            match child.try_wait() {
                Ok(Some(status)) => {
                    exit_code = status.code().unwrap_or(-1);
                    break;
                }
                Ok(None) => {
                    if Instant::now() >= deadline {
                        timed_out = true;
                        let _ = child.kill();
                        let _ = child.wait();
                        exit_code = -1;
                        break;
                    }
                    thread::sleep(Duration::from_millis(50));
                }
                Err(e) => {
                    let _ = child.kill();
                    return Err(format!("Error esperando el proceso: {}", e));
                }
            }
        }

        let _ = out_thread.join();
        let _ = err_thread.join();

        let stdout = stdout_buf.lock().map(|g| g.clone()).unwrap_or_default();
        let stderr = stderr_buf.lock().map(|g| g.clone()).unwrap_or_default();

        Ok(TerminalExecResult {
            run_id,
            exit_code,
            stdout,
            stderr,
            duration_ms: started.elapsed().as_millis() as u64,
            cwd: cwd_str,
            timed_out,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

fn parse_skill_frontmatter(content: &str) -> (Option<String>, Option<String>) {
    let mut name: Option<String> = None;
    let mut description: Option<String> = None;

    let normalized = content.replace("\r\n", "\n");
    if !normalized.starts_with("---\n") {
        return (None, None);
    }

    let rest = &normalized[4..];
    let end_idx = match rest.find("\n---") {
        Some(idx) => idx,
        None => return (None, None),
    };
    let header = &rest[..end_idx];

    for raw_line in header.lines() {
        let line = raw_line.trim();
        if let Some(val) = line.strip_prefix("name:") {
            let cleaned = val.trim().trim_matches('"').trim_matches('\'').to_string();
            if !cleaned.is_empty() {
                name = Some(cleaned);
            }
        } else if let Some(val) = line.strip_prefix("description:") {
            let cleaned = val
                .trim()
                .trim_matches('"')
                .trim_matches('\'')
                .trim_matches('>')
                .trim()
                .to_string();
            if !cleaned.is_empty() {
                description = Some(cleaned);
            }
        }
    }

    (name, description)
}

fn sanitize_slug(raw: &str) -> Result<String, String> {
    let lowered = raw.trim().to_lowercase();
    let cleaned: String = lowered
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('-').to_string();
    if trimmed.is_empty() || trimmed.contains("..") {
        return Err("Nombre de skill inválido.".to_string());
    }
    Ok(trimmed)
}

fn collect_skill_files(dir: &Path, limit: usize) -> (Vec<String>, bool) {
    let mut files = Vec::new();
    let mut has_scripts = false;

    fn walk(
        base: &Path,
        current: &Path,
        depth: usize,
        out: &mut Vec<String>,
        has_scripts: &mut bool,
        limit: usize,
    ) {
        if depth > 2 {
            return;
        }
        let entries = match fs::read_dir(current) {
            Ok(e) => e,
            Err(_) => return,
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let file_name = entry.file_name().to_string_lossy().to_string();
            if file_name == ".git" || file_name == "node_modules" {
                continue;
            }
            if path.is_dir() {
                if file_name == "scripts" {
                    *has_scripts = true;
                }
                walk(base, &path, depth + 1, out, has_scripts, limit);
            } else if path.is_file() {
                let lower = file_name.to_lowercase();
                if lower.ends_with(".ps1")
                    || lower.ends_with(".sh")
                    || lower.ends_with(".py")
                    || lower.ends_with(".mjs")
                    || lower.ends_with(".bat")
                {
                    *has_scripts = true;
                }
                if out.len() < limit {
                    let rel = path
                        .strip_prefix(base)
                        .unwrap_or(&path)
                        .to_string_lossy()
                        .replace('\\', "/");
                    out.push(rel);
                }
            }
        }
    }

    walk(dir, dir, 0, &mut files, &mut has_scripts, limit);
    files.sort();
    (files, has_scripts)
}

fn compute_skill_risk(has_scripts: bool, is_remote: bool) -> (String, Vec<String>) {
    let mut notes = Vec::new();
    let level = if has_scripts && is_remote {
        notes.push("Origen remoto con scripts ejecutables: revisa el contenido antes de ejecutar.".to_string());
        "high"
    } else if has_scripts {
        notes.push("Incluye carpeta scripts/ o archivos ejecutables (.py/.sh/.ps1/.mjs).".to_string());
        "medium"
    } else if is_remote {
        notes.push("Se clonará desde un repositorio HTTPS externo (shallow clone).".to_string());
        "medium"
    } else {
        notes.push("Solo documentación e instrucciones (SKILL.md) sin scripts detectados.".to_string());
        "low"
    };
    (level.to_string(), notes)
}

fn read_skill_dir(dir: &Path, scope: &str) -> Option<InstalledSkillInfo> {
    let skill_md = dir.join("SKILL.md");
    if !skill_md.is_file() {
        return None;
    }
    let id = dir.file_name()?.to_string_lossy().to_string();
    let content = fs::read_to_string(&skill_md).unwrap_or_default();
    let (parsed_name, parsed_desc) = parse_skill_frontmatter(&content);
    let (_files, has_scripts) = collect_skill_files(dir, 20);
    let (risk_level, _) = compute_skill_risk(has_scripts, false);

    Some(InstalledSkillInfo {
        name: parsed_name.unwrap_or_else(|| id.clone()),
        description: parsed_desc.unwrap_or_else(|| "Skill instalada localmente.".to_string()),
        id,
        source_path: dir.to_string_lossy().to_string(),
        scope: scope.to_string(),
        has_scripts,
        risk_level,
    })
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("No se pudo crear carpeta destino: {}", e))?;
    let entries = fs::read_dir(src).map_err(|e| format!("No se pudo leer carpeta origen: {}", e))?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name == ".git" || name == "node_modules" {
            continue;
        }
        let from = entry.path();
        let to = dst.join(&name);
        if from.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else if from.is_file() {
            fs::copy(&from, &to).map_err(|e| format!("Error copiando {}: {}", name, e))?;
        }
    }
    Ok(())
}

#[tauri::command]
fn skills_list_installed(workspace_root: Option<String>) -> Result<Vec<InstalledSkillInfo>, String> {
    let root = resolve_cwd(workspace_root);
    let mut results = Vec::new();
    let mut seen: HashSet<(String, String)> = HashSet::new();

    let scan_targets = [
        (root.join(".agents").join("skills"), "workspace"),
        (
            user_home_dir()
                .map(|h| h.join(".agents").join("skills"))
                .unwrap_or_default(),
            "global",
        ),
    ];

    for (dir, scope) in scan_targets {
        if dir.as_os_str().is_empty() || !dir.is_dir() {
            continue;
        }
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            if let Some(info) = read_skill_dir(&path, scope) {
                let key = (scope.to_string(), info.id.clone());
                if seen.insert(key) {
                    results.push(info);
                }
            }
        }
    }

    results.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(results)
}

#[tauri::command]
fn skills_preview_source(source: String) -> Result<SkillPreviewInfo, String> {
    let trimmed = source.trim();
    if trimmed.is_empty() {
        return Err("Indica una ruta local o una URL HTTPS de repositorio Git.".to_string());
    }

    if trimmed.starts_with("https://") {
        let last = trimmed
            .trim_end_matches('/')
            .rsplit('/')
            .next()
            .unwrap_or("remote-skill")
            .trim_end_matches(".git");
        let slug = sanitize_slug(last)?;
        let (risk_level, mut risk_notes) = compute_skill_risk(false, true);
        risk_notes.push(
            "Los metadatos completos de SKILL.md se validarán tras clonar en .agents/skills/."
                .to_string(),
        );
        return Ok(SkillPreviewInfo {
            slug: slug.clone(),
            name: slug,
            description: format!("Repositorio remoto: {}", trimmed),
            source_type: "git".to_string(),
            files: vec!["SKILL.md (se verificará al clonar)".to_string()],
            has_scripts: false,
            risk_level,
            risk_notes,
        });
    }

    let path = PathBuf::from(trimmed);
    if !path.is_dir() {
        return Err("La ruta no existe o no es un directorio accesible.".to_string());
    }
    let skill_md = path.join("SKILL.md");
    if !skill_md.is_file() {
        return Err("El directorio no contiene un archivo SKILL.md válido.".to_string());
    }
    let raw_slug = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "custom-skill".to_string());
    let slug = sanitize_slug(&raw_slug)?;
    let content = fs::read_to_string(&skill_md).unwrap_or_default();
    let (parsed_name, parsed_desc) = parse_skill_frontmatter(&content);
    let (files, has_scripts) = collect_skill_files(&path, 30);
    let (risk_level, risk_notes) = compute_skill_risk(has_scripts, false);

    Ok(SkillPreviewInfo {
        slug: slug.clone(),
        name: parsed_name.unwrap_or(slug),
        description: parsed_desc.unwrap_or_else(|| "Sin descripción en frontmatter.".to_string()),
        source_type: "local".to_string(),
        files,
        has_scripts,
        risk_level,
        risk_notes,
    })
}

#[tauri::command]
fn skills_read_doc(source_path: String) -> Result<String, String> {
    let trimmed = source_path.trim();
    if trimmed.is_empty() {
        return Err("Ruta de skill vacía.".to_string());
    }
    let skill_md = PathBuf::from(trimmed).join("SKILL.md");
    if !skill_md.is_file() {
        return Err("No se encontró SKILL.md en esa ruta.".to_string());
    }
    let raw = fs::read_to_string(&skill_md)
        .map_err(|e| format!("No se pudo leer SKILL.md: {}", e))?;
    let max_bytes = 16 * 1024;
    if raw.len() <= max_bytes {
        return Ok(raw);
    }
    let mut end = max_bytes;
    while !raw.is_char_boundary(end) && end > 0 {
        end -= 1;
    }
    Ok(format!("{}\n\n... (contenido truncado)", &raw[..end]))
}

#[tauri::command]
fn skills_install(
    source: String,
    target_root: Option<String>,
) -> Result<InstalledSkillInfo, String> {
    let trimmed = source.trim();
    if trimmed.is_empty() {
        return Err("Origen vacío.".to_string());
    }
    let root = resolve_cwd(target_root);
    let skills_base = root.join(".agents").join("skills");
    fs::create_dir_all(&skills_base)
        .map_err(|e| format!("No se pudo preparar .agents/skills: {}", e))?;

    if trimmed.starts_with("https://") {
        let last = trimmed
            .trim_end_matches('/')
            .rsplit('/')
            .next()
            .unwrap_or("remote-skill")
            .trim_end_matches(".git");
        let slug = sanitize_slug(last)?;
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let temp_dir = env::temp_dir().join(format!("qtz-skill-{}-{}", slug, ts));

        let output = Command::new("git")
            .arg("clone")
            .arg("--depth")
            .arg("1")
            .arg(trimmed)
            .arg(&temp_dir)
            .output()
            .map_err(|e| format!("No se pudo ejecutar git clone: {}", e))?;

        if !output.status.success() {
            let _ = fs::remove_dir_all(&temp_dir);
            let err_msg = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(format!("Error clonando skill: {}", err_msg));
        }

        if !temp_dir.join("SKILL.md").is_file() {
            let _ = fs::remove_dir_all(&temp_dir);
            return Err("El repositorio clonado no contiene SKILL.md en su raíz.".to_string());
        }

        let dest = skills_base.join(&slug);
        if dest.exists() {
            let _ = fs::remove_dir_all(&temp_dir);
            return Err(format!("Ya existe una skill llamada '{}'.", slug));
        }

        copy_dir_recursive(&temp_dir, &dest)?;
        let _ = fs::remove_dir_all(&temp_dir);
        return read_skill_dir(&dest, "workspace")
            .ok_or_else(|| "La skill se copió pero no se pudo leer SKILL.md.".to_string());
    }

    let src_path = PathBuf::from(trimmed);
    if !src_path.is_dir() || !src_path.join("SKILL.md").is_file() {
        return Err("La carpeta local debe existir y contener SKILL.md.".to_string());
    }
    let raw_slug = src_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "custom-skill".to_string());
    let slug = sanitize_slug(&raw_slug)?;
    let dest = skills_base.join(&slug);
    if dest.exists() {
        return Err(format!("Ya existe una skill instalada con el id '{}'.", slug));
    }

    copy_dir_recursive(&src_path, &dest)?;
    read_skill_dir(&dest, "workspace")
        .ok_or_else(|| "La skill se instaló pero no se pudo leer SKILL.md.".to_string())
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
            oauth_cancel_loopback,
            terminal_get_default_cwd,
            terminal_exec_command,
            skills_list_installed,
            skills_preview_source,
            skills_read_doc,
            skills_install
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar la aplicacion de escritorio Quetzalcoatl");
}
