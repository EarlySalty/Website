use std::{
    cmp::Reverse,
    collections::{BTreeMap, HashMap, HashSet},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
};

use axum::body::Bytes;
use chrono::{DateTime, Utc};
use serde_json::{json, Value};
use sqlx::{postgres::PgRow, PgPool, Row};
use tokio::sync::{Mutex, RwLock};
use url::Url;

use crate::error::{AppError, AppResult};

const GENERAL_NAME: &str = "General";
const NO_CHANGE_TYPE: &str = "none";
const TOP_ENTITIES: usize = 5;

#[derive(Default)]
pub struct PatchBookCache {
    current: RwLock<Option<Arc<PatchBook>>>,
    reload: Mutex<()>,
    failed_reloads: AtomicU64,
}

impl PatchBookCache {
    pub async fn read(&self, pool: &PgPool) -> AppResult<Arc<PatchBook>> {
        let kept = self.current.read().await.clone();
        match (self.refresh(pool, kept.as_ref()).await, kept) {
            (Err(err), Some(book)) => {
                tracing::warn!(
                    ?err,
                    version = book.version,
                    "Patchdaten nicht aktualisierbar, letzter Stand bleibt"
                );
                Ok(book)
            }
            (result, _) => result,
        }
    }

    async fn refresh(
        &self,
        pool: &PgPool,
        kept: Option<&Arc<PatchBook>>,
    ) -> AppResult<Arc<PatchBook>> {
        let failed_before = self.failed_reloads.load(Ordering::Acquire);
        let version = published_version(pool).await?;
        if let Some(book) = kept.filter(|book| book.version == version) {
            return Ok(book.clone());
        }
        let _reloading = self.reload.lock().await;
        if let Some(book) = self.current.read().await.as_ref() {
            let reloaded = kept.is_none_or(|kept| kept.version != book.version);
            if reloaded && book.version >= version {
                return Ok(book.clone());
            }
        }
        if self.failed_reloads.load(Ordering::Acquire) != failed_before {
            return Err(unavailable());
        }
        match PatchBook::load(pool).await {
            Ok(book) => {
                let book = Arc::new(book);
                *self.current.write().await = Some(book.clone());
                Ok(book)
            }
            Err(err) => {
                self.failed_reloads.fetch_add(1, Ordering::AcqRel);
                Err(err)
            }
        }
    }
}

fn unavailable() -> AppError {
    AppError::service_unavailable("Die Patchdaten sind gerade nicht verfügbar.")
}

fn unpublished() -> AppError {
    tracing::error!("Patchdaten ohne veröffentlichte Version");
    unavailable()
}

async fn published_version(pool: &PgPool) -> AppResult<i64> {
    sqlx::query_scalar("SELECT version FROM serve.patch_page_version")
        .fetch_optional(pool)
        .await?
        .ok_or_else(unpublished)
}

pub struct PatchBook {
    version: i64,
    lines: Vec<PatchLine>,
    overview: Bytes,
}

impl PatchBook {
    async fn load(pool: &PgPool) -> AppResult<Self> {
        let rows = sqlx::query(
            "SELECT v.version, l.patch_id, l.line_no, l.piece, l.title, l.url, l.released_at, \
             l.section, l.entity_type, l.entity_name, l.ability_name, l.change_type, l.line_text, \
             l.old_value, l.new_value, l.stat_name \
             FROM serve.patch_page_version v \
             LEFT JOIN serve.patch_page_line_head l ON true \
             ORDER BY l.released_at DESC, l.patch_id, l.line_no, l.piece",
        )
        .fetch_all(pool)
        .await?;
        let first = rows.first().ok_or_else(unpublished)?;
        let version = first.try_get("version")?;
        if first.try_get::<Option<i64>, _>("patch_id")?.is_none() {
            tracing::error!(version, "Veröffentlichte Patchdaten sind leer");
            return Err(unavailable());
        }
        let lines = rows
            .iter()
            .map(PatchLine::from_row)
            .collect::<Result<Vec<_>, _>>()?;
        let overview = Bytes::from(serde_json::to_vec(&overview(&lines))?);
        Ok(Self {
            version,
            lines,
            overview,
        })
    }

    pub fn overview(&self) -> Bytes {
        self.overview.clone()
    }

