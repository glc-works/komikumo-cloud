use std::time::Duration;

use serde::Deserialize;

use crate::models::{OfficialLinkRecord, TrackerListingRecord, WireExternalIds, WorkAliasRecord};

const ANILIST_GRAPHQL_URL: &str = "https://graphql.anilist.co";

const ANILIST_MANGA_QUERY: &str = r#"
query ($search: String) {
  Media(search: $search, type: MANGA, sort: SEARCH_MATCH) {
    id
    idMal
    siteUrl
    countryOfOrigin
    popularity
    averageScore
    title { romaji english native }
    synonyms
    description(asHtml: false)
    status
    startDate { year }
    genres
    tags { name rank isMediaSpoiler isGeneralSpoiler isAdult }
    coverImage { large }
    externalLinks { site url type language }
    staff(sort: [ROLE], perPage: 4) {
      edges {
        role
        node { name { full } }
      }
    }
  }
}
"#;

const ANILIST_CATALOG_PAGE_QUERY: &str = r#"
query ($page: Int, $perPage: Int, $sort: [MediaSort], $genre: String, $country: CountryCode) {
  Page(page: $page, perPage: $perPage) {
    pageInfo {
      currentPage
      hasNextPage
    }
    media(
      type: MANGA
      format_in: [MANGA, ONE_SHOT]
      isAdult: false
      sort: $sort
      genre: $genre
      countryOfOrigin: $country
    ) {
      id
      idMal
      siteUrl
      countryOfOrigin
      popularity
      averageScore
      title { romaji english native }
      synonyms
      description(asHtml: false)
      status
      startDate { year }
      genres
      tags { name rank isMediaSpoiler isGeneralSpoiler isAdult }
      coverImage { large }
      externalLinks { site url type language }
      staff(sort: [ROLE], perPage: 4) {
        edges {
          role
          node { name { full } }
        }
      }
    }
  }
}
"#;

#[derive(Debug, Clone, Default)]
pub struct AnilistEnrichment {
    pub canonical_title: Option<String>,
    pub author: Option<String>,
    pub synopsis: Option<String>,
    pub status: Option<String>,
    pub release_year: Option<i16>,
    pub cover_url: Option<String>,
    pub tags: Vec<String>,
    pub popularity: Option<i32>,
    pub average_score: Option<i16>,
    pub external_ids: WireExternalIds,
    pub aliases: Vec<WorkAliasRecord>,
    pub tracker_listings: Vec<TrackerListingRecord>,
    pub official_links: Vec<OfficialLinkRecord>,
}

#[derive(Debug, Clone)]
pub struct AnilistPageResponse {
    pub has_next_page: bool,
    pub items: Vec<AnilistEnrichment>,
    pub rate_limit_remaining: Option<u32>,
}

#[derive(Debug)]
pub enum AnilistPageFetchError {
    RateLimited { retry_after_secs: u64 },
    Http(String),
    Parse,
}

#[derive(Debug, Deserialize)]
struct GraphQlEnvelope {
    data: Option<GraphQlData>,
}

#[derive(Debug, Deserialize)]
struct GraphQlData {
    #[serde(rename = "Media")]
    media: Option<AnilistMedia>,
}

#[derive(Debug, Deserialize)]
struct GraphQlPageEnvelope {
    data: Option<GraphQlPageData>,
}

#[derive(Debug, Deserialize)]
struct GraphQlPageData {
    #[serde(rename = "Page")]
    page: Option<AnilistPage>,
}

#[derive(Debug, Deserialize)]
struct AnilistPage {
    #[serde(rename = "pageInfo")]
    page_info: Option<AnilistPageInfo>,
    #[serde(default)]
    media: Vec<AnilistMedia>,
}

#[derive(Debug, Deserialize)]
struct AnilistPageInfo {
    #[serde(rename = "hasNextPage", default)]
    has_next_page: bool,
}

