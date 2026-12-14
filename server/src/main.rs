use axum::{
    body::Body,
    extract::{Query, Request, State},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode, Uri},
    middleware::{self, Next},
    response::{IntoResponse, Redirect, Response},
    routing::get,
    Router,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    env, io,
    net::SocketAddr,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};
use tokio::{net::TcpListener, sync::Semaphore};
use tower_http::{cors::CorsLayer, services::ServeFile};

mod content;
mod data;
mod php_catalogue;
mod php_enclosures;
mod php_species_locations;
mod publication;

const GUIDE_SOURCE_HEADER: header::HeaderName = header::HeaderName::from_static("x-park-guide-source");
const LOCATIONS_CHECKED_AT: header::HeaderName = header::HeaderName::from_static("x-park-guide-locations-checked-at");
const RESOURCES: [(&str, &str); 5] = [
    ("catalogue.json", "animals"),
    ("feeding-programme.json", "feedings"),
    ("map-alignment.json", "mapAlignment"),
    ("map-boundaries.json", "enclosures"),
    ("map-guest-paths.json", "visitorPaths"),
];
const VISITOR_FILES: &str = include_str!("visitor-files.txt");
const VISITOR_CSP: &str = include_str!("visitor-csp.txt");
const AR_RELEASE_ASSETS: &str = include_str!("ar-release-assets.txt");

#[derive(Clone)]
struct Guide {
    demo_dir: PathBuf,
    publication: Option<publication::Source>,
    php_catalogue: Option<php_catalogue::Catalogue>,
    php_enclosures: Option<php_enclosures::Outlines>,
    php_species_locations: Option<php_species_locations::Locations>,
    content: Option<content::Directory>,
}

#[derive(Serialize)]
struct Resource {
    id: &'static str,
    href: String,
    version: String,
    bytes: usize,
}

#[derive(Serialize)]
struct Manifest {
    version: String,
    resources: Vec<Resource>,
}

#[derive(Deserialize)]
struct ResourceVersion {
    v: Option<String>,
}

fn checksum(body: &[u8]) -> String {
    format!("{:x}", Sha256::digest(body))
}

fn ar_asset_routes(directory: &Path) -> io::Result<Router<Guide>> {
    let mut routes = Router::new();
    for file in AR_RELEASE_ASSETS.lines() {
        let (stem, extension) = file.rsplit_once('.').ok_or_else(||
            io::Error::new(io::ErrorKind::InvalidData, "Invalid AR asset file name"))?;
        let content_type = match extension {
            "css" => "text/css",
            "js" => "text/javascript",
            _ => return Err(io::Error::new(io::ErrorKind::InvalidData, "Invalid AR asset file extension")),
        };
        let bytes = axum::body::Bytes::from(std::fs::read(directory.join(file))?);
        let version = checksum(&bytes);
        let path = format!("/demo/{stem}.{}.{extension}", &version[..16]);
        routes = routes.route(&path, get(move || {
            let body = bytes.clone();
            async move {
                ([
                    (header::CONTENT_TYPE, content_type),
                    (header::CACHE_CONTROL, "public, max-age=31536000, immutable"),
                ], body)
            }
        }));
    }
    Ok(routes)
}

async fn read_park_resource(
    directory: &Path,
    file: &str,
    php_catalogue: Option<&php_catalogue::Catalogue>,
) -> io::Result<Vec<u8>> {
    let body = tokio::fs::read(directory.join(file)).await?;
    let mut value = serde_json::from_slice(&body)?;
    if !data::valid(file, &value) {
        return Err(io::Error::new(io::ErrorKind::InvalidData, format!("Invalid guide data in {file}")));
    }
    if let Some(source) = php_catalogue.filter(|_| file == "catalogue.json") {
        if source.apply(&mut value).await {
            return Ok(serde_json::to_vec(&value)?);
        }
    }
    Ok(body)
}

fn json_response(body: Vec<u8>, status: StatusCode, cache: &'static str) -> Response {
    let length = body.len();
    let mut response = Response::new(Body::from(body));
    *response.status_mut() = status;
    let headers = response.headers_mut();
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    headers.insert(header::CONTENT_LENGTH, HeaderValue::from(length));
    response
}

