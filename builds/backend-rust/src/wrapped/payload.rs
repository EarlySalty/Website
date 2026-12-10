use serde_json::{json, Map, Value};

use super::discord::DiscordData;

const DISCORD_CDN: &str = "https://cdn.discordapp.com/";
const TWITCH_CDN: &str = "https://static-cdn.jtvnw.net/";
const COMMUNITY_MESSAGES: [(i32, &str); 1] = [(
    2026,
    "Wir sind dieses Jahr unglaublich weit gekommen. Aus ein paar Leuten im Voice ist eine Community geworden, die zusammen zockt, streamt, coacht und sich gegenseitig hochzieht. Ich bin auf jeden Einzelnen von euch stolz. Danke, dass du ein Teil davon bist.",
)];
const COMMUNITY_SIGNATURE: &str = "Nani";

pub struct Links {
    pub twitch: bool,
    pub steam: bool,
}

pub struct Parts<'a> {
    pub year: i32,
    pub discord_id: i64,
    pub session_name: &'a str,
    pub session_avatar: Option<&'a str>,
    pub discord: DiscordData,
    pub community: Value,
    pub twitch: Option<Value>,
    pub twitch_person_ids: Vec<i64>,
    pub deadlock: Option<Value>,
    pub links: Links,
}

pub struct Built {
    pub payload: Value,
    pub person_ids: Vec<i64>,
}

pub fn opted_out(year: i32) -> Value {
    json!({ "schema": 2, "year": year, "state": "opted_out" })
}

pub fn assemble(parts: Parts<'_>) -> Option<Built> {
    let year = parts.year;
    let profile = &parts.discord.profile;
    let has_voice = flag(profile, "has_voice");
    let has_text = flag(profile, "has_text");
    if !has_voice && !has_text && parts.twitch.is_none() && parts.deadlock.is_none() {
        return None;
    }
    let mut person_ids = parts.twitch_person_ids.clone();
    let voice = has_voice.then(|| voice_block(profile, &parts.discord.voice, &mut person_ids));
    let text = has_text.then(|| text_block(profile, &parts.discord.text, &mut person_ids));
    let name = text_of(profile, "name")
        .unwrap_or(parts.session_name)
        .to_string();
    let avatar = avatar_url(parts.discord_id, text_of(profile, "avatar")).or_else(|| {
        parts
            .session_avatar
            .filter(|url| url.starts_with(DISCORD_CDN))
            .map(str::to_string)
    });
    let payload = json!({
        "schema": 2,
        "year": year,
        "user": { "name": name, "avatar_url": avatar },
        "links": { "twitch": parts.links.twitch, "steam": parts.links.steam },
        "discord": {
            "joined_at": profile.get("joined_at"),
            "streak_days": has_voice.then(|| int(&parts.discord.voice, "streak_days")),
            "voice": voice,
            "text": text,
            "rhythm": has_voice.then(|| rhythm(&parts.discord.voice)),
            "months": (has_voice || has_text).then(|| months(year, &parts.discord.voice, &parts.discord.text)),
        },
        "twitch": parts.twitch.as_ref().map(twitch_block),
        "deadlock": parts.deadlock,
        "community": community_block(&parts.community, year),
    });
    person_ids.sort_unstable();
    person_ids.dedup();
    Some(Built {
        payload,
        person_ids,
    })
}

fn voice_block(profile: &Value, voice: &Value, person_ids: &mut Vec<i64>) -> Value {
    let longest = voice.get("longest").unwrap_or(&Value::Null);
    json!({
        "seconds": int(voice, "total_minutes") * 60,
        "sessions": int(voice, "sessions"),
        "top_percent": top_percent(int(profile, "voice_rank"), int(profile, "voice_users")),
        "rank": int(profile, "voice_rank"),
        "longest": {
            "seconds": int(longest, "minutes") * 60,
            "date": longest.get("date"),
            "channel": longest.get("channel"),
        },
        "distinct_people": int(voice, "distinct_people"),
        "buddies": people(voice, "buddies", person_ids, |b| json!({
            "seconds": int(b, "minutes") * 60,
            "sessions": int(b, "shared_sessions"),
        })),
        "top_channels": entries(voice, "top_channels").map(|c| json!({
            "name": c.get("name"),
            "seconds": int(c, "minutes") * 60,
        })).collect::<Vec<_>>(),
        "days": int(voice, "days"),
    })
}

