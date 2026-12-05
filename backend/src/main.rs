mod handlers;

use axum::{
    extract::{Request, State},
    http::StatusCode,
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
    Router,
};
use std::net::SocketAddr;
use std::path::PathBuf;
use tower_http::{cors::CorsLayer, services::ServeDir, trace::TraceLayer};
use tracing_subscriber;

// ── Access token ─────────────────────────────────────────────────────

/// Load ACCESS_TOKEN from env, or generate a random one via `openssl rand`.
fn get_or_create_token() -> String {
    if let Ok(token) = std::env::var("ACCESS_TOKEN") {
        if !token.is_empty() {
            return token;
        }
    }

    // Generate with openssl rand -hex 24
    match std::process::Command::new("openssl")
        .arg("rand")
        .arg("-hex")
        .arg("24")
        .output()
    {
        Ok(output) if output.status.success() => {
            String::from_utf8_lossy(&output.stdout).trim().to_string()
        }
        _ => {
            // Fallback: read directly from /dev/urandom
            let mut buf = [0u8; 24];
            if let Ok(mut f) = std::fs::File::open("/dev/urandom") {
                use std::io::Read;
                let _ = f.read_exact(&mut buf);
            }
            buf.iter().map(|b| format!("{:02x}", b)).collect()
        }
    }
}

/// Reject any /api/* request (except /api/auth) that lacks a valid access token.
async fn require_token(
    State(state): State<handlers::AppState>,
    request: Request,
    next: Next,
) -> Response {
    let path = request.uri().path();
    if path.starts_with("/api/") && path != "/api/auth" {
        let provided = request
            .headers()
            .get("x-access-token")
            .or_else(|| request.headers().get("authorization"))
            .and_then(|v| v.to_str().ok())
            .map(|v| v.trim().trim_start_matches("Bearer ").to_string())
            .unwrap_or_default();

        if provided.is_empty() || provided != state.token {
            return (
                StatusCode::UNAUTHORIZED,
                "Unauthorized: invalid or missing access token",
            )
                .into_response();
        }
    }
    next.run(request).await
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info".into()),
        )
        .init();

    // ── Access token ────────────────────────────────────────────────
    let access_token = get_or_create_token();
    if std::env::var("ACCESS_TOKEN").is_ok() {
        tracing::info!("Using ACCESS_TOKEN from environment");
    } else {
        tracing::info!("Generated access token (set ACCESS_TOKEN to override)");
    }
    tracing::info!("Access token: {}", access_token);

    // Root directory for file operations: env var ROOT_DIR, or $HOME, or /tmp
    let root = std::env::var("ROOT_DIR")
        .ok()
        .map(PathBuf::from)
        .or_else(|| std::env::var("HOME").ok().map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("/tmp"));

    let root = root.canonicalize().unwrap_or_else(|_| {
        tracing::warn!("Root path does not exist, using /tmp");
        PathBuf::from("/tmp")
    });

    tracing::info!("File manager root: {}", root.display());

    // Frontend dist directory
    let frontend_dist = std::env::var("FRONTEND_DIST")
        .ok()
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            // Walk up from the executable looking for a frontend/dist directory.
            let exe_path = std::env::current_exe()
                .unwrap_or_else(|_| PathBuf::from("."));
            let mut candidate = exe_path.clone();
            for _ in 0..8 {
                candidate = candidate
                    .parent()
                    .map(|p| p.to_path_buf())
                    .unwrap_or_else(|| PathBuf::from("."));
                let dist = candidate.join("frontend").join("dist");
                if dist.is_dir() {
                    return dist;
                }
            }
            PathBuf::from("../frontend/dist")
        });

    let frontend_dist = frontend_dist.canonicalize().unwrap_or_else(|_| {
        tracing::warn!("Frontend dist not found at {}, API-only mode", frontend_dist.display());
        PathBuf::from("/nonexistent")
    });

    if frontend_dist.is_dir() {
        tracing::info!("Serving frontend from {}", frontend_dist.display());
    }

    let index_html = frontend_dist.join("index.html");

    // Serve index.html as-is (the frontend asks the user for the token
    // on load, so no token is embedded here).
    let index_handler = move || {
        let index = index_html.clone();
        async move {
            match std::fs::read(&index) {
                Ok(content) => axum::response::Response::builder()
                    .status(StatusCode::OK)
                    .header(axum::http::header::CONTENT_TYPE, "text/html; charset=utf-8")
                    .body(axum::body::Body::from(content))
                    .unwrap(),
                Err(_) => axum::response::Response::builder()
                    .status(StatusCode::NOT_FOUND)
                    .header(axum::http::header::CONTENT_TYPE, "text/plain")
                    .body(axum::body::Body::from("Not Found".to_string()))
                    .unwrap(),
            }
        }
    };

    let app = Router::new()
        // Token validation endpoint — public (the login screen calls it)
        .route("/api/auth", post(handlers::validate_token))
        // API routes (require token)
        .route("/api/root", get(handlers::get_root_path))
        .route("/api/list", get(handlers::list_directory))
        .route("/api/mkdir", post(handlers::mkdir))
        .route("/api/create-file", post(handlers::create_file))
        .route("/api/write", post(handlers::write_file))
        .route("/api/read", get(handlers::read_file))
        .route("/api/delete", delete(handlers::delete_entry))
        .route("/api/rename", post(handlers::rename_entry))
        .route("/api/upload", post(handlers::upload_file))
        .route("/api/download", get(handlers::download_file))
        // Index page with token injection
        .route("/", get(index_handler))
        // Direct /index.html requests redirect to the injected "/"
        .route("/index.html", get(axum::response::Redirect::to("/")))
        // Static assets (JS/CSS) — no token needed to load the page
        .fallback_service(ServeDir::new(&frontend_dist))
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http())
        // Token gate: must be outermost so it wraps everything
        .layer(middleware::from_fn_with_state(
            handlers::AppState {
                root: root.clone(),
                token: access_token.clone(),
            },
            require_token,
        ))
        .with_state(handlers::AppState {
            root,
            token: access_token,
        });

    let addr = SocketAddr::from(([0, 0, 0, 0], 8080));
    tracing::info!("Listening on http://{}", addr);

    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
