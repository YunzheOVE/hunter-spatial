"""Export the lightweight campus exteriors from the assembled Blender scene.

Run Blender headless with the campus .blend open, then --python this file.
Pass -- --west-only to replace just the West mesh in the existing map asset.
The browser asset stores centimetre positions, normals and material colors.
"""

import gzip
import json
import struct
import sys
from pathlib import Path

import bpy
OUTPUT = Path(__file__).resolve().parent.parent / "public/data/hunter-exteriors.bin.gz"

# The model textures live in the Blender scene. Use their representative colors
# at map scale, including the glass on the bridges and behind the West pillar.
COLORS = {
    "W_concrete": (191, 184, 172),
    "W_podium_concrete": (154, 151, 146),
    "W_entry_warm_granite": (173, 153, 135),
    "W_gallery_glazing": (109, 146, 158),
    "W_lobby_glass": (80, 109, 115),
    "W_68th_recessed_door_glass": (100, 122, 129),
    "E_granite_aggregate": (176, 169, 157),
    "E_glass": (91, 126, 152),
    "N_limestone": (194, 184, 165),
    "N_limestone_upper": (209, 195, 169),
    "N_glass": (101, 120, 133),
    "TH_limestone": (194, 183, 161),
    "TH_limestone_trim": (211, 201, 181),
    "BTB_buff_brick": (184, 145, 109),
    "BTB_rusticated_stone": (162, 142, 120),
    "BTB_terracotta_trim": (200, 168, 133),
    "BR_glass": (112, 154, 174),
}


def channel(linear):
    srgb = 12.92 * linear if linear <= 0.0031308 else 1.055 * linear ** (1 / 2.4) - 0.055
    return round(max(0, min(1, srgb)) * 255)


def material_color(material):
    shader = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    fallback = tuple(channel(x) for x in shader.inputs["Base Color"].default_value[:3])
    rgb = COLORS.get(material.name, fallback)
    if material.name == "W_station_guard_glass":
        return (*rgb, 3)
    if material.name == "W_podium_concrete":
        return (*rgb, 4)
    if material.name == "W_station_stair_rail":
        return (*rgb, 5)
    glass = int("glass" in material.name or "glazing" in material.name or "storefront" in material.name)
    return (*rgb, 2 if material.name == "N_glass" else glass)


def export_mesh(obj):
    mesh = obj.data
    mesh.calc_loop_triangles()
    colors = [material_color(slot.material) for slot in obj.material_slots]
    vertices = {}
    indices = []
    height_m = 0.0
    # Draw the translucent guard over the already-rendered stairs and plaza.
    triangles = sorted(mesh.loop_triangles, key=lambda tri: colors[tri.material_index][3] == 3)
    for tri in triangles:
        name = obj.material_slots[tri.material_index].name
        if name in {"W_Hunter_violet", "W_plaza_paving", "N_steel_frame"}:
            continue
        local = [mesh.vertices[i].co for i in tri.vertices]
        points = [obj.matrix_world @ point for point in local]
        if name == "W_station_granite" and min(p.z for p in points) < -0.02:
            # The flat basemap has no underground cutout for the retaining walls.
            continue
        normal = tri.normal
        height = max(p.z for p in points) - min(p.z for p in points)
        if name in {"W_roof_louver", "E_mechanical_louver"} and height < 0.25:
            continue
        if name == "E_window_mullion" and points[0].z > 3.5 and (height < 0.1 or tri.area > height * 0.055):
            # The broad glass already hides the sides of most mullions.
            continue
        if obj.name == "NorthBuilding" and name in {"N_granite", "N_69th_entry_metal", "N_69th_entry_aluminum"} and tri.area < 0.018:
            continue
        if name == "N_glass" and (abs(normal.z) > 0.8 or local[0].xy.dot(normal.xy) < -0.4):
            continue
        if obj.name == "ThomasHunterHall" and name in {"TH_glass", "TH_red_frame", "TH_limestone_trim"}:
            # The arched slabs are visible from the exterior face. Keep that
            # profile and the broad trim while omitting hidden backs and slivers.
            if tri.area < 0.007 or (abs(normal.z) < 0.2 and local[0].xy.dot(normal.xy) < -0.45):
                continue
        for point in points:
            height_m = max(height_m, point.z)
            z = point.z
            if name in {"W_station_tread", "W_station_tread_nose"}:
                # Compress the staircase into the slab above the flat basemap so its treads stay visible.
                z = 0.088 + z * 0.022
            position = (round(point.x * 100), round(point.y * 100), round(z * 100))
            direction = tuple(round(x * 127) for x in normal)
            vertex = struct.pack("<3h3b4Bx", *position, *direction, *colors[tri.material_index])
            indices.append(vertices.setdefault(vertex, len(vertices)))
    assert vertices and indices
    print(obj.name, len(vertices), "vertices,", len(indices) // 3, "triangles")
    index_type = "H" if len(vertices) <= 65536 else "I"
    header = struct.pack("<IIf", len(vertices), len(indices), height_m)
    return header + b"".join(vertices) + struct.pack(f"<{len(indices)}{index_type}", *indices)


names = ("WestBuilding", "EastBuilding", "NorthBuilding", "ThomasHunterHall", "BakerTheatre", "Skybridges")
scene_origin = json.loads(Path(bpy.data.filepath).with_name("campus.json").read_text())["origin_lnglat"]
origin = struct.pack("<2d", *scene_origin)
if "--west-only" in sys.argv:
    current = gzip.decompress(OUTPUT.read_bytes())
    if current[:len(origin)] != origin:
        raise ValueError("The West mesh must use the current map asset's campus origin")
    vertex_count, index_count, _ = struct.unpack_from("<IIf", current, len(origin))
    section_end = len(origin) + struct.calcsize("<IIf") + vertex_count * 14 + index_count * (2 if vertex_count <= 65536 else 4)
    asset = origin + export_mesh(bpy.data.objects[names[0]]) + current[section_end:]
else:
    asset = origin + b"".join(export_mesh(bpy.data.objects[name]) for name in names)
compressed = gzip.compress(asset, mtime=0)
assert len(compressed) < 1_500_000, len(compressed)
temp_path = OUTPUT.with_suffix(".tmp")
temp_path.write_bytes(compressed)
temp_path.replace(OUTPUT)
print(f"Wrote {OUTPUT.name} ({len(compressed):,} bytes)")