    pub fn events(&self, filter: &PatchFilter, offset: usize, limit: usize) -> (Vec<Value>, bool) {
        let mut found = self
            .lines
            .iter()
            .filter(|line| filter.matches(line))
            .skip(offset);
        let events = found.by_ref().take(limit).map(PatchLine::event).collect();
        (events, found.next().is_some())
    }
}

struct PatchLine {
    patch_id: i64,
    line_no: i32,
    piece: i32,
    title: String,
    url: String,
    source_kind: &'static str,
    released_at: DateTime<Utc>,
    section: String,
    entity_type: String,
    entity_name: Option<String>,
    ability_name: Option<String>,
    change_type: Option<String>,
    line_text: String,
    old_value: Option<String>,
    new_value: Option<String>,
    search_text: String,
}

impl PatchLine {
    fn from_row(row: &PgRow) -> Result<Self, sqlx::Error> {
        let url: String = row.try_get("url")?;
        let stat_name: Option<String> = row.try_get("stat_name")?;
        let mut line = Self {
            patch_id: row.try_get("patch_id")?,
            line_no: row.try_get("line_no")?,
            piece: row.try_get("piece")?,
            title: row.try_get("title")?,
            source_kind: source_kind(&url),
            url,
            released_at: row.try_get("released_at")?,
            section: row.try_get("section")?,
            entity_type: row.try_get("entity_type")?,
            entity_name: row.try_get("entity_name")?,
            ability_name: row.try_get("ability_name")?,
            change_type: row.try_get("change_type")?,
            line_text: row.try_get("line_text")?,
            old_value: row.try_get("old_value")?,
            new_value: row.try_get("new_value")?,
            search_text: String::new(),
        };
        line.search_text = line.searchable(stat_name.as_deref());
        Ok(line)
    }

    fn searchable(&self, stat_name: Option<&str>) -> String {
        [
            Some(self.title.as_str()),
            Some(self.name()),
            self.ability_name.as_deref(),
            Some(self.section.as_str()),
            self.change_type.as_deref(),
            Some(self.line_text.as_str()),
            self.old_value.as_deref(),
            self.new_value.as_deref(),
            stat_name,
        ]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
    }

    fn name(&self) -> &str {
        self.entity_name.as_deref().unwrap_or(GENERAL_NAME)
    }

    fn change_key(&self) -> &str {
        self.change_type.as_deref().unwrap_or(NO_CHANGE_TYPE)
    }

    fn has_values(&self) -> bool {
        self.old_value.is_some() || self.new_value.is_some()
    }

    fn owner_type(&self) -> &str {
        match self.entity_type.as_str() {
            "ability" => "hero",
            other => other,
        }
    }

    fn facets(&self) -> impl Iterator<Item = (&str, &str)> {
        let ability = self
            .ability_name
            .as_deref()
            .filter(|_| self.entity_type == "ability")
            .map(|name| ("ability", name));
        std::iter::once((self.owner_type(), self.name())).chain(ability)
    }

    fn event(&self) -> Value {
        json!({
            "id": format!("{}-{}-{}", self.patch_id, self.line_no, self.piece),
            "patch_id": self.patch_id.to_string(),
            "patch_title": self.title,
            "url": self.url,
            "source_kind": self.source_kind,
            "posted_at": self.released_at.to_rfc3339(),
            "line_index": self.line_no,
            "piece": self.piece,
            "section": self.section,
            "entity_type": self.entity_type,
            "entity_name": self.name(),
            "ability_name": self.ability_name,
            "change_type": self.change_type,
            "line_text": self.line_text,
            "old_value": self.old_value,
            "new_value": self.new_value,
        })
    }
}

fn source_kind(url: &str) -> &'static str {
    let parsed = Url::parse(url).ok();
    match parsed.as_ref().and_then(Url::host_str) {
        Some("forums.playdeadlock.com") => "forum",
        Some("store.steampowered.com" | "steamcommunity.com") => "steam",
        _ => "other",
    }
}

#[derive(Default)]
pub struct PatchFilter {
    pub search: Option<String>,
    pub entity_type: Option<String>,
    pub change_type: Option<String>,
    pub source: Option<String>,
    pub entity: Option<String>,
    pub patch: Option<String>,
}

