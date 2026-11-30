use chrono::NaiveDate;
use serde_json::{json, Map, Value};
use sqlx::Row;

use crate::{
    app::AppState,
    coaching_domain::{self, ONBOARDING_COLUMNS, ONBOARDING_KEYS},
    error::{AppError, AppResult},
    rows,
};

const PROFILE_KEYS: [&str; 8] = [
    "main_heroes",
    "wanted_heroes",
    "rank_min",
    "rank_max",
    "coach_experience",
    "time_keys",
    "vacation_from",
    "vacation_until",
];

struct CoachProfile {
    main_heroes: Vec<String>,
    wanted_heroes: Vec<String>,
    rank_min: Option<String>,
    rank_max: Option<String>,
    coach_experience: Option<String>,
    time_keys: Vec<String>,
    vacation_from: Option<NaiveDate>,
    vacation_until: Option<NaiveDate>,
}

pub async fn profile_json(state: &AppState, discord_id: i64) -> AppResult<Value> {
    let sql = format!(
        "SELECT c.*, to_jsonb(c.main_heroes) AS main_heroes_list, \
                to_jsonb(c.wanted_heroes) AS wanted_heroes_list, \
                to_jsonb(c.time_keys) AS time_keys_list, {ONBOARDING_COLUMNS} \
         FROM coaching.coaches c WHERE c.discord_user_id=$1"
    );
    let row = sqlx::query(&sql)
        .bind(discord_id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::not_found("Coach-Profil nicht gefunden"))?;
    let mut obj = rows::row_json(&row)
        .as_object()
        .cloned()
        .unwrap_or_default();
    for key in ONBOARDING_KEYS.iter().skip(1) {
        obj.remove(*key);
    }
    for key in ["main_heroes", "wanted_heroes", "time_keys"] {
        obj.remove(&format!("{key}_list"));
        obj.insert(
            key.to_string(),
            rows::json_or(&row, &[&format!("{key}_list")], json!([])),
        );
    }
    obj.insert(
        "specialties".to_string(),
        rows::parse_json_or(rows::string(&row, "specialties_json"), json!([])),
    );
    obj.insert(
        "availability".to_string(),
        rows::parse_json_or(rows::string(&row, "availability_json"), json!({})),
    );
    obj.insert(
        "onboarding".to_string(),
        coaching_domain::onboarding_from_row(&row),
    );
    Ok(Value::Object(obj))
}

pub async fn apply_profile_patch(state: &AppState, discord_id: i64, body: &Value) -> AppResult<()> {
    let Some(patch) = body.as_object() else {
        return Ok(());
    };
    if !PROFILE_KEYS.iter().any(|key| patch.contains_key(*key)) {
        return Ok(());
    }
    let mut profile = load_profile(state, discord_id).await?;
    merge_patch(&mut profile, patch)?;
    validate_profile(&profile)?;
    save_profile(state, discord_id, &profile).await
}

async fn load_profile(state: &AppState, discord_id: i64) -> AppResult<CoachProfile> {
    let row = sqlx::query(
        "SELECT main_heroes, wanted_heroes, rank_min, rank_max, coach_experience, time_keys, \
                vacation_from, vacation_until \
         FROM coaching.coaches WHERE discord_user_id=$1",
    )
    .bind(discord_id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::not_found("Coach-Profil nicht gefunden"))?;
    Ok(CoachProfile {
        main_heroes: row.try_get("main_heroes")?,
        wanted_heroes: row.try_get("wanted_heroes")?,
        rank_min: row.try_get("rank_min")?,
        rank_max: row.try_get("rank_max")?,
        coach_experience: row.try_get("coach_experience")?,
        time_keys: row.try_get("time_keys")?,
        vacation_from: row.try_get("vacation_from")?,
        vacation_until: row.try_get("vacation_until")?,
    })
}

