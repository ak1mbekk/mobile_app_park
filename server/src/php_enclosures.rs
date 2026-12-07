use crate::php_catalogue::{Catalogue, FRESHNESS_WINDOW, POLL_INTERVAL};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashSet},
    env, io,
    path::Path,
    sync::Arc,
    time::Instant,
};
use tokio::sync::RwLock;

pub(super) const RASTER: &str = "enclosures-2064x2369";
const VERIFIED: &[(u64, &str)] = &[
    (2, "1/29"), (3, "1/36"), (4, "1/38"), (6, "1/34"), (7, "1/35"), (9, "1/3"),
    (11, "1/8"), (12, "1/11"), (14, "1/24"), (20, "1/5"), (21, "1/18"), (22, "1/4"),
];
pub(super) const MAX_RECORDS: usize = 2_000;
const MAX_VERTICES: usize = 128;
const EPSILON: f64 = 1e-10;

pub(super) type Point = [f64; 2];
pub(super) type Ring = Vec<Point>;
type Rings = BTreeMap<String, Ring>;

#[derive(Clone)]
pub struct Outlines(Arc<Source>);

struct Source {
    php: Catalogue,
    canonical: Rings,
    state: RwLock<State>,
}

#[derive(Default)]
struct State {
    snapshot: Option<(Instant, Rings)>,
    had_success: bool,
}

impl State {
    fn current(&self) -> Option<&Rings> {
        self.snapshot.as_ref()
            .filter(|(deadline, _)| Instant::now() < *deadline)
            .map(|(_, rings)| rings)
    }

    fn record(&mut self, rings: Option<Rings>) {
        self.had_success |= rings.is_some();
        self.snapshot = rings.map(|rings| (Instant::now() + FRESHNESS_WINDOW, rings));
    }
}

#[derive(Deserialize)]
pub(super) struct Envelope {
    pub(super) ok: bool,
    pub(super) data: Vec<Row>,
}

#[derive(Deserialize)]
pub(super) struct Row {
    #[serde(default)]
    pub(super) id: Value,
    #[serde(default)]
    pub(super) label: Value,
    #[serde(default)]
    pub(super) points: Value,
}

#[derive(Deserialize)]
struct Canonical {
    raster: String,
    enclosures: Rings,
}

#[derive(Serialize)]
struct Payload<'a> {
    raster: &'static str,
    enclosures: &'a Rings,
}

pub(super) fn number(value: &Value) -> Option<f64> {
    value.as_f64().or_else(|| value.as_str()?.trim().parse().ok())
}

pub(super) fn parse_ring(points: Value) -> Option<Ring> {
    let points = match points {
        Value::Array(points) => points,
        Value::String(text) => serde_json::from_str::<Vec<Value>>(&text).ok()?,
        _ => return None,
    };
    if points.len() > MAX_VERTICES + 1 {
        return None;
    }
    let mut ring = points.iter().map(|point| {
        let x = point.get("x").or_else(|| point.get("lng")).and_then(number)?;
        let y = point.get("y").or_else(|| point.get("lat")).and_then(number)?;
        Some([x, y])
    }).collect::<Option<Ring>>()?;
    if ring.len() > 1 && ring.first() == ring.last() {
        ring.pop();
    }
    valid_ring(&ring).then_some(ring)
}