fn text_block(profile: &Value, text: &Value, person_ids: &mut Vec<i64>) -> Value {
    json!({
        "messages": int(text, "messages"),
        "active_days": int(text, "active_days"),
        "top_percent": top_percent(int(profile, "text_rank"), int(profile, "text_users")),
        "rank": int(profile, "text_rank"),
        "top_channels": entries(text, "top_channels").map(|c| json!({
            "name": c.get("name"),
            "messages": int(c, "messages"),
        })).collect::<Vec<_>>(),
        "buddies": people(text, "buddies", person_ids, |b| json!({
            "conversations": int(b, "conversations"),
        })),
    })
}

fn people(
    source: &Value,
    key: &str,
    person_ids: &mut Vec<i64>,
    extra: fn(&Value) -> Value,
) -> Vec<Value> {
    entries(source, key)
        .filter_map(|person| {
            let user_id = person.get("user_id").and_then(Value::as_i64)?;
            person_ids.push(user_id);
            let mut out = Map::new();
            out.insert(
                "name".into(),
                person.get("name").cloned().unwrap_or(Value::Null),
            );
            out.insert(
                "avatar_url".into(),
                avatar_url(user_id, text_of(person, "avatar")).map_or(Value::Null, Value::String),
            );
            if let Value::Object(fields) = extra(person) {
                out.extend(fields);
            }
            Some(Value::Object(out))
        })
        .collect()
}

fn rhythm(voice: &Value) -> Value {
    let by_hour: Vec<i64> = (0..24)
        .map(|h| int_at(voice, "minutes_by_hour", &h.to_string()))
        .collect();
    let peak_hour = argmax(&by_hour);
    let by_weekday: Vec<i64> = (1..=7)
        .map(|d| int_at(voice, "minutes_by_weekday_iso", &d.to_string()))
        .collect();
    json!({ "by_hour": by_hour, "peak_hour": peak_hour, "peak_weekday": argmax(&by_weekday) })
}

fn months(year: i32, voice: &Value, text: &Value) -> Vec<Value> {
    (1..=12)
        .map(|m| {
            let key = format!("{year}-{m:02}");
            json!({
                "voice_seconds": int_at(voice, "minutes_by_month", &key) * 60,
                "messages": int_at(text, "messages_by_month", &key),
            })
        })
        .collect()
}

fn twitch_block(block: &Value) -> Value {
    let streamer = block.get("as_streamer").unwrap_or(&Value::Null);
    let as_streamer = (int(streamer, "sessions") > 0).then(|| {
        let longest = streamer.get("longest").unwrap_or(&Value::Null);
        json!({
            "stream_seconds": int(streamer, "stream_seconds"),
            "sessions": int(streamer, "sessions"),
            "peak_viewers": int(streamer, "peak_viewers"),
            "raids_received": int(streamer, "raids_received"),
            "raids_sent": int(streamer, "raids_sent"),
            "unique_chatters": int(streamer, "unique_chatters"),
            "follower_delta": int(streamer, "follower_delta"),
            "raid_viewers_received": int(streamer, "raid_viewers_received"),
            "top_chatters": entries(streamer, "top_chatters").map(|c| json!({
                "name": c.get("name"),
                "avatar_url": twitch_avatar(c),
                "messages": int(c, "messages"),
            })).collect::<Vec<_>>(),
            "longest": { "seconds": int(longest, "seconds"), "date": longest.get("date") },
        })
    });
    json!({
        "watch_minutes": int(block, "watch_minutes"),
        "chat_messages": int(block, "chat_messages"),
        "channels": int(block, "channels"),
        "top_channels": entries(block, "top_channels").map(|c| json!({
            "name": c.get("name"),
            "avatar_url": twitch_avatar(c),
            "minutes": int(c, "minutes"),
            "messages": int(c, "messages"),
            "days": int(c, "days"),
        })).collect::<Vec<_>>(),
        "as_streamer": as_streamer,
    })
}

fn community_block(community: &Value, year: i32) -> Value {
    let message = COMMUNITY_MESSAGES
        .iter()
        .find(|(y, _)| *y == year)
        .map(|(_, text)| *text);
    let field = |key: &str| {
        community
            .get(key)
            .filter(|v| !v.is_null())
            .map(|_| int(community, key))
    };
    json!({
        "voice_seconds": field("voice_seconds"),
        "messages": field("messages"),
        "active_members": field("active_members"),
        "new_members": field("new_members"),
        "stream_hours": field("stream_hours"),
        "partners": field("partners"),
        "raids": field("raids"),
        "twitch_messages": field("twitch_messages"),
        "message": message,
        "signature": message.map(|_| COMMUNITY_SIGNATURE),
    })
}

