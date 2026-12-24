extends Node3D
## Standalone AnimalPark viewer. The GLB contains the rig, props and action clips.
## World units are metres, local +Z is the direction of travel.
const CLIPS := [&"Walk", &"Eat", &"Shake"]
const TITLES := ["Гуляет", "Ест траву", "Отряхивается"]
const RADIUS := 1.05
const STEP := 0.46
const FADE := 0.46
const PAPER := Color("fbf5e9")
const INK := Color("203c2e")
const FLOOR := preload("res://studio.gdshader")
const GLB := "res://capybara.glb"

var actor := Node3D.new()
var camera := Camera3D.new()
var animation: AnimationPlayer
var skeleton: Skeleton3D
var ground: ShaderMaterial
var paw_ids: Array[int] = []
var prop_ids: Array[int] = []
var body_ids: Array[int] = []
var bottom_inset := 82.0
var tabs: Array[Button] = []
var action := 0
var angle := 0.83
var velocity := 1.0
var heading := 0.0
var orbit_yaw := -0.02
var pitch_adjust := 0.0
var walk_span := 1.0
var focus_shift := 1.0
var zoom := 1.0
var zoom_target := 1.0
var toe_names := ["ForeDigits.L", "ForeDigits.R", "HindDigits.L", "HindDigits.R"]
var touches := {}
var rotating := false
var preview := false
var time := 0.0
var next_action := 0.0

func _ready() -> void:
    preview = OS.get_cmdline_user_args().has("--preview")
    if preview and DisplayServer.get_name() == "Windows":
        DisplayServer.window_set_flag(DisplayServer.WINDOW_FLAG_NO_FOCUS, true)
        DisplayServer.window_set_position(Vector2i(-20000, -20000))
    if preview:
        # Keep the same touch controls when capturing HD from a larger viewport.
        get_window().content_scale_aspect = Window.CONTENT_SCALE_ASPECT_KEEP
        get_window().content_scale_size = Vector2i(390, 710)
    if not preview and not OS.has_feature("mobile") and DisplayServer.get_name() != "headless":
        # Use extra samples on the grass and the fine edge of the coat.
        get_viewport().msaa_3d = Viewport.MSAA_4X
        if get_window().size.x <= 580:
            get_viewport().scaling_3d_scale = 1.75
    add_child(actor)
    if not load_capybara():
        push_error("Нужен capybara.glb с анимациями Walk, Eat и Shake.")
        get_tree().quit(2)
        return
    build_studio()
    build_controls()
    walk_span = animation.get_animation(CLIPS[0]).length
    next_action = TAU * RADIUS * walk_span / STEP
    if preview:
        var shake_at := next_action + animation.get_animation(CLIPS[1]).length
        var end_at := shake_at + animation.get_animation(CLIPS[2]).length
        print("Godot | Walk 0.00 | Eat %.3f | Shake %.3f | End %.3f | %d frames @24" % [next_action, shake_at, end_at, ceili(end_at * 24)])
    choose(0, true)
    update_scene(0.0)
    if preview:
        for arg in OS.get_cmdline_user_args():
            if arg.begins_with("--seek="):
                for i in int(arg.trim_prefix("--seek=").to_float() * 24):
                    _process(1.0 / 24.0)

func load_capybara() -> bool:
    # Desktop runs also work without importing the project in the Godot editor.
    var scene: Node
    if FileAccess.file_exists(GLB):
        var doc := GLTFDocument.new()
        var state := GLTFState.new()
        state.handle_binary_image = GLTFState.HANDLE_BINARY_EMBED_AS_UNCOMPRESSED
        if doc.append_from_file(GLB, state) != OK:
            return false
        scene = doc.generate_scene(state)
    elif ResourceLoader.exists(GLB):
        scene = (load(GLB) as PackedScene).instantiate()
    if not scene:
        return false
    actor.add_child(scene)
    animation = scene.find_child("AnimationPlayer", true, false) as AnimationPlayer
    skeleton = scene.find_child("Skeleton3D", true, false) as Skeleton3D
    if not animation or not skeleton:
        return false
    animation.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    for clip in CLIPS:
        if not animation.has_animation(clip):
            return false
        animation.get_animation(clip).loop_mode = Animation.LOOP_LINEAR
    for name_ in toe_names:
        paw_ids.append(skeleton.find_bone(name_))
    for prop in ["Grass"]:
        prop_ids.append(skeleton.find_bone(prop))
    for part in ["Pelvis", "Chest", "Head"]:
        body_ids.append(skeleton.find_bone(part))
    if -1 in paw_ids or -1 in body_ids or -1 in prop_ids:
        return false
    for child in scene.find_children("*", "MeshInstance3D", true, false):
        var mesh := child as MeshInstance3D
        for i in mesh.mesh.get_surface_count():
            var material := mesh.get_active_material(i) as StandardMaterial3D
            if not material:
                continue
            if mesh.mesh.surface_get_format(i) & Mesh.ARRAY_FORMAT_COLOR:
                # The reeds, bite and water drops use the GLB's vertex colours.
                material.vertex_color_use_as_albedo = true
                material.cull_mode = BaseMaterial3D.CULL_DISABLED
                material.metallic_specular = 0.34 if material.roughness < 0.5 else 0.05
            else:
                material.metallic_specular = 0.10
                material.roughness = 0.97
                material.normal_scale = 0.55
                material.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
    return true

