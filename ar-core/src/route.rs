use super::{index, Map, PI};
#[derive(Clone, Copy, Default)]
pub(super) struct Pose {
    pub x: f32,
    pub z: f32,
    pub yaw: f32,
}
impl Pose {
    fn moved(self, length: f32, curve: f32) -> Self {
        let a = length * curve * 0.5;
        let chord = if a.abs() < 0.0001 {
            length
        } else {
            length * a.sin() / a
        };
        let (s, c) = (self.yaw + a).sin_cos();
        Self {
            x: self.x + chord * s,
            z: self.z + chord * c,
            yaw: self.yaw + 2. * a,
        }
    }
}
fn wrap(angle: f32) -> f32 {
    angle.sin().atan2(angle.cos())
}
#[derive(Clone, Copy)]
struct Body {
    width: f32,
    front: f32,
    back: f32,
    radius: f32,
    horizon: f32,
    pause: f32,
}
const BODIES: [Body; 3] = [
    Body {
        width: 0.16,
        front: 0.23,
        back: 0.18,
        radius: 0.40,
        horizon: 1.04,
        pause: 5.7,
    },
    Body {
        width: 0.19,
        front: 0.32,
        back: 0.25,
        radius: 0.54,
        horizon: 1.38,
        pause: 8.3,
    },
    Body {
        width: 0.29,
        front: 0.37,
        back: 0.32,
        radius: 0.82,
        horizon: 1.47,
        pause: 6.8,
    },
];
pub(super) struct Route {
    pub pose: Pose,
    body: Body,
    heavy: bool,
    initial: f32,
    pub ready: bool,
    started: bool,
    checked: u32,
    elapsed: f32,
    next_plan: f32,
    curve: f32,
    target: f32,
    pace: f32,
    preferred: f32,
    pause_at: f32,
    wait_until: f32,
    turn_to: Option<f32>,
    blocked: f32,
    waiting: bool,
    steps: f32,
    last_revision: u32,
    pivot_pending: bool,
    turning: bool,
}
impl Route {
    pub const fn new(id: usize, yaw: f32) -> Self {
        let body = BODIES[id];
        Self {
            pose: Pose { x: 0., z: 0., yaw },
            body,
            heavy: id == 2,
            initial: yaw,
            ready: false,
            started: false,
            checked: 0,
            elapsed: 0.,
            next_plan: 0.,
            curve: 0.,
            target: 0.,
            pace: 0.,
            preferred: 1.,
            pause_at: body.pause,
            wait_until: 0.,
            turn_to: None,
            blocked: 0.,
            waiting: false,
            steps: 0.,
            last_revision: 0,
            pivot_pending: false,
            turning: false,
        }
    }
    fn space(&self, m: &Map, p: Pose) -> f32 {
        let (s, c) = p.yaw.sin_cos();
        let mut gap = m.clearance(p.x, p.z);
        for offset in [
            self.body.front,
            self.body.front * 0.5,
            -self.body.back,
            -self.body.back * 0.5,
        ] {
            gap = gap.min(m.clearance(p.x + offset * s, p.z + offset * c));
        }
        gap - self.body.width
    }
    fn can_start(&self, m: &Map, p: Pose) -> bool {
        // Fit both ends of the body and the first 18 cm of travel.
        [0., 0.06, 0.12, 0.18]
            .into_iter()
            .all(|d| self.space(m, p.moved(d, 0.)) >= 0.012)
    }
    pub fn place(&mut self, m: &Map) {
        if self.started || self.checked == m.revision {
            return;
        }
        self.checked = m.revision;
        if self.ready && self.can_start(m, self.pose) {
            return;
        }
        self.ready = false;
        // A displaced suggestion is never applied to a live pose. It is projected
        // onto the camera and must be explicitly accepted before prepare().
        // Avoid a narrow start parallel to an edge if a neighbouring patch
        // offers enough clearance for the entire swept body when turning.
        let mut fallback = None;
        for ring in 0..=10 {
            let n = if ring == 0 { 1 } else { ring * 6 };
            for j in 0..n {
                let (s, c) = (j as f32 * 2. * PI / n as f32 + self.initial).sin_cos();
                let x = 0.1 * ring as f32 * s;
                let z = 0.1 * ring as f32 * c;
                let gap = m.clearance(x, z) - self.body.width;
                if gap < 0.012 || (fallback.is_some() && gap < self.body.front + 0.035) {
                    continue;
                }
                for i in 0..32 {
                    let yaw = self.initial
                        + if i % 2 == 0 { 1. } else { -1. } * ((i + 1) / 2) as f32 * PI / 16.;
                    let p = Pose { x, z, yaw };
                    if self.can_start(m, p) {
                        if ring > 0 && gap < self.body.front + 0.035 {
                            fallback.get_or_insert(p);
                            break;
                        }
                        self.pose = p;
                        self.ready = true;
                        return;
                    }
                }
            }
        }
        if let Some(p) = fallback {
            self.pose = p;
            self.ready = true;
        }
    }
    fn arc(&self, m: &Map, mut p: Pose, k: f32, prior: f32, n: usize) -> (f32, Pose) {
        let mut score = 0.;
        for i in 1..=n {
            let bend = prior + (k - prior) * (i as f32 * 0.45).min(1.);
            let probe = p.moved(self.body.horizon / 18., bend);
            let g = self.space(m, probe);
            if g < 0.012 {
                break;
            }
            score += 1. + 0.63 * g.min(0.42) - 0.36 * m.familiar(probe, self.elapsed);
            p = probe;
        }
        (score, p)
    }
    fn choose(&mut self, m: &Map) -> f32 {
        let b = self.body;
        let stride = b.horizon / 18.;
        let mut best = f32::NEG_INFINITY;
        let mut length = 0.;
        let prior_target = self.target;
        for ratio in [0., 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1., -1.] {
            let k = ratio / b.radius;
            let (first, mid) = self.arc(m, self.pose, k, self.curve, 9);
            let d = (mid.x - self.pose.x).hypot(mid.z - self.pose.z);
            let mut extra = 0f32;
            if d > stride * 7.7 {
                for second in [0f32, 0.55, -0.55, 1., -1.] {
                    let cost = 0.65 * (second - ratio).abs() + 0.22 * second.abs();
                    extra = extra.max(self.arc(m, mid, second / b.radius, k, 9).0 - cost);
                }
            }
            let steer = 0.7 * (ratio - self.curve * b.radius).abs()
                + 0.42 * (ratio - prior_target * b.radius).abs();
            let score = first + 0.81 * extra - steer - 0.62 * ratio.abs()
                + 0.1 * self.preferred * ratio
                + self.space(m, mid).min(0.3) * 2.;
            if score > best {
                best = score;
                length = d + if extra > 4. { stride * 4. } else { 0. };
                self.target = k;
            }
        }
        length
    }
    fn exit_heading(&self, m: &Map) -> Option<f32> {
        let mut best = f32::NEG_INFINITY;
        let mut exit = None;
        for sign in [self.preferred, -self.preferred] {
            for j in 1..=16 {
                let yaw = self.pose.yaw + sign * j as f32 * PI / 16.;
                let p = Pose { yaw, ..self.pose };
                let gap = self.space(m, p);
                if gap < 0. {
                    break;
                }
                let (score, end) = self.arc(m, p, 0., 0., 10);
                let value = score + gap.min(0.3) * 1.5 + m.clearance(end.x, end.z).min(0.7) * 2.7
                    - j as f32 * 0.12;
                if j >= 3 && score >= 1.8 && value > best {
                    best = value;
                    exit = Some(yaw);
                }
            }
        }
        exit
    }
    pub fn prepare(&mut self, m: &Map, dt: f32, walk: bool) -> f32 {
        self.turning = false;
        if !self.ready {
            return 0.;
        }
        self.started = true;
        self.elapsed += dt;
        let t = self.elapsed;
        let b = self.body;
        if !walk {
            self.pivot_pending = false;
            self.turn_to = None;
            self.next_plan = 0.;
            self.wait_until = 0.;
            self.blocked = 0.;
            self.waiting = false;
            self.pace = 1.;
            self.pause_at = t + b.pause;
            return 1.;
        }
        if self.pivot_pending && t >= self.wait_until {
            self.pivot_pending = false;
            if self.space(m, self.pose) >= 0. {
                self.turn_to = self.exit_heading(m);
            }
            if let Some(yaw) = self.turn_to {
                self.preferred = wrap(yaw - self.pose.yaw).signum();
                self.waiting = false;
                self.blocked = 0.;
            }
        }
        if let Some(yaw) = self.turn_to {
            let angle = wrap(yaw - self.pose.yaw);
            if angle.abs() >= 0.045 && self.space(m, self.pose) >= 0. {
                let pulse = 1.
                    + 0.14 * ((t - self.wait_until) * if self.heavy { 7.25 } else { 9.08 }).sin();
                let rate = (if self.heavy { 0.96 } else { 1.36 })
                    * pulse
                    * (0.26 + (t - self.wait_until) * 3.)
                        .min(0.34 + angle.abs() * 2.)
                        .min(1.);
                let p = Pose {
                    yaw: self.pose.yaw + angle.clamp(-dt * rate, dt * rate),
                    ..self.pose
                };
                if self.space(m, p) >= 0. {
                    self.pose = p;
                    self.curve = 0.;
                    self.pace = 0.77;
                    self.turning = true;
                    return self.pace;
                }
            }
            self.turn_to = None;
            self.next_plan = 0.;
            self.target = 0.;
            self.curve = 0.;
        }
        if t >= self.wait_until && (t >= self.next_plan || self.last_revision != m.revision) {
            let range = self.choose(m);
            self.last_revision = m.revision;
            self.next_plan = t + 0.17;
            let reserve = m.clearance(self.pose.x, self.pose.z) - b.width - b.front;
            let probe = self.pose.moved(0.18, self.curve);
            let closing = m.clearance(probe.x, probe.z) - b.width - b.front;
            let trapped = reserve >= 0.
                && closing < 0.055
                && closing < reserve - 0.025
                && range < b.horizon * 0.5;
            if trapped || range < 0.16_f32.max(b.horizon * 0.15) || self.space(m, self.pose) < 0. {
                self.target = 0.;
                self.wait_until = t + if self.heavy { 0.78 } else { 0.64 };
                self.pivot_pending = true;
                self.waiting = true;
            } else {
                self.waiting = false;
                self.blocked = 0.;
                if t > self.pause_at && range > 0.48 {
                    self.steps += 1.;
                    self.wait_until = t + 0.87 + 0.34 * (1. + (self.steps * 4.18).sin());
                    self.pause_at =
                        self.wait_until + b.pause * (1. + 0.29 * (self.steps * 1.67).cos());
                    self.preferred = -self.preferred;
                }
            }
        }
        if self.waiting {
            self.blocked += dt;
        }
        if t < self.wait_until {
            return 0.;
        }
        self.curve += (self.target - self.curve) * (dt * 4.8).min(1.);
        let speed = 0.98 + 0.055 * (t * 1.53).sin() - 0.23 * (self.curve * b.radius).abs();
        self.pace += (speed - self.pace).clamp(-dt * 1.65, dt * 1.65);
        self.pace.max(0.68)
    }
    pub fn advance(&mut self, m: &mut Map, d: f32) {
        if !self.started || self.turning || d <= 0. || d > 0.15 || !d.is_finite() {
            return;
        }
        let mut next = self.pose.moved(d, self.curve);
        if self.space(m, next) < 0. || self.space(m, self.pose) < 0. {
            self.next_plan = 0.;
            return;
        }
        next.yaw = wrap(next.yaw);
        self.pose = next;
        m.trail[index(next.x, next.z)] = self.elapsed + 15.;
    }
    pub fn state(&self) -> [f32; 10] {
        let look = if let Some(yaw) = self.turn_to {
            wrap(yaw - self.pose.yaw) * 1.4
        } else if self.waiting {
            0.58 * (self.elapsed * 1.3).sin()
        } else {
            self.target * self.body.radius * 0.73 + 0.12 * (1.7 * self.elapsed).sin()
        };
        [
            self.pose.x,
            self.pose.z,
            self.pose.yaw,
            self.curve,
            look.clamp(-1., 1.),
            if self.turning { 1. } else { 0. },
            if self.blocked > 1.3 { 1. } else { 0. },
            if self.ready { 1. } else { 0. },
            self.body.width,
            self.body.front,
        ]
    }
}
