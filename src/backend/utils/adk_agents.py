import json
import logging
import re
from typing import Any, Dict, List, Tuple
from pathlib import Path
from utils.adk_core import Agent, LlmAgent, LoopAgent, SequentialAgent
from google.genai import types

logger = logging.getLogger(__name__)

MATERIAL_CATEGORIES = {"wood", "metal", "plastic", "rubber", "fabric", "paper", "glass", "stone", "hardware"}

def load_text(filepath: str) -> str:
    path = Path(filepath)
    if path.exists():
        with open(path, "r", encoding="utf-8") as f:
            return f.read()
    return ""

def make_violation(violation_id: str, severity: str, target_ids: List[str], message: str) -> dict:
    return {
        "id": violation_id,
        "severity": severity,
        "target_ids": target_ids,
        "message": message,
        "recommended_action": message
    }

def validate_material_id(material: str, target_id: str = "") -> dict | None:
    val = str(material or "").strip()
    if not val:
        return make_violation("MATERIAL-ID-MISSING", "error", [target_id], "material is missing")
    if not re.match(r"^[a-z]+_.+$", val):
        return make_violation("MATERIAL-ID-FORMAT-INVALID", "error", [target_id], "material must be category_日本語素材名")
    category = val.split("_")[0]
    if category not in MATERIAL_CATEGORIES:
        return make_violation("MATERIAL-CATEGORY-INVALID", "error", [target_id, val], "material category must be valid")
    specific_name = val.split("_", 1)[1].strip().lower()
    if specific_name in {"不明", "unknown", "未定", "未確定", "その他"}:
        return make_violation(
            "MATERIAL-SPECIFIC-NAME-UNKNOWN",
            "error",
            [target_id, val],
            (
                "material specific name must be inferred from surrounding parts, "
                "same-size definitions, part role, visible texture, and user context"
            ),
        )
    return None

def validate_assembly_draft_logic(draft: dict, round_num: int = 1) -> dict:
    violations = []
    warnings = []
    needs_user_input = []
    
    definitions = draft.get("part_definitions", [])
    if not isinstance(definitions, list): definitions = []
    instances = draft.get("part_instances", [])
    if not isinstance(instances, list): instances = []
        
    if not definitions:
        violations.append(make_violation("SCHEMA-NO-DEFINITIONS", "error", [], "part_definitions is empty"))
    if not instances:
        violations.append(make_violation("SCHEMA-NO-INSTANCES", "error", [], "part_instances is empty"))
        
    definition_ids = set()
    for i, diff in enumerate(definitions):
        def_id = diff.get("definition_id")
        if not def_id:
            violations.append(make_violation("SCHEMA-DEFINITION-ID-MISSING", "error", [f"part_definitions/{i}"], "definition_id is missing"))
            continue
        if def_id in definition_ids:
            violations.append(make_violation("SCHEMA-DEFINITION-ID-DUPLICATE", "error", [def_id], "definition_id is duplicated"))
        definition_ids.add(def_id)
        
        dims = diff.get("dimensions", {})
        for axis in ["x", "y", "z"]:
            val = dims.get(axis, 0)
            if not isinstance(val, (int, float)) or val <= 0:
                violations.append(make_violation("GEO-INVALID-DIMENSION", "error", [def_id], f"{axis} dimension must be positive"))
                
        mat_err = validate_material_id(diff.get("material"), def_id)
        if mat_err:
            violations.append(mat_err)
            
    instance_ids = set()
    for i, inst in enumerate(instances):
        inst_id = inst.get("instance_id")
        if not inst_id:
            violations.append(make_violation("SCHEMA-INSTANCE-ID-MISSING", "error", [f"part_instances/{i}"], "instance_id is missing"))
            continue
        if inst_id in instance_ids:
            violations.append(make_violation("SCHEMA-INSTANCE-ID-DUPLICATE", "error", [inst_id], "instance_id is duplicated"))
        instance_ids.add(inst_id)
        
        if inst.get("definition_id") not in definition_ids:
            violations.append(make_violation("REF-DEFINITION-MISSING", "error", [inst_id], "definition_id does not exist"))
            
        center = inst.get("transform", {}).get("center", [])
        if not isinstance(center, list) or len(center) != 3 or any(not isinstance(c, (int, float)) for c in center):
            violations.append(make_violation("GEO-TRANSFORM-CENTER-INVALID", "error", [inst_id], "transform.center must be numeric [x,y,z]"))
            
    joints = draft.get("joint_candidates", [])
    if not isinstance(joints, list): joints = []
    for joint in joints:
        j_id = joint.get("joint_id", "")
        p_ids = joint.get("part_instance_ids", [])
        if not isinstance(p_ids, list) or len(p_ids) < 2:
            warnings.append(make_violation("JOINT-PARTS-INSUFFICIENT", "warning", [j_id], "joint needs at least two instances"))
        for pid in p_ids:
            if pid not in instance_ids:
                violations.append(make_violation("REF-JOINT-PART-MISSING", "error", [j_id, pid], "joint references unknown instance"))
                
    status = "needs_user_input" if needs_user_input else "repairable_error" if violations else "accepted"
    return {
        "status": status,
        "round": round_num,
        "summary": {"errors": len(violations), "warnings": len(warnings), "needs_user_input": len(needs_user_input)},
        "violations": violations + warnings + needs_user_input,
        "accepted_for_geometry": len(violations) == 0 and len(needs_user_input) == 0
    }

def apply_json_patch(target: dict, operations: list) -> dict:
    import copy
    next_target = copy.deepcopy(target)
    for op in operations:
        path = op.get("path", "")
        if not path.startswith("/"): continue
        path_items = path.strip("/").split("/")
        if not path_items: continue
        
        parent = next_target
        key = path_items[-1]
        
        valid = True
        for item in path_items[:-1]:
            if isinstance(parent, dict):
                if item not in parent:
                    parent[item] = {}
                parent = parent[item]
            elif isinstance(parent, list):
                try:
                    idx = int(item)
                    parent = parent[idx]
                except (ValueError, IndexError):
                    valid = False
                    break
            else:
                valid = False
                break
                
        if not valid: continue
        
        if op.get("op") == "remove":
            if isinstance(parent, list):
                try:
                    del parent[int(key)]
                except (ValueError, IndexError):
                    pass
            elif isinstance(parent, dict):
                parent.pop(key, None)
                
        elif op.get("op") in ("replace", "add"):
            if isinstance(parent, list) and key == "-":
                parent.append(op.get("value"))
            elif isinstance(parent, list):
                try:
                    parent[int(key)] = op.get("value")
                except (ValueError, IndexError):
                    pass
            elif isinstance(parent, dict):
                parent[key] = op.get("value")
                
    return next_target

