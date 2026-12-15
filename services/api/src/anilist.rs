use std::time::Duration;

use serde::Deserialize;

use crate::models::WireExternalIds;

const ANILIST_GRAPHQL_URL: &str = "https://graphql.anilist.co";

const ANILIST_MANGA_QUERY: &str = r#"
query ($search: String) {
  Media(search: $search, type: MANGA, sort: SEARCH_MATCH) {
    id
    idMal
    description(asHtml: false)
    status
    startDate { year }
    genres
    coverImage { large }
    staff(sort: [ROLE], perPage: 4) {
      edges {
        role
        node { name { full } }
      }
    }
  }
}
"#;

#[derive(Debug, Clone, Default)]
pub struct AnilistEnrichment {
    pub author: Option<String>,
    pub synopsis: Option<String>,
    pub status: Option<String>,
    pub release_year: Option<i16>,
    pub cover_url: Option<String>,
    pub tags: Vec<String>,
    pub external_ids: WireExternalIds,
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
struct AnilistMedia {
    id: Option<i64>,
    #[serde(rename = "idMal")]
    id_mal: Option<i64>,
    description: Option<String>,
    status: Option<String>,
    #[serde(rename = "startDate")]
    start_date: Option<AnilistDate>,
    #[serde(default)]
    genres: Vec<String>,
    #[serde(rename = "coverImage")]
    cover_image: Option<AnilistCover>,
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

pub fn parse_anilist_response(raw_json: &str) -> Option<AnilistEnrichment> {
    let env: GraphQlEnvelope = serde_json::from_str(raw_json).ok()?;
    let media = env.data?.media?;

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

    Some(AnilistEnrichment {
        author,
        synopsis,
        status: map_anilist_status(media.status.as_deref()),
        release_year: media.start_date.and_then(|d| d.year),
        cover_url,
        tags: media.genres.into_iter().take(12).collect(),
        external_ids: WireExternalIds {
            mal: media.id_mal,
            anilist: media.id,
            ..Default::default()
        },
    })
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
                    "description": "<b>Taro Sakamoto</b> was the ultimate assassin.<br><br>Now he runs a store &amp; protects his family.",
                    "status": "RELEASING",
                    "startDate": { "year": 2020 },
                    "genres": ["Action", "Comedy"],
                    "coverImage": { "large": "https://s4.anilist.co/file/anilistcdn/media/manga/cover/medium/bx125828.jpg" },
                    "staff": {
                        "edges": [
                            { "role": "Story & Art", "node": { "name": { "full": "Yuto Suzuki" } } }
                        ]
                    }
                }
            }
        }"#;

        let parsed = parse_anilist_response(sample).expect("parsed enrichment");
        assert_eq!(parsed.author.as_deref(), Some("Yuto Suzuki"));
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
            .cover_url
            .as_deref()
            .unwrap()
            .starts_with("https://s4.anilist.co/"));
    }
}
