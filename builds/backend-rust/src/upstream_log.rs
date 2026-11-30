use reqwest::StatusCode;

pub fn warn_request_failed(source: &str, err: reqwest::Error) {
    let error = describe(err);
    tracing::warn!(%error, source, "Upstream-Aufruf fehlgeschlagen");
}

pub fn warn_unexpected_status(source: &str, status: StatusCode) {
    tracing::warn!(%status, source, "Upstream-Aufruf mit unerwartetem Status");
}

fn describe(err: reqwest::Error) -> String {
    format!("{:?}", err.without_url())
}

#[cfg(test)]
mod tests {
    use super::describe;

    #[tokio::test]
    async fn failure_description_keeps_the_cause_but_not_the_url() {
        let err = match reqwest::Client::new()
            .get("http://127.0.0.1:1/players/987654321/match-history")
            .send()
            .await
        {
            Ok(_) => panic!("port 1 must refuse the connection"),
            Err(err) => err,
        };
        let text = describe(err);
        assert!(!text.contains("987654321"), "{text}");
        assert!(!text.contains("match-history"), "{text}");
        assert!(
            text.contains("Connect") || text.contains("connect"),
            "{text}"
        );
    }
}
