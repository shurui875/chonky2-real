mod handlers;

use axum::{
    routing::{delete, get, post},
    Router,
};
use std::net::SocketAddr;
use std::path::PathBuf;
use tower_http::{cors::CorsLayer, services::ServeDir, trace::TraceLayer};
use tower::service_fn;
use tracing_subscriber;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info".into()),
        )
        .init();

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

    let app = Router::new()
        // API routes (take priority)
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
        // Static file serving + SPA fallback via ServeDir
        .fallback_service(
            ServeDir::new(&frontend_dist).fallback(service_fn(
                move |_req: axum::extract::Request<axum::body::Body>| {
                    let index = index_html.clone();
                    async move {
                        match std::fs::read(&index) {
                            Ok(content) => Ok(
                                axum::response::Response::builder()
                                    .status(axum::http::StatusCode::OK)
                                    .header(
                                        axum::http::header::CONTENT_TYPE,
                                        "text/html",
                                    )
                                    .body(axum::body::Body::from(content))
                                    .unwrap(),
                        ),
                            Err(_) => Ok(
                                axum::response::Response::builder()
                                    .status(axum::http::StatusCode::NOT_FOUND)
                                    .header(
                                        axum::http::header::CONTENT_TYPE,
                                        "text/plain",
                                    )
                                    .body(axum::body::Body::from("Not Found".to_string()))
                                    .unwrap(),
                            ),
                        }
                    }
                },
            ))
        )
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http())
        .with_state(root);

    let addr = SocketAddr::from(([0, 0, 0, 0], 8080));
    tracing::info!("Listening on http://{}", addr);

    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