impl PatchFilter {
    pub fn normalized(self) -> Self {
        let chosen = |value: Option<String>| value.filter(|value| value != "all");
        Self {
            search: self.search.map(|value| value.to_lowercase()),
            entity_type: chosen(self.entity_type),
            change_type: chosen(self.change_type).map(current_change_type),
            source: chosen(self.source),
            entity: self.entity,
            patch: self.patch.map(current_patch_id),
        }
    }

    fn matches(&self, line: &PatchLine) -> bool {
        accepts(&self.change_type, line.change_key())
            && accepts(&self.source, line.source_kind)
            && self.matches_patch(line)
            && line
                .facets()
                .any(|(kind, name)| accepts(&self.entity_type, kind) && accepts(&self.entity, name))
            && self
                .search
                .as_deref()
                .is_none_or(|text| line.search_text.contains(text))
    }

    fn matches_patch(&self, line: &PatchLine) -> bool {
        self.patch
            .as_deref()
            .is_none_or(|patch| patch == line.url || patch == line.patch_id.to_string())
    }
}

fn accepts(wanted: &Option<String>, value: &str) -> bool {
    wanted.as_deref().is_none_or(|wanted| wanted == value)
}

fn current_change_type(name: String) -> String {
    match name.as_str() {
        "fix" => "bugfix".into(),
        "mechanic_change" | "balance_delta" | "change" => "changed".into(),
        _ => name,
    }
}

fn current_patch_id(id: String) -> String {
    match id.strip_prefix("patch_") {
        Some(number) => number.into(),
        None => id,
    }
}

#[derive(Default)]
struct ChangeCounts {
    lines: u64,
    with_values: u64,
    by_type: BTreeMap<String, u64>,
}

impl ChangeCounts {
    fn of(lines: &[PatchLine]) -> Self {
        let mut counts = Self::default();
        for line in lines {
            counts.add(line);
        }
        counts
    }

    fn add(&mut self, line: &PatchLine) {
        self.lines += 1;
        self.with_values += u64::from(line.has_values());
        *self.by_type.entry(line.change_key().into()).or_default() += 1;
    }

    fn of_type(&self, change_type: &str) -> u64 {
        self.by_type.get(change_type).copied().unwrap_or_default()
    }
}

struct EntityHistory<'a> {
    counts: ChangeCounts,
    patches: HashSet<i64>,
    oldest: &'a PatchLine,
    latest: &'a PatchLine,
}

impl<'a> EntityHistory<'a> {
    fn starting_with(line: &'a PatchLine) -> Self {
        Self {
            counts: ChangeCounts::default(),
            patches: HashSet::new(),
            oldest: line,
            latest: line,
        }
    }

    fn add_older(&mut self, line: &'a PatchLine) {
        self.counts.add(line);
        self.patches.insert(line.patch_id);
        self.oldest = line;
        if line.patch_id == self.latest.patch_id {
            self.latest = line;
        }
    }

    fn json(&self, entity_type: &str, entity_name: &str) -> Value {
        json!({
            "entity_type": entity_type,
            "entity_name": entity_name,
            "event_count": self.counts.lines,
            "patch_count": self.patches.len(),
            "first_posted_at": self.oldest.released_at.to_rfc3339(),
            "latest_posted_at": self.latest.released_at.to_rfc3339(),
            "buff_events": self.counts.of_type("buff"),
            "nerf_events": self.counts.of_type("nerf"),
            "fix_events": self.counts.of_type("bugfix"),
            "mechanic_events": self.counts.of_type("changed"),
            "added_events": self.counts.of_type("added"),
            "removed_events": self.counts.of_type("removed"),
            "value_events": self.counts.with_values,
            "latest_patch_id": self.latest.patch_id.to_string(),
            "latest_patch_title": self.latest.title,
            "latest_patch_url": self.latest.url,
            "latest_change_type": self.latest.change_type,
            "latest_line": self.latest.line_text,
        })
    }
}

fn overview(newest_first: &[PatchLine]) -> Value {
    let entities = entity_histories(newest_first);
    let mut patches = newest_first
        .chunk_by(|left, right| left.patch_id == right.patch_id)
        .collect::<Vec<_>>();
    patches.sort_by_key(|patch| (patch[0].released_at, patch[0].patch_id));
    json!({
        "summary": summary(newest_first, patches.len(), &entities),
        "patches": patches.into_iter().map(patch_json).collect::<Vec<_>>(),
        "entities": entities
            .iter()
            .map(|((entity_type, name), history)| history.json(entity_type, name))
            .collect::<Vec<_>>(),
    })
}

