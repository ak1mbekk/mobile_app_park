//! Animal Park AR. Metres, right-handed Y up; camera depth is -Z in millimetres.
//! Each placement owns an isolated WebAssembly instance. Nothing leaves the phone.
use std::f32::consts::PI;
mod route;
use route::{Pose, Route};

const S: usize = 129;
const N: usize = S * S;
const C: f32 = 0.08;
const MID: f32 = 64.;
const V: usize = 64;
const OBJS: usize = 80;
type Pt = [f32; 3];
const ZERO: Pt = [0.; 3];
const DIAG: f32 = C * std::f32::consts::SQRT_2;

#[derive(Clone, Copy)]
struct Plane {
    pts: [Pt; V],
    n: usize,
    wall: bool,
    id: u32,
    seen: f32,
    showing: bool,
    center: Pt,
}
impl Plane {
    const EMPTY: Self = Self {
        pts: [ZERO; V],
        n: 0,
        wall: false,
        id: 0,
        seen: 0.,
        showing: false,
        center: ZERO,
    };
    fn paint(&self, grid: &mut [f32; N], origin: Pt, value: f32) {
        // All native rings are convex. Intersect each row with its two boundary edges.
        if self.n < 3 {
            return;
        }
        let [ox, oy, oz] = origin;
        if self.wall {
            // Clip the convex ring to the walkable height band. In particular
            // both horizontal edges of a tall wall can lie outside this band.
            // Its clipped projection still spans the entire passage.
            let low = oy - 0.1;
            let high = oy + 1.35;
            let mut first = ZERO;
            let mut last = ZERO;
            let mut any = false;
            let mut min = [f32::INFINITY; 3];
            let mut max = [f32::NEG_INFINITY; 3];
            for v in &self.pts[..self.n] {
                for i in [0, 2] {
                    min[i] = min[i].min(v[i]);
                    max[i] = max[i].max(v[i]);
                }
            }
            let axis = if max[0] - min[0] >= max[2] - min[2] {
                0
            } else {
                2
            };
            let mut include = |v: Pt| {
                if !any {
                    first = v;
                    last = v;
                    any = true;
                    return;
                }
                if v[axis] < first[axis] {
                    first = v;
                }
                if v[axis] > last[axis] {
                    last = v;
                }
            };
            let mut a = self.pts[self.n - 1];
            for &b in &self.pts[..self.n] {
                if (low..=high).contains(&b[1]) {
                    include(b);
                }
                for y in [low, high] {
                    if (a[1] < y) != (b[1] < y) {
                        let t = (y - a[1]) / (b[1] - a[1]);
                        include([a[0] + t * (b[0] - a[0]), y, a[2] + t * (b[2] - a[2])]);
                    }
                }
                a = b;
            }
            if any {
                let dx = last[0] - first[0];
                let dz = last[2] - first[2];
                let steps = ((dx.hypot(dz) / (C * 0.45)).ceil() as usize).clamp(1, 1800);
                for i in 0..=steps {
                    let t = i as f32 / steps as f32;
                    grid[index(first[0] + t * dx - ox, first[2] + t * dz - oz)] = 0.;
                }
            }
            return;
        }
        // Rasterise the boundary as well. Thin obstacles between adjacent
        // row centres still occupy their intersected cells.
        if value == 0. {
            let mut a = self.pts[self.n - 1];
            for &b in &self.pts[..self.n] {
                let dx = b[0] - a[0];
                let dz = b[2] - a[2];
                let steps = ((dx.hypot(dz) / (C * 0.45)).ceil() as usize).clamp(1, 1800);
                for i in 0..=steps {
                    let t = i as f32 / steps as f32;
                    grid[index(a[0] + t * dx - ox, a[2] + t * dz - oz)] = 0.;
                }
                a = b;
            }
        }
        for row in 1..S - 1 {
            let z = oz + (row as f32 - MID) * C;
            let (mut l, mut r) = (f32::INFINITY, f32::NEG_INFINITY);
            let mut a = self.pts[self.n - 1];
            for &b in &self.pts[..self.n] {
                if (a[2] <= z) != (b[2] <= z) {
                    let x = a[0] + (z - a[2]) / (b[2] - a[2]) * (b[0] - a[0]);
                    l = l.min(x);
                    r = r.max(x);
                }
                a = b;
            }
            if l > r {
                continue;
            }
            let first = (((l - ox) / C + MID).ceil() as usize).max(1);
            let last = (((r - ox) / C + MID).floor() as usize).min(S - 2);
            if first <= last {
                grid[row * S + first..=row * S + last].fill(value);
            }
        }
    }
}
fn index(x: f32, z: f32) -> usize {
    let a = (x / C + MID).round() as usize;
    let b = (z / C + MID).round() as usize;
    if a == 0 || b == 0 || a >= S - 1 || b >= S - 1 {
        0
    } else {
        b * S + a
    }
}

