"""Export the V3.1 apparatus and reusable weights as separate web assets."""

import argparse
from collections import defaultdict
from pathlib import Path
import sys

import bpy
from mathutils import Matrix


STATIC_COLLECTIONS = (
    "01_BENCH", "02_FRAME", "03_STRING_HARDWARE", "04_RACK",
    "05_INSTRUMENTS", "06_ATTACHMENTS", "09_PICKUPS", "10_CABLING",
)
MASSES = (100, 200, 300)


def descendant_of(obj, root):
    while obj is not None:
        if obj == root:
            return True
        obj = obj.parent
    return False


def copy_mesh(obj, depsgraph, transform, collection):
    data = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph))
    data.transform(transform @ obj.matrix_world)
    copy = bpy.data.objects.new("Baked_" + obj.name, data)
    collection.objects.link(copy)
    return copy


def batch_geometry(objects, transform, collection, depsgraph, parent=None):
    batches = defaultdict(list)
    for source in objects:
        mesh = copy_mesh(source, depsgraph, transform, collection)
        if source.name in ("SCOPE_KNOB_HORIZONTAL_INDEX", "SCOPE_KNOB_VERTICAL_INDEX"):
            # Keep each pointer attached to its own rotating cap.
            name = source.name
            source.name = "Source_" + name
            mesh.name = name
            mesh.parent = parent
            continue
        key = tuple(slot.material.name if slot.material else "" for slot in mesh.material_slots)
        # Acrylic housings need individual depth sorting.
        if any("acrylic" in name.lower() for name in key):
            key = (source.name.split("_ACRYLIC", 1)[0], *key)
        batches[key].append(mesh)

    for key, meshes in batches.items():
        bpy.ops.object.select_all(action="DESELECT")
        for mesh in meshes:
            mesh.select_set(True)
        first = meshes[0]
        bpy.context.view_layer.objects.active = first
        if len(meshes) > 1:
            bpy.ops.object.join()
        first.name = "Web_" + (key[0] if key else "Geometry")
        first.parent = parent


def add_anchor(name, matrix, collection):
    anchor = bpy.data.objects.new(name, None)
    collection.objects.link(anchor)
    anchor.matrix_basis = matrix
    return anchor


def add_knob_index(anchor, depth, collection):
    data = bpy.data.meshes.new(anchor.name + "_INDEX")
    front = depth + 0.00023
    data.from_pydata([(-0.0005, 0.0032, front), (0.0005, 0.0032, front),
                      (0.0005, 0.0061, front), (-0.0005, 0.0061, front)], [], [(0, 1, 2, 3)])
    data.materials.append(bpy.data.materials["Measurement | legend"])
    index = bpy.data.objects.new(data.name, data)
    collection.objects.link(index)
    index.parent = anchor


def export(path, collection):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in collection.objects:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", use_selection=True,
                              export_yup=True, export_animations=False,
                              export_cameras=False, export_lights=False)


