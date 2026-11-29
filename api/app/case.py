from math import cos, radians, sin

from .models import Camera, Manifest, Marker, Point, View


def dot(left: Point, right: Point) -> float:
    return sum(a * b for a, b in zip(left, right, strict=True))


def subtract(left: Point, right: Point) -> Point:
    x, y, z = (a - b for a, b in zip(left, right, strict=True))
    return x, y, z


class Case:
    def __init__(self, manifest: Manifest):
        self.manifest = manifest
        rx, ry, rz, cx, cy, cz = manifest.image_orientation_patient
        self.row_direction = (rx, ry, rz)
        self.column_direction = (cx, cy, cz)
        self.normal = (ry * cz - rz * cy, rz * cx - rx * cz, rx * cy - ry * cx)
        self.slices = sorted(manifest.slices, key=lambda item: dot(item.image_position_lps_mm, self.normal))
        self.slice_indices = {item.sop_instance_uid: index for index, item in enumerate(self.slices)}
        self.mesh_ids = tuple(item.id for item in manifest.meshes)

    def initial_view(self) -> View:
        return View(
            case_id=self.manifest.case_id,
            asset_revision=self.manifest.asset_revision,
            sop_instance_uid=self.slices[0].sop_instance_uid,
            ct_voi=self.manifest.window_presets[0].voi,
            marker=None,
            camera=Camera(
                position=(0, 0, 250), target=(0, 0, 0), up=(0, 1, 0),
                fov_deg=45, zoom=1, visible_mesh_ids=self.mesh_ids,
            ),
        )

    def nearest_slice(self, point: Point) -> str:
        image = min(self.slices, key=lambda item: abs(dot(subtract(point, item.image_position_lps_mm), self.normal)))
        return image.sop_instance_uid

    def contains(self, point: Point) -> bool:
        first = self.slices[0].image_position_lps_mm
        last = self.slices[-1].image_position_lps_mm
        row_spacing, column_spacing = self.manifest.pixel_spacing_mm
        relative = subtract(point, first)
        column = dot(relative, self.row_direction) / column_spacing
        row = dot(relative, self.column_direction) / row_spacing
        along_stack = dot(relative, self.normal)
        epsilon = 1e-6
        return (
            -0.5 <= column <= self.manifest.columns - 0.5
            and -0.5 <= row <= self.manifest.rows - 0.5
            and -epsilon <= along_stack <= dot(subtract(last, first), self.normal) + epsilon
        )

    def focus(self, view: View, marker: Marker) -> View:
        x, y, z = subtract(marker.lps_mm, self.manifest.scene_origin_lps_mm)
        target = (x, z, -y)
        dx, dy, dz = subtract(view.camera.position, view.camera.target)
        camera = view.camera.model_copy(update={
            "target": target, "position": (target[0] + dx, target[1] + dy, target[2] + dz),
        })
        return view.model_copy(update={
            "sop_instance_uid": self.nearest_slice(marker.lps_mm), "marker": marker, "camera": camera,
        })

    def step(self, view: View, offset: int) -> View:
        index = self.slice_indices[view.sop_instance_uid]
        destination = min(max(index + offset, 0), len(self.slices) - 1)
        return view.model_copy(update={"sop_instance_uid": self.slices[destination].sop_instance_uid})


def orbit(view: View, degrees: int) -> View:
    x, y, z = subtract(view.camera.position, view.camera.target)
    tx, ty, tz = view.camera.target
    angle = radians(degrees)
    position = (tx + x * cos(angle) + z * sin(angle), ty + y, tz - x * sin(angle) + z * cos(angle))
    return view.model_copy(update={"camera": view.camera.model_copy(update={"position": position})})
