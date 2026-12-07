use crate::{
    php_catalogue::{title_key, Catalogue, RefreshError, Row, FRESHNESS_WINDOW},
    php_enclosures::{contains, number, overlaps, parse_ring, valid_ring, Envelope, Point, Ring, MAX_RECORDS, RASTER},
    publication::unix_seconds,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, BTreeSet, HashSet},
    env, io,
    path::{Path, PathBuf},
    sync::Arc,
    time::Instant,
};
use tokio::sync::RwLock;

const MAX_CONFIG_BYTES: u64 = 256 * 1024;
const EDGE_MARGIN_PIXELS: f64 = 2.0;
const MAP_BOUNDS_TOLERANCE: f64 = 0.003;

#[derive(Clone)]
pub(super) struct Locations(Arc<Source>);

struct Source {
    species: Vec<Species>,
    enclosures: BTreeMap<u64, Enclosure>,
    canonical: BTreeMap<Place, Ring>,
    canonical_enclosures: BTreeSet<Place>,
    state: RwLock<State>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Config {
    raster: String,
    species: Vec<SpeciesConfig>,
    enclosures: Vec<EnclosureConfig>,
    #[serde(default)]
    canonical_enclosures: Vec<CanonicalConfig>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SpeciesConfig {
    slug: String,
    publish_species_locations: bool,
    #[serde(default)]
    allow_partial: bool,
    kind: Option<Value>,
    taxonomy_species: Value,
    member_ids: Vec<u64>,
}

struct Species {
    slug: String,
    allow_partial: bool,
    kind: Option<String>,
    taxonomy_species: String,
    member_ids: HashSet<u64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CanonicalConfig {
    visitor_place: String,
    reference: Ring,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EnclosureConfig {
    zookeeper_id: u64,
    visitor_place: Option<String>,
    #[serde(default)]
    non_visitor: bool,
    expected_label: Value,
    reference: Ring,
}

struct Enclosure {
    place: Option<Place>,
    expected_label: String,
    reference: Ring,
}

#[derive(Clone, Debug, Eq, Ord, PartialEq, PartialOrd, Serialize)]
struct Place {
    zone: u8,
    id: String,
}

impl Place {
    fn from_key(key: &str) -> Option<Self> {
        let (zone, id) = key.split_once('/')?;
        if !matches!(zone, "1" | "2") || id.split('.').any(|part| part.parse::<u32>().is_err()) {
            return None;
        }
        Some(Self { zone: zone.parse().ok()?, id: id.to_owned() })
    }

    fn from_reference(key: &str, map: &Value, reference: &[Point]) -> Option<Self> {
        let canonical_ring = map["enclosures"].get(key);
        let geometry = canonical_ring.or_else(|| map["segments"].get(key))?;
        let geometry: Ring = serde_json::from_value(geometry.clone()).ok()?;
        let plausible = if canonical_ring.is_some() && !is_schematic(map, key) {
            valid_ring(&geometry) && overlaps(&geometry, reference)
        } else {
            bounds_intersect(&geometry, reference)
        };
        plausible.then(|| Self::from_key(key)).flatten()
    }

    fn number_parts(&self) -> impl Iterator<Item = u32> + '_ {
        self.id.split('.').map(|part| part.parse().expect("validated visitor place number"))
    }
}

#[derive(Default)]
struct State {
    snapshot: Option<Snapshot>,
    last_attempt: Option<u64>,
    last_error: Option<SyncError>,
}

struct Snapshot {
    assignments: Assignments,
    checked_at: u64,
    expires: Instant,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "kebab-case")]
enum SyncError {
    Upstream(RefreshError),
    InvalidEnclosures,
}

#[derive(Default, Debug, Serialize)]
struct Assignments {
    locations: BTreeMap<String, Vec<Place>>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    observed: BTreeMap<String, Vec<Place>>,
}

struct LiveEnclosures {
    rings: BTreeMap<u64, Ring>,
    approved: HashSet<u64>,
}

impl State {
    fn current(&self, now: Instant) -> Option<&Snapshot> {
        self.snapshot.as_ref().filter(|snapshot| snapshot.expires > now)
    }

    fn record(&mut self, result: Result<Assignments, SyncError>, now: Instant) {
        let timestamp = unix_seconds();
        self.last_attempt = Some(timestamp);
        self.last_error = match result {
            Ok(assignments) => {
                // Only a failed read retains the previous proof. A successful read can revoke it.
                self.snapshot = Some(Snapshot { assignments, checked_at: timestamp, expires: now + FRESHNESS_WINDOW });
                None
            }
            Err(error) => Some(error),
        };
    }

    fn health(&self, configured: usize, now: Instant) -> Value {
        let current = self.current(now);
        let (published, observed) = current.map_or((0, 0), |snapshot| {
            (snapshot.assignments.locations.len(), snapshot.assignments.observed.len())
        });
        let freshness = match (current, &self.snapshot, self.last_error) {
            (Some(_), _, None) => "fresh",
            (_, Some(_), _) => "stale",
            _ => "unavailable",
        };
        let coverage = if current.is_none() { "unknown" }
            else if published == configured { "complete" }
            else if published + observed > 0 { "partial" }
            else { "none" };
        json!({
            "state": freshness,
            "coverage": coverage,
            "configuredSpeciesCount": configured,
            "publishedSpeciesCount": published,
            "observedSpeciesCount": observed,
            "lastAttemptAtUnixSeconds": self.last_attempt,
            "lastSuccessfulSyncAtUnixSeconds": self.snapshot.as_ref().map(|snapshot| snapshot.checked_at),
            "lastError": self.last_error,
        })
    }
}

fn invalid_config() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "Invalid verified ZooKeeper species locations configuration")
}

