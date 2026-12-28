"""The red dragon's skeleton: 39 joints in the normalised space (x = the dragon's left, y up from the ground, z forward;
the model is 1.58 units tall to the wing claws and 2 long). Shared by rig_weights.py (Blender) and build_dragon.py.
Usage: python3 joints.py joints.json [src/game/dragon-rig.json]   (the second file is what dragon-pose.ts reads)"""
import json, sys

# name: (parent, head position). The sculpt's hind legs are not mirror images: each has its own joints.
J = {
    'Hips': (None, (0, .5, 0)), 'Spine': ('Hips', (0, .52, .2)), 'Chest': ('Spine', (0, .58, .4)),
    'Neck': ('Chest', (0, .72, .5)), 'Neck2': ('Neck', (0, .88, .56)), 'Head': ('Neck2', (0, 1.03, .63)), 'Jaw': ('Head', (0, .97, .68)),
    'LArm': ('Chest', (.2, .6, .52)), 'LFore': ('LArm', (.26, .37, .5)), 'LPaw': ('LFore', (.28, .14, .72)),
    'RArm': ('Chest', (-.2, .6, .52)), 'RFore': ('RArm', (-.26, .37, .5)), 'RPaw': ('RFore', (-.28, .14, .72)),
    'LThigh': ('Hips', (.22, .47, .08)), 'LShin': ('LThigh', (.27, .28, .17)), 'LFoot': ('LShin', (.25, .2, -.25)),
    'RThigh': ('Hips', (-.25, .47, .1)), 'RShin': ('RThigh', (-.3, .27, .2)), 'RFoot': ('RShin', (-.3, .24, -.13)),
}
# Where a bone with no child ends.
TAIL = {'Head': (0, 1.02, .95), 'Jaw': (0, .8, .86), 'LPaw': (.28, .03, .86), 'RPaw': (-.28, .03, .86),
        'LFoot': (.36, .03, -.2), 'RFoot': (-.42, .03, -.05)}
WRIST = (.39, 1.41, .6)
FINGER_TIPS = [(.93, 1.22, .38), (.93, .82, .38), (.83, .58, .33), (.53, .62, .3)]
for side, m in (('L', 1), ('R', -1)):
    wrist = (m * WRIST[0], WRIST[1], WRIST[2])
    J[side + 'WingArm'] = ('Chest', (m * .19, .8, .5)); J[side + 'WingFore'] = (side + 'WingArm', (m * .37, .93, .5))
    TAIL[side + 'WingFore'] = wrist
    for i, tip in enumerate(FINGER_TIPS):
        J[f'{side}Finger{i + 1}'] = (side + 'WingFore', wrist); TAIL[f'{side}Finger{i + 1}'] = (m * tip[0], tip[1], tip[2])
# The tail's centre line, traced through the sculpt: it curls round to the dragon's left and rises.
TAIL_LINE = [(0, .5, -.1), (-.057, .462, -.298), (-.223, .454, -.458), (-.318, .452, -.65), (-.355, .546, -.811),
             (-.265, .709, -.93), (-.054, .803, -.929), (.207, .756, -.862), (.37, .43, -.72)]
prev = 'Hips'
for i, at in enumerate(TAIL_LINE[:-1]):
    J[f'Tail{i + 1}'] = (prev, at); prev = f'Tail{i + 1}'
TAIL[prev] = TAIL_LINE[-1]
NAMES = list(J)
# The bone a parent's own line runs on to, where it has several children.
MAIN_CHILD = {'Hips': 'Spine', 'Chest': 'Neck'}

if __name__ == '__main__':
    json.dump({'J': J, 'TAIL': TAIL, 'MAIN_CHILD': MAIN_CHILD}, open(sys.argv[1], 'w'))
    if len(sys.argv) > 2:
        json.dump({'parent': {n: J[n][0] for n in NAMES}, 'head': {n: list(J[n][1]) for n in NAMES}, 'tail': {n: list(v) for n, v in TAIL.items()}},
                  open(sys.argv[2], 'w'), separators=(',', ':'))