class PythonValidationAgent(Agent):
    def __init__(self, name: str, description: str):
        super().__init__(name, description)
        self.output_key = "validationReport"
        self.round = 1
        
    def run(self, context: dict) -> dict:
        logger.info(f"Running ValidationAgent (Python): {self.name}")
        draft = context.get("assemblyDraft", {})
        report = validate_assembly_draft_logic(draft, self.round)
        context[self.output_key] = report
        self.round += 1
        return context

class PythonGeometryExporterAgent(Agent):
    def __init__(self, name: str, description: str):
        super().__init__(name, description)
        self.output_key = "geometryResult"
        
    def run(self, context: dict) -> dict:
        logger.info(f"Running GeometryExporter (Python): {self.name}")
        draft = context.get("assemblyDraft", {})
        parts, parts3d = assembly_draft_to_legacy(draft)
        context[self.output_key] = {
            "parts": parts,
            "parts3d": parts3d
        }
        return context

class PythonPatchApplyAgent(Agent):
    def __init__(self, name: str, description: str, patch_key: str, draft_key: str):
        super().__init__(name, description)
        self.patch_key = patch_key
        self.draft_key = draft_key

    def run(self, context: dict) -> dict:
        patch = context.get(self.patch_key)
        draft = context.get(self.draft_key)
        if patch and "operations" in patch and draft:
            logger.info(f"Applying JSON Patch from {self.patch_key}")
            context[self.draft_key] = apply_json_patch(draft, patch["operations"])
        return context

class PythonSetContextAgent(Agent):
    def __init__(self, name: str, description: str, values: dict):
        super().__init__(name, description)
        self.values = values

    def run(self, context: dict) -> dict:
        context.update(self.values)
        return context


def is_model_display_part(definition: dict | None, instance: dict | None = None) -> bool:
    definition = definition or {}
    instance = instance or {}
    display_layer = instance.get("display_layer") or definition.get("display_layer") or "model"
    part_usage = instance.get("part_usage") or definition.get("part_usage") or "structural_part"
    return display_layer == "model" and part_usage not in {"fastener_only", "joint_overlay_only"}


def build_instance_part_id_map(draft: dict) -> dict[str, int]:
    """Assign public API part_id values to visible actual part instances."""
    instances = draft.get("part_instances", [])
    definitions = {d.get("definition_id"): d for d in draft.get("part_definitions", [])}
    instance_id_to_part_id = {}
    part_id = 1

    for definition in draft.get("part_definitions", []):
        def_id = definition.get("definition_id")
        for instance in instances:
            if instance.get("definition_id") != def_id:
                continue
            if not is_model_display_part(definition, instance):
                continue

            instance_id = instance.get("instance_id")
            if not instance_id:
                continue
            instance_id_to_part_id[instance_id] = part_id
            part_id += 1

    # If an instance references a definition that was omitted from definitions order,
    # keep it addressable after the ordered instances above.
    for instance in instances:
        instance_id = instance.get("instance_id")
        if not instance_id or instance_id in instance_id_to_part_id:
            continue
        definition = definitions.get(instance.get("definition_id"), {})
        if is_model_display_part(definition, instance):
            instance_id_to_part_id[instance_id] = part_id
            part_id += 1

    return instance_id_to_part_id


from utils.fasteners import (
    get_lite_fastener_catalog,
    normalize_fasteners,
    normalize_user_context,
    validate_assembly_fasteners,
)

# --- Agent Definitions ---

# 0. Image Generation (Pre-processing)
def build_image_judgement_prompt(context: dict) -> tuple[list, str]:
    image_parts = context.get("image_parts", [])
    reqs = context.get("requirements", "")
    sys_prompt = context.get("prompts", {}).get("image_judgement", "")
    msg = f"{sys_prompt}\n\n【全体 要件(Orchestrator要約)】\n{reqs}"
    return image_parts, msg

imageJudgementAgent = LlmAgent(
    name="ImageJudgementAgent",
    description="入力画像とテキストから、参照画像の生成が必要か判定する。",
    model="gemini-3.5-flash",
    instruction="",
    output_key="imageJudgement",
    prompt_builder=build_image_judgement_prompt
)

class ImageGenerationAgent(Agent):
    def __init__(self, name: str, description: str):
        super().__init__(name, description)
        
    def run(self, context: dict) -> dict:
        judgement = context.get("imageJudgement", {})
        if isinstance(judgement, dict) and judgement.get("should_generate"):
            logger.info("ImageGenerationAgent: 参照画像の生成が必要と判断されました。（実際の生成API呼び出しは未実装）")
        return context

imageGenerationAgent = ImageGenerationAgent("ImageGenerationAgent", "参照画像を生成する（モック）")


# 1. Parts (部品検討) / Model Gen (3Dモデル作成) - AssemblyWriterAgent
def build_assembly_writer_prompt(context: dict) -> tuple[list, str]:
    image_parts = context.get("image_parts", [])
    prompt_text = (
        f"【これまでのチャット履歴】\n{context.get('chat_history_text', '')}\n\n"
        f"【全体 要件(Orchestrator要約)】\n{context.get('requirements', '')}\n\n"
        f"【推定または確認済み user_context】\n"
        f"{json.dumps(context.get('user_context', {}), ensure_ascii=False)}\n\n"
        f"【OBJ生成で使用する参照画像】\n"
        f"{context.get('reference_image_context') or '参照画像なし'}\n\n"
        "参照画像の扱い:\n"
        "- obj_reference_four_view がある場合は、これを形状・部品配置・接合推定の正本として最優先してください。\n"
        "- concept_image は見た目や素材感の補助情報として扱い、寸法・構造の正本にはしないでください。\n"
        "- source_or_uploaded_image はユーザーが最初に提示した意図の確認用として扱い、4ビュー画像と矛盾する場合は4ビュー画像を優先してください。\n\n"
        f"{context.get('prompts', {}).get('assembly_writer_base', '')}\n\n"
        f"{context.get('prompts', {}).get('parts_detection_runtime', '')}"
    )
    return image_parts, prompt_text

assemblyWriterAgent = LlmAgent(
    name="PartsAndModelGenAgent",
    description="画像から部品定義、部品インスタンス、接合候補、制約を持つAssembly Draft JSONを生成する。",
    model="gemini-3.5-flash",
    instruction="DIY家具画像からAssembly Draft JSON objectだけを返す。PartDefinition、PartInstance、JointCandidate、Constraint、FastenerCandidateを含める。OBJのv/fは禁止。",
    output_key="assemblyDraft",
    prompt_builder=build_assembly_writer_prompt
)

# 2. Validation & Repair Loop - Model Rev (レビュー) & Model Fix (修正) - Model Rev (レビュー) & Model Fix (修正)
validationAgent = PythonValidationAgent(
    name="ModelRevValidationAgent",
    description="Assembly Draftのschema、参照、寸法、接合、unknownを検証しValidation Reportを作る。"
)

