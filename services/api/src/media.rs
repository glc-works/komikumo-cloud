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

pub const MAX_MIRRORED_COVER_BYTES: usize = 2 * 1024 * 1024; // 2 MiB max for mirrored catalog covers

const MIRRORABLE_COVER_HOSTS: &[&str] = &[
    "s4.anilist.co",
    "cdn.myanimelist.net",
    "media.kitsu.app",
    "media.kitsu.io",
    "uploads.mangadex.org",
];

pub fn is_valid_cover_id(cover_id: &str) -> bool {
    let Some(hex) = cover_id.strip_prefix("cov_") else {
        return false;
    };
    hex.len() == 32 && hex.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Deterministic 128-bit FNV-1a ID so identical upstream cover URLs deduplicate on disk.
pub fn cover_id_for_url(url: &str) -> String {
    const FNV_OFFSET: u128 = 0x6c62_272e_07bb_0142_62b8_2175_6295_c58d;
    const FNV_PRIME: u128 = 0x0000_0000_0100_0000_0000_0000_0000_013b;
    let mut hash = FNV_OFFSET;
    for byte in url.as_bytes() {
        hash ^= *byte as u128;
        hash = hash.wrapping_mul(FNV_PRIME);
    }
    format!("cov_{hash:032x}")
}

pub fn is_mirrorable_upstream_cover_url(raw_url: &str) -> bool {
    let Some(rest) = raw_url.strip_prefix("https://") else {
        return false;
    };
    let Some(host_port) = rest.split(['/', '?', '#']).next() else {
        return false;
    };
    let host = host_port
        .split(':')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    if host.is_empty() {
        return false;
    }
    MIRRORABLE_COVER_HOSTS
        .iter()
        .any(|allowed| host == *allowed || host.ends_with(&format!(".{allowed}")))
}

pub fn is_valid_asset_id(asset_id: &str) -> bool {
    let Some(hex) = asset_id.strip_prefix("ast_") else {
        return false;
    };
    hex.len() == 32 && hex.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Storage abstraction for creator media and self-hosted catalog covers.
/// Supports local disk (`CREATOR_MEDIA_DIR`), S3/R2 object storage (`MEDIA_S3_ENDPOINT` +
/// `MEDIA_S3_BUCKET` + credentials, with optional disk read fallback during migration), or
/// in-memory storage for tests.
pub enum MediaStore {
    Disk(PathBuf),
    S3(Box<S3MediaBackend>),
    Memory(RwLock<HashMap<String, (String, Vec<u8>)>>),
}

pub struct S3MediaBackend {
    client: reqwest::Client,
    endpoint: String,
    bucket: String,
    region: String,
    prefix: String,
    access_key_id: String,
    secret_access_key: String,
    public_base_url: Option<String>,
    disk_fallback: Option<PathBuf>,
}

impl S3MediaBackend {
    pub fn from_env() -> Result<Option<Self>, std::io::Error> {
        let env_nonempty = |k: &str| {
            std::env::var(k)
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        };
        let (Some(endpoint), Some(bucket), Some(access_key_id), Some(secret_access_key)) = (
            env_nonempty("MEDIA_S3_ENDPOINT"),
            env_nonempty("MEDIA_S3_BUCKET"),
            env_nonempty("MEDIA_S3_ACCESS_KEY_ID"),
            env_nonempty("MEDIA_S3_SECRET_ACCESS_KEY"),
        ) else {
            return Ok(None);
        };
        let region = env_nonempty("MEDIA_S3_REGION").unwrap_or_else(|| "auto".to_string());
        let prefix = env_nonempty("MEDIA_S3_PREFIX")
            .map(|p| p.trim_matches('/').to_string())
            .unwrap_or_default();
        let public_base_url =
            env_nonempty("MEDIA_PUBLIC_BASE_URL").map(|u| u.trim_end_matches('/').to_string());
        let disk_fallback = env_nonempty("CREATOR_MEDIA_DIR").map(PathBuf::from);
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(15))
            .user_agent("komikumo-api/0.2 (+https://komikumo.com)")
            .build()
            .map_err(|e| std::io::Error::other(e.to_string()))?;

        Ok(Some(Self {
            client,
            endpoint: endpoint.trim_end_matches('/').to_string(),
            bucket,
            region,
            prefix,
            access_key_id,
            secret_access_key,
            public_base_url,
            disk_fallback,
        }))
    }

    fn object_key(&self, rel_key: &str) -> String {
        let rel = rel_key.trim_start_matches('/');
        if self.prefix.is_empty() {
            rel.to_string()
        } else {
            format!("{}/{rel}", self.prefix)
        }
    }

    fn object_url(&self, key: &str) -> Result<url::Url, MediaError> {
        let mut parsed = url::Url::parse(&self.endpoint).map_err(|_| MediaError::Io)?;
        {
            let mut segs = parsed.path_segments_mut().map_err(|_| MediaError::Io)?;
            segs.pop_if_empty();
            segs.push(&self.bucket);
            for part in key.split('/').filter(|p| !p.is_empty()) {
                segs.push(part);
            }
        }
        Ok(parsed)
    }

    fn public_url_for_key(&self, rel_key: &str) -> Option<String> {
        let base = self.public_base_url.as_deref()?;
        Some(format!("{base}/{}", self.object_key(rel_key)))
    }

    async fn put_object(
        &self,
        rel_key: &str,
        content_type: &str,
        bytes: Vec<u8>,
    ) -> Result<(), MediaError> {
        let key = self.object_key(rel_key);
        let url = self.object_url(&key)?;
        let (amz_date, payload_hash, auth_header) = sign_s3_v4(
            "PUT",
            &url,
            &bytes,
            &self.access_key_id,
            &self.secret_access_key,
            &self.region,
            current_utc_iso8601_basic(),
        );
        let resp = self
            .client
            .put(url)
            .header("x-amz-date", amz_date)
            .header("x-amz-content-sha256", payload_hash)
            .header("authorization", auth_header)
            .header("content-type", content_type)
            .header("cache-control", "public, max-age=31536000, immutable")
            .body(bytes)
            .send()
            .await
            .map_err(|e| {
                tracing::error!(error = %e, key = %key, "S3 media PUT error");
                MediaError::Io
            })?;
        if !resp.status().is_success() {
            tracing::error!(status = %resp.status(), key = %key, "S3 media PUT rejected");
            return Err(MediaError::Io);
        }
        Ok(())
    }

    async fn delete_object(&self, rel_key: &str) -> Result<(), MediaError> {
        let key = self.object_key(rel_key);
        let url = self.object_url(&key)?;
        let (amz_date, payload_hash, auth_header) = sign_s3_v4(
            "DELETE",
            &url,
            &[],
            &self.access_key_id,
            &self.secret_access_key,
            &self.region,
            current_utc_iso8601_basic(),
        );
        let resp = self
            .client
            .delete(url)
            .header("x-amz-date", amz_date)
            .header("x-amz-content-sha256", payload_hash)
            .header("authorization", auth_header)
            .send()
            .await
            .map_err(|e| {
                tracing::error!(error = %e, key = %key, "S3 media DELETE error");
                MediaError::Io
            })?;
        if !resp.status().is_success() && resp.status() != reqwest::StatusCode::NOT_FOUND {
            tracing::error!(status = %resp.status(), key = %key, "S3 media DELETE rejected");
            return Err(MediaError::Io);
        }
        Ok(())
    }

    async fn head_object(&self, rel_key: &str) -> bool {
        let key = self.object_key(rel_key);
        let Ok(url) = self.object_url(&key) else {
            return false;
        };
        let (amz_date, payload_hash, auth_header) = sign_s3_v4(
            "HEAD",
            &url,
            &[],
            &self.access_key_id,
            &self.secret_access_key,
            &self.region,
            current_utc_iso8601_basic(),
        );
        match self
            .client
            .head(url)
            .header("x-amz-date", amz_date)
            .header("x-amz-content-sha256", payload_hash)
            .header("authorization", auth_header)
            .send()
            .await
        {
            Ok(resp) => resp.status().is_success(),
            Err(_) => false,
        }
    }

    async fn get_object(&self, rel_key: &str) -> Result<(String, Vec<u8>), MediaError> {
        let key = self.object_key(rel_key);
        let url = self.object_url(&key)?;
        let (amz_date, payload_hash, auth_header) = sign_s3_v4(
            "GET",
            &url,
            &[],
            &self.access_key_id,
            &self.secret_access_key,
            &self.region,
            current_utc_iso8601_basic(),
        );
        let resp = self
            .client
            .get(url)
            .header("x-amz-date", amz_date)
            .header("x-amz-content-sha256", payload_hash)
            .header("authorization", auth_header)
            .send()
            .await
            .map_err(|e| {
                tracing::error!(error = %e, key = %key, "S3 media GET error");
                MediaError::Io
            })?;
        if resp.status() == reqwest::StatusCode::NOT_FOUND {
            return Err(MediaError::NotFound);
        }
        if !resp.status().is_success() {
            tracing::error!(status = %resp.status(), key = %key, "S3 media GET failed");
            return Err(MediaError::Io);
        }
        let header_ct = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let bytes = resp.bytes().await.map_err(|_| MediaError::Io)?.to_vec();
        let ct = header_ct
            .or_else(|| detect_image_mime(&bytes).map(str::to_string))
            .unwrap_or_else(|| "application/octet-stream".to_string());
        Ok((ct, bytes))
    }
}

impl MediaStore {
    pub fn from_env() -> Result<Self, std::io::Error> {
        if let Some(s3) = S3MediaBackend::from_env()? {
            tracing::info!(
                bucket = %s3.bucket,
                region = %s3.region,
                public_cdn = s3.public_base_url.is_some(),
                disk_fallback = s3.disk_fallback.is_some(),
                "Initialized S3/R2 MediaStore backend"
            );
            return Ok(Self::S3(Box::new(s3)));
        }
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

    pub fn public_asset_url(&self, asset_id: &str) -> Option<String> {
        if !is_valid_asset_id(asset_id) {
            return None;
        }
        match self {
            Self::S3(s3) => {
                s3.public_url_for_key(&format!("assets/{}/{asset_id}", &asset_id[4..6]))
            }
            _ => None,
        }
    }

    pub fn public_cover_url(&self, cover_id: &str) -> Option<String> {
        if !is_valid_cover_id(cover_id) {
            return None;
        }
        match self {
            Self::S3(s3) => {
                s3.public_url_for_key(&format!("covers/{}/{cover_id}", &cover_id[4..6]))
            }
            _ => None,
        }
    }

    async fn read_disk_file(
        subdir: &std::path::Path,
        file_id: &str,
    ) -> Result<(String, Vec<u8>), MediaError> {
        let path = subdir.join(file_id);
        let meta_path = subdir.join(format!("{file_id}.ct"));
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

    async fn delete_disk_file(subdir: &std::path::Path, file_id: &str) -> Result<(), MediaError> {
        for name in [file_id.to_string(), format!("{file_id}.ct")] {
            match tokio::fs::remove_file(subdir.join(name)).await {
                Err(err)
                    if !matches!(
                        err.kind(),
                        std::io::ErrorKind::NotFound | std::io::ErrorKind::NotADirectory
                    ) =>
                {
                    return Err(err.into())
                }
                _ => {}
            }
        }
        Ok(())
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
            Self::S3(s3) => {
                let rel_key = format!("assets/{}/{asset_id}", &asset_id[4..6]);
                s3.put_object(&rel_key, content_type, bytes).await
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
                let subdir = root.join(&asset_id[4..6]);
                Self::read_disk_file(&subdir, asset_id).await
            }
            Self::S3(s3) => {
                let rel_key = format!("assets/{}/{asset_id}", &asset_id[4..6]);
                match s3.get_object(&rel_key).await {
                    Ok(res) => Ok(res),
                    Err(MediaError::NotFound) => {
                        if let Some(root) = s3.disk_fallback.as_deref() {
                            Self::read_disk_file(&root.join(&asset_id[4..6]), asset_id).await
                        } else {
                            Err(MediaError::NotFound)
                        }
                    }
                    Err(err) => Err(err),
                }
            }
            Self::Memory(map) => {
                let guard = map.read().expect("media store lock");
                guard.get(asset_id).cloned().ok_or(MediaError::NotFound)
            }
        }
    }

    /// Deletes a creator asset. One that is already gone counts as deleted.
    pub async fn delete(&self, asset_id: &str) -> Result<(), MediaError> {
        if !is_valid_asset_id(asset_id) {
            return Err(MediaError::NotFound);
        }
        let prefix = &asset_id[4..6];
        match self {
            Self::Disk(root) => Self::delete_disk_file(&root.join(prefix), asset_id).await,
            Self::S3(s3) => {
                s3.delete_object(&format!("assets/{prefix}/{asset_id}"))
                    .await?;
                match s3.disk_fallback.as_deref() {
                    Some(root) => Self::delete_disk_file(&root.join(prefix), asset_id).await,
                    None => Ok(()),
                }
            }
            Self::Memory(map) => {
                map.write().expect("media store lock").remove(asset_id);
                Ok(())
            }
        }
    }

    pub async fn has_cover(&self, cover_id: &str) -> bool {
        if !is_valid_cover_id(cover_id) {
            return false;
        }
        match self {
            Self::Disk(root) => {
                let prefix = &cover_id[4..6];
                let path = root.join("covers").join(prefix).join(cover_id);
                tokio::fs::try_exists(&path).await.unwrap_or(false)
            }
            Self::S3(s3) => {
                let rel_key = format!("covers/{}/{cover_id}", &cover_id[4..6]);
                if s3.head_object(&rel_key).await {
                    return true;
                }
                if let Some(root) = s3.disk_fallback.as_deref() {
                    let path = root.join("covers").join(&cover_id[4..6]).join(cover_id);
                    return tokio::fs::try_exists(&path).await.unwrap_or(false);
                }
                false
            }
            Self::Memory(map) => {
                let guard = map.read().expect("media store lock");
                guard.contains_key(cover_id)
            }
        }
    }

    pub async fn put_cover(
        &self,
        cover_id: &str,
        content_type: &str,
        bytes: Vec<u8>,
    ) -> Result<(), MediaError> {
        if !is_valid_cover_id(cover_id) {
            return Err(MediaError::NotFound);
        }
        if bytes.len() > MAX_MIRRORED_COVER_BYTES {
            return Err(MediaError::TooLarge);
        }
        match self {
            Self::Disk(root) => {
                let prefix = &cover_id[4..6];
                let subdir = root.join("covers").join(prefix);
                tokio::fs::create_dir_all(&subdir).await?;
                let path = subdir.join(cover_id);
                let meta_path = subdir.join(format!("{cover_id}.ct"));
                tokio::fs::write(&path, &bytes).await?;
                tokio::fs::write(&meta_path, content_type.as_bytes()).await?;
                Ok(())
            }
            Self::S3(s3) => {
                let rel_key = format!("covers/{}/{cover_id}", &cover_id[4..6]);
                s3.put_object(&rel_key, content_type, bytes).await
            }
            Self::Memory(map) => {
                let mut guard = map.write().expect("media store lock");
                guard.insert(cover_id.to_string(), (content_type.to_string(), bytes));
                Ok(())
            }
        }
    }

    pub async fn get_cover(&self, cover_id: &str) -> Result<(String, Vec<u8>), MediaError> {
        if !is_valid_cover_id(cover_id) {
            return Err(MediaError::NotFound);
        }
        match self {
            Self::Disk(root) => {
                let subdir = root.join("covers").join(&cover_id[4..6]);
                Self::read_disk_file(&subdir, cover_id).await
            }
            Self::S3(s3) => {
                let rel_key = format!("covers/{}/{cover_id}", &cover_id[4..6]);
                match s3.get_object(&rel_key).await {
                    Ok(res) => Ok(res),
                    Err(MediaError::NotFound) => {
                        if let Some(root) = s3.disk_fallback.as_deref() {
                            Self::read_disk_file(
                                &root.join("covers").join(&cover_id[4..6]),
                                cover_id,
                            )
                            .await
                        } else {
                            Err(MediaError::NotFound)
                        }
                    }
                    Err(err) => Err(err),
                }
            }
            Self::Memory(map) => {
                let guard = map.read().expect("media store lock");
                guard.get(cover_id).cloned().ok_or(MediaError::NotFound)
            }
        }
    }

    /// Fetches a cover image once from an allowlisted public metadata CDN and caches it
    /// locally under `/v1/media/covers/<id>` so user browsers never hotlink upstream CDNs.
    pub async fn mirror_cover_from_trusted_url(&self, raw_url: &str) -> Option<String> {
        let trimmed = raw_url.trim();
        if trimmed.starts_with("/v1/media/covers/")
            || trimmed.starts_with("/v1/creators/media/")
            || trimmed.starts_with("/assets/")
        {
            return Some(trimmed.to_string());
        }
        if std::env::var("MSYNC_DISABLE_COVER_MIRROR").ok().as_deref() == Some("1") {
            return None;
        }
        if !is_mirrorable_upstream_cover_url(trimmed) {
            return None;
        }
        let cover_id = cover_id_for_url(trimmed);
        let hosted_path = format!("/v1/media/covers/{cover_id}");
        if self.has_cover(&cover_id).await {
            return Some(hosted_path);
        }

        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(6))
            .redirect(reqwest::redirect::Policy::limited(3))
            .user_agent("komikumo-api/0.2 (+https://komikumo.com)")
            .build()
            .ok()?;

        let resp = client.get(trimmed).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        if let Some(len) = resp.content_length() {
            if len as usize > MAX_MIRRORED_COVER_BYTES {
                return None;
            }
        }
        let bytes = resp.bytes().await.ok()?;
        if bytes.is_empty() || bytes.len() > MAX_MIRRORED_COVER_BYTES {
            return None;
        }
        let mime = detect_image_mime(&bytes)?;
        self.put_cover(&cover_id, mime, bytes.to_vec()).await.ok()?;
        Some(hosted_path)
    }
}

fn current_utc_iso8601_basic() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    format_unix_utc_basic(secs)
}