fn versioned_json(request: &HeaderMap, body: Vec<u8>, version: &str) -> Response {
    let tag = format!("\"{version}\"");
    let unchanged = request
        .get_all(header::IF_NONE_MATCH)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(','))
        .map(str::trim)
        .any(|value| value == "*" || value.strip_prefix("W/").unwrap_or(value) == tag);

    let mut response = if unchanged {
        let mut response = Response::new(Body::empty());
        *response.status_mut() = StatusCode::NOT_MODIFIED;
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
        response
    } else {
        json_response(body, StatusCode::OK, "no-cache")
    };
    let headers = response.headers_mut();
    headers.insert(
        header::ETAG,
        HeaderValue::from_str(&tag).expect("a quoted SHA-256 is a valid header value"),
    );
    response
}

fn unavailable(error: impl std::fmt::Display) -> Response {
    eprintln!("Guide data unavailable: {error}");
    json_response(
        br#"{"error":"park-data-unavailable"}"#.to_vec(),
        StatusCode::SERVICE_UNAVAILABLE,
        "no-store",
    )
}

async fn check_release(directory: &Path) -> io::Result<()> {
    for file in VISITOR_FILES.lines() {
        let path = directory.join(file);
        let resolved = tokio::fs::canonicalize(&path).await
            .map_err(|error| io::Error::new(error.kind(), format!("{file}: {error}")))?;
        if !resolved.starts_with(directory) {
            return Err(io::Error::new(io::ErrorKind::InvalidData, format!("Visitor file is outside the public directory: {file}")));
        }
        let metadata = tokio::fs::metadata(resolved).await
            .map_err(|error| io::Error::new(error.kind(), format!("{file}: {error}")))?;
        if !metadata.is_file() || metadata.len() == 0 {
            return Err(io::Error::new(io::ErrorKind::InvalidData, format!("Missing release content: {file}")));
        }
    }
    load_manifest(directory, None).await?;
    Ok(())
}

