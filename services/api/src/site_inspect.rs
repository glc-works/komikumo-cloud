use std::collections::{BTreeSet, HashMap};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use reqwest::header::HeaderMap;
use reqwest::redirect::Policy;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use tokio::net::lookup_host;
use url::Host;

const MAX_HTML_BYTES: usize = 384 * 1024;
const MAX_REDIRECTS: usize = 3;
const FETCH_TIMEOUT_SECS: u64 = 7;
const DNS_TIMEOUT_SECS: u64 = 4;
const INSPECT_CACHE_TTL: Duration = Duration::from_secs(60);
const INSPECT_CACHE_MAX_ENTRIES: usize = 128;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectSiteRequest {
    pub url: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InspectSiteResponse {
    pub base_url: String,
    pub detected_template: String,
    pub confidence: String,
    pub site_name: String,
    pub lang: String,
    pub manga_url_directory: Option<String>,
    pub manga_sub_string: Option<String>,
    pub use_ajax_chapters: Option<bool>,
    pub api_url: Option<String>,
    pub extra_hosts: Vec<String>,
    pub bot_challenge: bool,
    pub http_status: u16,
    pub signals: Vec<String>,
}

#[derive(Debug)]
pub enum InspectError {
    BadRequest(String),
    Upstream(String),
}

#[derive(Clone)]
pub struct InspectSiteCache {
    entries: Arc<Mutex<HashMap<String, (Instant, InspectSiteResponse)>>>,
    ttl: Duration,
    max_entries: usize,
}

impl Default for InspectSiteCache {
    fn default() -> Self {
        Self::new(INSPECT_CACHE_TTL, INSPECT_CACHE_MAX_ENTRIES)
    }
}

impl InspectSiteCache {
    pub fn new(ttl: Duration, max_entries: usize) -> Self {
        Self {
            entries: Arc::new(Mutex::new(HashMap::new())),
            ttl,
            max_entries: max_entries.max(1),
        }
    }

    pub fn get(&self, key: &str) -> Option<InspectSiteResponse> {
        let now = Instant::now();
        let mut guard = self.entries.lock().expect("inspect cache lock");
        if let Some((inserted_at, value)) = guard.get(key) {
            if now.duration_since(*inserted_at) < self.ttl {
                return Some(value.clone());
            }
            guard.remove(key);
        }
        None
    }

    pub fn insert(&self, key: String, value: InspectSiteResponse) {
        let now = Instant::now();
        let mut guard = self.entries.lock().expect("inspect cache lock");
        guard.retain(|_, (ts, _)| now.duration_since(*ts) < self.ttl);
        if guard.len() >= self.max_entries && !guard.contains_key(&key) {
            if let Some(oldest_key) = guard
                .iter()
                .min_by_key(|(_, (ts, _))| *ts)
                .map(|(k, _)| k.clone())
            {
                guard.remove(&oldest_key);
            }
        }
        guard.insert(key, (now, value));
    }
}

fn is_global_ipv4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    if ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_documentation()
        || ip.is_unspecified()
        || ip.is_multicast()
    {
        return false;
    }
    // 100.64.0.0/10 (CGNAT / Shared Address Space)
    if o[0] == 100 && (o[1] & 0b1100_0000) == 64 {
        return false;
    }
    // 0.0.0.0/8, 192.0.0.0/24, 198.18.0.0/15 (benchmark), 240.0.0.0/4 (reserved)
    if o[0] == 0
        || (o[0] == 192 && o[1] == 0 && o[2] == 0)
        || (o[0] == 198 && (o[1] == 18 || o[1] == 19))
        || o[0] >= 240
    {
        return false;
    }
    true
}

