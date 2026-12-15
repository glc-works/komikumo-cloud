use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::RwLock;

pub const MAX_MEDIA_BYTES: usize = 6 * 1024 * 1024; // 6 MiB per image page / cover

#[derive(Debug)]
pub enum MediaError {
    TooLarge,
    NotFound,
    Io,
}

impl From<std::io::Error> for MediaError {
    fn from(value: std::io::Error) -> Self {
        tracing::error!(error = %value, "creator media IO error");
        Self::Io
    }
}

/// Validates image file signatures via magic bytes so non-image payloads cannot be uploaded.
pub fn detect_image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Some("image/jpeg");
    }
    if bytes.len() >= 8 && bytes[0..8] == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] {
        return Some("image/png");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") {
        return Some("image/gif");
    }
    if bytes.len() >= 12
        && &bytes[4..8] == b"ftyp"
        && (&bytes[8..12] == b"avif" || &bytes[8..12] == b"avis")
    {
        return Some("image/avif");
    }
    None
}

pub fn is_valid_asset_id(asset_id: &str) -> bool {
    let Some(hex) = asset_id.strip_prefix("ast_") else {
        return false;
    };
    hex.len() == 32 && hex.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Storage abstraction for creator covers and chapter pages.
/// Uses local persistent volume (`CREATOR_MEDIA_DIR`) in Server Hub Docker Compose,
/// or in-memory store in tests; structured cleanly for future S3/R2 backend addition.
pub enum MediaStore {
    Disk(PathBuf),
    Memory(RwLock<HashMap<String, (String, Vec<u8>)>>),
}

impl MediaStore {
    pub fn from_env() -> Result<Self, std::io::Error> {
        match std::env::var("CREATOR_MEDIA_DIR")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
        {
            Some(dir) => Self::disk(PathBuf::from(dir)),
            None => Ok(Self::memory()),
        }
    }

    pub fn disk(root: PathBuf) -> Result<Self, std::io::Error> {
        std::fs::create_dir_all(&root)?;
        Ok(Self::Disk(root))
    }

    pub fn memory() -> Self {
        Self::Memory(RwLock::new(HashMap::new()))
    }

    pub async fn put(
        &self,
        asset_id: &str,
        content_type: &str,
        bytes: Vec<u8>,
    ) -> Result<(), MediaError> {
        if !is_valid_asset_id(asset_id) {
            return Err(MediaError::NotFound);
        }
        if bytes.len() > MAX_MEDIA_BYTES {
            return Err(MediaError::TooLarge);
        }
        match self {
            Self::Disk(root) => {
                let prefix = &asset_id[4..6];
                let subdir = root.join(prefix);
                tokio::fs::create_dir_all(&subdir).await?;
                let path = subdir.join(asset_id);
                let meta_path = subdir.join(format!("{asset_id}.ct"));
                tokio::fs::write(&path, &bytes).await?;
                tokio::fs::write(&meta_path, content_type.as_bytes()).await?;
                Ok(())
            }
            Self::Memory(map) => {
                let mut guard = map.write().expect("media store lock");
                guard.insert(asset_id.to_string(), (content_type.to_string(), bytes));
                Ok(())
            }
        }
    }

    pub async fn get(&self, asset_id: &str) -> Result<(String, Vec<u8>), MediaError> {
        if !is_valid_asset_id(asset_id) {
            return Err(MediaError::NotFound);
        }
        match self {
            Self::Disk(root) => {
                let prefix = &asset_id[4..6];
                let subdir = root.join(prefix);
                let path = subdir.join(asset_id);
                let meta_path = subdir.join(format!("{asset_id}.ct"));
                let bytes = tokio::fs::read(&path).await.map_err(|err| {
                    if err.kind() == std::io::ErrorKind::NotFound {
                        MediaError::NotFound
                    } else {
                        MediaError::from(err)
                    }
                })?;
                let ct = tokio::fs::read_to_string(&meta_path)
                    .await
                    .ok()
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .or_else(|| detect_image_mime(&bytes).map(str::to_string))
                    .unwrap_or_else(|| "application/octet-stream".to_string());
                Ok((ct, bytes))
            }
            Self::Memory(map) => {
                let guard = map.read().expect("media store lock");
                guard.get(asset_id).cloned().ok_or(MediaError::NotFound)
            }
        }
    }
}
