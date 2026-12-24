shader_type spatial;
render_mode unshaded;
uniform vec3 body0;
uniform vec3 body1;
uniform vec3 body2;
uniform vec3 paw0;
uniform vec3 paw1;
uniform vec3 paw2;
uniform vec3 paw3;
uniform vec3 prop0;
uniform float radius;
uniform float path_opacity;
varying vec2 world_xz;

void vertex() {
    world_xz = (MODEL_MATRIX * vec4(VERTEX, 1.)).xz;
}

float imprint(vec3 paw, mat2 local_frame) {
    float h = smoothstep(.021, .076, paw.y);
    vec2 d = local_frame * (world_xz - paw.xz);
    vec2 foot = d / vec2(.036, .057);
    vec2 soft = d / (vec2(.055, .087) * (1. + .32 * h));
    return (1. - h) * (.41 * (1. - h) * exp(-dot(foot, foot)) + .34 * exp(-dot(soft, soft)));
}

float body_shadow(vec3 a, vec3 b, float softness) {
    vec2 d = b.xz - a.xz;
    vec2 p = world_xz - a.xz;
    float t = clamp(dot(p, d) / max(dot(d, d), .00001), 0., 1.);
    float y = max(.0, mix(a.y, b.y, t));
    vec2 contact = (p - d * t - y * vec2(.09, .034)) / (softness + .20 * y);
    return exp(-dot(contact,contact)) * (1. - .82 * y);
}

void fragment() {
    // Stretch each shadow along the current heading on the circular path.
    vec2 dir = normalize(body1.xz - body0.xz + vec2(.000001, .0));
    mat2 local_frame = mat2(vec2(dir.y, dir.x), vec2(-dir.x, dir.y));
    float shade = .39 * body_shadow(body0, body1, .151)
                + .21 * body_shadow(body1, body2, .091)
                + imprint(paw0, local_frame) + imprint(paw1, local_frame)
                + imprint(paw2, local_frame) + imprint(paw3, local_frame);
    // The bunch grows out of the ground, the bite moves with the muzzle.
    vec2 grass = local_frame * (world_xz - prop0.xz) / (max(.001, prop0.y) * vec2(.139, .088));
    shade += .34 * prop0.y * exp(-dot(grass, grass));

    float dist = length(world_xz) - radius;
    float aa = max(fwidth(dist), .0001);
    float arc = (1. - smoothstep(.0, .003 + aa, abs(dist))) * path_opacity;
    vec3 paper = mix(vec3(.995, .988, .962), vec3(.954, .928, .869),
                     smoothstep(.035, .82, length(SCREEN_UV - vec2(.5,.53))));
    vec3 floor_color = mix(paper, vec3(.41,.44,.30), .21 * arc);
    vec3 ink = floor_color * (1. - vec3(.79, .84, .89) * clamp(shade, 0., .72));
    ALBEDO = OUTPUT_IS_SRGB ? ink : pow(ink,vec3(2.2));
}