#[derive(Debug, Deserialize)]
struct AnilistTitle {
    romaji: Option<String>,
    english: Option<String>,
    native: Option<String>,
}

#[derive(Debug, Deserialize)]
struct AnilistExternalLink {
    site: Option<String>,
    url: Option<String>,
    #[serde(rename = "type")]
    link_type: Option<String>,
    language: Option<String>,
}

#[derive(Debug, Deserialize)]
struct AnilistTag {
    name: Option<String>,
    rank: Option<i32>,
    #[serde(rename = "isMediaSpoiler", default)]
    is_media_spoiler: bool,
    #[serde(rename = "isGeneralSpoiler", default)]
    is_general_spoiler: bool,
    #[serde(rename = "isAdult", default)]
    is_adult: bool,
}

#[derive(Debug, Deserialize)]
struct AnilistMedia {
    id: Option<i64>,
    #[serde(rename = "idMal")]
    id_mal: Option<i64>,
    #[serde(rename = "siteUrl")]
    site_url: Option<String>,
    #[serde(rename = "countryOfOrigin")]
    country_of_origin: Option<String>,
    popularity: Option<i32>,
    #[serde(rename = "averageScore")]
    average_score: Option<i16>,
    title: Option<AnilistTitle>,
    #[serde(default)]
    synonyms: Vec<String>,
    description: Option<String>,
    status: Option<String>,
    #[serde(rename = "startDate")]
    start_date: Option<AnilistDate>,
    #[serde(default)]
    genres: Vec<String>,
    #[serde(default)]
    tags: Vec<AnilistTag>,
    #[serde(rename = "coverImage")]
    cover_image: Option<AnilistCover>,
    #[serde(rename = "externalLinks", default)]
    external_links: Vec<AnilistExternalLink>,
    staff: Option<AnilistStaffConnection>,
}

#[derive(Debug, Deserialize)]
struct AnilistDate {
    year: Option<i16>,
}

#[derive(Debug, Deserialize)]
struct AnilistCover {
    large: Option<String>,
}

#[derive(Debug, Deserialize)]
struct AnilistStaffConnection {
    #[serde(default)]
    edges: Vec<AnilistStaffEdge>,
}

#[derive(Debug, Deserialize)]
struct AnilistStaffEdge {
    role: Option<String>,
    node: Option<AnilistStaffNode>,
}

#[derive(Debug, Deserialize)]
struct AnilistStaffNode {
    name: Option<AnilistStaffName>,
}

#[derive(Debug, Deserialize)]
struct AnilistStaffName {
    full: Option<String>,
}

pub fn strip_html_tags(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut in_tag = false;
    for ch in raw.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                if !out.ends_with(' ') {
                    out.push(' ');
                }
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&quot;", "\"")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&#39;", "'")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn map_anilist_status(raw: Option<&str>) -> Option<String> {
    match raw?.trim().to_ascii_uppercase().as_str() {
        "RELEASING" => Some("ongoing".to_string()),
        "FINISHED" => Some("completed".to_string()),
        "HIATUS" => Some("hiatus".to_string()),
        "CANCELLED" => Some("cancelled".to_string()),
        _ => None,
    }
}

pub fn is_noisy_anilist_tag(raw: &str) -> bool {
    let norm = raw.trim().to_ascii_lowercase().replace(['-', '_'], " ");
    matches!(
        norm.as_str(),
        "male protagonist"
            | "female protagonist"
            | "primarily male cast"
            | "primarily female cast"
            | "primarily teen cast"
            | "primarily adult cast"
            | "primarily child cast"
            | "ensemble cast"
            | "heterosexual"
            | "full color"
            | "long strip"
            | "adapted to anime"
            | "nudity"
            | "pov"
            | "a4"
            | "4 koma"
            | "anthology"
            | "flash"
            | "webtoon"
            | "webtoons"
    )
}

