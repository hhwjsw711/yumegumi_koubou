import json
import re
from typing import Any


def normalize_user_context(user_context: dict | None) -> dict:
    user_context = user_context if isinstance(user_context, dict) else {}
    available_tools = user_context.get("available_tools") or user_context.get("availableTools") or []
    if not isinstance(available_tools, list):
        available_tools = []
    valid_tools = {"drill", "driver", "saw", "router", "chisel", "clamp", "pocket_hole_jig", "none"}
    normalized_tools = [str(tool) for tool in available_tools if str(tool) in valid_tools]
    if not normalized_tools:
        normalized_tools = ["drill", "driver", "saw", "clamp"]
    environment = str(user_context.get("environment") or "indoor_dry")
    if environment not in {"indoor_dry", "indoor_humid", "outdoor", "unknown"}:
        environment = "indoor_dry"
    return {
        "available_tools": normalized_tools,
        "environment": environment,
    }


def get_lite_fastener_catalog(user_context: dict | None = None) -> list[dict]:
    context = normalize_user_context(user_context)
    outdoor = context.get("environment") in {"outdoor", "indoor_humid"}
    screw_material = "stainless_or_coated_steel" if outdoor else "steel"
    bracket_material = "stainless_or_coated_steel" if outdoor else "steel"
    hinge_material = "stainless_steel" if outdoor else "steel_or_brass"
    return [
        {"id": "wood_screw_3_1x25", "type": "screw", "name": "木ネジ", "size": "3.1x25mm", "material": screw_material, "use": "薄板・軽量背板・小物固定"},
        {"id": "wood_screw_3_5x32", "type": "screw", "name": "木ネジ", "size": "3.5x32mm", "material": screw_material, "use": "12〜18mm板の軽中荷重固定"},
        {"id": "wood_screw_3_8x38", "type": "screw", "name": "木ネジ", "size": "3.8x38mm", "material": screw_material, "use": "18mm前後の板材・箱物固定"},
        {"id": "wood_screw_4_2x50", "type": "screw", "name": "木ネジ", "size": "4.2x50mm", "material": screw_material, "use": "フレーム・脚・桟の中荷重固定"},
        {"id": "wood_screw_4_8x65", "type": "screw", "name": "木ネジ", "size": "4.8x65mm", "material": screw_material, "use": "厚めの桟・脚・フレーム固定"},
        {"id": "pocket_screw_32", "type": "pocket_screw", "name": "ポケットホールビス", "size": "32mm", "material": screw_material, "use": "19mm材の隠し斜め固定"},
        {"id": "bolt_m4x25", "type": "bolt", "name": "六角穴付きボルト", "size": "M4x25mm", "material": "stainless_steel" if outdoor else "steel", "use": "小型金具・取っ手固定"},
        {"id": "bolt_m5x40", "type": "bolt", "name": "六角穴付きボルト", "size": "M5x40mm", "material": "stainless_steel" if outdoor else "steel", "use": "小型家具・金具固定"},
        {"id": "bolt_m6x50", "type": "bolt", "name": "家具用連結ボルト", "size": "M6x50mm", "material": "stainless_steel" if outdoor else "steel", "use": "分解可能な家具フレーム"},
        {"id": "bolt_m6x70", "type": "bolt", "name": "家具用連結ボルト", "size": "M6x70mm", "material": "stainless_steel" if outdoor else "steel", "use": "厚材・脚・幕板の分解接合"},
        {"id": "bolt_m8x80", "type": "bolt", "name": "家具用連結ボルト", "size": "M8x80mm", "material": "stainless_steel" if outdoor else "steel", "use": "高荷重フレーム・ベンチ・大型家具"},
        {"id": "insert_nut_m6", "type": "insert_nut", "name": "鬼目ナット", "size": "M6", "material": "zinc_or_steel", "use": "分解可能な木材接合"},
        {"id": "nut_m4", "type": "nut", "name": "六角ナット", "size": "M4", "material": "stainless_steel" if outdoor else "steel", "use": "M4ボルトの固定"},
        {"id": "nut_m5", "type": "nut", "name": "六角ナット", "size": "M5", "material": "stainless_steel" if outdoor else "steel", "use": "M5ボルトの固定"},
        {"id": "nut_m6", "type": "nut", "name": "六角ナット", "size": "M6", "material": "stainless_steel" if outdoor else "steel", "use": "M6ボルトの固定"},
        {"id": "washer_m4", "type": "washer", "name": "平ワッシャー", "size": "M4", "material": "stainless_steel" if outdoor else "steel", "use": "M4ボルト締結部の座面保護"},
        {"id": "washer_m5", "type": "washer", "name": "平ワッシャー", "size": "M5", "material": "stainless_steel" if outdoor else "steel", "use": "M5ボルト締結部の座面保護"},
        {"id": "washer_m6", "type": "washer", "name": "平ワッシャー", "size": "M6", "material": "stainless_steel" if outdoor else "steel", "use": "M6ボルト締結部の座面保護"},
        {"id": "l_bracket_25", "type": "bracket", "name": "L字金具", "size": "25x25mm", "material": bracket_material, "use": "小物・軽量補助固定"},
        {"id": "l_bracket_40", "type": "bracket", "name": "L字金具", "size": "40x40mm", "material": bracket_material, "use": "棚・箱物の補助固定"},
        {"id": "l_bracket_50", "type": "bracket", "name": "L字金具", "size": "50x50mm", "material": bracket_material, "use": "中型棚・箱物の補助固定"},
        {"id": "corner_bracket_50", "type": "bracket", "name": "コーナーブロック/補強金具", "size": "50mm class", "material": "stainless_or_coated_steel" if outdoor else "steel_or_wood", "use": "脚・フレーム角の補強"},
        {"id": "drawer_slide_200", "type": "drawer_slide", "name": "引き出しスライドレール", "size": "200mm", "material": "zinc_plated_steel", "use": "浅い小型引き出し"},
        {"id": "drawer_slide_light_250", "type": "drawer_slide", "name": "引き出しスライドレール", "size": "250mm light-duty", "material": "zinc_plated_steel", "use": "小型引き出し"},
        {"id": "drawer_slide_300", "type": "drawer_slide", "name": "引き出しスライドレール", "size": "300mm", "material": "zinc_plated_steel", "use": "一般的な引き出し"},
        {"id": "drawer_slide_350", "type": "drawer_slide", "name": "引き出しスライドレール", "size": "350mm", "material": "zinc_plated_steel", "use": "やや奥行きのある引き出し"},
        {"id": "drawer_slide_400", "type": "drawer_slide", "name": "引き出しスライドレール", "size": "400mm", "material": "zinc_plated_steel", "use": "奥行きのある引き出し"},
        {"id": "hinge_butt_38", "type": "hinge", "name": "平丁番", "size": "38mm", "material": hinge_material, "use": "小型扉・蓋"},
        {"id": "hinge_butt_50", "type": "hinge", "name": "平丁番", "size": "50mm", "material": hinge_material, "use": "小型扉・蓋"},
        {"id": "hinge_butt_65", "type": "hinge", "name": "平丁番", "size": "65mm", "material": hinge_material, "use": "中型扉"},
        {"id": "wood_glue_indoor", "type": "adhesive", "name": "木工用接着剤", "size": "indoor", "material": "pva", "use": "屋内乾燥環境の補助接着"},
        {"id": "wood_glue_water_resistant", "type": "adhesive", "name": "耐水木工用接着剤", "size": "water-resistant", "material": "water_resistant_pva_or_pu", "use": "湿気・屋外寄りの補助接着"},
    ]


