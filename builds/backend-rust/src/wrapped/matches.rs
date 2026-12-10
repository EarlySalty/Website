use std::{
    collections::HashMap,
    future::Future,
    sync::Arc,
    time::{Duration, Instant},
};

use chrono::{DateTime, NaiveDate, TimeZone};
use chrono_tz::Europe::Berlin;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::PgPool;
use tokio::sync::Mutex;

use crate::{app::AppState, error::AppResult, routes::precheck, upstream_log};

use super::cache;

const TOP_HERO_LIMIT: usize = 5;
const ASSET_TTL: Duration = Duration::from_secs(6 * 60 * 60);

type Names = Arc<HashMap<i64, String>>;

static HERO_NAMES: Mutex<Option<(Instant, Names)>> = Mutex::const_new(None);
static RANK_NAMES: Mutex<Option<(Instant, Names)>> = Mutex::const_new(None);

#[derive(Clone, Deserialize, Serialize)]
pub struct Match {
    match_id: i64,
    hero_id: i64,
    start_time: i64,
    match_duration_s: Option<i64>,
    player_kills: Option<i64>,
    player_deaths: Option<i64>,
    player_assists: Option<i64>,
    player_team: Option<i64>,
    match_result: Option<i64>,
    ranked_display_badge: Option<i64>,
}

pub const STEAM_ACCOUNTS: &str = "SELECT l.discord_id, CASE WHEN l.id64 >= 76561197960265728 \
     THEN l.id64 - 76561197960265728 ELSE l.id64 END AS account_id, l.primary_account, l.updated_at \
     FROM (SELECT discord_id, \
                  coalesce(steam_id64, CASE WHEN steam_id ~ '^[0-9]{1,18}$' THEN steam_id::bigint END) AS id64, \
                  primary_account, updated_at \
           FROM core.steam_links WHERE verified) l \
     WHERE l.id64 IS NOT NULL";

pub struct DeadlockOutcome {
    pub block: Option<Value>,
    pub complete: bool,
}

#[derive(Deserialize)]
struct RankAsset {
    tier: i64,
    name: String,
}

pub async fn steam_account(pool: &PgPool, discord_id: i64) -> AppResult<Option<i64>> {
    let account: Option<i64> = sqlx::query_scalar(&format!(
        "SELECT account_id FROM ({STEAM_ACCOUNTS}) a WHERE a.discord_id = $1 \
         ORDER BY a.primary_account DESC, a.updated_at DESC NULLS LAST LIMIT 1"
    ))
    .bind(discord_id)
    .fetch_optional(pool)
    .await?;
    Ok(account)
}

pub async fn deadlock_block(
    state: &AppState,
    account_id: Option<i64>,
    year: i32,
) -> AppResult<DeadlockOutcome> {
    let Some(account_id) = account_id else {
        return Ok(DeadlockOutcome {
            block: None,
            complete: true,
        });
    };
    let Some(matches) = year_matches(state, account_id, year).await? else {
        return Ok(DeadlockOutcome {
            block: None,
            complete: false,
        });
    };
    if matches.is_empty() {
        return Ok(DeadlockOutcome {
            block: None,
            complete: true,
        });
    }
    let (heroes, ranks) = tokio::join!(
        cached_names(&HERO_NAMES, || precheck::hero_names(state)),
        cached_names(&RANK_NAMES, || rank_names(state)),
    );
    let complete = heroes.is_some() && ranks.is_some();
    let heroes = heroes.unwrap_or_default();
    let ranks = ranks.unwrap_or_default();
    Ok(DeadlockOutcome {
        block: Some(summarize(&matches, &heroes, &ranks)),
        complete,
    })
}

async fn cached_names<F, Fut>(slot: &Mutex<Option<(Instant, Names)>>, load: F) -> Option<Names>
where
    F: FnOnce() -> Fut,
    Fut: Future<Output = HashMap<i64, String>>,
{
    let mut cached = slot.lock().await;
    if let Some((loaded_at, names)) = cached.as_ref() {
        if loaded_at.elapsed() < ASSET_TTL {
            return Some(names.clone());
        }
    }
    let fresh = load().await;
    if fresh.is_empty() {
        return cached.as_ref().map(|(_, names)| names.clone());
    }
    let fresh = Arc::new(fresh);
    *cached = Some((Instant::now(), fresh.clone()));
    Some(fresh)
}

