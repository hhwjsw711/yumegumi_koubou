import json
import uuid
import datetime
import yaml
import logging
import time
import math
from pathlib import Path
import re
from urllib.parse import urlparse
from utils import get_firestore_db, upload_to_gcs, BUCKET_NAME
from google.cloud import storage
import requests
from google.genai import types

from .adk_agents import (
    assemblyAgent,
    assemblyRepairAgent,
    build_instance_part_id_map,
    rootAgent,
    map_assembly_steps_to_schema,
    normalize_assembly_manual_steps,
    validate_assembly_manual_steps,
)

logger = logging.getLogger(__name__)

CONFIG_PATH = Path(__file__).parent.parent / "config" / "agent.yaml"
with open(CONFIG_PATH, "r", encoding="utf-8") as f:
    config = yaml.safe_load(f)

def load_text(filepath: Path) -> str:
    if filepath.exists():
        with open(filepath, "r", encoding="utf-8") as f:
            return f.read()
    return ""

def load_prompts_context() -> dict:
    base_dir = Path(__file__).parent.parent / "config" / "prompts" / "adk"
    prompts = {
        "assembly_writer_base": load_text(base_dir / "design_team" / "parts" / "base.txt"),
        "parts_detection_runtime": load_text(base_dir / "design_team" / "model_rev" / "runtime.txt"),
        "repair_prompt_text": load_text(base_dir / "design_team" / "model_fix" / "base.txt") + "\n\n" + load_text(base_dir / "design_team" / "model_fix" / "runtime.txt"),
        "geometry_repair_runtime": load_text(base_dir / "design_team" / "model_fix" / "geometry.txt"),
        "parts_making_base": load_text(base_dir / "builder" / "parts-making.txt"),
        "assembly_base": load_text(base_dir / "builder" / "base.txt"),
        "assembly_runtime": load_text(base_dir / "builder" / "runtime.txt"),
        "image_judgement": load_text(base_dir / "image" / "judgement.txt"),
        "image_generation": load_text(base_dir / "image" / "image.txt")
    }
    return prompts


def infer_user_context_from_text(text: str) -> dict:
    source = str(text or "").lower()
    tool_patterns = {
        "drill": r"drill|電動ドリル|ドリル|インパクト|電動工具",
        "driver": r"driver|screwdriver|ドライバー|ねじ回し|ネジ回し",
        "saw": r"saw|のこぎり|ノコギリ|鋸|丸ノコ|丸のこ|ジグソー",
        "clamp": r"clamp|クランプ|万力|バイス",
        "router": r"router|ルーター|トリマー",
        "chisel": r"chisel|のみ|ノミ",
        "pocket_hole_jig": r"pocket|ポケットホール|斜め穴治具",
    }
    available_tools = [
        tool for tool, pattern in tool_patterns.items() if re.search(pattern, source)
    ]
    if re.search(r"工具なし|道具なし|工具がない|道具がない|ドライバーだけ|driver only|screwdriver only", source):
        available_tools = ["driver"] if re.search(r"ドライバー|driver|screwdriver", source) else []
    if not available_tools:
        available_tools = ["drill", "driver", "saw", "clamp"]

    if re.search(r"屋外|外で|庭|ベランダ|バルコニー|ウッドデッキ|outdoor|outside", source):
        environment = "outdoor"
    elif re.search(r"湿気|水回り|洗面|脱衣|浴室|風呂|キッチン|台所|indoor_humid|humid", source):
        environment = "indoor_humid"
    elif re.search(r"屋内|室内|リビング|寝室|書斎|部屋|店舗内|indoor|indoor_dry", source):
        environment = "indoor_dry"
    else:
        environment = "indoor_dry"

    return {
        "available_tools": available_tools,
        "environment": environment,
    }

def read_vector_like(value, fallback=None) -> list[float]:
    fallback = fallback if fallback is not None else [0.0, 0.0, 0.0]
    if not isinstance(value, (list, tuple)) or len(value) < 3:
        return list(fallback)
    result = []
    for item in value[:3]:
        try:
            result.append(float(item))
        except (TypeError, ValueError):
            return list(fallback)
    return result


def read_face_indexes(face) -> list[int]:
    source = face.get("vertices", []) if isinstance(face, dict) else face
    if not isinstance(source, (list, tuple)):
        return []
    indexes = []
    for item in source:
        try:
            indexes.append(int(item))
        except (TypeError, ValueError):
            continue
    return indexes


