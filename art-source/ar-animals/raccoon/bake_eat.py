"""Rebake the AnimalPark raccoon Eat clip using Python 3 and NumPy 2.

Run "python bake_eat.py INPUT.glb OUTPUT.glb" on Raccoon-Base.glb before
subdivision. The shipped mesh has 32-bit indices. Only the original hip weights
are smoothed, exactly once. Walk and Rest keyframes are copied verbatim.
The mesh stays a single continuous surface with the original UVs.
"""

import argparse
import hashlib
import json
import math
import struct
from math import atan2, cos, pi, radians, sin, sqrt
from pathlib import Path

import numpy as np


def read_model(path):
    global g, blob, offset, names, bind, parents, tracks, H
    blob = bytearray(path.read_bytes())
    magic, version, total, length, kind = struct.unpack_from('<5I', blob)
    if (magic, version, total, kind) != (0x46546C67, 2, len(blob), 0x4E4F534A):
        raise ValueError('Invalid GLB')
    offset = 28 + length
    g = json.loads(blob[20:20+length])
    skin = g['skins'][0]
    joints = skin['joints']
    names = [g['nodes'][n]['name'] for n in joints]
    if len(joints) != 39 or names[38] != 'Berry' or names[19] != 'HindUpper.L' or names[24] != 'HindUpper.R':
        raise ValueError('Expected the AnimalPark 39-joint raccoon')
    parents = [next((i for i,n in enumerate(joints) if j in g['nodes'][n].get('children', [])), -1) for j in joints]
    inverse = arr(skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1).astype(float)
    bind = np.linalg.inv(inverse)
    # Author in cm, Z up, with negative Y pointing towards the muzzle.
    H = {key: np.round(T.T @ bind[i,:3,3] * 100,4) for i,key in enumerate(names)}
    clip = next(c for c in g['animations'] if c['name'] == 'Eat')
    tracks = {(names[joints.index(ch['target']['node'])], ch['target']['path']):
              clip['samplers'][ch['sampler']]['output'] for ch in clip['channels']}


def arr(index):
    a = g['accessors'][index]
    view = g['bufferViews'][a['bufferView']]
    dtype = {5126:'<f4', 5121:'u1', 5123:'<u2'}[a['componentType']]
    dim = {'MAT4':16, 'VEC4':4, 'VEC3':3, 'SCALAR':1}[a['type']]
    start = offset + view.get('byteOffset', 0) + a.get('byteOffset', 0)
    return np.frombuffer(blob, dtype=dtype, count=dim*a['count'], offset=start).reshape(-1,dim)


def v(*values):
    return np.array(values, dtype=float)


def rotation(i, j, angle):
    result = np.eye(3)
    c, s = cos(radians(angle)), sin(radians(angle))
    result[i,i] = result[j,j] = c
    result[i,j], result[j,i] = -s, s
    return result


def Rx(angle):
    return rotation(1,2,angle)


def Ry(angle):
    return rotation(2,0,angle)


def Rz(angle):
    return rotation(0,1,angle)


T = Rx(-90)
norm = np.linalg.norm


def unit(d):
    return d/max(norm(d), 1e-10)


def basis(d):
    y = unit(d)
    z = unit(np.cross(v(1,0,0), y))
    return np.c_[np.cross(y,z), y, z]


def mix(a, b, t):
    return a+(b-a)*t


def curve(a, b, t):
    x = min(1., max(0., (t-a)/(b-a)))
    return x*x*(3-2*x)


def pulse(t, center, width):
    return math.exp(-((t-center)/width)**2)


def ramp(t, low, high, fall, end):
    return curve(low,high,t)*(1-curve(fall,end,t))


def ik(a, b, l1, l2, pole):
    d = b-a
    axis = unit(d)
    k = min(norm(d), l1+l2-.03)
    off = (l1*l1-l2*l2+k*k)/(2*k)
    normal = unit(pole-axis*pole.dot(axis))
    return a+axis*off+normal*sqrt(max(0,l1*l1-off*off))


