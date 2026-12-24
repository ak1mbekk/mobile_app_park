extends SceneTree
# Capybara, joint-space animation, centimetres in the solver. Local transforms at 30 Hz
# are shared by the Godot AnimationPlayer and the guide's mobile glTF reader.
const FPS := 30.0
const LENGTHS := {"Walk":40, "Eat":216, "Shake":150}
const ID := Quaternion.IDENTITY
const ONE := Vector3.ONE
const X := Vector3.RIGHT
const Y := Vector3.UP
const Z := Vector3.BACK
var parents := {}
var rest := {}
var poses := {}
var keys := {}
var clip := ""
var t := 0.0
var wave := 0.0
func _initialize():
    var args = OS.get_cmdline_user_args()
    if args.size() != 2:
        printerr("Pass rig.json and output.json as user arguments.")
        quit(1)
        return
    var defs = JSON.parse_string(FileAccess.get_file_as_string(args[0]))
    for bone in defs:
        parents[bone.name] = bone.get("parent","")
        rest[bone.name] = Vector3(bone.p[0],bone.p[1],bone.p[2])
    var tracks = {}
    for action in LENGTHS:
        clip = action
        var n: int = LENGTHS[action]
        var frames := []
        for i in range(n):
            sample_pose(i/FPS,TAU*i/n)
            if keys.size() != defs.size():
                printerr("Incomplete pose")
                quit(1)
                return
            frames.append(keys)
        frames.append(frames[0])
        tracks[clip] = frames
    var f := FileAccess.open(args[1],FileAccess.WRITE)
    f.store_string(JSON.stringify(tracks,"",false,true))
    f.close()
    print("Baked ",rest.size()," joints, ",tracks.keys(),", 30 fps")
    quit()

func local_pose(b:String, pos:Vector3, q:=ID, size:=ONE):
    q = q.normalized()
    var local := Transform3D(Basis(q),pos)
    poses[b] = poses[parents[b]] * local if parents[b] else local
    keys[b] = [[pos.x*.01,pos.y*.01,pos.z*.01],[q.x,q.y,q.z,q.w],[size.x,size.y,size.z]]

func world_pose(b:String, pos:Vector3, q:=ID, size:=ONE):
    var m := Transform3D(Basis(q.normalized()),pos)
    if parents[b]:
        m = poses[parents[b]].inverse() * m
    local_pose(b,m.origin,m.basis.get_rotation_quaternion(),size)

func pose_offset(b:String,q:=ID,size:=ONE):
    local_pose(b,rest[b]-rest[parents[b]],q,size)

func rot(pitch:float, yaw:=0.0, roll:=0.0)->Quaternion:
    return Quaternion(Y,yaw)*Quaternion(Z,roll)*Quaternion(X,pitch)

func window(at:float,a:float,b:float,c:float,d:float)->float:
    return smoothstep(a,b,at)*(1-smoothstep(c,d,at))

func arc(at:float,a:float,b:float)->float:
    var u := clampf((at-a)/(b-a),0,1)
    return pow(sin(PI*u),2)


const RAD := 105.0
const STEP := 46.0

func bend(v:Vector3)->Vector3:
    var a := v.z/RAD
    return Vector3((RAD+v.x)*cos(a)-RAD,v.y,(RAD+v.x)*sin(a))

# The shake travels down the spine. Delay increases with distance from the head.
func pulse(delay:float)->float:
    var u := t-delay
    return sin(TAU*(2.68*u-.12*u*u))*window(u,.70,1.08,1.83,2.52) if clip=="Shake" else 0.