struct Map {
    origin: Pt,
    depth_origin: Pt,
    now: f32,
    checked: f32,
    dirty: bool,
    revision: u32,
    floor: Plane,
    objects: [Plane; OBJS],
    field: [f32; N],
    expiry: [f32; N],
    trail: [f32; N],
    hits: [u16; N],
    free: [bool; N],
    mesh: [Pt; OBJS * (V - 2) * 3],
    used: usize,
}
impl Map {
    const NEW: Self = Self {
        origin: ZERO,
        depth_origin: ZERO,
        now: 0.,
        checked: 0.,
        dirty: false,
        revision: 0,
        floor: Plane::EMPTY,
        objects: [Plane::EMPTY; OBJS],
        field: [0.; N],
        expiry: [0.; N],
        trail: [0.; N],
        hits: [0; N],
        free: [false; N],
        mesh: [ZERO; OBJS * (V - 2) * 3],
        used: 0,
    };
    fn begin(&mut self, now: f32, anchor: Pt) {
        self.now = now;
        if self
            .origin
            .iter()
            .zip(anchor)
            .any(|(a, b)| (a - b).abs() > 0.012)
        {
            // Samples are relative to the old anchor. Never move an old obstacle
            // with an anchor correction. Plane contours themselves are in world space.
            let [x, y, z] = self.depth_origin;
            if (x - anchor[0]).hypot(z - anchor[2]) > C * 0.5 || (y - anchor[1]).abs() > 0.05 {
                self.expiry.fill(0.);
                self.depth_origin = anchor;
            }
            self.origin = anchor;
            self.dirty = true;
        }
    }
    fn plane(&mut self, kind: u32, id: u32, vertices: &[Pt]) {
        let n = vertices.len();
        if n < 3
            || n > V
            || !vertices
                .iter()
                .flatten()
                .all(|v| v.is_finite() && v.abs() < 1000.)
        {
            return;
        }
        let mut p = Plane {
            n,
            wall: kind == 2,
            id,
            seen: self.now,
            showing: true,
            ..Plane::EMPTY
        };
        p.pts[..n].copy_from_slice(vertices);
        if kind == 0 {
            self.floor = p;
            self.dirty = true;
            return;
        }
        if !p.wall && !(0.075..=1.65).contains(&(vertices[0][1] - self.origin[1])) {
            return;
        }
        for v in vertices {
            for (u, x) in p.center.iter_mut().zip(v) {
                *u += x / n as f32;
            }
        }
        // Prefer stable native identifiers. Older bridges only have world positions.
        let mut slot = 0;
        let mut oldest = f32::INFINITY;
        for (i, q) in self.objects.iter().enumerate() {
            if q.n > 0
                && q.wall == p.wall
                && (if id > 0 {
                    id == q.id
                } else {
                    q.id == 0
                        && q.seen != self.now
                        && p.center
                            .iter()
                            .zip(q.center)
                            .all(|(a, b)| (a - b).abs() < 0.09)
                })
            {
                slot = i;
                break;
            }
            if q.n == 0 || q.seen < oldest {
                slot = i;
                oldest = if q.n == 0 { -1. } else { q.seen };
            }
        }
        self.objects[slot] = p;
        self.dirty = true;
    }
    fn depth(&mut self, w: usize, h: usize, mm: &[u16], camera: &[f32]) {
        let v = &camera[..16];
        let p = &camera[16..32];
        if p[0].abs() < 0.1 || p[5].abs() < 0.1 {
            return;
        }
        let ex = camera[32] - self.origin[0];
        let ey = camera[33] - self.origin[1];
        let ez = camera[34] - self.origin[2];
        self.hits.fill(0);
        self.free.fill(false);
        for j in 0..h {
            let ry = (1. - 2. * (j as f32 + 0.5) / h as f32 + p[9]) / p[5];
            for i in 0..w {
                let d = mm[j * w + i] as f32 * 0.001;
                if !(0.20..=5.).contains(&d) {
                    continue;
                }
                let rx = (2. * (i as f32 + 0.5) / w as f32 - 1. + p[8]) / p[0];
                let y = ey + d * (v[4] * rx + v[5] * ry - v[6]);
                if !(-0.07..=1.35).contains(&y) {
                    continue;
                }
                let k = index(
                    ex + d * (v[0] * rx + v[1] * ry - v[2]),
                    ez + d * (v[8] * rx + v[9] * ry - v[10]),
                );
                if k == 0 {
                    continue;
                }
                if y > 0.095_f32.max(0.036 * d) {
                    self.hits[k] += 1
                } else if y < 0.055 {
                    self.free[k] = true;
                }
            }
        }
        let a = &self.hits;
        for i in S + 1..N - S - 1 {
            if a[i] >= 3 || (a[i] > 0 && a[i - 1] + a[i + 1] + a[i - S] + a[i + S] >= 3) {
                self.dirty |= self.expiry[i] <= self.now;
                self.expiry[i] = self.now + 6500.;
            } else if self.free[i] && a[i] == 0 {
                self.expiry[i] = self.expiry[i].min(self.now + 550.);
            }
        }
        // Several distinct floor returns underneath a missing object are stronger
        // evidence than a single missed plane. Do not remove a currently seen top.
        for o in &mut self.objects {
            if o.n < 3 || o.wall || self.now - o.seen < 450. {
                continue;
            }
            let mut clear = 0;
            for v in &o.pts[..o.n] {
                let k = index(
                    (o.center[0] + v[0]) * 0.5 - self.origin[0],
                    (o.center[2] + v[2]) * 0.5 - self.origin[2],
                );
                if k > 0 && self.free[k] && a[k] == 0 {
                    clear += 1
                }
            }
            if clear >= 3 && clear * 2 >= o.n {
                *o = Plane::EMPTY;
                self.dirty = true;
            }
        }
    }
    fn finish(&mut self) {
        if self.floor.n != 0 && self.now - self.floor.seen > 1800. {
            self.floor = Plane::EMPTY;
            self.dirty = true;
        }
        for p in &mut self.objects {
            // A missing plane becomes unreliable for visual occlusion before
            // it becomes safe to walk through. Keep its footprint until
            // measured clear, replaced by ID, reset or timed out.
            if p.showing && self.now - p.seen > 1600. {
                p.showing = false;
                self.dirty = true;
            }
            if p.n > 0 && self.now - p.seen > 30000. {
                *p = Plane::EMPTY;
                self.dirty = true;
            }
        }
        if !self.dirty && self.now - self.checked < 200. {
            return;
        }
        self.checked = self.now;
        for e in &mut self.expiry {
            if *e > 0. && *e <= self.now {
                *e = 0.;
                self.dirty = true;
            }
        }
        if !self.dirty {
            return;
        }
        self.dirty = false;
        self.revision = self.revision.wrapping_add(1);
        let d = &mut self.field;
        d.fill(0.);
        self.used = 0;
        self.floor.paint(d, self.origin, 20.);
        for o in &self.objects {
            if o.n < 3 {
                continue;
            }
            o.paint(d, self.origin, 0.);
            if !o.showing {
                continue;
            }
            for i in 1..o.n - 1 {
                self.mesh[self.used..self.used + 3].copy_from_slice(&[
                    o.pts[0],
                    o.pts[i],
                    o.pts[i + 1],
                ]);
                self.used += 3;
            }
        }
        for (v, e) in d.iter_mut().zip(&self.expiry) {
            if *e > 0. {
                *v = 0.;
            }
        }
        for i in S + 1..N - S - 1 {
            if d[i] > 0. {
                d[i] = d[i]
                    .min(d[i - 1].min(d[i - S]) + C)
                    .min(d[i - S - 1].min(d[i - S + 1]) + DIAG);
            }
        }
        for i in (S + 1..N - S - 1).rev() {
            if d[i] > 0. {
                d[i] = d[i]
                    .min(d[i + 1].min(d[i + S]) + C)
                    .min(d[i + S - 1].min(d[i + S + 1]) + DIAG);
            }
        }
    }
    fn clearance(&self, x: f32, z: f32) -> f32 {
        let u = x / C + MID;
        let v = z / C + MID;
        if !(0.0..(S - 1) as f32).contains(&u) || !(0.0..(S - 1) as f32).contains(&v) {
            return 0.;
        }
        let k = u as usize + S * v as usize;
        let (a, b) = (u.fract(), v.fract());
        let d = &self.field;
        (0.92
            * ((1. - b) * ((1. - a) * d[k] + a * d[k + 1])
                + b * ((1. - a) * d[k + S] + a * d[k + S + 1]))
            - 0.042)
            .max(0.)
    }
    fn familiar(&self, p: Pose, t: f32) -> f32 {
        let k = index(p.x, p.z);
        if k < 2 * S + 2 || k >= N - 2 * S - 2 {
            return 0.;
        }
        let mut recent = 0f32;
        for j in 0..5 {
            for i in 0..5 {
                recent = recent.max(self.trail[k - 2 * S - 2 + j * S + i]);
            }
        }
        ((recent - t) / 15.).max(0.)
    }
}