fn is_global_ipv6(ip: Ipv6Addr) -> bool {
    if let Some(v4) = ip.to_ipv4_mapped() {
        return is_global_ipv4(v4);
    }
    if ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() {
        return false;
    }
    let s = ip.segments();
    // IPv4-compatible ::/96 (deprecated, could embed private IPv4)
    if s[0] == 0 && s[1] == 0 && s[2] == 0 && s[3] == 0 && s[4] == 0 && s[5] == 0 {
        return false;
    }
    // NAT64 well-known prefix 64:ff9b::/96 (RFC 6052) and local-use 64:ff9b:1::/48 (RFC 8215)
    if s[0] == 0x0064
        && s[1] == 0xff9b
        && ((s[2] == 0 && s[3] == 0 && s[4] == 0 && s[5] == 0) || s[2] == 0x0001)
    {
        return false;
    }
    // Discard-only 100::/64 (RFC 6666)
    if s[0] == 0x0100 && s[1] == 0 && s[2] == 0 && s[3] == 0 {
        return false;
    }
    // Teredo 2001:0000::/32 (RFC 4380)
    if s[0] == 0x2001 && s[1] == 0x0000 {
        return false;
    }
    // Benchmarking 2001:2::/48 (RFC 5180)
    if s[0] == 0x2001 && s[1] == 0x0002 && s[2] == 0x0000 {
        return false;
    }
    // ORCHID 2001:10::/28 (RFC 4843) and ORCHIDv2 2001:20::/28 (RFC 7343)
    if s[0] == 0x2001 && ((s[1] & 0xfff0) == 0x0010 || (s[1] & 0xfff0) == 0x0020) {
        return false;
    }
    // Documentation 2001:db8::/32
    if s[0] == 0x2001 && s[1] == 0x0db8 {
        return false;
    }
    // 6to4 2002::/16 (RFC 3056, embeds IPv4)
    if s[0] == 0x2002 {
        return false;
    }
    // Unique local fc00::/7
    if (s[0] & 0xfe00) == 0xfc00 {
        return false;
    }
    // Link-local fe80::/10
    if (s[0] & 0xffc0) == 0xfe80 {
        return false;
    }
    // Site-local fec0::/10 (deprecated RFC 3879)
    if (s[0] & 0xffc0) == 0xfec0 {
        return false;
    }
    true
}

pub fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_global_ipv4(v4),
        IpAddr::V6(v6) => is_global_ipv6(v6),
    }
}

pub fn validate_public_https_url(raw: &str) -> Result<Url, InspectError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(InspectError::BadRequest("URL is required".into()));
    }
    let candidate = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    let parsed = Url::parse(&candidate)
        .map_err(|_| InspectError::BadRequest("Invalid URL format".into()))?;
    if parsed.scheme() != "https" {
        return Err(InspectError::BadRequest(
            "Only public https:// URLs are allowed".into(),
        ));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(InspectError::BadRequest(
            "Credentials in URL are not allowed".into(),
        ));
    }
    let host = match parsed.host() {
        Some(Host::Domain(domain)) => domain.trim_end_matches('.').to_ascii_lowercase(),
        Some(Host::Ipv4(_)) | Some(Host::Ipv6(_)) => {
            return Err(InspectError::BadRequest(
                "Private, local, or raw IP hosts are not allowed".into(),
            ));
        }
        None => {
            return Err(InspectError::BadRequest("URL host is missing".into()));
        }
    };
    if host.is_empty()
        || !host.contains('.')
        || host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".internal")
        || host.ends_with(".arpa")
        || host.parse::<IpAddr>().is_ok()
    {
        return Err(InspectError::BadRequest(
            "Private, local, or raw IP hosts are not allowed".into(),
        ));
    }
    if let Some(port) = parsed.port() {
        if port != 443 {
            return Err(InspectError::BadRequest(
                "Only standard HTTPS port 443 is allowed".into(),
            ));
        }
    }
    Ok(parsed)
}

pub(crate) fn validate_inspect_content_type(headers: &HeaderMap) -> Result<(), InspectError> {
    let Some(raw) = headers.get(reqwest::header::CONTENT_TYPE) else {
        return Ok(());
    };
    let Ok(value) = raw.to_str() else {
        return Err(InspectError::BadRequest(
            "Unsupported non-UTF8 Content-Type".into(),
        ));
    };
    let media_type = value
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if media_type.is_empty() {
        return Ok(());
    }
    if matches!(
        media_type.as_str(),
        "text/html" | "application/xhtml+xml" | "application/xml" | "text/xml" | "text/plain"
    ) {
        return Ok(());
    }
    Err(InspectError::BadRequest(format!(
        "Unsupported Content-Type '{media_type}'; expected HTML or text"
    )))
}

async fn read_response_body_capped(
    mut resp: reqwest::Response,
    max_bytes: usize,
) -> Result<Vec<u8>, InspectError> {
    let mut buf = Vec::with_capacity(max_bytes.min(64 * 1024));
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| InspectError::Upstream(format!("Failed reading response body: {e}")))?
    {
        let remaining = max_bytes.saturating_sub(buf.len());
        if remaining == 0 {
            break;
        }
        let take = chunk.len().min(remaining);
        buf.extend_from_slice(&chunk[..take]);
        if buf.len() >= max_bytes {
            break;
        }
    }
    Ok(buf)
}