func build_studio() -> void:
    add_child(camera)
    camera.projection = Camera3D.PROJECTION_ORTHOGONAL
    camera.keep_aspect = Camera3D.KEEP_WIDTH
    camera.near = 0.02
    camera.far = 25.0
    var env := Environment.new()
    env.background_mode = Environment.BG_COLOR
    env.background_color = PAPER
    env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
    env.ambient_light_color = Color("f9fcff")
    env.ambient_light_energy = 0.64
    camera.environment = env
    var floor_node := MeshInstance3D.new()
    var plane := PlaneMesh.new()
    plane.size = Vector2(90, 90)
    floor_node.mesh = plane
    floor_node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
    ground = ShaderMaterial.new()
    ground.shader = FLOOR
    ground.set_shader_parameter("radius", RADIUS)
    floor_node.material_override = ground
    add_child(floor_node)
    # Soft key, cool fill and a narrow rim for the fur silhouette.
    for spec in [[Vector3(-46, -36, 0), 0.92, "fff4e9"],
                 [Vector3(-18, 50, 0), 0.30, "eff6ff"],
                 [Vector3(-38, 151, 0), 1.12, "fff2de"]]:
        var light := DirectionalLight3D.new()
        add_child(light)
        light.rotation_degrees = spec[0]
        light.light_energy = spec[1] * 0.276
        light.light_color = Color(spec[2])
        light.light_specular = 0.1
        light.shadow_enabled = false

func _process(delta: float) -> void:
    if not animation:
        return
    if preview and time >= next_action and action < 2:
        choose(action + 1)
        next_action += animation.get_animation(CLIPS[action]).length
    update_scene(minf(delta, 0.08))
    time += delta

func choose(index: int, direct := false) -> void:
    if index == action and not direct:
        tabs[index].button_pressed = true
        return
    action = index
    animation.play(CLIPS[action], 0.0 if direct else FADE)
    for i in tabs.size():
        tabs[i].button_pressed = i == action

func update_scene(dt: float) -> void:
    animation.advance(dt)
    # Integrate arc length with the gait. Only the root moves around the floor.
    var start_velocity := velocity
    velocity = move_toward(velocity, float(action == 0), dt / FADE)
    angle += (start_velocity + velocity) * 0.5 * dt * STEP / (RADIUS * walk_span)
    actor.position = Vector3(cos(angle), 0, sin(angle)) * RADIUS
    actor.rotation.y = -angle
    # The grass shadow follows its scale as the animal starts or finishes eating.
    var rig_transform := skeleton.global_transform
    for i in body_ids.size():
        if body_ids[i] >= 0:
            var point := rig_transform * skeleton.get_bone_global_pose(body_ids[i]).origin
            ground.set_shader_parameter("body%d" % i, point)
    for i in paw_ids.size():
        if paw_ids[i] < 0:
            continue
        var p := rig_transform * skeleton.get_bone_global_pose(paw_ids[i]).origin
        ground.set_shader_parameter("paw%d" % i, p)
    for i in prop_ids.size():
        var prop := skeleton.get_bone_global_pose(prop_ids[i])
        var pos := rig_transform * prop.origin
        ground.set_shader_parameter("prop%d" % i, Vector3(pos.x,prop.basis.x.length(),pos.z))
    # On a walk, follow part of the orbit so the paws stay readable on a phone.
    focus_shift = move_toward(focus_shift, float(action == 0), dt / 1.15)
    var wide := smoothstep(0.0, 1.0, focus_shift)
    ground.set_shader_parameter("path_opacity", wide)
    var desired := actor.rotation.y + (0.66 if action == 2 else 0.99) if action != 0 else 0.0
    heading = lerp_angle(heading, desired, 1.0 - exp(-dt * 3.0))
    var yaw := heading + orbit_yaw
    var pitch := clampf(0.225 + wide * 0.075 + pitch_adjust, 0.14, 0.97)
    var dir := Vector3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch))
    var viewport := get_viewport().get_visible_rect().size
    var usable := maxf((viewport.y - bottom_inset - 20.0) / viewport.x, 0.14)
    zoom = lerpf(zoom, zoom_target, 1.0 - exp(-dt * 10.0))
    var narrow_width := maxf(1.32, 1.38 / usable)
    var wide_width := maxf(1.56, 1.52 / usable)
    camera.size = lerpf(narrow_width, wide_width, wide) / zoom
    var follow := 0.27 * wide * (1.0 - smoothstep(1.0, 1.75, zoom))
    var focus := actor.position * (1.0 - follow)
    focus += actor.basis.z * (1.0 - wide) * 0.058
    focus.y = lerpf(0.39, 0.42, wide)
    # Centre the animal in the area above the control strip, at any pitch.
    var up := Vector3(-sin(yaw) * sin(pitch), cos(pitch), -cos(yaw) * sin(pitch))
    focus -= up * bottom_inset * 0.5 * camera.size / viewport.x
    camera.position = focus + dir * 7.0
    camera.look_at(focus)