// The ABI has no imports, async callbacks, shared memory or borrowed JS
// references. Input and output buffers are fixed for the life of one scene.
#[cfg(target_arch = "wasm32")]
mod bridge {
    use super::*;
    use std::cell::RefCell;
    struct Session {
        map: Map,

        input: [Pt; V],
        pixels: [u16; 128 * 128],
        camera: [f32; 35],
        output: [f32; 10],
    }
    thread_local! { static ROUTE:RefCell<Route>=const{RefCell::new(Route::new(0,0.))}; static STATE:RefCell<Session>=const{RefCell::new(Session{
      map:Map::NEW,input:[ZERO;V],pixels:[0;128*128],camera:[0.;35],output:[0.;10]
    })}; }
    #[no_mangle]
    pub extern "C" fn init(species: usize, yaw: f32) {
        ROUTE.with_borrow_mut(|r| *r = Route::new(species.min(2), yaw))
    }
    #[no_mangle]
    pub extern "C" fn buffer(k: u32) -> usize {
        STATE.with_borrow_mut(|s| match k {
            0 => s.input.as_mut_ptr() as usize,
            1 => s.pixels.as_mut_ptr() as usize,
            2 => s.camera.as_mut_ptr() as usize,
            3 => s.map.mesh.as_ptr() as usize,
            _ => s.output.as_ptr() as usize,
        })
    }
    #[no_mangle]
    pub extern "C" fn begin(now: f32, x: f32, y: f32, z: f32) {
        STATE.with_borrow_mut(|s| s.map.begin(now, [x, y, z]))
    }
    #[no_mangle]
    pub extern "C" fn surface(kind: u32, id: u32, n: usize) {
        if n <= V {
            STATE.with_borrow_mut(|s| s.map.plane(kind, id, &s.input[..n]))
        }
    }
    #[no_mangle]
    pub extern "C" fn depth(w: usize, h: usize) {
        if (2..=128).contains(&w) && (2..=128).contains(&h) {
            STATE.with_borrow_mut(|s| s.map.depth(w, h, &s.pixels, &s.camera))
        }
    }
    #[no_mangle]
    pub extern "C" fn finish() -> u32 {
        STATE.with_borrow_mut(|s| {
            s.map.finish();
            ROUTE.with_borrow_mut(|r| {
                r.place(&s.map);
                s.output = r.state();
                s.map.revision
            })
        })
    }
    #[no_mangle]
    pub extern "C" fn mesh_len() -> usize {
        STATE.with_borrow(|s| s.map.used * 3)
    }
    #[no_mangle]
    pub extern "C" fn clearance(x: f32, z: f32) -> f32 {
        STATE.with_borrow(|s| s.map.clearance(x, z))
    }
    #[no_mangle]
    pub extern "C" fn prepare(dt: f32, walk: bool) -> f32 {
        STATE.with_borrow_mut(|s| {
            ROUTE.with_borrow_mut(|r| {
                let tempo = r.prepare(&s.map, dt.clamp(0., 0.1), walk);
                s.output = r.state();
                tempo
            })
        })
    }
    #[no_mangle]
    pub extern "C" fn advance(distance: f32) {
        STATE.with_borrow_mut(|s| {
            ROUTE.with_borrow_mut(|r| {
                r.advance(&mut s.map, distance);
                s.output = r.state()
            })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const FLOOR: [Pt; 4] = [[-2., 0., -2.], [2., 0., -2.], [2., 0., 2.], [-2., 0., 2.]];
    #[test]
    fn placement_and_obstacles() {
        let mut m = Map::NEW;
        m.begin(0., ZERO);
        let mut floor = FLOOR;
        floor[0][0] = -0.05;
        floor[3][0] = -0.05;
        m.plane(0, 0, &floor);
        m.finish();
        for id in 0..3 {
            let mut r = Route::new(id, 0.);
            r.place(&m);
            assert!(r.ready && r.pose.x > 0.15);
            assert!(r.prepare(&m, 0.03, true) > 0.);
            r.advance(&mut m, 0.01);
            assert!(r.state().iter().all(|v| v.is_finite()));
        }
        m.plane(2, 1, &[[0.6, 0., 0.], [0.6, 1., 1.], [0.6, 0., 1.]]);
        m.finish();
        assert_eq!(m.used, 3);
        m.begin(1200., ZERO);
        m.plane(0, 0, &FLOOR);
        m.finish();
        assert_eq!(m.used, 3);
        m.begin(1700., ZERO);
        m.finish();
        assert_eq!(m.used, 0);
    }
    #[test]
    fn measured_depth() {
        let mut m = Map::NEW;
        let mut c = [0.; 35];
        for i in [0, 5, 10, 15, 16, 21, 33] {
            c[i] = 1.
        }
        c[34] = 2.;
        let mut mm = [0; 4096];
        for i in [31, 32] {
            for j in 46..49 {
                mm[64 * j + i] = 1200;
            }
        }
        m.begin(0., ZERO);
        m.plane(0, 0, &FLOOR);
        m.depth(64, 64, &mm, &c);
        m.finish();
        assert_eq!(m.clearance(0., 0.8), 0.);
        assert!(m.clearance(0., 0.) > 0.3);
    }
}