def build_repair_prompt(context: dict) -> tuple[list, str]:
    report = context.get("validationReport", {})
    draft = context.get("assemblyDraft", {})
    repair_prompt = context.get("prompts", {}).get("repair_prompt_text", "")
    msg = f"{repair_prompt}\n\n【Validation Report】\n{json.dumps(report, ensure_ascii=False)}\n\n【Current Draft】\n{json.dumps(draft, ensure_ascii=False)}"
    return [], msg

repairAgent = LlmAgent(
    name="RepairAgent",
    description="Validation Reportのviolationに対する最小JSON Patchを生成する。",
    model="gemini-3.5-flash",
    instruction="Validation Reportに紐づく最小correction_patch JSON objectだけを返す。OBJ直接編集と無関係な変更は禁止。",
    output_key="correctionPatch",
    prompt_builder=build_repair_prompt
)

applyRepairPatchAgent = PythonPatchApplyAgent("ApplyRepairPatch", "Patch draft", "correctionPatch", "assemblyDraft")

def loop_condition(context: dict) -> bool:
    report = context.get("validationReport", {})
    return report.get("accepted_for_geometry", False) or report.get("status") == "needs_user_input"

validationRepairLoopAgent = LoopAgent(
    name="ValidationRepairLoopAgent",
    description="Validation AgentとRepair Agentを最大3回まで繰り返す。",
    max_iterations=3,
    sub_agents=[validationAgent, repairAgent, applyRepairPatchAgent],
    condition=loop_condition
)

# 3. Geometry - (Model Gen / Fix の一部)
geometryExporterAgent = PythonGeometryExporterAgent(
    name="GeometryExporter",
    description="accepted_assemblyから決定論的にparts3dとOBJを生成する処理。"
)

def build_geometry_repair_prompt(context: dict) -> tuple[list, str]:
    # Placeholder for actual geometry repair input
    draft = context.get("assemblyDraft", {})
    geo_repair_prompt = context.get("prompts", {}).get("geometry_repair_runtime", "")
    msg = f"{geo_repair_prompt}\n\n【Current Draft】\n{json.dumps(draft, ensure_ascii=False)}"
    return [], msg

geometryRepairAgent = LlmAgent(
    name="GeometryRepairAgent",
    description="Geometry検証の重なりエラー周辺だけを見て、Assembly Draftへの最小JSON Patchを生成する。",
    model="gemini-3.5-flash",
    instruction="undeclared_aabb_overlapを、joint宣言、低影響部品のtransform、必要最小限のdimensions修正で直す。OBJ直接編集は禁止。",
    output_key="geometryCorrectionPatch",
    prompt_builder=build_geometry_repair_prompt
)
applyGeoPatchAgent = PythonPatchApplyAgent("ApplyGeoPatch", "Patch draft with geo fixes", "geometryCorrectionPatch", "assemblyDraft")


# 4. Builder (組み立て設計) - Details (Lite: no joint overlay details)
jointDetailAgent = PythonSetContextAgent(
    name="JointDetailSkippedAgent",
    description="obj-lab-lite方針に合わせ、穴/ダボ/接合overlay用のjointDetailsは生成しない。",
    values={"jointDetails": []}
)

def build_parts_making_prompt(context: dict) -> tuple[list, str]:
    draft = context.get("assemblyDraft", {})
    defs = draft.get("part_definitions", [])
    making_prompt = context.get("prompts", {}).get("parts_making_base", "")
    msg = f"{making_prompt}\n\n【Part Definitions】\n{json.dumps(defs, ensure_ascii=False)}"
    return [], msg

partsMakingAgent = LlmAgent(
    name="PartsMakingAgent",
    description="accepted assembly由来の部品一覧から部品作成手順を生成する。",
    model="gemini-3.1-flash-lite", # Or 3.5 if lite is not available
    instruction="部品グループから作成手順をJSON配列で返す。3D座標やOBJには触れない。Markdownは禁止。",
    output_key="partsMaking",
    prompt_builder=build_parts_making_prompt
)


# 5. Builder (組み立て設計) - Assembly Manual
def _assembly_text(*values: Any) -> str:
    return " ".join(str(value or "") for value in values).lower()


def _read_optional_vector(value: Any) -> list[float]:
    if not isinstance(value, list) or len(value) < 3:
        return []
    result = []
    for item in value[:3]:
        try:
            result.append(round(float(item), 3))
        except (TypeError, ValueError):
            return []
    return result


def _size_signature(size: list[float] | None, dimensions: dict | None = None) -> str:
    if size and len(size) >= 3:
        values = size[:3]
    else:
        dimensions = dimensions or {}
        values = [dimensions.get(axis, 0) for axis in ["x", "y", "z"]]
    try:
        return "x".join(str(round(float(value), 1)) for value in values)
    except (TypeError, ValueError):
        return ""


def infer_repeat_index(text: str) -> str:
    text = str(text or "")
    patterns = [
        r"(?:drawer|引き出し|引出し)[_\s-]*(\d+)",
        r"(\d+)[_\s-]*(?:drawer|引き出し|引出し)",
        r"(\d+)段目",
        r"棚板[_\s-]*(\d+)",
        r"shelf[_\s-]*(\d+)",
    ]
    for pattern in patterns:
        match = re.search(pattern, text, re.IGNORECASE)
        if match:
            return match.group(1)
    return ""


def infer_component_role(name: str, part: dict | None = None, part3d: dict | None = None) -> str:
    part = part or {}
    part3d = part3d or {}
    text = _assembly_text(
        name,
        part.get("instance_id"),
        part.get("definition_id"),
        part.get("definition_name"),
        part.get("role"),
        part.get("part_usage"),
        part3d.get("instance_id"),
        part3d.get("definition_id"),
    )
    if re.search(r"取っ手|把手|handle|knob|pull", text):
        return "handle"
    if re.search(r"受け桟|レール|slide|rail|runner", text):
        return "runner"
    if re.search(r"前板|前面|front", text):
        return "front_panel"
    if re.search(r"背板|後板|back|rear", text):
        return "back_panel"
    if re.search(r"底板|bottom|base", text):
        return "bottom_panel"
    if re.search(r"天板|top", text):
        return "top_panel"
    if re.search(r"左側板|左.*側板|left.*side|side.*left|_left|left_", text):
        return "left_side"
    if re.search(r"右側板|右.*側板|right.*side|side.*right|_right|right_", text):
        return "right_side"
    if re.search(r"側板|side", text):
        return "side_panel"
    if re.search(r"仕切|divider|partition", text):
        return "divider"
    if re.search(r"棚板|shelf", text):
        return "shelf"
    return str(part.get("role") or part.get("part_usage") or "")


def infer_part_kind(name: str, role: str = "") -> str:
    text = _assembly_text(name, role)
    if role in {"front_panel", "left_side", "right_side", "side_panel", "back_panel", "bottom_panel"} and re.search(r"引き出し|引出し|drawer", text):
        return "drawer"
    if re.search(r"引き出し|引出し|drawer", text):
        return "drawer"
    if role == "runner" or re.search(r"受け桟|レール|slide|rail|runner", text):
        return "runner"
    if role == "handle":
        return "handle"
    if re.search(r"扉|door", text):
        return "door"
    if re.search(r"棚板|shelf", text):
        return "shelf"
    if re.search(r"脚|leg", text):
        return "leg_frame"
    if re.search(r"箱|box|本体|carcass", text):
        return "box"
    return "part"


