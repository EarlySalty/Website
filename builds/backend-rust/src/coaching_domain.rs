use std::sync::OnceLock;

use serde::Deserialize;
use sqlx::Row;

use crate::error::{AppError, AppResult};

macro_rules! coach_heroes_set {
    () => {
        "(cardinality(c.main_heroes) > 0 OR cardinality(c.wanted_heroes) > 0)"
    };
}

macro_rules! coach_ranks_set {
    () => {
        "(c.rank_min IS NOT NULL AND c.rank_max IS NOT NULL)"
    };
}

macro_rules! coach_experience_set {
    () => {
        "(c.coach_experience IS NOT NULL)"
    };
}

macro_rules! coach_times_set {
    () => {
        "(cardinality(c.time_keys) > 0)"
    };
}

macro_rules! coach_profile_complete {
    () => {
        concat!(
            "(",
            $crate::coaching_domain::coach_heroes_set!(),
            " AND ",
            $crate::coaching_domain::coach_ranks_set!(),
            " AND ",
            $crate::coaching_domain::coach_experience_set!(),
            " AND ",
            $crate::coaching_domain::coach_times_set!(),
            ")"
        )
    };
}

macro_rules! coach_on_vacation {
    () => {
        "(c.vacation_from IS NOT NULL AND c.vacation_until IS NOT NULL \
          AND (now() AT TIME ZONE 'Europe/Berlin')::date BETWEEN c.vacation_from AND c.vacation_until)"
    };
}

macro_rules! request_steam_linked {
    () => {
        "EXISTS (SELECT 1 FROM core.steam_links sl \
          WHERE sl.discord_id = r.discord_user_id AND sl.verified = TRUE \
            AND sl.steam_id64 IS NOT NULL)"
    };
}

pub(crate) use {
    coach_experience_set, coach_heroes_set, coach_on_vacation, coach_profile_complete,
    coach_ranks_set, coach_times_set, request_steam_linked,
};

pub const ONBOARDING_COLUMNS: &str = concat!(
    coach_profile_complete!(),
    " AS profile_complete, ",
    coach_heroes_set!(),
    " AS heroes_set, ",
    coach_ranks_set!(),
    " AS ranks_set, ",
    coach_experience_set!(),
    " AS experience_set, ",
    coach_times_set!(),
    " AS times_set"
);

pub const ONBOARDING_KEYS: [&str; 5] = [
    "profile_complete",
    "heroes_set",
    "ranks_set",
    "experience_set",
    "times_set",
];

pub fn onboarding_from_row(row: &crate::rows::DbRow) -> serde_json::Value {
    let flags: serde_json::Map<String, serde_json::Value> = ONBOARDING_KEYS
        .iter()
        .map(|key| {
            let set = row.try_get::<bool, _>(*key).unwrap_or(false);
            ((*key).to_string(), serde_json::Value::Bool(set))
        })
        .collect();
    serde_json::Value::Object(flags)
}

#[derive(Deserialize)]
struct HeroCatalog {
    heroes: Vec<Hero>,
}

#[derive(Deserialize)]
struct Hero {
    name: String,
}

fn hero_catalog() -> &'static HeroCatalog {
    static CATALOG: OnceLock<HeroCatalog> = OnceLock::new();
    CATALOG.get_or_init(|| {
        serde_json::from_str(include_str!("../../../scripts/data/heroes.json"))
            .expect("the shared hero catalog must contain named heroes")
    })
}

pub const RANKS: &[&str] = &[
    "Initiate",
    "Seeker",
    "Acolyte",
    "Sentinel",
    "Mystic",
    "Ritualist",
    "Emissary",
    "Oracle",
    "Phantom",
    "Ascendant",
    "Eternus",
];

pub const PLAYER_EXPERIENCE: &[(&str, &str)] = &[
    ("neu", "Neu (unter 50 Spiele)"),
    ("fortgeschritten", "Fortgeschritten (50 bis 300 Spiele)"),
    ("erfahren", "Erfahren (300 bis 1000 Spiele)"),
    ("veteran", "Veteran (über 1000 Spiele)"),
];

pub const COACH_EXPERIENCE: &[(&str, &str)] = &[
    ("einsteiger", "Neu als Coach"),
    ("einige", "Einige Coachings gegeben"),
    ("erfahren", "Erfahrener Coach"),
];

