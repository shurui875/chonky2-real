use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::IntoResponse,
    Json,
};
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::SystemTime;
use std::fs;
use chrono::{TimeZone, Utc};

// ── App state ─────────────────────────────────────────────────────────

#[derive(Clone)]
pub struct AppState {
    pub root: PathBuf,
    pub token: String,
}

// ── Data types ──────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize)]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: String,
    pub extension: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    pub path: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct MkdirRequest {
    pub path: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateFileRequest {
    pub path: String,
    pub content: String,
    pub content_type: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct WriteRequest {
    pub path: String,
    pub content: String,
    pub content_type: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct DeleteRequest {
    pub path: String,
}

#[derive(Debug, Deserialize)]
pub struct RenameRequest {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Deserialize)]
pub struct ReadQuery {
    pub path: String,
}

#[derive(Debug, Deserialize)]
pub struct AuthRequest {
    pub token: String,
}

// ── Helpers ──────────────────────────────────────────────────────────────

pub fn resolve_path(requested: &str, root: &Path) -> Result<PathBuf, String> {
    let p = PathBuf::from(requested);
    let abs = if p.is_absolute() { p } else { root.join(&p) };
    // Canonicalize may fail if the path does not exist yet (e.g. creating a new file).
    // In that case, canonicalize the parent and join the final component.
    let canon = match abs.canonicalize() {
        Ok(c) => c,
        Err(_) => {
            if let Some(parent) = abs.parent() {
                let parent_canon = parent
                    .canonicalize()
                    .map_err(|e| format!("Cannot resolve parent of '{}': {}", requested, e))?;
                if !parent_canon.starts_with(root) {
                    return Err("Path is outside the allowed root".into());
                }
                parent_canon.join(
                    abs.file_name()
                        .and_then(|n| n.to_str())
                        .ok_or("Invalid file name")?,
                )
            } else {
                return Err(format!("Cannot resolve path '{}': {}", requested, "no parent"));
            }
        }
    };
    if !canon.starts_with(root) {
        return Err("Path is outside the allowed root".into());
    }
    Ok(canon)
}

fn entry_from_path(path: &Path, root: &Path) -> Result<FileEntry, String> {
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("Invalid file name")?
        .to_string();

    let abs = path.canonicalize().map_err(|e| e.to_string())?;
    let metadata = fs::metadata(&abs).map_err(|e| e.to_string())?;
    let is_dir = metadata.is_dir();
    let size = if is_dir { 0 } else { metadata.len() };
    let modified = metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|d| {
            Utc.timestamp_opt(d.as_secs() as i64, 0)
                .single()
                .unwrap_or_else(|| Utc.timestamp_opt(0, 0).single().unwrap())
        })
        .map(|dt| dt.to_rfc3339())
        .unwrap_or_default();

    let extension = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase());

    let rel = abs.strip_prefix(root).unwrap_or(&abs);
    let rel_str = rel.to_string_lossy().to_string();

    Ok(FileEntry {
        name,
        path: rel_str,
        is_dir,
        size,
        modified,
        extension,
    })
}

fn decode_content(content: &str, content_type: Option<&str>) -> Result<Vec<u8>, String> {
    if content_type == Some("base64") {
        base64::engine::general_purpose::STANDARD
            .decode(content)
            .map_err(|e| format!("Invalid base64: {}", e))
    } else {
        Ok(content.as_bytes().to_vec())
    }
}

// ── Handlers ────────────────────────────────────────────────────────────

pub async fn list_directory(
    State(state): State<AppState>,
    Query(params): Query<ListQuery>,
) -> Result<Json<Vec<FileEntry>>, StatusCode> {
    let requested = params.path.unwrap_or_else(|| ".".to_string());
    let resolved = resolve_path(&requested, &state.root).map_err(|_| StatusCode::FORBIDDEN)?;
    if !resolved.is_dir() {
        return Err(StatusCode::BAD_REQUEST);
    }

    let entries = fs::read_dir(&resolved)
        .map_err(|e| {
            tracing::error!("Failed to read dir {}: {}", resolved.display(), e);
            StatusCode::INTERNAL_SERVER_ERROR
        })?
        .filter_map(|entry| {
            entry.ok().and_then(|e| {
                let p = e.path();
                let fname = e.file_name();
                let name = fname.to_string_lossy();
                if name.starts_with('.') { return None; }
                entry_from_path(&p, &state.root).ok()
            })
        })
        .collect();

    Ok(Json(entries))
}