def solve(t):
    tau = 2*pi
    sit = ramp(t,.09,.335,.785,.99)
    pick = ramp(t,.13,.35,.686,.846)
    chew = (.5-.5*cos(tau*5*(t-.36)/.3))*ramp(t,.36,.38,.632,.66)
    gulp = pulse(t,.716,.03)
    breath = sin(tau*3*t)
    crouch = ramp(t,0,.082,.132,.307)
    pose = {'Root': (v(0,0,0),np.eye(3))}

    def carry(key, point):
        return pose[key][0] + pose[key][1] @ (point-H[key])

    torso = [(0,10.8,10.04),(0,3.8,17.1),(0,-.7,23.7),(0,-4.6,28.92)]
    for k,key in enumerate(('Pelvis','Spine','Chest','Neck')):
        frac = (12-H[key][1])/26
        center = mix(H[key],v(*torso[k]),sit)
        center += v(0,-1.6*crouch*frac,-crouch*frac*7.5-.32*chew*frac+.46*gulp*frac)
        pose[key] = (center, Rx(-[21,54,49,32][k]*sit+8*crouch))

    center = carry('Neck',H['Head'])+v(0,-.68*sit,-4.6*sit+.58*gulp-.25*chew)
    pitch = 13*crouch+sit*(20+2*breath)+chew*1.6-9*gulp
    head = Rz(sit*(13+5*sin(t*tau))) @ Ry(2*breath*sit) @ Rx(pitch)
    pose['Head'] = (center,head)
    pose['Jaw'] = (carry('Head',H['Jaw']),head @ Rx(6.6*chew))
    for sign,side in [(1,'.L'),(-1,'.R')]:
        twitch = pulse(t,.257+.014*sign,.016)+pulse(t,.70-.045*sign,.017)
        pose['Ear'+side] = (carry('Head',H['Ear'+side]), head @ Ry(sign*22*twitch) @ Rx(-13*twitch))
        blink = np.diag((1,1,1-.984*pulse(t,.486,.013)))
        pose['Blink'+side] = (carry('Head',H['Blink'+side]), head @ blink)

    # The location is measured at the underside of the skinned jaw (vertex 3188).
    # Four small bites, then bring the last piece inside the mouth before hiding it.
    mouth = carry('Jaw',v(-.06,-34.42,21.6))
    bite = sum(curve(.389+i*.06,.407+i*.06,t) for i in range(4))
    finish = curve(.629,.654,t)
    size = 1-.108*bite
    normal = pose['Jaw'][1] @ v(0,-.52,-.854)
    rim = mouth+normal*(1.60*size+.10-.29*chew-1.22*finish)
    fruit = mix(v(0,-19.35,1.69),rim,pick)
    fruit[1] -= 1.98*sin(pi*pick)
    scale = size*(1-curve(.642,.657,t))*ramp(t,.001,.055,.69,.76)
    pose['Berry'] = (fruit, Rx(21*pick) @ Rz(37*sit+11*bite)*max(.0001,scale))

    def limb(prefix, side, points, foot_rotation, toe):
        parts = ['Upper','Lower']+(['Hock'] if prefix=='Hind' else [])+['Foot','Digits']
        keys = [prefix+part+side for part in parts]
        for i in range(len(points)-1):
            delta = basis(points[i+1]-points[i]) @ basis(H[keys[i+1]]-H[keys[i]]).T
            pose[keys[i]] = (points[i],delta)
        pose[keys[-2]] = (points[-1],foot_rotation)
        pose[keys[-1]] = (carry(keys[-2],H[keys[-1]]), foot_rotation @ Rx(toe))

    # Constrain the pads against opposite sides. The grip follows the apple
    # until the last bite, then releases independently of the jaw.
    close = ramp(t,.016,.112,.813,.947)
    grip = fruit-pick*normal*(.10*bite+1.22*finish)
    spread = 5.49-.191*bite-.63*(1-curve(.17,.198,t))-.84*pulse(t,.233,.021)
    for s,side in [(1,'.L'),(-1,'.R')]:
        upper, lower, foot = [H['Fore'+part+side] for part in ('Upper','Lower','Foot')]
        shoulder = carry('Chest',upper)
        target = v(grip[0]+s*spread,grip[1]+4.44+.12*chew,max(3.48,grip[2]-4.23))
        target = mix(target,v(s*4.85,-16.2,11.7),curve(.655,.82,t))
        wrist = mix(foot,target,close)
        wrist[2] += .84*sin(pi*close)
        turn = Rz(-s*4*close) @ Rx(-(8+38*pick)*close) @ Ry(s*76*close)
        pole = v(s*(.12+.27*sit),1.,-.67-.68*sit)
        elbow = ik(shoulder,wrist,norm(lower-upper),norm(foot-lower),pole)
        elbow = mix(elbow,v(s*6.79,-7.15,8.9+10.2*sit),.7*close*(1-.5*pick))
        limb('Fore',side,[shoulder,elbow,wrist],turn,(12*sit+3*chew)*close)

        # Stagger the hind steps. Tuck each knee inside the projected abdomen
        # while keeping heel and toe support in place during the meal.
        upper, lower, hock, foot = [H['Hind'+part+side] for part in ('Upper','Lower','Hock','Foot')]
        hip = carry('Pelvis',upper)
        offset_in, offset_out = (.116,.117) if s<0 else (0,0)
        plant = ramp(t,.016+offset_in,.132+offset_in,.861-offset_out,.978-offset_out)
        sole = mix(foot,v(s*7.97,6.29,2.21),plant)
        sole[2] += 1.12*sin(pi*plant)+.17*pulse(t,.898,.027)*(s<0)
        turn = Rz(s*10*plant) @ Rx(-3*plant)
        joint = mix(sole+turn @ (hock-foot),v(s*8.1,11.41,3.41),sit)
        knee = ik(hip,joint,norm(lower-upper),norm(hock-lower),v(s*.09,-1,-.38))
        knee = mix(knee,v(s*7.41,4.,10.47),sit)
        limb('Hind',side,[hip,knee,joint,sole],turn,0)

    pos = carry('Pelvis',H['Tail1'])
    for k in range(9):
        key = 'Tail'+str(k+1)
        delta = (H['Tail'+str(k+2)] if k<8 else v(0,57,9.3))-H[key]
        yaw = sit*[-29,-51,-79,-99,-119,-140,-154,-175,-193][k]
        yaw += 2.5*sit*sin(tau*3*t-.48*k)*(k/9)
        pitch0 = atan2(delta[2],delta[1])*180/pi
        pitch1 = mix(pitch0,[-1,0,0,0,0,0,1,7,9][k]+2*breath*(k/9),sit)
        rotation = Rz(yaw) @ Rx(pitch1-pitch0)
        pose[key] = (pos,rotation)
        pos = pos+rotation @ delta
    return pose