async fn resolve_public_addr(url: &Url) -> Result<(String, SocketAddr), InspectError> {
    let host = match url.host() {
        Some(Host::Domain(domain)) => domain.trim_end_matches('.').to_ascii_lowercase(),
        Some(Host::Ipv4(_)) | Some(Host::Ipv6(_)) => {
            return Err(InspectError::BadRequest(
                "Private, local, or raw IP hosts are not allowed".into(),
            ));
        }
        None => {
            return Err(InspectError::BadRequest("URL host is missing".into()));
        }
    };
    let addrs: Vec<SocketAddr> = tokio::time::timeout(
        Duration::from_secs(DNS_TIMEOUT_SECS),
        lookup_host((host.as_str(), 443)),
    )
    .await
    .map_err(|_| InspectError::Upstream(format!("DNS lookup timed out for {host}")))?
    .map_err(|_| InspectError::Upstream(format!("Could not resolve host {host}")))?
    .collect();
    if addrs.is_empty() {
        return Err(InspectError::Upstream(format!(
            "No DNS records found for {host}"
        )));
    }
    if addrs.iter().any(|addr| !is_public_ip(addr.ip())) {
        return Err(InspectError::BadRequest(
            "Target resolved to a private or reserved network address".into(),
        ));
    }
    Ok((host, addrs[0]))
}

pub async fn inspect_site_url(raw_url: &str) -> Result<InspectSiteResponse, InspectError> {
    let initial_url = validate_public_https_url(raw_url)?;
    let input_path = initial_url.path().to_string();
    let mut current_url = initial_url;

    for _ in 0..=MAX_REDIRECTS {
        let (host, resolved_addr) = resolve_public_addr(&current_url).await?;
        let client = reqwest::Client::builder()
            .redirect(Policy::none())
            .timeout(Duration::from_secs(FETCH_TIMEOUT_SECS))
            .resolve(&host, resolved_addr)
            .user_agent("Mozilla/5.0 (compatible; KomikumoSiteInspector/1.0; +https://komikumo.com/plugins)")
            .build()
            .map_err(|e| InspectError::Upstream(format!("HTTP client error: {e}")))?;

        let resp = client
            .get(current_url.as_str())
            .header(
                "Accept",
                "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            )
            .header("Accept-Language", "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7")
            .send()
            .await
            .map_err(|e| InspectError::Upstream(format!("Could not reach site: {e}")))?;

        let status = resp.status();
        if status.is_redirection() {
            if let Some(loc) = resp.headers().get("location").and_then(|v| v.to_str().ok()) {
                let next_raw = current_url
                    .join(loc)
                    .map_err(|_| InspectError::Upstream("Invalid redirect location".into()))?;
                current_url = validate_public_https_url(next_raw.as_str())?;
                continue;
            }
        }

        let headers = resp.headers().clone();
        validate_inspect_content_type(&headers)?;
        let body_bytes = read_response_body_capped(resp, MAX_HTML_BYTES).await?;
        let html = String::from_utf8_lossy(&body_bytes);
        let base_url = format!(
            "https://{}",
            current_url
                .host_str()
                .unwrap_or_default()
                .trim_end_matches('.')
        );
        return Ok(analyze_site_html(
            &base_url,
            &input_path,
            status.as_u16(),
            &headers,
            &html,
        ));
    }

    Err(InspectError::Upstream("Too many redirects".into()))
}

fn prettify_host_name(base_url: &str) -> String {
    let host = Url::parse(base_url)
        .ok()
        .and_then(|u| u.host_str().map(|s| s.to_ascii_lowercase()))
        .unwrap_or_else(|| "Komik".to_string());
    let stripped = host.strip_prefix("www.").unwrap_or(&host);
    let stem = stripped.split('.').next().unwrap_or(stripped);
    let mut chars = stem.chars();
    match chars.next() {
        Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
        None => "Komik".to_string(),
    }
}

fn extract_between_ci<'a>(
    haystack: &'a str,
    lower: &str,
    start_pat: &str,
    end_pat: &str,
) -> Option<&'a str> {
    let s = lower.find(start_pat)? + start_pat.len();
    let rest = &lower[s..];
    let e = rest.find(end_pat)?;
    Some(&haystack[s..s + e])
}