def infer_position_hint(name: str, center: list[float] | None = None) -> dict:
    text = str(name or "")
    lowered = text.lower()
    side = ""
    if re.search(r"左|_left|left_|left", lowered):
        side = "left"
    elif re.search(r"右|_right|right_|right", lowered):
        side = "right"
    face = ""
    if re.search(r"前|front", lowered):
        face = "front"
    elif re.search(r"後|背|back|rear", lowered):
        face = "back"
    elif re.search(r"上|天|top", lowered):
        face = "top"
    elif re.search(r"下|底|bottom|base", lowered):
        face = "bottom"
    return {
        "side": side,
        "face": face,
        "repeat_index": infer_repeat_index(text),
        "center": center or [],
    }


def infer_part_group(name: str, hints: dict | None = None) -> str:
    hints = hints or {}
    text = str(name or "")
    lowered = text.lower()
    kind = hints.get("kind") or ""
    position = hints.get("position") if isinstance(hints.get("position"), dict) else {}
    side = position.get("side") or ""
    repeat_index = position.get("repeat_index") or infer_repeat_index(text)

    if kind == "drawer":
        if re.search(r"左引き出し|左引出し|drawer.*left|left.*drawer|_left|left_", lowered):
            return "drawer_left"
        if re.search(r"右引き出し|右引出し|drawer.*right|right.*drawer|_right|right_", lowered):
            return "drawer_right"
        if repeat_index:
            return f"drawer_{repeat_index}"
        if side:
            return f"drawer_{side}"
        return "drawer"
    if kind == "runner":
        if side:
            return f"runner_{side}"
        if repeat_index:
            return f"runner_{repeat_index}"
        return "runner"
    if kind == "handle":
        if side:
            return f"handle_{side}"
        if repeat_index:
            return f"handle_{repeat_index}"
        return "handle"
    return ""


def build_assembly_part_meta(parts: list[dict], layout: list[dict]) -> list[dict]:
    layout_by_id = {
        str(item.get("instance_id")): item
        for item in layout
        if isinstance(item, dict) and item.get("instance_id")
    }
    part_meta = []
    for part in parts:
        instance_id = str(part.get("instance_id") or "")
        part3d = layout_by_id.get(instance_id, {})
        center = _read_optional_vector(part3d.get("center"))
        size = _read_optional_vector(part3d.get("size"))
        name = str(part.get("name") or instance_id)
        role = infer_component_role(name, part, part3d)
        kind = infer_part_kind(name, role)
        position = infer_position_hint(name, center)
        group = infer_part_group(name, {"kind": kind, "role": role, "position": position})
        part_meta.append({
            "instance_id": instance_id,
            "part_name": name,
            "definition_id": part.get("definition_id"),
            "group": group,
            "role": role,
            "kind_hint": kind,
            "position_hint": position,
            "size_signature": _size_signature(size, part.get("dimensions")),
            "material": part.get("material"),
            "center": center,
            "size": size,
            "adjacent": part.get("adjacent", []),
        })
    return part_meta


def build_assembly_plan(parts: list[dict], layout: list[dict]) -> dict:
    part_meta = build_assembly_part_meta(parts, layout)
    meta_by_group: dict[str, list[dict]] = {}
    for meta in part_meta:
        group_id = meta.get("group")
        if group_id:
            meta_by_group.setdefault(group_id, []).append(meta)

    groups = []
    for group_id, items in sorted(meta_by_group.items()):
        groups.append({
            "group_id": group_id,
            "kind": items[0].get("kind_hint") or "part",
            "parts": [
                {
                    "instance_id": item.get("instance_id"),
                    "name": item.get("part_name"),
                    "role": item.get("role"),
                    "position_hint": item.get("position_hint"),
                }
                for item in items
            ],
        })

    repeat_patterns = []
    families: dict[str, list[str]] = {}
    for group in groups:
        family = re.sub(r"_(left|right|\d+)$", "", group["group_id"])
        families.setdefault(family, []).append(group["group_id"])
    for family, group_ids in sorted(families.items()):
        if len(group_ids) > 1:
            repeat_patterns.append({"family": family, "group_ids": group_ids})

    mirror_pairs = []
    group_ids = {group["group_id"] for group in groups}
    for group_id in sorted(group_ids):
        if group_id.endswith("_left"):
            right_id = f"{group_id[:-5]}_right"
            if right_id in group_ids:
                mirror_pairs.append({"left_group_id": group_id, "right_group_id": right_id})

    build_priority_hints = []
    for group in groups:
        kind = group.get("kind")
        if kind == "runner":
            build_priority_hints.append({
                "group_id": group["group_id"],
                "hint": "取り付け先の側板・本体部品が登場した後、引き出し挿入より前に取り付ける",
            })
        elif kind == "drawer":
            build_priority_hints.append({
                "group_id": group["group_id"],
                "hint": "側板・後板・底板で箱体を作り、前板、取っ手、挿入の順に分ける",
            })
        elif kind == "handle":
            build_priority_hints.append({
                "group_id": group["group_id"],
                "hint": "対応する前板または扉が取り付いた後に追加する",
            })

    return {
        "part_meta": part_meta,
        "groups": groups,
        "repeat_patterns": repeat_patterns,
        "mirror_pairs": mirror_pairs,
        "build_priority_hints": build_priority_hints,
    }


def infer_assembly_repair_index_for_missing_part(
    instance_id: str, manual_steps: list[dict], parts: list[dict]
) -> int:
    part_by_id = {
        str(part.get("instance_id")): part
        for part in parts
        if part.get("instance_id")
    }
    part = part_by_id.get(str(instance_id), {})
    name = str(part.get("name") or instance_id)
    role = infer_component_role(name, part)
    kind = infer_part_kind(name, role)
    keywords = [re.escape(name), re.escape(str(instance_id))]
    if kind == "runner":
        keywords.extend(["受け桟", "レール", "runner", "rail"])
    elif kind == "handle":
        keywords.extend(["取っ手", "handle"])
    elif kind == "drawer":
        keywords.extend(["引き出し", "引出し", "drawer"])
    elif role in {"front_panel", "back_panel", "bottom_panel", "left_side", "right_side", "side_panel"}:
        keywords.extend(["側板", "前板", "後板", "底板", "drawer"])

    pattern = re.compile("|".join(keyword for keyword in keywords if keyword), re.IGNORECASE)
    fallback = max(len(manual_steps) - 1, 0)
    for index, step in enumerate(manual_steps if isinstance(manual_steps, list) else []):
        haystack = json.dumps(step, ensure_ascii=False)
        if pattern.search(haystack):
            return index
    return fallback


