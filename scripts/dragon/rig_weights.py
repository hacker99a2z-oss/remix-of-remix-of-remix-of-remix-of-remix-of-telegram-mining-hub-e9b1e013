"""Blender step: skins the dragon to the skeleton with automatic (bone heat) weights and saves them per welded vertex.
Usage: blender -b -P rig_weights.py -- raw.glb joints.json weights.npz"""
import bpy, json, sys
import numpy as np
from mathutils import Matrix, Vector

src, joints, out = sys.argv[sys.argv.index('--') + 1:][:3]
spec = json.load(open(joints)); J, TAIL, MAIN = spec['J'], spec['TAIL'], spec['MAIN_CHILD']
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
mesh.matrix_world = Matrix.Identity(4)                      # the source faces its own +x: mesh data is then (forward, left, up)
ground = min(v.co.z for v in mesh.data.vertices)
to_blender = lambda p: Vector((p[2], p[0], p[1] + ground))
bpy.context.view_layer.objects.active = mesh; mesh.select_set(True)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=1e-5)
bpy.ops.object.mode_set(mode='OBJECT')
arm = bpy.data.armatures.new('rig'); rig = bpy.data.objects.new('rig', arm); bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT')
children = {}
for name, (parent, _) in J.items():
    if parent: children.setdefault(parent, []).append(name)
for name, (parent, head) in J.items():
    bone = arm.edit_bones.new(name); bone.head = to_blender(head)
    bone.tail = to_blender(TAIL[name] if name in TAIL else J[MAIN.get(name, children[name][0])][1])
for name, (parent, _) in J.items():
    if parent: arm.edit_bones[name].parent = arm.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT'); mesh.select_set(True); rig.select_set(True); bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
names = list(J); group = {g.index: names.index(g.name) for g in mesh.vertex_groups if g.name in names}
W = np.zeros((len(mesh.data.vertices), len(names)), np.float32); P = np.zeros((len(mesh.data.vertices), 3))
for v in mesh.data.vertices:
    P[v.index] = (v.co.y, v.co.z - ground, v.co.x)
    for g in v.groups:
        if g.group in group: W[v.index, group[g.group]] = g.weight
print('vertices', len(P), 'unweighted', int((W.sum(1) < 1e-6).sum()))
np.savez(out, P=P, W=W)
if len(sys.argv[sys.argv.index('--') + 1:]) > 3: bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index('--') + 4])