def normalize_fasteners(fasteners: Any, user_context: dict | None = None) -> list[dict]:
    if not isinstance(fasteners, list):
        return []
    catalog = get_lite_fastener_catalog(user_context)
    catalog_by_id = {item["id"]: item for item in catalog}
    normalized = []
    for item in fasteners:
        if not isinstance(item, dict):
            continue
        validation_warnings = []
        raw_type = str(item.get("type") or "").lower()
        raw_name = str(item.get("name") or "")
        if "dowel" in raw_type or "ダボ" in raw_name:
            continue
        catalog_id = str(item.get("catalog_id") or item.get("catalogId") or "").strip()
        catalog_item = catalog_by_id.get(catalog_id)
        if not catalog_id:
            validation_warnings.append("fastener_catalog_id_missing")
        elif not catalog_item:
            validation_warnings.append("fastener_catalog_id_unknown")
        if not catalog_item:
            raw_size = str(item.get("size") or "")
            catalog_item = next(
                (
                    candidate for candidate in catalog
                    if (raw_type and candidate["type"] == raw_type)
                    and (not raw_size or candidate["size"] == raw_size)
                ),
                None,
            )
        elif (
            str(item.get("type") or "") != str(catalog_item.get("type") or "")
            or str(item.get("name") or "") != str(catalog_item.get("name") or "")
            or str(item.get("size") or "") != str(catalog_item.get("size") or "")
        ):
            validation_warnings.append("fastener_catalog_value_mismatch")
        if not catalog_item:
            catalog_item = catalog[-1] if "adhesive" in raw_type or "接着" in raw_name else catalog[1]
        quantity = item.get("quantity", 1)
        try:
            quantity = max(1, int(quantity))
        except (TypeError, ValueError):
            quantity = 1
            validation_warnings.append("fastener_quantity_invalid")
        suitability = item.get("suitability") if isinstance(item.get("suitability"), dict) else {}
        if not suitability.get("strength") or not (suitability.get("size_fit") or suitability.get("sizeFit")) or not suitability.get("reason"):
            validation_warnings.append("fastener_suitability_missing")
        normalized_item = {
            "catalog_id": catalog_item["id"],
            "name": catalog_item["name"],
            "type": catalog_item["type"],
            "size": catalog_item["size"],
            "quantity": quantity,
            "purpose": str(item.get("purpose") or catalog_item.get("use") or "固定"),
            "note": str(item.get("note") or ""),
            "suitability": {
                "strength": str(suitability.get("strength") or "ok"),
                "size_fit": str(suitability.get("size_fit") or suitability.get("sizeFit") or "ok"),
                "reason": str(suitability.get("reason") or "カタログ内の接合材を使用し、部品サイズに対して過度に長い指定を避ける"),
            },
        }
        if validation_warnings:
            normalized_item["_validation_warnings"] = sorted(set(validation_warnings))
        normalized.append(normalized_item)
    return normalized