def transform_point(point: list[float], center: list[float], rotation: list[float]) -> list[float]:
    x, y, z = point
    rx, ry, rz = rotation
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)

    y, z = y * cx - z * sx, y * sx + z * cx
    x, z = x * cy + z * sy, -x * sy + z * cy
    x, y = x * cz - y * sz, x * sz + y * cz
    return [x + center[0], y + center[1], z + center[2]]


def read_rotation(part: dict) -> list[float]:
    return [math.radians(value) for value in read_vector_like(part.get("rotation"), [0.0, 0.0, 0.0])]


def box_mesh(center: list[float], size: list[float], rotation: list[float] | None = None) -> dict:
    sx, sy, sz = [max(abs(float(value)), 0.001) for value in size]
    local = [
        [-sx / 2, -sy / 2, -sz / 2],
        [sx / 2, -sy / 2, -sz / 2],
        [sx / 2, sy / 2, -sz / 2],
        [-sx / 2, sy / 2, -sz / 2],
        [-sx / 2, -sy / 2, sz / 2],
        [sx / 2, -sy / 2, sz / 2],
        [sx / 2, sy / 2, sz / 2],
        [-sx / 2, sy / 2, sz / 2],
    ]
    rotation = rotation or [0.0, 0.0, 0.0]
    return {
        "vertices": [transform_point(point, center, rotation) for point in local],
        "faces": [
            [0, 3, 2, 1],
            [4, 5, 6, 7],
            [0, 1, 5, 4],
            [2, 3, 7, 6],
            [0, 4, 7, 3],
            [1, 2, 6, 5],
        ],
    }


def combine_meshes(meshes: list[dict]) -> dict:
    vertices = []
    faces = []
    for mesh in meshes:
        offset = len(vertices)
        vertices.extend(mesh.get("vertices", []))
        faces.extend([[index + offset for index in face] for face in mesh.get("faces", [])])
    return {"vertices": vertices, "faces": faces}


def cylinder_local_point(axis: str, offset: float, angle: float, radius: float) -> list[float]:
    a = math.cos(angle) * radius
    b = math.sin(angle) * radius
    if axis == "x":
        return [offset, a, b]
    if axis == "y":
        return [a, offset, b]
    return [a, b, offset]


def resolve_cylinder_axis(part: dict, size: list[float]) -> str:
    axis = str(part.get("axis") or "").lower()
    if axis in {"x", "y", "z"}:
        return axis
    return ["x", "y", "z"][size.index(max(size))]


def cylinder_mesh(part: dict, pipe: bool = False) -> dict:
    center = read_vector_like(part.get("center") or part.get("position"))
    size = [max(abs(value), 0.001) for value in read_vector_like(part.get("size"), [1.0, 1.0, 1.0])]
    axis = resolve_cylinder_axis(part, size)
    axis_index = {"x": 0, "y": 1, "z": 2}[axis]
    height = size[axis_index]
    radius = max(min(size[(axis_index + 1) % 3], size[(axis_index + 2) % 3]) / 2, 0.001)
    inner_radius = max(0.001, min(radius * 0.95, abs(float(part.get("inner_radius") or part.get("innerRadius") or radius * 0.65))))
    rotation = read_rotation(part)
    segments = max(12, min(48, int(part.get("segments") or 24)))
    vertices = []
    rings = [-height / 2, height / 2]
    radii = [radius]
    if pipe:
        radii.append(inner_radius)
    for ring_radius in radii:
        for offset in rings:
            for index in range(segments):
                angle = (index / segments) * math.pi * 2
                vertices.append(transform_point(cylinder_local_point(axis, offset, angle, ring_radius), center, rotation))

    faces = []
    if not pipe:
        faces.append(list(reversed(range(segments))))
        faces.append([segments + index for index in range(segments)])
        for index in range(segments):
            nxt = (index + 1) % segments
            faces.append([index, nxt, segments + nxt, segments + index])
        return {"vertices": vertices, "faces": faces}

    outer_a, outer_b, inner_a, inner_b = 0, segments, segments * 2, segments * 3
    for index in range(segments):
        nxt = (index + 1) % segments
        faces.append([outer_a + index, outer_a + nxt, outer_b + nxt, outer_b + index])
        faces.append([inner_a + nxt, inner_a + index, inner_b + index, inner_b + nxt])
        faces.append([outer_a + index, inner_a + index, inner_a + nxt, outer_a + nxt])
        faces.append([outer_b + nxt, inner_b + nxt, inner_b + index, outer_b + index])
    return {"vertices": vertices, "faces": faces}


