shader_type spatial;
render_mode cull_disabled, diffuse_lambert, specular_disabled;
uniform sampler2D fibres: source_color, filter_linear_mipmap;
void fragment() {
    vec3 coat = COLOR.rgb * texture(fibres,UV).rgb;
    ALBEDO = OUTPUT_IS_SRGB ? pow(max(coat, vec3(0.0)), vec3(0.455)) : coat;
    ROUGHNESS = 1.0;
}