fn source_file(path: PathBuf, demo_dir: &Path) -> io::Result<Vec<u8>> {
    let path = path.canonicalize()?;
    if path.starts_with(demo_dir) {
        return Err(invalid_config());
    }
    let metadata = path.metadata()?;
    if !metadata.is_file() || metadata.len() > MAX_CONFIG_BYTES {
        return Err(invalid_config());
    }
    let content = std::fs::read(path)?;
    if content.len() as u64 > MAX_CONFIG_BYTES {
        return Err(invalid_config());
    }
    Ok(content)
}

fn bounds_intersect(a: &[Point], b: &[Point]) -> bool {
    let bounds = |ring: &[Point], axis: usize| ring.iter().fold((1.0_f64, 0.0_f64), |(low, high), point| {
        (low.min(point[axis]), high.max(point[axis]))
    });
    (0..2).all(|axis| {
        let (a_low, a_high) = bounds(a, axis);
        let (b_low, b_high) = bounds(b, axis);
        a_low <= b_high + MAP_BOUNDS_TOLERANCE && b_low <= a_high + MAP_BOUNDS_TOLERANCE
    })
}

fn is_schematic(map: &Value, key: &str) -> bool {
    map["schematic"].as_array().is_some_and(|ids| ids.iter().any(|id| id == key))
}

fn canonical_rings(map: &Value) -> io::Result<BTreeMap<Place, Ring>> {
    let records = map["enclosures"].as_object().ok_or_else(invalid_config)?;
    records.iter().filter(|(key, _)| !is_schematic(map, key)).map(|(key, value)| {
        let place = Place::from_key(key).ok_or_else(invalid_config)?;
        let ring: Ring = serde_json::from_value(value.clone()).map_err(|_| invalid_config())?;
        if !valid_ring(&ring) {
            return Err(invalid_config());
        }
        Ok((place, ring))
    }).collect()
}

fn live_enclosures(envelope: Envelope, approved: &BTreeMap<u64, Enclosure>) -> Option<LiveEnclosures> {
    if !envelope.ok || envelope.data.len() > MAX_RECORDS {
        return None;
    }
    let mut matched = HashSet::new();
    let mut rings = BTreeMap::new();
    for row in envelope.data {
        let id = row.id.as_u64().or_else(|| row.id.as_str()?.parse().ok()).filter(|id| *id > 0)?;
        let ring = parse_ring(row.points)?;
        if approved.get(&id).is_some_and(|expected| {
            title_key(&row.label).as_deref() == Some(&expected.expected_label)
                && overlaps(&expected.reference, &ring)
        }) {
            matched.insert(id);
        }
        if rings.insert(id, ring).is_some() {
            return None;
        }
    }
    Some(LiveEnclosures { rings, approved: matched })
}

fn edges(ring: &[Point]) -> impl Iterator<Item = (Point, Point)> + '_ {
    ring.iter().copied().zip(ring.iter().copied().cycle().skip(1))
}

fn within_edge(ring: &[Point], [x, y]: Point, pixels: f64) -> bool {
    edges(ring).any(|([ax, ay], [bx, by])| {
        let dx = (bx - ax) * 2064.0;
        let dy = (by - ay) * 2369.0;
        let px = (x - ax) * 2064.0;
        let py = (y - ay) * 2369.0;
        let projection = ((px * dx + py * dy) / (dx * dx + dy * dy)).clamp(0.0, 1.0);
        (px - projection * dx).hypot(py - projection * dy) <= pixels
    })
}

fn near_edge(ring: &[Point], point: Point) -> bool {
    within_edge(ring, point, EDGE_MARGIN_PIXELS)
}

