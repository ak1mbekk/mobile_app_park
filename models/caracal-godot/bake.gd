extends SceneTree
# Caracal with bound fur, centimetres in the solver. Local transforms at 30 Hz
# are shared by the Godot AnimationPlayer and the guide's mobile glTF reader.
const FPS := 30.0
const LENGTHS := {"Walk":32, "Eat":180, "Play":180}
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
var walk := false
var play := false
var dip := 0.0
var chew := 0.0
var follow_x := 0.0
var pounce := 0.0
var body_sway := 0.0
var crouch := 0.0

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

func sample_pose(time:float,phase:float):
    keys = {}
    poses = {}
    t = time
    wave = phase
    walk = clip=="Walk"
    play = clip=="Play"
    # Approach the dish twice, with a pause to swallow and look around.
    # Between bites the cat raises its muzzle a little, keeping the forelegs loaded.
    dip = window(t,.24,1.42,4.62,5.92) * (1.-.33*window(t,2.23,2.98,3.11,3.90)) if clip=="Eat" else 0
    var mouth := maxf(window(t,1.28,1.47,2.72,3.09),window(t,3.71,3.98,5.22,5.61))
    chew = mouth*pow(.5-.5*cos(wave*15),1.6) if clip=="Eat" else 0
    var beat := fmod(t,3.0)
    var side := 1.0 if t < 3.0 else -1.0
    var u := clampf((beat-31.0/FPS)/.94,0,1)
    # The yarn only begins rolling when the outside of the paw reaches it.
    follow_x = 10.6*side*(2.0*(1.0-u)*(1.0-u)-1.0)
    pounce = arc(beat,.53,1.80) if play else 0
    body_sway = (.62*sin(wave) if walk else -side*2.15*window(beat,.15,.78,1.69,2.38) if play else 0.0)
    crouch = dip if clip=="Eat" else (.28+.49*pounce+.12*arc(beat,1.7,2.8) if play else 0.0)
    world_pose("Root",Vector3.ZERO)
    var ball := Vector3(follow_x,5.25,35.8+1.12*sin(u*PI)) if play else Vector3(10.6,5.25,35.8)
    var toy_q := Quaternion(Z, (10.6-ball.x)/5.25) * Quaternion(X, (ball.z-35.8)/5.25)
    world_pose("Yarn",ball,toy_q,ONE*(1.0 if play else .0001))
    world_pose("Meal",Vector3(0,0,34.9562),ID,ONE*(1.0 if clip=="Eat" else .0001))
    torso()
    tail()
    for s in [-1,1]:
        var tag := ".L" if s>0 else ".R"
        limb(true,s,tag)
        limb(false,s,tag)
        pinna(s,tag)
        var blink := .0 if walk else maxf(arc(t,2.77,2.97),arc(t,5.53,5.71))
        pose_offset("Eye"+tag,ID,Vector3(1,1-.56*blink,1))
    pose_offset("Jaw",rot(.114*chew))

# The two ears reorient relative to head pitch. The cartilage turns at
# the base. The pencil follows the ear with a short, damped delay.
func pinna(s:int,tag:String):
    var look_down := asin(clampf(-poses["Head"].basis.z.y,-1.,1.))
    var ear_time := t + (.0 if s==1 else .27)
    var ear_beat := fposmod(ear_time,6.)
    var focus := arc(ear_beat,.33,1.34)
    var flick := arc(ear_beat,1.94,2.60) if s<0 else arc(ear_beat,4.41,5.05)
    var delay := arc(ear_beat,2.02,2.68) if s<0 else arc(ear_beat,4.49,5.13)
    if walk:
        focus = 0.
        flick = 0.
        delay = 0.
    var settle := .5+.5*cos(wave+s*.68)
    var shift := .0
    if clip=="Eat":
        # A small secondary movement on the way into or out of a bite.
        shift = .059*arc(ear_beat,.48,1.52)-.062*arc(ear_beat,4.87,5.93)
    var lift := -.535*look_down-.029*settle-.061*flick+shift
    var cant := -.018-.165*crouch-.115*flick+.036*focus+.036*sin(wave*2.0+s*1.35)
    var listen := (.045+.035*sin(wave*2+s*.92)+.32*flick-.10*focus+.056*crouch)
    if clip=="Eat":
        # Keep the ears directed towards the dish instead of sweeping
        # the near pencil back across the shoulder during the dip.
        lift += (.086+.018*s)*dip
        cant += .275*dip
        listen += .015*dip
    pose_offset("Ear"+tag,rot(lift,s*listen,s*cant))
    var lag := .034*sin(2*wave-.32*s)+.115*(delay-flick)
    var tip_pitch := .21-.075*crouch+lag+.78*shift+.081*dip
    pose_offset("Tip"+tag,rot(tip_pitch,0,s*(.07+.022*sin(wave*2)-.078*delay)))

const RADIUS := 61.0
# Local +Z points along the tangent of the walk. The actor turns around -X.
func arc_point(v:Vector3) -> Vector3:
    var theta := v.z/RADIUS
    return Vector3((RADIUS+v.x)*cos(theta)-RADIUS, v.y, (RADIUS+v.x)*sin(theta))

