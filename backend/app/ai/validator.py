from __future__ import annotations

import math
import re
from typing import Any

from app.schemas.ai import AICanvasContext, AIOperation, AllowedAIObjectType

ALLOWED_CREATE_TYPES: frozenset[str] = frozenset(
    {"rectangle", "ellipse", "diamond", "line", "arrow", "text", "sticky", "frame"}
)
ALLOWED_CREATE_KEYS: frozenset[str] = frozenset(
    {
        "x",
        "y",
        "width",
        "height",
        "rotation",
        "fill",
        "stroke",
        "strokeWidth",
        "text",
        "points",
        "opacity",
        "label",
        "groupId",
        "textColor",
        "fontSize",
        "textAlign",
        "fontWeight",
        "fontStyle",
    }
)
ALLOWED_UPDATE_KEYS: frozenset[str] = frozenset(
    {
        "x",
        "y",
        "width",
        "height",
        "rotation",
        "fill",
        "stroke",
        "strokeWidth",
        "text",
        "opacity",
        "label",
        "groupId",
        "textColor",
        "fontSize",
        "textAlign",
        "fontWeight",
        "fontStyle",
    }
)
HEX_COLOR_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")
ALLOWED_TEXT_ALIGNS: frozenset[str] = frozenset({"left", "center", "right"})
ALLOWED_FONT_WEIGHTS: frozenset[str] = frozenset({"normal", "bold"})
ALLOWED_FONT_STYLES: frozenset[str] = frozenset({"normal", "italic"})
ALLOWED_LAYOUT_ARRANGEMENTS: frozenset[str] = frozenset(
    {
        "row",
        "column",
        "grid",
        "radial",
        "align_left",
        "align_center",
        "align_right",
        "align_top",
        "align_middle",
        "align_bottom",
        "distribute_horizontal",
        "distribute_vertical",
    }
)
UNSAFE_MARKUP_RE = re.compile(r"<\s*/?\s*script|javascript:|onerror\s*=|onload\s*=", re.IGNORECASE)

COORD_MIN = -50000.0
COORD_MAX = 50000.0
SIZE_MAX = 5000.0
FONT_SIZE_MIN = 10.0
FONT_SIZE_MAX = 72.0


class AIValidationError(ValueError):
    """Raised when compiled or model-supplied operations fail backend safety checks."""


def _validate_finite(value: Any, name: str, minimum: float, maximum: float) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise AIValidationError(f"Operation field '{name}' must be a number.")
    num = float(value)
    if not math.isfinite(num) or num < minimum or num > maximum:
        raise AIValidationError(f"Operation field '{name}' is out of allowed bounds.")
    return num


def _validate_color(value: Any, name: str) -> str:
    if not isinstance(value, str):
        raise AIValidationError(f"Operation field '{name}' must be a color string.")
    cleaned = value.strip()
    if cleaned == "transparent" or HEX_COLOR_RE.match(cleaned):
        return cleaned
    raise AIValidationError(f"Operation field '{name}' has an unsupported color format.")


def _validate_text(value: Any, name: str, max_len: int = 1000) -> str:
    if not isinstance(value, str):
        raise AIValidationError(f"Operation field '{name}' must be text.")
    if len(value) > max_len:
        raise AIValidationError(f"Operation field '{name}' exceeds maximum length.")
    if UNSAFE_MARKUP_RE.search(value):
        raise AIValidationError(f"Operation field '{name}' contains disallowed markup.")
    return value


def _validate_hex_color(value: Any, name: str) -> str:
    if not isinstance(value, str):
        raise AIValidationError(f"Operation field '{name}' must be a hex color string.")
    cleaned = value.strip()
    if HEX_COLOR_RE.match(cleaned):
        return cleaned
    raise AIValidationError(f"Operation field '{name}' has an unsupported color format.")


def _validate_enum(value: Any, name: str, allowed: frozenset[str]) -> str:
    if not isinstance(value, str) or value not in allowed:
        raise AIValidationError(f"Operation field '{name}' has an unsupported value.")
    return value