fn interiors_overlap(a: &[Point], b: &[Point]) -> bool {
    if !bounds_intersect(a, b) {
        return false;
    }
    let strictly_inside = |polygon: &[Point], point| contains(polygon, point) && !within_edge(polygon, point, 0.001);
    if a.iter().any(|&point| strictly_inside(b, point)) || b.iter().any(|&point| strictly_inside(a, point)) {
        return true;
    }
    let orientation = |[ax, ay]: Point, [bx, by]: Point, [cx, cy]: Point| {
        let cross = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if cross.abs() <= 1e-10 { 0 } else if cross > 0.0 { 1 } else { -1 }
    };
    let winding = |ring: &[Point]| edges(ring).map(|([x1, y1], [x2, y2])| x1 * y2 - x2 * y1).sum::<f64>().signum();
    let same_winding = winding(a) == winding(b);
    edges(a).any(|(start, end)| edges(b).any(|(other_start, other_end)| {
        let first = orientation(start, end, other_start);
        let second = orientation(start, end, other_end);
        let third = orientation(other_start, other_end, start);
        let fourth = orientation(other_start, other_end, end);
        if first * second < 0 && third * fourth < 0 {
            return true;
        }
        if first != 0 || second != 0 || third != 0 || fourth != 0 {
            return false;
        }
        // Along a shared edge, equal interior sides imply an area overlap; opposite sides are adjacent.
        let axis = usize::from((end[1] - start[1]).abs() > (end[0] - start[0]).abs());
        let shared_start = start[axis].min(end[axis]).max(other_start[axis].min(other_end[axis]));
        let shared_end = start[axis].max(end[axis]).min(other_start[axis].max(other_end[axis]));
        let same_direction = (end[axis] - start[axis]) * (other_end[axis] - other_start[axis]) > 0.0;
        shared_end - shared_start > 1e-8 && same_winding == same_direction
    }))
}

enum Placement<'a> {
    Visitor(&'a Place),
    NonVisitor,
}

impl Source {
    fn canonical_available(&self, live: &LiveEnclosures) -> BTreeSet<&Place> {
        // A matched visitor enclosure independently checks the normalized map frame.
        if !live.approved.iter().any(|id| self.enclosures[id].place.is_some()) {
            return BTreeSet::new();
        }
        self.canonical_enclosures.iter().filter(|place| {
            let ring = &self.canonical[*place];
            !live.rings.values().any(|other| interiors_overlap(ring, other))
        }).collect()
    }

    fn place_at(&self, live: &LiveEnclosures, canonical_available: &BTreeSet<&Place>, point: Point) -> Option<Placement<'_>> {
        let mut canonical_hits = self.canonical.iter().filter(|(_, ring)| contains(ring, point) || near_edge(ring, point));
        let canonical = canonical_hits.next();
        if canonical_hits.next().is_some() || canonical.is_some_and(|(_, ring)| near_edge(ring, point)) {
            return None;
        }
        let mut live_hits = live.rings.iter().filter(|(_, ring)| contains(ring, point) || near_edge(ring, point));
        let Some((id, ring)) = live_hits.next() else {
            return canonical.filter(|(place, _)| canonical_available.contains(place)).map(|(place, _)| Placement::Visitor(place));
        };
        if !live.approved.contains(id) || live_hits.next().is_some() || near_edge(ring, point) {
            return None;
        }
        let expected = &self.enclosures[id];
        if !contains(&expected.reference, point) || near_edge(&expected.reference, point)
            || canonical.is_some_and(|(place, _)| Some(place) != expected.place.as_ref())
        {
            return None;
        }
        Some(expected.place.as_ref().map_or(Placement::NonVisitor, Placement::Visitor))
    }
}

fn row_point(row: &Row) -> Option<Point> {
    let point = [number(row.coords.get("lng")?)?, number(row.coords.get("lat")?)?];
    (point != [0.0, 0.0] && point.iter().all(|coordinate| (0.0..=1.0).contains(coordinate)))
        .then_some(point)
}

fn strip_enclosure_label(text: &str) -> &str {
    let text = text.strip_prefix("вольер ").unwrap_or(text).trim_start();
    text.strip_prefix('№').unwrap_or(text).trim_start()
}

fn enclosure_number(text: &str) -> Option<&str> {
    let number = strip_enclosure_label(text);
    let numeric_part = |part: &str| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit());
    let valid = match number.split_once('.') {
        Some((main, sub)) => numeric_part(main) && numeric_part(sub),
        None => numeric_part(number),
    };
    valid.then_some(number)
}