def build_parts_for_assembly(draft: dict) -> list[dict]:
    definitions = {
        definition.get("definition_id"): definition
        for definition in draft.get("part_definitions", [])
    }
    parts = []

    for inst in draft.get("part_instances", []):
        definition = definitions.get(inst.get("definition_id"), {})
        if not is_model_display_part(definition, inst):
            continue

        dimensions = definition.get("dimensions", {})
        name = inst.get("name") or definition.get("name") or inst.get("instance_id")
        role = (
            inst.get("part_usage")
            or definition.get("role")
            or definition.get("part_usage")
            or infer_component_role(str(name), {**definition, **inst})
        )
        parts.append({
            "instance_id": inst.get("instance_id"),
            "name": name,
            "definition_id": inst.get("definition_id"),
            "definition_name": definition.get("name"),
            "material": definition.get("material"),
            "shape": definition.get("shape") or definition.get("primitive"),
            "dimensions": dimensions,
            "size": f"x:{dimensions.get('x', 0)}mm y:{dimensions.get('y', 0)}mm z:{dimensions.get('z', 0)}mm",
            "adjacent": inst.get("adjacent") or definition.get("adjacent") or [],
            "note": definition.get("role") or definition.get("shape_note") or "",
            "part_usage": inst.get("part_usage") or definition.get("part_usage"),
            "display_layer": inst.get("display_layer") or definition.get("display_layer") or "model",
            "role": role,
        })

    return parts


def summarize_layout_for_assembly(parts3d: list[dict]) -> list[dict]:
    return [
        {
            "instance_id": part.get("instance_id"),
            "name": part.get("name"),
            "primitive": part.get("primitive"),
            "center": part.get("center"),
            "size": part.get("size"),
            "contacts": part.get("contacts", []),
            "fit": part.get("fit", []),
        }
        for part in parts3d or []
    ]


def normalize_assembly_manual_steps(
    manual_steps: list, draft: dict, *, append_missing: bool = False
) -> list[dict]:
    if not isinstance(manual_steps, list):
        return []
    parts = build_parts_for_assembly(draft)
    user_context = normalize_user_context(draft.get("user_context"))
    part_by_id = {str(part.get("instance_id")): part for part in parts if part.get("instance_id")}
    name_to_ids: dict[str, list[str]] = {}
    for part in parts:
        instance_id = str(part.get("instance_id") or "")
        refs = [
            part.get("instance_id"),
            part.get("name"),
            part.get("definition_id"),
            part.get("definition_name"),
        ]
        for ref in refs:
            key = str(ref or "").lower().strip()
            if key:
                name_to_ids.setdefault(key, [])
                if instance_id and instance_id not in name_to_ids[key]:
                    name_to_ids[key].append(instance_id)

    used: list[str] = []
    normalized: list[dict] = []

    def resolve_ids(step: dict) -> list[str]:
        refs = (
            step.get("part_instance_ids_added")
            or step.get("partInstanceIdsAdded")
            or step.get("added_instance_ids")
            or step.get("parts_added")
            or step.get("partsAdded")
            or []
        )
        result = []
        for ref in refs if isinstance(refs, list) else []:
            raw = str(ref or "").strip()
            key = raw.lower()
            candidates = [raw] if raw in part_by_id else name_to_ids.get(key, [])
            if not candidates:
                for name_key, ids in name_to_ids.items():
                    if key and (key in name_key or name_key in key):
                        candidates = ids
                        break
            for candidate in candidates:
                if candidate in part_by_id and candidate not in used and candidate not in result:
                    result.append(candidate)
                    break
        return result[:3]

    def append_step(source_step: dict, ids: list[str], title: str | None = None):
        if not ids:
            return
        step = {
            "step": len(normalized) + 1,
            "title": title or str(source_step.get("title") or f"工程{len(normalized) + 1}"),
            "description": str(source_step.get("description") or ""),
            "part_instance_ids_added": ids,
            "parts_added": [str(part_by_id[inst_id].get("name") or inst_id) for inst_id in ids],
            "fasteners": normalize_fasteners(source_step.get("fasteners"), user_context),
            "joint_notes": source_step.get("joint_notes") if isinstance(source_step.get("joint_notes"), list) else [],
            "parts_already_used": [],
            "operation_note": str(source_step.get("operation_note") or source_step.get("operationNote") or ""),
        }
        for inst_id in ids:
            if inst_id not in used:
                used.append(inst_id)
        step["completed_instance_ids"] = list(used)
        normalized.append(step)

    for step in manual_steps:
        if not isinstance(step, dict):
            continue
        ids = resolve_ids(step)
        for offset in range(0, len(ids), 3):
            append_step(step, ids[offset:offset + 3])

    if append_missing:
        missing_ids = [instance_id for instance_id in part_by_id if instance_id not in used]
        for offset in range(0, len(missing_ids), 3):
            ids = missing_ids[offset:offset + 3]
            append_step(
                {
                    "title": "残り部品の取り付け",
                    "description": "前工程までに組み込まれていない部品を、完成形の位置関係に合わせて取り付けます。仮合わせで直角と干渉を確認してから固定します。",
                    "fasteners": [],
                    "joint_notes": [],
                },
                ids,
            )

    return normalized


def validate_assembly_manual_steps(manual_steps: list, draft: dict) -> list[dict]:
    parts = build_parts_for_assembly(draft)
    part_by_id = {
        str(part.get("instance_id")): part
        for part in parts
        if part.get("instance_id")
    }
    user_context = normalize_user_context(draft.get("user_context"))
    valid_ids = {str(part.get("instance_id")) for part in parts if part.get("instance_id")}
    used = set()
    errors = []
    for index, step in enumerate(manual_steps if isinstance(manual_steps, list) else []):
        ids = step.get("part_instance_ids_added", [])
        if not isinstance(ids, list) or not ids:
            errors.append({"code": "part_instance_ids_added_missing", "index": index})
            continue
        if str(step.get("title") or "").strip() == "未組み込み部品の取り付け":
            errors.append({"code": "assembly_fallback_step_title", "index": index})
        if "fasteners" not in step or not isinstance(step.get("fasteners"), list):
            errors.append({"code": "fasteners_missing", "index": index})
        errors.extend(validate_assembly_fasteners(step, index, part_by_id, used, user_context))
        if len(ids) > 3:
            errors.append({"code": "too_many_part_instance_ids_added", "index": index})
        for inst_id in ids:
            if inst_id not in valid_ids:
                errors.append({"code": "assembly_unknown_part_instance", "index": index, "ref": inst_id})
            if inst_id in used:
                errors.append({"code": "assembly_duplicate_part_instance", "index": index, "ref": inst_id})
            used.add(inst_id)
        for field in ["focus_group", "focusGroup", "target_groups", "targetGroups", "install_groups", "installGroups", "focus_parts", "focusParts", "display_mode", "displayMode", "show_joint_overlay", "showJointOverlay", "joint_overlay_refs", "jointOverlayRefs"]:
            if field in step:
                errors.append({"code": "forbidden_assembly_field", "index": index, "field": field})
    for inst_id in sorted(valid_ids - used):
        part = part_by_id.get(inst_id, {})
        errors.append({
            "code": "assembly_part_never_added",
            "ref": inst_id,
            "instance_id": inst_id,
            "name": part.get("name") or inst_id,
            "role": infer_component_role(str(part.get("name") or inst_id), part),
            "index": infer_assembly_repair_index_for_missing_part(inst_id, manual_steps, parts),
            "message": "この実部品IDがどの工程のpart_instance_ids_addedにも含まれていません。",
        })
    return errors