pub const TIMES: &[(&str, &str)] = &[
    ("werktags_nachmittag", "Werktags nachmittags"),
    ("werktags_abend", "Werktags abends"),
    ("wochenende_tagsueber", "Wochenende tagsüber"),
    ("wochenende_abend", "Wochenende abends"),
    ("flexibel", "Flexibel"),
];

pub fn label(table: &[(&'static str, &'static str)], key: &str) -> Option<&'static str> {
    table
        .iter()
        .find(|(candidate, _)| *candidate == key)
        .map(|(_, label)| *label)
}

pub fn rank_position(rank: &str) -> Option<usize> {
    RANKS.iter().position(|candidate| *candidate == rank)
}

pub fn player_experience(key: &str) -> AppResult<String> {
    label(PLAYER_EXPERIENCE, key)
        .map(|_| key.to_string())
        .ok_or_else(|| AppError::bad_request("Bitte wähle eine gültige Spielerfahrung aus."))
}

pub fn coach_experience(key: &str) -> AppResult<String> {
    label(COACH_EXPERIENCE, key)
        .map(|_| key.to_string())
        .ok_or_else(|| AppError::bad_request("Bitte wähle eine gültige Coach-Erfahrung aus."))
}

pub fn rank(name: &str) -> AppResult<String> {
    rank_position(name)
        .map(|_| name.to_string())
        .ok_or_else(|| AppError::bad_request(format!("Unbekannter Rang: {name}")))
}

pub fn time_keys(keys: &[String]) -> AppResult<Vec<String>> {
    let mut out: Vec<String> = Vec::new();
    for key in keys {
        if label(TIMES, key).is_none() {
            return Err(AppError::bad_request(format!(
                "Unbekannte Zeitangabe: {key}"
            )));
        }
        if !out.contains(key) {
            out.push(key.clone());
        }
    }
    Ok(out)
}

pub fn heroes(names: &[String]) -> AppResult<Vec<String>> {
    let mut out: Vec<String> = Vec::new();
    for name in names {
        if !hero_catalog().heroes.iter().any(|hero| hero.name == *name) {
            return Err(AppError::bad_request(format!("Unbekannter Held: {name}")));
        }
        if !out.contains(name) {
            out.push(name.clone());
        }
    }
    Ok(out)
}

pub fn string_list(value: &serde_json::Value, field: &str) -> AppResult<Vec<String>> {
    if value.is_null() {
        return Ok(Vec::new());
    }
    value
        .as_array()
        .and_then(|items| {
            items
                .iter()
                .map(|item| item.as_str().map(str::to_string))
                .collect::<Option<Vec<_>>>()
        })
        .ok_or_else(|| AppError::bad_request(format!("{field} müssen eine Liste von Texten sein.")))
}

pub fn joined_time_labels(keys: &[String]) -> String {
    keys.iter()
        .filter_map(|key| label(TIMES, key))
        .collect::<Vec<_>>()
        .join(", ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn time_keys_are_deduplicated_and_unknown_keys_rejected() {
        let keys = vec![
            "flexibel".to_string(),
            "werktags_abend".to_string(),
            "flexibel".to_string(),
        ];
        assert_eq!(
            time_keys(&keys).expect("valid"),
            vec!["flexibel".to_string(), "werktags_abend".to_string()]
        );
        assert!(time_keys(&["abends".to_string()]).is_err());
    }

    #[test]
    fn experience_domains_are_separate() {
        assert!(player_experience("veteran").is_ok());
        assert!(coach_experience("veteran").is_err());
        assert!(coach_experience("einige").is_ok());
        assert!(player_experience("einige").is_err());
    }

    #[test]
    fn profile_hero_validation_accepts_new_and_existing_heroes() {
        let names = [
            "Abrams",
            "Baba",
            "Deadman Danny",
            "Nurse Harrow",
            "Rat King",
            "Solomon",
            "Violet",
        ]
        .map(str::to_owned);
        let mut with_duplicate = names.to_vec();
        with_duplicate.push("Nurse Harrow".to_owned());

        assert_eq!(heroes(&with_duplicate).expect("known heroes"), names);
        assert!(heroes(&[]).expect("clear hero selection").is_empty());
        assert!(heroes(&["Batman".to_string()]).is_err());
    }

    #[test]
    fn rank_order_follows_canonical_list() {
        assert!(rank_position("Initiate") < rank_position("Eternus"));
        assert_eq!(rank_position("Archon"), None);
    }
}