func torso():
    var breath := sin(wave*2)
    var bob := .53*sin(wave*2-.25) if walk else .21*breath
    var hip := Vector3(.69*sin(wave) if walk else -.19*body_sway,35.6+bob-2.45*crouch,-14.5-.65*crouch)
    var chest := Vector3(body_sway,35.6-.61*bob-8.7*crouch,14.4+2.25*crouch)
    var bend := .44*crouch
    var pelvis_rot := rot(.07*crouch)
    var chest_rot := rot(bend,-.018*body_sway,.031*body_sway)
    var neck := Vector3(.89*body_sway,42-.7*bob,19.65)
    var head := Vector3(.62*body_sway,51.25+.21*breath,25.15)
    var pitch := .10+.031*breath
    var yaw := .062*sin(wave+.41)
    var roll := .03*cos(wave)
    var neck_pitch := .0
    var neck_yaw := .0
    if walk:
        hip = arc_point(hip)
        chest = arc_point(chest)
        pelvis_rot = rot(.024*breath,.218+.065*sin(wave+.24),-.036*sin(wave))
        chest_rot = rot(.024*breath,-.225-.055*sin(wave-.18),.034*sin(wave))
        neck = arc_point(neck+Vector3(0,-2.36,1.55))
        head = arc_point(head+Vector3(0,-4.3+.36*sin(wave*2+.4),2.40))
        neck_pitch = .29
        neck_yaw = -.345
        yaw = -.50+.046*sin(wave)
        pitch = .105+.055*cos(2*wave)
    elif play:
        var scan := follow_x/10.6
        yaw = .40*scan
        pitch = .79+.29*crouch+.034*breath
        roll = -.097*scan
        var root_angle := .12+.87*crouch
        var poll_angle := .26+1.00*crouch
        neck_pitch = lerpf(root_angle,poll_angle,.59)
        neck_yaw = yaw*.47
        neck = chest + rot(root_angle,.16*scan) * (rest["Neck"]-rest["Chest"])
        head = neck + rot(poll_angle,.41*scan) * (rest["Head"]-rest["Neck"])
    else:
        # Keep both neck segments at bind length. Angle changes carry the
        # poll forward as the shoulders settle on the forelegs.
        var lower := dip*(1.0+.11*(1.0-dip))+.15*window(t,2.23,2.98,3.11,3.90)
        var down := dip*(1.0-.12*(1.0-dip))
        # Share the descent across the hind legs, ribs and scapulae.
        # The lower cervical link reaches forward, the upper aims down.
        hip = Vector3(0,35.6+bob*(1-.65*lower)-2.45*lower,-14.5+.66*lower)
        chest = Vector3(0,35.60-.61*bob*(1-lower)-10.21*lower,14.4+1.64*lower)
        bend = .637*lower
        chest_rot = rot(bend)
        var a := (atan2(6.40,5.25)+.385)*down
        var b := (atan2(9.25,5.50)+.562)*dip
        var look := -.05*dip+.04*sin(wave)+.012*sin(2*wave)+.066*arc(t,2.23,3.89)
        neck = chest + rot(a,look) * (rest["Neck"]-rest["Chest"])
        head = neck + rot(b,look*1.35) * (rest["Head"]-rest["Neck"])
        pitch = lerpf(.12+.026*sin(wave*3),.886,dip)+.044*chew-.128*arc(t,2.25,3.78)
        yaw = yaw*(1-dip*.59)+.138*arc(t,2.32,3.84)-.048*dip
        roll += .047*dip
        neck_pitch = .805*dip
        neck_yaw = look
    world_pose("Pelvis",hip,pelvis_rot)
    var arch := -.09*dip if clip=="Eat" else 1.44*crouch
    var middle := hip.lerp(chest,.475)+Vector3(0,arch,-.24)
    if walk:
        middle.x *= .13
    world_pose("Spine",middle,rot(.42*bend,.022*body_sway))
    world_pose("Chest",chest,chest_rot)
    world_pose("Neck",neck,rot(neck_pitch,neck_yaw,roll*.25))
    world_pose("Head",head,rot(pitch,yaw,roll))

func tail():
    var p := []
    for k in range(8):
        var v:Vector3=rest["Tail"+str(k+1)]
        var a := k/7.0
        var swish := .0 if walk else (1.8 if play else 1.0)
        var f := wave*(2.0 if play else 1.0)
        var hip:Vector3=poses["Pelvis"].origin-rest["Pelvis"]
        v += hip*(1.0-.42*a)
        if walk:
            v.x -= 1.17+2.4*a
        v += Vector3((6.4+3.46*swish)*a*a*sin(f-.22*k),a*a*(2.3*sin(f-.31*k)+swish*3.1),a*a*swish*1.6)
        p.append(v)
    for k in range(8):
        var i := maxi(0,k-1)
        var j := mini(7,k+1)
        var a:Vector3=rest["Tail"+str(j+1)]-rest["Tail"+str(i+1)]
        var b:Vector3=p[j]-p[i]
        world_pose("Tail"+str(k+1),p[k],Quaternion(a.normalized(),b.normalized()))