def build_assembly_input(context: dict) -> dict:
    draft = context.get("assemblyDraft", {})
    parts_making = context.get("partsMaking", [])
    geometry_result = context.get("geometryResult", {})
    user_context = normalize_user_context(draft.get("user_context") or context.get("user_context"))
    parts = build_parts_for_assembly(draft)
    layout = summarize_layout_for_assembly(geometry_result.get("parts3d", []))
    fastener_catalog = get_lite_fastener_catalog(user_context)
    assembly_plan = build_assembly_plan(parts, layout)

    return {
        "user_context": user_context,
        "fastener_catalog": fastener_catalog,
        "parts": parts,
        "layout": layout,
        "parts_making": parts_making,
        "assembly_plan": assembly_plan,
    }


def build_assembly_manual_prompt(context: dict) -> tuple[list, str]:
    a_base = context.get("prompts", {}).get("assembly_base", "")
    a_runtime = context.get("prompts", {}).get("assembly_runtime", "")
    assembly_input = build_assembly_input(context)
    msg = f"【Assembly Input JSON】\n{json.dumps(assembly_input, ensure_ascii=False)}"
    sys_prompt = f"{a_base}\n\n{a_runtime}"
    
    # Temporarily set instruction for this run
    assemblyAgent.instruction = sys_prompt
    
    return context.get("image_parts", []), msg

assemblyAgent = LlmAgent(
    name="AssemblyAgent",
    description="部品一覧、layout、partsMakingから組立手順を生成する。",
    model="gemini-3.1-flash-lite", # Or 3.5
    instruction="", # Set dynamically in prompt builder
    output_key="assemblyManual",
    prompt_builder=build_assembly_manual_prompt
)


def build_assembly_repair_prompt(context: dict) -> tuple[list, str]:
    a_base = context.get("prompts", {}).get("assembly_base", "")
    a_runtime = context.get("prompts", {}).get("assembly_runtime", "")
    assembly_input = build_assembly_input(context)
    errors = context.get("assemblyValidationErrors", [])
    current_steps = context.get("normalizedAssemblyManual", [])
    indexed_errors = [
        error
        for error in errors
        if isinstance(error, dict) and isinstance(error.get("index"), int)
    ]
    target_index = indexed_errors[0]["index"] if indexed_errors else max(len(current_steps) - 1, 0)
    if current_steps:
        target_index = min(max(target_index, 0), len(current_steps) - 1)
    context_steps = []
    if current_steps:
        start = max(0, target_index - 2)
        end = min(len(current_steps), target_index + 3)
        context_steps = [
            {"index": index, "step": current_steps[index]}
            for index in range(start, end)
        ]
    parts_by_id = {
        str(part.get("instance_id")): part
        for part in assembly_input.get("parts", [])
        if isinstance(part, dict) and part.get("instance_id")
    }
    missing_parts = []
    errors_list = errors if isinstance(errors, list) else []
    for error in errors_list:
        if not isinstance(error, dict) or error.get("code") != "assembly_part_never_added":
            continue
        instance_id = str(error.get("instance_id") or error.get("ref") or "")
        part = parts_by_id.get(instance_id, {})
        missing_parts.append({
            "instance_id": instance_id,
            "name": error.get("name") or part.get("name") or instance_id,
            "role": error.get("role") or part.get("role") or infer_component_role(str(part.get("name") or instance_id), part),
            "suggested_index": error.get("index"),
        })
    repair_input = {
        "target_index": target_index,
        "target_step": current_steps[target_index] if current_steps else None,
        "context_steps": context_steps,
        "validation_errors": errors,
        "missing_parts": missing_parts,
        "assembly_input": assembly_input,
        "hard_rules": [
            "出力は組み立て手順JSON配列全体のみ",
            "part_instance_ids_addedはparts[].instance_idのみ、1工程1〜3個",
            "同じinstance_idを複数工程で追加しない",
            "missing_partsの各instance_idを自然な工程へ必ず追加する",
            "補完用の汎用タイトル「未組み込み部品の取り付け」は使わない",
            "fastenersは必ず配列にし、固定不要工程は[]にする",
            "fastener_*エラーは対象工程のfastenersだけを直し、catalog_id/type/name/sizeはfastener_catalogと完全一致させる",
            "接合部品のquantity、size、suitabilityは接合する部品寸法と作業内容に対して妥当な値にする",
            "構造固定を接着剤だけにせず、必要に応じて木ネジ・ボルト・金具などを併用する",
        ],
    }
    msg = (
        "【Assembly Repair Input JSON】\n"
        f"{json.dumps(repair_input, ensure_ascii=False)}\n\n"
        "【Current Assembly Manual JSON】\n"
        f"{json.dumps(current_steps, ensure_ascii=False)}\n\n"
        "Validation Errorsをすべて解消するように、組み立て手順JSON配列全体を修正して返してください。"
        "差分や説明文ではなく、JSON配列のみを返してください。"
    )
    sys_prompt = (
        f"{a_base}\n\n{a_runtime}\n\n"
        "あなたはAssemblyRepairAgentです。"
        "既存手順の自然な流れを保ちながら、存在しない実部品ID、重複追加、未使用部品、"
        "1工程あたり4個以上の追加、禁止フィールド、fasteners不足、接合部品のサイズ・数量・カタログ不整合を最小限の変更で修正します。"
        "fastener_* 系の指摘がある場合は、入力 fastener_catalog から妥当な catalog_id を選び、type/name/sizeをカタログ値に完全一致させ、quantityとsuitability.reasonも更新してください。"
        "補完用の汎用タイトル「未組み込み部品の取り付け」は使わず、作業内容に合う具体的な工程名にしてください。"
    )
    assemblyRepairAgent.instruction = sys_prompt
    return context.get("image_parts", []), msg


assemblyRepairAgent = LlmAgent(
    name="AssemblyRepairAgent",
    description="組み立て手順の検証エラーを最小限修正する。",
    model="gemini-3.1-flash-lite",
    instruction="",
    output_key="assemblyManualRepair",
    prompt_builder=build_assembly_repair_prompt,
)

# --- Orchestrator ---