fn merge_patch(profile: &mut CoachProfile, patch: &Map<String, Value>) -> AppResult<()> {
    if let Some(value) = patch.get("main_heroes") {
        profile.main_heroes = coaching_domain::heroes(&string_list(value, "Die Haupthelden")?)?;
    }
    if let Some(value) = patch.get("wanted_heroes") {
        profile.wanted_heroes =
            coaching_domain::heroes(&string_list(value, "Die gewünschten Helden")?)?;
    }
    if let Some(value) = patch.get("rank_min") {
        profile.rank_min = optional_text(value, "Der Mindestrang")?
            .map(|rank| coaching_domain::rank(&rank))
            .transpose()?;
    }
    if let Some(value) = patch.get("rank_max") {
        profile.rank_max = optional_text(value, "Der Höchstrang")?
            .map(|rank| coaching_domain::rank(&rank))
            .transpose()?;
    }
    if let Some(value) = patch.get("coach_experience") {
        profile.coach_experience = optional_text(value, "Die Coach-Erfahrung")?
            .map(|key| coaching_domain::coach_experience(&key))
            .transpose()?;
    }
    if let Some(value) = patch.get("time_keys") {
        profile.time_keys = coaching_domain::time_keys(&string_list(value, "Die Zeiten")?)?;
    }
    if let Some(value) = patch.get("vacation_from") {
        profile.vacation_from = optional_date(value, "Der Urlaubsbeginn")?;
    }
    if let Some(value) = patch.get("vacation_until") {
        profile.vacation_until = optional_date(value, "Das Urlaubsende")?;
    }
    Ok(())
}

fn validate_profile(profile: &CoachProfile) -> AppResult<()> {
    if let (Some(min), Some(max)) = (&profile.rank_min, &profile.rank_max) {
        if coaching_domain::rank_position(min) > coaching_domain::rank_position(max) {
            return Err(AppError::bad_request(
                "Der Mindestrang darf nicht über dem Höchstrang liegen.",
            ));
        }
    }
    match (profile.vacation_from, profile.vacation_until) {
        (Some(from), Some(until)) if until < from => Err(AppError::bad_request(
            "Das Urlaubsende darf nicht vor dem Urlaubsbeginn liegen.",
        )),
        (Some(_), None) | (None, Some(_)) => Err(AppError::bad_request(
            "Bitte gib für den Urlaub Beginn und Ende an oder lass beides leer.",
        )),
        _ => Ok(()),
    }
}

async fn save_profile(state: &AppState, discord_id: i64, profile: &CoachProfile) -> AppResult<()> {
    sqlx::query(
        "UPDATE coaching.coaches SET main_heroes=$2, wanted_heroes=$3, rank_min=$4, rank_max=$5, \
                coach_experience=$6, time_keys=$7, vacation_from=$8, vacation_until=$9, \
                updated_at=now() \
         WHERE discord_user_id=$1",
    )
    .bind(discord_id)
    .bind(&profile.main_heroes)
    .bind(&profile.wanted_heroes)
    .bind(&profile.rank_min)
    .bind(&profile.rank_max)
    .bind(&profile.coach_experience)
    .bind(&profile.time_keys)
    .bind(profile.vacation_from)
    .bind(profile.vacation_until)
    .execute(&state.pool)
    .await?;
    Ok(())
}

fn string_list(value: &Value, field: &str) -> AppResult<Vec<String>> {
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

fn optional_text(value: &Value, field: &str) -> AppResult<Option<String>> {
    match value {
        Value::Null => Ok(None),
        Value::String(text) if text.trim().is_empty() => Ok(None),
        Value::String(text) => Ok(Some(text.trim().to_string())),
        _ => Err(AppError::bad_request(format!(
            "{field} muss ein Text sein."
        ))),
    }
}

fn optional_date(value: &Value, field: &str) -> AppResult<Option<NaiveDate>> {
    optional_text(value, field)?
        .map(|text| {
            NaiveDate::parse_from_str(&text, "%Y-%m-%d").map_err(|_| {
                AppError::bad_request(format!("{field} muss ein Datum im Format JJJJ-MM-TT sein."))
            })
        })
        .transpose()
}
