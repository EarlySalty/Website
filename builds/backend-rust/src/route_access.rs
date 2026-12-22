use std::net::SocketAddr;

use axum::{
    extract::{ConnectInfo, MatchedPath, Request, State},
    http::{Method, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
};

use crate::{app::AppState, auth, error::AppError};

#[cfg(test)]
mod tests;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Access {
    Public,
    Session,
    Creator,
    CreatorOrAdmin,
    Coach,
    CoachArea,
    ScrimCoach,
    Owner,
    Bot,
    BotOrSession,
    InternalOrAdmin,
    Admin,
}

use Access::{
    Admin, Bot, BotOrSession, Coach, CoachArea, Creator, CreatorOrAdmin, InternalOrAdmin, Owner,
    Public, ScrimCoach, Session,
};

pub(crate) const ROUTES: &[(&str, &str, Access)] = &[
    ("GET", "/api/health", Public),
    ("GET", "/api/public/patch-timeline", Public),
    ("GET", "/api/public/patch-timeline/events", Public),
    ("GET", "/api/public/patch-notes", Public),
    ("GET", "/api/auth/discord/login", Public),
    ("GET", "/api/auth/discord/callback", Public),
    ("GET", "/linked-role/{provider}", Public),
    ("GET", "/auth/discord/{provider}/callback", Public),
    ("GET", "/api/auth/discord/linked-role/login", Public),
    ("GET", "/api/auth/discord/linked-role/callback", Public),
    ("GET", "/api/auth/me", Public),
    ("POST", "/api/auth/logout", Public),
    ("GET", "/api/wrapped/me", Session),
    ("GET", "/api/videos", Public),
    ("GET", "/api/videos/taxonomy", Public),
    ("GET", "/api/videos/channels", Creator),
    ("POST", "/api/videos/channels", Creator),
    ("DELETE", "/api/videos/channels/{id}", Creator),
    ("GET", "/api/videos/mine", Creator),
    ("POST", "/api/videos/{id}/approve", CreatorOrAdmin),
    ("POST", "/api/videos/{id}/hide", CreatorOrAdmin),
    ("PUT", "/api/videos/{id}/tags", CreatorOrAdmin),
    ("GET", "/api/videos/playlists", Public),
    ("POST", "/api/videos/playlists", CreatorOrAdmin),
    ("GET", "/api/videos/playlists/{id}", Public),
    ("PUT", "/api/videos/playlists/{id}", CreatorOrAdmin),
    ("DELETE", "/api/videos/playlists/{id}", CreatorOrAdmin),
    ("GET", "/api/videos/creators/{id}", Public),
    ("DELETE", "/api/admin/videos/channels/{id}", Admin),
    ("POST", "/api/admin/videos/taxonomy", Admin),
    ("PUT", "/api/admin/videos/taxonomy/{id}", Admin),
    ("DELETE", "/api/admin/videos/taxonomy/{id}", Admin),
    ("GET", "/api/heroes", Public),
    ("POST", "/api/heroes", Admin),
    ("GET", "/api/heroes/{hero_id}", Public),
    ("PUT", "/api/heroes/{hero_id}", Admin),
    ("DELETE", "/api/heroes/{hero_id}", Admin),
    ("GET", "/api/builds", Public),
    ("POST", "/api/builds", Admin),
    ("GET", "/api/builds/{build_id}", Public),
    ("PUT", "/api/builds/{build_id}", Admin),
    ("DELETE", "/api/builds/{build_id}", Admin),
    ("POST", "/api/builds/{build_id}/vote", Admin),
    ("POST", "/api/builds/{build_id}/report", Admin),
    ("GET", "/api/items", Public),
    ("GET", "/api/items/{item_id}", Public),
    ("GET", "/api/tierlists", Public),
    ("POST", "/api/tierlists", Admin),
    ("GET", "/api/tierlists/my", Admin),
    ("GET", "/api/tierlists/{list_id}", Public),
    ("PUT", "/api/tierlists/{list_id}", Admin),
    ("DELETE", "/api/tierlists/{list_id}", Admin),
    ("POST", "/api/tierlists/{list_id}/fork", Admin),
    ("GET", "/api/patchnotes", Public),
    ("POST", "/api/patchnotes", Admin),
    ("DELETE", "/api/patchnotes/{note_id}", Admin),
    ("GET", "/api/history", Public),
    ("GET", "/api/admin/reports", Admin),
    ("PUT", "/api/admin/reports/{report_id}", Admin),
    ("GET", "/api/admin/votes", Admin),
    ("DELETE", "/api/admin/votes/{vote_id}", Admin),
    ("POST", "/api/admin/announcement", Admin),
    ("DELETE", "/api/admin/announcement/{ann_id}", Admin),
    ("GET", "/api/admin/users", Admin),
    ("PUT", "/api/admin/users/{user_id}/role", Admin),
    (
        "POST",
        "/api/admin/discord-role-connections/metadata/{provider}",
        Admin,
    ),
    (
        "POST",
        "/api/admin/discord-role-connections/metadata",
        Admin,
    ),
    (
        "POST",
        "/api/internal/discord-role-connections/sync",
        InternalOrAdmin,
    ),
    ("GET", "/api/coaching/coaches", Public),
    ("GET", "/api/coaching/coaches/{coach_id}", Public),
    ("GET", "/api/coaching/coaches/{coach_id}/reviews", Public),
    ("POST", "/api/coaching/coaches/profile", Coach),
    ("POST", "/api/coaching/coaches/apply", Session),
    ("GET", "/api/coaching/requests", Owner),
    ("POST", "/api/coaching/requests", BotOrSession),
    ("PATCH", "/api/coaching/requests/{request_id}/match", Bot),
    ("POST", "/api/coaching/surveys", Bot),
    ("GET", "/api/coaching/dashboard", Session),
    ("POST", "/api/coaching/sessions/{session_id}/end", Bot),
    (
        "PATCH",
        "/api/coaching/admin/applications/{application_id}",
        Owner,
    ),
    ("POST", "/api/coaching/platform/sync", Bot),
    ("GET", "/api/coaching/platform/overview", CoachArea),
    ("GET", "/api/coaching/platform/queue", Coach),
    ("GET", "/api/coaching/platform/coachees", CoachArea),
    (
        "GET",
        "/api/coaching/platform/coachees/{coachee_id}",
        CoachArea,
    ),
    (
        "PATCH",
        "/api/coaching/platform/coachees/{coachee_id}",
        CoachArea,
    ),
    (
        "POST",
        "/api/coaching/platform/coachees/{coachee_id}/goals",
        CoachArea,
    ),
    ("PATCH", "/api/coaching/platform/goals/{goal_id}", CoachArea),
    (
        "DELETE",
        "/api/coaching/platform/goals/{goal_id}",
        CoachArea,
    ),
    (
        "POST",
        "/api/coaching/platform/goals/{goal_id}/milestones",
        CoachArea,
    ),
    (
        "PATCH",
        "/api/coaching/platform/milestones/{milestone_id}",
        CoachArea,
    ),
    (
        "DELETE",
        "/api/coaching/platform/milestones/{milestone_id}",
        CoachArea,
    ),
    (
        "POST",
        "/api/coaching/platform/coachees/{coachee_id}/notes",
        CoachArea,
    ),
    ("PATCH", "/api/coaching/platform/notes/{note_id}", CoachArea),
    (
        "DELETE",
        "/api/coaching/platform/notes/{note_id}",
        CoachArea,
    ),
    ("GET", "/api/coaching/platform/me", Session),
    (
        "DELETE",
        "/api/coaching/platform/me/notes/{note_id}",
        Session,
    ),
    (
        "GET",
        "/api/coaching/platform/requests/{bot_request_id}/precheck",
        CoachArea,
    ),
    (
        "GET",
        "/api/coaching/platform/internal/requests/{bot_request_id}/precheck",
        Bot,
    ),
    ("POST", "/api/coaching/platform/coaches/sync", Bot),
    ("GET", "/api/coaching/platform/appointments", CoachArea),
    ("POST", "/api/coaching/platform/appointments", CoachArea),
    (
        "PATCH",
        "/api/coaching/platform/appointments/{appointment_id}",
        CoachArea,
    ),
    ("GET", "/api/coaching/platform/notifications/due", Bot),
    ("POST", "/api/coaching/platform/notifications/ack", Bot),
    ("GET", "/api/coaching/platform/coach/summary", CoachArea),
    ("GET", "/api/coaching/platform/coach/coachings", CoachArea),
    (
        "GET",
        "/api/coaching/platform/coach/coachings/{session_id}",
        CoachArea,
    ),
    ("GET", "/api/coaching/platform/coach/anfragen", CoachArea),
    ("GET", "/api/coaching/platform/leitung", Owner),
    ("GET", "/api/coaching/platform/coaches/me", Coach),
    ("PATCH", "/api/coaching/platform/coaches/me", Coach),
    ("GET", "/api/scrim/me", Session),
    ("PUT", "/api/scrim/me/availability", Session),
    ("POST", "/api/scrim/signup", Session),
    ("GET", "/api/scrim/command-center", ScrimCoach),
    ("GET", "/api/scrim/pool", ScrimCoach),
    ("GET", "/api/scrim/coaches", ScrimCoach),
    ("GET", "/api/scrim/teams", ScrimCoach),
    ("POST", "/api/scrim/teams", ScrimCoach),
    ("PATCH", "/api/scrim/teams/{id}", ScrimCoach),
    ("POST", "/api/scrim/teams/{id}/announce", ScrimCoach),
    ("GET", "/api/scrim/teams/{id}/board", ScrimCoach),
    ("GET", "/api/scrim/teams/{id}/timeline", ScrimCoach),
    ("POST", "/api/scrim/teams/{id}/suggest", ScrimCoach),
    ("POST", "/api/scrim/teams/{id}/substitute", ScrimCoach),
    ("POST", "/api/scrim/teams/{id}/lagebild/refresh", ScrimCoach),
    (
        "POST",
        "/api/scrim/teams/{id}/lagebild/corrections",
        ScrimCoach,
    ),
    ("PATCH", "/api/scrim/participants/{id}", ScrimCoach),
    (
        "POST",
        "/api/scrim/participants/{id}/resync-discord",
        ScrimCoach,
    ),
    ("GET", "/api/scrim/history", ScrimCoach),
    ("GET", "/api/scrim/match-requests/defaults", ScrimCoach),
    ("GET", "/api/scrim/match-request-batches", ScrimCoach),
    ("POST", "/api/scrim/match-request-batches", ScrimCoach),
    ("GET", "/api/scrim/match-request-batches/{id}", ScrimCoach),
    ("GET", "/api/scrim/match-requests/{id}", ScrimCoach),
    ("PATCH", "/api/scrim/match-requests/{id}", ScrimCoach),
    (
        "GET",
        "/api/scrim/match-requests/{id}/status-preview",
        ScrimCoach,
    ),
    ("POST", "/api/scrim/match-requests/{id}/release", ScrimCoach),
    (
        "POST",
        "/api/scrim/match-requests/{id}/reminders",
        ScrimCoach,
    ),
    (
        "POST",
        "/api/scrim/match-requests/{id}/status-publications",
        ScrimCoach,
    ),
    (
        "GET",
        "/api/scrim/match-requests/{id}/replacement-needs",
        ScrimCoach,
    ),
    ("GET", "/api/scrim/matches", ScrimCoach),
    ("POST", "/api/scrim/matches", ScrimCoach),
    ("GET", "/api/scrim/matches/{id}", ScrimCoach),
    ("PUT", "/api/scrim/matches/{id}/lobby-code", ScrimCoach),
    ("POST", "/api/scrim/matches/{id}/match-ids", ScrimCoach),
    ("POST", "/api/scrim/matches/{id}/result-fetches", ScrimCoach),
    (
        "PATCH",
        "/api/scrim/matches/{id}/result-refs/{ref_id}",
        ScrimCoach,
    ),
    (
        "GET",
        "/api/scrim/replacement-needs/{id}/candidates",
        ScrimCoach,
    ),
    (
        "POST",
        "/api/scrim/replacement-needs/{id}/requests",
        ScrimCoach,
    ),
    ("PATCH", "/api/scrim/replacement-requests/{id}", ScrimCoach),
    (
        "GET",
        "/api/scrim/blocks/{id}/announcement-preview",
        ScrimCoach,
    ),
    (
        "POST",
        "/api/scrim/blocks/{id}/announcement-publications",
        ScrimCoach,
    ),
    ("GET", "/api/scrim/actions/{id}", ScrimCoach),
    ("GET", "/api/scrims", ScrimCoach),
    ("GET", "/api/scrims/match-requests/defaults", ScrimCoach),
    ("POST", "/api/scrims/match-requests", ScrimCoach),
    ("GET", "/api/scrims/match-requests/{id}/summary", ScrimCoach),
    (
        "POST",
        "/api/scrims/match-requests/{id}/release",
        ScrimCoach,
    ),
    (
        "POST",
        "/api/scrims/match-requests/{id}/reminders",
        ScrimCoach,
    ),
    ("POST", "/api/scrims/matches/{id}/lobby-code", ScrimCoach),
    ("POST", "/api/scrims/matches/{id}/match-ids", ScrimCoach),
    ("POST", "/api/scrims/matches/{id}/result", ScrimCoach),
];

pub(crate) fn access(method: &Method, route: &str) -> Option<Access> {
    let listed = if *method == Method::HEAD {
        "GET"
    } else {
        method.as_str()
    };
    ROUTES
        .iter()
        .find(|(m, r, _)| *m == listed && *r == route)
        .map(|(_, _, access)| *access)
}

fn listed_path(request: &Request) -> bool {
    request
        .extensions()
        .get::<MatchedPath>()
        .is_some_and(|matched| {
            ROUTES
                .iter()
                .any(|(_, route, _)| *route == matched.as_str())
        })
}

pub(crate) async fn enforce(
    State(state): State<AppState>,
    request: Request,
    next: Next,
) -> Response {
    let level = request
        .extensions()
        .get::<MatchedPath>()
        .and_then(|matched| access(request.method(), matched.as_str()));
    match level {
        Some(Access::Admin) => {
            let peer = request
                .extensions()
                .get::<ConnectInfo<SocketAddr>>()
                .map(|info| info.0);
            if let Err(error) = auth::require_admin_user(&state, request.headers(), peer).await {
                return error.into_response();
            }
        }
        Some(_) => {}
        None if listed_path(&request) => return StatusCode::METHOD_NOT_ALLOWED.into_response(),
        None => {
            return AppError::forbidden("Dieser Zugriff ist nicht freigegeben.").into_response()
        }
    }
    next.run(request).await
}
