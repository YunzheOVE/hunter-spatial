"""Export the lightweight campus exteriors from the assembled Blender scene.

Run Blender headless with the campus .blend open, then --python this file.
Pass -- --west-only to replace just the West mesh in the existing map asset.
The browser asset stores centimetre positions, normals and material colors.
"""

import gzip
import json
import math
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
    "E_glass": (56, 85, 118),
    "W_ribbon_glass": (60, 93, 130),
    "N_limestone": (194, 184, 165),
    "N_limestone_upper": (209, 195, 169),
    "N_glass": (101, 120, 133),
    "TH_limestone": (194, 183, 161),
    "TH_limestone_trim": (211, 201, 181),
    "TH_glass": (62, 76, 80),
    "BTB_buff_brick": (184, 145, 109),
    "BTB_rusticated_stone": (162, 142, 120),
    "BTB_terracotta_trim": (200, 168, 133),
    "BR_glass": (87, 137, 152),
}

# The fourth byte identifies surfaces in exploreBuildings.ts. Never infer
# architectural details from RGB values (several materials share a palette).
SURFACES = {
    "N_glass": 2, "W_station_guard_glass": 3, "W_podium_concrete": 4,
    "W_station_stair_rail": 5,
    **{prefix + "_roof": 6 for prefix in ("W", "E", "N", "TH", "BTB")},
    "N_limestone": 7, "N_limestone_upper": 7, "TH_limestone": 7,
    "BTB_buff_brick": 8, "W_ribbon_glass": 9, "E_glass": 10,
    "BR_glass": 12, "TH_glass": 13,
    "W_concrete": 14, "E_granite_aggregate": 14,
}


def channel(linear):
    srgb = 12.92 * linear if linear <= 0.0031308 else 1.055 * linear ** (1 / 2.4) - 0.055
    return round(max(0, min(1, srgb)) * 255)


def material_color(material):
    shader = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    fallback = tuple(channel(x) for x in shader.inputs["Base Color"].default_value[:3])
    rgb = COLORS.get(material.name, fallback)
    glass = int("glass" in material.name or "glazing" in material.name or "storefront" in material.name)
    return (*rgb, SURFACES.get(material.name, glass))


def roof_details(building, vertices, indices):
    """Map-only roof relief. Approximate the aerial reference within the existing roof heights.

    Coordinates are metres along 68th St and Lexington, relative to the map mesh origin.
    Keep these low and inside the surveyed setbacks, including North's open courtyard.
    """
    angle = math.radians(30.3 if building == "WestBuilding" else 29)
    c, s = math.cos(angle), math.sin(angle)
    metal = (156, 163, 164, 0)
    coping = (202, 203, 197, 0)
    grille = (78, 90, 97, 11)

    def box(x, y, z, width, depth, height, material):
        corners = []
        for dz in (0, height):
            for dx, dy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                u, v = x + dx * width / 2, y + dy * depth / 2
                corners.append(tuple(round(m * 100) for m in (c*u + s*v, c*v - s*u, z + dz)))
        for face, normal in (
            ((4, 5, 6, 7), (0, 0, 1)), ((0, 1, 5, 4), (-s, -c, 0)),
            ((1, 2, 6, 5), (c, -s, 0)), ((2, 3, 7, 6), (s, c, 0)), ((3, 0, 4, 7), (-c, s, 0)),
        ):
            direction = [round(v * 127) for v in normal]
            ids = []
            for i in face:
                vertex = struct.pack("<3h3b4Bx", *corners[i], *direction, *material)
                ids.append(vertices.setdefault(vertex, len(vertices)))
            indices.extend(ids[i] for i in (0, 1, 2, 0, 2, 3))

    def bank(x, y, z, count, height=1.18):
        box(x, y, z, count * 2.5 + 0.5, 3.8, 0.18, grille)
        for i in range(count):
            u = x + (i - (count - 1) / 2) * 2.5
            box(u, y, z + 0.18, 2.35, 3.36, height - 0.28, metal)
            box(u, y, z + height - 0.1, 2.06, 2.95, 0.1, grille)

    if building == "NorthBuilding":
        # Raised service enclosures on the rear bar and vents on the wing terraces.
        for x, y, w, d in [(-79, 63, 20, 7), (-54, 62, 8, 10), (-100, 43, 6, 12)]:
            box(x, y, 71.06, w, d, 1.0, metal)
            box(x, y, 72.06, w + 0.34, d + 0.34, 0.18, coping)
        bank(-77, 56, 71.06, 4)
        bank(-97, 62, 71.06, 2)
        bank(-56, 45, 71.06, 2)
        bank(-33, 49, 66.4, 3, 1.65)
        bank(-53, 22, 52.43, 4, 1.65)
        bank(-103, 22.5, 52.43, 4, 1.65)
    elif building == "WestBuilding":
        # The West tower has a low raised coping, unlike East's full parapet.
        for side in (-1, 1):
            box(-13.93, -45.74 + side * 13.87, 70.15, 36.55, 0.36, 0.53, coping)
            box(-13.93 + side * 18.1, -45.74, 70.15, 0.35, 27.4, 0.53, coping)
        bank(-22, -44, 70.15, 2)
        box(-12, -47.7, 70.15, 9.6, 1.2, 0.56, metal)
    elif building == "EastBuilding":
        bank(54.5, -9, 71.49, 2)
        bank(72, -19, 28, 3, 1.55)
        box(81, -18, 28, 9.2, 5.4, 2.1, metal)
        box(81, -18, 30.1, 9.5, 5.7, 0.15, coping)
    elif building == "ThomasHunterHall":
        box(-8, 49, 31.33, 6, 11, 1.45, metal)
        box(-8, 49, 32.78, 6.4, 11.4, 0.16, coping)
        bank(-8, 59, 31.33, 2)