fn format_unix_utc_basic(unix_secs: i64) -> String {
    let days = unix_secs.div_euclid(86_400);
    let rem = unix_secs.rem_euclid(86_400);
    let hour = rem / 3600;
    let minute = (rem % 3600) / 60;
    let second = rem % 60;
    // Civil date from days since 1970-01-01 (Howard Hinnant algorithm).
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if month <= 2 { 1 } else { 0 };
    format!("{year:04}{month:02}{day:02}T{hour:02}{minute:02}{second:02}Z")
}

fn sign_s3_v4(
    method: &str,
    url: &url::Url,
    payload: &[u8],
    access_key_id: &str,
    secret_access_key: &str,
    region: &str,
    amz_date: String,
) -> (String, String, String) {
    let date_stamp = &amz_date[..8];
    let payload_hash = hex_lower(&sha256(payload));
    let host = match url.port() {
        Some(port) => format!("{}:{port}", url.host_str().unwrap_or("")),
        None => url.host_str().unwrap_or("").to_string(),
    };
    let canonical_uri = if url.path().is_empty() {
        "/"
    } else {
        url.path()
    };
    let canonical_headers =
        format!("host:{host}\nx-amz-content-sha256:{payload_hash}\nx-amz-date:{amz_date}\n");
    let signed_headers = "host;x-amz-content-sha256;x-amz-date";
    let canonical_request = format!(
        "{method}\n{canonical_uri}\n\n{canonical_headers}\n{signed_headers}\n{payload_hash}"
    );
    let credential_scope = format!("{date_stamp}/{region}/s3/aws4_request");
    let string_to_sign = format!(
        "AWS4-HMAC-SHA256\n{amz_date}\n{credential_scope}\n{}",
        hex_lower(&sha256(canonical_request.as_bytes()))
    );

    let mut k_secret = Vec::with_capacity(4 + secret_access_key.len());
    k_secret.extend_from_slice(b"AWS4");
    k_secret.extend_from_slice(secret_access_key.as_bytes());
    let k_date = hmac_sha256(&k_secret, date_stamp.as_bytes());
    let k_region = hmac_sha256(&k_date, region.as_bytes());
    let k_service = hmac_sha256(&k_region, b"s3");
    let k_signing = hmac_sha256(&k_service, b"aws4_request");
    let signature = hex_lower(&hmac_sha256(&k_signing, string_to_sign.as_bytes()));

    let authorization = format!(
        "AWS4-HMAC-SHA256 Credential={access_key_id}/{credential_scope}, SignedHeaders={signed_headers}, Signature={signature}"
    );
    (amz_date, payload_hash, authorization)
}

