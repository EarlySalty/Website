use axum::{
    extract::{Query, State},
    http::header,
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{
    app::AppState,
    error::{AppError, AppResult},
    patch_book::PatchFilter,
    rows,
};

pub async fn patch_timeline(State(state): State<AppState>) -> AppResult<impl IntoResponse> {
    let book = state.patch_book.read(&state.brain_pool).await?;
    Ok((
        [(header::CONTENT_TYPE, "application/json")],
        book.overview(),
    ))
}

#[derive(Default, Deserialize)]
pub struct PatchEventsQuery {
    search: Option<String>,
    entity_type: Option<String>,
    change_type: Option<String>,
    source: Option<String>,
    entity: Option<String>,
    patch: Option<String>,
    limit: Option<u32>,
    offset: Option<u32>,
}

impl PatchEventsQuery {
    fn validate(&self) -> AppResult<()> {
        for value in [
            &self.search,
            &self.entity_type,
            &self.change_type,
            &self.source,
            &self.entity,
            &self.patch,
        ]
        .into_iter()
        .flatten()
        {
            if value.len() > 512 {
                return Err(AppError::bad_request("Der Filter ist zu lang."));
            }
        }
        Ok(())
    }

    fn filter(self) -> PatchFilter {
        PatchFilter {
            search: self.search,
            entity_type: self.entity_type,
            change_type: self.change_type,
            source: self.source,
            entity: self.entity,
            patch: self.patch,
        }
        .normalized()
    }
}

pub async fn patch_timeline_events(
    State(state): State<AppState>,
    Query(query): Query<PatchEventsQuery>,
) -> AppResult<Json<Value>> {
    query.validate()?;
    let limit = query.limit.unwrap_or(20).clamp(1, 50) as usize;
    let offset = query.offset.unwrap_or(0) as usize;
    let book = state.patch_book.read(&state.brain_pool).await?;
    let (events, has_more) = book.events(&query.filter(), offset, limit);
    let next_offset = has_more.then_some(offset + events.len());
    Ok(Json(json!({
        "events": events,
        "next_offset": next_offset,
        "has_more": has_more,
    })))
}

pub async fn patch_notes(State(state): State<AppState>) -> AppResult<Json<Value>> {
    let patch_rows = sqlx::query(
        r#"
        SELECT id, title, url, posted_at, translated_content, raw_content
        FROM patchnotes.changelog_posts
        ORDER BY posted_at DESC NULLS LAST, id DESC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let patches = patch_rows
        .iter()
        .map(|row| {
            let translated = rows::string(row, "translated_content").unwrap_or_default();
            let raw = rows::string(row, "raw_content").unwrap_or_default();
            let content = if translated.trim().is_empty() {
                raw
            } else {
                translated
            };
            json!({
                "id": rows::value_from_row(row, "id"),
                "title": rows::string(row, "title").unwrap_or_else(|| "Patch Notes".to_string()),
                "url": rows::string(row, "url"),
                "posted_at": rows::value_from_row(row, "posted_at"),
                "translated_content": content,
                "sections": infer_sections(&content),
            })
        })
        .collect::<Vec<_>>();

    Ok(Json(json!({ "patches": patches })))
}

fn infer_sections(content: &str) -> Vec<&'static str> {
    let lower = content.to_ascii_lowercase();
    let mut sections = Vec::new();
    if lower.contains("item") || lower.contains("weapon") || lower.contains("spirit") {
        sections.push("items");
    }
    if lower.contains("hero") || lower.contains("held") || lower.contains("ability") {
        sections.push("helden");
    }
    if sections.is_empty()
        || lower.contains("general")
        || lower.contains("map")
        || lower.contains("matchmaking")
    {
        sections.push("allgemein");
    }
    sections
}