type NamedHistory<'a> = ((&'a str, &'a str), EntityHistory<'a>);

fn entity_histories(newest_first: &[PatchLine]) -> Vec<NamedHistory<'_>> {
    let mut histories = HashMap::new();
    for line in newest_first {
        for facet in line.facets() {
            histories
                .entry(facet)
                .or_insert_with(|| EntityHistory::starting_with(line))
                .add_older(line);
        }
    }
    let mut histories = histories.into_iter().collect::<Vec<_>>();
    histories.sort_by_key(|((kind, name), history)| {
        (
            Reverse(history.counts.lines),
            Reverse(history.patches.len()),
            *name,
            *kind,
        )
    });
    histories
}

fn summary(newest_first: &[PatchLine], patches: usize, entities: &[NamedHistory<'_>]) -> Value {
    let counts = ChangeCounts::of(newest_first);
    let from = |source| {
        newest_first
            .iter()
            .filter(|line| line.source_kind == source)
            .count()
    };
    let mut entity_types = BTreeMap::<&str, u64>::new();
    for line in newest_first {
        *entity_types.entry(&line.entity_type).or_default() += 1;
    }
    json!({
        "total_events": counts.lines,
        "total_patches": patches,
        "named_entities": entities.iter().filter(|((kind, _), _)| *kind != "general").count(),
        "value_events": counts.with_values,
        "forum_events": from("forum"),
        "steam_events": from("steam"),
        "first_posted_at": newest_first.last().map(|line| line.released_at.to_rfc3339()),
        "latest_posted_at": newest_first.first().map(|line| line.released_at.to_rfc3339()),
        "entity_types": entity_types,
        "change_types": counts.by_type,
    })
}

fn patch_json(lines: &[PatchLine]) -> Value {
    let patch = &lines[0];
    let counts = ChangeCounts::of(lines);
    let about = |wanted| {
        lines
            .iter()
            .filter(|line| line.facets().any(|(kind, _)| kind == wanted))
            .count()
    };
    json!({
        "patch_id": patch.patch_id.to_string(),
        "title": patch.title,
        "url": patch.url,
        "source_kind": patch.source_kind,
        "posted_at": patch.released_at.to_rfc3339(),
        "event_count": counts.lines,
        "hero_events": about("hero"),
        "item_events": about("item"),
        "ability_events": about("ability"),
        "general_events": about("general"),
        "objective_events": about("objective"),
        "buff_events": counts.of_type("buff"),
        "nerf_events": counts.of_type("nerf"),
        "fix_events": counts.of_type("bugfix"),
        "rework_events": counts.of_type("rework"),
        "value_events": counts.with_values,
        "top_entities": top_entities(lines),
    })
}

fn top_entities(lines: &[PatchLine]) -> Vec<Value> {
    let mut counts = HashMap::<(&str, &str), u64>::new();
    for line in lines {
        let name = line.entity_name.as_deref().unwrap_or(&line.section);
        *counts.entry((line.owner_type(), name)).or_default() += 1;
    }
    let mut counts = counts.into_iter().collect::<Vec<_>>();
    counts.sort_by_key(|((kind, name), count)| (Reverse(*count), *name, *kind));
    counts
        .into_iter()
        .take(TOP_ENTITIES)
        .map(|((entity_type, entity_name), event_count)| {
            json!({
                "entity_type": entity_type,
                "entity_name": entity_name,
                "event_count": event_count,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::source_kind;

    #[test]
    fn source_kind_follows_only_the_url_host() {
        for (url, expected) in [
            ("https://forums.playdeadlock.com/threads/1/", "forum"),
            ("https://store.steampowered.com/news/app/1422450", "steam"),
            ("https://steamcommunity.com/games/1422450/detail/1", "steam"),
            ("https://evil.test/?x=store.steampowered.com", "other"),
            ("https://steamcommunity.com.evil.test/", "other"),
            ("keine Adresse", "other"),
        ] {
            assert_eq!(source_kind(url), expected, "{url}");
        }
    }
}