def truncated_cone_mesh(part: dict, force_cone: bool = False) -> dict:
    center = read_vector_like(part.get("center") or part.get("position"))
    size = [max(abs(value), 0.001) for value in read_vector_like(part.get("size"), [1.0, 1.0, 1.0])]
    axis = resolve_cylinder_axis(part, size)
    axis_index = {"x": 0, "y": 1, "z": 2}[axis]
    height = size[axis_index]
    radius = max(min(size[(axis_index + 1) % 3], size[(axis_index + 2) % 3]) / 2, 0.001)
    top_radius = 0.001 if force_cone else max(0.001, abs(float(part.get("top_radius") or part.get("topRadius") or radius * 0.6)))
    bottom_radius = max(0.001, abs(float(part.get("bottom_radius") or part.get("bottomRadius") or radius)))
    rotation = read_rotation(part)
    segments = max(12, min(48, int(part.get("segments") or 24)))
    vertices = []
    for offset, ring_radius in [(-height / 2, bottom_radius), (height / 2, top_radius)]:
        for index in range(segments):
            angle = (index / segments) * math.pi * 2
            vertices.append(transform_point(cylinder_local_point(axis, offset, angle, ring_radius), center, rotation))
    faces = [
        list(reversed(range(segments))),
        [segments + index for index in range(segments)],
    ]
    for index in range(segments):
        nxt = (index + 1) % segments
        faces.append([index, nxt, segments + nxt, segments + index])
    return {"vertices": vertices, "faces": faces}


def triangular_prism_mesh(part: dict) -> dict:
    center = read_vector_like(part.get("center") or part.get("position"))
    sx, sy, sz = [max(abs(value), 0.001) for value in read_vector_like(part.get("size"), [1.0, 1.0, 1.0])]
    rotation = read_rotation(part)
    local = [
        [-sx / 2, -sy / 2, -sz / 2],
        [sx / 2, -sy / 2, -sz / 2],
        [-sx / 2, -sy / 2, sz / 2],
        [-sx / 2, sy / 2, -sz / 2],
        [sx / 2, sy / 2, -sz / 2],
        [-sx / 2, sy / 2, sz / 2],
    ]
    return {
        "vertices": [transform_point(point, center, rotation) for point in local],
        "faces": [[0, 1, 2], [3, 5, 4], [0, 3, 4, 1], [0, 2, 5, 3], [1, 4, 5, 2]],
    }


def bracket_mesh(part: dict, kind: str) -> dict:
    center = read_vector_like(part.get("center") or part.get("position"))
    sx, sy, sz = [max(abs(value), 0.001) for value in read_vector_like(part.get("size"), [1.0, 1.0, 1.0])]
    rotation = read_rotation(part)
    axis = str(part.get("axis") or "z").lower()
    thickness = min(
        max(abs(float(part.get("thickness") or min(sx, sy, sz) * 0.08)), 0.001),
        min(sx, sy, sz) * 0.8,
    )
    if axis == "x":
        boxes = (
            [[0, -sy / 2 + thickness / 2, 0], [sx, thickness, sz]],
            [[0, 0, -sz / 2 + thickness / 2], [sx, sy, thickness]],
        )
        if kind == "u":
            boxes += ([[0, 0, sz / 2 - thickness / 2], [sx, sy, thickness]],)
    elif axis == "y":
        boxes = (
            [[-sx / 2 + thickness / 2, 0, 0], [thickness, sy, sz]],
            [[0, 0, -sz / 2 + thickness / 2], [sx, sy, thickness]],
        )
        if kind == "u":
            boxes += ([[sx / 2 - thickness / 2, 0, 0], [thickness, sy, sz]],)
    else:
        boxes = (
            [[-sx / 2 + thickness / 2, 0, 0], [thickness, sy, sz]],
            [[0, -sy / 2 + thickness / 2, 0], [sx, thickness, sz]],
        )
        if kind == "u":
            boxes += ([[sx / 2 - thickness / 2, 0, 0], [thickness, sy, sz]],)
    return combine_meshes([
        box_mesh(transform_point(local_center, center, rotation), local_size, rotation)
        for local_center, local_size in boxes
    ])