pub async fn mkdir(
    State(state): State<AppState>,
    Json(req): Json<MkdirRequest>,
) -> Result<StatusCode, StatusCode> {
    let resolved = resolve_path(&req.path, &state.root).map_err(|_| StatusCode::FORBIDDEN)?;
    fs::create_dir_all(&resolved).map_err(|e| {
        tracing::error!("Failed to create dir {}: {}", resolved.display(), e);
        StatusCode::INTERNAL_SERVER_ERROR
    })?;
    Ok(StatusCode::CREATED)
}

pub async fn create_file(
    State(state): State<AppState>,
    Json(req): Json<CreateFileRequest>,
) -> Result<StatusCode, (StatusCode, Json<serde_json::Value>)> {
    let resolved = resolve_path(&req.path, &state.root)
        .map_err(|e| (StatusCode::FORBIDDEN, Json(serde_json::json!({ "error": e }))))?;

    if let Some(parent) = resolved.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e.to_string() })))
        })?;
    }

    let bytes = decode_content(&req.content, req.content_type.as_deref()).map_err(|e| {
        (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": e })))
    })?;

    fs::write(&resolved, &bytes).map_err(|e| {
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e.to_string() })))
    })?;

    Ok(StatusCode::CREATED)
}

pub async fn write_file(
    State(state): State<AppState>,
    Json(req): Json<WriteRequest>,
) -> Result<StatusCode, (StatusCode, Json<serde_json::Value>)> {
    let resolved = resolve_path(&req.path, &state.root)
        .map_err(|e| (StatusCode::FORBIDDEN, Json(serde_json::json!({ "error": e }))))?;

    let bytes = decode_content(&req.content, req.content_type.as_deref()).map_err(|e| {
        (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": e })))
    })?;

    fs::write(&resolved, &bytes).map_err(|e| {
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e.to_string() })))
    })?;

    Ok(StatusCode::OK)
}

pub async fn read_file(
    State(state): State<AppState>,
    Query(params): Query<ReadQuery>,
) -> Result<(StatusCode, Json<serde_json::Value>), StatusCode> {
    let resolved = resolve_path(&params.path, &state.root).map_err(|_| StatusCode::FORBIDDEN)?;
    if resolved.is_dir() {
        return Err(StatusCode::BAD_REQUEST);
    }

    let bytes = fs::read(&resolved).map_err(|e| {
        tracing::error!("Failed to read {}: {}", resolved.display(), e);
        StatusCode::INTERNAL_SERVER_ERROR
    })?;

    let mime = mime_guess::from_path(&resolved)
        .first_or_octet_stream()
        .essence_str()
        .to_string();
    let is_text = mime.starts_with("text/")
        || mime.contains("json")
        || mime.contains("xml")
        || mime.contains("yaml")
        || mime.contains("javascript");

    let content = if is_text {
        String::from_utf8_lossy(&bytes).to_string()
    } else {
        base64::engine::general_purpose::STANDARD.encode(&bytes)
    };

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "name": resolved.file_name().unwrap_or_default().to_string_lossy(),
            "path": params.path,
            "content": content,
            "is_base64": !is_text,
            "mime_type": mime,
            "size": bytes.len(),
        })),
    ))
}

pub async fn delete_entry(
    State(state): State<AppState>,
    Json(req): Json<DeleteRequest>,
) -> Result<StatusCode, (StatusCode, Json<serde_json::Value>)> {
    let resolved = resolve_path(&req.path, &state.root)
        .map_err(|e| (StatusCode::FORBIDDEN, Json(serde_json::json!({ "error": e }))))?;

    if resolved == state.root {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Cannot delete state.root" })),
        ));
    }

    if resolved.is_dir() {
        // Only allow deleting empty directories (safety check)
        let is_empty = fs::read_dir(&resolved)
            .map_err(|e| {
                (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e.to_string() })))
            })?
            .next()
            .is_none();
        if !is_empty {
            return Err((
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "error": "Directory is not empty. Remove its contents first." })),
            ));
        }
        fs::remove_dir(&resolved).map_err(|e| {
            (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e.to_string() })))
        })?;
    } else {
        fs::remove_file(&resolved).map_err(|e| {
            (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e.to_string() })))
        })?;
    }

    Ok(StatusCode::NO_CONTENT)
}