def parse_size_triplet_mm(value: Any) -> list[float] | None:
    text = str(value or "")
    matches = re.findall(r"([0-9]+(?:\.[0-9]+)?)\s*(mm|cm)?", text, re.IGNORECASE)
    values = []
    for raw_number, raw_unit in matches:
        number = float(raw_number)
        unit = str(raw_unit or "mm").lower()
        values.append(number * 10 if unit == "cm" else number)
    return values[:3] if len(values) >= 3 else None


def parse_fastener_length_mm(value: Any) -> float | None:
    text = str(value or "").lower()
    matches = re.findall(r"([0-9]+(?:\.[0-9]+)?)\s*(mm|cm)?", text)
    values = []
    for raw_number, raw_unit in matches:
        number = float(raw_number)
        unit = str(raw_unit or "mm").lower()
        values.append(number * 10 if unit == "cm" else number)
    return max(values) if values else None


def parse_metric_size(value: Any) -> str:
    match = re.search(r"\bM\s*([0-9]+)(?=[^0-9]|$)", str(value or ""), re.IGNORECASE)
    return f"M{match.group(1)}" if match else ""


def part_dimensions_mm(part: dict | None) -> list[float] | None:
    if not isinstance(part, dict):
        return None
    parsed = parse_size_triplet_mm(part.get("size"))
    if parsed:
        return parsed
    dimensions = part.get("dimensions") if isinstance(part.get("dimensions"), dict) else {}
    values = []
    for axis in ["x", "y", "z"]:
        try:
            value = float(dimensions.get(axis, 0))
        except (TypeError, ValueError):
            return None
        if value <= 0:
            return None
        values.append(value)
    return values if len(values) == 3 else None


