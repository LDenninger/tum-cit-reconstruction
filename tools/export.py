"""Run inside Blender with the packed scene open. The browser decodes this in viewer.js."""
import base64
import gzip
import struct
from collections import defaultdict
from pathlib import Path

import bpy
import numpy as np

out = Path(__file__).resolve().parents[1] / 'viewer' / 'geometry.js'
groups = defaultdict(list)
graph = bpy.context.evaluated_depsgraph_get()

def field(items, name, dtype, width=1):
    values = np.empty(len(items) * width, dtype)
    items.foreach_get(name, values)
    return values.reshape(-1, width) if width > 1 else values

for obj in bpy.context.scene.objects:
    if obj.type != 'MESH' or obj.hide_render or any(c.hide_render for c in obj.users_collection):
        continue
    group = obj.users_collection[0].name
    if group.startswith(('Garden', 'Site')):
        continue
    # Keep small parts available for close-ups without drawing them on every orbit frame.
    detail = (group.endswith(('Fixtures', 'Joinery', 'Cores', 'Partitions', 'Reading room',
                              'Periodicals', 'Bepflanzung', 'Arbeitsplätze'))
              or obj.name.startswith(('10 cm standing seams', 'Louvres')))
    ev = obj.evaluated_get(graph)
    mesh = ev.data
    world = np.asarray(ev.matrix_world)
    vertices = field(mesh.vertices, 'co', np.float32, 3) @ world[:3,:3].T + world[:3,3]
    triangles = field(mesh.loop_triangles, 'vertices', np.int32, 3)
    slots = field(mesh.loop_triangles, 'material_index', np.int32)
    for slot in np.unique(slots):
        mat = mesh.materials[slot]
        if mat.name == 'Signs':
            continue
        glass = any(n.type == 'BSDF_TRANSPARENT' for n in mat.node_tree.nodes)
        groups[glass | (detail << 1), mat.name].append((vertices, triangles[slots == slot]))

# Each batch uses one material, indexed positions and flat fragment normals.
# Axis-specific fixed point spacing is 4, 4 and 1 mm respectively.
data = bytearray()
for (flags, name), parts in sorted(groups.items()):
    mat = bpy.data.materials[name]
    col = np.clip(np.round(np.array(mat.diffuse_color[:3])**(1/2.2)*255), 0, 255)
    positions, indices, offset = [], [], 0
    for v, f in parts:
        ids, local = np.unique(f.ravel(), return_inverse=True)
        positions.append(v[ids])
        indices.append(local + offset)
        offset += len(ids)
    pos = np.rint(np.concatenate(positions) * [250,250,1000])
    assert np.abs(pos).max() < 32768
    idx = np.concatenate(indices)
    data.extend(struct.pack('<II4B', len(pos), len(idx), *map(int,col), flags))
    # Delta coding in planar order improves compression for repetitive furniture.
    data.extend(np.diff(pos.astype('<i2').T, axis=1, prepend=np.zeros((3,1),'<i2')).astype('<i2').tobytes())
    data.extend(np.diff(idx, prepend=0).astype('<i4').tobytes())
encoded = base64.b64encode(gzip.compress(data, compresslevel=6, mtime=0)).decode()
out.write_text('window.buildingData="' + encoded + '";\n')
print(f'{len(groups)} batches, {len(data):,} bytes decoded, {len(encoded):,} encoded')