async fn year_matches(
    state: &AppState,
    account_id: i64,
    year: i32,
) -> AppResult<Option<Vec<Match>>> {
    let cached = cache::matches(&state.pool, account_id, year)
        .await?
        .and_then(|c| {
            serde_json::from_value::<Vec<Match>>(c.matches)
                .ok()
                .map(|matches| (matches, c.fresh))
        });
    if let Some((matches, true)) = cached.as_ref() {
        return Ok(Some(matches.clone()));
    }
    match fetch_history(state, account_id).await {
        Some(history) => {
            let matches = in_year(history, year);
            cache::store_matches(
                &state.pool,
                account_id,
                year,
                &serde_json::to_value(&matches)?,
            )
            .await?;
            Ok(Some(matches))
        }
        None => Ok(cached.map(|(matches, _)| matches)),
    }
}

async fn fetch_history(state: &AppState, account_id: i64) -> Option<Vec<Match>> {
    let url = format!(
        "{}/players/{account_id}/match-history",
        state.cfg.deadlock_api_base.trim_end_matches('/')
    );
    let response = match state
        .http
        .get(url)
        .timeout(precheck::upstream_timeout(state))
        .send()
        .await
    {
        Ok(response) => response,
        Err(err) => {
            upstream_log::warn_request_failed("wrapped match-history", err);
            return None;
        }
    };
    if !response.status().is_success() {
        upstream_log::warn_unexpected_status("wrapped match-history", response.status());
        return None;
    }
    match response.json::<Vec<Match>>().await {
        Ok(history) => Some(history),
        Err(err) => {
            upstream_log::warn_request_failed("wrapped match-history", err);
            None
        }
    }
}

async fn rank_names(state: &AppState) -> HashMap<i64, String> {
    let url = format!(
        "{}/assets/ranks",
        state.cfg.deadlock_api_base.trim_end_matches('/')
    );
    let response = match state
        .http
        .get(url)
        .timeout(precheck::upstream_timeout(state))
        .send()
        .await
    {
        Ok(response) => response,
        Err(err) => {
            upstream_log::warn_request_failed("wrapped ranks", err);
            return HashMap::new();
        }
    };
    if !response.status().is_success() {
        upstream_log::warn_unexpected_status("wrapped ranks", response.status());
        return HashMap::new();
    }
    match response.json::<Vec<RankAsset>>().await {
        Ok(ranks) => ranks.into_iter().map(|r| (r.tier, r.name)).collect(),
        Err(err) => {
            upstream_log::warn_request_failed("wrapped ranks", err);
            HashMap::new()
        }
    }
}

fn year_bounds(year: i32) -> Option<(i64, i64)> {
    let start = Berlin.with_ymd_and_hms(year, 1, 1, 0, 0, 0).single()?;
    let end = Berlin.with_ymd_and_hms(year + 1, 1, 1, 0, 0, 0).single()?;
    Some((start.timestamp(), end.timestamp()))
}

fn in_year(history: Vec<Match>, year: i32) -> Vec<Match> {
    let Some((start, end)) = year_bounds(year) else {
        return Vec::new();
    };
    let mut by_id: HashMap<i64, Match> = HashMap::new();
    for entry in history {
        if entry.start_time >= start && entry.start_time < end {
            by_id.insert(entry.match_id, entry);
        }
    }
    let mut matches: Vec<Match> = by_id.into_values().collect();
    matches.sort_by_key(|m| (m.start_time, m.match_id));
    matches
}

fn won(m: &Match) -> bool {
    matches!((m.player_team, m.match_result), (Some(team), Some(result)) if team == result)
}

fn percent(part: usize, total: usize) -> i64 {
    if total == 0 {
        return 0;
    }
    ((part as f64) * 100.0 / (total as f64)).round() as i64
}