def part_to_mesh(part: dict) -> dict:
    if isinstance(part.get("vertices"), list) and isinstance(part.get("faces"), list):
        vertices = [
            read_vector_like(vertex if isinstance(vertex, (list, tuple)) else [vertex.get("x"), vertex.get("y"), vertex.get("z")])
            for vertex in part.get("vertices", [])
        ]
        faces = [
            read_face_indexes(face)
            for face in part.get("faces", [])
        ]
        return {"vertices": vertices, "faces": faces}

    primitive = str(part.get("primitive") or part.get("type") or "box").lower()
    if primitive in {"box", "board", "slanted_box", "beveled_box", "rounded_box"}:
        return box_mesh(
            read_vector_like(part.get("center") or part.get("position")),
            read_vector_like(part.get("size"), [1.0, 1.0, 1.0]),
            read_rotation(part),
        )
    if primitive in {"triangular_prism", "wedge"}:
        return triangular_prism_mesh(part)
    if primitive == "cylinder":
        return cylinder_mesh(part)
    if primitive in {"pipe", "tube"}:
        return cylinder_mesh(part, pipe=True)
    if primitive in {"cone", "truncated_cone", "frustum"}:
        return truncated_cone_mesh(part, force_cone=primitive == "cone")
    if primitive == "l_bracket":
        return bracket_mesh(part, "l")
    if primitive == "u_bracket":
        return bracket_mesh(part, "u")
    return box_mesh(
        read_vector_like(part.get("center") or part.get("position")),
        read_vector_like(part.get("size"), [1.0, 1.0, 1.0]),
        read_rotation(part),
    )


def mesh_bounds(mesh: dict) -> dict | None:
    vertices = mesh.get("vertices", [])
    if not vertices:
        return None
    xs, ys, zs = [], [], []
    for vertex in vertices:
        x, y, z = read_vector_like(vertex)
        xs.append(x)
        ys.append(y)
        zs.append(z)
    return {
        "min": [min(xs), min(ys), min(zs)],
        "max": [max(xs), max(ys), max(zs)],
        "size": [max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)],
    }


def bounds_overlap(a: dict, b: dict) -> list[float]:
    overlap = []
    for axis in range(3):
        value = min(a["max"][axis], b["max"][axis]) - max(a["min"][axis], b["min"][axis])
        overlap.append(max(0.0, value))
    return overlap


def validate_parts3d_geometry(parts3d: list[dict]) -> list[dict]:
    errors = []
    records = []
    names = set()
    for index, part in enumerate(parts3d if isinstance(parts3d, list) else []):
        name = str(part.get("name") or part.get("instance_id") or f"part_{index + 1}")
        if name in names:
            errors.append({"code": "duplicate_part_name", "index": index, "name": name})
        names.add(name)
        center = read_vector_like(part.get("center") or part.get("position"), [])
        size = read_vector_like(part.get("size"), [])
        if len(center) != 3:
            errors.append({"code": "invalid_center", "index": index, "name": name})
        if len(size) != 3 or any(value <= 0 for value in size):
            errors.append({"code": "invalid_size", "index": index, "name": name, "size": part.get("size")})
        mesh = part_to_mesh(part)
        bounds = mesh_bounds(mesh)
        if not bounds:
            errors.append({"code": "empty_mesh", "index": index, "name": name, "primitive": part.get("primitive")})
            continue
        records.append({"index": index, "name": name, "part": part, "bounds": bounds})

    for left_idx, left in enumerate(records):
        left_relations = set(left["part"].get("contacts") or [])
        left_relations.update(
            str(item.get("target"))
            for item in left["part"].get("fit", [])
            if isinstance(item, dict) and item.get("target")
        )
        for right in records[left_idx + 1:]:
            overlap = bounds_overlap(left["bounds"], right["bounds"])
            if not all(value > 0 for value in overlap):
                continue
            min_overlap = min(overlap)
            if min_overlap <= 0.5:
                continue
            if right["name"] in left_relations:
                continue
            errors.append({
                "code": "undeclared_aabb_overlap",
                "parts": [left["name"], right["name"]],
                "overlap": [round(value, 3) for value in overlap],
            })
    return errors