def bake():
    # World-space IK to parent-local glTF tracks, sampled at the existing 30 Hz.
    n = len(arr(tracks['Root','translation']))
    matrices = np.empty((n,len(names),4,4))
    matrices[:,:,3,:] = (0,0,0,1)
    for i in range(n):
        pose = solve(i/(n-1))
        matrices[i,:,:3,:3] = T @ np.array([pose[k][1] for k in names]) @ T.T @ bind[:,:3,:3]
        matrices[i,:,:3,3] = np.array([pose[k][0] for k in names]) @ T.T*.01
    matrices[-1] = matrices[0]
    local = matrices.copy()
    local[:,1:] = np.linalg.inv(matrices[:,parents[1:]]) @ matrices[:,1:]
    scales = norm(local[:,:,:3,:3],axis=2)
    R = local[:,:,:3,:3]/scales[:,:,None,:]
    # Principal eigenvector of the symmetric matrix gives the unit quaternion.
    K = np.zeros_like(local)
    tr = R.trace(axis1=2,axis2=3)
    K[:,:,:3,:3] = R+R.swapaxes(2,3)-tr[:,:,None,None]*np.eye(3)
    K[:,:,3,3] = tr
    K[:,:,3,:3] = K[:,:,:3,3] = np.stack([
        R[:,:,2,1]-R[:,:,1,2], R[:,:,0,2]-R[:,:,2,0], R[:,:,1,0]-R[:,:,0,1]
    ],axis=2)
    Q = np.linalg.eigh(K)[1][:,:,:,-1]
    for i in range(1,n):
        Q[i,np.sum(Q[i]*Q[i-1],axis=1)<0] *= -1
    for j,key in enumerate(names):
        arr(tracks[key,'translation'])[:] = local[:,j,:3,3]
        arr(tracks[key,'rotation'])[:] = Q[:,j]
        arr(tracks[key,'scale'])[:] = scales[:,j]
    verify_meal(matrices @ np.linalg.inv(bind))


