"""Export the packed Blender scene for the browser. Pass -- --bake to also bake lighting on macOS."""
import base64
import gzip
import struct
import subprocess
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

import bpy
import numpy as np

root = Path(__file__).resolve().parents[1]
groups = defaultdict(list)
graph = bpy.context.evaluated_depsgraph_get()
GLASS, DETAIL, PANEL, DISTANT, WOOD, STONE, SLIDE = 1, 2, 4, 8, 16, 32, 64


def field(items, name, dtype, width=1):
    values = np.empty(len(items) * width, dtype)
    items.foreach_get(name, values)
    return values.reshape(-1, width) if width > 1 else values


def panel_proxy(vertices, faces):
    # Each silicon laminate is an eight-vertex solid. Extend its upper face
    # to the module pitch so the light roof cannot flash between subpixel rails.
    ids = np.unique(faces).reshape(-1, 8)
    panel = vertices[ids]
    u = panel[:, 4] - panel[:, 0]
    v = panel[:, 1] - panel[:, 0]
    u[:, 2] = 0
    u *= 1.25 / np.linalg.norm(u, axis=1, keepdims=True)
    v *= 1.738 / np.linalg.norm(v, axis=1, keepdims=True)
    centre = panel.mean(axis=1) - u * (.0035 / 1.25)
    corners = np.array([centre + (i*u + j*v)*.5 for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]])
    quads = corners.transpose(1,0,2).reshape(-1,3)
    triangles = np.arange(len(panel))[:,None]*4 + [0,1,2,0,2,3]
    assert np.all(np.cross(u,v)[:,2] > 0)
    return quads, triangles.reshape(-1,3)


for obj in bpy.context.scene.objects:
    if obj.type != 'MESH' or obj.hide_render or any(c.hide_render for c in obj.users_collection):
        continue
    group = obj.users_collection[0].name
    if group.startswith(('Garden', 'Site')):
        continue
    detail = (group.endswith(('Fixtures', 'Joinery', 'Cores', 'Partitions', 'Reading room',
                              'Periodicals', 'Bepflanzung', 'Arbeitsplätze'))
              or obj.name.startswith(('10 cm standing seams', 'Louvres')))
    ev = obj.evaluated_get(graph)
    mesh = ev.data
    world = np.asarray(ev.matrix_world)
    vertices = field(mesh.vertices, 'co', np.float32, 3) @ world[:3,:3].T + world[:3,3]
    triangles = field(mesh.loop_triangles, 'vertices', np.int32, 3)
    slots = field(mesh.loop_triangles, 'material_index', np.int32)
    array = any(m.name.startswith('PV • Si ') for m in mesh.materials)
    for slot in np.unique(slots):
        mat = mesh.materials[slot]
        if mat.name == 'Signs':
            continue
        flags = DETAIL if detail else 0
        if any(n.type == 'BSDF_TRANSPARENT' for n in mat.node_tree.nodes):
            flags |= GLASS
        if mat.name in ('Beech', 'Oak', 'Maple', 'H • Ahorn', 'H • Buche'):
            flags |= WOOD
        if mat.name in ('Granite', 'Tile'):
            flags |= STONE
        if mat.name == 'Mirror':
            flags |= SLIDE
        faces = triangles[slots == slot]
        if array:
            flags |= PANEL
            if mat.name.startswith('PV • Si '):
                groups[DISTANT, 'PV • Si 2'].append(panel_proxy(vertices, faces))
        groups[flags, mat.name].append((vertices, faces))


def packed(data):
    return base64.b64encode(gzip.compress(data, compresslevel=6, mtime=0)).decode()


# Batches share one material. Delta coding in planar order compresses repetitive furniture.
data = bytearray()
bake = '--bake' in sys.argv
xyz, indices, pigments, start = [], [], [], 0
for (flags, name), parts in sorted(groups.items()):
    mat = bpy.data.materials[name]
    color = np.array(mat.diffuse_color[:3])
    col = np.clip(np.round(color**(1/2.2)*255), 0, 255)
    bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    emission = bsdf.inputs['Emission Strength'].default_value if bsdf.inputs['Emission Color'].default_value[0] else 0
    positions, offsets, offset = [], [], 0
    for v, f in parts:
        ids, local = np.unique(f.ravel(), return_inverse=True)
        positions.append(v[ids])
        offsets.append(local + offset)
        offset += len(ids)
    pos = np.concatenate(positions)
    idx = np.concatenate(offsets)
    if bake and not flags & (GLASS | DISTANT):
        xyz.append(pos)
        indices.append(idx + start)
        pigments.append(np.tile([*color, emission], (len(idx)//3, 1)))
        start += len(pos)
    pos = np.rint(pos * [250,250,1000])
    assert np.abs(pos).max() < 32768
    data.extend(struct.pack('<II8B', len(pos), len(idx), *map(int,col), flags,
                            round(mat.roughness*255), round(mat.metallic*255), min(255,round(emission*32)),0))
    data.extend(np.diff(pos.astype('<i2').T, axis=1, prepend=np.zeros((3,1),'<i2')).astype('<i2').tobytes())
    data.extend(np.diff(idx, prepend=0).astype('<i4').tobytes())
    if flags & DISTANT:
        print('Distant solar modules',len(pos)//4)

encoded = packed(data)
(root/'viewer/geometry.js').write_text('window.buildingData="' + encoded + '";\n')
print(f'{len(groups)} batches, {len(data):,} bytes decoded, {len(encoded):,} encoded')

if bake:
    with tempfile.TemporaryDirectory() as work:
        for name, arrays, dtype in [('vertices',xyz,'<f4'), ('index',indices,'<u4'), ('colors',pigments,'<f4')]:
            np.concatenate(arrays).astype(dtype).tofile(Path(work)/name)
        subprocess.run(['clang++','-std=c++17','-O2','-fobjc-arc','-framework','Foundation',
                        '-framework','Metal',str(root/'tools/bake.mm'),'-o','bake'],cwd=work,check=True)
        subprocess.run(['./bake',str(root/'tools/light.metal')],cwd=work,check=True)
        light = (Path(work)/'light').read_bytes()
        assert len(light) == 224*144*28*4 + 4*512*256*4
        (root/'viewer/light.js').write_text('window.lightData="'+packed(light)+'";\n')
