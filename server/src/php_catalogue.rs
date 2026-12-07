use crate::{php_species_locations::Locations, publication::unix_seconds};
use reqwest::{header::HeaderValue, redirect::Policy, Client, Url};
use serde::{de::DeserializeOwned, Deserialize};
use serde_json::{json, Value};
use std::{
    collections::{hash_map::Entry, HashMap, HashSet},
    env, io,
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::RwLock;

const PAGE_SIZE: usize = 200;
const MAX_PAGES: usize = 25;
const MAX_PAGE_BYTES: usize = 4 * 1024 * 1024;
const PAGE_TIMEOUT: Duration = Duration::from_secs(8);
const REFRESH_TIMEOUT: Duration = Duration::from_secs(30);
pub(super) const POLL_INTERVAL: Duration = Duration::from_secs(5 * 60);
pub(super) const FRESHNESS_WINDOW: Duration = Duration::from_secs(10 * 60);

type Descriptions = HashMap<String, String>;

#[derive(Clone)]
pub struct Catalogue(Arc<Source>);

struct Source {
    client: Client,
    url: Url,
    key: HeaderValue,
    state: RwLock<State>,
}

#[derive(Default)]
struct State {
    descriptions: Descriptions,
    fresh_until: Option<Instant>,
    last_attempt: Option<u64>,
    last_success: Option<u64>,
    last_error: Option<RefreshError>,
}

impl State {
    fn current(&self) -> Option<&Descriptions> {
        self.fresh_until
            .filter(|deadline| Instant::now() < *deadline)
            .map(|_| &self.descriptions)
    }

    fn record(&mut self, result: Result<Descriptions, RefreshError>) {
        let now = unix_seconds();
        self.last_attempt = Some(now);
        match result {
            Ok(descriptions) => {
                self.descriptions = descriptions;
                self.fresh_until = Some(Instant::now() + FRESHNESS_WINDOW);
                self.last_success = Some(now);
                self.last_error = None;
            }
            Err(error) => {
                self.descriptions.clear();
                self.fresh_until = None;
                self.last_error = Some(error);
            }
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub(super) enum RefreshError {
    RequestFailed,
    HttpStatus,
    InvalidPage,
    TimedOut,
}

#[derive(Deserialize)]
struct Envelope {
    ok: bool,
    data: Page,
}

#[derive(Deserialize)]
struct Page {
    items: Vec<Row>,
    total: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Row {
    id: Value,
    #[serde(default)]
    show_on_website: Value,
    #[serde(default)]
    deceased_at: Value,
    #[serde(default)]
    public_title: Value,
    #[serde(default)]
    website_meta_description: Value,
    #[serde(default)]
    pub(super) kind: Value,
    #[serde(default)]
    pub(super) taxonomy_species: Value,
    #[serde(default)]
    pub(super) coords: Value,
    #[serde(default)]
    pub(super) location: Value,
}

#[derive(Default)]
struct Pagination {
    total: Option<usize>,
    ids: HashSet<u64>,
    rows: Vec<Row>,
}

impl Pagination {
    fn accept(&mut self, page: Page) -> Result<bool, RefreshError> {
        let offset = self.ids.len();
        if page.total > PAGE_SIZE * MAX_PAGES
            || self.total.is_some_and(|total| total != page.total)
            || offset > page.total
            || page.items.len() != (page.total - offset).min(PAGE_SIZE)
        {
            return Err(RefreshError::InvalidPage);
        }
        self.total = Some(page.total);
        for row in &page.items {
            let id = row.id().ok_or(RefreshError::InvalidPage)?;
            if !self.ids.insert(id) {
                return Err(RefreshError::InvalidPage);
            }
        }
        self.rows.extend(page.items);
        Ok(self.ids.len() == page.total)
    }
}

impl Row {
    pub(super) fn id(&self) -> Option<u64> {
        self.id.as_u64().or_else(|| self.id.as_str()?.parse().ok()).filter(|id| *id > 0)
    }

    pub(super) fn alive(&self) -> bool {
        self.deceased_at.is_null()
            || self.deceased_at.as_str().is_some_and(|date| date.trim().is_empty())
    }

    pub(super) fn approved_for_website(&self) -> bool {
        match &self.show_on_website {
            Value::Bool(value) => *value,
            Value::Number(value) => value.as_u64() == Some(1),
            Value::String(value) => value.trim() == "1" || value.trim().eq_ignore_ascii_case("true"),
            _ => false,
        }
    }
}

fn plain_text(value: &Value, limit: usize) -> Option<String> {
    let text = value.as_str()?;
    if text.len() > limit * 4
        || text.chars().any(|character| {
            matches!(character, '<' | '>' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
                || character.is_control() && !matches!(character, '\n' | '\r' | '\t')
        })
    {
        return None;
    }
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    (!text.is_empty() && text.chars().count() <= limit).then_some(text)
}

pub(super) fn title_key(value: &Value) -> Option<String> {
    plain_text(value, 160).map(|title| title.to_lowercase())
}

fn approved_description(row: &Row) -> Option<(String, String)> {
    if !row.approved_for_website() || !row.alive() {
        return None;
    }
    Some((
        title_key(&row.public_title)?,
        plain_text(&row.website_meta_description, 1000)?,
    ))
}

fn collect_descriptions(rows: &[Row]) -> Descriptions {
    // A conflicting description invalidates the title for this entire refresh.
    let mut descriptions = HashMap::<_, Option<String>>::new();
    for (title, description) in rows.iter().filter_map(approved_description) {
        match descriptions.entry(title) {
            Entry::Vacant(entry) => {
                entry.insert(Some(description));
            }
            Entry::Occupied(mut entry) => {
                if entry.get().as_deref() != Some(description.as_str()) {
                    entry.insert(None);
                }
            }
        }
    }
    descriptions.into_iter()
        .filter_map(|(title, description)| description.map(|text| (title, text)))
        .collect()
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, message)
}

fn endpoint_url(raw: &str) -> io::Result<Url> {
    let url = Url::parse(raw).map_err(|_| invalid("Invalid ZooKeeper PHP URL"))?;
    let loopback = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
    let userinfo = raw
        .split_once("://")
        .and_then(|(_, tail)| tail.split(['/', '?', '#']).next())
        .is_some_and(|authority| authority.contains('@'));
    if (url.scheme() != "https" && !(loopback && url.scheme() == "http"))
        || url.host_str().is_none()
        || userinfo
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(invalid("Expected an HTTPS ZooKeeper PHP URL without credentials, query or fragment"));
    }
    Ok(url)
}

fn page_url(endpoint: &Url, offset: usize) -> Url {
    let mut url = endpoint.clone();
    url.query_pairs_mut().extend_pairs([
        ("action", "animals"),
        ("aliveOnly", "1"),
        ("excludePhoto", "1"),
        ("limit", &PAGE_SIZE.to_string()),
        ("offset", &offset.to_string()),
    ]);
    url
}

fn enrich(catalogue: &mut Value, descriptions: &Descriptions) -> bool {
    let Some(animals) = catalogue.as_array_mut() else {
        return false;
    };
    let mut occurrences = HashMap::new();
    for animal in animals.iter() {
        if let Some(title) = animal.get("name").and_then(title_key) {
            *occurrences.entry(title).or_insert(0_u32) += 1;
        }
    }
    let mut changed = false;
    for animal in animals {
        let Some(title) = animal.get("name").and_then(title_key) else {
            continue;
        };
        if occurrences.get(&title) != Some(&1) {
            continue;
        }
        let Some(description) = descriptions.get(&title) else {
            continue;
        };
        if animal.get("description").and_then(Value::as_str) != Some(description.as_str()) {
            if let Some(animal) = animal.as_object_mut() {
                animal.insert("description".to_owned(), Value::String(description.clone()));
                changed = true;
            }
        }
    }
    changed
}

impl Catalogue {
    pub fn from_env() -> Result<Option<Self>, Box<dyn std::error::Error>> {
        let raw = match env::var("PARK_GUIDE_ZOOKEEPER_PHP_URL") {
            Ok(raw) => raw,
            Err(env::VarError::NotPresent) => return Ok(None),
            Err(env::VarError::NotUnicode(_)) => return Err(invalid("Invalid ZooKeeper PHP URL").into()),
        };
        let url = endpoint_url(&raw)?;
        let secret = env::var("PARK_GUIDE_ZOOKEEPER_READ_KEY")
            .map_err(|_| invalid("Missing ZooKeeper read key for PHP"))?;
        if secret.trim().is_empty() {
            return Err(invalid("Missing ZooKeeper read key for PHP").into());
        }
        let mut key =
            HeaderValue::from_str(&secret).map_err(|_| invalid("Invalid ZooKeeper read key for PHP"))?;
        key.set_sensitive(true);
        let client = Client::builder()
            .redirect(Policy::none())
            .timeout(PAGE_TIMEOUT)
            .build()?;
        Ok(Some(Self(Arc::new(Source {
            client,
            url,
            key,
            state: RwLock::new(State::default()),
        }))))
    }

    async fn get_json<T: DeserializeOwned>(&self, url: Url) -> Result<T, RefreshError> {
        let mut response = self
            .0
            .client
            .get(url)
            .header("X-API-Key", self.0.key.clone())
            .send()
            .await
            .map_err(|_| RefreshError::RequestFailed)?;
        if !response.status().is_success() {
            return Err(RefreshError::HttpStatus);
        }
        if response.content_length().is_some_and(|size| size > MAX_PAGE_BYTES as u64) {
            return Err(RefreshError::InvalidPage);
        }
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| RefreshError::RequestFailed)? {
            if chunk.len() > MAX_PAGE_BYTES - body.len() {
                return Err(RefreshError::InvalidPage);
            }
            body.extend_from_slice(&chunk);
        }
        serde_json::from_slice(&body).map_err(|_| RefreshError::InvalidPage)
    }

    pub(super) async fn fetch_enclosures<T: DeserializeOwned>(&self) -> Result<T, RefreshError> {
        let mut url = self.0.url.clone();
        url.query_pairs_mut().append_pair("action", "enclosures");
        self.get_json(url).await
    }

    async fn fetch_page(&self, offset: usize) -> Result<Page, RefreshError> {
        let envelope: Envelope = self.get_json(page_url(&self.0.url, offset)).await?;
        if !envelope.ok {
            return Err(RefreshError::InvalidPage);
        }
        Ok(envelope.data)
    }

    async fn fetch(&self) -> Result<Vec<Row>, RefreshError> {
        let mut pagination = Pagination::default();
        for offset in (0..MAX_PAGES).map(|page| page * PAGE_SIZE) {
            if pagination.accept(self.fetch_page(offset).await?)? {
                return Ok(pagination.rows);
            }
        }
        Err(RefreshError::InvalidPage)
    }

    pub async fn poll(self, locations: Option<Locations>) {
        loop {
            let result = tokio::time::timeout(REFRESH_TIMEOUT, self.fetch())
                .await
                .unwrap_or(Err(RefreshError::TimedOut));
            self.0.state.write().await.record(result.as_ref().map(|rows| collect_descriptions(rows)).map_err(|error| *error));
            if let Some(locations) = &locations {
                locations.refresh(&self, result.as_deref().map_err(|error| *error)).await;
            }
            tokio::time::sleep(POLL_INTERVAL).await;
        }
    }

    pub async fn health(&self) -> Value {
        let state = self.0.state.read().await;
        let current = state.current();
        let label = if current.is_some() {
            "fresh"
        } else if state.last_success.is_some() {
            "stale"
        } else {
            "unavailable"
        };
        json!({
            "state": label,
            "lastAttemptAtUnixSeconds": state.last_attempt,
            "lastSuccessfulSyncAtUnixSeconds": state.last_success,
            "lastError": state.last_error,
            "publishedCount": current.map_or(0, HashMap::len),
        })
    }

    pub async fn apply(&self, catalogue: &mut Value) -> bool {
        self.0
            .state
            .read()
            .await
            .current()
            .is_some_and(|descriptions| !descriptions.is_empty() && enrich(catalogue, descriptions))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page(total: usize, items: Vec<Value>) -> Page {
        serde_json::from_value(json!({"total":total,"items":items})).unwrap()
    }

    #[test]
    fn only_exact_safe_endpoints_and_pagination_queries_are_used() {
        for bad in [
            "http://example.test/api.php",
            "https://abc@example.test/api.php",
            "https://@example.test/api.php",
            "https://example.test/api.php?action=other",
            "https://example.test/api.php#fragment",
        ] {
            assert!(endpoint_url(bad).is_err());
        }
        let endpoint = endpoint_url("https://example.test/custom.php").unwrap();
        assert!(endpoint_url("http://127.0.0.1:9999/test.php").is_ok());
        assert_eq!(
            page_url(&endpoint, 400).as_str(),
            "https://example.test/custom.php?action=animals&aliveOnly=1&excludePhoto=1&limit=200&offset=400"
        );
    }

    #[test]
    fn pages_must_be_complete_stable_and_disjoint() {
        let first = || page(201, (1..=200).map(|n| json!({"id":n})).collect());
        for bad in [
            page(201, vec![json!({"id":"100"})]),
            page(202, vec![json!({"id":201}), json!({"id":202})]),
            page(201, vec![]),
        ] {
            let mut reader = Pagination::default();
            assert!(!reader.accept(first()).unwrap());
            assert_eq!(reader.accept(bad), Err(RefreshError::InvalidPage));
        }
        let mut reader = Pagination::default();
        assert!(!reader.accept(first()).unwrap());
        assert!(reader.accept(page(201, vec![json!({"id":201})])).unwrap());
        assert!(collect_descriptions(&reader.rows).is_empty());
        assert!(Pagination::default().accept(page(0, vec![])).unwrap());
        assert_eq!(
            Pagination::default().accept(page(PAGE_SIZE * MAX_PAGES + 1, vec![])),
            Err(RefreshError::InvalidPage)
        );
    }

    #[test]
    fn only_explicit_safe_approvals_enrich_unambiguous_existing_titles() {
        let items = vec![
            json!({"id":1,"showOnWebsite":1,"deceasedAt":null,"publicTitle":"  Рысь  ","websiteMetaDescription":"Лесное\nживотное.","name":"Private"}),
            json!({"id":2,"showOnWebsite":true,"publicTitle":"Кот","websiteMetaDescription":"Первый текст."}),
            json!({"id":3,"showOnWebsite":"true","publicTitle":"кот","websiteMetaDescription":"Другой текст."}),
            json!({"id":4,"showOnWebsite":true,"publicTitle":"Лось","deceasedAt":"2026-01-01","websiteMetaDescription":"Служебное"}),
            json!({"id":5,"showOnWebsite":"yes","publicTitle":"Коза","websiteMetaDescription":"Служебное"}),
            json!({"id":6,"showOnWebsite":true,"publicTitle":"Як","websiteMetaDescription":"<b>Разметка</b>"}),
            json!({"id":7,"showOnWebsite":true,"publicTitle":"Лама","websiteMetaDescription":"Южная Америка."}),
            json!({"id":8,"showOnWebsite":true,"name":"Сурикат","species":"Сурикат","websiteMetaDescription":"Служебное"}),
            json!({"id":9,"showOnWebsite":true,"publicTitle":"Тапир","websiteSections":{"appearance":"Служебное"}}),
        ];
        let mut reader = Pagination::default();
        assert!(reader.accept(page(items.len(), items)).unwrap());
        let descriptions = collect_descriptions(&reader.rows);
        assert_eq!(descriptions.len(), 2);
        let mut catalogue = json!([
            {"slug":"lynx","name":"Рысь","description":"Прежний текст.","thumbnail":"photo.webp"},
            {"slug":"cat","name":"Кот"},
            {"slug":"elk","name":"Лось"},
            {"slug":"goat","name":"Коза"},
            {"slug":"yak","name":"Як"},
            {"slug":"lama","name":"Лама"},
            {"slug":"other-lama","name":"лама"},
            {"slug":"meerkat","name":"Сурикат"},
            {"slug":"tapir","name":"Тапир"}
        ]);
        assert!(enrich(&mut catalogue, &descriptions));
        assert_eq!(catalogue[0]["description"], "Лесное животное.");
        assert_eq!(catalogue[0]["thumbnail"], "photo.webp");
        assert!(catalogue.as_array().unwrap()[1..].iter().all(|row| row.get("description").is_none()));
        assert!(!enrich(&mut catalogue, &descriptions));
    }

    #[test]
    fn failure_expiration_and_successful_opt_out_hide_descriptions() {
        let mut state = State::default();
        let approved = || HashMap::from([("рысь".to_owned(), "Публичный текст.".to_owned())]);
        state.record(Ok(approved()));
        assert_eq!(state.current().unwrap().len(), 1);
        state.fresh_until = Some(Instant::now());
        assert!(state.current().is_none());
        state.record(Ok(approved()));
        state.record(Err(RefreshError::RequestFailed));
        assert!(state.current().is_none());
        assert!(state.descriptions.is_empty());
        state.record(Ok(approved()));
        state.record(Ok(HashMap::new()));
        assert!(state.current().unwrap().is_empty());
    }
}
