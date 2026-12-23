use std::{env, net::SocketAddr};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let url = env::var("DATABASE_URL").map_err(|_| "Falta DATABASE_URL (consulta backend/README.md)")?;
    let port: u16 = env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8080);
    let db = bullet_storm_backend::connect(&url).await?;
    let google = bullet_storm_backend::google::Config::from_env();
    println!("Acceso con Google: {}", if google.is_some() { "activado" } else { "desactivado" });
    let app = bullet_storm_backend::router(db, &env::var("ALLOWED_ORIGINS").unwrap_or_default(), env::var("CLIENT_IP_HEADER").ok().filter(|h| !h.is_empty()), google, env::var("ADMIN_CLAVE").ok());
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
    println!("API de cuentas en el puerto {port}");
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(stop()).await?;
    Ok(())
}

async fn stop() {
    #[cfg(unix)]
    {
        let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("signal");
        tokio::select! { _ = term.recv() => {}, _ = tokio::signal::ctrl_c() => {} }
    }
    #[cfg(not(unix))]
    let _ = tokio::signal::ctrl_c().await;
}