fn extract_meta_content(html: &str, lower: &str, prop_needle: &str) -> Option<String> {
    let mut offset = 0;
    while let Some(pos) = lower[offset..].find("<meta") {
        let tag_start = offset + pos;
        let tag_end_rel = lower[tag_start..].find('>')?;
        let tag_end = tag_start + tag_end_rel + 1;
        let tag_raw = &html[tag_start..tag_end];
        let tag_low = &lower[tag_start..tag_end];
        if tag_low.contains(prop_needle) {
            if let Some(c_pos) = tag_low.find("content=") {
                let after = &tag_raw[c_pos + 8..];
                let quote = after.chars().next()?;
                if quote == '"' || quote == '\'' {
                    let inner = &after[1..];
                    if let Some(end_q) = inner.find(quote) {
                        let val = decode_basic_entities(inner[..end_q].trim());
                        if !val.is_empty() {
                            return Some(val);
                        }
                    }
                }
            }
        }
        offset = tag_end;
    }
    None
}

fn decode_basic_entities(input: &str) -> String {
    input
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#039;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
        .trim()
        .to_string()
}

fn clean_site_title(raw: &str) -> String {
    let decoded = decode_basic_entities(raw);
    for sep in [" - ", " | ", " — ", " – ", " : ", " :: "] {
        if let Some((head, _)) = decoded.split_once(sep) {
            let trimmed = head.trim();
            if trimmed.len() >= 2 && trimmed.len() <= 48 {
                return trimmed.to_string();
            }
        }
    }
    decoded
        .chars()
        .take(48)
        .collect::<String>()
        .trim()
        .to_string()
}

fn detect_lang(html: &str, lower: &str, base_url: &str) -> String {
    if let Some(tag_start) = lower.find("<html") {
        if let Some(tag_end_rel) = lower[tag_start..].find('>') {
            let tag_raw = &html[tag_start..tag_start + tag_end_rel + 1];
            let tag_low = &lower[tag_start..tag_start + tag_end_rel + 1];
            if let Some(lang_pos) = tag_low.find("lang=") {
                let after = &tag_raw[lang_pos + 5..];
                let trimmed = after.trim_start_matches(['"', '\'']);
                let code: String = trimmed
                    .chars()
                    .take_while(|c| c.is_ascii_alphabetic() || *c == '-')
                    .collect();
                let primary = code.split('-').next().unwrap_or("").to_ascii_lowercase();
                if matches!(
                    primary.as_str(),
                    "id" | "en"
                        | "ja"
                        | "ko"
                        | "zh"
                        | "ar"
                        | "es"
                        | "fr"
                        | "pt"
                        | "vi"
                        | "th"
                        | "ru"
                        | "de"
                        | "it"
                        | "tr"
                        | "pl"
                ) {
                    return primary;
                }
            }
        }
    }
    let host = Url::parse(base_url)
        .ok()
        .and_then(|u| u.host_str().map(|s| s.to_ascii_lowercase()))
        .unwrap_or_default();
    if host.ends_with(".id") || host.contains("komik") || host.contains("baca") {
        return "id".to_string();
    }
    if host.ends_with(".jp") {
        return "ja".to_string();
    }
    if host.ends_with(".kr") {
        return "ko".to_string();
    }
    "en".to_string()
}

fn detect_manga_directory(input_path: &str, lower: &str) -> Option<String> {
    const CANDIDATES: &[&str] = &[
        "manga", "komik", "series", "comic", "comics", "manhwa", "manhua", "webtoon", "komiku",
    ];
    let first_seg = input_path
        .trim_matches('/')
        .split('/')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    if CANDIDATES.contains(&first_seg.as_str()) {
        return Some(format!("/{first_seg}"));
    }

    let mut counts: HashMap<&str, usize> = HashMap::new();
    for seg in CANDIDATES {
        let needle = format!("/{seg}/");
        let c = lower.matches(&needle).count();
        if c >= 2 {
            counts.insert(seg, c);
        }
    }
    counts
        .into_iter()
        .max_by_key(|(_, c)| *c)
        .map(|(seg, _)| format!("/{seg}"))
}