fn media_to_enrichment(media: AnilistMedia) -> AnilistEnrichment {
    let synopsis = media
        .description
        .as_deref()
        .map(strip_html_tags)
        .filter(|s| !s.is_empty());

    let author = media.staff.and_then(|s| {
        let preferred = s.edges.iter().find(|e| {
            e.role
                .as_deref()
                .map(|r| {
                    let lower = r.to_ascii_lowercase();
                    lower.contains("story") || lower.contains("art") || lower.contains("original")
                })
                .unwrap_or(false)
        });
        preferred
            .or_else(|| s.edges.first())
            .and_then(|e| e.node.as_ref())
            .and_then(|n| n.name.as_ref())
            .and_then(|nm| nm.full.as_deref())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    });

    let cover_url = media
        .cover_image
        .and_then(|c| c.large)
        .map(|s| s.trim().to_string())
        .filter(|s| s.starts_with("https://"));

    let mut aliases = Vec::new();
    let mut primary_title = String::new();
    if let Some(title) = media.title.as_ref() {
        if let Some(eng) = title
            .english
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            primary_title = eng.to_string();
            aliases.push(WorkAliasRecord {
                title: eng.chars().take(240).collect(),
                kind: "anilist_english".to_string(),
            });
        }
        if let Some(rom) = title
            .romaji
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if primary_title.is_empty() {
                primary_title = rom.to_string();
            }
            aliases.push(WorkAliasRecord {
                title: rom.chars().take(240).collect(),
                kind: "anilist_romaji".to_string(),
            });
        }
        if let Some(nat) = title
            .native
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            aliases.push(WorkAliasRecord {
                title: nat.chars().take(240).collect(),
                kind: "anilist_native".to_string(),
            });
        }
    }
    for syn in media.synonyms.into_iter().take(16) {
        let clean = syn.trim();
        if !clean.is_empty() {
            aliases.push(WorkAliasRecord {
                title: clean.chars().take(240).collect(),
                kind: "anilist_synonym".to_string(),
            });
        }
    }

    let mut tracker_listings = Vec::new();
    if let Some(id) = media.id.filter(|&v| v > 0) {
        let url = media
            .site_url
            .as_deref()
            .map(str::trim)
            .filter(|u| u.starts_with("https://anilist.co/"))
            .map(str::to_string)
            .unwrap_or_else(|| format!("https://anilist.co/manga/{id}"));
        tracker_listings.push(TrackerListingRecord {
            tracker: "anilist".to_string(),
            remote_id: id.to_string(),
            listed_title: primary_title.clone(),
            url: Some(url),
        });
    }
    if let Some(mal_id) = media.id_mal.filter(|&v| v > 0) {
        let mal_title = media
            .title
            .as_ref()
            .and_then(|t| t.romaji.as_deref().or(t.english.as_deref()))
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&primary_title)
            .to_string();
        tracker_listings.push(TrackerListingRecord {
            tracker: "mal".to_string(),
            remote_id: mal_id.to_string(),
            listed_title: mal_title,
            url: Some(format!("https://myanimelist.net/manga/{mal_id}")),
        });
    }

    let mut official_links = Vec::new();
    for link in media.external_links.into_iter().take(12) {
        let kind = link
            .link_type
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_ascii_uppercase();
        if kind != "INFO" && kind != "STREAMING" {
            continue;
        }
        let Some(site) = link
            .site
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        let Some(url) = link.url.as_deref().map(str::trim).filter(|u| {
            u.starts_with("https://") && u.len() <= 500 && !u.chars().any(char::is_whitespace)
        }) else {
            continue;
        };
        official_links.push(OfficialLinkRecord {
            site: site.chars().take(80).collect(),
            url: url.to_string(),
            lang: link
                .language
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.chars().take(40).collect()),
        });
    }

    let mut merged_tags: Vec<String> = Vec::new();
    let mut seen_tags = std::collections::HashSet::new();
    let mut push_tag = |raw: &str| {
        let clean = raw.trim();
        if clean.is_empty() || merged_tags.len() >= 18 {
            return;
        }
        let key = clean.to_ascii_lowercase().replace(['-', '_'], " ");
        if seen_tags.insert(key) {
            merged_tags.push(clean.chars().take(40).collect());
        }
    };

    if let Some(origin) = media.country_of_origin.as_deref() {
        match origin.trim().to_ascii_uppercase().as_str() {
            "KR" => push_tag("Manhwa"),
            "CN" | "TW" => push_tag("Manhua"),
            _ => {}
        }
    }
    for g in &media.genres {
        push_tag(g);
    }
    let mut sub_tags: Vec<(&str, i32)> = media
        .tags
        .iter()
        .filter(|t| !t.is_media_spoiler && !t.is_general_spoiler && !t.is_adult)
        .filter_map(|t| {
            let name = t.name.as_deref()?.trim();
            let rank = t.rank.unwrap_or(0);
            if name.is_empty() || rank < 60 || is_noisy_anilist_tag(name) {
                return None;
            }
            Some((name, rank))
        })
        .collect();
    sub_tags.sort_by_key(|a| std::cmp::Reverse(a.1));
    for (name, _) in sub_tags {
        push_tag(name);
    }

    let canonical_title = if primary_title.is_empty() {
        None
    } else {
        Some(primary_title)
    };

    AnilistEnrichment {
        canonical_title,
        author,
        synopsis,
        status: map_anilist_status(media.status.as_deref()),
        release_year: media.start_date.and_then(|d| d.year),
        cover_url,
        tags: merged_tags,
        popularity: media.popularity.filter(|&p| p >= 0),
        average_score: media.average_score.filter(|&s| (0..=100).contains(&s)),
        external_ids: WireExternalIds {
            mal: media.id_mal.filter(|&v| v > 0),
            anilist: media.id.filter(|&v| v > 0),
            ..Default::default()
        },
        aliases,
        tracker_listings,
        official_links,
    }
}

