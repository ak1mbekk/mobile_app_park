extends SceneTree
# Run with Godot --headless --path . --script res://verify.gd

func _initialize():
    call_deferred("test")

func fail(code: int, reason: String):
    push_error(reason)
    quit(code)

func test():
    var stage = load("res://stage.tscn").instantiate()
    root.add_child(stage)
    stage.set_process(false)
    if not stage.skeleton or not stage.animation or stage.tabs.size() != 3:
        fail(1, "GLB or control strip is incomplete")
        return
    var skel: Skeleton3D = stage.skeleton
    if skel.get_bone_count() != 43 or stage.prop_ids != [skel.find_bone("Grass")]:
        fail(2, "Unexpected rig")
        return
    var colored := 0
    var textured := 0
    for child in stage.actor.find_children("*", "MeshInstance3D", true, false):
        var mesh := child as MeshInstance3D
        for i in mesh.mesh.get_surface_count():
            var mat := mesh.get_active_material(i) as StandardMaterial3D
            if mat and mat.vertex_color_use_as_albedo and mesh.mesh.surface_get_format(i) & Mesh.ARRAY_FORMAT_COLOR:
                colored += 1
            if mat and mat.albedo_texture:
                textured += 1
    if colored != 2 or textured != 1:
        fail(3, "Expected one textured coat and two vertex-coloured surfaces")
        return
    var clips := ["Walk", "Eat", "Shake"]
    var first_drop := skel.find_bone("Drop1")
    if first_drop < 0:
        fail(4, "Missing water")
        return
    for i in [0, 1, 2, 0]:
        stage.choose(i)
        var span: float = stage.animation.get_animation(clips[i]).length
        var n := roundi(span * 30.)
        var touched := 0
        var grass_peak := 0.
        var water_peak := 0.
        var previous_angle: float = stage.angle
        var start_angle := 0.
        for k in range(n * 2):
            stage.update_scene(1. / 30.)
            if str(stage.animation.current_animation) != clips[i] or not stage.tabs[i].button_pressed:
                fail(5, "Action switch lost synchronization")
                return
            if not stage.camera.global_transform.is_finite() or stage.camera.size <= 0. or absf(stage.actor.position.length() - 1.05) > .0001:
                fail(6, "Invalid camera or turn radius")
                return
            if stage.angle < previous_angle or stage.angle - previous_angle > .012:
                fail(7, "Jump on turn")
                return
            previous_angle = stage.angle
            if k + 1 == n:
                start_angle = stage.angle
            for j in skel.get_bone_count():
                if not skel.get_bone_global_pose(j).is_finite():
                    fail(8, "Invalid pose")
                    return
            for j in stage.paw_ids:
                if skel.get_bone_global_pose(j).origin.y < .025:
                    touched += 1
            if k >= n:
                var grass: Vector3 = stage.ground.get_shader_parameter("prop0")
                grass_peak = maxf(grass_peak, grass.y)
                water_peak = maxf(water_peak, skel.get_bone_global_pose(first_drop).basis.x.length())
        var travel: float = (stage.angle - start_angle) * stage.RADIUS
        print("Godot ", clips[i], " frames ", n * 2, " planted samples ", touched, " travel m ", travel, " grass ", grass_peak, " drop ", water_peak)
        if touched == 0 or absf(travel - (.46 if i == 0 else .0)) > .0001:
            fail(9, "Contact or gait regression")
            return
        if (grass_peak > .5) != (i == 1) or (water_peak > .5) != (i == 2):
            fail(10, "Unexpected accessory in clip " + clips[i])
            return
    print("GODOT_R46_OK")
    quit()