// A location note can veto a coordinate. It can never create an assignment.
fn location_allows_place(text: &str, place: Option<&Place>) -> bool {
    let agrees = |zone: &str, number: &str| {
        place.is_some_and(|place| zone.trim().parse::<u8>().ok() == Some(place.zone)
            && enclosure_number(number.trim()) == Some(place.id.as_str()))
    };
    if let Some((zone, number)) = strip_enclosure_label(text).split_once('/') {
        let zone = zone.trim();
        if !zone.is_empty() && zone.bytes().all(|c| c.is_ascii_digit()) {
            return agrees(zone, number);
        }
    }
    if let Some((number, zone)) = text.split_once(", зона ") {
        if enclosure_number(number.trim()).is_some() {
            return agrees(zone.trim_start_matches('№'), number);
        }
    }
    if let Some(note) = text.strip_prefix("зона ") {
        let note = note.trim_start_matches('№').trim_start();
        let end = note.find(|c: char| !c.is_ascii_digit()).unwrap_or(note.len());
        if end > 0 {
            let (zone, rest) = note.split_at(end);
            let number = rest.trim_start_matches([' ', ',', ';', ':', '/', '—', '-']);
            if number.is_empty() {
                return place.is_some_and(|place| zone.parse::<u8>().ok() == Some(place.zone));
            }
            return agrees(zone, number);
        }
    }
    enclosure_number(text).is_none_or(|number| place.is_some_and(|place| place.id == number))
}

#[derive(Debug, PartialEq)]
enum Evidence {
    Complete(Vec<Place>),
    Observed(Vec<Place>),
}

impl Species {
    fn resolve<'a>(
        &self,
        rows: &[Row],
        locate: impl Fn(Point) -> Option<Placement<'a>>,
    ) -> Option<Evidence> {
        let mut places = BTreeSet::new();
        let mut confirmed = 0;
        let mut unreviewed_member = false;
        for row in rows {
            let listed = self.member_ids.contains(&row.id()?);
            let correct_species = title_key(&row.taxonomy_species).as_deref() == Some(&self.taxonomy_species);
            if !listed {
                // A new matching individual requires the approved roster to be reviewed.
                unreviewed_member |= correct_species || self.kind.as_ref().is_some_and(|kind| title_key(&row.kind).as_ref() == Some(kind));
                continue;
            }
            if !correct_species || !row.alive() {
                continue;
            }
            let Some(placement) = row_point(row).and_then(&locate) else { continue; };
            let visitor_place = match placement {
                Placement::Visitor(place) => Some(place),
                Placement::NonVisitor => None,
            };
            let location = title_key(&row.location);
            if location.as_deref().is_some_and(|text| !location_allows_place(text, visitor_place)) {
                continue;
            }
            if let Placement::Visitor(place) = placement {
                places.insert(place.clone());
            }
            confirmed += 1;
        }
        let complete = !unreviewed_member && confirmed == self.member_ids.len();
        let mut places: Vec<_> = places.into_iter().collect();
        places.sort_by(|left, right| left.zone.cmp(&right.zone).then_with(|| left.number_parts().cmp(right.number_parts())));
        if complete {
            Some(Evidence::Complete(places))
        } else if self.allow_partial && !places.is_empty() {
            Some(Evidence::Observed(places))
        } else {
            None
        }
    }
}

impl Locations {
    pub fn from_env(php: Option<&Catalogue>, demo_dir: &Path) -> Result<Option<Self>, Box<dyn std::error::Error>> {
        let Some(path) = env::var_os("PARK_GUIDE_ZOOKEEPER_SPECIES_LOCATIONS") else { return Ok(None); };
        if php.is_none() {
            return Err(io::Error::new(io::ErrorKind::InvalidInput,
                "ZooKeeper species locations require PHP catalogue configuration").into());
        }
        let config = serde_json::from_slice(&source_file(path.into(), demo_dir)?).map_err(|_| invalid_config())?;
        let catalogue = serde_json::from_slice(&std::fs::read(demo_dir.join("catalogue.json"))?)?;
        let map = serde_json::from_slice(&std::fs::read(demo_dir.join("map-boundaries.json"))?)?;
        let residents = match std::fs::read(demo_dir.join("map-resident-species.json")) {
            Ok(body) => serde_json::from_slice(&body)?,
            Err(error) if error.kind() == io::ErrorKind::NotFound => Value::Null,
            Err(error) => return Err(error.into()),
        };
        Ok(Some(Self::new(config, &catalogue, &map, &residents)?))
    }