def validate_assembly_fasteners(
    step: dict,
    index: int,
    parts_by_id: dict[str, dict],
    cumulative_ids: set[str],
    user_context: dict | None = None,
) -> list[dict]:
    errors = []
    fasteners = step.get("fasteners") if isinstance(step.get("fasteners"), list) else []
    catalog = get_lite_fastener_catalog(user_context)
    catalog_by_id = {str(item.get("id")): item for item in catalog}

    added_ids = [
        str(inst_id)
        for inst_id in (step.get("part_instance_ids_added") if isinstance(step.get("part_instance_ids_added"), list) else [])
        if str(inst_id) in parts_by_id
    ]
    related_ids = list(dict.fromkeys([*cumulative_ids, *added_ids]))
    related_parts = [parts_by_id[inst_id] for inst_id in related_ids if inst_id in parts_by_id]
    related_dimensions = [dims for dims in (part_dimensions_mm(part) for part in related_parts) if dims]
    min_thickness = min((min(dims) for dims in related_dimensions), default=None)
    max_dimension = max((max(dims) for dims in related_dimensions), default=None)

    text = json.dumps(
        {
            "title": step.get("title"),
            "description": step.get("description"),
            "parts_added": step.get("parts_added"),
            "joint_notes": step.get("joint_notes"),
        },
        ensure_ascii=False,
    ).lower()
    likely_structural = bool(
        re.search(
            r"脚|leg|frame|フレーム|柱|支柱|棚|shelf|座面|seat|天板|top|側板|side|底板|bottom|背板|back|荷重|強度|固定|取り付け|取付",
            text,
        )
    )
    has_adhesive = False
    has_mechanical = False
    metric_counts: dict[str, dict[str, int]] = {}

    for fastener_index, item in enumerate(fasteners):
        if not isinstance(item, dict):
            errors.append({
                "code": "fastener_invalid",
                "index": index,
                "fastenerIndex": fastener_index,
                "message": "fasteners[] must be an object",
            })
            continue

        catalog_id = str(item.get("catalog_id") or item.get("catalogId") or "").strip()
        fastener_type = str(item.get("type") or "").strip().lower()
        name = str(item.get("name") or "").strip()
        size = str(item.get("size") or "").strip()
        label = " ".join(part for part in [name or fastener_type or "接合材", size] if part)
        catalog_item = catalog_by_id.get(catalog_id)
        quantity = item.get("quantity")
        try:
            quantity_number = int(quantity)
        except (TypeError, ValueError):
            quantity_number = 0

        for warning_code in item.get("_validation_warnings", []) if isinstance(item.get("_validation_warnings"), list) else []:
            errors.append({
                "code": str(warning_code),
                "index": index,
                "fastenerIndex": fastener_index,
                "catalog_id": catalog_id,
                "label": label,
                "message": "正規化前の接合部品指定に不備があったため、LLMで明示的に修正する",
            })

        if quantity_number <= 0:
            errors.append({
                "code": "fastener_quantity_invalid",
                "index": index,
                "fastenerIndex": fastener_index,
                "catalog_id": catalog_id,
                "label": label,
                "message": "fasteners[].quantity must be a positive integer",
            })

        if not catalog_id:
            errors.append({
                "code": "fastener_catalog_id_missing",
                "index": index,
                "fastenerIndex": fastener_index,
                "label": label,
                "message": "fasteners[].catalog_id must be selected from fastener_catalog",
            })
        elif not catalog_item:
            errors.append({
                "code": "fastener_catalog_id_unknown",
                "index": index,
                "fastenerIndex": fastener_index,
                "catalog_id": catalog_id,
                "label": label,
                "message": "fasteners[].catalog_id is not in fastener_catalog",
            })
        else:
            if str(item.get("type") or "") != str(catalog_item.get("type") or ""):
                errors.append({
                    "code": "fastener_catalog_type_mismatch",
                    "index": index,
                    "fastenerIndex": fastener_index,
                    "catalog_id": catalog_id,
                    "expected_type": catalog_item.get("type"),
                    "actual_type": item.get("type"),
                    "message": "fasteners[].type must match fastener_catalog",
                })
            if str(item.get("name") or "") != str(catalog_item.get("name") or ""):
                errors.append({
                    "code": "fastener_catalog_name_mismatch",
                    "index": index,
                    "fastenerIndex": fastener_index,
                    "catalog_id": catalog_id,
                    "expected_name": catalog_item.get("name"),
                    "actual_name": item.get("name"),
                    "message": "fasteners[].name must match fastener_catalog",
                })
            if str(item.get("size") or "") != str(catalog_item.get("size") or ""):
                errors.append({
                    "code": "fastener_catalog_size_mismatch",
                    "index": index,
                    "fastenerIndex": fastener_index,
                    "catalog_id": catalog_id,
                    "expected_size": catalog_item.get("size"),
                    "actual_size": item.get("size"),
                    "message": "fasteners[].size must match fastener_catalog",
                })

        is_adhesive = bool(re.search(r"adhesive|glue|接着|ボンド", f"{fastener_type} {name}".lower()))
        is_mechanical = bool(re.search(r"screw|pocket_screw|bolt|bracket|hinge|slide|rail|nut|washer|ネジ|ビス|ボルト|金具|丁番|蝶番|レール", f"{fastener_type} {name}".lower()))
        has_adhesive = has_adhesive or is_adhesive
        has_mechanical = has_mechanical or is_mechanical

        if not is_adhesive and not size:
            errors.append({
                "code": "fastener_size_missing",
                "index": index,
                "fastenerIndex": fastener_index,
                "catalog_id": catalog_id,
                "label": label,
                "message": "接着剤以外の接合材にはsizeが必要",
            })

        suitability = item.get("suitability") if isinstance(item.get("suitability"), dict) else {}
        if not suitability.get("strength") or not (suitability.get("size_fit") or suitability.get("sizeFit")) or not suitability.get("reason"):
            errors.append({
                "code": "fastener_suitability_missing",
                "index": index,
                "fastenerIndex": fastener_index,
                "catalog_id": catalog_id,
                "label": label,
                "message": "強度面と部品サイズ面の妥当性説明が必要",
            })

        length_mm = parse_fastener_length_mm(size)
        if length_mm and min_thickness and re.search(r"screw|pocket_screw|nail|ネジ|ビス|釘", f"{fastener_type} {name}".lower()):
            if length_mm > min_thickness * 4:
                errors.append({
                    "code": "fastener_size_suspicious",
                    "index": index,
                    "fastenerIndex": fastener_index,
                    "catalog_id": catalog_id,
                    "label": label,
                    "length_mm": length_mm,
                    "min_thickness_mm": min_thickness,
                    "message": "部品厚に対して接合材が長すぎる可能性があるため、サイズ根拠を見直す",
                })
            if likely_structural and length_mm < min_thickness * 1.2:
                errors.append({
                    "code": "fastener_size_too_short",
                    "index": index,
                    "fastenerIndex": fastener_index,
                    "catalog_id": catalog_id,
                    "label": label,
                    "length_mm": length_mm,
                    "min_thickness_mm": min_thickness,
                    "message": "構造固定に対して接合材が短すぎる可能性があるため、サイズ根拠を見直す",
                })

        if fastener_type in {"drawer_slide"} and length_mm and max_dimension and length_mm > max_dimension * 1.1:
            errors.append({
                "code": "fastener_slide_too_long",
                "index": index,
                "fastenerIndex": fastener_index,
                "catalog_id": catalog_id,
                "label": label,
                "length_mm": length_mm,
                "max_related_dimension_mm": max_dimension,
                "message": "スライドレール長が関連部品寸法に対して長すぎる可能性がある",
            })

        if likely_structural and fastener_type in {"screw", "pocket_screw", "bolt", "bracket"} and quantity_number == 1:
            errors.append({
                "code": "fastener_quantity_suspicious",
                "index": index,
                "fastenerIndex": fastener_index,
                "catalog_id": catalog_id,
                "label": label,
                "quantity": quantity_number,
                "message": "構造固定の接合材数量が少なすぎる可能性があるため、必要本数を見直す",
            })

        metric = parse_metric_size(size)
        if metric:
            metric_counts.setdefault(metric, {})
            metric_counts[metric][fastener_type] = metric_counts[metric].get(fastener_type, 0) + max(quantity_number, 0)

    if likely_structural and has_adhesive and not has_mechanical:
        errors.append({
            "code": "fastener_glue_only_structural",
            "index": index,
            "message": "強度が必要な工程で接着剤だけにしている可能性があるため、ビス・ボルト・金具などの併用を検討する",
        })

    for metric, counts in metric_counts.items():
        bolt_count = counts.get("bolt", 0)
        if bolt_count <= 0:
            continue
        washer_count = counts.get("washer", 0)
        nut_count = counts.get("nut", 0)
        insert_count = counts.get("insert_nut", 0)
        if washer_count and washer_count < bolt_count:
            errors.append({
                "code": "fastener_washer_quantity_mismatch",
                "index": index,
                "metric": metric,
                "bolt_quantity": bolt_count,
                "washer_quantity": washer_count,
                "message": "ワッシャー数量が同じ径のボルト数量より少ない",
            })
        if nut_count and nut_count < bolt_count:
            errors.append({
                "code": "fastener_nut_quantity_mismatch",
                "index": index,
                "metric": metric,
                "bolt_quantity": bolt_count,
                "nut_quantity": nut_count,
                "message": "ナット数量が同じ径のボルト数量より少ない",
            })
        if not nut_count and not insert_count and re.search(r"ナット|nut|貫通|通し", text):
            errors.append({
                "code": "fastener_bolt_counterpart_missing",
                "index": index,
                "metric": metric,
                "bolt_quantity": bolt_count,
                "message": "ボルト締結の相手側としてナットまたは鬼目ナットが必要か確認する",
            })

    return errors

