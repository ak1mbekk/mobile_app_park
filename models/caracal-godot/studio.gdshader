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
uniform vec3 prop1;
uniform float radius;
uniform float path_opacity;
varying vec2 world_xz;

void vertex() {
    world_xz = (MODEL_MATRIX * vec4(VERTEX, 1.)).xz;
}

float imprint(vec3 paw) {
    float lift = max(0., paw.y - .022);
    vec2 d = (world_xz - paw.xz) / (.038 + lift * .55);
    return exp(-dot(d, d)) * (1. - smoothstep(.0, .107, lift));
}

float body_shadow(vec3 a, vec3 b, float softness) {
    vec2 d = b.xz - a.xz;
    vec2 p = world_xz - a.xz;
    float t = clamp(dot(p, d) / max(dot(d, d), .00001), 0., 1.);
    float y = max(.0, mix(a.y, b.y, t));
    vec2 contact = (p - d * t - y * vec2(.15, .035)) / (softness + .20 * y);
    return exp(-dot(contact,contact)) * (1. - .9 * y);
}

void fragment() {
    // Smooth, neutral floor without shadow-map aliasing on individual strands.
    float shade = .24 * body_shadow(body0, body1, .092)
                + .13 * body_shadow(body1, body2, .050)
                + .40 * (imprint(paw0) + imprint(paw1) + imprint(paw2) + imprint(paw3));
    vec2 ball = (world_xz - prop0.xz) / max(.001, .039 * prop0.y);
    vec2 bowl = (world_xz - prop1.xz) / max(.001, .083 * prop1.y);
    shade += .57 * prop0.y * exp(-dot(ball,ball)) + .66 * prop1.y * exp(-dot(bowl,bowl));

    float dist = length(world_xz) - radius;
    float aa = max(fwidth(dist), .0001);
    float arc = (1. - smoothstep(.0, .003 + aa, abs(dist))) * path_opacity;
    vec3 paper = mix(vec3(.995, .988, .962), vec3(.954, .928, .869),
                     smoothstep(.035, .82, length(SCREEN_UV - vec2(.5,.53))));
    vec3 floor_color = mix(paper, vec3(.41,.44,.30), .21 * arc);
    vec3 ink = floor_color * (1. - vec3(.79, .84, .89) * clamp(shade, 0., .66));
    ALBEDO = OUTPUT_IS_SRGB ? ink : pow(ink,vec3(2.2));
}
