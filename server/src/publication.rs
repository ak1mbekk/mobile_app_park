use crate::data;
use reqwest::{header::HeaderValue, redirect::Policy, Client, Url};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashSet, env, io, path::{Path, PathBuf}, sync::Arc, time::{Duration, SystemTime, UNIX_EPOCH}};
use tokio::{sync::RwLock, time::Instant};

mod store;
pub use store::Snapshot;
use store::Store;

const MAX_BYTES: usize = 4 * 1024 * 1024;
const FRESHNESS_WINDOW: Duration = Duration::from_secs(3 * 60);

#[derive(Clone)]
pub struct Source(Arc<Upstream>);

struct Upstream {
    client: Client,
    url: Url,
    key: HeaderValue,
    store: Store,
    state: RwLock<State>,
}

#[derive(Clone)]
pub struct State {
    pub snapshot: Option<Snapshot>,
    fresh_until: Option<Instant>,
    pub persistence: Persistence,
    pub last_attempt_at: Option<u64>,
    pub last_error: Option<RefreshError>,
}

impl State {
    pub fn is_fresh(&self) -> bool {
        self.fresh_until.is_some_and(|deadline| Instant::now() < deadline)
    }

    fn record_attempt(&mut self, error: Option<RefreshError>) {
        self.last_attempt_at = Some(unix_seconds());
        self.last_error = error;
        self.fresh_until = error.is_none().then(|| Instant::now() + FRESHNESS_WINDOW);
    }
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum RefreshError {
    RequestFailed,
    HttpStatus,
    InvalidSnapshot,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Persistence {
    Pending,
    Ok,
    Failing,
}

pub fn unix_seconds() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Publication {
    animals: Vec<Animal>,
    places: Vec<Place>,
    map_alignment: Value,
    enclosures: Value,
    visitor_paths: Value,
    feedings: Value,
}

#[derive(Deserialize, Serialize)]
struct Animal {
    slug: String,
    name: String,
    category: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    scientific: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    thumbnail: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Place {
    zone: u8,
    id: String,
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    geo: Option<[f64; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    service: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    detail: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    audio_story: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    legacy_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    species: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    keywords: Vec<String>,
}

fn invalid(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

fn identifier(id: &str) -> bool {
    !id.is_empty() && id.len() <= 120 &&
      id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
}

fn asset(path: &str) -> bool {
    path.strip_prefix("assets/").is_some_and(|path| path.split('/').all(|part|
        identifier(part) && !matches!(part, "." | "..")))
}

fn keep_fields(value: &mut Value, fields: &[&str]) {
    if let Some(object) = value.as_object_mut() {
        object.retain(|key, _| fields.contains(&key.as_str()));
    }
}

fn public_feedings(rows: &mut Value, slugs: &HashSet<&str>) {
    if let Some(rows) = rows.as_array_mut() {
        for row in rows {
            keep_fields(row, &["id", "zone", "place", "start", "end", "name", "status", "species"]);
            if let Some(object) = row.as_object_mut() {
                let species = object.get("species").and_then(|value| {
                    value.as_str().filter(|slug| slugs.contains(slug)).or_else(|| {
                        value.as_array()?.iter().filter_map(Value::as_str)
                            .find(|slug| slugs.contains(slug))
                    })
                }).map(str::to_owned);
                if let Some(slug) = species {
                    object.insert("species".to_owned(), Value::String(slug));
                } else {
                    object.remove("species");
                }
            }
        }
    }
}

fn project(body: &[u8]) -> io::Result<Vec<u8>> {
    let mut publication: Publication = serde_json::from_slice(body)?;
    let mut slugs = HashSet::new();
    if publication.animals.is_empty() || publication.animals.iter().any(|animal|
        !identifier(&animal.slug) || !slugs.insert(animal.slug.as_str()) ||
        animal.name.trim().is_empty() || animal.category.trim().is_empty() ||
        animal.thumbnail.as_deref().is_some_and(|path| !asset(path))
    ) { return Err(invalid("Invalid public animal catalog")); }

    let mut ids = HashSet::new();
    if publication.places.is_empty() || publication.places.iter().any(|place|
        !matches!(place.zone, 1 | 2) || !identifier(&place.id) ||
        !ids.insert((place.zone, place.id.as_str())) || place.name.trim().is_empty() ||
        place.legacy_id.as_deref().is_some_and(|id| !identifier(id)) ||
        place.species.iter().any(|slug| !slugs.contains(slug.as_str())) ||
        place.geo.is_some_and(|[lng, lat]| !(-180.0..=180.0).contains(&lng) || !(-90.0..=90.0).contains(&lat))
    ) { return Err(invalid("Invalid public map places")); }

    keep_fields(&mut publication.map_alignment, &["raster", "revision", "centerX", "centerY", "scale", "angle"]);
    keep_fields(&mut publication.enclosures, &["raster", "revision", "enclosures", "schematic", "segments"]);
    keep_fields(&mut publication.visitor_paths, &["revision", "paths"]);
    if let Some(paths) = publication.visitor_paths.get_mut("paths").and_then(Value::as_array_mut) {
        for path in paths { keep_fields(path, &["id", "zone", "name", "status", "points"]); }
    }
    keep_fields(&mut publication.feedings, &["verifiedOn", "daily", "byDate"]);
    if let Some(daily) = publication.feedings.get_mut("daily") { public_feedings(daily, &slugs); }
    if let Some(dates) = publication.feedings.get_mut("byDate").and_then(Value::as_object_mut) {
        for rows in dates.values_mut() { public_feedings(rows, &slugs); }
    }
    for (name, value) in [
        ("map-alignment.json", &publication.map_alignment),
        ("map-boundaries.json", &publication.enclosures),
        ("map-guest-paths.json", &publication.visitor_paths),
        ("feeding-programme.json", &publication.feedings)
    ] {
        if !data::valid(name, value) { return Err(invalid("Invalid visitor publication")); }
    }
    Ok(serde_json::to_vec(&publication)?)
}

impl Source {
    pub fn from_env(public_dir: &Path) -> Result<Option<Self>, Box<dyn std::error::Error>> {
        let Ok(endpoint) = env::var("PARK_GUIDE_ZOOKEEPER_EXPORT_URL") else { return Ok(None); };
        let url = Url::parse(&endpoint).map_err(|_| invalid("Invalid ZooKeeper export URL"))?;
        let local = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
        if (url.scheme() != "https" && !(local && url.scheme() == "http")) ||
            url.host_str().is_none() || !url.username().is_empty() || url.password().is_some() || url.fragment().is_some()
        { return Err(invalid("Use HTTPS for the ZooKeeper export").into()); }
        let token = env::var("PARK_GUIDE_ZOOKEEPER_READ_KEY")
            .map_err(|_| invalid("Missing ZooKeeper read key"))?;
        if token.trim().is_empty() { return Err(invalid("Missing ZooKeeper read key").into()); }
        let mut key = HeaderValue::from_str(&token).map_err(|_| invalid("Invalid ZooKeeper read key"))?;
        key.set_sensitive(true);
        let client = Client::builder().redirect(Policy::none()).timeout(Duration::from_secs(8)).build()?;
        let directory = env::var_os("PARK_GUIDE_STATE_DIR").map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(".park-guide-state"));
        let store = Store::open(&directory, public_dir)?;
        let (snapshot, persistence) = match store.load() {
            Ok(Some(snapshot)) => (Some(snapshot), Persistence::Ok),
            Ok(None) => (None, Persistence::Pending),
            Err(error) => {
                eprintln!("Could not restore the visitor publication: {error}");
                (None, Persistence::Failing)
            }
        };
        let state = RwLock::new(State {
            snapshot, fresh_until: None, persistence, last_attempt_at: None, last_error: None,
        });
        Ok(Some(Self(Arc::new(Upstream { client, url, key, store, state }))))
    }

    pub async fn state(&self) -> State {
        self.0.state.read().await.clone()
    }

    pub async fn current(&self) -> Option<Snapshot> {
        self.0.state.read().await.snapshot.clone()
    }

    async fn fetch_snapshot(&self) -> Result<Snapshot, RefreshError> {
        let mut response = self.0.client.get(self.0.url.clone()).header("X-API-Key", self.0.key.clone())
            .send().await.map_err(|_| RefreshError::RequestFailed)?;
        if !response.status().is_success() {
            return Err(RefreshError::HttpStatus);
        }
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| RefreshError::RequestFailed)? {
            if body.len() + chunk.len() > MAX_BYTES {
                return Err(RefreshError::InvalidSnapshot);
            }
            body.extend_from_slice(&chunk);
        }
        let projected = project(&body).map_err(|_| RefreshError::InvalidSnapshot)?;
        Snapshot::new(projected, unix_seconds()).map_err(|_| RefreshError::InvalidSnapshot)
    }

    async fn publish(&self, snapshot: Snapshot) {
        {
            let mut state = self.0.state.write().await;
            state.snapshot = Some(snapshot.clone());
            state.record_attempt(None);
            if state.persistence != Persistence::Failing {
                state.persistence = Persistence::Pending;
            }
        }

        let store = self.0.store.clone();
        let saved = tokio::task::spawn_blocking(move || store.save(&snapshot))
            .await.map_err(io::Error::other).and_then(|result| result);
        let persistence = match saved {
            Ok(()) => Persistence::Ok,
            Err(error) => {
                eprintln!("Could not persist the visitor publication: {error}");
                Persistence::Failing
            }
        };
        self.0.state.write().await.persistence = persistence;
    }

    pub async fn poll(self) {
        loop {
            match self.fetch_snapshot().await {
                Ok(snapshot) => self.publish(snapshot).await,
                Err(error) => {
                    self.0.state.write().await.record_attempt(Some(error));
                    eprintln!("Visitor publication refresh did not complete: {error:?}");
                }
            }
            tokio::time::sleep(Duration::from_secs(60)).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::to_bytes, extract::{Query, State as AxumState}, http::{header, HeaderMap, StatusCode}};
    use std::fs;

    fn snapshot(name: &str) -> Snapshot {
        let body = serde_json::json!({
            "animals": [{ "slug": "karakal", "name": name, "category": "Млекопитающие" }],
            "places": [{ "zone": 1, "id": "40.2", "name": "Каракал", "species": ["karakal"] }],
            "mapAlignment": {
                "raster": "enclosures-2064x2369", "revision": 1,
                "centerX": 0, "centerY": 0, "scale": 1, "angle": 0,
            },
            "enclosures": { "raster": "enclosures-2064x2369", "revision": 1, "enclosures": {} },
            "visitorPaths": { "revision": 1, "paths": [] },
            "feedings": { "verifiedOn": "2026-11-26", "daily": [], "byDate": {} },
        });
        Snapshot::new(project(body.to_string().as_bytes()).unwrap(), unix_seconds()).unwrap()
    }

    fn test_directory() -> PathBuf {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let root = env::temp_dir().join(format!("park-guide-persistence-{}-{stamp}", std::process::id()));
        fs::create_dir(&root).unwrap();
        root
    }

    fn test_source(directory: &Path, public: &Path) -> Source {
        Source(Arc::new(Upstream {
            client: Client::new(),
            url: "http://127.0.0.1/".parse().unwrap(),
            key: HeaderValue::from_static("fixture"),
            store: Store::open(directory, &public.canonicalize().unwrap()).unwrap(),
            state: RwLock::new(State {
                snapshot: None, fresh_until: None, persistence: Persistence::Pending,
                last_attempt_at: None, last_error: None,
            }),
        }))
    }

    #[tokio::test]
    async fn publication_stays_fresh_and_retries_when_storage_recovers() {
        let root = test_directory();
        let public = root.join("public");
        fs::create_dir(&public).unwrap();
        let directory = root.join("state");
        let backup = root.join("previous-state");
        let source = test_source(&directory, &public);
        let store = &source.0.store;
        let first = snapshot("Каракал");
        source.publish(first.clone()).await;
        assert_eq!(source.state().await.persistence, Persistence::Ok);

        fs::rename(&directory, &backup).unwrap();
        fs::write(&directory, b"storage unavailable").unwrap();
        let second = snapshot("Каракал из новой выгрузки");
        source.publish(second.clone()).await;
        let state = source.state().await;
        assert!(state.is_fresh());
        assert_eq!(state.persistence, Persistence::Failing);
        assert_eq!(state.snapshot.unwrap().version, second.version);

        fs::remove_file(&directory).unwrap();
        fs::rename(&backup, &directory).unwrap();
        assert_eq!(store.load().unwrap().unwrap().version, first.version);
        source.publish(second.clone()).await;
        assert_eq!(source.state().await.persistence, Persistence::Ok);
        assert_eq!(store.load().unwrap().unwrap().version, second.version);

        fs::remove_file(directory.join("publication.json")).unwrap();
        fs::remove_dir(directory).unwrap();
        fs::remove_dir(public).unwrap();
        fs::remove_dir(root).unwrap();
    }

    #[tokio::test(start_paused = true)]
    async fn snapshot_becomes_stale_without_another_poll_and_stays_available() {
        let root = test_directory();
        let demo_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../public/demo");
        let source = test_source(&root, &demo_dir);
        let guide = crate::Guide { demo_dir, publication: Some(source.clone()), php_catalogue: None, php_enclosures: None, php_species_locations: None, content: None };
        let publication = snapshot("Каракал");
        source.publish(publication.clone()).await;

        tokio::time::advance(Duration::from_secs(179)).await;
        let response = crate::health(AxumState(guide.clone())).await;
        assert_eq!(response.status(), StatusCode::OK);
        let health: Value = serde_json::from_slice(&to_bytes(response.into_body(), 4096).await.unwrap()).unwrap();
        assert_eq!(health["publication"]["state"], "fresh");

        tokio::time::advance(Duration::from_secs(1)).await;
        let response = crate::health(AxumState(guide.clone())).await;
        assert_eq!(response.status(), StatusCode::OK);
        let health: Value = serde_json::from_slice(&to_bytes(response.into_body(), 4096).await.unwrap()).unwrap();
        assert_eq!(health["status"], "degraded");
        assert_eq!(health["publication"]["state"], "stale");
        assert_eq!(health["publication"]["persistence"], "ok");

        let stale = crate::public_snapshot(AxumState(guide.clone()), Query(crate::ResourceVersion { v: None }), HeaderMap::new()).await;
        assert_eq!(stale.status(), StatusCode::OK);
        let etag = stale.headers()[header::ETAG].clone();
        assert_eq!(etag.to_str().unwrap(), format!("\"{}\"", publication.version));
        let body = to_bytes(stale.into_body(), MAX_BYTES).await.unwrap();
        assert_eq!(body.as_ref(), publication.body.as_ref());

        let mut conditional = HeaderMap::new();
        conditional.insert(header::IF_NONE_MATCH, etag);
        let unchanged = crate::public_snapshot(AxumState(guide), Query(crate::ResourceVersion { v: None }), conditional).await;
        assert_eq!(unchanged.status(), StatusCode::NOT_MODIFIED);

        source.0.state.write().await.record_attempt(Some(RefreshError::InvalidSnapshot));
        source.publish(publication).await;
        let state = source.state().await;
        assert!(state.is_fresh());
        assert!(state.last_error.is_none());
        fs::remove_file(root.join("publication.json")).unwrap();
        fs::remove_dir(root).unwrap();
    }
}