def _validate_group_id(value: Any) -> str:
    if not isinstance(value, str):
        raise AIValidationError("Operation field 'groupId' must be text.")
    cleaned = value.strip()
    if not cleaned or len(cleaned) > 200 or UNSAFE_MARKUP_RE.search(cleaned):
        raise AIValidationError("Operation field 'groupId' is invalid.")
    return cleaned


def validate_ai_operations(
    operations: list[AIOperation],
    *,
    canvas_context: AICanvasContext | None,
    max_operations: int,
) -> list[AIOperation]:
    if len(operations) > max_operations:
        raise AIValidationError(
            f"Generated plan exceeded the maximum of {max_operations} operations."
        )

    existing_objects = (
        {obj.id: obj for obj in canvas_context.objects}
        if canvas_context is not None
        else {}
    )
    validated: list[AIOperation] = []

    for op in operations:
        if op.kind == "create":
            if not op.object_id:
                raise AIValidationError("Create operations require an object_id.")
            if op.object_type not in ALLOWED_CREATE_TYPES:
                raise AIValidationError(f"Unsupported object_type '{op.object_type}'.")

            props = dict(op.properties)
            unknown_keys = set(props) - ALLOWED_CREATE_KEYS
            if unknown_keys:
                raise AIValidationError(f"Unsupported create properties: {sorted(unknown_keys)}")

            object_type: AllowedAIObjectType = op.object_type
            x = _validate_finite(props.get("x"), "x", COORD_MIN, COORD_MAX)
            y = _validate_finite(props.get("y"), "y", COORD_MIN, COORD_MAX)
            min_h = 0.0 if object_type in ("line", "arrow") else 1.0
            min_w = 0.0 if object_type in ("line", "arrow") else 1.0
            width = _validate_finite(props.get("width"), "width", min_w, SIZE_MAX)
            height = _validate_finite(props.get("height"), "height", min_h, SIZE_MAX)
            rotation = _validate_finite(props.get("rotation", 0), "rotation", -360.0, 360.0)
            stroke_width = _validate_finite(props.get("strokeWidth", 2), "strokeWidth", 0.0, 24.0)
            fill = _validate_color(props.get("fill", "#FAF9F5"), "fill")
            stroke = _validate_color(props.get("stroke", "#222522"), "stroke")

            clean_props: dict[str, Any] = {
                "x": x,
                "y": y,
                "width": width,
                "height": height,
                "rotation": rotation,
                "fill": fill,
                "stroke": stroke,
                "strokeWidth": stroke_width,
            }

            if "opacity" in props:
                clean_props["opacity"] = _validate_finite(props["opacity"], "opacity", 0.05, 1.0)
            if "text" in props and props["text"] is not None:
                clean_props["text"] = _validate_text(props["text"], "text")
            if "label" in props and props["label"] is not None:
                clean_props["label"] = _validate_text(props["label"], "label", max_len=500)
            if "groupId" in props and props["groupId"] is not None:
                clean_props["groupId"] = _validate_group_id(props["groupId"])
            if "textColor" in props and props["textColor"] is not None:
                clean_props["textColor"] = _validate_hex_color(props["textColor"], "textColor")
            if "fontSize" in props and props["fontSize"] is not None:
                clean_props["fontSize"] = _validate_finite(
                    props["fontSize"], "fontSize", FONT_SIZE_MIN, FONT_SIZE_MAX
                )
            if "textAlign" in props and props["textAlign"] is not None:
                clean_props["textAlign"] = _validate_enum(
                    props["textAlign"], "textAlign", ALLOWED_TEXT_ALIGNS
                )
            if "fontWeight" in props and props["fontWeight"] is not None:
                clean_props["fontWeight"] = _validate_enum(
                    props["fontWeight"], "fontWeight", ALLOWED_FONT_WEIGHTS
                )
            if "fontStyle" in props and props["fontStyle"] is not None:
                clean_props["fontStyle"] = _validate_enum(
                    props["fontStyle"], "fontStyle", ALLOWED_FONT_STYLES
                )

            if object_type in ("line", "arrow"):
                raw_points = props.get("points")
                if not isinstance(raw_points, list) or len(raw_points) != 4:
                    raise AIValidationError("Connectors require 4 finite point coordinates.")
                clean_props["points"] = [
                    _validate_finite(pt, "points", -SIZE_MAX, SIZE_MAX) for pt in raw_points
                ]

            validated.append(
                AIOperation(
                    kind="create",
                    object_id=op.object_id,
                    object_type=object_type,
                    properties=clean_props,
                )
            )
            continue

        if op.kind == "update":
            if not op.object_id:
                raise AIValidationError("Update operations require an object_id.")
            target = existing_objects.get(op.object_id)
            if target is None or target.locked:
                raise AIValidationError("Update target is missing or locked.")

            props = dict(op.properties)
            unknown_keys = set(props) - ALLOWED_UPDATE_KEYS
            if unknown_keys or not props:
                raise AIValidationError("Invalid or empty update properties.")

            clean_props = {}
            for key, val in props.items():
                if key in ("x", "y"):
                    clean_props[key] = _validate_finite(val, key, COORD_MIN, COORD_MAX)
                elif key in ("width", "height"):
                    clean_props[key] = _validate_finite(val, key, 1.0, SIZE_MAX)
                elif key == "rotation":
                    clean_props[key] = _validate_finite(val, key, -360.0, 360.0)
                elif key == "strokeWidth":
                    clean_props[key] = _validate_finite(val, key, 0.0, 24.0)
                elif key == "opacity":
                    clean_props[key] = _validate_finite(val, key, 0.05, 1.0)
                elif key in ("fill", "stroke"):
                    clean_props[key] = _validate_color(val, key)
                elif key == "text":
                    clean_props[key] = _validate_text(val, key)
                elif key == "label":
                    clean_props[key] = _validate_text(val, key, max_len=500)
                elif key == "groupId":
                    if val is None or val == "":
                        clean_props[key] = None
                    else:
                        clean_props[key] = _validate_group_id(val)
                elif key == "textColor":
                    clean_props[key] = _validate_hex_color(val, key)
                elif key == "fontSize":
                    clean_props[key] = _validate_finite(val, key, FONT_SIZE_MIN, FONT_SIZE_MAX)
                elif key == "textAlign":
                    clean_props[key] = _validate_enum(val, key, ALLOWED_TEXT_ALIGNS)
                elif key == "fontWeight":
                    clean_props[key] = _validate_enum(val, key, ALLOWED_FONT_WEIGHTS)
                elif key == "fontStyle":
                    clean_props[key] = _validate_enum(val, key, ALLOWED_FONT_STYLES)

            validated.append(
                AIOperation(kind="update", object_id=op.object_id, properties=clean_props)
            )
            continue

        if op.kind == "delete":
            if not op.object_id:
                raise AIValidationError("Delete operations require an object_id.")
            target = existing_objects.get(op.object_id)
            if target is None or target.locked:
                raise AIValidationError("Delete target is missing or locked.")
            validated.append(AIOperation(kind="delete", object_id=op.object_id, properties={}))
            continue

        if op.kind == "layout":
            positions = op.properties.get("positions")
            object_ids = op.properties.get("object_ids")
            arrangement = op.properties.get("arrangement", "grid")
            if arrangement not in ALLOWED_LAYOUT_ARRANGEMENTS:
                raise AIValidationError("Unsupported layout arrangement.")
            if not isinstance(object_ids, list) or not isinstance(positions, dict):
                raise AIValidationError("Layout operations require object_ids and positions.")
            clean_positions: dict[str, dict[str, float]] = {}
            for oid in object_ids:
                if not isinstance(oid, str):
                    raise AIValidationError("Layout object_ids must be strings.")
                target = existing_objects.get(oid)
                if target is None or target.locked:
                    raise AIValidationError("Layout target is missing or locked.")
                coord = positions.get(oid)
                if not isinstance(coord, dict):
                    raise AIValidationError("Missing layout coordinate entry.")
                clean_positions[oid] = {
                    "x": _validate_finite(coord.get("x"), "x", COORD_MIN, COORD_MAX),
                    "y": _validate_finite(coord.get("y"), "y", COORD_MIN, COORD_MAX),
                }
            validated.append(
                AIOperation(
                    kind="layout",
                    properties={
                        "arrangement": arrangement,
                        "object_ids": list(clean_positions.keys()),
                        "positions": clean_positions,
                    },
                )
            )

    return validated