fn extract_extra_cdn_hosts(html: &str, base_url: &str) -> Vec<String> {
    let base_host = Url::parse(base_url)
        .ok()
        .and_then(|u| u.host_str().map(|s| s.to_ascii_lowercase()))
        .unwrap_or_default();
    let root_host = base_host.strip_prefix("www.").unwrap_or(&base_host);

    const IGNORED_SUBSTRINGS: &[&str] = &[
        "google",
        "gstatic",
        "googletagmanager",
        "doubleclick",
        "facebook",
        "fbcdn",
        "twitter",
        "twimg",
        "cloudflareinsights",
        "gravatar",
        "w3.org",
        "schema.org",
        "disqus",
        "youtube",
        "youtu.be",
        "tiktok",
        "instagram",
        "discord",
        "analytics",
        "adservice",
        "histats",
        "jsdelivr",
        "cdnjs",
        "unpkg",
    ];

    let mut found = BTreeSet::new();
    let mut offset = 0;
    while let Some(pos) = html[offset..].find("https://") {
        let start = offset + pos;
        let rest = &html[start..];
        let end = rest
            .find(['"', '\'', ' ', '<', '>', ')', '\\', '\n', '\r'])
            .unwrap_or(rest.len());
        let candidate = &rest[..end];
        offset = start + end.max(8);

        let low = candidate.to_ascii_lowercase();
        let looks_like_image = low.contains(".webp")
            || low.contains(".jpg")
            || low.contains(".jpeg")
            || low.contains(".png")
            || low.contains(".avif")
            || low.contains("/uploads/")
            || low.contains("/wp-content/")
            || low.contains("/covers/")
            || low.contains("cdn.")
            || low.contains("img.");
        if !looks_like_image {
            continue;
        }
        if let Ok(parsed) = Url::parse(candidate) {
            if let Some(h) = parsed.host_str() {
                let h_low = h.trim_end_matches('.').to_ascii_lowercase();
                if h_low == base_host
                    || h_low == root_host
                    || h_low == format!("www.{root_host}")
                    || !h_low.contains('.')
                    || IGNORED_SUBSTRINGS.iter().any(|s| h_low.contains(s))
                {
                    continue;
                }
                found.insert(h_low);
                if found.len() >= 4 {
                    break;
                }
            }
        }
    }
    found.into_iter().collect()
}

fn extract_api_url(html: &str, base_url: &str) -> Option<String> {
    let base_host = Url::parse(base_url)
        .ok()
        .and_then(|u| u.host_str().map(|s| s.to_ascii_lowercase()))
        .unwrap_or_default();
    let root = base_host.strip_prefix("www.").unwrap_or(&base_host);
    let expected = format!("https://api.{root}");
    if html.to_ascii_lowercase().contains(&expected) {
        return Some(expected);
    }
    None
}