func sample_pose(time:float,phase:float):
    poses = {}
    keys = {}
    t = time
    wave = phase
    var walk := clip=="Walk"
    var eating := clip=="Eat"
    var shaking := clip=="Shake"
    var breath := sin(wave*2.0)
    var down := (window(t,.40,1.90,2.42,3.98)+.94*window(t,4.24,5.12,5.50,6.82)) if eating else 0.
    var nibble := (window(t,1.76,2.08,3.95,4.42)+window(t,4.89,5.23,6.73,7.15)) if eating else 0.
    var chew := nibble*(.5-.5*cos(16.0*t+.2*sin(t*4.)))
    var brace := window(t,.24,.89,2.42,3.39) if shaking else 0.
    var glance := arc(t,2.77,4.95) if shaking else 0.
    var hip:Vector3 = rest.Pelvis
    var chest:Vector3 = rest.Chest
    var pelvis_rot := rot(0.)
    var chest_rot := rot(0.)
    var root_pitch := 0.
    var neck_pitch := 0.
    var yaw := 0.
    var tilt := .016*breath
    var roll := 0.
    var turn := 0.
    if walk:
        hip = bend(hip+Vector3(1.05*sin(wave+.42),.59*sin(2*wave+.15),0))
        chest = bend(chest+Vector3(.88*sin(wave-.46),-.58*sin(2*wave-.29),0))
        pelvis_rot = rot(.017*breath,.26+.043*sin(wave),-.043*sin(wave+.2))
        chest_rot = rot(-.018*breath,-.13-.052*sin(wave+.12),.036*sin(wave))
        turn = -.21
        yaw = -.345+.058*sin(wave+.65)
        tilt = .19+.034*cos(2*wave+.22)
        roll = .025*sin(wave+.84)
        root_pitch = .10
        neck_pitch = .19+.021*breath
    else:
        hip += Vector3(-.57*pulse(.23),.24*breath-2.95*down-1.42*brace,.84*down)
        chest += Vector3(-1.14*pulse(.105),.39*breath-6.02*down-2.34*brace,1.76*down)
        pelvis_rot = rot(.048*down,0,.066*pulse(.23))
        chest_rot = rot(.42*down+.085*brace,.04*pulse(.105),.151*pulse(.105))
        root_pitch = 1.15*down+.19*brace
        neck_pitch = 1.44*down+.13*brace-.08*glance
        yaw = (.11*sin(wave*2)*down+.15*arc(t,2.60,4.52)) if eating else -.10*arc(t,.08,.91)+.24*pulse(.035)+.37*glance
        tilt += 1.035*down+.054*chew+.10*brace-.075*glance
        roll = -.055*down+.34*pulse(0.)-.13*glance
        turn = yaw*.37
    world_pose("Root",Vector3.ZERO)
    world_pose("Pelvis",hip,pelvis_rot)
    var spine:Vector3 = rest.Spine+.5*(chest-rest.Chest+hip-rest.Pelvis)
    if walk: spine.x *= .22
    world_pose("Spine",spine,rot(.16*down,.061 if walk else 0.,.10*pulse(.17)))
    world_pose("Chest",chest,chest_rot)
    var neck:Vector3 = chest+rot(root_pitch,turn,.07*pulse(.1))*(rest.Neck-rest.Chest)
    var head:Vector3 = neck+rot(neck_pitch,turn*1.22,.13*pulse(.06))*(rest.Head-rest.Neck)
    world_pose("Neck",neck,rot((root_pitch+neck_pitch)*.5,turn,.50*roll))
    world_pose("Head",head,rot(tilt,yaw,roll))
    pose_offset("Jaw",rot(.115*chew,.033*nibble*sin(t*16.)))
    for s in [-1,1]:
        var tag := ".L" if s==1 else ".R"
        var flick := arc(t,.18,.52) if s==1 else arc(t,3.04,3.42)
        if walk: flick = .32*arc(t,.29,.72)
        var lag := pulse(.081)-pulse(0.)
        pose_offset("Ear"+tag,rot(-.36*down+.044*sin(wave*2.+s)+.26*flick,s*.43*flick+.13*lag,.30*lag-s*.22*brace))
        var blink := arc(t,.29,.53) if walk else maxf(arc(t,3.71,3.99),arc(t,.25,.49))
        blink = maxf(blink,brace*.86)
        pose_offset("Eye"+tag,ID,Vector3(1.,1.-blink*.74,1.))
        leg(true,s,tag,down,brace)
        leg(false,s,tag,down,brace)
    # A tuft of reeds stays on the ground. A smaller bite follows the lips
    # after contact and shortens from the stem as the jaw closes.
    var growth := window(t,.02,.46,6.66,7.19) if eating else 0.
    world_pose("Grass",Vector3(0.,.05,50.9),ID,ONE*maxf(.0001,growth))
    var bite := (window(t,2.35,2.97,3.43,4.22)+.90*window(t,5.46,5.93,6.26,6.98)) if eating else 0.
    var lip:Vector3 = poses.Head * Vector3(0.,-5.3,19.65)
    world_pose("Bite",lip,rot(-.27*down+.13*chew,yaw+.20*chew,roll),ONE*maxf(.0001,bite))
    for k in range(10):
        var side := 1. if k%2==0 else -1.
        var u := clampf(t-(.94+.127*k),0.,.49)
        var magnitude := window(u,0.,.055,.33,.48) if shaking else 0.
        var h := 58.0+9.0*sin(2.84*k)
        var speed := 91.+39.*cos(4.4*k)
        var p := Vector3(side*(12.+(67.+17.*cos(k))*u),h+speed*u-490.*u*u,29.-4.65*k+13.*sin(k)*u)
        var size := magnitude*smoothstep(3.,11.,p.y)
        p.y = maxf(2.,p.y)
        world_pose("Drop"+str(k+1),p,rot(0.,0.,atan2(-side*76.,speed-980.*u)),ONE*maxf(.0001,size))