    fn new(config: Config, catalogue: &Value, map: &Value, residents: &Value) -> io::Result<Self> {
        if config.raster != RASTER || map["raster"] != RASTER {
            return Err(invalid_config());
        }
        let catalogue = catalogue.as_array().ok_or_else(invalid_config)?;
        let mut species = Vec::new();
        let (mut slugs, mut taxa, mut members) = (HashSet::new(), HashSet::new(), HashSet::new());
        for rule in config.species.into_iter().filter(|rule| rule.publish_species_locations) {
            let taxonomy_species = title_key(&rule.taxonomy_species).ok_or_else(invalid_config)?;
            let kind = rule.kind.map(|kind| title_key(&kind).ok_or_else(invalid_config)).transpose()?;
            let catalogue_occurrences = catalogue.iter().filter(|row| row["slug"].as_str() == Some(&rule.slug)).count();
            let map_resident = residents.get(&rule.slug).and_then(|record| record.get("name")).and_then(title_key).is_some();
            if rule.member_ids.is_empty()
                || !rule.member_ids.iter().all(|id| *id > 0 && members.insert(*id))
                || !slugs.insert(rule.slug.clone()) || !taxa.insert(taxonomy_species.clone())
                || !(catalogue_occurrences == 1 || catalogue_occurrences == 0 && map_resident)
            {
                return Err(invalid_config());
            }
            species.push(Species { slug: rule.slug, allow_partial: rule.allow_partial, kind, taxonomy_species, member_ids: rule.member_ids.into_iter().collect() });
        }
        let mut enclosures = BTreeMap::new();
        let mut places = BTreeSet::new();
        for mut rule in config.enclosures {
            if rule.reference.len() > 1 && rule.reference.first() == rule.reference.last() {
                rule.reference.pop();
            }
            if rule.zookeeper_id == 0 || !valid_ring(&rule.reference) {
                return Err(invalid_config());
            }
            let place = match rule.visitor_place {
                Some(key) if !rule.non_visitor => Some(Place::from_reference(&key, map, &rule.reference).ok_or_else(invalid_config)?),
                None if rule.non_visitor => None,
                _ => return Err(invalid_config()),
            };
            let expected_label = title_key(&rule.expected_label).ok_or_else(invalid_config)?;
            if place.as_ref().is_some_and(|place| !places.insert(place.clone()))
                || enclosures.insert(rule.zookeeper_id, Enclosure { place, expected_label, reference: rule.reference }).is_some()
            {
                return Err(invalid_config());
            }
        }
        if species.is_empty() || enclosures.is_empty() {
            return Err(invalid_config());
        }
        let canonical = canonical_rings(map)?;
        let mut canonical_enclosures = BTreeSet::new();
        for rule in config.canonical_enclosures {
            let place = Place::from_key(&rule.visitor_place).ok_or_else(invalid_config)?;
            if canonical.get(&place) != Some(&rule.reference) || places.contains(&place) || !canonical_enclosures.insert(place) {
                return Err(invalid_config());
            }
        }
        Ok(Self(Arc::new(Source { species, enclosures, canonical, canonical_enclosures, state: RwLock::new(State::default()) })))
    }

    async fn assignments(&self, php: &Catalogue, rows: Result<&[Row], RefreshError>) -> Result<Assignments, SyncError> {
        let rows = rows.map_err(SyncError::Upstream)?;
        let envelope = php.fetch_enclosures().await.map_err(SyncError::Upstream)?;
        let live = live_enclosures(envelope, &self.0.enclosures).ok_or(SyncError::InvalidEnclosures)?;
        let canonical = self.0.canonical_available(&live);
        let mut assignments = Assignments::default();
        for species in &self.0.species {
            match species.resolve(rows, |point| self.0.place_at(&live, &canonical, point)) {
                Some(Evidence::Complete(places)) => assignments.locations.insert(species.slug.clone(), places),
                Some(Evidence::Observed(places)) => assignments.observed.insert(species.slug.clone(), places),
                None => None,
            };
        }
        Ok(assignments)
    }

    pub async fn refresh(&self, php: &Catalogue, rows: Result<&[Row], RefreshError>) {
        let assignments = self.assignments(php, rows).await;
        self.0.state.write().await.record(assignments, Instant::now());
    }

    pub async fn body(&self) -> Option<(Vec<u8>, u64)> {
        let state = self.0.state.read().await;
        let snapshot = state.current(Instant::now())?;
        let body = serde_json::to_vec(&snapshot.assignments).expect("serialize approved locations");
        Some((body, snapshot.checked_at))
    }