def export_models(directory):
    # The procedural brushed metals have no UV tangent frame in glTF.
    # Export isotropic reflections so WebGL can shade them on every face.
    for material in bpy.data.materials:
        if material.node_tree is not None:
            for node in material.node_tree.nodes:
                if node.type == "BSDF_PRINCIPLED":
                    node.inputs["Anisotropic"].default_value = 0

    acrylic = bpy.data.materials["Measurement | acrylic"]
    shader = next(node for node in acrylic.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    # Keep the pickups see-through without a full-scene refraction pass in WebGL.
    shader.inputs["Transmission Weight"].default_value = 0
    shader.inputs["Alpha"].default_value = 0.24
    shader.inputs["Coat Weight"].default_value = 0
    depsgraph = bpy.context.evaluated_depsgraph_get()
    directory.mkdir(parents=True, exist_ok=True)
    # Snapshot the original objects so their names and transforms survive batching.
    sources = {obj.name: obj for obj in bpy.context.scene.objects}
    hook_meshes = {
        f"STR_{tag}_HOOK_SEAT": [sources[f"HOOK_CRIMP_{tag}"], sources[f"HOOK_WIRE_{tag}"]]
        for tag in ("01", "02", "03")
    }
    isolated = {**hook_meshes, "BENCH_SURFACE": [sources["BENCH_HPL_TOP"]]}
    scope_keys = {f"SCOPE_KEY_{i:02}": f"SCOPE_KEY_LEGEND_{i:02}" for i in range(1, 11)}
    scope_keys["SCOPE_POWER_KEY"] = "SCOPE_POWER_MARK"
    for key, legend in scope_keys.items():
        # Leave 0.23 mm of clearance after quantization. Scene coordinates are meters.
        sources[legend].location.y -= 0.00023
        isolated[key] = [sources[key], sources[legend]]
    for i in range(1, 4):
        key = f"STOPWATCH_KEY_{i:02}"
        isolated[key] = [sources[key]]
    for knob in ("SCOPE_KNOB_HORIZONTAL", "SCOPE_KNOB_VERTICAL", "SCOPE_KNOB_SELECT"):
        grip = sources[knob]
        isolated[knob] = [grip, *grip.children]
    bpy.context.view_layer.update()
    for tag in ("01", "02", "03"):
        cables = [f"CABLE_COAX_CH_{tag}"] + [
            f"CABLE_{device}_{tag}_TAIL_{lead}" for device in ("PU", "PREAMP") for lead in (1, 2)
        ]
        plugs = [f"COAX_{tag}_{side}_PLUG" for side in ("AMP", "SCOPE")] + [
            f"LEAD_{tag}_{device}_{lead}" for device in ("SENSOR", "AMP") for lead in (1, 2)
        ]
        isolated.update({name: [sources[name]] for name in cables})
        for plug in plugs:
            isolated[plug] = [obj for obj in sources.values()
                              if obj.type == "MESH" and descendant_of(obj, sources[plug])]
    separate = {mesh for meshes in isolated.values() for mesh in meshes}
    static = [obj for name in STATIC_COLLECTIONS for obj in bpy.data.collections[name].objects
              if obj.type == "MESH" and obj.name != "OSCILLOSCOPE_DISPLAY_SURFACE" and obj not in separate]
    apparatus = bpy.data.collections.new("Web apparatus")
    bpy.context.scene.collection.children.link(apparatus)
    origin = sources["LAB_ROOT"].matrix_world.inverted()
    anchors = [obj.name for obj in bpy.data.collections["06_ATTACHMENTS"].objects
               if obj.name.startswith(("STR_", "RACK_SLOT_")) and obj.type == "EMPTY"]
    anchors.extend(f"PU_{tag}_POLE_FACE" for tag in ("01", "02", "03"))
    for name in dict.fromkeys(["LAB_ROOT", "OSCILLOSCOPE_DISPLAY", "STOPWATCH_DISPLAY", *anchors, *isolated]):
        source = sources.get(name)
        matrix = source.matrix_world.copy() if source is not None else sources["LAB_ROOT"].matrix_world
        if source is not None:
            source.name = "Source_" + name
        anchor = add_anchor(name, origin @ matrix, apparatus)
        if name in isolated:
            batch_geometry(isolated[name], matrix.inverted(), apparatus, depsgraph, parent=anchor)
        if name == "SCOPE_KNOB_SELECT":
            add_knob_index(anchor, 0.0085, apparatus)
    batch_geometry(static, origin, apparatus, depsgraph)
    export(directory / "lab-apparatus.glb", apparatus)

    weights = bpy.data.collections.new("Web weights")
    bpy.context.scene.collection.children.link(weights)
    for mass in MASSES:
        name = f"WEIGHT_{mass}"
        original = sources[name]
        original.name = "Source_" + name
        root = add_anchor(name, Matrix.Identity(4), weights)
        meshes = [obj for obj in sources.values() if obj.type == "MESH" and descendant_of(obj, original)]
        batch_geometry(meshes, original.matrix_world.inverted(), weights, depsgraph, parent=root)
    export(directory / "lab-weights.glb", weights)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    export_models(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]).output)
