use axum::{
    body::Body,
    extract::{Path as RoutePath, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
};
use serde_json::Value;
use std::{env, io, path::{Path, PathBuf}};

use crate::{checksum, versioned_json, Guide};

const MAX_INDEX_BYTES: u64 = 256 * 1024;
const MAX_AUDIO_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Clone)]
pub struct Directory(PathBuf);

impl Directory {
    pub fn from_env(demo: &Path) -> io::Result<Option<Self>> {
        let Some(path) = env::var_os("PARK_GUIDE_CONTENT_DIR") else { return Ok(None) };
        let root = PathBuf::from(path).canonicalize()?;
        if !root.is_dir() || root.starts_with(demo) || demo.starts_with(&root) {
            return Err(io::Error::new(io::ErrorKind::InvalidInput,
                "PARK_GUIDE_CONTENT_DIR must be a dedicated directory outside the static guide directory"));
        }
        Ok(Some(Self(root)))
    }

    async fn read(&self, file: &Path, limit: u64) -> io::Result<Vec<u8>> {
        let path = tokio::fs::canonicalize(self.0.join(file)).await?;
        if !path.starts_with(&self.0) {
            return Err(io::Error::from(io::ErrorKind::NotFound));
        }
        let metadata = tokio::fs::metadata(&path).await?;
        if !metadata.is_file() || metadata.len() > limit {
            return Err(io::Error::from(io::ErrorKind::InvalidData));
        }
        let bytes = tokio::fs::read(path).await?;
        if bytes.is_empty() || bytes.len() as u64 > limit {
            return Err(io::Error::from(io::ErrorKind::InvalidData));
        }
        Ok(bytes)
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

pub async fn recording(State(guide): State<Guide>, RoutePath(file): RoutePath<String>) -> Response {
    let Some(directory) = guide.content else { return StatusCode::NOT_FOUND.into_response() };
    let Some(version) = file.strip_suffix(".mp3").filter(|hash| hash.len() == 64 &&
        hash.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f')))
    else { return StatusCode::NOT_FOUND.into_response() };
    let Ok(bytes) = directory.read(&Path::new("audio").join(file.as_str()), MAX_AUDIO_BYTES).await
    else { return StatusCode::NOT_FOUND.into_response() };
    if checksum(&bytes) != version { return StatusCode::SERVICE_UNAVAILABLE.into_response() }
    let length = bytes.len();
    let mut response = Response::new(Body::from(bytes));
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("audio/mpeg"));
    headers.insert(header::CONTENT_LENGTH, HeaderValue::from(length));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("public, max-age=31536000, immutable"));
    response
}