pub fn parse_anilist_response(raw_json: &str) -> Option<AnilistEnrichment> {
    let env: GraphQlEnvelope = serde_json::from_str(raw_json).ok()?;
    let media = env.data?.media?;
    Some(media_to_enrichment(media))
}

pub fn parse_anilist_page_response(raw_json: &str) -> Option<(bool, Vec<AnilistEnrichment>)> {
    let env: GraphQlPageEnvelope = serde_json::from_str(raw_json).ok()?;
    let page = env.data?.page?;
    let has_next = page.page_info.map(|i| i.has_next_page).unwrap_or(false);
    let items = page
        .media
        .into_iter()
        .map(media_to_enrichment)
        .filter(|e| e.canonical_title.is_some() && e.external_ids.anilist.is_some())
        .collect();
    Some((has_next, items))
}

pub async fn fetch_anilist_metadata(title: &str) -> Option<AnilistEnrichment> {
    if std::env::var("MSYNC_DISABLE_ANILIST_ENRICH")
        .ok()
        .as_deref()
        == Some("1")
    {
        return None;
    }
    let clean = title.trim();
    if clean.is_empty() {
        return None;
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(4))
        .user_agent("msync-cloud-api/0.2 (+https://msync.glcode.id)")
        .build()
        .ok()?;

    let resp = client
        .post(ANILIST_GRAPHQL_URL)
        .json(&serde_json::json!({
            "query": ANILIST_MANGA_QUERY,
            "variables": { "search": clean }
        }))
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }
    let text = resp.text().await.ok()?;
    parse_anilist_response(&text)
}