    pub async fn health(&self) -> Value {
        self.0.state.read().await.health(self.0.species.len(), Instant::now())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DEER: &str = "evropeyskaya-lan";
    const A: RingFixture = [[0.41, 0.93], [0.44, 0.93], [0.44, 0.96], [0.41, 0.96]];
    const B: RingFixture = [[0.52, 0.93], [0.55, 0.93], [0.55, 0.96], [0.52, 0.96]];
    const PRIVATE: RingFixture = [[0.60, 0.60], [0.70, 0.60], [0.70, 0.70], [0.60, 0.70]];
    const CANONICAL: RingFixture = [[0.20, 0.30], [0.24, 0.30], [0.24, 0.34], [0.20, 0.34]];
    type RingFixture = [Point; 4];

    fn config() -> Value {
        json!({
            "raster": RASTER,
            "species": [{"slug": DEER, "taxonomySpecies": "Dama dama", "kind":"Лань",
                "publishSpeciesLocations": true, "memberIds": [11, 12]}],
            "enclosures": [
                {"visitorPlace": "2/3", "zookeeperId": 101, "expectedLabel": "3", "reference": A},
                {"visitorPlace": "2/10", "zookeeperId": 102, "expectedLabel": "10", "reference": B},
                {"nonVisitor": true, "zookeeperId": 103, "expectedLabel": "Service", "reference": PRIVATE},
            ],
        })
    }

    fn source(value: Value) -> io::Result<Locations> {
        Locations::new(serde_json::from_value(value).unwrap(),
            &json!([{"slug":DEER}, {"slug":"camel"}]),
            &json!({"raster":RASTER,"enclosures": {"2/10":B,"1/9":CANONICAL},"segments":{"2/3":[A[0],A[2]]},"schematic":["2/10"]}),
            &json!({"dvugorbyij-verblyud":{"name":"Двугорбый верблюд"}}))
    }

    fn zoo_enclosure(id: u64, label: &str, points: RingFixture) -> Value {
        json!({"id":id,"label":label,"points":points.map(|[x,y]| json!({"x":x,"y":y}))})
    }

    fn enclosure_rows() -> Vec<Value> {
        vec![zoo_enclosure(101, "3", A), zoo_enclosure(102, "10", B), zoo_enclosure(103, "Service", PRIVATE)]
    }

    fn enclosure_data(rows: Vec<Value>, locations: &Locations) -> Option<LiveEnclosures> {
        live_enclosures(serde_json::from_value(json!({"ok":true,"data":rows})).unwrap(), &locations.0.enclosures)
    }

    fn animal(id: u64, coords: Value) -> Row {
        serde_json::from_value(json!({
            "id": id, "taxonomySpecies": "Dama dama", "kind": "Лань",
            "showOnWebsite": false, "coords": coords, "name": "Private name", "chipId": "Private chip",
        })).unwrap()
    }

    fn at(id: u64, x: f64, y: f64) -> Row {
        animal(id, json!({"lng":x, "lat":y}))
    }

    fn in_a(id: u64) -> Row {
        at(id, 0.425, 0.945)
    }

    fn in_b(id: u64) -> Row {
        at(id, 0.535, 0.945)
    }

    fn resolve(source: &Locations, live: &LiveEnclosures, rows: &[Row]) -> Option<Evidence> {
        let canonical = source.0.canonical_available(live);
        source.0.species[0].resolve(rows, |point| source.0.place_at(live, &canonical, point))
    }

    fn place(zone: u8, id: &str) -> Place {
        Place { zone, id: id.to_owned() }
    }

    #[test]
    fn private_config_requires_known_targets_unique_members_and_explicit_authorization() {
        assert!(source(config()).is_ok());
        let mut no_opt_in = config();
        no_opt_in["species"][0]["publishSpeciesLocations"] = json!(false);
        assert!(source(no_opt_in).is_err());
        let mut wrong_place = config();
        wrong_place["enclosures"][0]["visitorPlace"] = json!("2/999");
        assert!(source(wrong_place).is_err());
        let mut wrong_reference = config();
        wrong_reference["enclosures"][0]["reference"] = json!(B);
        assert!(source(wrong_reference).is_err());
        let mut duplicates = config();
        duplicates["species"][0]["memberIds"] = json!([11, 11]);
        assert!(source(duplicates).is_err());
        let mut wrong_slug = config();
        wrong_slug["species"][0]["slug"] = json!("unpublished-internal-species");
        assert!(source(wrong_slug).is_err());
        let mut map_only = config();
        map_only["species"][0]["slug"] = json!("dvugorbyij-verblyud");
        assert!(source(map_only).is_ok());
        let real_map = serde_json::from_str(include_str!("../../public/demo/map-boundaries.json")).unwrap();
        assert!(canonical_rings(&real_map).is_ok());
    }

    #[test]
    fn complete_memberships_report_two_places_follow_last_transfer_and_can_confirm_no_guest_place() {
        let source = source(config()).unwrap();
        let live = enclosure_data(enclosure_rows(), &source).unwrap();
        assert_eq!(resolve(&source, &live, &[in_a(11), in_b(12)]), Some(Evidence::Complete(vec![place(2, "3"), place(2, "10")])));
        assert_eq!(resolve(&source, &live, &[in_b(11), in_b(12)]), Some(Evidence::Complete(vec![place(2, "10")])));
        assert_eq!(resolve(&source, &live, &[at(11, 0.65, 0.65), at(12, 0.65, 0.65)]), Some(Evidence::Complete(vec![])));
    }

    #[test]
    fn partial_identity_coordinates_geometry_and_unknown_overlap_never_publish() {
        let source = source(config()).unwrap();
        let live = enclosure_data(enclosure_rows(), &source).unwrap();
        let mut wrong_taxonomy = in_b(12);
        wrong_taxonomy.taxonomy_species = json!("Cervus nippon");
        for rows in [
            vec![in_a(11)],
            vec![in_a(11), in_b(12), in_b(13)],
            vec![in_a(11), animal(12, Value::Null)],
            vec![in_a(11), at(12, 0.5, 0.5)],
            vec![in_a(11), at(12, 0.5201, 0.945)],
            vec![in_a(11), wrong_taxonomy],
        ] {
            assert!(resolve(&source, &live, &rows).is_none());
        }
        let mut overlapping = enclosure_rows();
        overlapping.push(zoo_enclosure(105, "Another pen", A));
        let live = enclosure_data(overlapping, &source).unwrap();
        assert!(resolve(&source, &live, &[in_a(11), in_b(12)]).is_none());

        let mut shifted = enclosure_rows();
        shifted[0] = zoo_enclosure(101, "3", B);
        let shifted = enclosure_data(shifted, &source).unwrap();
        assert!(!shifted.approved.contains(&101));
        assert!(resolve(&source, &shifted, &[in_a(11), in_b(12)]).is_none());
        let mut duplicate = enclosure_rows();
        duplicate.push(duplicate[0].clone());
        assert!(enclosure_data(duplicate, &source).is_none());
    }

    #[test]
    fn opt_in_partial_shows_only_approved_positive_places_and_loses_none_to_casing() {
        let mut config = config();
        config["species"][0]["allowPartial"] = json!(true);
        let source = source(config).unwrap();
        let live = enclosure_data(enclosure_rows(), &source).unwrap();
        let mut confirmed = in_a(11);
        confirmed.taxonomy_species = json!("dAMA dAMA");
        assert_eq!(resolve(&source, &live, &[confirmed, animal(12, Value::Null), in_b(13)]),
            Some(Evidence::Observed(vec![place(2, "3")])));
        assert!(resolve(&source, &live, &[at(11, 0.65, 0.65), animal(12, Value::Null)]).is_none());
    }

    #[test]
    fn canonical_fallback_requires_confirmed_frame_and_rejects_live_conflicts() {
        let mut config = config();
        config["canonicalEnclosures"] = json!([{"visitorPlace":"1/9", "reference":CANONICAL}]);
        let source = source(config).unwrap();
        let live = enclosure_data(enclosure_rows(), &source).unwrap();
        assert_eq!(resolve(&source, &live, &[in_a(11), at(12, 0.22, 0.32)]),
            Some(Evidence::Complete(vec![place(1, "9"), place(2, "3")])));
        assert!(resolve(&source, &live, &[in_a(11), at(12, 0.2001, 0.32)]).is_none());
        let mut conflicting = enclosure_rows();
        conflicting.push(zoo_enclosure(105, "Unknown", [[0.23,0.30],[0.27,0.30],[0.27,0.34],[0.23,0.34]]));
        let conflicting = enclosure_data(conflicting, &source).unwrap();
        assert!(resolve(&source, &conflicting, &[in_a(11), at(12, 0.22, 0.32)]).is_none());
        let mut adjacent = enclosure_rows();
        adjacent.push(zoo_enclosure(105, "Adjacent", [[0.24,0.30],[0.27,0.30],[0.27,0.34],[0.24,0.34]]));
        let adjacent = enclosure_data(adjacent, &source).unwrap();
        assert!(resolve(&source, &adjacent, &[in_a(11), at(12, 0.22, 0.32)]).is_some());
        let no_anchor = enclosure_data(vec![zoo_enclosure(103, "Service", PRIVATE)], &source).unwrap();
        assert!(source.0.canonical_available(&no_anchor).is_empty());
    }

    #[test]
    fn an_approved_live_ring_does_not_override_a_competing_exact_canonical_ring() {
        let mut options = config();
        options["species"][0]["allowPartial"] = json!(true);
        let mut source = source(options).unwrap();
        Arc::get_mut(&mut source.0).unwrap().canonical.insert(place(2, "7"), A.to_vec());
        let live = enclosure_data(enclosure_rows(), &source).unwrap();
        assert_eq!(resolve(&source, &live, &[in_a(11), in_b(12)]), Some(Evidence::Observed(vec![place(2, "10")])));
    }

    #[test]
    fn explicit_number_conflict_vetoes_one_observation_and_free_text_does_not() {
        let mut config = config();
        config["species"][0]["allowPartial"] = json!(true);
        let source = source(config).unwrap();
        let live = enclosure_data(enclosure_rows(), &source).unwrap();
        let mut conflict = in_a(11);
        conflict.location = json!("2");
        assert_eq!(resolve(&source, &live, &[conflict, in_b(12)]), Some(Evidence::Observed(vec![place(2, "10")])));
        let mut free_text = in_a(11);
        free_text.location = json!("у лестницы, 2 метра от стены");
        assert_eq!(resolve(&source, &live, &[free_text, in_b(12)]), Some(Evidence::Complete(vec![place(2, "3"), place(2, "10")])));

        for note in ["1/3", "Зона 1, вольер № 3", "Вольер № 1/3", "вольер № 3, зона 1", "2/10", "2/3 или 2/10"] {
            let mut disputed = in_a(11);
            disputed.location = json!(note);
            assert_eq!(resolve(&source, &live, &[disputed, in_b(12)]),
                Some(Evidence::Observed(vec![place(2, "10")])), "{note}");
        }
        for note in ["2/3", "Зона 2, вольер № 3", "Зона № 2 / № 3", "Вольер № 2/3", "вольер № 3, зона 2"] {
            let mut matching = in_a(11);
            matching.location = json!(note);
            assert_eq!(resolve(&source, &live, &[matching, in_b(12)]),
                Some(Evidence::Complete(vec![place(2, "3"), place(2, "10")])), "{note}");
        }
        let mut no_point = animal(11, Value::Null);
        no_point.location = json!("2/3");
        assert_eq!(resolve(&source, &live, &[no_point, in_b(12)]), Some(Evidence::Observed(vec![place(2, "10")])));
    }

    #[test]
    fn fresh_partial_replaces_full_and_network_error_preserves_original_expiry() {
        let now = Instant::now();
        let mut state = State::default();
        let mut full = Assignments::default();
        full.locations.insert(DEER.to_owned(), vec![place(2, "3"), place(2, "10")]);
        assert_eq!(state.health(1, now)["state"], "unavailable");
        assert_eq!(state.health(1, now)["coverage"], "unknown");
        state.record(Ok(full), now);
        let fresh = state.health(1, now);
        assert_eq!(fresh["state"], "fresh");
        assert_eq!(fresh["coverage"], "complete");
        let later = now + FRESHNESS_WINDOW / 2;
        state.record(Err(SyncError::Upstream(RefreshError::RequestFailed)), later);
        let failed = state.health(1, later);
        assert_eq!(failed["state"], "stale");
        assert_eq!(failed["coverage"], "complete");
        assert_eq!(failed["lastSuccessfulSyncAtUnixSeconds"], fresh["lastSuccessfulSyncAtUnixSeconds"]);
        assert_eq!(state.current(later).unwrap().assignments.locations[DEER].len(), 2);
        assert!(state.current(now + FRESHNESS_WINDOW).is_none());
        assert_eq!(state.health(1, now + FRESHNESS_WINDOW)["coverage"], "unknown");

        let mut partial = Assignments::default();
        partial.observed.insert(DEER.to_owned(), vec![place(2, "10")]);
        state.record(Ok(partial), later);
        let recovered = state.health(1, later);
        assert_eq!(recovered["state"], "fresh");
        assert_eq!(recovered["coverage"], "partial");
        assert_eq!(recovered["observedSpeciesCount"], 1);
        assert!(recovered["lastError"].is_null());
        let partial = state.current(later).unwrap();
        assert!(partial.assignments.locations.is_empty());
        assert_eq!(serde_json::to_value(&partial.assignments).unwrap(), json!({"locations":{},"observed":{DEER:[{"zone":2,"id":"10"}]}}));

        state.record(Ok(Assignments::default()), later);
        assert_eq!(state.health(1, later)["state"], "fresh");
        assert_eq!(state.health(1, later)["coverage"], "none");
        assert_eq!(serde_json::to_value(&state.current(later).unwrap().assignments).unwrap(), json!({"locations":{}}));
        assert!(state.current(later + FRESHNESS_WINDOW).is_none());
    }
}