# The ground target follows the same arc as the root, including the
# inside/outside stride difference. Both parts of a bent leg stay rigid.
func leg(f:bool,s:int,tag:String,down:float,brace:float):
    var prefix := "Fore" if f else "Hind"
    var names := []
    for part in ["Upper","Lower","Ankle","Digits","Toe"]:
        names.append(prefix+part+tag)
    var body := "Chest" if f else "Pelvis"
    var walk := clip=="Walk"
    var ground:Vector3 = rest[names[3]]
    var yaw := 0.
    var curl := 0.
    var pitch := -.29*down if f else -.036*down
    var upper:Vector3 = poses[body]*(rest[names[0]]-rest[body])
    if walk:
        var phase := fposmod(t*FPS/40.+(.50 if s>0 else 0.)+(.24 if f else .0),1.)
        var transfer := clampf((phase-.64)/.36,0.,1.)
        var travel := STEP*(.32-phase+smoothstep(.06,.94,transfer))
        var tuck := arc(transfer,.05,.92)
        ground.z = (18.3 if f else -33.4)+travel
        ground.y += (5.85 if f else 5.2)*arc(transfer,0.,1.)
        ground.x = s*((11.6 if f else 14.1)+.72*tuck)
        yaw = -ground.z/RAD
        ground = bend(ground)
        curl = (.43 if f else .35)*tuck
        pitch = (.35*tuck-.021*travel if f else .11*tuck-.027*travel)
        upper += rot(0.,yaw)*Vector3(0.,-.005*travel*travel,travel*(.33 if f else .18))
    elif f:
        upper += Vector3(0.,2.08*down+.46*brace,-.88*down)
    var heel:Vector3 = ground+rot(pitch,yaw)*(rest[names[2]]-rest[names[3]])
    var l1:float = rest[names[0]].distance_to(rest[names[1]])
    var l2:float = rest[names[1]].distance_to(rest[names[2]])
    var reach := upper-heel
    var limit := l1+l2-.27
    var slack := 2.45
    var extra := reach.length()-(limit-slack)
    if extra>0.:
        upper = heel+reach.normalized()*(limit-slack*exp(-extra/slack))
    var axis := (heel-upper).normalized()
    var pole := (rot(0.,yaw)*Vector3(s*(.055*brace+.11*down),0.,-1. if f else 1.)).slide(axis).normalized()
    if walk:
        # Both segments flex in the plane of travel, also on the inner arc.
        pole = axis.cross(rot(0.,yaw)*X).normalized()*(-1. if f else 1.)
    var dist := heel.distance_to(upper)
    var u := (dist*dist+l1*l1-l2*l2)/(2.*dist)
    var mid := upper+axis*u+pole*sqrt(maxf(0.,l1*l1-u*u))
    var toe_q := rot(curl,yaw)
    var tip:Vector3 = ground+toe_q*(rest[names[4]]-rest[names[3]])
    var pts := [upper,mid,heel,ground,tip]
    for i in range(5):
        var q := toe_q
        if i<3:
            var delta:Vector3 = rest[names[i+1]]-rest[names[i]]
            var dir:Vector3 = pts[i+1]-pts[i]
            var turn := rot(0.,yaw)
            q = Quaternion((turn*delta).normalized(),dir.normalized())*turn
        world_pose(names[i],pts[i],q)