def download_image_from_url(url: str) -> tuple[bytes, str] | None:
    try:
        storage_client = storage.Client()
        bucket_name = None
        blob_path = None

        if url.startswith("gs://"):
            parts = url[5:].split("/", 1)
            bucket_name = parts[0]
            blob_path = parts[1]
        elif url.startswith("https://storage.googleapis.com/"):
            parts = url[31:].split("/", 1)
            bucket_name = parts[0]
            blob_path = parts[1]
        elif url.startswith("http://") or url.startswith("https://"):
            parsed_url = urlparse(url)
            match = re.match(
                r"^/api/v1/sessions/([^/]+)/files/(.+)$", parsed_url.path
            )
            if match:
                bucket_name = BUCKET_NAME
                blob_path = f"{match.group(1)}/{match.group(2)}"

        if bucket_name and blob_path:
            bucket = storage_client.bucket(bucket_name)
            blob = bucket.blob(blob_path)
            if blob.exists():
                content = blob.download_as_bytes()
                mime_type = "image/png" if blob_path.lower().endswith(".png") else "image/jpeg"
                return content, mime_type

        if url.startswith("http"):
            resp = requests.get(url, timeout=5)
            if resp.status_code == 200:
                return resp.content, resp.headers.get("Content-Type", "image/jpeg")
    except Exception as e:
        logger.error(f"Failed to download image from {url}: {e}")
    return None


def classify_reference_image(url: str) -> str:
    lowered = url.lower()
    if "_four_view." in lowered or "four_view" in lowered:
        return "obj_reference_four_view"
    if "_concept." in lowered or "concept" in lowered:
        return "concept_image"
    return "source_or_uploaded_image"


def select_reference_images_for_obj_generation(image_urls: list[str]) -> list[dict]:
    records = []
    seen = set()
    for url in image_urls:
        if not url or url in seen:
            continue
        seen.add(url)
        records.append({"url": url, "kind": classify_reference_image(url)})

    def latest(kind: str) -> dict | None:
        return next((r for r in reversed(records) if r["kind"] == kind), None)

    selected = []
    # The four-view image is the source of truth for OBJ reconstruction.
    for kind in [
        "obj_reference_four_view",
        "source_or_uploaded_image",
        "concept_image",
    ]:
        record = latest(kind)
        if record and record["url"] not in {r["url"] for r in selected}:
            selected.append(record)

    return selected[:3]


def is_model_display_record(record: dict) -> bool:
    display_layer = record.get("display_layer") or "model"
    part_usage = record.get("part_usage") or "structural_part"
    return display_layer == "model" and part_usage not in {
        "fastener_only",
        "joint_overlay_only",
    }


def parts3d_to_obj(parts3d: list[dict]) -> str:
    lines = [
        "# OBJ generated from primitives",
        "# coordinate_system: left-handed-y-up",
        "# axes: +X=right, +Y=up, +Z=front",
    ]
    vertex_offset = 1
    for part in parts3d:
        part_id = part.get("part_id", 1)
        inst_id = part.get("instance_id") or part.get("name", "part")
        name = f"part_{part_id}_{inst_id}".replace(" ", "_")

        mesh = part_to_mesh(part)
        vertices = mesh.get("vertices", [])
        faces = mesh.get("faces", [])
        if not vertices or not faces:
            continue

        lines.append(f"o {name}")
        for vertex in vertices:
            vx, vy, vz = read_vector_like(vertex)
            # Export as left-handed Y-up OBJ: draft z is exported as OBJ y.
            x_m, y_m, z_m = vx / 1000.0, vz / 1000.0, vy / 1000.0
            lines.append(f"v {x_m:.4f} {y_m:.4f} {z_m:.4f}")
        for face in faces:
            indexes = read_face_indexes(face)
            if len(indexes) >= 3:
                # Y/Z swapping mirrors the mesh, so reverse winding.
                lines.append(
                    f"f {' '.join(str(index + vertex_offset) for index in reversed(indexes))}"
                )

        vertex_offset += len(vertices)
        
    return "\n".join(lines)