rootAgent = SequentialAgent(
    name="ObjLabOrchestrator",
    description="Assembly Writer、Validation、Repair、Geometry Export、部品作成を統括する。",
    sub_agents=[
        imageJudgementAgent, 
        imageGenerationAgent, 
        assemblyWriterAgent, 
        validationRepairLoopAgent, 
        geometryExporterAgent, 
        geometryRepairAgent,
        applyGeoPatchAgent,
        jointDetailAgent, 
        partsMakingAgent
    ]
)

# Helper for geometry legacy export
def normalize_joint_relationship(value: Any) -> str:
    relationship = str(value or "contact").lower().strip()
    aliases = {
        "sliding": "sliding_guide",
        "slide": "sliding_guide",
        "movable": "movable_clearance",
        "support": "support_contact",
        "alignment": "alignment_only",
        "mount": "hardware_mount",
    }
    return aliases.get(relationship, relationship)


def safe_float(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def find_adjacent_instance_names(draft: dict, instance_id: str) -> list[str]:
    instances = draft.get("part_instances", [])
    id_to_name = {
        str(instance.get("instance_id")): str(instance.get("name") or instance.get("instance_id"))
        for instance in instances
        if instance.get("instance_id")
    }
    names = []
    seen = set()
    for joint in draft.get("joint_candidates", []) or []:
        part_ids = joint.get("part_instance_ids", [])
        if not isinstance(part_ids, list) or instance_id not in part_ids:
            continue
        for part_id in part_ids:
            if part_id == instance_id or part_id not in id_to_name or part_id in seen:
                continue
            seen.add(part_id)
            names.append(id_to_name[part_id])
    return names[:6]


def find_fit_relations(draft: dict, instance_id: str) -> list[dict]:
    valid_relationships = {
        "contact",
        "cutout",
        "hardware_mount",
        "visual_overlap",
        "movable_clearance",
        "sliding_guide",
        "hinge",
        "support_contact",
        "alignment_only",
    }
    instances = draft.get("part_instances", [])
    id_to_name = {
        str(instance.get("instance_id")): str(instance.get("name") or instance.get("instance_id"))
        for instance in instances
        if instance.get("instance_id")
    }
    relations = []
    for joint in draft.get("joint_candidates", []) or []:
        part_ids = joint.get("part_instance_ids", [])
        if not isinstance(part_ids, list) or instance_id not in part_ids:
            continue
        relationship = normalize_joint_relationship(joint.get("relationship"))
        if relationship not in valid_relationships:
            continue
        try:
            overlap_mm = max(0.0, float(joint.get("overlap_mm") or joint.get("allow_overlap_mm") or 0.1))
        except (TypeError, ValueError):
            overlap_mm = 0.1
        for part_id in part_ids:
            if part_id == instance_id or part_id not in id_to_name:
                continue
            relations.append({
                "target": id_to_name[part_id],
                "type": relationship,
                "overlap_mm": overlap_mm,
            })
    return relations[:8]


def assembly_draft_to_legacy(draft: dict) -> Tuple[list, list]:
    definitions = {d["definition_id"]: d for d in draft.get("part_definitions", [])}
    parts = []
    parts3d = []
    instance_id_to_part_id = build_instance_part_id_map(draft)
            
    for inst in draft.get("part_instances", []):
        def_id = inst.get("definition_id")
        definition = definitions.get(def_id)
        if not definition: continue
        
        display_layer = inst.get("display_layer") or definition.get("display_layer")
        if not is_model_display_part(definition, inst): continue
        
        name = inst.get("name") or inst.get("instance_id")
        dims = definition.get("dimensions", {})
        size = [max(float(dims.get(axis, 0.1)), 0.1) for axis in ["x", "y", "z"]]
        
        part_usage = inst.get("part_usage") or definition.get("part_usage")
        shape = definition.get("shape") or definition.get("primitive")
        
        parts.append({
            "instance_id": inst.get("instance_id"),
            "definition_id": def_id,
            "name": name,
            "shape": shape,
            "adjacent": find_adjacent_instance_names(draft, inst.get("instance_id")),
            "material": definition.get("material", "unknown"),
            "part_usage": part_usage,
            "display_layer": display_layer,
            "size": f"幅{size[0]}mm、奥行き{size[1]}mm、高さ{size[2]}mm",
            "shape_note": " / ".join(
                item for item in [
                    str(definition.get("role") or ""),
                    str(inst.get("evidence") or definition.get("evidence") or ""),
                ] if item
            ),
            "confidence": min(
                max(safe_float(definition.get("confidence"), 0.8), 0.0),
                max(safe_float(inst.get("confidence"), 0.8), 0.0),
            )
        })
        
        center = inst.get("transform", {}).get("center", [0, 0, 0])
        parts3d.append({
            "part_id": instance_id_to_part_id.get(inst.get("instance_id"), 1),
            "instance_id": inst.get("instance_id"),
            "definition_id": def_id,
            "name": name,
            "primitive": definition.get("primitive", "box"),
            "material": definition.get("material", "unknown"),
            "center": center,
            "size": size,
            "rotation": inst.get("transform", {}).get("rotation", [0, 0, 0]),
            "part_usage": part_usage,
            "display_layer": display_layer,
            "contacts": find_adjacent_instance_names(draft, inst.get("instance_id")),
            "fit": find_fit_relations(draft, inst.get("instance_id")),
        })
        
    return parts, parts3d


def format_fastener_for_description(fastener: dict) -> str:
    if not isinstance(fastener, dict):
        return ""

    name = str(fastener.get("name") or fastener.get("type") or "接合材").strip()
    size = str(fastener.get("size") or "").strip()
    quantity = fastener.get("quantity", "")
    try:
        quantity_value = int(quantity)
    except (TypeError, ValueError):
        quantity_value = None

    unit = "個"
    fastener_type = str(fastener.get("type") or "").strip().lower()
    if fastener_type in {"screw", "bolt", "nail"} or "ネジ" in name or "ビス" in name or "ボルト" in name:
        unit = "本"
    elif "金具" in name or fastener_type == "bracket":
        unit = "個"
    elif fastener_type in {"adhesive", "glue"} or "接着" in name:
        unit = ""

    size_text = f" {size}" if size else ""
    quantity_text = f" {quantity_value}{unit}" if quantity_value is not None and quantity_value > 0 else ""
    purpose = str(fastener.get("purpose") or "").strip()
    purpose_text = f"（{purpose}）" if purpose else ""
    return f"{name}{size_text}{quantity_text}{purpose_text}".strip()


def enrich_assembly_description(step: dict, part_names: list[str]) -> str:
    description = str(step.get("description") or "").strip()
    additions: list[str] = []

    fasteners = step.get("fasteners") if isinstance(step.get("fasteners"), list) else []
    fastener_labels = [
        label
        for label in (format_fastener_for_description(item) for item in fasteners)
        if label
    ]
    if fastener_labels and not any(label in description for label in fastener_labels):
        additions.append(
            "接合材は"
            + "、".join(fastener_labels)
            + "を使用します。"
        )

    joint_notes = [
        str(note).strip()
        for note in (step.get("joint_notes") if isinstance(step.get("joint_notes"), list) else [])
        if str(note).strip()
    ]
    if joint_notes:
        joined_notes = " ".join(joint_notes)
        if joined_notes not in description:
            additions.append(f"接合上の注意: {joined_notes}")

    if fastener_labels and part_names and not re.search(r"(面|端|木口|内側|外側|上面|下面|側面|前面|背面|天面|底面|左右|上下|前後|合わせ)", description):
        additions.insert(
            0,
            f"{'・'.join(part_names)}の接合面を合わせ、ずれがないことを確認してから固定します。",
        )

    if not additions:
        return description

    if description:
        return f"{description} {' '.join(additions)}"
    return " ".join(additions)


def summarize_fasteners_from_steps(manual_steps: list[dict]) -> list[dict]:
    summary: dict[str, dict] = {}
    for step in manual_steps or []:
        fasteners = step.get("fasteners") if isinstance(step, dict) else None
        if not isinstance(fasteners, list):
            continue
        for fastener in fasteners:
            if not isinstance(fastener, dict):
                continue
            key = "|".join(
                str(fastener.get(field) or "")
                for field in ["catalog_id", "name", "type", "size"]
            )
            if key not in summary:
                summary[key] = {
                    "catalog_id": fastener.get("catalog_id", ""),
                    "name": fastener.get("name", ""),
                    "type": fastener.get("type", ""),
                    "size": fastener.get("size", ""),
                    "quantity": 0,
                }
            try:
                quantity = int(fastener.get("quantity") or 0)
            except (TypeError, ValueError):
                quantity = 0
            summary[key]["quantity"] += max(0, quantity)
    return [
        item
        for item in summary.values()
        if item.get("name") and int(item.get("quantity") or 0) > 0
    ]


def strip_fastener_internal_fields(fasteners: Any) -> list[dict]:
    if not isinstance(fasteners, list):
        return []
    public_fasteners = []
    for fastener in fasteners:
        if not isinstance(fastener, dict):
            continue
        public_fasteners.append({
            key: value
            for key, value in fastener.items()
            if not str(key).startswith("_")
        })
    return public_fasteners


def map_assembly_steps_to_schema(
    manual_steps: list,
    draft: dict,
    hardware_map: dict = None,
    include_instance_fields: bool = False,
) -> dict:
    defs = {d["definition_id"]: d for d in draft.get("part_definitions", [])}
    instances = draft.get("part_instances", [])
    instance_id_to_part_id = build_instance_part_id_map(draft)
            
    name_to_part_id = {}
    name_to_instance_ids = {}
    instance_id_to_name = {}
    valid_instance_ids = set()

    def add_name_mapping(name: str | None, instance_id: str | None, part_id: int | None):
        if not name or not instance_id or not part_id:
            return
        key = str(name).lower().strip()
        if not key:
            return
        name_to_part_id[key] = part_id
        name_to_instance_ids.setdefault(key, [])
        if instance_id not in name_to_instance_ids[key]:
            name_to_instance_ids[key].append(instance_id)

    for inst in instances:
        def_id = inst.get("definition_id")
        inst_name = inst.get("name")
        inst_id = inst.get("instance_id")
        part_id = instance_id_to_part_id.get(inst_id)
        if not part_id:
            continue

        if inst_id:
            valid_instance_ids.add(inst_id)
            instance_id_to_name[inst_id] = inst_name or inst_id
            add_name_mapping(inst_id, inst_id, part_id)
        add_name_mapping(inst_name, inst_id, part_id)
        definition = defs.get(def_id)
        if definition:
            def_name = definition.get("name")
            add_name_mapping(def_name, inst_id, part_id)
            def_id_str = definition.get("definition_id")
            add_name_mapping(def_id_str, inst_id, part_id)
            
    # Add hardware to name_to_part_id
    if hardware_map:
        for hw in hardware_map.values():
            hw_name = hw.get("name", "").lower().strip()
            if hw_name:
                name_to_part_id[hw_name] = hw.get("part_id")
                hw_instance_id = f"hw_inst_{hw.get('part_id')}"
                valid_instance_ids.add(hw_instance_id)
                instance_id_to_part_id[hw_instance_id] = hw.get("part_id")
                instance_id_to_name[hw_instance_id] = hw.get("name", hw_instance_id)
                name_to_instance_ids[hw_name] = [hw_instance_id]

    mapped_steps = []
    completed_instance_ids = []

    def resolve_instance_ids(step: dict) -> list[str]:
        raw_ids = (
            step.get("part_instance_ids_added")
            or step.get("partInstanceIdsAdded")
            or step.get("part_ids_added")
            or []
        )
        resolved = []
        for raw_id in raw_ids:
            raw = str(raw_id).strip()
            if raw in valid_instance_ids and raw not in resolved:
                resolved.append(raw)

        if resolved:
            return resolved

        for p_name in step.get("parts_added", []):
            key = str(p_name).lower().strip()
            candidates = name_to_instance_ids.get(key, [])
            if not candidates:
                for name_key, inst_ids in name_to_instance_ids.items():
                    if key and (key in name_key or name_key in key):
                        candidates = inst_ids
                        break
            for inst_id in candidates:
                if inst_id not in completed_instance_ids and inst_id not in resolved:
                    resolved.append(inst_id)
                    break
        return resolved
    
    for i, step in enumerate(manual_steps):
        step_number = step.get("step") or step.get("step_number") or (i + 1)
        title = step.get("title", "")
        description = step.get("description", "")
        
        part_instance_ids_added = resolve_instance_ids(step)

        parts_added = [
            instance_id_to_name.get(inst_id, inst_id)
            for inst_id in part_instance_ids_added
        ] or step.get("parts_added", [])
        description = enrich_assembly_description(step, parts_added)

        for inst_id in part_instance_ids_added:
            if inst_id not in completed_instance_ids:
                completed_instance_ids.append(inst_id)

        mapped_step = {
            "step_number": int(step_number),
            "title": title,
            "description": description,
            "involved_part_instances": part_instance_ids_added,
            "completed_part_instances": list(completed_instance_ids),
            "parts_added": parts_added,
            "fasteners": strip_fastener_internal_fields(step.get("fasteners", [])),
            "joint_notes": step.get("joint_notes", []),
        }
        if include_instance_fields:
            mapped_step.update({
                "part_instance_ids_added": part_instance_ids_added,
                "completed_instance_ids": list(completed_instance_ids),
                "parts_already_used": step.get("parts_already_used", []),
                "operation_note": step.get("operation_note", ""),
            })
        mapped_steps.append(mapped_step)
        
    return {
        "steps": mapped_steps,
        "fastener_summary": summarize_fasteners_from_steps(manual_steps),
    }