fn summarize(
    matches: &[Match],
    heroes: &HashMap<i64, String>,
    ranks: &HashMap<i64, String>,
) -> Value {
    let wins = matches.iter().filter(|m| won(m)).count();
    let sum = |f: fn(&Match) -> Option<i64>| matches.iter().filter_map(f).sum::<i64>();
    let mut per_hero: HashMap<i64, (usize, usize)> = HashMap::new();
    for m in matches {
        let entry = per_hero.entry(m.hero_id).or_default();
        entry.0 += 1;
        entry.1 += usize::from(won(m));
    }
    json!({
        "games": matches.len(),
        "seconds": sum(|m| m.match_duration_s),
        "winrate": percent(wins, matches.len()),
        "kills": sum(|m| m.player_kills),
        "deaths": sum(|m| m.player_deaths),
        "assists": sum(|m| m.player_assists),
        "distinct_heroes": per_hero.len(),
        "top_heroes": top_heroes(&per_hero, heroes),
        "rank": rank_journey(matches, ranks),
    })
}

fn top_heroes(
    per_hero: &HashMap<i64, (usize, usize)>,
    heroes: &HashMap<i64, String>,
) -> Vec<Value> {
    let mut known: Vec<(&String, usize, usize)> = per_hero
        .iter()
        .filter_map(|(id, (games, wins))| heroes.get(id).map(|name| (name, *games, *wins)))
        .collect();
    known.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(b.0)));
    known
        .into_iter()
        .take(TOP_HERO_LIMIT)
        .map(|(name, games, wins)| json!({ "name": name, "games": games, "winrate": percent(wins, games) }))
        .collect()
}

fn rank_journey(matches: &[Match], ranks: &HashMap<i64, String>) -> Value {
    let ranked: Vec<(&Match, i64)> = matches
        .iter()
        .filter_map(|m| m.ranked_display_badge.filter(|b| *b > 0).map(|b| (m, b)))
        .filter(|(_, badge)| ranks.contains_key(&(badge / 10)))
        .collect();
    let (Some(first), Some(latest)) = (ranked.first(), ranked.last()) else {
        return Value::Null;
    };
    let best = ranked.iter().fold(first, |best, candidate| {
        if candidate.1 > best.1 {
            candidate
        } else {
            best
        }
    });
    let step = |(m, badge): &(&Match, i64)| {
        json!({
            "rank": ranks.get(&(badge / 10)),
            "date": match_date(m.start_time).map(|d| d.to_string()),
        })
    };
    json!({ "first": step(first), "best": step(best), "latest": step(latest) })
}

fn match_date(start_time: i64) -> Option<NaiveDate> {
    DateTime::from_timestamp(start_time, 0).map(|t| t.with_timezone(&Berlin).date_naive())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ranked(match_id: i64, start_time: i64, badge: Option<i64>) -> Match {
        Match {
            match_id,
            hero_id: 1,
            start_time,
            match_duration_s: Some(1800),
            player_kills: Some(1),
            player_deaths: Some(1),
            player_assists: Some(1),
            player_team: Some(0),
            match_result: Some(0),
            ranked_display_badge: badge,
        }
    }

    #[test]
    fn rank_journey_keeps_first_best_and_latest_badge() {
        let ranks = HashMap::from([
            (8, "Oracle".to_string()),
            (9, "Phantom".to_string()),
            (11, "Eternus".to_string()),
        ]);
        let matches = vec![
            ranked(1, 1_782_000_000, Some(93)),
            ranked(2, 1_785_000_000, None),
            ranked(3, 1_785_400_000, Some(112)),
            ranked(4, 1_796_000_000, Some(84)),
        ];
        let journey = rank_journey(&matches, &ranks);
        assert_eq!(journey["first"]["rank"], "Phantom");
        assert_eq!(journey["best"]["rank"], "Eternus");
        assert_eq!(journey["latest"]["rank"], "Oracle");
    }

    #[test]
    fn year_filter_uses_berlin_new_year() {
        let before = Berlin
            .with_ymd_and_hms(2025, 12, 31, 23, 59, 0)
            .single()
            .map(|t| t.timestamp());
        let after = Berlin
            .with_ymd_and_hms(2026, 1, 1, 0, 1, 0)
            .single()
            .map(|t| t.timestamp());
        let (Some(before), Some(after)) = (before, after) else {
            panic!("Berlin timestamps must exist");
        };
        let kept = in_year(
            vec![
                ranked(1, before, None),
                ranked(2, after, None),
                ranked(2, after, None),
            ],
            2026,
        );
        assert_eq!(kept.iter().map(|m| m.match_id).collect::<Vec<_>>(), vec![2]);
    }
}
