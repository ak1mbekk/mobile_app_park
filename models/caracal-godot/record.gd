extends SceneTree
# Deterministic offscreen capture for tall devices regardless of desktop size.
var viewport := SubViewport.new()
var stage
var output := ""
var count := 534
var frame := 0
var ratio := 3

func _initialize():
    call_deferred("setup")

func setup():
    for arg in OS.get_cmdline_user_args():
        if arg.begins_with("--out="):
            output = arg.trim_prefix("--out=")
        elif arg.begins_with("--frames="):
            count = int(arg.trim_prefix("--frames="))
    if output.is_empty() or not DirAccess.dir_exists_absolute(output):
        quit(3)
        return
    root.add_child(viewport)
    viewport.size = Vector2i(390,710)*ratio
    viewport.size_2d_override = Vector2i(390,710)
    viewport.size_2d_override_stretch = true
    viewport.oversampling_override = ratio
    viewport.msaa_3d = Viewport.MSAA_4X
    viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
    stage = load("res://stage.tscn").instantiate()
    viewport.add_child(stage)
    stage.set_process(false)
    for i in 3:
        await RenderingServer.frame_post_draw
    for i in count:
        await RenderingServer.frame_post_draw
        var image = viewport.get_texture().get_image()
        image.resize(780,1420,Image.INTERPOLATE_LANCZOS)
        if image.save_png(output.path_join("shot%08d.png" % i)) != OK:
            quit(2)
            return
        stage._process(1.0 / 24.0)
    print("Capture complete ",count)
    quit()

