extends SceneTree

func _initialize():
    call_deferred("test")

func test():
    var stage = load("res://stage.tscn").instantiate()
    root.add_child(stage)
    stage.set_process(false)
    if not stage.skeleton or not stage.animation:
        quit(1)
        return
    var names = ["Walk","Eat","Play"]
    for i in [0,1,2,0]:
        stage.choose(i)
        var span = stage.animation.get_animation(names[i]).length
        var n = roundi(span * 30.)
        var touched := 0
        for k in range(n*2):
            stage.update_scene(1./30.)
            if str(stage.animation.current_animation)!=names[i]:
                quit(3)
                return
            for j in stage.skeleton.get_bone_count():
                if not stage.skeleton.get_bone_global_pose(j).is_finite():
                    quit(4)
                    return
            for j in stage.paw_ids:
                if j<0:
                    quit(5)
                    return
                if stage.skeleton.get_bone_global_pose(j).origin.y<.021:
                    touched+=1
        print("Godot ", names[i], " frames ",n*2," paw samples near ground ", touched)
        if touched==0:
            quit(6)
            return
    print("GODOT_200K_OK")
    quit()