pub fn analyze_site_html(
    base_url: &str,
    input_path: &str,
    http_status: u16,
    headers: &HeaderMap,
    html: &str,
) -> InspectSiteResponse {
    let lower = html.to_ascii_lowercase();

    let cf_mitigated = headers
        .get("cf-mitigated")
        .and_then(|v| v.to_str().ok())
        .map(|v| v.eq_ignore_ascii_case("challenge"))
        .unwrap_or(false);
    let bot_challenge = cf_mitigated
        || ((http_status == 403 || http_status == 503 || http_status == 429)
            && (lower.contains("just a moment")
                || lower.contains("attention required")
                || lower.contains("cf-browser-verification")
                || lower.contains("ddos-guard")
                || lower.contains("checking your browser")));

    let raw_site_name = extract_meta_content(html, &lower, "og:site_name")
        .or_else(|| extract_between_ci(html, &lower, "<title>", "</title>").map(clean_site_title))
        .filter(|s| {
            let l = s.to_ascii_lowercase();
            !s.is_empty()
                && !l.contains("just a moment")
                && !l.contains("attention required")
                && !l.contains("access denied")
        })
        .unwrap_or_else(|| prettify_host_name(base_url));

    let lang = detect_lang(html, &lower, base_url);
    let detected_dir = detect_manga_directory(input_path, &lower);
    let extra_hosts = extract_extra_cdn_hosts(html, base_url);
    let api_url = extract_api_url(html, base_url);

    let mut scores: Vec<(&str, usize, Vec<&str>)> = Vec::new();
    let check = |key: &'static str,
                 markers: &[(&'static str, usize)]|
     -> (&'static str, usize, Vec<&'static str>) {
        let mut total = 0;
        let mut hits = Vec::new();
        for (needle, weight) in markers {
            if lower.contains(needle) {
                total += weight;
                hits.push(*needle);
            }
        }
        (key, total, hits)
    };

    scores.push(check(
        "mangathemesia",
        &[
            ("ts_reader", 5),
            ("wp-content/themes/mangastream", 5),
            ("wp-content/themes/mangareader", 5),
            ("themesia", 4),
            ("listupd", 3),
            ("bixbox", 2),
            ("class=\"bsx\"", 3),
            ("class=\"utao\"", 2),
        ],
    ));
    scores.push(check(
        "madara",
        &[
            ("wp-content/themes/madara", 5),
            ("wp-manga", 4),
            ("c-tabs-item", 3),
            ("page-item-detail", 3),
            ("madara_load_more", 4),
            ("wp-manga-chapter", 4),
            ("ajax/chapters", 3),
        ],
    ));
    scores.push(check(
        "heancms",
        &[
            ("heancms", 5),
            ("/query?query_string=", 4),
            ("series_slug", 3),
            ("thumbnail", 1),
        ],
    ));
    scores.push(check(
        "iken",
        &[("iken", 4), ("api/query", 3), ("chaptercount", 2)],
    ));
    scores.push(check(
        "mangabox",
        &[
            ("panel-content-genres", 5),
            ("content-genres-item", 4),
            ("container-chapter-reader", 4),
            ("story-info-right", 4),
            ("panel-story-list", 3),
        ],
    ));
    scores.push(check(
        "wpcomics",
        &[
            ("wp-comics", 5),
            ("comics-grid", 4),
            ("modulecontent", 3),
            ("data-original", 2),
        ],
    ));
    scores.push(check(
        "liliana",
        &[("liliana", 4), ("story-item", 3), ("list-chapter", 2)],
    ));
    scores.push(check(
        "foolslide",
        &[
            ("foolslide", 5),
            ("/directory/", 2),
            ("class=\"group\"", 2),
            ("class=\"element\"", 2),
        ],
    ));
    scores.push(check(
        "fmreader",
        &[
            ("fmreader", 5),
            ("manga-list.html", 5),
            ("thumb-item-flow", 4),
        ],
    ));

    scores.sort_by_key(|a| std::cmp::Reverse(a.1));
    let best = scores.first().cloned().unwrap_or(("custom", 0, vec![]));

    let (detected_template, confidence, signals) = if bot_challenge || best.1 < 3 {
        (
            "custom".to_string(),
            "low".to_string(),
            if bot_challenge {
                vec!["anti-bot-challenge".to_string()]
            } else {
                best.2.into_iter().map(String::from).collect()
            },
        )
    } else if best.1 >= 5 {
        (
            best.0.to_string(),
            "high".to_string(),
            best.2.into_iter().map(String::from).collect(),
        )
    } else {
        (
            best.0.to_string(),
            "medium".to_string(),
            best.2.into_iter().map(String::from).collect(),
        )
    };

    let manga_url_directory = if detected_template == "mangathemesia" {
        Some(detected_dir.clone().unwrap_or_else(|| "/manga".to_string()))
    } else {
        detected_dir.clone()
    };
    let manga_sub_string = if detected_template == "madara" {
        Some(
            detected_dir
                .as_deref()
                .unwrap_or("/manga")
                .trim_matches('/')
                .to_string(),
        )
    } else {
        None
    };
    let use_ajax_chapters = if detected_template == "madara" {
        Some(true)
    } else {
        None
    };

    InspectSiteResponse {
        base_url: base_url.to_string(),
        detected_template,
        confidence,
        site_name: raw_site_name,
        lang,
        manga_url_directory,
        manga_sub_string,
        use_ajax_chapters,
        api_url,
        extra_hosts,
        bot_challenge,
        http_status,
        signals,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ssrf_guard_rejects_private_and_non_https_urls() {
        assert!(validate_public_https_url("http://example.org").is_err());
        assert!(validate_public_https_url("https://localhost/test").is_err());
        assert!(validate_public_https_url("https://127.0.0.1/").is_err());
        assert!(validate_public_https_url("https://169.254.169.254/latest").is_err());
        assert!(validate_public_https_url("https://internal.local/").is_err());
        assert!(validate_public_https_url("https://user:pass@example.org").is_err());
        assert!(validate_public_https_url("https://example.org:8443").is_err());
        assert!(validate_public_https_url("https://example.org/manga/test").is_ok());

        assert!(!is_public_ip(IpAddr::V4(Ipv4Addr::new(127, 0, 0, 1))));
        assert!(!is_public_ip(IpAddr::V4(Ipv4Addr::new(10, 0, 0, 1))));
        assert!(!is_public_ip(IpAddr::V4(Ipv4Addr::new(172, 16, 0, 1))));
        assert!(!is_public_ip(IpAddr::V4(Ipv4Addr::new(192, 168, 1, 1))));
        assert!(!is_public_ip(IpAddr::V4(Ipv4Addr::new(169, 254, 169, 254))));
        assert!(!is_public_ip(IpAddr::V4(Ipv4Addr::new(100, 64, 0, 1))));
        assert!(is_public_ip(IpAddr::V4(Ipv4Addr::new(1, 1, 1, 1))));
    }

    #[test]
    fn detects_mangathemesia_directory_lang_and_cdn() {
        let html = r#"
        <!doctype html>
        <html lang="id-ID">
          <head>
            <meta property="og:site_name" content="Komik Awan" />
            <link rel="stylesheet" href="https://komikawan.id/wp-content/themes/mangastream/style.css" />
          </head>
          <body>
            <div class="listupd">
              <div class="bsx"><a href="/komik/judul-1/"><img data-src="https://cdn.komikimg.net/uploads/1.webp" /></a></div>
              <div class="bsx"><a href="/komik/judul-2/"><img data-src="https://cdn.komikimg.net/uploads/2.webp" /></a></div>
            </div>
            <script>ts_reader.run({});</script>
          </body>
        </html>
        "#;
        let res = analyze_site_html("https://komikawan.id", "/", 200, &HeaderMap::new(), html);
        assert_eq!(res.detected_template, "mangathemesia");
        assert_eq!(res.confidence, "high");
        assert_eq!(res.site_name, "Komik Awan");
        assert_eq!(res.lang, "id");
        assert_eq!(res.manga_url_directory.as_deref(), Some("/komik"));
        assert_eq!(res.extra_hosts, vec!["cdn.komikimg.net".to_string()]);
        assert!(!res.bot_challenge);
    }

    #[test]
    fn detects_madara_and_bot_challenge() {
        let html = r#"
        <html lang="en">
          <head><title>Kumo Scans - Read Manga Online</title></head>
          <body class="wp-manga">
            <link href="/wp-content/themes/madara/style.css" />
            <div class="page-item-detail"><a href="/series/alpha/">Alpha</a></div>
            <div class="page-item-detail"><a href="/series/beta/">Beta</a></div>
          </body>
        </html>
        "#;
        let res = analyze_site_html(
            "https://kumoscans.org",
            "/series/alpha/",
            200,
            &HeaderMap::new(),
            html,
        );
        assert_eq!(res.detected_template, "madara");
        assert_eq!(res.confidence, "high");
        assert_eq!(res.site_name, "Kumo Scans");
        assert_eq!(res.manga_sub_string.as_deref(), Some("series"));
        assert_eq!(res.use_ajax_chapters, Some(true));

        let mut cf_headers = HeaderMap::new();
        cf_headers.insert("cf-mitigated", "challenge".parse().unwrap());
        let blocked = analyze_site_html(
            "https://protected.example",
            "/",
            403,
            &cf_headers,
            "<title>Just a moment...</title>",
        );
        assert!(blocked.bot_challenge);
        assert_eq!(blocked.detected_template, "custom");
        assert_eq!(blocked.site_name, "Protected");
    }

    #[test]
    fn ssrf_guard_rejects_ipv6_special_ranges_and_bracketed_ips() {
        for raw in [
            "https://[::1]/",
            "https://[::ffff:127.0.0.1]/",
            "https://[2606:4700:4700::1111]/",
            "https://[64:ff9b::127.0.0.1]/",
        ] {
            assert!(
                validate_public_https_url(raw).is_err(),
                "expected raw IPv6 URL {raw} to be rejected"
            );
        }

        let blocked_ipv6 = [
            "::1",
            "::",
            "::127.0.0.1",          // IPv4-compatible ::/96
            "::ffff:127.0.0.1",     // IPv4-mapped loopback
            "::ffff:10.0.0.5",      // IPv4-mapped private
            "64:ff9b::1.1.1.1",     // NAT64 well-known 64:ff9b::/96
            "64:ff9b:1::127.0.0.1", // NAT64 local-use 64:ff9b:1::/48
            "100::1",               // Discard 100::/64
            "2001:0::1",            // Teredo 2001:0000::/32
            "2001:2::1",            // Benchmarking 2001:2::/48
            "2001:10::1",           // ORCHID 2001:10::/28
            "2001:1f::ffff",        // ORCHID upper bound
            "2001:20::1",           // ORCHIDv2 2001:20::/28
            "2001:db8::1",          // Documentation 2001:db8::/32
            "2002:7f00:0001::1",    // 6to4 2002::/16
            "fc00::1",              // Unique local fc00::/7
            "fd12:3456::1",         // Unique local fd00::/8
            "fe80::1",              // Link-local fe80::/10
            "fec0::1",              // Site-local fec0::/10
            "ff02::1",              // Multicast ff00::/8
        ];
        for addr in blocked_ipv6 {
            let ip: Ipv6Addr = addr.parse().unwrap();
            assert!(
                !is_public_ip(IpAddr::V6(ip)),
                "expected IPv6 {addr} to be blocked"
            );
        }

        for allowed in [
            "2606:4700:4700::1111",
            "2001:4860:4860::8888",
            "::ffff:1.1.1.1",
        ] {
            let ip: Ipv6Addr = allowed.parse().unwrap();
            assert!(
                is_public_ip(IpAddr::V6(ip)),
                "expected IPv6 {allowed} to be allowed"
            );
        }
    }

    #[test]
    fn content_type_guard_allows_html_and_rejects_binary_media() {
        assert!(validate_inspect_content_type(&HeaderMap::new()).is_ok());

        for allowed in [
            "text/html",
            "text/html; charset=utf-8",
            "application/xhtml+xml; charset=UTF-8",
            "application/xml",
            "text/xml",
            "text/plain; charset=utf-8",
        ] {
            let mut h = HeaderMap::new();
            h.insert(reqwest::header::CONTENT_TYPE, allowed.parse().unwrap());
            assert!(
                validate_inspect_content_type(&h).is_ok(),
                "expected Content-Type '{allowed}' to be allowed"
            );
        }

        for rejected in [
            "image/png",
            "image/webp",
            "video/mp4",
            "audio/mpeg",
            "application/octet-stream",
            "application/pdf",
            "application/zip",
        ] {
            let mut h = HeaderMap::new();
            h.insert(reqwest::header::CONTENT_TYPE, rejected.parse().unwrap());
            assert!(
                validate_inspect_content_type(&h).is_err(),
                "expected Content-Type '{rejected}' to be rejected"
            );
        }
    }

    #[tokio::test]
    async fn streaming_body_reader_enforces_hard_byte_cap() {
        use axum::{routing::get, Router};

        let payload = "A".repeat(256 * 1024);
        let app = Router::new().route(
            "/big",
            get(move || {
                let body = payload.clone();
                async move { body }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });

        let resp = reqwest::Client::new()
            .get(format!("http://{addr}/big"))
            .send()
            .await
            .unwrap();
        let bytes = read_response_body_capped(resp, 16 * 1024).await.unwrap();
        assert_eq!(bytes.len(), 16 * 1024);

        server.abort();
    }

    #[test]
    fn inspect_cache_respects_ttl_and_max_entries() {
        let sample = analyze_site_html(
            "https://a.example",
            "/",
            200,
            &HeaderMap::new(),
            "<html></html>",
        );
        let cache = InspectSiteCache::new(Duration::from_secs(60), 2);
        cache.insert("https://a.example/".into(), sample.clone());
        cache.insert("https://b.example/".into(), sample.clone());
        assert!(cache.get("https://a.example/").is_some());
        assert!(cache.get("https://b.example/").is_some());

        cache.insert("https://c.example/".into(), sample.clone());
        let present = [
            "https://a.example/",
            "https://b.example/",
            "https://c.example/",
        ]
        .iter()
        .filter(|k| cache.get(k).is_some())
        .count();
        assert_eq!(present, 2);

        let expired = InspectSiteCache::new(Duration::ZERO, 4);
        expired.insert("https://z.example/".into(), sample);
        assert!(expired.get("https://z.example/").is_none());
    }
}
