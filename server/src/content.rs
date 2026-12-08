use axum::{
    body::Body,
    extract::{Path as RoutePath, Request, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{collections::HashMap, env, fs::Metadata, io, path::{Path, PathBuf}, sync::Arc, time::SystemTime};
use tokio::{fs::File, io::AsyncReadExt, sync::Mutex};
use tower_http::services::ServeFile;

use crate::{checksum, versioned_json, Guide};

const MAX_INDEX_BYTES: u64 = 256 * 1024;
const MAX_AUDIO_BYTES: u64 = 16 * 1024 * 1024;
const MAX_VERIFIED_FILES: usize = 256;

#[derive(Clone)]
pub struct Directory {
    root: PathBuf,
    verified_audio: Arc<Mutex<HashMap<String, (u64, SystemTime)>>>,
}

impl Directory {
    pub fn from_env(demo: &Path) -> io::Result<Option<Self>> {
        let Some(path) = env::var_os("PARK_GUIDE_CONTENT_DIR") else { return Ok(None) };
        let root = PathBuf::from(path).canonicalize()?;
        if !root.is_dir() || root.starts_with(demo) || demo.starts_with(&root) {
            return Err(io::Error::new(io::ErrorKind::InvalidInput,
                "PARK_GUIDE_CONTENT_DIR must be a dedicated directory outside the static guide directory"));
        }
        Ok(Some(Self { root, verified_audio: Arc::default() }))
    }

    async fn resolve(&self, file: &Path, limit: u64) -> io::Result<(PathBuf, Metadata)> {
        let path = tokio::fs::canonicalize(self.root.join(file)).await?;
        if !path.starts_with(&self.root) {
            return Err(io::Error::from(io::ErrorKind::NotFound));
        }
        let metadata = tokio::fs::metadata(&path).await?;
        if !metadata.is_file() || metadata.len() == 0 || metadata.len() > limit {
            return Err(io::Error::from(io::ErrorKind::InvalidData));
        }
        Ok((path, metadata))
    }

    async fn read(&self, file: &Path, limit: u64) -> io::Result<Vec<u8>> {
        let (path, _) = self.resolve(file, limit).await?;
        let bytes = tokio::fs::read(path).await?;
        if bytes.is_empty() || bytes.len() as u64 > limit {
            return Err(io::Error::from(io::ErrorKind::InvalidData));
        }
        Ok(bytes)
    }

    async fn verify_audio(&self, path: &Path, metadata: &Metadata, version: &str) -> io::Result<()> {
        let stamp = metadata.modified().ok().map(|modified| (metadata.len(), modified));
        let mut verified = self.verified_audio.lock().await;
        if stamp.is_some_and(|stamp| verified.get(version) == Some(&stamp)) {
            return Ok(());
        }

        let mut stream = File::open(path).await?.take(MAX_AUDIO_BYTES + 1);
        let mut hasher = Sha256::new();
        let mut bytes = 0;
        let mut buffer = [0; 16 * 1024];
        loop {
            let count = stream.read(&mut buffer).await?;
            if count == 0 { break; }
            bytes += count as u64;
            hasher.update(&buffer[..count]);
        }
        if bytes != metadata.len() || format!("{:x}", hasher.finalize()) != version {
            return Err(io::Error::from(io::ErrorKind::InvalidData));
        }
        if let Some(stamp) = stamp {
            if verified.len() >= MAX_VERIFIED_FILES { verified.clear(); }
            verified.insert(version.to_owned(), stamp);
        }
        Ok(())
    }
}

async fn index(guide: Guide, request: HeaderMap, file: &str, required: &[&str]) -> Response {
    let Some(directory) = guide.content else { return StatusCode::NOT_FOUND.into_response() };
    let body = match directory.read(Path::new(file), MAX_INDEX_BYTES).await {
        Ok(body) => body,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return StatusCode::NOT_FOUND.into_response(),
        Err(_) => return StatusCode::SERVICE_UNAVAILABLE.into_response(),
    };
    let valid = serde_json::from_slice::<Value>(&body).is_ok_and(|value| {
        value["schema"] == 1 && value["revision"].as_u64().is_some_and(|revision| (1..(1 << 53)).contains(&revision))
            && required.iter().all(|field| value.get(field).is_some_and(|value| !value.is_null()))
    });
    if !valid { return StatusCode::SERVICE_UNAVAILABLE.into_response() }
    let revision = checksum(&body);
    versioned_json(&request, body, &revision)
}

pub async fn transport(State(guide): State<Guide>, request: HeaderMap) -> Response {
    index(guide, request, "transport.json", &["parkings", "stops", "roads", "departures"]).await
}

pub async fn catalogue(State(guide): State<Guide>, request: HeaderMap) -> Response {
    index(guide, request, "audio.json", &["tracks"]).await
}

pub async fn recording(State(guide): State<Guide>, RoutePath(file): RoutePath<String>, request: Request) -> Response {
    let Some(directory) = guide.content else { return StatusCode::NOT_FOUND.into_response() };
    let Some(version) = file.strip_suffix(".mp3").filter(|hash| hash.len() == 64 &&
        hash.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f')))
    else { return StatusCode::NOT_FOUND.into_response() };
    let Ok((path, metadata)) = directory.resolve(&Path::new("audio").join(file.as_str()), MAX_AUDIO_BYTES).await
    else { return StatusCode::NOT_FOUND.into_response() };
    if directory.verify_audio(&path, &metadata, version).await.is_err() {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    let Ok(response) = ServeFile::new(path).try_call(request).await
    else { return StatusCode::SERVICE_UNAVAILABLE.into_response() };
    let mut response = response.map(Body::new);
    if response.status().is_success() {
        let headers = response.headers_mut();
        headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("audio/mpeg"));
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("public, max-age=31536000, immutable"));
    }
    response
}