def verify_meal(palette):
    """Check all bite frames and the maximum hip stretch in the seated pose."""
    body = g['meshes'][1]['primitives'][0]
    attrs = body['attributes']
    skin = arr(attrs['JOINTS_0'])
    weights = arr(attrs['WEIGHTS_0'])
    pos = arr(attrs['POSITION'])
    points = np.c_[pos,np.ones(len(pos))]
    frame = palette[85][skin]
    seated = np.einsum('ijk,ik->ij',(frame*weights[:,:,None,None]).sum(1),points)
    x,y,z = pos.T
    valid = (y>.06)&(y<.22)&(z<-.02)&(z>-.19)
    faces = arr(body['indices']).reshape(-1,3)
    start, end = faces.ravel(), np.roll(faces,1,axis=1).ravel()
    rest = norm(pos[start]-pos[end],axis=1)
    check = valid[start]&valid[end]&(rest>.002)
    stretched = norm(seated[start]-seated[end],axis=1)
    if np.max(stretched[check]/rest[check]) > 2.:
        raise ValueError('Excessive hip stretch in seated pose')

    # The visible fruit must reach the lower lip on each simulated bite.
    fruit = arr(g['meshes'][0]['primitives'][0]['attributes']['POSITION'])
    apple = palette[:,names.index('Berry')]
    scale = norm(apple[:,:3,0],axis=1)
    frames = np.where((np.diff(scale)<-.001)&(scale[1:]>.02))[0]+1
    if len(frames)==0 or 1+np.sum(np.diff(frames)>1)!=5:
        raise ValueError('Expected five discrete bites')
    lip = palette[frames,names.index('Jaw'),:3] @ points[3188]
    centers = (apple[frames] @ bind[names.index('Berry')])[:,:3,3]
    direction = lip-centers
    length = norm(direction,axis=1)
    direction /= length[:,None]
    surface = np.c_[fruit,np.ones(len(fruit))] @ apple[frames,:3].transpose(0,2,1)
    reach = np.einsum('fvi,fi->fv',surface-centers[:,None,:],direction).max(axis=1)
    if np.any(length-reach>.001):
        raise ValueError('Apple shrinks before reaching the jaw')


def blend_hips():
    # Weld the UV seams for weight diffusion. Position, texture, topology,
    # painted fur, tail, hocks, paw pads and the number of influences stay intact.
    body=g['meshes'][1]['primitives'][0]
    a=body['attributes']
    P,first,ix=np.unique(arr(a['POSITION']),axis=0,return_index=True,return_inverse=True)
    ix=ix.ravel()
    S=arr(a['JOINTS_0'])
    W=arr(a['WEIGHTS_0'])
    # Re-baking must not keep softening the same weights on each pass.
    fingerprint = hashlib.sha256(S.tobytes()+W.tobytes()).hexdigest()
    if fingerprint == 'd57bc0a85d7940384c2587af09a4331d0fc5f1cfee63b14a3a823f195305f211':
        return
    if fingerprint != '345a391b835538312b052af3487eb3b6415d8653396b98fd0eca1c66f4dbc6a0':
        raise ValueError('Different source weights: inspect the rig before applying the migration')
    n=len(P)
    dense=np.zeros((n,len(names)),float)
    for k in range(4): dense[np.arange(n),S[first,k]]+=W[first,k]
    x,y,z=P.T*100.
    # Confine diffusion to the two thigh sockets and stifles.
    ease=lambda a: (np.clip(a,0.,1.)**2)*(3.-2.*np.clip(a,0.,1.))
    fall=ease((-z+1)/6)*ease((z+21)/4)*ease((y-6)/5)*ease((24-y)/6)
    tris=ix[arr(body['indices']).reshape(-1,3)]
    edge=np.unique(np.sort(np.r_[tris[:,[0,1]],tris[:,[1,2]],tris[:,[2,0]]],1),axis=0)
    i,j=np.r_[edge,edge[:,::-1]].T
    m=fall[i]>0.
    i,j=i[m],j[m]
    ids,r=np.unique(i,return_inverse=True)
    coeff=1./np.maximum(np.linalg.norm(P[i]-P[j],axis=1),.003)
    amount=.55*fall[ids,None]
    coeff/=np.bincount(r,coeff)[r]
    for _ in range(15):
        avg=np.zeros_like(dense[ids])
        np.add.at(avg,r,coeff[:,None]*dense[j])
        dense[ids]+=amount*(avg-dense[ids])
    # Secondary support along the centreline between the thigh sockets.
    tip=np.exp(-((x/2.95)**2+((z+13)/5.3)**2))*ease((18-y)/4)
    transfer=.193*tip*dense[:,1]
    for k in (19,24):
        dense[:,k]+=transfer
        dense[:,1]-=transfer
    # Keep four strongest weights and identical weights on both sides of UV seams.
    top=np.argsort(-dense[ids],axis=1,kind='stable')[:,:4]
    vals=np.take_along_axis(dense[ids],top,axis=1)
    target=fall[ix]>0.
    q=np.searchsorted(ids,ix[target])
    S[target]=top[q]
    W[target]=(vals/vals.sum(1,keepdims=True))[q]


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('source', type=Path)
    cli.add_argument('destination', type=Path)
    args = cli.parse_args()
    read_model(args.source)
    blend_hips()
    bake()
    args.destination.write_bytes(blob)
