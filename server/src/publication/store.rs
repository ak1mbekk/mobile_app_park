use super::{invalid, project, MAX_BYTES};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::{SystemTime, UNIX_EPOCH},
};

const STORAGE_VERSION: u32 = 1;
const FILE_NAME: &str = "publication.json";
const MAX_FILE_BYTES: usize = MAX_BYTES + 1024;

#[derive(Clone)]
pub struct Snapshot {
    pub body: Arc<[u8]>,
    pub version: Arc<str>,
    pub synced_at: u64,
}

impl Snapshot {
    pub fn new(body: Vec<u8>, synced_at: u64) -> io::Result<Self> {
        if body.len() > MAX_BYTES {
            return Err(invalid("Public snapshot exceeds limit"));
        }
        Ok(Self {
            version: Arc::from(crate::checksum(&body)),
            body: Arc::from(body),
            synced_at,
        })
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedSnapshot<'a> {
    storage_version: u32,
    last_successful_sync_at_unix_seconds: u64,
    version: &'a str,
    #[serde(borrow)]
    publication: &'a RawValue,
}

#[derive(Clone)]
pub struct Store {
    directory: PathBuf,
    public_dir: PathBuf,
}

impl Store {
    pub fn open(directory: &Path, public_dir: &Path) -> io::Result<Self> {
        let store = Self {
            directory: std::path::absolute(directory)?,
            public_dir: public_dir.to_path_buf(),
        };
        store.check_location()?;
        Ok(store)
    }

    fn ensure_private(&self, directory: &Path) -> io::Result<()> {
        if directory.starts_with(&self.public_dir) {
            return Err(invalid("PARK_GUIDE_STATE_DIR must be outside the static guide directory"));
        }
        Ok(())
    }

    fn check_location(&self) -> io::Result<()> {
        for resolved in self.directory.ancestors().filter_map(|path| path.canonicalize().ok()) {
            self.ensure_private(&resolved)?;
        }
        Ok(())
    }

    fn resolved_directory(&self) -> io::Result<PathBuf> {
        let directory = self.directory.canonicalize()?;
        self.ensure_private(&directory)?;
        Ok(directory)
    }

    pub fn load(&self) -> io::Result<Option<Snapshot>> {
        let path = match self.resolved_directory() {
            Ok(directory) => directory.join(FILE_NAME),
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error),
        };
        match fs::symlink_metadata(&path) {
            Ok(metadata) if metadata.is_file() => {}
            Ok(_) => return Err(invalid("Publication state is not a regular file")),
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error),
        }
        let mut bytes = Vec::new();
        File::open(path)?
            .take((MAX_FILE_BYTES + 1) as u64)
            .read_to_end(&mut bytes)?;
        if bytes.len() > MAX_FILE_BYTES {
            return Err(invalid("Publication state exceeds limit"));
        }
        let saved: SavedSnapshot<'_> = serde_json::from_slice(&bytes)?;
        if saved.storage_version != STORAGE_VERSION {
            return Err(invalid("Unsupported publication state version"));
        }
        let body = saved.publication.get().as_bytes();
        if crate::checksum(body) != saved.version {
            return Err(invalid("Publication state checksum mismatch"));
        }
        // Validate and filter using the current public contract. Older servers may have serialized it differently.
        Snapshot::new(project(body)?, saved.last_successful_sync_at_unix_seconds).map(Some)
    }

    pub fn save(&self, snapshot: &Snapshot) -> io::Result<()> {
        self.check_location()?;
        fs::create_dir_all(&self.directory)?;
        let directory = self.resolved_directory()?;
        let publication: &RawValue = serde_json::from_slice(&snapshot.body)?;
        let saved = SavedSnapshot {
            storage_version: STORAGE_VERSION,
            last_successful_sync_at_unix_seconds: snapshot.synced_at,
            version: &snapshot.version,
            publication,
        };
        let bytes = serde_json::to_vec(&saved)?;
        // A temporary sibling keeps the replacement on the same filesystem.
        static SEQUENCE: AtomicU64 = AtomicU64::new(0);
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let pending = directory.join(format!(
            ".publication-{}-{stamp}-{}.tmp",
            std::process::id(),
            SEQUENCE.fetch_add(1, Ordering::Relaxed),
        ));
        let mut file = OpenOptions::new().write(true).create_new(true).open(&pending)?;
        let result = (|| {
            file.write_all(&bytes)?;
            file.sync_all()?;
            drop(file);
            fs::rename(&pending, directory.join(FILE_NAME))?;
            #[cfg(unix)]
            File::open(&directory)?.sync_all()?;
            Ok(())
        })();
        if result.is_err() {
            let _ = fs::remove_file(pending);
        }
        result
    }
}