# +Z is forward. Bend the elbow caudally and the stifle cranially.
# Project the pole into the plane perpendicular to the joint chain. Splay
# therefore turns the plane of the limb without lengthening either segment.
func hinge(a:Vector3,b:Vector3,l1:float,l2:float,hint:Vector3)->Vector3:
    var d := a.distance_to(b)
    var axis := (b-a)/d
    var pole := hint.slide(axis).normalized()
    var u := (d*d+l1*l1-l2*l2)/(2*d)
    return a+axis*u+pole*sqrt(maxf(0.,l1*l1-u*u))

func limb(f:bool,s:int,tag:String):
    var prefix := "Fore" if f else "Hind"
    var names := []
    for part in ["Upper","Lower","Ankle","Digits","Toe"]:
        names.append(prefix+part+tag)
    var body := "Chest" if f else "Pelvis"
    var root:Vector3 = rest[names[0]] + poses[body].origin-rest[body]
    var phase := fposmod(t*FPS/32.0+(.5 if s>0 else 0.0)+(.233 if f else 0.0),1.0)
    var swing := clampf((phase-.615)/.385,0.,1.)
    var lift := 0.
    var step := 0.
    var curl := 0.
    var bat := .0
    var stretch := .0
    var pitch := .0
    if walk:
        step = 40*(.3075-phase+smoothstep(.045,.955,swing))
        lift = (4.75 if f else 4.12)*arc(swing,0.,1.)
        # Fold once, early in transfer. Clear the toes before extending
        # the wrist, then let the pads unroll into the next contact.
        var tuck := arc(swing,.035,.92)
        curl = (.63 if f else .42)*tuck
        pitch = (.29*tuck-.019*step if f else .04*tuck-.018*step)
        root.z += step*(.34 if f else .22)
        root.y -= (.010 if f else .012)*step*step
    elif f:
        # Let the scapula carry the chest down between the supporting legs.
        root += Vector3(0,3.55,-1.34)*crouch
        pitch = -.31*crouch
    else:
        pitch = -.018*crouch
    var paw:Vector3 = rest[names[3]] + Vector3(0,lift,step)
    paw.y -= (.003 if f else (.138 if s>0 else .129))
    if play and f:
        var a := fposmod(t+(3.0 if s<0 else 0.0),6.)
        stretch = window(a,.41,1.02,1.43,2.25)
        bat = window(a,.28,.81,1.38,2.10)
        # Fold on pickup, lengthen into the bat, then curl again on recovery.
        var pickup := arc(a,.31,1.00)
        var recover := arc(a,1.25,2.08)
        var outwards := 14.44*window(a,.29,.80,.936,1.53)
        paw.x += s*(outwards+.04*stretch-2.45*window(a,1.02,1.50,1.62,2.2))
        paw.z += 18.39*stretch
        paw.y += .48*arc(a,1.18,1.55)+3.45*bat+7.82*arc(a,.31,1.13)+5.11*arc(a,1.18,2.08)-1.9*pickup
        curl = .58*pickup+.39*recover+.11*bat
        pitch += .36*pickup+.29*recover-.18*stretch
        root.z += 2.85*bat
        root.x += s*2.00*bat
        root.y -= 1.65*bat
    var yaw := -paw.z/RADIUS if walk else -s*.37*bat
    if walk:
        paw = arc_point(paw)
    var distal:Vector3 = rest[names[2]]-rest[names[3]]
    var ankle := paw+rot(pitch,yaw,s*.54*bat)*distal
    var l1:float = rest[names[0]].distance_to(rest[names[1]])
    var l2:float = rest[names[1]].distance_to(rest[names[2]])
    # Retract the shoulder/hip to absorb overreach. Keep a little joint
    # flexion even on the outside of a turn so the pole never flips.
    var reach := root-ankle
    var limit := l1+l2-.25
    var slack := (2.5 if f else 3.25) if walk else 1.8
    var excess := reach.length()-(limit-slack)
    if excess>0.0:
        root = ankle+reach.normalized()*(limit-slack*exp(-excess/slack))
    var splay := (.115*crouch+.035*bat if f else .075*crouch)
    # Follow the local tangent around the turn. The play target moves
    # across the chest, so keep the elbow independent of the paw's yaw.
    var hinge_yaw := yaw if walk else 0.
    var hint := rot(0,hinge_yaw)*Vector3(s*splay,0,-1 if f else 1)
    var mid := hinge(root,ankle,l1,l2,hint)
    var toe_q := rot(curl,yaw)
    var toe:Vector3 = paw+toe_q*(rest[names[4]]-rest[names[3]])
    var pts := [root,mid,ankle,paw,toe]
    for i in range(5):
        var q := toe_q
        if i<3:
            var r:Vector3 = rest[names[i+1]]-rest[names[i]]
            var p:Vector3 = pts[i+1]-pts[i]
            var turn := rot(0,lerpf(hinge_yaw,yaw,float(i)*.5))
            q = Quaternion((turn*r).normalized(),p.normalized())*turn
        world_pose(names[i],pts[i],q)