async fn health(State(guide): State<Guide>) -> Response {
    // The full release is validated once at startup. Health stays cheap enough for frequent monitoring.
    for file in ["index.html", "map.html"] {
        match tokio::fs::metadata(guide.demo_dir.join(file)).await {
            Ok(metadata) if metadata.is_file() && metadata.len() > 0 => {},
            _ => return unavailable(format!("Missing visitor page: {file}")),
        }
    }
    let Some(source) = &guide.publication else {
        if let Some(catalogue) = &guide.php_catalogue {
            let mut health = serde_json::json!({
                "status": "ok",
                "source": "park-files",
                "zookeeperAnimals": catalogue.health().await,
            });
            if let Some(outlines) = &guide.php_enclosures {
                health["zookeeperEnclosures"] = outlines.health().await;
            }
            if let Some(locations) = &guide.php_species_locations {
                health["zookeeperSpeciesLocations"] = locations.health().await;
            }
            if ["zookeeperAnimals", "zookeeperEnclosures", "zookeeperSpeciesLocations"]
                .iter().filter_map(|field| health.get(field)).any(|source| source["state"] != "fresh")
            {
                health["status"] = serde_json::json!("degraded");
            }
            return json_response(health.to_string().into_bytes(), StatusCode::OK, "no-store");
        }
        return json_response(br#"{"status":"ok","source":"park-files"}"#.to_vec(), StatusCode::OK, "no-store");
    };
    let state = source.state().await;
    let fresh = state.is_fresh();
    let Some(snapshot) = state.snapshot else {
        let health = serde_json::json!({
            "status": "unavailable",
            "source": "zookeeper",
            "publication": {
                "state": "unavailable",
                "persistence": state.persistence,
                "lastAttemptAtUnixSeconds": state.last_attempt_at,
                "lastError": state.last_error,
            },
            "error": "guide-publication-unavailable",
        });
        return json_response(
            health.to_string().into_bytes(),
            StatusCode::SERVICE_UNAVAILABLE, "no-store",
        );
    };
    let healthy = fresh && state.persistence != publication::Persistence::Failing;
    let health = serde_json::json!({
        "status": if healthy { "ok" } else { "degraded" },
        "source": "zookeeper",
        "publication": {
            "state": if fresh { "fresh" } else { "stale" },
            "persistence": state.persistence,
            "version": snapshot.version.as_ref(),
            "lastAttemptAtUnixSeconds": state.last_attempt_at,
            "lastError": state.last_error,
            "lastSuccessfulSyncAtUnixSeconds": snapshot.synced_at,
            "ageSeconds": publication::unix_seconds().saturating_sub(snapshot.synced_at),
        },
    });
    json_response(health.to_string().into_bytes(), StatusCode::OK, "no-store")
}

async fn load_manifest(
    directory: &Path,
    php_catalogue: Option<&php_catalogue::Catalogue>,
) -> io::Result<Vec<u8>> {
    let mut resources = Vec::with_capacity(RESOURCES.len());
    for (file, id) in RESOURCES {
        let body = read_park_resource(directory, file, php_catalogue).await?;
        let version = checksum(&body);
        resources.push(Resource {
            id,
            href: format!("/demo/{file}?v={version}"),
            version,
            bytes: body.len(),
        });
    }
    let version = checksum(&serde_json::to_vec(&resources)?);
    Ok(serde_json::to_vec(&Manifest { version, resources })?)
}

async fn manifest(State(guide): State<Guide>, request: HeaderMap) -> Response {
    if let Some(source) = &guide.publication {
        let Some(snapshot) = source.current().await else { return publication_unavailable(); };
        let version = snapshot.version.to_string();
        let resources = vec![Resource {
            id: "publication",
            href: format!("/demo/guide-publication.json?v={version}"),
            version: version.clone(),
            bytes: snapshot.body.len(),
        }];
        let manifest = Manifest { version: version.clone(), resources };
        return versioned_json(&request, serde_json::to_vec(&manifest).expect("serialize guide manifest"), &version);
    }
    match load_manifest(&guide.demo_dir, guide.php_catalogue.as_ref()).await {
        Ok(body) => {
            let version = checksum(&body);
            versioned_json(&request, body, &version)
        }
        Err(error) => unavailable(error),
    }
}

fn publication_unavailable() -> Response {
    json_response(br#"{"error":"guide-publication-unavailable"}"#.to_vec(), StatusCode::SERVICE_UNAVAILABLE, "no-store")
}

async fn read_resource(guide: &Guide, file: &str, id: &str) -> io::Result<Vec<u8>> {
    let Some(source) = &guide.publication else {
        return read_park_resource(&guide.demo_dir, file, guide.php_catalogue.as_ref()).await;
    };
    let snapshot = source.current().await.ok_or_else(|| io::Error::other("ZooKeeper publication is not available"))?;
    let data: serde_json::Value = serde_json::from_slice(&snapshot.body)?;
    let value = data.get(id).ok_or_else(|| io::Error::other("Resource missing in ZooKeeper publication"))?;
    Ok(serde_json::to_vec(value)?)
}

async fn public_snapshot(State(guide): State<Guide>, Query(pinned): Query<ResourceVersion>, request: HeaderMap) -> Response {
    let Some(source) = &guide.publication else {
        let mut response = StatusCode::NOT_FOUND.into_response();
        if guide.php_catalogue.is_some() {
            let headers = response.headers_mut();
            headers.insert(GUIDE_SOURCE_HEADER, HeaderValue::from_static("php-catalogue"));
            headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        }
        return response;
    };
    let Some(snapshot) = source.current().await else { return publication_unavailable(); };
    if pinned.v.is_some_and(|expected| expected != snapshot.version.as_ref()) {
        return json_response(br#"{"error":"guide-version-changed"}"#.to_vec(), StatusCode::CONFLICT, "no-store");
    }
    versioned_json(&request, snapshot.body.to_vec(), &snapshot.version)
}

async fn enclosure_outlines(State(guide): State<Guide>, request: HeaderMap) -> Response {
    let Some(source) = &guide.php_enclosures else {
        let mut response = StatusCode::NOT_FOUND.into_response();
        response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        return response;
    };
    let body = source.body().await;
    let version = checksum(&body);
    versioned_json(&request, body, &version)
}

async fn species_locations(State(guide): State<Guide>, request: HeaderMap) -> Response {
    let Some(source) = &guide.php_species_locations else {
        let mut response = StatusCode::NOT_FOUND.into_response();
        response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        return response;
    };
    let Some((body, checked_at)) = source.body().await else {
        return json_response(br#"{"error":"species-locations-unavailable"}"#.to_vec(), StatusCode::SERVICE_UNAVAILABLE, "no-store");
    };
    let version = checksum(&body);
    let mut response = versioned_json(&request, body, &version);
    response.headers_mut().insert(LOCATIONS_CHECKED_AT, HeaderValue::from(checked_at));
    response
}

async fn protect_request(State(slots): State<Arc<Semaphore>>, request: Request, next: Next) -> Response {
    let ar_page = request.uri().path() == "/demo/ar-animals.html";
    let mut response = match slots.try_acquire() {
        Ok(_slot) => match tokio::time::timeout(Duration::from_secs(10), next.run(request)).await {
            Ok(response) => response,
            Err(_) => StatusCode::GATEWAY_TIMEOUT.into_response(),
        },
        Err(_) => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    };
    let headers = response.headers_mut();
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    headers.insert(header::REFERRER_POLICY, HeaderValue::from_static("strict-origin-when-cross-origin"));
    if headers.get(header::CONTENT_TYPE).and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.starts_with("text/html")) {
        let policy = format!("{}; frame-ancestors 'none'", VISITOR_CSP.trim());
        headers.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_str(&policy).expect("valid visitor CSP"));
        let permissions = if ar_page {
            "geolocation=(self), accelerometer=(self), gyroscope=(self), magnetometer=(self), camera=(self), microphone=()"
        } else {
            "geolocation=(self), accelerometer=(self), gyroscope=(self), magnetometer=(self), camera=(), microphone=()"
        };
        headers.insert(header::HeaderName::from_static("permissions-policy"), HeaderValue::from_static(permissions));
    }
    response
}

fn router(guide: Guide, webview_origins: Vec<HeaderValue>, ar_assets: Router<Guide>) -> Router {
    let php_enabled = guide.php_catalogue.is_some();
    let snapshot_cors = CorsLayer::new()
        .allow_origin(webview_origins)
        .allow_methods([Method::GET]);
    let snapshot_cors = if php_enabled {
        snapshot_cors.expose_headers([header::ETAG, GUIDE_SOURCE_HEADER, LOCATIONS_CHECKED_AT])
    } else {
        snapshot_cors.expose_headers([header::ETAG])
    };
    let manifest_route = get(manifest);
    let manifest_route = if php_enabled { manifest_route.layer(snapshot_cors.clone()) } else { manifest_route };
    let mut routes = Router::new()
        .route("/", get(|| async { Redirect::temporary("/demo/index.html") }))
        .route("/demo", get(|uri: Uri| async move {
            let target = uri.query().map_or_else(|| "/demo/".to_owned(), |query| format!("/demo/?{query}"));
            Redirect::permanent(&target)
        }))
        .route_service("/demo/", ServeFile::new(guide.demo_dir.join("index.html")))
        .route("/api/health", get(health))
        .route("/api/v1/guide", manifest_route)
        .merge(Router::new()
            .route("/demo/guide-publication.json", get(public_snapshot))
            .route("/api/v1/enclosure-outlines", get(enclosure_outlines))
            .route("/api/v1/species-locations", get(species_locations))
            .route("/api/v1/transport", get(content::transport))
            .route("/api/v1/audio", get(content::catalogue))
            .route("/api/v1/audio/{file}", get(content::recording))
            .layer(snapshot_cors.clone()));

    for (file, id) in RESOURCES {
        let route = get(move |State(guide): State<Guide>, Query(pinned): Query<ResourceVersion>, request: HeaderMap| async move {
            match read_resource(&guide, file, id).await {
                Ok(body) => {
                    let version = checksum(&body);
                    if pinned.v.is_some_and(|expected| expected != version) {
                        return json_response(br#"{"error":"guide-version-changed"}"#.to_vec(), StatusCode::CONFLICT, "no-store");
                    }
                    versioned_json(&request, body, &version)
                }
                Err(error) => unavailable(error),
            }
        });
        let route = if php_enabled && file == "catalogue.json" { route.layer(snapshot_cors.clone()) } else { route };
        routes = routes.route(&format!("/demo/{file}"), route);
    }

    for file in VISITOR_FILES.lines() {
        if !RESOURCES.iter().any(|(resource, _)| *resource == file) {
            routes = routes.route_service(&format!("/demo/{file}"), ServeFile::new(guide.demo_dir.join(file)));
        }
    }

    routes.merge(ar_assets)
        .layer(middleware::from_fn_with_state(Arc::new(Semaphore::new(64)), protect_request))
        .with_state(guide)
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let address: SocketAddr = env::var("PARK_GUIDE_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:8170".to_owned())
        .parse()?;
    let demo_dir = env::var_os("PARK_GUIDE_DEMO_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("public/demo"))
        .canonicalize()?;
    let webview_origins = env::var("PARK_GUIDE_WEBVIEW_ORIGINS")
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .filter(|origin| !origin.is_empty())
        .map(|origin| {
            let uri: Uri = origin.parse()?;
            if !matches!(uri.scheme_str(), Some("https" | "capacitor")) || uri.host().is_none()
                || uri.authority().is_some_and(|authority| authority.as_str().contains('@'))
                || uri.query().is_some() || !matches!(uri.path(), "" | "/") || origin.ends_with('/') || origin.contains('#')
            {
                return Err(io::Error::new(io::ErrorKind::InvalidInput, "Expected an exact WebView origin without a trailing slash").into());
            }
            Ok(origin.parse::<HeaderValue>()?)
        })
        .collect::<Result<Vec<_>, Box<dyn std::error::Error>>>()?;
    if env::var_os("PARK_GUIDE_ZOOKEEPER_PHP_URL").is_some()
        && env::var_os("PARK_GUIDE_ZOOKEEPER_EXPORT_URL").is_some()
    {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Configure either the ZooKeeper PHP catalogue or the ZooKeeper publication").into());
    }
    check_release(&demo_dir).await?;
    let ar_assets = ar_asset_routes(&demo_dir)?;
    let content = content::Directory::from_env(&demo_dir)?;
    let publication = publication::Source::from_env(&demo_dir)?;
    let php_catalogue = php_catalogue::Catalogue::from_env()?;
    let php_enclosures = php_enclosures::Outlines::from_env(php_catalogue.as_ref(), &demo_dir)?;
    let php_species_locations = php_species_locations::Locations::from_env(php_catalogue.as_ref(), &demo_dir)?;
    if let Some(source) = publication.clone() {
        tokio::spawn(source.poll());
    }
    if let Some(source) = php_catalogue.clone() {
        tokio::spawn(source.poll(php_species_locations.clone()));
    }
    if let Some(source) = php_enclosures.clone() {
        tokio::spawn(source.poll());
    }

    let listener = TcpListener::bind(address).await?;
    println!("Park guide server listening on http://{}", listener.local_addr()?);
    axum::serve(listener, router(Guide { demo_dir, publication, php_catalogue, php_enclosures, php_species_locations, content }, webview_origins, ar_assets))
        .with_graceful_shutdown(shutdown())
        .await?;
    Ok(())
}

async fn shutdown() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        match signal(SignalKind::terminate()) {
            Ok(mut terminate) => {
                tokio::select! {
                    _ = tokio::signal::ctrl_c() => {},
                    _ = terminate.recv() => {},
                }
                return;
            }
            Err(error) => eprintln!("Could not register SIGTERM: {error}"),
        }
    }
    if let Err(error) = tokio::signal::ctrl_c().await {
        eprintln!("Could not register Ctrl+C: {error}");
        std::future::pending::<()>().await;
    }
}