fn hex_lower(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut k = [0u8; 64];
    if key.len() > 64 {
        let digest = sha256(key);
        k[..32].copy_from_slice(&digest);
    } else {
        k[..key.len()].copy_from_slice(key);
    }
    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..64 {
        ipad[i] ^= k[i];
        opad[i] ^= k[i];
    }
    let mut inner = Vec::with_capacity(64 + data.len());
    inner.extend_from_slice(&ipad);
    inner.extend_from_slice(data);
    let inner_hash = sha256(&inner);

    let mut outer = [0u8; 96];
    outer[..64].copy_from_slice(&opad);
    outer[64..].copy_from_slice(&inner_hash);
    sha256(&outer)
}

fn sha256(data: &[u8]) -> [u8; 32] {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];
    let bit_len = (data.len() as u64) * 8;
    let mut msg = data.to_vec();
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in msg.as_chunks::<64>().0 {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_and_sigv4_match_standard_vectors() {
        assert_eq!(
            hex_lower(&sha256(b"")),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            hex_lower(&sha256(b"abc")),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(format_unix_utc_basic(1_795_867_200), "20261128T120000Z");

        let url = url::Url::parse("https://r2.example.com/my-bucket/covers/ab/cov_test").unwrap();
        let (amz_date, payload_hash, auth) = sign_s3_v4(
            "GET",
            &url,
            b"",
            "AKIAEXAMPLE",
            "secret-key-example",
            "auto",
            "20261128T120000Z".to_string(),
        );
        assert_eq!(amz_date, "20261128T120000Z");
        assert_eq!(
            payload_hash,
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert!(auth.starts_with(
            "AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE/20261128/auto/s3/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature="
        ));
    }
}