pub fn avatar_url(user_id: i64, stored: Option<&str>) -> Option<String> {
    let stored = stored?.trim();
    if stored.starts_with(DISCORD_CDN) {
        return Some(stored.to_string());
    }
    let hash = stored.strip_prefix("a_").unwrap_or(stored);
    if hash.len() != 32
        || !hash
            .chars()
            .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
    {
        return None;
    }
    let ext = if stored.starts_with("a_") {
        "gif"
    } else {
        "png"
    };
    Some(format!(
        "{DISCORD_CDN}avatars/{user_id}/{stored}.{ext}?size=256"
    ))
}

fn twitch_avatar(entry: &Value) -> Option<&str> {
    text_of(entry, "avatar_url").filter(|url| url.starts_with(TWITCH_CDN))
}

fn top_percent(rank: i64, users: i64) -> Option<i64> {
    (rank > 0 && users > 0).then(|| ((100 * rank + users - 1) / users).max(1))
}

fn argmax(values: &[i64]) -> usize {
    values
        .iter()
        .enumerate()
        .fold(
            (0, i64::MIN),
            |best, (i, v)| if *v > best.1 { (i, *v) } else { best },
        )
        .0
}

fn entries<'a>(source: &'a Value, key: &str) -> impl Iterator<Item = &'a Value> {
    source
        .get(key)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
}

fn flag(source: &Value, key: &str) -> bool {
    source.get(key).and_then(Value::as_bool).unwrap_or(false)
}

fn text_of<'a>(source: &'a Value, key: &str) -> Option<&'a str> {
    source
        .get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
}

fn int(source: &Value, key: &str) -> i64 {
    number(source.get(key))
}

fn int_at(source: &Value, key: &str, inner: &str) -> i64 {
    number(source.get(key).and_then(|m| m.get(inner)))
}

fn number(value: Option<&Value>) -> i64 {
    match value {
        Some(Value::Number(n)) => n
            .as_i64()
            .or_else(|| n.as_f64().map(|f| f.round() as i64))
            .unwrap_or(0),
        _ => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn avatar_url_only_points_at_the_discord_cdn() {
        let hash = "0123456789abcdef0123456789abcdef";
        assert_eq!(
            avatar_url(42, Some(hash)).as_deref(),
            Some("https://cdn.discordapp.com/avatars/42/0123456789abcdef0123456789abcdef.png?size=256")
        );
        assert!(avatar_url(42, Some(&format!("a_{hash}")))
            .is_some_and(|u| u.ends_with(".gif?size=256")));
        assert_eq!(avatar_url(42, Some("https://evil.example/a.png")), None);
        assert_eq!(avatar_url(42, Some("../../x")), None);
        assert_eq!(
            avatar_url(42, Some("https://cdn.discordapp.com/avatars/42/x.png")).as_deref(),
            Some("https://cdn.discordapp.com/avatars/42/x.png")
        );
    }

    #[test]
    fn twitch_avatars_only_point_at_the_twitch_cdn() {
        let block = json!({
            "top_channels": [
                {"name": "a", "avatar_url": "https://static-cdn.jtvnw.net/jtv_user_pictures/a.png"},
                {"name": "b", "avatar_url": "https://evil.example/b.png"},
                {"name": "c"},
            ],
            "as_streamer": {"sessions": 1, "top_chatters": [
                {"name": "d", "avatar_url": "javascript:alert(1)"},
            ]},
        });
        let out = twitch_block(&block);
        let urls: Vec<&Value> = out["top_channels"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|c| &c["avatar_url"])
            .collect();
        assert_eq!(
            urls,
            [
                &json!("https://static-cdn.jtvnw.net/jtv_user_pictures/a.png"),
                &Value::Null,
                &Value::Null,
            ]
        );
        assert_eq!(
            out["as_streamer"]["top_chatters"][0]["avatar_url"],
            Value::Null
        );
    }

    #[test]
    fn top_percent_rounds_up_and_never_reaches_zero() {
        assert_eq!(top_percent(7, 1470), Some(1));
        assert_eq!(top_percent(30, 1470), Some(3));
        assert_eq!(top_percent(1470, 1470), Some(100));
        assert_eq!(top_percent(0, 1470), None);
    }
}