pub async fn rename_entry(
    State(state): State<AppState>,
    Json(req): Json<RenameRequest>,
) -> Result<StatusCode, (StatusCode, Json<serde_json::Value>)> {
    let from = resolve_path(&req.from, &state.root)
        .map_err(|e| (StatusCode::FORBIDDEN, Json(serde_json::json!({ "error": e }))))?;
    let to = resolve_path(&req.to, &state.root)
        .map_err(|e| (StatusCode::FORBIDDEN, Json(serde_json::json!({ "error": e }))))?;

    if from == state.root {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Cannot rename state.root" })),
        ));
    }

    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e.to_string() })))
        })?;
    }

    fs::rename(&from, &to).map_err(|e| {
        (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e.to_string() })))
    })?;

    Ok(StatusCode::OK)
}

pub async fn upload_file(
    State(state): State<AppState>,
    mut multipart: axum::extract::Multipart,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let mut uploaded: Vec<serde_json::Value> = Vec::new();
    let mut target_path = ".".to_string();

    while let Some(mut field) = multipart
        .next_field()
        .await
        .map_err(|e| {
            (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "error": e.to_string() })),
            )
        })?
    {
        let field_name = field.name().unwrap_or("file").to_string();
        let file_name = field.file_name().map(|s| s.to_string());

        // Text fields (no file_name) are used for metadata like "target"
        if file_name.is_none() {
            let mut content = String::new();
            while let Some(chunk) = field
                .chunk()
                .await
                .map_err(|e| {
                    (
                        StatusCode::BAD_REQUEST,
                        Json(serde_json::json!({ "error": e.to_string() })),
                    )
                })?
            {
                content.push_str(&String::from_utf8_lossy(&chunk));
            }
            if field_name == "target" {
                target_path = content.trim().to_string();
            }
            continue;
        }

        // File field: save to target directory
        let name = file_name.unwrap();
        let target_dir = resolve_path(&target_path, &state.root)
            .map_err(|e| (StatusCode::FORBIDDEN, Json(serde_json::json!({ "error": e }))))?;

        fs::create_dir_all(&target_dir).map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": e.to_string() })),
            )
        })?;

        let file_path = target_dir.join(&name);
        let mut buf: Vec<u8> = Vec::new();
        loop {
            let chunk = field
                .chunk()
                .await
                .map_err(|e| {
                    (
                        StatusCode::BAD_REQUEST,
                        Json(serde_json::json!({ "error": e.to_string() })),
                    )
                })?;
            match chunk {
                Some(c) => {
                    buf.extend_from_slice(&c);
                    if buf.len() > 100 * 1024 * 1024 {
                        return Err((
                            StatusCode::PAYLOAD_TOO_LARGE,
                            Json(serde_json::json!({ "error": "File too large (max 100MB)" })),
                        ));
                    }
                }
                None => break,
            }
        }

        fs::write(&file_path, &buf).map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": e.to_string() })),
            )
        })?;

        uploaded.push(serde_json::json!({
            "name": name,
            "path": file_path
                .strip_prefix(&state.root)
                .unwrap_or(&file_path)
                .to_string_lossy(),
            "size": buf.len(),
        }));
    }

    Ok(Json(serde_json::json!({ "uploaded": uploaded })))
}

pub async fn download_file(
    State(state): State<AppState>,
    Query(params): Query<ReadQuery>,
) -> Result<impl IntoResponse, StatusCode> {
    let resolved = resolve_path(&params.path, &state.root).map_err(|_| StatusCode::FORBIDDEN)?;
    if resolved.is_dir() {
        return Err(StatusCode::BAD_REQUEST);
    }

    let mime = mime_guess::from_path(&resolved)
        .first_or_octet_stream()
        .essence_str()
        .to_string();
    let name = resolved
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_string();

    let bytes = fs::read(&resolved).map_err(|e| {
        tracing::error!("Failed to read {}: {}", resolved.display(), e);
        StatusCode::INTERNAL_SERVER_ERROR
    })?;

    let body = axum::body::Body::from(bytes);

    Ok((
        StatusCode::OK,
        [
            (axum::http::header::CONTENT_TYPE, mime),
            (
                axum::http::header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{}\"", name),
            ),
        ],
        body,
    ))
}

pub async fn get_root_path(State(state): State<AppState>) -> Json<serde_json::Value> {
    Json(serde_json::json!({
        "root": state.root.to_string_lossy(),
        "root_name": state.root.file_name().unwrap_or_default().to_string_lossy(),
    }))
}

/// Validate a user-provided access token (called by the frontend login screen).
pub async fn validate_token(
    State(state): State<AppState>,
    Json(req): Json<AuthRequest>,
) -> Result<StatusCode, (StatusCode, Json<serde_json::Value>)> {
    if req.token.is_empty() || req.token != state.token {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Invalid access token" })),
        ));
    }
    Ok(StatusCode::OK)
}