func pill(color: Color, radius: int) -> StyleBoxFlat:
    var box := StyleBoxFlat.new()
    box.bg_color = color
    box.set_corner_radius_all(radius)
    return box

func build_controls() -> void:
    var layer := CanvasLayer.new()
    add_child(layer)
    var panel := PanelContainer.new()
    layer.add_child(panel)
    var box := pill(Color("fffaf0"), 18)
    box.set_content_margin_all(5.0)
    box.set_border_width_all(1)
    box.border_color = Color("ded9c9")
    panel.add_theme_stylebox_override("panel", box)
    var row := HBoxContainer.new()
    row.add_theme_constant_override("separation", 6)
    panel.add_child(row)
    for i in TITLES.size():
        var button := Button.new()
        button.text = TITLES[i]
        button.toggle_mode = true
        button.custom_minimum_size.y = 46
        button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
        button.add_theme_font_size_override("font_size", 15)
        button.add_theme_color_override("font_color", INK)
        button.add_theme_color_override("font_hover_color", INK)
        button.add_theme_stylebox_override("normal", pill(Color.TRANSPARENT, 13))
        button.add_theme_stylebox_override("hover", pill(Color("ede9db"), 13))
        for mode in ["pressed", "hover_pressed"]:
            button.add_theme_stylebox_override(mode, pill(INK, 13))
            button.add_theme_color_override("font_" + mode + "_color", PAPER)
        button.pressed.connect(choose.bind(i))
        button.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
        row.add_child(button)
        tabs.append(button)
    get_viewport().size_changed.connect(fit_panel.bind(panel))
    fit_panel(panel)

func fit_panel(panel: Control) -> void:
    var viewport := get_viewport().get_visible_rect().size
    var bottom := 24.0
    if OS.has_feature("mobile"):
        var safe := DisplayServer.get_display_safe_area()
        bottom += maxf(0, DisplayServer.screen_get_size().y - safe.end.y) * viewport.y / get_window().size.y
    var width := minf(380, viewport.x - 24)
    for button in tabs:
        button.add_theme_font_size_override("font_size", clampi(floori(width / 22.0), 11, 16))
    panel.size = Vector2(width, 58)
    bottom_inset = bottom + panel.size.y
    panel.position = Vector2((viewport.x - panel.size.x) * 0.5, viewport.y - bottom_inset)

func turn(movement: Vector2) -> void:
    orbit_yaw -= movement.x * 4.1 / get_viewport().get_visible_rect().size.x
    pitch_adjust = clampf(pitch_adjust + movement.y * 0.004, -0.15, 0.52)

func _unhandled_input(event: InputEvent) -> void:
    if preview:
        return
    if event is InputEventKey and event.pressed and not event.echo:
        if event.keycode in [KEY_1, KEY_2, KEY_3]:
            choose(event.keycode - KEY_1)
        elif event.keycode == KEY_0:
            orbit_yaw = -0.02
            pitch_adjust = 0.0
            zoom_target = 1.0
        elif event.keycode == KEY_LEFT or event.keycode == KEY_RIGHT:
            orbit_yaw += 0.26 if event.keycode == KEY_LEFT else -0.26
    if event is InputEventMouseButton and event.device != InputEvent.DEVICE_ID_EMULATION:
        if event.button_index == MOUSE_BUTTON_LEFT:
            rotating = event.pressed
        elif event.pressed and event.button_index in [MOUSE_BUTTON_WHEEL_UP, MOUSE_BUTTON_WHEEL_DOWN]:
            zoom_target = clampf(zoom_target * (1.1 if event.button_index == MOUSE_BUTTON_WHEEL_UP else 1.0 / 1.1), 0.7, 1.9)
    elif event is InputEventMouseMotion and rotating and event.button_mask & MOUSE_BUTTON_MASK_LEFT:
        turn(event.relative)
    elif event is InputEventScreenTouch:
        if event.pressed:
            touches[event.index] = event.position
        else:
            touches.erase(event.index)
    elif event is InputEventScreenDrag and touches.has(event.index):
        if touches.size() == 1:
            turn(event.relative)
        elif touches.size() == 2:
            var other := int(touches.keys()[0])
            if other == event.index:
                other = int(touches.keys()[1])
            var from: Vector2 = touches[other]
            zoom_target = clampf(zoom_target * from.distance_to(event.position) / maxf(from.distance_to(touches[event.index]), 1.0), 0.7, 1.9)
        touches[event.index] = event.position