def export_mesh(obj):
    mesh = obj.data
    mesh.calc_loop_triangles()
    colors = [material_color(slot.material) for slot in obj.material_slots]
    vertices = {}
    indices = []
    height_m = 0.0
    # Draw translucent glazing over the already-rendered frames, stairs and plaza.
    triangles = sorted(mesh.loop_triangles, key=lambda tri: colors[tri.material_index][3] in (3, 12))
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
        # Both orientations of the broad panes matter on a concave footprint.
        # Drop only thin edges, not courtyard faces pointing towards the origin.
        if name == "N_glass" and (abs(normal.z) > 0.8 or tri.area < 0.15):
            continue
        if obj.name == "ThomasHunterHall" and name in {"TH_glass", "TH_red_frame", "TH_limestone_trim"}:
            # The arched slabs are visible from the exterior face. Keep that
            # profile and the broad trim while omitting hidden backs and slivers.
            if tri.area < 0.007 or (abs(normal.z) < 0.2 and local[0].xy.dot(normal.xy) < -0.45):
                continue
        material = colors[tri.material_index]
        if name in {"W_dark_glass", "E_mechanical_recess"} and 65 < min(p.z for p in points) < 72 and abs(normal.z) < 0.2:
            material = (*material[:3], 11)
        if name == "N_glass":
            along = [p.y * normal.x - p.x * normal.y for p in points]
        for i, point in enumerate(points):
            height_m = max(height_m, point.z)
            z = point.z
            if name in {"W_station_tread", "W_station_tread_nose"}:
                # Compress the staircase into the slab above the flat basemap so its treads stay visible.
                z = 0.088 + z * 0.022
            position = (round(point.x * 100), round(point.y * 100), round(z * 100))
            direction = tuple(round(x * 127) for x in normal)
            # Use the padding byte for North's horizontal pane coordinate so
            # its steel divisions follow each bay, even on short return walls.
            u = round(255 * (along[i] - min(along)) / (max(along) - min(along))) if name == "N_glass" else 0
            vertex = struct.pack("<3h3b5B", *position, *direction, *material, u)
            indices.append(vertices.setdefault(vertex, len(vertices)))
    roof_details(obj.name, vertices, indices)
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