pub async fn fetch_anilist_catalog_page(
    client: &reqwest::Client,
    page: i32,
    per_page: i32,
    sort: &str,
    genre: Option<&str>,
    country: Option<&str>,
) -> Result<AnilistPageResponse, AnilistPageFetchError> {
    // Omit unset optional filters from variables because AniList treats explicit null as IS NULL.
    let mut vars = serde_json::Map::new();
    vars.insert("page".to_string(), serde_json::json!(page));
    vars.insert("perPage".to_string(), serde_json::json!(per_page));
    vars.insert("sort".to_string(), serde_json::json!([sort]));
    if let Some(g) = genre.map(str::trim).filter(|s| !s.is_empty()) {
        vars.insert("genre".to_string(), serde_json::json!(g));
    }
    if let Some(c) = country.map(str::trim).filter(|s| !s.is_empty()) {
        vars.insert("country".to_string(), serde_json::json!(c));
    }

    let resp = client
        .post(ANILIST_GRAPHQL_URL)
        .json(&serde_json::json!({
            "query": ANILIST_CATALOG_PAGE_QUERY,
            "variables": serde_json::Value::Object(vars),
        }))
        .send()
        .await
        .map_err(|err| AnilistPageFetchError::Http(err.to_string()))?;

    let rate_limit_remaining = resp
        .headers()
        .get("x-ratelimit-remaining")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u32>().ok());

    if resp.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        let retry_after_secs = resp
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.trim().parse::<u64>().ok())
            .unwrap_or(65)
            .clamp(10, 300);
        return Err(AnilistPageFetchError::RateLimited { retry_after_secs });
    }

    if !resp.status().is_success() {
        return Err(AnilistPageFetchError::Http(format!(
            "HTTP {}",
            resp.status().as_u16()
        )));
    }

    let text = resp
        .text()
        .await
        .map_err(|err| AnilistPageFetchError::Http(err.to_string()))?;
    let (has_next_page, items) =
        parse_anilist_page_response(&text).ok_or(AnilistPageFetchError::Parse)?;

    Ok(AnilistPageResponse {
        has_next_page,
        items,
        rate_limit_remaining,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_anilist_graphql_payload_and_strips_html() {
        let sample = r#"{
            "data": {
                "Media": {
                    "id": 125828,
                    "idMal": 131334,
                    "siteUrl": "https://anilist.co/manga/125828",
                    "popularity": 88500,
                    "averageScore": 84,
                    "title": {
                        "romaji": "SAKAMOTO DAYS",
                        "english": "Sakamoto Days",
                        "native": "SAKAMOTO DAYS"
                    },
                    "synonyms": ["Sakamoto's Daily Life"],
                    "description": "<b>Taro Sakamoto</b> was the ultimate assassin.<br><br>Now he runs a store &amp; protects his family.",
                    "status": "RELEASING",
                    "startDate": { "year": 2020 },
                    "genres": ["Action", "Comedy"],
                    "coverImage": { "large": "https://s4.anilist.co/file/anilistcdn/media/manga/cover/medium/bx125828.jpg" },
                    "externalLinks": [
                        { "site": "MANGA Plus", "url": "https://mangaplus.shueisha.co.jp/titles/100127", "type": "STREAMING", "language": "English" },
                        { "site": "Twitter", "url": "https://twitter.com/example", "type": "SOCIAL", "language": "Japanese" }
                    ],
                    "staff": {
                        "edges": [
                            { "role": "Story & Art", "node": { "name": { "full": "Yuto Suzuki" } } }
                        ]
                    }
                }
            }
        }"#;

        let parsed = parse_anilist_response(sample).expect("parsed enrichment");
        assert_eq!(parsed.canonical_title.as_deref(), Some("Sakamoto Days"));
        assert_eq!(parsed.author.as_deref(), Some("Yuto Suzuki"));
        assert_eq!(parsed.popularity, Some(88500));
        assert_eq!(parsed.average_score, Some(84));
        assert_eq!(
            parsed.synopsis.as_deref(),
            Some("Taro Sakamoto was the ultimate assassin. Now he runs a store & protects his family.")
        );
        assert_eq!(parsed.status.as_deref(), Some("ongoing"));
        assert_eq!(parsed.release_year, Some(2020));
        assert_eq!(parsed.external_ids.anilist, Some(125828));
        assert_eq!(parsed.external_ids.mal, Some(131334));
        assert_eq!(parsed.tags, vec!["Action", "Comedy"]);
        assert!(parsed
            .aliases
            .iter()
            .any(|a| a.title == "Sakamoto's Daily Life" && a.kind == "anilist_synonym"));
        assert_eq!(parsed.tracker_listings.len(), 2);
        assert_eq!(parsed.official_links.len(), 1);
        assert_eq!(parsed.official_links[0].site, "MANGA Plus");
        assert!(parsed
            .cover_url
            .as_deref()
            .unwrap()
            .starts_with("https://s4.anilist.co/"));
    }

    #[test]
    fn parses_paginated_catalog_and_filters_noisy_cast_tags() {
        let sample = r#"{
            "data": {
                "Page": {
                    "pageInfo": { "currentPage": 1, "hasNextPage": true },
                    "media": [
                        {
                            "id": 106130,
                            "idMal": 114745,
                            "countryOfOrigin": "JP",
                            "popularity": 128646,
                            "averageScore": 82,
                            "title": { "romaji": "Blue Lock", "english": "Blue Lock" },
                            "genres": ["Action", "Drama", "Sports"],
                            "tags": [
                                { "name": "Male Protagonist", "rank": 96, "isMediaSpoiler": false, "isGeneralSpoiler": false, "isAdult": false },
                                { "name": "Primarily Male Cast", "rank": 94, "isMediaSpoiler": false, "isGeneralSpoiler": false, "isAdult": false },
                                { "name": "Football", "rank": 92, "isMediaSpoiler": false, "isGeneralSpoiler": false, "isAdult": false },
                                { "name": "Battle Royale", "rank": 85, "isMediaSpoiler": false, "isGeneralSpoiler": false, "isAdult": false },
                                { "name": "Secret Twist", "rank": 90, "isMediaSpoiler": true, "isGeneralSpoiler": false, "isAdult": false }
                            ],
                            "coverImage": { "large": "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx106130.jpg" }
                        },
                        {
                            "id": 105398,
                            "countryOfOrigin": "KR",
                            "popularity": 291601,
                            "averageScore": 84,
                            "title": { "romaji": "Na Honjaman Level Up", "english": "Solo Leveling" },
                            "genres": ["Action", "Fantasy"],
                            "tags": [
                                { "name": "Full Color", "rank": 95, "isMediaSpoiler": false, "isGeneralSpoiler": false, "isAdult": false },
                                { "name": "Dungeon", "rank": 91, "isMediaSpoiler": false, "isGeneralSpoiler": false, "isAdult": false }
                            ]
                        }
                    ]
                }
            }
        }"#;

        let (has_next, items) = parse_anilist_page_response(sample).expect("parsed page");
        assert!(has_next);
        assert_eq!(items.len(), 2);

        assert_eq!(items[0].canonical_title.as_deref(), Some("Blue Lock"));
        assert_eq!(items[0].popularity, Some(128646));
        assert_eq!(items[0].average_score, Some(82));
        assert!(items[0].tags.contains(&"Football".to_string()));
        assert!(items[0].tags.contains(&"Battle Royale".to_string()));
        assert!(!items[0].tags.contains(&"Male Protagonist".to_string()));
        assert!(!items[0].tags.contains(&"Primarily Male Cast".to_string()));
        assert!(!items[0].tags.contains(&"Secret Twist".to_string()));

        assert_eq!(items[1].canonical_title.as_deref(), Some("Solo Leveling"));
        assert!(items[1].tags.contains(&"Manhwa".to_string()));
        assert!(items[1].tags.contains(&"Dungeon".to_string()));
        assert!(!items[1].tags.contains(&"Full Color".to_string()));
    }
}