def extract_manual_steps(manual_data) -> list:
    if isinstance(manual_data, list):
        return manual_data
    if isinstance(manual_data, dict):
        steps = manual_data.get("steps", [])
        return steps if isinstance(steps, list) else []
    return []


def validate_and_repair_assembly_manual(
    context: dict, draft: dict, max_repair_attempts: int = 3
) -> tuple[list[dict], list[dict]]:
    final_context = assemblyAgent.run(context)
    manual_steps = extract_manual_steps(final_context.get("assemblyManual"))

    normalized_steps = normalize_assembly_manual_steps(
        manual_steps, draft, append_missing=False
    )
    validation_errors = validate_assembly_manual_steps(normalized_steps, draft)

    for attempt in range(max_repair_attempts):
        if not validation_errors:
            break

        logger.warning(
            "Assembly manual validation failed before repair attempt %d: %s",
            attempt + 1,
            validation_errors[:8],
        )
        repair_context = {
            **context,
            "normalizedAssemblyManual": normalized_steps,
            "assemblyValidationErrors": validation_errors,
        }
        repaired_context = assemblyRepairAgent.run(repair_context)
        repaired_steps = extract_manual_steps(
            repaired_context.get("assemblyManualRepair")
        )
        normalized_steps = normalize_assembly_manual_steps(
            repaired_steps, draft, append_missing=False
        )
        validation_errors = validate_assembly_manual_steps(normalized_steps, draft)
        logger.info(
            "Assembly manual validation after repair attempt %d: %d errors",
            attempt + 1,
            len(validation_errors),
        )

    if validation_errors:
        logger.warning(
            "Assembly manual validation still has %d errors after %d repair attempts; "
            "appending missing parts and continuing to save: %s",
            len(validation_errors),
            max_repair_attempts,
            validation_errors[:8],
        )
        normalized_steps = normalize_assembly_manual_steps(
            normalized_steps, draft, append_missing=True
        )
        remaining_errors = validate_assembly_manual_steps(normalized_steps, draft)
        if remaining_errors:
            logger.warning(
                "Assembly manual will be saved with %d remaining validation warnings: %s",
                len(remaining_errors),
                remaining_errors[:8],
            )
        validation_errors = []

    return normalized_steps, validation_errors