fn cross(a: Point, b: Point, c: Point) -> f64 {
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

fn intersects(a: Point, b: Point, c: Point, d: Point) -> bool {
    let side = |p, q, r| {
        let area = cross(p, q, r);
        if area.abs() < EPSILON { 0 } else if area > 0.0 { 1 } else { -1 }
    };
    let within = |p: Point, q: Point, r: Point| {
        (0..2).all(|axis| r[axis] >= p[axis].min(q[axis]) && r[axis] <= p[axis].max(q[axis]))
    };
    let abc = side(a, b, c);
    let abd = side(a, b, d);
    let cda = side(c, d, a);
    let cdb = side(c, d, b);
    abc * abd < 0 && cda * cdb < 0
        || abc == 0 && within(a, b, c)
        || abd == 0 && within(a, b, d)
        || cda == 0 && within(c, d, a)
        || cdb == 0 && within(c, d, b)
}

pub(super) fn valid_ring(ring: &[Point]) -> bool {
    let count = ring.len();
    if !(3..=MAX_VERTICES).contains(&count) || !ring.iter().flatten().all(|n| (0.0..=1.0).contains(n)) {
        return false;
    }
    let mut twice_area = 0.0;
    for (i, &a) in ring.iter().enumerate() {
        let b = ring[(i + 1) % count];
        let c = ring[(i + 2) % count];
        let next = i + 1;
        if ring[..i].contains(&a)
            || cross(a, b, c).abs() < EPSILON
                && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0.0
        {
            return false;
        }
        twice_area += a[0] * b[1] - b[0] * a[1];
        // Adjacent edges may share their common endpoint.
        let end = if i == 0 { count - 1 } else { count };
        for j in (next + 1)..end {
            if intersects(a, b, ring[j], ring[(j + 1) % count]) {
                return false;
            }
        }
    }
    twice_area.abs() * 2064.0 * 2369.0 >= 16.0
}

pub(super) fn contains(ring: &[Point], [x, y]: Point) -> bool {
    let mut inside = false;
    for (&[ax, ay], &[bx, by]) in ring.iter().zip(ring.iter().cycle().skip(1)) {
        if (ay > y) != (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax {
            inside = !inside;
        }
    }
    inside
}

pub(super) fn overlaps(a: &[Point], b: &[Point]) -> bool {
    let (mut lower, mut upper) = ([1.0_f64; 2], [0.0_f64; 2]);
    for point in a.iter().chain(b) {
        for axis in 0..2 {
            lower[axis] = lower[axis].min(point[axis]);
            upper[axis] = upper[axis].max(point[axis]);
        }
    }
    let steps = 80;
    let width = (upper[0] - lower[0]) / f64::from(steps);
    let height = (upper[1] - lower[1]) / f64::from(steps);
    let (mut intersection, mut union) = (0, 0);
    for row in 0..steps {
        for column in 0..steps {
            let point = [
                lower[0] + (f64::from(column) + 0.5) * width,
                lower[1] + (f64::from(row) + 0.5) * height,
            ];
            let inside_a = contains(a, point);
            let inside_b = contains(b, point);
            intersection += u32::from(inside_a && inside_b);
            union += u32::from(inside_a || inside_b);
        }
    }
    union > 0 && intersection * 100 >= union * 70
}

fn printed_number(label: &str, expected: &str) -> bool {
    let label = label.trim().to_lowercase();
    let label = label.strip_prefix("вольер").unwrap_or(&label).trim_start();
    label.strip_prefix('№').unwrap_or(label).trim() == expected
}

fn select(envelope: Envelope, canonical: &Rings) -> Option<Rings> {
    if !envelope.ok || envelope.data.len() > MAX_RECORDS {
        return None;
    }
    let mut seen = HashSet::new();
    let mut rings = Rings::new();
    for row in envelope.data {
        let id = row.id.as_u64().or_else(|| row.id.as_str()?.trim().parse().ok());
        let Some((_, key)) = VERIFIED.iter().find(|(allowed, _)| Some(*allowed) == id) else {
            continue;
        };
        if !seen.insert(*key) {
            rings.remove(*key);
            continue;
        }
        let Some(original) = canonical.get(*key) else {
            continue;
        };
        let printed = key.strip_prefix("1/").expect("pilot keys are in zone 1");
        if !row.label.as_str().is_some_and(|label| printed_number(label, printed)) {
            continue;
        }
        if let Some(ring) = parse_ring(row.points).filter(|ring| overlaps(original, ring)) {
            rings.insert((*key).to_owned(), ring);
        }
    }
    Some(rings)
}

impl Outlines {
    pub fn from_env(php: Option<&Catalogue>, demo_dir: &Path) -> Result<Option<Self>, Box<dyn std::error::Error>> {
        if env::var("PARK_GUIDE_ZOOKEEPER_ENCLOSURES").as_deref() != Ok("1") {
            return Ok(None);
        }
        let php = php.cloned().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput,
            "The ZooKeeper enclosure pilot requires PHP catalogue configuration"))?;
        let content = std::fs::read(demo_dir.join("map-boundaries.json"))?;
        let canonical: Canonical = serde_json::from_slice(&content)?;
        if canonical.raster != RASTER {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "Unknown raster for enclosure outlines").into());
        }
        let canonical = canonical.enclosures.into_iter()
            .filter(|(key, ring)| VERIFIED.iter().any(|(_, allowed)| key.as_str() == *allowed) && valid_ring(ring))
            .collect();
        Ok(Some(Self(Arc::new(Source { php, canonical, state: RwLock::new(State::default()) }))))
    }

    pub async fn poll(self) {
        loop {
            let rings = self.0.php.fetch_enclosures().await.ok()
                .and_then(|envelope| select(envelope, &self.0.canonical));
            self.0.state.write().await.record(rings);
            tokio::time::sleep(POLL_INTERVAL).await;
        }
    }

    pub async fn body(&self) -> Vec<u8> {
        let state = self.0.state.read().await;
        let empty = Rings::new();
        serde_json::to_vec(&Payload { raster: RASTER, enclosures: state.current().unwrap_or(&empty) })
            .expect("serialize validated outlines")
    }

    pub async fn health(&self) -> Value {
        let state = self.0.state.read().await;
        let current = state.current();
        let label = if current.is_some() {
            "fresh"
        } else if state.had_success {
            "stale"
        } else {
            "unavailable"
        };
        json!({"state":label,"matchedCount":current.map_or(0, BTreeMap::len)})
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(id: u64, label: &str, ring: &[Point]) -> Row {
        let points: Vec<_> = ring.iter().chain(ring.first())
            .map(|[x, y]| json!({"x":x,"y":y})).collect();
        serde_json::from_value(json!({"id":id,"label":label,"points":points,"internal":"not public"})).unwrap()
    }

    #[test]
    fn only_verified_number_and_spatial_match_are_published() {
        let stored: Canonical = serde_json::from_str(include_str!("../../public/demo/map-boundaries.json")).unwrap();
        let mut rows: Vec<_> = VERIFIED.iter().map(|(id, key)| {
            let ring = &stored.enclosures[*key];
            assert!(valid_ring(ring));
            record(*id, &key[2..], ring)
        }).collect();
        rows.push(record(100, "29", &stored.enclosures["1/29"]));
        let accepted = select(Envelope { ok: true, data: rows }, &stored.enclosures).unwrap();
        assert_eq!(accepted.len(), 12);
        assert_eq!(accepted["1/29"], stored.enclosures["1/29"]);

        let shifted = stored.enclosures["1/29"].iter().map(|[x, y]| [x + 0.1, *y]).collect::<Ring>();
        let accepted = select(Envelope { ok: true, data: vec![
            record(2, "29", &shifted),
            record(3, "35", &stored.enclosures["1/36"]),
            record(4, "Вольер № 38", &stored.enclosures["1/38"]),
            record(6, "34", &stored.enclosures["1/34"]),
            record(6, "34", &stored.enclosures["1/34"]),
        ]}, &stored.enclosures).unwrap();
        assert_eq!(accepted.keys().map(String::as_str).collect::<Vec<_>>(), vec!["1/38"]);
    }

    #[test]
    fn invalid_rings_do_not_enter_payload() {
        assert!(!valid_ring(&[[0.0, 0.0], [1.0, 1.0], [0.0, 1.0], [1.0, 0.0]]));
        assert!(!valid_ring(&[[0.0, 0.0], [1.0, 0.0], [0.5, 0.0], [1.0, 1.0], [0.0, 1.0]]));
        assert!(!valid_ring(&[[0.0, 0.0], [1.1, 0.0], [0.5, 1.0]]));
    }

    #[test]
    fn failure_or_expiry_clears_effective_outlines() {
        let mut state = State::default();
        state.record(Some(Rings::new()));
        assert!(state.current().is_some());
        state.snapshot.as_mut().unwrap().0 = Instant::now();
        assert!(state.current().is_none());
        state.record(Some(Rings::new()));
        state.record(None);
        assert!(state.current().is_none() && state.had_success);
    }
}
