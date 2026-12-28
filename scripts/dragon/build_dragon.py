"""Turn the owner's static red dragon figurine GLB into a skinned GLB with the 39-bone skeleton of joints.py.
Usage: decode the figurine first (bunx @gltf-transform/cli copy src.glb dec.glb && ... dequantize dec.glb raw.glb), then
       python3 joints.py joints.json && blender -b -P rig_weights.py -- raw.glb joints.json weights.npz
       python3 build_dragon.py raw.glb weights.npz out.glb && bunx @gltf-transform/cli meshopt out.glb final.glb"""
import json, os, struct, sys
import numpy as np
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'orc'))
from build_barbarian import load, acc, image_bytes
from joints import J, NAMES

def build(src, weights):
    j, b = load(src); prim = j['meshes'][0]['primitives'][0]
    # The source faces its own +x: turned to face +z like the other characters and stood on y = 0.
    spin = np.array([[0, 0, -1.], [0, 1, 0], [1, 0, 0]])
    pos = acc(j, b, prim['attributes']['POSITION']).astype(float) @ spin.T; pos[:, 1] -= pos[:, 1].min()
    nor = acc(j, b, prim['attributes']['NORMAL']).astype(float) @ spin.T
    uv = acc(j, b, prim['attributes']['TEXCOORD_0']); idx = acc(j, b, prim['indices']).reshape(-1, 3).astype(int)
    w = np.load(weights); far, near = cKDTree(w['P']).query(pos)
    assert far.max() < 1e-4, far.max()
    wts = w['W'][near].astype(float)
    order = np.argsort(-wts, 1)[:, :4]
    top = np.take_along_axis(wts, order, 1); top /= top.sum(1, keepdims=True)
    # image order in the source: colour, occlusion/roughness/metal, normal
    return dict(pos=pos, uv=uv, nor=nor, idx=idx, joints=order, weights=top), [image_bytes(j, b, i) for i in range(3)]

def write(body, images, out):
    chunks, views, accs = [], [], []
    def add(arr, ctype, typ, target=None, minmax=False):
        data = arr.tobytes(); offset = sum(len(c) for c in chunks)
        chunks.append(data + b'\0' * (-len(data) % 4))
        view = {'buffer': 0, 'byteOffset': offset, 'byteLength': len(data)}
        if target: view['target'] = target
        views.append(view)
        a = {'bufferView': len(views) - 1, 'componentType': ctype, 'count': len(arr), 'type': typ}
        if minmax: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        accs.append(a); return len(accs) - 1
    def blob(data):
        offset = sum(len(c) for c in chunks); chunks.append(data + b'\0' * (-len(data) % 4))
        views.append({'buffer': 0, 'byteOffset': offset, 'byteLength': len(data)}); return {'bufferView': len(views) - 1, 'mimeType': 'image/webp'}
    f32 = lambda a: np.ascontiguousarray(a, '<f4')
    attr = {'POSITION': add(f32(body['pos']), 5126, 'VEC3', 34962, True), 'NORMAL': add(f32(body['nor']), 5126, 'VEC3', 34962),
            'TEXCOORD_0': add(f32(body['uv']), 5126, 'VEC2', 34962),
            'JOINTS_0': add(np.ascontiguousarray(body['joints'], '<u2'), 5123, 'VEC4', 34962), 'WEIGHTS_0': add(f32(body['weights']), 5126, 'VEC4', 34962)}
    indices = add(np.ascontiguousarray(body['idx'].ravel(), '<u4'), 5125, 'SCALAR', 34963)
    heads = {n: np.array(J[n][1], float) for n in NAMES}
    ibm = np.tile(np.eye(4, dtype='<f4'), (len(NAMES), 1, 1))
    for i, n in enumerate(NAMES): ibm[i, 3, :3] = -heads[n]
    ibm_acc = add(ibm.reshape(-1, 16), 5126, 'MAT4')
    nodes = [{'name': 'Dragon', 'children': [1, 2]}, {'name': 'DragonBody', 'mesh': 0, 'skin': 0}]
    first = len(nodes)
    for n in NAMES:
        par = J[n][0]; p = heads[n] - (heads[par] if par else 0)
        nodes.append({'name': n, 'translation': [float(v) for v in p]})
    for i, n in enumerate(NAMES):
        par = J[n][0]
        if par: nodes[first + NAMES.index(par)].setdefault('children', []).append(first + i)
    gltf = {'asset': {'version': '2.0', 'generator': 'build_dragon.py'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': nodes,
            'meshes': [{'name': 'DragonBody', 'primitives': [{'attributes': attr, 'indices': indices, 'material': 0}]}],
            'skins': [{'joints': [first + i for i in range(len(NAMES))], 'inverseBindMatrices': ibm_acc, 'skeleton': first}],
            'materials': [{'name': 'Dragon', 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicRoughnessTexture': {'index': 1}},
                           'normalTexture': {'index': 2}}],
            'textures': [{'extensions': {'EXT_texture_webp': {'source': i}}} for i in range(3)],
            'images': [blob(d) for d in images], 'extensionsUsed': ['EXT_texture_webp'], 'extensionsRequired': ['EXT_texture_webp'],
            'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': sum(len(c) for c in chunks)}]}
    js = json.dumps(gltf, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
    binary = b''.join(chunks)
    with open(out, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binary)))
        f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II', len(binary), 0x004E4942)); f.write(binary)

if __name__ == '__main__':
    body, images = build(sys.argv[1], sys.argv[2]); write(body, images, sys.argv[3])
    print('vertices', len(body['pos']), 'triangles', len(body['idx']))