def run_3d_generation_workflow(
    session_id: str, requirements: str, metrics_tracker=None
) -> str:
    db = get_firestore_db()

    image_parts = []
    chat_history_text = ""
    reference_image_context = ""
    try:
        past_msgs_ref = (
            db.collection("CHAT_MESSAGES").where("session_id", "==", session_id).get()
        )
        past_msgs = sorted(
            past_msgs_ref, key=lambda x: x.to_dict().get("timestamp", "")
        )
        past_urls = []
        chat_history_lines = []
        for msg in past_msgs:
            d = msg.to_dict()
            role = "ユーザー" if d.get("role") == "user" else "アシスタント"
            content = d.get("content", "")
            chat_history_lines.append(f"{role}: {content}")
            past_urls.extend(d.get("image_urls", []) or [])
            if d.get("role") == "model":
                urls = re.findall(
                    r"https://storage\.googleapis\.com/[^\s\)\]]+", content
                )
                past_urls.extend(urls)
        chat_history_text = "\n".join(chat_history_lines)

        session_doc = db.collection("SESSIONS").document(session_id).get()
        if session_doc.exists:
            session_data = session_doc.to_dict()
            image_urls = session_data.get("image_urls", [])
            for u in image_urls:
                past_urls.append(u.replace("gs://", "https://storage.googleapis.com/"))

        selected_reference_images = select_reference_images_for_obj_generation(past_urls)
        reference_image_context = "\n".join(
            f"- {item['kind']}: {item['url']}" for item in selected_reference_images
        )
        for item in selected_reference_images:
            u = item["url"]
            img_data = download_image_from_url(u)
            if img_data:
                content, mime_type = img_data
                image_parts.append(
                    types.Part.from_bytes(data=content, mime_type=mime_type)
                )
    except Exception as e:
        logger.error(f"Failed to fetch images for 3D generation: {e}")
        reference_image_context = ""

    inferred_user_context = infer_user_context_from_text(
        "\n".join([chat_history_text, requirements])
    )

    # Build context for the orchestrator
    context = {
        "chat_history_text": chat_history_text,
        "requirements": requirements,
        "user_context": inferred_user_context,
        "reference_image_context": reference_image_context,
        "image_parts": image_parts,
        "prompts": load_prompts_context()
    }

    start_time = time.perf_counter()
    
    # Run the entire pipeline through the ADK Root Agent
    logger.info("Starting ADK Orchestrator Pipeline")
    final_context = rootAgent.run(context)
    logger.info("Finished ADK Orchestrator Pipeline")
    
    draft = final_context.get("assemblyDraft")
    geo_result = final_context.get("geometryResult", {})
    duration = time.perf_counter() - start_time
    if not draft:
        return "3Dモデルの生成に失敗しました。"

    if not isinstance(draft.get("user_context"), dict):
        draft["user_context"] = inferred_user_context

    version_number = int(datetime.datetime.now().timestamp())
    draft_json_str = json.dumps(draft, ensure_ascii=False)
    upload_to_gcs(
        session_id,
        f"{version_number}/assembly_draft.json",
        draft_json_str.encode("utf-8"),
        "application/json",
    )

    db = get_firestore_db()
    model_id = str(uuid.uuid4())
    model_ref = db.collection("FURNITURE_MODELS").document(model_id)
    model_ref.set(
        {
            "session_id": session_id,
            "version_number": version_number,
            "has_obj": False,
            "has_parts_list": True,
            "has_assembly_steps": False,
            "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        }
    )
    
    # Convert to API spec format for parts_list.
    # Purchase/BOM rows are grouped by part definition, while instances retain
    # location-specific IDs for assembly step display control.
    standard_parts = []
    definitions = draft.get("part_definitions", [])
    instances = draft.get("part_instances", [])
    instance_id_to_part_id = build_instance_part_id_map(draft)
    purchase_part_id = 1
    for df in definitions:
        def_id = df.get("definition_id")
        visible_instances = [
            inst
            for inst in instances
            if inst.get("definition_id") == def_id
            and is_model_display_record({**df, **inst})
        ]
        if not is_model_display_record(df):
            visible_instances = [
                inst for inst in visible_instances if is_model_display_record(inst)
            ]
        if not visible_instances:
            continue
        part_instances = []
        for inst in visible_instances:
            instance_id = inst.get("instance_id")
            instance_part_id = instance_id_to_part_id.get(instance_id)
            if not instance_id or not instance_part_id:
                continue
            part_instances.append({
                "instance_id": instance_id,
                "part_id": instance_part_id,
                "name": inst.get("name") or df.get("name", def_id),
                "mesh_ids": [f"part_{instance_part_id}_{instance_id}"],
            })
        if not part_instances:
            continue
        dims = df.get("dimensions", {})
        standard_parts.append({
            "part_id": purchase_part_id,
            "definition_id": def_id,
            "name": df.get("name", def_id),
            "material": df.get("material", "unknown"),
            "dimensions": {
                "w": float(dims.get("x", 0)),
                "h": float(dims.get("z", 0)),
                "d": float(dims.get("y", 0))
            },
            "quantity": len(part_instances),
            "instances": part_instances,
        })
        purchase_part_id += 1

    parts_json_str = json.dumps({"parts": standard_parts}, ensure_ascii=False)
    upload_to_gcs(
        session_id,
        f"{version_number}/parts_list.json",
        parts_json_str.encode("utf-8"),
        "application/json",
    )

    parts_making_json_str = json.dumps(
        final_context.get("partsMaking", []), ensure_ascii=False
    )
    upload_to_gcs(
        session_id,
        f"{version_number}/parts_making.json",
        parts_making_json_str.encode("utf-8"),
        "application/json",
    )

    # Output OBJ
    legacy_parts3d = geo_result.get("parts3d", [])
    geometry_validation_errors = validate_parts3d_geometry(legacy_parts3d)
    if geometry_validation_errors:
        logger.warning(
            "Generated geometry has %d validation warnings/errors: %s",
            len(geometry_validation_errors),
            geometry_validation_errors[:8],
        )
    geometry_result_json_str = json.dumps(
        {
            "parts3d": legacy_parts3d,
            "geometry_errors": geometry_validation_errors,
        },
        ensure_ascii=False,
    )
    upload_to_gcs(
        session_id,
        f"{version_number}/geometry_result.json",
        geometry_result_json_str.encode("utf-8"),
        "application/json",
    )
    
    obj_text = parts3d_to_obj(legacy_parts3d)
    upload_to_gcs(
        session_id,
        f"{version_number}/model.obj",
        obj_text.encode("utf-8"),
        "text/plain",
    )

    model_ref.update(
        {
            "has_obj": True,
            "has_assembly_steps": False,
            "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        }
    )

    return "3Dモデルの生成と検証が完了しました。組み立て手順の作成に進む場合は、手順書作成を依頼してください。"


def run_manual_generation_workflow(session_id: str, metrics_tracker=None) -> str:
    db = get_firestore_db()
    try:
        models_ref = db.collection("FURNITURE_MODELS").where("session_id", "==", session_id).get()
        models = sorted(models_ref, key=lambda x: x.to_dict().get("version_number", 0))
        if not models:
            return "エラー: 手順書を生成するためのベースとなる3Dモデルが見つかりません。"
            
        latest_model = models[-1].to_dict()
        version = latest_model.get("version_number")
        
        # Load draft from GCS
        storage_client = storage.Client()
        bucket = storage_client.bucket(BUCKET_NAME)
        blob = bucket.blob(f"{session_id}/{version}/assembly_draft.json")
        if not blob.exists():
            return "エラー: Assembly Draftデータが見つかりません。"
            
        draft_text = blob.download_as_text()
        draft = json.loads(draft_text)
        
        from .adk_agents import assembly_draft_to_legacy
        _, parts3d = assembly_draft_to_legacy(draft)
        parts_making = []
        parts_making_blob = bucket.blob(f"{session_id}/{version}/parts_making.json")
        if parts_making_blob.exists():
            try:
                parts_making = json.loads(parts_making_blob.download_as_text())
            except Exception as e:
                logger.warning("Failed to load parts_making.json: %s", e)

        # Context setup for AssemblyAgent
        context = {
            "assemblyDraft": draft,
            "geometryResult": {"parts3d": parts3d},
            "jointDetails": [],
            "partsMaking": parts_making if isinstance(parts_making, list) else [],
            "prompts": load_prompts_context(),
            "image_parts": []
        }
        
        hardware_map = {}

        normalized_manual_steps, assembly_validation_errors = (
            validate_and_repair_assembly_manual(context, draft)
        )
        if assembly_validation_errors:
            missing_names = [
                str(error.get("name") or error.get("ref"))
                for error in assembly_validation_errors
                if isinstance(error, dict)
                and error.get("code") == "assembly_part_never_added"
            ]
            logger.warning(
                "Assembly manual generation failed validation with %d errors: %s",
                len(assembly_validation_errors),
                assembly_validation_errors[:8],
            )
            if missing_names:
                missing_summary = "、".join(missing_names[:8])
                suffix = " など" if len(missing_names) > 8 else ""
                return (
                    "組み立て手順の生成結果に未使用の実部品が残ったため、"
                    f"手順書は保存しませんでした。未使用部品: {missing_summary}{suffix}。"
                )
            return (
                "組み立て手順の生成結果に未解決の問題が残ったため、"
                "手順書は保存しませんでした。3Dモデルの要件を具体化して再生成してください。"
            )
            
        mapped_manual = map_assembly_steps_to_schema(
            normalized_manual_steps, draft, hardware_map
        )
        mapped_manual_internal = map_assembly_steps_to_schema(
            normalized_manual_steps,
            draft,
            hardware_map,
            include_instance_fields=True,
        )
        manual_json_str = json.dumps(mapped_manual, ensure_ascii=False)
        manual_internal_json_str = json.dumps(mapped_manual_internal, ensure_ascii=False)

        upload_to_gcs(
            session_id,
            f"{version}/assembly_steps.json",
            manual_json_str.encode("utf-8"),
            "application/json",
        )
        upload_to_gcs(
            session_id,
            f"{version}/assembly_steps_internal.json",
            manual_internal_json_str.encode("utf-8"),
            "application/json",
        )
        
        # Update firestore flag
        db.collection("FURNITURE_MODELS").document(models[-1].id).update({
            "has_assembly_steps": True,
            "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat()
        })
        
        return "組み立て手順の生成が完了しました。"
        
    except Exception as e:
        logger.error(f"Failed to run manual generation workflow: {e}")
        return f"エラーが発生しました: {e}"
