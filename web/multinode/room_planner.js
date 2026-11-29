import { groupTouchingWindows } from "./room_window_groups.js";
import { floorContains, validFloorContour, clipFloorSegment, clipSlabContour } from "./room_floor_contour.js";
import { carpetGeometry } from "./room_furniture_extras.js";
import { RoomPlanFurnitureView } from "./room_plan_furniture.js?build=20261024-plan-opacity";
import { attachRoomInfo } from "./room_info.js?build=20261128-single-shortcuts";
import { RoomTransform } from "./room_transform.js?build=20261023-camera-world-y";
import { RoomSelectionOutline } from "./room_selection_outline.js";
import { consumeEditorHistoryShortcut } from "./editor_history_shortcut.js";
import { curtainPanels, curtainGeometry, curtainNicheStrips } from "./room_curtains.js?build=20261023-kitchen-niche";
import { cameraPlanProjection, cameraPlanRotationHandles, rotateCameraPose } from "./room_camera_plan.js?build=20261023-camera-world-y";
import { studioIcon, selectedIconSvg } from "./studio_icons.js";
import { ROOM_TOOL_ICONS } from "./room_icons.js?build=20261023-poster";
import { furnitureColors, restoreFurnitureColors } from "./room_furniture_materials.js";
import { kitchenFootprint, kitchenBounds, migrateKitchen } from "./room_kitchen.js";
import { requestEditorValue } from "./input_dialog.js";
import { attachLocalization, translate } from './localization.js';
import { catalog as furnitureCatalog, buildModel as buildFurnitureModel, furnitureOptions, furnitureDimensions, furnitureMinimums, furnitureThumbnails } from "./room_furniture.js?build=20261024-poster-default";
import { app } from "../../../scripts/app.js";
import { api } from "../../../scripts/api.js";
import { forwardDomWheelToGraph } from "./rms_dom_wheel_helper.js";
import { inputAssetViewUrl } from "./rms_input_asset.js";
import { formatImageDimensions, outputDimensionsForRoom } from "./rms_dimensions.js";
import { snapDimensions } from "./canvas_snap.js";
import { ensurePhosphorStyles, phosphorIcon } from "./phosphor_icons.js";
console.warn("%c[Multinode RoomPlanner Internal] BUILD 2026-07-20T-camera-panel-unified", "background:#7fc98a;color:#000;padding:2px 6px;font-weight:bold;");

// ═══════════════════════════════════════════════════════════════
// 1. Three.js loader
//    Priority: Multinode's bundled vendor → CDN fallback
// ═══════════════════════════════════════════════════════════════
const RP3D_FLOOR_PATTERNS = ["plain", "tile", "parquet", "herringbone", "chevron", "deck"];
const RP3D_FURNITURE_COLORS = [
    ["chair", "Chair color", "chair"], ["armchair", "Armchair color", "armchair"],
    ["sofa", "Sofa color", "sofa"], ["bed", "Bed color", "bed"],
    ["table", "Table color", "table"], ["coffeeTable", "Coffee table color", "coffeeTable"],
    ["cabinet", "Sideboard color", "cabinet"], ["wardrobe", "Wardrobe color", "wardrobe"],
    ["shelf", "Shelf color", "shelf"], ["tv", "TV color", "tv"],
    ["rug", "Carpet color", "rug"], ["poster", "Poster color", "poster"],
    ["box", "Box color", "box"], ["cylinder", "Cylinder color", "cylinder"], ["kitchenBody", "Kitchen color", "kitchen"],
    ["kitchenTop", "Kitchen worktop color", "worktop"],
    ["floorLamp", "Floor lamp shade color", "floorLamp"], ["tableLamp", "Table lamp shade color", "tableLamp"],
    ["chandelier", "Chandelier shade color", "chandelier"],
    ["floorLampBase", "Floor lamp base color", "floorLamp"], ["tableLampBase", "Table lamp base color", "tableLamp"],
    ["chandelierMount", "Chandelier suspension color", "chandelier"],
];
// Placement and color panels share their categories, labels and row order.
const RP3D_PRIMITIVE_GROUPS = [
    { id: "furniture", label: "Furniture", items: [
        ["sofa", "Sofa"], ["coffeeTable", "Coffee Table"],
        ["table", "Table"], ["chair", "Chair"],
        ["armchair", "Armchair"], ["bed", "Bed"],
        ["kitchen", "Kitchen", "kitchenBody", "kitchenTop"], ["cabinet", "Sideboards"],
        ["wardrobe", "Wardrobe"], ["shelf", "Shelf"],
        ["cylinder", "Cylinder"], ["box", "Box"],
    ] },
    { id: "lighting", label: "Lighting", items: [
        ["floorLamp", "Floor lamp", "floorLamp", "floorLampBase"],
        ["tableLamp", "Table lamp", "tableLamp", "tableLampBase"],
        ["chandelier", "Chandelier", "chandelier", "chandelierMount"],
    ] },
    { id: "decor", label: "Decor", items: [
        ["rug", "Carpet"], ["tv", "TV"], ["poster", "Poster"],
    ] },
];
function rp3dColorField(id, label, shortLabel, icon, value, hint = label, secondary = null) {
    const swatch=(id,label,value)=>`<button class="rp-color rp-color-trigger" type="button" data-color-target="${id}" data-color-label="${label}" aria-label="${label}" title="${label}"></button>
        <input id="${id}" type="color" value="${value}" class="rp-color-input" tabindex="-1" aria-hidden="true">`;
    return `<div class="rp-color-field${secondary ? " rp-color-pair" : ""}">
        <span class="rp-lbl rp-color-label" title="${hint}">${ROOM_TOOL_ICONS[icon] || phosphorIcon(icon === "tv" ? "television" : "cube")}<span>${shortLabel}</span></span>
        ${secondary ? swatch(secondary.id,secondary.label,secondary.value) : ""}
        ${swatch(id,label,value)}
    </div>`;
}

function rp3dFurnitureColorField(kind, shortLabel, secondaryKind = null) {
    const [, label, icon] = RP3D_FURNITURE_COLORS.find(([key]) => key === kind);
    const secondary=secondaryKind ? {id:`rp-${secondaryKind}-color`,label:RP3D_FURNITURE_COLORS.find(([key])=>key===secondaryKind)[1],value:furnitureColors[secondaryKind]} : null;
    return rp3dColorField(`rp-${kind}-color`, label, shortLabel, icon, furnitureColors[kind],label,secondary);
}

let _THREE = null;
let _OC    = null;

function rp3dIntOr(value, fallback) {
    const parsed = parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : fallback;
}

async function ensureThree() {
    if (_THREE) return true;

    const localThree = new URL("./vendor/three/three.mjs", import.meta.url).href;
    const localOrbitControls = new URL("./vendor/three/examples/jsm/controls/OrbitControls.mjs", import.meta.url).href;

    const SOURCES = [
        // Bundled with Room Planner 3D - works offline and without other custom nodes
        [
            localThree,
            localOrbitControls,
        ],
        // CDN fallback
        [
            "https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js",
            "https://cdn.jsdelivr.net/npm/three@0.165.0/examples/jsm/controls/OrbitControls.js",
        ],
    ];

    for (const [threeUrl, ocUrl] of SOURCES) {
        try {
            const mod = await import(threeUrl);
            const oc  = await import(ocUrl);
            if (!mod || !oc?.OrbitControls) continue;
            _THREE = mod;
            _OC    = oc.OrbitControls;
            console.log("[RoomPlanner3D] Three.js loaded from:", threeUrl);
            return true;
        } catch (e) {
            console.warn("[RoomPlanner3D] Source failed:", threeUrl, e.message);
        }
    }

    console.error("[RoomPlanner3D] All Three.js sources failed.");
    return false;
}

let _activeEditor = null;
// Module cache-busting imports create a new module scope. Keep the active
// editor on globalThis as well, so a newly loaded revision can close a stale
// editor created by an earlier revision instead of stacking its DOM on top.
const RP3D_ACTIVE_EDITOR_KEY = "__rmsMultinodeRoomActiveEditor";
// Embedded editors are owned by their individual Multinode bridge host. A
// global singleton would make opening one Room 3D editor close an unrelated
// Multinode editor, while a module-local WeakMap would not survive a
// cache-busted import. Keeping the owner on the host solves both cases.
const RP3D_EMBEDDED_EDITOR_KEY = "__rmsMultinodeRoomEmbeddedEditor";
const RP3D_EMBEDDED_HOST_CLASS = "rms-multinode-room-shadow-host";
const RP3D_STYLE_ID = "rms-multinode-room-planner-styles";

function rp3dSyncSliderFill(input) {
    const min = Number(input.min || 0), max = Number(input.max || 100);
    const fill = max > min ? (Number(input.value) - min) / (max - min) * 100 : 0;
    input.style.setProperty("--cs-fill", `${Math.max(0, Math.min(100, fill))}%`);
}

const RP3D_CAMERA_ASPECTS = {
    "16:9": { w: 16, h: 9 },
    "4:3":  { w: 4,  h: 3 },
    "1:1":  { w: 1,  h: 1 },
    "3:4":  { w: 3,  h: 4 },
    "9:16": { w: 9,  h: 16 },
};
const RP3D_CAMERA_FOCALS = [15, 25, 35, 45];
const RP3D_PLAN_BG = 0x2c2e32;
const RP3D_UI_BG = 0x1c1e22;
const RP3D_FURNITURE_PRESETS = {
    floorLamp: { label: "Floor lamp", w: 500, d: 500, h: 1500 },
    tableLamp: { label: "Table lamp", w: 400, d: 400, h: 650 },
    chandelier: { label: "Chandelier", w: 650, d: 650, h: 400 },
    chair:       { label: "Chair",        w: 450,  d: 450,  h: 850, seatH: 500 },
    table:       { label: "Table",        w: 900,  d: 900,  h: 730 },
    bed:         { label: "Bed",          w: 1600, d: 2100, h: 500 },
    armchair:    { label: "Armchair", w: 800, d: 750, h: 900 },
    cabinet:     { label: "Sideboard", w: 1600, d: 450, h: 750 },
    tv:          { label: "TV", w: 1320, d: 45, h: 760 },
    rug:         { label: "Carpet", w: 2400, d: 1600, h: 12 },
    poster:      { label: "Poster", w: 25, d: 1800, h: 1400, z: 1150 },
    shelf:       { label: "Shelf", w: 1000, d: 400, h: 1800 },
    coffeeTable: { label: "Coffee Table", w: 450,  d: 450,  h: 450 },
    wardrobe:    { label: "Wardrobe", w: 2400, d: 600, h: 2400 },
    kitchen:     { label: "Kitchen", w: 2420, d: 652, h: 2195 },
    sofa:        { label: "Sofa",         w: 2000, d: 700,  h: 900, seatH: 500 },
};
const RP3D_SELECT_COLOR = "#7fc98a";
const RMS_NODE_CLASS_NAMES = new Set(["RoomPlanner3D", "RMSRoomPlanner3D"]);
const RMS_NODE_PREVIEW_COLOR = "#1c1e22";
const RP3D_FACING_KINDS = new Set(["sofa", "chair", "armchair", "bed", "shelf", "tv"]);
const RMS_NODE_PREVIEW_BORDER_COLOR = "#353535";

/* Parse "#rrggbb" / "#rgb" / "rgb(r,g,b)" / "rgba(...)" → 0xRRGGBB int. Used to
 * read CSS theme variables (--col, --card …) and feed them to THREE.js. */
function _parseCssColorToHex(str) {
    if (!str) return null;
    const s = String(str).trim();
    if (s.startsWith("#")) {
        let h = s.slice(1);
        if (h.length === 3) h = h.split("").map((c) => c + c).join("");
        if (h.length !== 6) return null;
        const n = parseInt(h, 16);
        return Number.isFinite(n) ? n : null;
    }
    const m = s.match(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
    if (m) return ((+m[1]) << 16) | ((+m[2]) << 8) | (+m[3]);
    return null;
}

function rp3dRectIndexAtPoint(rects, point, preferredAxis = null, fallbackIndex = 0) {
    if (!Array.isArray(rects) || !rects.length) return -1;
    const x = Number(point?.x);
    const y = Number(point?.y);
    const fallback = Math.max(0, Math.min(rects.length - 1, Number.isInteger(fallbackIndex) ? fallbackIndex : 0));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return fallback;

    const candidates = rects.map((raw, index) => {
        const x1 = Math.min(raw.x1, raw.x2);
        const y1 = Math.min(raw.y1, raw.y2);
        const x2 = Math.max(raw.x1, raw.x2);
        const y2 = Math.max(raw.y1, raw.y2);
        const dx = x < x1 ? x1 - x : x > x2 ? x - x2 : 0;
        const dy = y < y1 ? y1 - y : y > y2 ? y - y2 : 0;
        const width = x2 - x1;
        const height = y2 - y1;
        const axis = width > height * 1.12 ? "x" : height > width * 1.12 ? "y" : null;
        return {
            index,
            distanceSq: dx * dx + dy * dy,
            axisPenalty: preferredAxis && axis && preferredAxis !== axis ? 1 : 0,
            centerSq: (x - (x1 + x2) * 0.5) ** 2 + (y - (y1 + y2) * 0.5) ** 2,
        };
    });
    candidates.sort((a, b) =>
        (a.distanceSq - b.distanceSq) ||
        (a.axisPenalty - b.axisPenalty) ||
        (a.centerSq - b.centerSq) ||
        (b.index - a.index));

    // Union/boolean construction can leave sub-millimetre float drift at a
    // boundary, but a hit farther than four millimetres from every source rect
    // is not trustworthy and should retain the mesh's original selection.
    return candidates[0].distanceSq <= 16 ? candidates[0].index : fallback;
}

function rp3dHexToHsv(value) {
    const hex = String(value || "").trim().replace(/^#/, "");
    if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
    const rgb = [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
    const max = Math.max(...rgb), min = Math.min(...rgb), delta = max - min;
    let hue = 0;
    if (delta) {
        if (max === rgb[0]) hue = 60 * (((rgb[1] - rgb[2]) / delta + 6) % 6);
        else if (max === rgb[1]) hue = 60 * ((rgb[2] - rgb[0]) / delta + 2);
        else hue = 60 * ((rgb[0] - rgb[1]) / delta + 4);
    }
    return { h: hue, s: max ? delta / max : 0, v: max };
}

function rp3dHsvToHex(hue, saturation, value) {
    const h = ((Number(hue) % 360) + 360) % 360;
    const s = Math.max(0, Math.min(1, Number(saturation)));
    const v = Math.max(0, Math.min(1, Number(value)));
    const chroma = v * s;
    const match = chroma * (1 - Math.abs((h / 60) % 2 - 1));
    const base = h < 60 ? [chroma, match, 0]
        : h < 120 ? [match, chroma, 0]
        : h < 180 ? [0, chroma, match]
        : h < 240 ? [0, match, chroma]
        : h < 300 ? [match, 0, chroma]
        : [chroma, 0, match];
    const offset = v - chroma;
    return `#${base.map((channel) => Math.round((channel + offset) * 255).toString(16).padStart(2, "0")).join("")}`;
}

function rp3dCameraSize(aspect = "16:9") {
    const a = RP3D_CAMERA_ASPECTS[aspect] || RP3D_CAMERA_ASPECTS["16:9"];
    if (a.w >= a.h) return { width: 2000, height: Math.round(2000 * a.h / a.w), aspect: a.w / a.h };
    return { width: Math.round(2000 * a.w / a.h), height: 2000, aspect: a.w / a.h };
}

function rp3dFocalToFov(focalMm = 25, aspect = "16:9") {
    const size = rp3dCameraSize(aspect);
    const fullW = 36;
    const fullH = 24;
    let sensorW = fullW;
    let sensorH = sensorW / size.aspect;
    if (sensorH > fullH) {
        sensorH = fullH;
        sensorW = sensorH * size.aspect;
    }
    return (2 * Math.atan(sensorH / (2 * Math.max(1, focalMm)))) * 180 / Math.PI;
}

function rp3dCleanStorageId(value) {
    return String(value || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
}

function rp3dNewSceneUid() {
    const raw = globalThis.crypto?.randomUUID?.()
        || `scene_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    return rp3dCleanStorageId(raw) || `scene_${Date.now().toString(36)}`;
}

function rp3dSafeFileStem(value, fallback = "room_scene") {
    const cleaned = String(value || "")
        .normalize("NFKD")
        .replace(/[^\p{L}\p{N}_-]+/gu, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 64);
    return cleaned || fallback;
}

function rp3dDownloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let _rp3dCrc32Table = null;
function rp3dCrc32(bytes) {
    if (!_rp3dCrc32Table) {
        _rp3dCrc32Table = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            let value = i;
            for (let bit = 0; bit < 8; bit++) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
            _rp3dCrc32Table[i] = value >>> 0;
        }
    }
    let crc = 0xffffffff;
    for (const byte of bytes) crc = _rp3dCrc32Table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

function rp3dConcatBytes(parts, totalLength = parts.reduce((sum, part) => sum + part.length, 0)) {
    const output = new Uint8Array(totalLength);
    let offset = 0;
    for (const part of parts) {
        output.set(part, offset);
        offset += part.length;
    }
    return output;
}

function rp3dStoredZip(files) {
    const encoder = new TextEncoder();
    const now = new Date();
    const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() / 2) & 31);
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
    const locals = [];
    const centrals = [];
    let localOffset = 0;

    files.forEach(({ name, data }) => {
        const nameBytes = encoder.encode(name);
        const bytes = typeof data === "string" ? encoder.encode(data) : data;
        const crc = rp3dCrc32(bytes);
        const local = new Uint8Array(30 + nameBytes.length);
        const lv = new DataView(local.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(6, 0x0800, true);
        lv.setUint16(8, 0, true);
        lv.setUint16(10, dosTime, true);
        lv.setUint16(12, dosDate, true);
        lv.setUint32(14, crc, true);
        lv.setUint32(18, bytes.length, true);
        lv.setUint32(22, bytes.length, true);
        lv.setUint16(26, nameBytes.length, true);
        local.set(nameBytes, 30);
        locals.push(local, bytes);

        const central = new Uint8Array(46 + nameBytes.length);
        const cv = new DataView(central.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x0800, true);
        cv.setUint16(10, 0, true);
        cv.setUint16(12, dosTime, true);
        cv.setUint16(14, dosDate, true);
        cv.setUint32(16, crc, true);
        cv.setUint32(20, bytes.length, true);
        cv.setUint32(24, bytes.length, true);
        cv.setUint16(28, nameBytes.length, true);
        cv.setUint32(42, localOffset, true);
        central.set(nameBytes, 46);
        centrals.push(central);
        localOffset += local.length + bytes.length;
    });

    const centralLength = centrals.reduce((sum, part) => sum + part.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralLength, true);
    ev.setUint32(16, localOffset, true);
    return rp3dConcatBytes([...locals, ...centrals, eocd]);
}

function rp3dObjMtlFiles(records) {
    const obj = ["# RMS Multinode Room 3D", "# Units: millimeters", "mtllib scene.mtl", ""];
    const mtl = ["# RMS Multinode Room 3D materials", ""];
    const materialNames = new Map();
    let vertexOffset = 1;
    let normalOffset = 1;
    records.forEach((record, recordIndex) => {
        const materialKey = [
            ...record.material.color.map((value) => value.toFixed(6)),
            record.material.opacity.toFixed(6),
            record.material.roughness.toFixed(6),
        ].join("_");
        let materialName = materialNames.get(materialKey);
        if (!materialName) {
            materialName = `material_${materialNames.size + 1}`;
            materialNames.set(materialKey, materialName);
            const [r, g, b] = record.material.color;
            mtl.push(
                `newmtl ${materialName}`,
                `Kd ${r.toFixed(6)} ${g.toFixed(6)} ${b.toFixed(6)}`,
                "Ka 0.000000 0.000000 0.000000",
                `Ns ${(Math.max(1, (1 - record.material.roughness) * 1000)).toFixed(3)}`,
                `d ${record.material.opacity.toFixed(6)}`,
                "illum 2",
                "",
            );
        }
        obj.push(`o ${record.name || `mesh_${recordIndex + 1}`}`, `usemtl ${materialName}`);
        for (let i = 0; i < record.positions.length; i += 3) {
            obj.push(`v ${(record.positions[i] * 1000).toFixed(6)} ${(record.positions[i + 1] * 1000).toFixed(6)} ${(record.positions[i + 2] * 1000).toFixed(6)}`);
        }
        for (let i = 0; i < record.normals.length; i += 3) {
            obj.push(`vn ${record.normals[i].toFixed(7)} ${record.normals[i + 1].toFixed(7)} ${record.normals[i + 2].toFixed(7)}`);
        }
        const vertexCount = record.positions.length / 3;
        for (let i = 0; i + 2 < vertexCount; i += 3) {
            const a = vertexOffset + i, b = a + 1, c = a + 2;
            const na = normalOffset + i, nb = na + 1, nc = na + 2;
            obj.push(`f ${a}//${na} ${b}//${nb} ${c}//${nc}`);
        }
        vertexOffset += vertexCount;
        normalOffset += vertexCount;
        obj.push("");
    });
    return { obj: `${obj.join("\n")}\n`, mtl: `${mtl.join("\n")}\n` };
}

function rp3dGlbBytes(records) {
    const encoder = new TextEncoder();
    const binaryParts = [];
    let binaryLength = 0;
    const bufferViews = [];
    const accessors = [];
    const meshes = [];
    const nodes = [];
    const materials = [];
    const materialIndices = new Map();

    const appendFloat32 = (array) => {
        const padding = (4 - (binaryLength % 4)) % 4;
        if (padding) {
            binaryParts.push(new Uint8Array(padding));
            binaryLength += padding;
        }
        const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
        const offset = binaryLength;
        binaryParts.push(bytes);
        binaryLength += bytes.length;
        const viewIndex = bufferViews.length;
        bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target: 34962 });
        return viewIndex;
    };
    const materialIndexFor = (material) => {
        const key = [...material.color.map((value) => value.toFixed(6)), material.opacity.toFixed(6), material.roughness.toFixed(6)].join("_");
        if (materialIndices.has(key)) return materialIndices.get(key);
        const index = materials.length;
        materials.push({
            name: `Material ${index + 1}`,
            pbrMetallicRoughness: {
                baseColorFactor: [...material.color, material.opacity],
                metallicFactor: 0,
                roughnessFactor: material.roughness,
            },
            alphaMode: material.opacity < 0.999 ? "BLEND" : "OPAQUE",
            doubleSided: true,
        });
        materialIndices.set(key, index);
        return index;
    };

    records.forEach((record) => {
        const positionView = appendFloat32(record.positions);
        const normalView = appendFloat32(record.normals);
        const count = record.positions.length / 3;
        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < record.positions.length; i += 3) {
            for (let axis = 0; axis < 3; axis++) {
                min[axis] = Math.min(min[axis], record.positions[i + axis]);
                max[axis] = Math.max(max[axis], record.positions[i + axis]);
            }
        }
        const positionAccessor = accessors.length;
        accessors.push({ bufferView: positionView, componentType: 5126, count, type: "VEC3", min, max });
        const normalAccessor = accessors.length;
        accessors.push({ bufferView: normalView, componentType: 5126, count, type: "VEC3" });
        const meshIndex = meshes.length;
        meshes.push({
            name: record.name,
            primitives: [{
                attributes: { POSITION: positionAccessor, NORMAL: normalAccessor },
                material: materialIndexFor(record.material),
                mode: 4,
            }],
        });
        nodes.push({ name: record.name, mesh: meshIndex });
    });

    const binary = rp3dConcatBytes(binaryParts, binaryLength);
    const gltf = {
        asset: { version: "2.0", generator: "RMS Multinode Room 3D" },
        scene: 0,
        scenes: [{ nodes: nodes.map((_, index) => index) }],
        nodes,
        meshes,
        materials,
        buffers: [{ byteLength: binary.length }],
        bufferViews,
        accessors,
    };
    const json = encoder.encode(JSON.stringify(gltf));
    const jsonLength = Math.ceil(json.length / 4) * 4;
    const binLength = Math.ceil(binary.length / 4) * 4;
    const totalLength = 12 + 8 + jsonLength + 8 + binLength;
    const output = new Uint8Array(totalLength);
    const view = new DataView(output.buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, totalLength, true);
    view.setUint32(12, jsonLength, true);
    view.setUint32(16, 0x4e4f534a, true);
    output.fill(0x20, 20, 20 + jsonLength);
    output.set(json, 20);
    const binHeader = 20 + jsonLength;
    view.setUint32(binHeader, binLength, true);
    view.setUint32(binHeader + 4, 0x004e4942, true);
    output.set(binary, binHeader + 8);
    return output;
}

// ═══════════════════════════════════════════════════════════════
// 2. PlanCanvas — 2D view with drawing tools
//    Stores polygon in image-space coordinates so pan/zoom is stable
// ═══════════════════════════════════════════════════════════════
class PlanCanvas {
    constructor(el) {
        this.el  = el;
        this.ctx = el.getContext("2d");

        // view transform
        this.img   = null;
        this.tx    = 0; this.ty = 0; this.scale = 1;
        this._pan  = false;
        this._panPointerId = null;
        this._panBlur = () => this._stopPan();
        this._lx   = 0; this._ly = 0;

        // drawing state  (image-space coordinates)
        this.tool       = "select";
        this.polygon    = [];     // [{x,y}] — saved closed contour
        this.closed     = false;
        this.scaleRef   = null;   // {x1,y1,x2,y2,mm}
        this.mmPerPx    = null;   // mm per image-pixel
        this.wallRects  = [];     // [{x1,y1,x2,y2}] — Draw tool output (axis-aligned wall boxes)
        this._slabPath = [];
        this.floorRects = [];     // [{x1,y1,x2,y2}] — Floor slab boxes
        this.floorPattern = "chevron";
        this.floorDirection = 0;
        this.furnitureView = null;
        this._selectionColor = RP3D_SELECT_COLOR;
        this.snapEnabled = true;
        this.ceilingRects = [];   // [{x1,y1,x2,y2}] — Ceiling slab boxes
        this.doorRects  = [];     // [{x1,y1,x2,y2}] — Door opening boxes
        this.holeRects  = [];     // [{x1,y1,x2,y2}] — raw wall holes, 0..Door H
        this.windowRects = [];    // [{x1,y1,x2,y2}] — Window opening boxes
        this.angleWindowPolys = []; // [[{x,y}, ...]] — corner/window-angle polygons
        this.cornerCutPolys = []; // [[{x,y}, ...]] — polygonal corner cuts through neighbor walls
        this.cameras = [];        // [{x,y,angle,height,aspect,focal}] — render cameras
        this.furniture = [];      // [{kind,label,x1,y1,x2,y2,height,z,angle}] — primitive furniture/boxes
        this.cameraDefaultHeight = 1200;
        this.boxDefaultHeight = 1000;
        this.libraryDefaults = {};
        this.furnitureDefaults = {
            table: { w: 900, d: 900, h: 730 },
            sofa: { w: 2000, d: 700, h: 900 },
            bed: { w: 1600, d: 2100, h: 500 },
            poster: { ...RP3D_FURNITURE_PRESETS.poster },
        };
        this.cabinetDefaults = { height: 750, cabinetDepth: 450, cabinetSide: 1, cabinetModules: 6 };
        this.wardrobeDefaults = { autoCeilingHeight: true, height: 2600, wardrobeDepth: 600, wardrobeSide: 1, wardrobeModules: 6 };
        this.kitchenDefaults = { autoCeilingHeight: true, lowerTop: 900, upperBottom: 1500, upperTop: 2600, kitchenDepth: 600, kitchenSide: 1, kitchenModules: 6, upperEnabled: true };
        this._furniturePath = [];this._choosingFurnitureSide=false;
        this._cancelFurniturePlacement();
        this.selected   = null;   // { type:"wall"|"floor"|"ceiling"|"door"|"window"|"angleWindow"|"camera", index:number }

        this._mouse        = null; // canvas coords, for preview
        this._refP1        = null; // first point of scale line (image coords)
        this._pendingRect  = null; // rectangle being actively dragged in Draw mode
        this._angleWindow  = [];   // active Window Angle polyline
        this._cornerCut    = [];   // active Corner Cut polyline
        this._wall2Path    = [];   // active Wall 2 polyline
        this._moveDrag     = null; // active Move tool drag
        this._rotateDrag   = null; // active Rotate tool drag
        this._openingResizeDrag = null;
        this._hoverOpeningEnd = null;
        this._suppressNextClick = false; // prevents a completed transform becoming a selection click

        // undo / redo history
        this._undoStack = [];
        this._redoStack = [];


        // raw data-URL of plan loaded from file/drop (null if image came from disk via /view)
        this._origDataUrl = null;

        // 2D appearance — plan image opacity (purely UI; not part of undo stack)
        this.planOpacity = 0.3;

        // callbacks
        this.onPolygonClosed = null;
        this.onScaleSet      = null;
        this.onUndo          = null;
        this.onStatus        = null;
        this.onWallRectAdded = null;
        this.onFloorRectAdded = null;
        this.onCeilingRectAdded = null;
        this.onDoorRectAdded = null;
        this.onHoleRectAdded = null;
        this.onWindowRectAdded = null;
        this.onAngleWindowAdded = null;
        this.onCornerCutAdded = null;
        this.onCameraAdded = null;
        this.onFurnitureAdded = null;
        this.onObjectsChanged = null;
        this.onSelectionChanged = null;

        el.addEventListener("wheel",       e => this._onWheel(e),  { passive: false });
        el.addEventListener("pointerdown",e=>{
            if(e.button>=0&&e.button<=2)el.setPointerCapture?.(e.pointerId);
            if(e.button===1||e.button===2)this._panPointerId=e.pointerId;
        });
        const endSlabMove=()=>{if(this._moveDrag && ["floor","ceiling"].includes(this.selected?.type))this._onUp({button:0});};
        el.addEventListener("pointercancel",()=>{
            this._stopPan();
            if(this._openingResizeDrag){this._finishOpeningResize();this._suppressNextClick=false;}
            endSlabMove();
        });
        el.addEventListener("lostpointercapture",()=>{
            this._stopPan();endSlabMove();
            if(this._openingResizeDrag)this._finishOpeningResize();
        });
        el.addEventListener("mousedown",   e => this._onDown(e));
        el.addEventListener("mousemove",   e => this._onMove(e));
        el.addEventListener("mouseup",     e => this._onUp(e));
        el.addEventListener("mouseleave",  () => this._onLeave());
        el.addEventListener("click",       e => this._onClick(e));
        el.addEventListener("dblclick",    e => this._onDbl(e));
        el.addEventListener("auxclick",e=>{if(e.button===1)e.preventDefault();});
        el.addEventListener("rms-room-theme-redraw", () => this.draw());
        el.addEventListener("contextmenu", e => e.preventDefault());
    }

    // ── public API ───────────────────────────────────────────
    resize(w, h) {
        if (this.el.width === w && this.el.height === h) return;
        this.el.width = w; this.el.height = h; this.draw();
    }

    fit(selectedOnly = false) {
        if(selectedOnly && this.selected){
            const sel=this.selected;
            const lists={furniture:this.furniture,wall:this.wallRects,floor:this.floorRects,ceiling:this.ceilingRects,door:this.doorRects,hole:this.holeRects,window:this.windowRects};
            const object=lists[sel.type]?.[sel.index];
            let points=object?.points || (object ? [{x:object.x1,y:object.y1},{x:object.x2,y:object.y1},{x:object.x2,y:object.y2},{x:object.x1,y:object.y2}] : null);
            if(object && sel.type === "furniture"){
                const cx=(object.x1+object.x2)/2,cy=(object.y1+object.y2)/2,a=object.angle||0;
                points=points.map(p=>({x:cx+(p.x-cx)*Math.cos(a)-(p.y-cy)*Math.sin(a),y:cy+(p.x-cx)*Math.sin(a)+(p.y-cy)*Math.cos(a)}));
            }
            if(sel.type === "angleWindow")points=this.angleWindowPolys[sel.index];
            if(sel.type === "cornerCut")points=this.cornerCutPolys[sel.index];
            if(sel.type === "camera"){
                const camera=this.cameras[sel.index],r=300/(this.mmPerPx??1);
                if(camera)points=[{x:camera.x-r,y:camera.y-r},{x:camera.x+r,y:camera.y+r}];
            }
            if(points?.length){
                const xs=points.map(p=>p.x),ys=points.map(p=>p.y),x1=Math.min(...xs),x2=Math.max(...xs),y1=Math.min(...ys),y2=Math.max(...ys);
                this.scale=Math.min(this.el.width/Math.max(1,x2-x1),this.el.height/Math.max(1,y2-y1))*.65;
                this.tx=this.el.width/2-(x1+x2)/2*this.scale;this.ty=this.el.height/2-(y1+y2)/2*this.scale;this.draw();return true;
            }
        }
        if (!this.img || !this.el.width || !this.el.height) {
            this.tx = 0;
            this.ty = 0;
            this.scale = 1;
            this.draw();
            return false;
        }
        const scale = Math.min(this.el.width / this.img.width, this.el.height / this.img.height) * 0.92;
        this.scale = scale;
        this.tx = (this.el.width - this.img.width * scale) / 2;
        this.ty = (this.el.height - this.img.height * scale) / 2;
        this.draw();
        return true;
    }

    loadImage(src, options = {}) {
        this.cancelImageLoad();
        // origin: "user" → src is a fresh data-URL; remember it so editor can persist on Save
        // origin: "disk" → src is a /view URL (already on disk); no need to re-save

        const img = new window.Image();
        this._loadingImage = img;
        // crossOrigin needed for getImageData on images fetched via URL (same-origin OK either way)
        img.crossOrigin = "anonymous";
        img.onload = () => {
            if (this._loadingImage !== img) return;
            this._loadingImage = null;
            if(options.origin==="user"){this._historyGesture=false;this._snapshot();this._origDataUrl=src;}
            else if(options.origin==="disk")this._origDataUrl=null;
            this.img   = img;
            this.fit();
            this.draw();
            options.onLoaded?.();
        };
        img.onerror = () => {
            if (this._loadingImage !== img) return;
            this._loadingImage = null;
            console.warn("[RP3D] image load failed:", src);
            options.onError?.();
        };
        img.src = src;
    }

    cancelImageLoad() {
        if (this._loadingImage) {
            this._loadingImage.onload = null;
            this._loadingImage.onerror = null;
            this._loadingImage = null;
        }
    }

    setTool(tool) {
        if(this._openingResizeDrag)this._finishOpeningResize();
        this._furniturePath = [];this._choosingFurnitureSide=false;
        this._cancelFurniturePlacement();
        this._slabPath = [];
        this._pendingRect = null;
        this.tool          = tool;
        this._hoverAxis=null;
        this._refP1        = null;
        this._moveDrag     = null;
        this._rotateDrag   = null;
        this._syncCursor();
        this.draw();
    }

    _syncCursor() {
        if (this._pan) { this.el.style.cursor = "grabbing"; return; }
        const handle = this._openingResizeDrag || (this._mouse && !this._pendingRect && !this._moveDrag && !this._rotateDrag && !this._pan ? this._hitOpeningResize(this._mouse) : null);
        if (handle) {
            this.el.style.cursor = handle.cursor || (handle.axis === "x" ? "ew-resize" : "ns-resize");
            return;
        }
        if (this._moveDrag || this._rotateDrag) {
            this.el.style.cursor = "grabbing";
            return;
        }
        if (this.tool === "move" || this.tool === "rotate") {
            const hit = this._mouse && (this.tool === "move" ? this._hitMoveGizmo(this._mouse) : this._hitRotateGizmo(this._mouse));
            const object = this._mouse && this._hitTestRect(this._c2img(this._mouse.x, this._mouse.y));
            this.el.style.cursor = hit || object ? "grab" : "default";
            return;
        }
        this.el.style.cursor = this.tool === "select" ? "default" : "crosshair";
    }

    clearDrawing() {
        this._openingResizeDrag=null;this._hoverOpeningEnd=null;
        this._furniturePath = [];this._choosingFurnitureSide=false;
        this._cancelFurniturePlacement();
        // Only snapshot if there was something to clear
        if (this.polygon.length || this.scaleRef || this.wallRects.length || this.floorRects.length || this.ceilingRects.length || this.doorRects.length || this.holeRects.length || this.windowRects.length || this.angleWindowPolys.length || this.cornerCutPolys.length || this.cameras.length || this.furniture.length) this._snapshot();
        this.polygon      = [];
        this.closed       = false;
        this.scaleRef     = null;
        this.mmPerPx      = null;
        this.wallRects    = [];
        this._slabPath = [];
        this.floorRects   = [];
        this.floorPattern = "chevron";
        this.floorDirection = 0;
        this.ceilingRects = [];
        this.doorRects    = [];
        this.holeRects    = [];
        this.windowRects  = [];
        this.angleWindowPolys = [];
        this.cornerCutPolys = [];
        this.cameras      = [];
        this.furniture    = [];
        this.selected     = null;
        this._refP1       = null;
        this._pendingRect = null;
        this._angleWindow = [];
        this._cornerCut   = [];
        this._wall2Path   = [];
        this._moveDrag    = null;
        this._rotateDrag  = null;
        this.draw();
    }

    clearPlanImage() {
        if (this.img || this._origDataUrl) this._snapshot();
        this.img = null;
        this._origDataUrl = null;
        this.tx = 0;
        this.ty = 0;
        this.scale = 1;
        this._mouse = null;
        this.draw();
    }

    clearAll() {
        this._snapshot();
        const restoring=this._restoringHistory;
        this._restoringHistory=true;
        try{this.clearDrawing();this.clearPlanImage();}
        finally{this._restoringHistory=restoring;}
    }

    cancelDrag() {
        if(this._pan){this._stopPan();return true;}
        if(this._furniturePlacement){this._cancelFurniturePlacement();this.draw();return true;}
        if(this._openingResizeDrag){this._finishOpeningResize();return true;}
        if (this._slabPath.length) { this._slabPath = []; this._pendingRect = null; this.draw(); return true; }
        if (this._furniturePath.length) { this._furniturePath = [];this._choosingFurnitureSide=false; this.draw(); return true; }
        if (this._pendingRect) {
            this._pendingRect = null;
            this.draw();
            return true;
        }
        if (this._angleWindow.length) {
            this._angleWindow = [];
            this.draw();
            return true;
        }
        if (this._cornerCut.length) {
            this._cornerCut = [];
            this.draw();
            return true;
        }
        if (this._wall2Path.length) {
            this._wall2Path = [];
            this.draw();
            return true;
        }
        if (this._moveDrag) {
            this._moveDrag = null;
            this.draw();
            return true;
        }
        if (this._rotateDrag) {
            this._rotateDrag = null;
            this.draw();
            return true;
        }
        return false;
    }

    setPlanOpacity(op) {
        this.planOpacity = Math.max(0, Math.min(1, op));
        this.draw();
    }

    setSelection(sel, silent = false) {
        this.selected = sel ? { type: sel.type, index: sel.index ?? 0 } : null;
        this._syncCursor();
        this.draw();
        if (!silent) this.onSelectionChanged?.(this.selected);
    }

    _sameSelection(a, b) {
        return !!a && !!b && a.type === b.type && (a.index ?? 0) === (b.index ?? 0);
    }

    setFloorPattern(pattern) {
        const next = RP3D_FLOOR_PATTERNS.includes(pattern) ? pattern : "plain";
        const selectedFloor = this.selected?.type === "floor" ? this.floorRects[this.selected.index] : null;
        const current = selectedFloor?.pattern || this.floorPattern;
        if (current === next) return false;
        this._snapshot();
        if (selectedFloor) selectedFloor.pattern = next;
        else this.floorPattern = next;
        this.draw();
        this.onObjectsChanged?.();
        if (selectedFloor) this.onSelectionChanged?.(this.selected);
        return true;
    }

    // ── undo stack ───────────────────────────────────────────
    setFloorDirection(direction) {
        const next = ((Math.round(Number(direction) || 0) % 180) + 180) % 180;
        const selectedFloor = this.selected?.type === "floor" ? this.floorRects[this.selected.index] : null;
        const current = Number.isFinite(selectedFloor?.direction) ? selectedFloor.direction : this.floorDirection;
        if (current === next) return false;
        this._snapshot();
        if (selectedFloor) selectedFloor.direction = next;
        else this.floorDirection = next;
        this.draw();
        this.onObjectsChanged?.();
        if (selectedFloor) this.onSelectionChanged?.(this.selected);
        return true;
    }

    _captureHistoryState() {
        return {
            image:this.img,imageSource:this.img?.src||null,imageData:this._origDataUrl,
            imageView:{tx:this.tx,ty:this.ty,scale:this.scale},
            polygon:   this.polygon.map(p => ({ x: p.x, y: p.y })),
            closed:    this.closed,
            scaleRef:  this.scaleRef ? { ...this.scaleRef } : null,
            mmPerPx:   this.mmPerPx,
            wallRects: this.wallRects.map(r => ({ ...r })),
            floorRects: this.floorRects.map(r => ({ ...r, ...(r.points ? {points:r.points.map(p=>({...p}))} : {}) })),
            floorPattern: this.floorPattern,
            floorDirection: this.floorDirection,
            ceilingRects: this.ceilingRects.map(r => ({ ...r, ...(r.points ? {points:r.points.map(p=>({...p}))} : {}) })),
            doorRects: this.doorRects.map(r => ({ ...r })),
            holeRects: this.holeRects.map(r => ({ ...r })),
            windowRects: this.windowRects.map(r => ({ ...r })),
            angleWindowPolys: this.angleWindowPolys.map(poly => poly.map(p => ({ ...p }))),
            cornerCutPolys: this.cornerCutPolys.map(poly => poly.map(p => ({ ...p }))),
            cameras: this.cameras.map(cam => ({ ...cam })),
            furniture: JSON.parse(JSON.stringify(this.furniture)),
            libraryDefaults:JSON.parse(JSON.stringify(this.libraryDefaults||{})),
            posterDefaults:{...this.furnitureDefaults.poster},
            kitchenDefaults:{...this.kitchenDefaults},wardrobeDefaults:{...this.wardrobeDefaults},cabinetDefaults:{...this.cabinetDefaults},
            editorSettings:this.captureEditorSettings?.(),
            activeAngleWindow: this._angleWindow.map(p => ({ ...p })),
            activeCornerCut: this._cornerCut.map(p => ({ ...p })),
            activeWall2Path: this._wall2Path.map(p => ({ ...p })),
            selected:  this.selected ? { ...this.selected } : null,
        };
    }

    _restoreHistoryState(s) {
        this._openingResizeDrag=null;this._hoverOpeningEnd=null;
        this._furniturePath = [];this._choosingFurnitureSide=false;
        this._cancelFurniturePlacement();
        if("image" in s && this.img!==s.image){
            this.cancelImageLoad();this.img=s.image;this._origDataUrl=s.imageData;
            Object.assign(this,s.imageView);this._mouse=null;
        }
        this.polygon      = s.polygon;
        this.closed       = s.closed;
        this.scaleRef     = s.scaleRef;
        this.mmPerPx      = s.mmPerPx;
        this.wallRects    = s.wallRects || [];
        this._slabPath = [];
        this.floorRects   = (s.floorRects || []).map(r=>({...r,...(r.points?{points:r.points.map(p=>({...p}))}:{})}));
        this.floorPattern = s.floorPattern || "chevron";
        this.floorDirection = s.floorDirection || 0;
        this.ceilingRects = (s.ceilingRects || []).map(r=>({...r,...(r.points?{points:r.points.map(p=>({...p}))}:{})}));
        this.doorRects    = s.doorRects || [];
        this.holeRects    = s.holeRects || [];
        this.windowRects  = s.windowRects || [];
        this.angleWindowPolys = s.angleWindowPolys || [];
        this.cornerCutPolys = s.cornerCutPolys || [];
        this.cameras      = s.cameras || [];
        this.furniture    = s.furniture || [];
        this._angleWindow = s.activeAngleWindow || [];
        this._cornerCut   = s.activeCornerCut || [];
        this._wall2Path   = s.activeWall2Path || [];
        this.selected     = s.selected || null;
        this.libraryDefaults=s.libraryDefaults||{};
        if(s.posterDefaults)this.furnitureDefaults.poster={...s.posterDefaults};
        if(s.kitchenDefaults)this.kitchenDefaults={...s.kitchenDefaults};
        if(s.cabinetDefaults)this.cabinetDefaults={...s.cabinetDefaults};
        if(s.wardrobeDefaults)this.wardrobeDefaults={...s.wardrobeDefaults};
        if(s.editorSettings)this.restoreEditorSettings?.(s.editorSettings);
        this._refP1       = null;
        this._pendingRect = null;
        this._moveDrag    = null;
        this._rotateDrag  = null;
        this.draw();
    }

    _snapshot(editorSettings) {
        if(this._restoringHistory || (this._historyGesture && this._historyCaptured))return;
        if(this._historyGesture)this._historyCaptured=true;
        const state=this._captureHistoryState();
        if(editorSettings)state.editorSettings=editorSettings;
        this._undoStack.push(state);
        if (this._undoStack.length > 50) this._undoStack.shift();
        this._redoStack = [];
    }

    undo() {
        const current=this._captureHistoryState();
        const signature=state=>JSON.stringify({...state,selected:null,image:null,imageView:null});
        let s=this._undoStack.pop();
        while(s&&signature(s)===signature(current))s=this._undoStack.pop();
        if (!s) return false;
        this._redoStack.push(current);
        if (this._redoStack.length > 50) this._redoStack.shift();
        this._restoreHistoryState(s);
        return true;
    }

    redo() {
        const s = this._redoStack.pop();
        if (!s) return false;
        this._undoStack.push(this._captureHistoryState());
        if (this._undoStack.length > 50) this._undoStack.shift();
        this._restoreHistoryState(s);
        return true;
    }

    // Snap a canvas-space point to nearest polygon vertex OR rectangle corner
    _snapToVertex(cp, radius = 20) {
        if(this.snapEnabled===false)return null;
        const corners = this.snapEnabled===false?[]:this._allCorners();
        if (!corners.length) return null;
        let best = null, bestD = radius;
        for (const p of corners) {
            const c = this._img2c(p.x, p.y);
            const d = Math.hypot(cp.x - c.x, cp.y - c.y);
            if (d < bestD) { bestD = d; best = p; }
        }
        return best;
    }

    _allCorners() {
        const out = [];
        if (this.closed) for (const p of this.polygon) out.push({ x: p.x, y: p.y });
        for (const r of this.wallRects) {
            out.push({ x: r.x1, y: r.y1 });
            out.push({ x: r.x2, y: r.y1 });
            out.push({ x: r.x1, y: r.y2 });
            out.push({ x: r.x2, y: r.y2 });
        }
        for (const r of this.floorRects) {
            if(r.points){out.push(...r.points.map(p=>({...p})));continue;}
            out.push({ x: r.x1, y: r.y1 });
            out.push({ x: r.x2, y: r.y1 });
            out.push({ x: r.x1, y: r.y2 });
            out.push({ x: r.x2, y: r.y2 });
        }
        for (const r of this.ceilingRects) {
            if(r.points){out.push(...r.points.map(p=>({...p})));continue;}
            out.push({ x: r.x1, y: r.y1 });
            out.push({ x: r.x2, y: r.y1 });
            out.push({ x: r.x1, y: r.y2 });
            out.push({ x: r.x2, y: r.y2 });
        }
        for (const r of this.doorRects) {
            out.push({ x: r.x1, y: r.y1 });
            out.push({ x: r.x2, y: r.y1 });
            out.push({ x: r.x1, y: r.y2 });
            out.push({ x: r.x2, y: r.y2 });
        }
        for (const r of this.holeRects) {
            out.push({ x: r.x1, y: r.y1 });
            out.push({ x: r.x2, y: r.y1 });
            out.push({ x: r.x1, y: r.y2 });
            out.push({ x: r.x2, y: r.y2 });
        }
        for (const r of this.windowRects) {
            out.push({ x: r.x1, y: r.y1 });
            out.push({ x: r.x2, y: r.y1 });
            out.push({ x: r.x1, y: r.y2 });
            out.push({ x: r.x2, y: r.y2 });
        }
        for (const poly of this.angleWindowPolys) {
            for (const p of poly) out.push({ x: p.x, y: p.y });
        }
        for (const p of this._angleWindow) out.push({ x: p.x, y: p.y });
        for (const poly of this.cornerCutPolys) {
            for (const p of poly) out.push({ x: p.x, y: p.y });
        }
        for (const p of this._cornerCut) out.push({ x: p.x, y: p.y });
        for (const p of this._wall2Path) out.push({ x: p.x, y: p.y });
        for (const cam of this.cameras) out.push({ x: cam.x, y: cam.y });
        out.push(...this._furnitureSnapCorners());
        return out;
    }

    _furnitureSnapCorners() {
        const out=[],sc=this.mmPerPx??1;
        for(const obj of this.furniture){
            const cx=(obj.x1+obj.x2)/2,cy=(obj.y1+obj.y2)/2;
            const path=obj[`${obj.kind}Path`];
            const points=path
                ? kitchenFootprint(path,obj[`${obj.kind}Depth`]||600,obj[`${obj.kind}Side`]||1).map(p=>({x:p.x/sc,y:p.y/sc}))
                : [{x:obj.x1-cx,y:obj.y1-cy},{x:obj.x2-cx,y:obj.y1-cy},{x:obj.x2-cx,y:obj.y2-cy},{x:obj.x1-cx,y:obj.y2-cy}];
            const a=obj.angle||0,cos=Math.cos(a),sin=Math.sin(a);
            for(const p of points)out.push({x:cx+p.x*cos-p.y*sin,y:cy+p.x*sin+p.y*cos});
        }
        return out;
    }

    hasAnyWall() {
        return (this.closed && this.polygon.length >= 3) || this.wallRects.length > 0;
    }

    hasSceneObjects() {
        return (this.closed && this.polygon.length >= 3)
            || this.wallRects.length > 0
            || this.floorRects.length > 0
            || this.ceilingRects.length > 0
            || this.doorRects.length > 0
            || this.holeRects.length > 0
            || this.windowRects.length > 0
            || this.angleWindowPolys.length > 0
            || this.cornerCutPolys.length > 0
            || this.cameras.length > 0
            || this.furniture.length > 0;
    }

    // Returns scene data (polygon + rects) in mm, centred on combined centroid.
    // null when nothing is drawn yet.
    getWorldData(originOverride = null) {
        const hasPoly  = this.closed && this.polygon.length >= 3;
        const hasRects = this.wallRects.length > 0;
        const hasSlabs = this.floorRects.length > 0 || this.ceilingRects.length > 0;
        const hasCameras = this.cameras.length > 0;
        const hasFurniture = this.furniture.length > 0;
        if (!hasPoly && !hasRects && !hasSlabs && !hasCameras && !hasFurniture) return null;

        const sc = this.mmPerPx ?? 1;
        const { x: cx, y: cy } = originOverride ? {x:originOverride.x/sc,y:originOverride.y/sc} : this._sceneOrigin();

        return {
            origin: { x: cx * sc, y: cy * sc },
            polygon: hasPoly ? this.polygon.map(p => ({
                x: (p.x - cx) * sc, y: (p.y - cy) * sc,
            })) : null,
            rects: this.wallRects.map(r => ({
                x1: (r.x1 - cx) * sc, y1: (r.y1 - cy) * sc,
                x2: (r.x2 - cx) * sc, y2: (r.y2 - cy) * sc,
            })),
            floors: this.floorRects.map(r => ({
                ...(r.points ? {points:r.points.map(p=>({x:(p.x-cx)*sc,y:(p.y-cy)*sc}))} : {}),
                pattern: r.pattern || this.floorPattern,
                direction: Number.isFinite(r.direction) ? r.direction : this.floorDirection,
                x1: (r.x1 - cx) * sc, y1: (r.y1 - cy) * sc,
                x2: (r.x2 - cx) * sc, y2: (r.y2 - cy) * sc,
            })),
            floor_pattern: this.floorPattern || "chevron",
            ceilings: this.ceilingRects.map(r => ({
                ...(r.points ? {points:r.points.map(p=>({x:(p.x-cx)*sc,y:(p.y-cy)*sc}))} : {}),
                x1: (r.x1 - cx) * sc, y1: (r.y1 - cy) * sc,
                x2: (r.x2 - cx) * sc, y2: (r.y2 - cy) * sc,
            })),
            doors: this.doorRects.map(r => ({
                x1: (r.x1 - cx) * sc, y1: (r.y1 - cy) * sc,
                x2: (r.x2 - cx) * sc, y2: (r.y2 - cy) * sc,
            })),
            holes: this.holeRects.map(r => ({
                x1: (r.x1 - cx) * sc, y1: (r.y1 - cy) * sc,
                x2: (r.x2 - cx) * sc, y2: (r.y2 - cy) * sc,
            })),
            windows: this.windowRects.map(r => ({
                x1: (r.x1 - cx) * sc, y1: (r.y1 - cy) * sc,
                x2: (r.x2 - cx) * sc, y2: (r.y2 - cy) * sc,
            })),
            angle_windows: this.angleWindowPolys.map(poly => poly.map(p => ({
                x: (p.x - cx) * sc, y: (p.y - cy) * sc,
            }))),
            corner_cuts: this.cornerCutPolys.map(poly => poly.map(p => ({
                x: (p.x - cx) * sc, y: (p.y - cy) * sc,
            }))),
            cameras: this.cameras.map(cam => ({
                x: (cam.x - cx) * sc,
                y: (cam.y - cy) * sc,
                pitch:cam.pitch||0,roll:cam.roll||0,
                angle: typeof cam.angle === "number" ? cam.angle : -Math.PI / 2,
                height: typeof cam.height === "number" ? cam.height : 1200,
                aspect: cam.aspect || "16:9",
                focal: cam.focal || 25,
            })),
            furniture: this.furniture.map(obj => ({
                ...obj,
                x1: (obj.x1 - cx) * sc, y1: (obj.y1 - cy) * sc,
                x2: (obj.x2 - cx) * sc, y2: (obj.y2 - cy) * sc,
                height: typeof obj.height === "number" ? obj.height : 500,
                z: typeof obj.z === "number" ? obj.z : 0,
                angle: typeof obj.angle === "number" ? obj.angle : 0,
            })),
        };
    }

    _sceneOrigin() {
        const pts = [];
        if (this.closed && this.polygon.length >= 3) for (const p of this.polygon) pts.push(p);
        for (const list of [this.wallRects, this.floorRects, this.ceilingRects, this.doorRects, this.holeRects, this.windowRects, this.furniture]) {
            for (const r of list) {
                pts.push({ x: r.x1, y: r.y1 });
                pts.push({ x: r.x2, y: r.y2 });
            }
        }
        for (const poly of this.angleWindowPolys) for (const p of poly) pts.push(p);
        for (const poly of this.cornerCutPolys) for (const p of poly) pts.push(p);
        for (const cam of this.cameras) pts.push({ x: cam.x, y: cam.y });
        if (!pts.length) return { x: 0, y: 0 };
        return {
            x: pts.reduce((sum, p) => sum + p.x, 0) / pts.length,
            y: pts.reduce((sum, p) => sum + p.y, 0) / pts.length,
        };
    }

    // ── coordinate helpers ───────────────────────────────────
    _c2img(cx, cy) {  // canvas → image
        return { x: (cx - this.tx) / this.scale, y: (cy - this.ty) / this.scale };
    }
    _img2c(ix, iy) {  // image → canvas
        return { x: ix * this.scale + this.tx, y: iy * this.scale + this.ty };
    }
    _evCanvas(e) {
        const r = this.el.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    _snapScalePoint(ip) {
        if(this.snapEnabled===false)return {x:ip.x,y:ip.y};
        if (!this._refP1) return ip;
        const dx = ip.x - this._refP1.x;
        const dy = ip.y - this._refP1.y;
        const len = Math.hypot(dx, dy);
        if (len < 1e-6) return ip;
        const step = Math.PI / 36; // 5 degrees
        const angle = Math.round(Math.atan2(dy, dx) / step) * step;
        return {
            x: this._refP1.x + Math.cos(angle) * len,
            y: this._refP1.y + Math.sin(angle) * len,
        };
    }

    // ── event handlers ───────────────────────────────────────
    _stopPan() {
        if (!this._pan) return;
        this._pan = false;
        this.el.ownerDocument.defaultView.removeEventListener("blur", this._panBlur);
        const pointerId = this._panPointerId;
        this._panPointerId = null;
        if (pointerId != null && this.el.hasPointerCapture?.(pointerId)) this.el.releasePointerCapture(pointerId);
        this._syncCursor();
    }

    _onDown(e) {
        if (e.button === 1) {
            e.preventDefault();
            e.stopPropagation();
            if (this._pan) return;
            this._pan = true; this._lx = e.clientX; this._ly = e.clientY;
            this.el.ownerDocument.defaultView.addEventListener("blur", this._panBlur);
            this._syncCursor();
            return;
        }
        if (e.button !== 0 || this._furniturePlacement) return;
        if(e.button===0&&!e.from3D){
            const cp=this._evCanvas(e);
            // Gizmos are drawn above the scale reference and must receive its clicks.
            if(this._hitScaleRef(cp)&&!this._hitMoveGizmo(cp)&&!this._hitRotateGizmo(cp))return;
            const handle=this._hitOpeningResize(cp);
            if(handle){
                const ip=this._c2img(this._evCanvas(e).x,this._evCanvas(e).y);
                const initial={...handle.rect};
                if(initial.points)initial.points=initial.points.map(p=>({...p}));
                this._openingResizeDrag={...handle,start:ip[handle.axis],original:handle.rect[handle.key],initial,startPoint:ip,moved:false};
                this._syncCursor();
                this.draw();return;
            }
        }
        if (e.button === 0 && this.tool === "move") {
            const cp = this._evCanvas(e);
            const ip = this._c2img(cp.x, cp.y);
            const gizmo = this._hitMoveGizmo(cp);
            const hit = this._hitTestRect(ip);
            const target = gizmo ? this.selected : hit;
            if (target) {
                if (!this._sameSelection(this.selected, target)) this.setSelection(target, true);
                this.onSelectionChanged?.(this.selected);
                const obj=this.selected.type==="camera"?this.cameras[this.selected.index]:this.furniture[this.selected.index];
                const height=this.selected.type==="camera"?(obj?.height??1200):(obj?.z||0);
                this._slabSnapGuides=null;
                this._moveDrag = { start: ip, last: ip, height, axis: gizmo?.axis || "free", moved: false };
                this.el.style.cursor = "grabbing";
            }
            return;
        }
        if (e.button === 0 && this.tool === "rotate") {
            const cp = this._evCanvas(e);
            const ip = this._c2img(cp.x, cp.y);
            const gizmo = this._hitRotateGizmo(cp);
            const hit = this._hitTestRect(ip);
            const target = gizmo ? this.selected : hit;
            if (target) {
                if (!this._sameSelection(this.selected, target)) this.setSelection(target, true);
                this.onSelectionChanged?.(this.selected);
                const center = this._selectionCenter(this.selected);
                if (center) {
                    this._rotateDrag = { axis:gizmo?.axis||"y", lastCanvas:cp, accum:0, center, lastAngle: Math.atan2(ip.y - center.y, ip.x - center.x), moved: false };
                    if(this.selected.type==="camera"){
                        const drag=this._rotateDrag;
                        drag.axis=gizmo?.axis||"view";
                        drag.cameraPose={...this.cameras[this.selected.index]};
                        drag.handle=gizmo?.handle;
                        drag.ringAngle=gizmo?.angle;
                        if(drag.handle?.line){
                            drag.tangent=drag.handle.line;
                        }else if(drag.handle){
                            const {u,v}=drag.handle,a=drag.ringAngle;
                            let dx=-u.x*Math.sin(a)+v.x*Math.cos(a),dy=-u.y*Math.sin(a)+v.y*Math.cos(a);
                            if(Math.hypot(dx,dy)<4){const t=Math.hypot(u.x,u.y)>Math.hypot(v.x,v.y)?u:v;dx=t.x;dy=t.y;}
                            const length=Math.hypot(dx,dy);drag.tangent={x:dx/length,y:dy/length};
                        }
                    }
                    this.el.style.cursor = "grabbing";
                }
            }
            return;
        }
        if(e.button===0 && ["floor","ceiling"].includes(this.tool) && this._slabPath.length)return;
        if (e.button === 0 && (this.tool === "draw" || this.tool === "floor" || this.tool === "ceiling" || this.tool === "door" || this.tool === "hole" || this.tool === "window" || this.tool === "box" || this.tool === "poster" || this.tool === "cylinder" || this.tool === "rug" || (this.tool === "kitchen" && this.libraryFurniture("kitchen").modelId === "kitchen-new-3"))) {
            const cp = this._evCanvas(e);
            const ip = this._c2img(cp.x, cp.y);
            const s  = this._snapEdges(ip);
            this._pendingRect = { x1: s.x, y1: s.y, x2: s.x, y2: s.y, type: this.tool, startCanvas: cp };
            if(this.snapEnabled===false && ["window","door","hole"].includes(this.tool)){
                const wall=this._nearbyOpeningWall(ip);
                if(wall){
                    const axis=wall.x2-wall.x1>=wall.y2-wall.y1?"x":"y",across=axis==="x"?"y":"x";
                    const edge=Math.abs(ip[across]-wall[across+"1"])<=Math.abs(ip[across]-wall[across+"2"])?1:2;
                    const r=this._pendingRect;
                    r.wallAttachment={wall,axis,across,edge};
                    r[axis+"1"]=r[axis+"2"]=Math.max(wall[axis+"1"],Math.min(wall[axis+"2"],ip[axis]));
                    r[across+"1"]=r[across+"2"]=wall[across+edge];
                }
            }
            this.draw();
        }
    }
    _onMove(e) {
        if (this._pan && !(e.buttons & 4)) this._stopPan();
        this._mouse = this._evCanvas(e);
        if(this._furniturePlacement)this._updateFurniturePlacement(this._c2img(this._mouse.x,this._mouse.y));
        if(this._choosingFurnitureSide)this._updateFurnitureSide(this._c2img(this._mouse.x,this._mouse.y));
        if(this._openingResizeDrag){
            const d=this._openingResizeDrag,ip=this._c2img(this._mouse.x,this._mouse.y);
            if(d.slab){this._resizeSlab(d,ip);return;}
            if(d.rug){
                const a=d.initial.angle||0,normal=d.axis==="x"?{x:Math.cos(a),y:Math.sin(a)}:{x:-Math.sin(a),y:Math.cos(a)};
                const delta=(ip.x-d.startPoint.x)*normal.x+(ip.y-d.startPoint.y)*normal.y;
                const sign=d.key.endsWith("1")?-1:1,minimum=100/(this.mmPerPx??1);
                const oldSize=d.initial[d.axis+"2"]-d.initial[d.axis+"1"],size=Math.max(minimum,oldSize+sign*delta);
                const shift=sign*(size-oldSize)/2,cx=(d.initial.x1+d.initial.x2)/2+normal.x*shift,cy=(d.initial.y1+d.initial.y2)/2+normal.y*shift;
                const w=d.axis==="x"?size:d.initial.x2-d.initial.x1,h=d.axis==="y"?size:d.initial.y2-d.initial.y1;
                if(Math.abs(size-(d.rect[d.axis+"2"]-d.rect[d.axis+"1"]))>1e-6){
                    if(!d.moved)this._snapshot();
                    Object.assign(d.rect,{x1:cx-w/2,x2:cx+w/2,y1:cy-h/2,y2:cy+h/2});
                    d.moved=true;this.onObjectsChanged?.();
                }
                return;
            }
            const candidate=d.original+ip[d.axis]-d.start;
            const point=d.axis==="x"?{x:candidate,y:(d.rect.y1+d.rect.y2)/2}:{x:(d.rect.x1+d.rect.x2)/2,y:candidate};
            const value=this._snapEdges(point,d.rect)[d.axis];
            // Keep an opening aligned to its wall; the two ends cannot cross.
            const width=d.axis==="x"?Math.abs(d.rect.y2-d.rect.y1):Math.abs(d.rect.x2-d.rect.x1);
            const minimum=Math.max(width*1.13,120/(this.mmPerPx??1));
            const next=d.key.endsWith("1")?Math.min(value,d.rect[d.axis+"2"]-minimum):Math.max(value,d.rect[d.axis+"1"]+minimum);
            if(Math.abs(next-d.rect[d.key])>1e-6){
                if(!d.moved)this._snapshot();
                d.rect[d.key]=next;d.moved=true;this.draw();this.onObjectsChanged?.();
            }
            return;
        }
        const openingEnd=!this._moveDrag&&!this._rotateDrag&&!this._pan&&!this._pendingRect?this._hitOpeningResize(this._mouse):null;
        const openingEndKey=openingEnd?.key||null;
        if(this._hoverOpeningEnd!==openingEndKey){this._hoverOpeningEnd=openingEndKey;this.draw();}
        this._syncCursor();
        if(openingEnd)return;
        if (!this._moveDrag && !this._rotateDrag && ["move","rotate"].includes(this.tool)) {
            const hit=this.tool==="rotate"?this._hitRotateGizmo(this._mouse):this._hitMoveGizmo(this._mouse);
            const hover=hit?.axis||null;
            if(this._hoverAxis!==hover){this._hoverAxis=hover;this.draw();}
        }
        if (this._pan) {
            this.tx += e.clientX - this._lx; this.ty += e.clientY - this._ly;
            this._lx = e.clientX; this._ly = e.clientY;
        }
        if (this._pendingRect) {
            const ip = this._c2img(this._mouse.x, this._mouse.y);
            const s  = this._snapEdges(ip);
            if(["box","poster"].includes(this._pendingRect.type)){
                // Do not snap a thin box back onto its starting edge.
                for(const axis of ["x","y"])if(Math.abs(s[axis]-this._pendingRect[axis+"1"])<1e-9)s[axis]=ip[axis];
            }
            if(["floor","ceiling","box","poster"].includes(this._pendingRect.type) && this._pendingRect.startCanvas && Math.hypot(this._mouse.x-this._pendingRect.startCanvas.x,this._mouse.y-this._pendingRect.startCanvas.y)>4)this._pendingRect.dragged=true;
            this._pendingRect.x2 = s.x;
            this._pendingRect.y2 = s.y;
            if(this.snapEnabled===false && this._pendingRect.wallAttachment){
                const r=this._pendingRect,{wall,axis,across,edge}=r.wallAttachment;
                // The opening follows only its supporting wall, including its
                // exact thickness. Other objects cannot pull its endpoints.
                r[axis+"2"]=Math.max(wall[axis+"1"],Math.min(wall[axis+"2"],ip[axis]));
                r[across+"1"]=wall[across+edge];
                r[across+"2"]=wall[across+(edge===1?2:1)];
            }
            if(!e.from3D)this.onBoxDraft?.(this._pendingRect);
        }
        if (this._moveDrag?.axis === "z") {
            const ip=this._c2img(this._mouse.x,this._mouse.y),drag=this._moveDrag;
            const obj=this.selected.type==="camera"?this.cameras[this.selected.index]:this.furniture[this.selected.index];
            const key=this.selected.type==="camera"?"height":"z";
            const height=Math.max(0,Math.round(drag.height+((ip.x-drag.start.x)-(ip.y-drag.start.y))/Math.SQRT2*(this.mmPerPx??1)));
            if(obj && height!==(obj[key]??0)){
                if(!drag.moved)this._snapshot();
                obj[key]=height;drag.moved=true;this.draw();this.onObjectsChanged?.();
            }
        } else if (this._moveDrag) {
            const ip = this._c2img(this._mouse.x, this._mouse.y);
            let dx = ip.x - this._moveDrag.last.x;
            let dy = ip.y - this._moveDrag.last.y;
            if (this._moveDrag.axis === "x") dy = 0;
            if (this._moveDrag.axis === "y") dx = 0;
            const slab = ["floor","ceiling"].includes(this.selected?.type);
            if (slab) ({dx,dy}=this._snapSlabMove(dx,dy,this._moveDrag.axis));
            if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6) {
                if(!this._moveDrag.moved)this._snapshot();
                this._translateSelected(dx, dy);
                this._moveDrag.last = slab ? {x:this._moveDrag.last.x+dx,y:this._moveDrag.last.y+dy} : ip;
                this._moveDrag.moved = true;
                this.onObjectsChanged?.();
            }
        }
        if (this._rotateDrag?.cameraPose) {
            this._dragCameraRotation(this._mouse);
        } else if (this._rotateDrag && this._rotateDrag.axis!=="y") {
            const drag=this._rotateDrag;
            drag.accum+=(drag.axis==="x"?drag.lastCanvas.y-this._mouse.y:this._mouse.x-drag.lastCanvas.x)*.01;
            drag.lastCanvas=this._mouse;
            const step=Math.PI/36,delta=Math.trunc(drag.accum/step)*step;
            if(delta&&!drag.moved)this._snapshot();
            if(delta && this._tiltSelected(drag.axis,delta)){drag.accum-=delta;drag.moved=true;this.onObjectsChanged?.();}
        } else if (this._rotateDrag) {
            const ip = this._c2img(this._mouse.x, this._mouse.y);
            const a = Math.atan2(ip.y - this._rotateDrag.center.y, ip.x - this._rotateDrag.center.x);
            if(!this._rotateDrag.moved && Math.abs(a-this._rotateDrag.lastAngle)>=Math.PI/72)this._snapshot();
            const changed = this.selected?.type === "camera"
                ? this._setSelectedCameraAngle(a)
                : this._rotateSelected(a - this._rotateDrag.lastAngle);
            if (changed) {
                this._rotateDrag.lastAngle = a;
                this._rotateDrag.moved = true;
                this.onObjectsChanged?.();
            }
        }
        // Redraw: pan, active drag, scale snap-hover, OR Draw hover-snap preview
        if (this._pan ||
            this._pendingRect || this._slabPath.length ||
            this._moveDrag ||
            this._rotateDrag ||
            this.tool === "scale" ||
            this.tool === "camera" ||
            RP3D_FURNITURE_PRESETS[this.tool] ||
            ((this.tool === "draw" || this.tool === "floor" || this.tool === "ceiling" || this.tool === "door" || this.tool === "hole" || this.tool === "window" || this.tool === "cornerCut" || this.tool === "box" || this.tool === "poster" || this.tool === "cylinder" || this.tool === "kitchen" || this.tool === "wardrobe" || this.tool === "cabinet") &&
             (this.wallRects.length || this.floorRects.length || this.ceilingRects.length || this.doorRects.length || this.holeRects.length || this.windowRects.length || this.angleWindowPolys.length || this.cornerCutPolys.length || this.furniture.length || this._furniturePath.length || this._angleWindow.length || this._cornerCut.length || this._wall2Path.length || this.closed))) {
            this.draw();
        }
    }
    _onLeave() {
        if (this._pan && !this.el.hasPointerCapture?.(this._panPointerId)) this._stopPan();
        if (!this._mouse) return;
        this._mouse = null;
        this._syncCursor();
        this._hoverAxis=null;this._hoverOpeningEnd=null;this.draw();
        if (this.tool === "camera" || this.tool === "scale" || RP3D_FURNITURE_PRESETS[this.tool]) {
            this.draw();
        }
    }
    _onUp(e) {
        if(!e.from3D)this.onBoxDraft?.(null);
        if (this._pan && !(e.buttons & 4)) this._stopPan();
        if(e.button===0&&this._openingResizeDrag){this._finishOpeningResize();return;}
        if (e.button === 0 && this._moveDrag) {
            const moved = this._moveDrag.moved;
            this._moveDrag = null;
            this._syncCursor();
            this.draw();
            if (moved) {
                this._suppressNextClick = true;
                this.onObjectsChanged?.();
                this.onSelectionChanged?.(this.selected);
            }
            return;
        }
        if (e.button === 0 && this._rotateDrag) {
            const moved = this._rotateDrag.moved;
            this._rotateDrag = null;
            this._syncCursor();
            this.draw();
            if (moved) {
                this._suppressNextClick = true;
                this.onObjectsChanged?.();
                this.onSelectionChanged?.(this.selected);
            }
            return;
        }
        if (e.button === 0 && this._pendingRect) {
            const r = this._pendingRect;
            this._pendingRect = null;
            if(["floor","ceiling"].includes(r.type)){
                if(r.startCanvas && !r.dragged){this.draw();return;}
                this._suppressNextClick=true;
            }
            if(r.type==="poster" && r.startCanvas && !r.dragged){
                if(!e.from3D)this._suppressNextClick=true;
                this.addFurnitureAt("poster",{x:r.x1,y:r.y1});return;
            }
            const w = Math.abs(r.x2 - r.x1);
            const h = Math.abs(r.y2 - r.y1);
            // Box dimensions are physical millimetres, not source-image pixels.
            const invalid = ["box","poster"].includes(r.type)
                ? (r.startCanvas && !r.dragged) || w*(this.mmPerPx??1)<1-1e-6 || h*(this.mmPerPx??1)<1-1e-6
                : w < 5 || h < 5;
            if (invalid) { this.draw(); return; }
            this._snapshot();
            const rect = {
                x1: Math.min(r.x1, r.x2), y1: Math.min(r.y1, r.y2),
                x2: Math.max(r.x1, r.x2), y2: Math.max(r.y1, r.y2),
            };
            if (r.type === "door") {
                this.doorRects.push(rect);
                this.selected = { type: "door", index: this.doorRects.length - 1 };
                this.onDoorRectAdded?.();
            } else if (r.type === "hole") {
                this.holeRects.push(rect);
                this.selected = { type: "hole", index: this.holeRects.length - 1 };
                this.onHoleRectAdded?.();
            } else if (r.type === "window") {
                this.windowRects.push(rect);
                this.selected = { type: "window", index: this.windowRects.length - 1 };
                this.onWindowRectAdded?.();
            } else if (r.type === "floor") {
                this.floorRects.push({ ...rect, pattern: this.floorPattern, direction: this.floorDirection });
                this.selected = { type: "floor", index: this.floorRects.length - 1 };
                this.onFloorRectAdded?.();
            } else if (r.type === "ceiling") {
                this.ceilingRects.push(rect);
                this.selected = { type: "ceiling", index: this.ceilingRects.length - 1 };
                this.onCeilingRectAdded?.();
            } else if (r.type === "rug") {
                const defaults=this.libraryFurniture("rug");
                this.furniture.push({...rect,kind:"rug",modelId:"rug-1",label:"Carpet",height:defaults.h,cornerRadius:Math.min(defaults.cornerRadius||0,Math.min(w,h)*(this.mmPerPx??1)/2),z:0,angle:0});
                this.selected={type:"furniture",index:this.furniture.length-1};if(!e.from3D)this._suppressNextClick=true;
                this.onFurnitureAdded?.();
            } else if (r.type === "poster") {
                const defaults=this.furnitureDefaults.poster;
                this.furniture.push({...rect,kind:"poster",label:"Poster",height:defaults.h,z:defaults.z,angle:0});
                this.selected={type:"furniture",index:this.furniture.length-1};
                if(!e.from3D)this._suppressNextClick=true;
                this.onFurnitureAdded?.();
            } else if (r.type === "box" || r.type === "cylinder") {
                const boxH = typeof this.boxDefaultHeight === "number" ? this.boxDefaultHeight : 1000;
                const isCylinder = r.type === "cylinder";
                this.furniture.push({ ...rect, kind: isCylinder ? "cylinder" : "box", label: isCylinder ? "Cylinder" : "Box", height: boxH, z: 0, angle: 0 });
                this.selected = { type: "furniture", index: this.furniture.length - 1 };
                this.onFurnitureAdded?.();
            } else if (r.type === "kitchen") {
                this.furniture.push({ ...rect, kind: "kitchen", modelId:"kitchen-new-3", label: "Island", z: 0, angle: 0, ...this.kitchenDefaults, height:this.kitchenDefaults.lowerTop });
                this.selected = { type: "furniture", index: this.furniture.length - 1 };
                this.onFurnitureAdded?.();
            } else {
                this.wallRects.push(rect);
                this.selected = { type: "wall", index: this.wallRects.length - 1 };
                this.onWallRectAdded?.();
            }
            this.onObjectsChanged?.();
            this.onSelectionChanged?.(this.selected);
            this.draw();
        }
    }

    _translateSelected(dx, dy) {
        if (!this.selected) return false;
        const moveRect = (r) => {
            r.x1 += dx; r.x2 += dx;
            r.y1 += dy; r.y2 += dy;
        };
        const { type, index } = this.selected;
        if (type === "camera") {
            const cam = this.cameras[index];
            if (!cam) return false;
            cam.x += dx; cam.y += dy;
        } else if (type === "furniture") {
            const obj = this.furniture[index];
            if (!obj) return false;
            moveRect(obj);
        } else if (type === "angleWindow") {
            const poly = this.angleWindowPolys[index];
            if (!poly) return false;
            for (const p of poly) { p.x += dx; p.y += dy; }
        } else if (type === "cornerCut") {
            const poly = this.cornerCutPolys[index];
            if (!poly) return false;
            for (const p of poly) { p.x += dx; p.y += dy; }
        } else {
            const list = type === "door" ? this.doorRects
                       : type === "hole" ? this.holeRects
                       : type === "window" ? this.windowRects
                       : type === "floor" ? this.floorRects
                       : type === "ceiling" ? this.ceilingRects
                       : type === "wall" ? this.wallRects
                       : null;
            if (!list?.[index]) return false;
            moveRect(list[index]);
            if(["floor","ceiling"].includes(type) && list[index].points)for(const p of list[index].points){p.x+=dx;p.y+=dy;}
        }
        this.draw();
        return true;
    }

    _selectionCenter(sel = this.selected) {
        if (!sel) return null;
        if (sel.type === "camera") {
            const cam = this.cameras[sel.index];
            return cam ? { x: cam.x, y: cam.y } : null;
        }
        if (sel.type === "furniture") {
            const obj = this.furniture[sel.index];
            return obj ? { x: (obj.x1 + obj.x2) * 0.5, y: (obj.y1 + obj.y2) * 0.5 } : null;
        }
        if (sel.type === "angleWindow") {
            const poly = this.angleWindowPolys[sel.index];
            if (!poly?.length) return null;
            return {
                x: poly.reduce((sum, p) => sum + p.x, 0) / poly.length,
                y: poly.reduce((sum, p) => sum + p.y, 0) / poly.length,
            };
        }
        if (sel.type === "cornerCut") {
            const poly = this.cornerCutPolys[sel.index];
            if (!poly?.length) return null;
            return {
                x: poly.reduce((sum, p) => sum + p.x, 0) / poly.length,
                y: poly.reduce((sum, p) => sum + p.y, 0) / poly.length,
            };
        }
        const list = sel.type === "door" ? this.doorRects
                   : sel.type === "hole" ? this.holeRects
                   : sel.type === "window" ? this.windowRects
                   : sel.type === "floor" ? this.floorRects
                   : sel.type === "ceiling" ? this.ceilingRects
                   : sel.type === "wall" ? this.wallRects
                   : null;
        const r = list?.[sel.index];
        return r ? { x: (r.x1 + r.x2) * 0.5, y: (r.y1 + r.y2) * 0.5 } : null;
    }

    _dragCameraRotation(cp) {
        const drag=this._rotateDrag,cam=this.cameras[this.selected.index],p=this._img2c(drag.center.x,drag.center.y);
        const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
        if(drag.handle){
            const {u,v}=drag.handle,det=u.x*v.y-u.y*v.x;
            if(!drag.handle.line&&Math.abs(det)>48*48*.1){
                const angleAt=point=>Math.atan2((u.x*(point.y-p.y)-u.y*(point.x-p.x))/det,((point.x-p.x)*v.y-(point.y-p.y)*v.x)/det);
                drag.accum+=wrap(angleAt(cp)-angleAt(drag.lastCanvas));
            }else{
                // A rotation plane seen edge-on projects to a line; drag along it.
                drag.accum+=((cp.x-drag.lastCanvas.x)*drag.tangent.x+(cp.y-drag.lastCanvas.y)*drag.tangent.y)*.01;
            }
        }else{
            const angle=Math.atan2(cp.y-p.y,cp.x-p.x);
            drag.accum-=wrap(angle-drag.lastAngle);drag.lastAngle=angle;
        }
        drag.lastCanvas=cp;
        const step=Math.PI/36,angle=Math.round(drag.accum/step)*step;
        if(angle===(drag.applied||0))return;
        if(!drag.moved)this._snapshot();
        Object.assign(cam,rotateCameraPose(drag.cameraPose,drag.axis,angle));
        drag.applied=angle;drag.moved=true;this.draw();this.onObjectsChanged?.();
    }

    _tiltSelected(axis,delta) {
        const obj=this.selected?.type==="camera"?this.cameras[this.selected.index]:this.selected?.type==="furniture"?this.furniture[this.selected.index]:null;
        if(!obj)return false;
        const field=axis==="x"?"pitch":"roll";
        obj[field]=(obj[field]||0)+delta;
        if(this.selected.type==="camera"&&field==="pitch")obj.pitch=Math.max(-Math.PI/2,Math.min(Math.PI/2,obj.pitch));
        this.draw();return true;
    }

    _rotateSelected(delta) {
        if (!this.selected) return false;
        const step = Math.PI / 36; // 5 degrees
        if (this.selected.type === "furniture") {
            const obj = this.furniture[this.selected.index];
            if (!obj) return false;
            const snapped = Math.round(Math.atan2(Math.sin(delta),Math.cos(delta)) / step) * step;
            if (Math.abs(snapped) < 1e-9) return false;
            obj.angle = (obj.angle || 0) + snapped;
            this.draw();
            return true;
        }
        if (this.selected.type !== "angleWindow" && this.selected.type !== "cornerCut") return false;
        const poly = this.selected.type === "cornerCut"
            ? this.cornerCutPolys[this.selected.index]
            : this.angleWindowPolys[this.selected.index];
        const center = this._selectionCenter(this.selected);
        if (!poly?.length || !center) return false;
        const snapped = Math.round(Math.atan2(Math.sin(delta),Math.cos(delta)) / step) * step;
        if (Math.abs(snapped) < 1e-9) return false;
        const cos = Math.cos(snapped), sin = Math.sin(snapped);
        for (const p of poly) {
            const x = p.x - center.x;
            const y = p.y - center.y;
            p.x = center.x + x * cos - y * sin;
            p.y = center.y + x * sin + y * cos;
        }
        this.draw();
        return true;
    }

    beginInteractiveTransform() {
        if (!this.selected) return false;
        this._interactiveSnapshotPending=true;
        return true;
    }

    _setSelectedCameraAngle(angle) {
        if (this.selected?.type !== "camera") return false;
        const cam = this.cameras[this.selected.index];
        if (!cam) return false;
        const step = Math.PI / 36; // 5 degrees
        const current = typeof cam.angle === "number" ? cam.angle : -Math.PI / 2;
        let next = Math.round(angle / step) * step;
        if (this._rotateDrag) {
            const delta = Math.round((angle - this._rotateDrag.lastAngle) / step) * step;
            if (Math.abs(delta) < 1e-9) return false;
            next = current + delta;
        }
        if (Math.abs((cam.angle ?? 0) - next) < 1e-9) return false;
        cam.angle = next;
        this.draw();
        return true;
    }

    _advanceFurniturePath() {
        if(this._choosingFurnitureSide)return this._finishFurniturePath();
        if(this._furniturePath.length<2)return false;
        this._choosingFurnitureSide=true;
        this._furnitureSide=this[`${this.tool}Defaults`][`${this.tool}Side`];
        this.onStatus?.("Choose the side with the cursor; click or press Enter to confirm; Esc cancels");
        this.draw();return true;
    }

    _updateFurnitureSide(ip) {
        if(!this._choosingFurnitureSide)return;
        let closest=Infinity,side=this._furnitureSide;
        for(let i=1;i<this._furniturePath.length;i++){
            const a=this._furniturePath[i-1],b=this._furniturePath[i],dx=b.x-a.x,dy=b.y-a.y,len2=dx*dx+dy*dy;
            if(!len2)continue;
            const t=Math.max(0,Math.min(1,((ip.x-a.x)*dx+(ip.y-a.y)*dy)/len2));
            const distance=Math.hypot(ip.x-a.x-t*dx,ip.y-a.y-t*dy),cross=dx*(ip.y-a.y)-dy*(ip.x-a.x);
            if(distance<closest){closest=distance;if(Math.abs(cross)/Math.sqrt(len2)*this.scale>2)side=cross>0?1:-1;}
        }
        this._furnitureSide=side;
    }

    _finishFurniturePath() {
        if (this._furniturePath.length < 2) return false;
        const kind=this.tool, isWardrobe=kind!=="kitchen";
        const sc=this.mmPerPx??1, settings={...this[`${kind}Defaults`]};
        if(this._choosingFurnitureSide)settings[`${kind}Side`]=this._furnitureSide;
        const path=this._furniturePath.map(p=>({x:p.x*sc,y:p.y*sc}));
        let bounds;
        try { bounds=kitchenBounds(kitchenFootprint(path,settings[`${kind}Depth`],settings[`${kind}Side`])); }
        catch { this.onStatus?.(`${kind==="cabinet"?"Sideboard":kind==="wardrobe"?"Wardrobe":"Kitchen"} path overlaps: adjust the line, side or depth`); return false; }
        const cx=(bounds.x1+bounds.x2)/2,cy=(bounds.y1+bounds.y2)/2;
        this._furniturePath=[];this._choosingFurnitureSide=false;
        this._snapshot();
        this.furniture.push({kind,modelId:kind==="cabinet"?"cabinet-1":isWardrobe?"wardrobe-1":"kitchen-new-1",label:kind==="cabinet"?"Sideboard":isWardrobe?"Wardrobe":"Kitchen",...settings,
            [`${kind}Modules`]:Math.min(12,Math.max(2,settings[`${kind}Modules`],path.length-1)),
            [`${kind}Path`]:path.map(p=>({x:p.x-cx,y:p.y-cy})),
            x1:bounds.x1/sc,x2:bounds.x2/sc,y1:bounds.y1/sc,y2:bounds.y2/sc,
            height:isWardrobe?settings.height:(settings.upperEnabled?settings.upperTop:settings.lowerTop),z:0,angle:0});
        this.selected={type:"furniture",index:this.furniture.length-1};
        this.onFurnitureAdded?.();this.onObjectsChanged?.();this.onSelectionChanged?.(this.selected);
        this.draw();return true;
    }

    _drawFurniturePath() {
        if (!this._furniturePath.length || !this._mouse) return;
        const cursor=this._snapEdges(this._c2img(this._mouse.x,this._mouse.y));
        const path=[...this._furniturePath],last=path.at(-1);
        if (!this._choosingFurnitureSide&&Math.hypot(last.x-cursor.x,last.y-cursor.y)*this.scale>3) path.push(cursor);
        const c=this.ctx,sc=this.mmPerPx??1,kind=this.tool,settings=this[`${kind}Defaults`];
        c.save();c.strokeStyle=this._selectionColor;c.fillStyle="rgba(127,201,138,.15)";c.lineWidth=1.5;
        try {
            const poly=kitchenFootprint(path,settings[`${kind}Depth`]/sc,this._choosingFurnitureSide?this._furnitureSide:settings[`${kind}Side`]);
            c.beginPath();poly.forEach((p,i)=>{const q=this._img2c(p.x,p.y);i?c.lineTo(q.x,q.y):c.moveTo(q.x,q.y);});
            c.closePath();c.fill();c.setLineDash([5,4]);c.stroke();c.setLineDash([]);
        } catch { c.strokeStyle="#d99974"; }
        c.beginPath();path.forEach((p,i)=>{const q=this._img2c(p.x,p.y);i?c.lineTo(q.x,q.y):c.moveTo(q.x,q.y);});c.stroke();
        for(const p of this._furniturePath){const q=this._img2c(p.x,p.y);c.beginPath();c.arc(q.x,q.y,3,0,Math.PI*2);c.fill();}
        c.restore();
    }

    syncFurnitureCeilingHeight(ceilingHeight) {
        this.ceilingHeight = ceilingHeight;
        for (const obj of this.furniture) if (obj.kind === "chandelier") {
            obj.ceilingOffset = Math.max(0,Number(obj.ceilingOffset ?? 200));
            obj.z = ceilingHeight - obj.ceilingOffset - obj.height;
        }
        const fit = (obj, kind, isDefault = false) => {
            // Older scenes have no mode flag: follow the ceiling until explicitly resized.
            if (isDefault || obj.autoCeilingHeight == null) obj.autoCeilingHeight = true;
            if (obj.autoCeilingHeight !== true) return;
            const top = Math.max(300, ceilingHeight - (isDefault ? 0 : (Number(obj.z) || 0)));
            if (kind === "wardrobe") obj.height = top;
            else {
                obj.upperTop = Math.max(obj.upperBottom + 100, top);
                if (!isDefault && obj.modelId !== "kitchen-new-3" && obj.upperEnabled !== false) obj.height = obj.upperTop;
            }
        };
        for (const kind of ["kitchen", "wardrobe"]) fit(this[`${kind}Defaults`], kind, true);
        for (const obj of this.furniture) if (obj.kind === "kitchen" || obj.kind === "wardrobe") fit(obj, obj.kind);
    }

    setPathFurnitureSetting(key,value,kind="kitchen") {
        const selected=this.selected?.type==="furniture"?this.furniture[this.selected.index]:null;
        const obj=selected?.kind===kind?selected:null;
        const defaults=this[`${kind}Defaults`], pathKey=`${kind}Path`, depthKey=`${kind}Depth`, sideKey=`${kind}Side`, modulesKey=`${kind}Modules`;
        const next={...defaults,...obj};
        if(key==="upperEnabled") next[key]=!!value;
        else if(key===sideKey) next[key]=Number(value)===-1?-1:1;
        else {
            if(!Number.isFinite(Number(value)))return false;
            const limits={[depthKey]:[200,1800],[modulesKey]:[Math.min(12,Math.max(2,(obj?.[pathKey]?.length||2)-1)),12],...(kind!=="kitchen"?{height:[300,4500]}:{lowerTop:[300,1400],upperBottom:[400,3500],upperTop:[600,4500]})};
            if(!limits[key])return false;
            next[key]=Math.max(limits[key][0],Math.min(limits[key][1],Math.round(Number(value))));
        }
        if ((kind === "wardrobe" && key === "height") || (kind === "kitchen" && key === "upperTop")) next.autoCeilingHeight = false;
        if(kind==="kitchen"){
            next.upperBottom=Math.max(next.lowerTop+100,next.upperBottom);
            next.upperTop=Math.max(next.upperBottom+100,next.upperTop);
        }
        if(obj?.[pathKey] && (key===depthKey||key===sideKey)){
            let bounds;
            try { bounds=kitchenBounds(kitchenFootprint(obj[pathKey],next[depthKey],next[sideKey])); }
            catch {this.onStatus?.(`${kind==="cabinet"?"Sideboard":kind==="wardrobe"?"Wardrobe":"Kitchen"} path overlaps: adjust the line, side or depth`);return false;}
            const ox=(bounds.x1+bounds.x2)/2,oy=(bounds.y1+bounds.y2)/2,sc=this.mmPerPx??1,a=obj.angle||0;
            const cx=(obj.x1+obj.x2)/2+(ox*Math.cos(a)-oy*Math.sin(a))/sc;
            const cy=(obj.y1+obj.y2)/2+(ox*Math.sin(a)+oy*Math.cos(a))/sc;
            const w=(bounds.x2-bounds.x1)/sc,d=(bounds.y2-bounds.y1)/sc;
            Object.assign(next,{x1:cx-w/2,x2:cx+w/2,y1:cy-d/2,y2:cy+d/2,[pathKey]:obj[pathKey].map(p=>({x:p.x-ox,y:p.y-oy}))});
        }
        if(obj){this._snapshot();Object.assign(obj,next,{height:kind!=="kitchen"?next.height:(next.upperEnabled&&obj.modelId!=="kitchen-new-3"?next.upperTop:next.lowerTop)});}
        for(const k of Object.keys(defaults))if(k!=="autoCeilingHeight")defaults[k]=next[k];
        this.draw();
        if(obj){this.onObjectsChanged?.();this.onSelectionChanged?.(this.selected);}
        return !!obj;
    }

    libraryFurniture(kind) {
        const entry = furnitureCatalog.find(e => e.kind === kind);
        if (!entry) return null;
        const defaults = this.libraryDefaults[kind] ||= { modelId: entry.id, label: entry.name, ...furnitureOptions(entry, kind === "rug" ? {cornerRadius:200} : {}), ...furnitureDimensions(entry) };
        if(kind === "rug" && defaults.cornerRadius == null)defaults.cornerRadius=200;
        if(kind==="table"&&!furnitureCatalog.some(e=>e.kind===kind&&e.id===defaults.modelId))Object.assign(defaults,{modelId:"table-1",label:"Square"});
        const model = furnitureCatalog.find(e => e.id === defaults.modelId);
        if (model?.footprintRatio) defaults.d = defaults.w * model.footprintRatio;
        return defaults;
    }

    setLibraryFurniture(kind, key, value) {
        const selected = this.selected?.type === "furniture" ? this.furniture[this.selected.index] : null;
        const obj = selected?.kind === kind ? selected : null;
        const current = obj || this.libraryFurniture(kind);
        if (!current) return false;
        const oldEntry = furnitureCatalog.find(e => e.id === current.modelId);
        const entry = key === "modelId" ? furnitureCatalog.find(e => e.id === value && e.kind === kind) : oldEntry;
        if (!entry) return false;
        if (key === "modelId" && current.modelId === value) return false;
        const before = oldEntry ? furnitureDimensions(oldEntry,current) : null;
        const next = { ...current, [key]: value, modelId: entry.id, label: entry.name };
        if (key === "modelId") Object.assign(next,furnitureOptions(entry,kind === "sofa" ? {sections:current.sections} : {}));
        const natural = furnitureDimensions(entry,next);
        const sc = this.mmPerPx ?? 1;
        let dims = obj ? {w:Math.abs(obj.x2-obj.x1)*sc,d:Math.abs(obj.y2-obj.y1)*sc,h:obj.height} : {w:current.w,d:current.d,h:current.h};
        if ((key === "modelId" || !before) && !(obj && kind === "kitchen")) dims = natural;
        else if (["corner","bedSize"].includes(key)) {
            for (const axis of ["w","d","h"]) dims[axis] = Math.round(dims[axis]*natural[axis]/before[axis]);
        }
        const minimum=furnitureMinimums(entry,next);
        if (["w","d","h"].includes(key)) dims[key] = Math.min(12000,Number(value)||minimum[key]);
        for (const axis of ["w","d","h"]) dims[axis]=Math.max(minimum[axis],dims[axis]);
        if(entry.footprintRatio){
            dims.w=Math.max(minimum.w,minimum.d/entry.footprintRatio,key==="d"?dims.d/entry.footprintRatio:dims.w);
            dims.d=dims.w*entry.footprintRatio;
        }
        if(kind==="rug")next.cornerRadius=Math.min(Math.max(0,Number(next.cornerRadius)||0),Math.min(dims.w,dims.d)/2);
        if (obj) {
            this._snapshot();
            const cx=(obj.x1+obj.x2)/2,cy=(obj.y1+obj.y2)/2;
            Object.assign(obj,{modelId:entry.id,label:entry.name,...furnitureOptions(entry,next),
                x1:cx-dims.w/sc/2,x2:cx+dims.w/sc/2,y1:cy-dims.d/sc/2,y2:cy+dims.d/sc/2,height:dims.h});
        }
        if (kind === "kitchen" && key === "modelId") {
            this._furniturePath = [];this._choosingFurnitureSide=false;
            this._cancelFurniturePlacement();
            if (obj) delete obj.kitchenPath;
        }
        this.libraryDefaults[kind] = {modelId:entry.id,label:entry.name,...furnitureOptions(entry,next),...dims};
        if(this._furniturePlacement)this.onFurniturePlacement?.(this._furniturePlacement);
        this.draw();
        if (obj) {
            this.onObjectsChanged?.();
            this.onSelectionChanged?.(this.selected);
        }
        return !!obj;
    }

    _cancelFurniturePlacement() {
        this._furniturePlacement = null;
        this.onFurniturePlacement?.(null);
    }

    _beginFurniturePlacement(kind, ip) {
        this.setSelection(null,true);
        this._furniturePlacement = {kind,x:ip.x,y:ip.y,angle:kind === "camera" ? -Math.PI/2 : 0};
        this.onFurniturePlacement?.(this._furniturePlacement);
        this.onStatus?.("Point the object forward · click or Enter to place · Esc cancels");
        this.draw();
    }

    _updateFurniturePlacement(ip) {
        const draft=this._furniturePlacement;
        if(!draft)return;
        const dx=ip.x-draft.x,dy=ip.y-draft.y;
        if(Math.hypot(dx,dy)*this.scale>8){
            let angle=Math.atan2(dy,dx)-(draft.kind === "camera" ? 0 : Math.PI/2);
            const snapped=Math.round(angle/(Math.PI/4))*(Math.PI/4);
            if(Math.abs(angle-snapped)<Math.PI/30)angle=snapped;
            draft.angle=Math.atan2(Math.sin(angle),Math.cos(angle));
        }
        this.onFurniturePlacement?.(draft);
    }

    _finishFurniturePlacement() {
        const draft=this._furniturePlacement;
        if(!draft)return false;
        this._cancelFurniturePlacement();
        if(draft.kind === "camera"){
            this._snapshot();
            this.cameras.push({...this._cameraDraftAt(draft),angle:draft.angle});
            this.selected={type:"camera",index:this.cameras.length-1};
            this._mouse=null;this.draw();
            this.onCameraAdded?.();this.onObjectsChanged?.();this.onSelectionChanged?.(this.selected);
            this.onStatus?.("Camera created · Move active");return true;
        }
        return this.addFurnitureAt(draft.kind,draft,draft.angle);
    }

    addFurnitureAt(kind, ip, angle = 0) {
        const preset = RP3D_FURNITURE_PRESETS[kind];
        if (!preset) return false;
        const library = this.libraryFurniture(kind);
        const dims = library || this.furnitureDefaults?.[kind] || preset;
        const sc = this.mmPerPx ?? 1;
        const w = dims.w / sc;
        const d = dims.d / sc;
        this._snapshot();
        this.furniture.push({
            kind,
            label: library?.label || preset.label,
            ...(library ? {modelId:library.modelId, ...furnitureOptions(furnitureCatalog.find(e=>e.id===library.modelId),library)} : {}),
            x1: ip.x - w / 2,
            y1: ip.y - d / 2,
            x2: ip.x + w / 2,
            y2: ip.y + d / 2,
            height: dims.h,
            seatHeight: preset.seatH,
            z: kind==="tv"?900:(dims.z??preset.z??0),
            angle,
        });
        this.selected = { type: "furniture", index: this.furniture.length - 1 };
        this.onFurnitureAdded?.();
        this.onObjectsChanged?.();
        this.onSelectionChanged?.(this.selected);
        this.draw();
        return true;
    }

    getSelectedObjectPosition() {
        if (!this.selected) return null;
        const sc = this.mmPerPx ?? 1;
        const origin = this._sceneOrigin();
        const center = this._selectionCenter(this.selected);
        if (!center) return null;
        let z = 0;
        let label = this.selected.type;
        if (this.selected.type === "camera") {
            const cam = this.cameras[this.selected.index];
            z = cam?.height ?? 1200;
            label = `Camera ${this.selected.index + 1}`;
        } else if (this.selected.type === "furniture") {
            const obj = this.furniture[this.selected.index];
            z = obj?.z ?? 0;
            label = obj?.label || "Object";
        } else if (this.selected.type === "ceiling") {
            z = 0;
            label = "Ceiling";
        } else {
            label = this.selected.type.charAt(0).toUpperCase() + this.selected.type.slice(1);
        }
        return {
            label,
            x: Math.round((center.x - origin.x) * sc),
            y: Math.round((center.y - origin.y) * sc),
            z: Math.round(z),
        };
    }

    setSelectedObjectPosition(axis, valueMm) {
        if (!this.selected) return false;
        const sc = this.mmPerPx ?? 1;
        const origin = this._sceneOrigin();
        const center = this._selectionCenter(this.selected);
        if (!center) return false;
        if (axis === "x" || axis === "y") {
            const target = axis === "x" ? origin.x + valueMm / sc : origin.y + valueMm / sc;
            const delta = target - center[axis];
            if (Math.abs(delta) < 1e-6) return false;
            this._snapshot();
            const ok = axis === "x" ? this._translateSelected(delta, 0) : this._translateSelected(0, delta);
            if (ok) {
                this.onObjectsChanged?.();
                this.onSelectionChanged?.(this.selected);
            }
            return ok;
        }
        if (axis === "z") {
            if (this.selected.type === "camera") {
                const cam = this.cameras[this.selected.index];
                if (!cam) return false;
                this._snapshot();
                cam.height = Math.max(0, Math.round(valueMm));
            } else if (this.selected.type === "furniture") {
                const obj = this.furniture[this.selected.index];
                if (!obj) return false;
                this._snapshot();
                obj.z = Math.max(0, Math.round(valueMm));
                if(obj.kind==="chandelier")obj.ceilingOffset=Math.max(0,(this.ceilingHeight||2600)-obj.height-obj.z);
            } else {
                return false;
            }
            this.draw();
            this.onObjectsChanged?.();
            this.onSelectionChanged?.(this.selected);
            return true;
        }
        return false;
    }

    getSelectedBoxDimensions() {
        const obj = this.selected?.type === "furniture" ? this.furniture[this.selected.index] : null;
        if (!obj || !["box","cylinder","poster"].includes(obj.kind)) return null;
        const sc = this.mmPerPx ?? 1;
        return {
            w: Math.round(Math.abs(obj.x2 - obj.x1) * sc),
            d: Math.round(Math.abs(obj.y2 - obj.y1) * sc),
            h: Math.round(obj.height || 500),
        };
    }

    setSelectedBoxDimension(axis, valueMm) {
        const obj = this.selected?.type === "furniture" ? this.furniture[this.selected.index] : null;
        if (!obj || !["box","cylinder","poster"].includes(obj.kind)) {
            if(this.tool==="poster" && ["w","d","h"].includes(axis))this.furnitureDefaults.poster[axis]=Math.max(1,Math.round(valueMm));
            else if (axis === "h") this.boxDefaultHeight = Math.max(1, Math.round(valueMm));
            return false;
        }
        const sc = this.mmPerPx ?? 1;
        const cx = (obj.x1 + obj.x2) * 0.5;
        const cy = (obj.y1 + obj.y2) * 0.5;
        this._snapshot();
        if (axis === "w") {
            const half = Math.max(1, valueMm) / sc / 2;
            obj.x1 = cx - half; obj.x2 = cx + half;
        } else if (axis === "d") {
            const half = Math.max(1, valueMm) / sc / 2;
            obj.y1 = cy - half; obj.y2 = cy + half;
        } else if (axis === "h") {
            obj.height = Math.max(1, Math.round(valueMm));
            if(obj.kind!=="poster")this.boxDefaultHeight = obj.height;
        } else {
            return false;
        }
        this.draw();
        this.onObjectsChanged?.();
        this.onSelectionChanged?.(this.selected);
        return true;
    }

    getSelectedFurnitureDimensions(kind) {
        const obj = this.selected?.type === "furniture" ? this.furniture[this.selected.index] : null;
        const label = String(obj?.label || "").toLowerCase();
        const matchesKind = obj?.kind === kind
            || (kind === "sofa" && label === "sofa")
            || (kind === "bed" && label === "bed");
        const src = matchesKind ? obj : (this.furnitureDefaults?.[kind] || RP3D_FURNITURE_PRESETS[kind]);
        if (!src) return null;
        const sc = this.mmPerPx ?? 1;
        const fromRect = src.x1 !== undefined && src.x2 !== undefined;
        let w = Math.round(fromRect ? Math.abs(src.x2 - src.x1) * sc : src.w);
        let d = Math.round(fromRect ? Math.abs(src.y2 - src.y1) * sc : src.d);
        let h = Math.round(src.height ?? src.h ?? 500);
        if (kind === "sofa" && !src.modelId) {
            w = Math.max(300, w);
            d = Math.max(300, d);
            h = Math.max(900, h);
        }
        return {
            w,
            d,
            h,
            active: matchesKind,
        };
    }

    normalizeFurniture() {
        let changed = false;
        const sc = this.mmPerPx ?? 1;
        const minSofaW = 300 / sc;
        const minSofaD = 300 / sc;
        for (const obj of this.furniture) {
            if(obj.kind==="table"&&obj.modelId&&!furnitureCatalog.some(e=>e.kind==="table"&&e.id===obj.modelId)){
                obj.modelId="table-1";obj.label="Square";changed=true;
            }
            if (obj.modelId) {
                const entry=furnitureCatalog.find(e=>e.id===obj.modelId);
                if(entry?.footprintRatio){
                    const d=Math.abs(obj.x2-obj.x1)*entry.footprintRatio,cy=(obj.y1+obj.y2)/2;
                    if(Math.abs(Math.abs(obj.y2-obj.y1)-d)>1e-6){obj.y1=cy-d/2;obj.y2=cy+d/2;changed=true;}
                }
                continue;
            }
            if (obj?.kind !== "sofa" && String(obj?.label || "").toLowerCase() !== "sofa") continue;
            const cx = ((obj.x1 ?? 0) + (obj.x2 ?? 0)) * 0.5;
            const cy = ((obj.y1 ?? 0) + (obj.y2 ?? 0)) * 0.5;
            const w = Math.abs((obj.x2 ?? 0) - (obj.x1 ?? 0));
            const d = Math.abs((obj.y2 ?? 0) - (obj.y1 ?? 0));
            if (w < minSofaW) {
                obj.x1 = cx - minSofaW / 2;
                obj.x2 = cx + minSofaW / 2;
                changed = true;
            }
            if (d < minSofaD) {
                obj.y1 = cy - minSofaD / 2;
                obj.y2 = cy + minSofaD / 2;
                changed = true;
            }
            if ((obj.height ?? 0) < 900) {
                obj.height = 900;
                changed = true;
            }
        }
        return changed;
    }

    setSelectedFurnitureDimension(kind, axis, valueMm) {
        let value = Math.max(1, Math.round(valueMm));
        if (kind === "sofa") {
            if (axis === "w") value = Math.max(300, value);
            if (axis === "d") value = Math.max(300, value);
            if (axis === "h") value = Math.max(900, value);
        }
        const obj = this.selected?.type === "furniture" ? this.furniture[this.selected.index] : null;
        const label = String(obj?.label || "").toLowerCase();
        const active = obj?.kind === kind
            || (kind === "sofa" && label === "sofa")
            || (kind === "bed" && label === "bed");
        if (!active) {
            if (!this.furnitureDefaults[kind]) this.furnitureDefaults[kind] = { ...RP3D_FURNITURE_PRESETS[kind] };
            this.furnitureDefaults[kind][axis] = value;
            return false;
        }

        const sc = this.mmPerPx ?? 1;
        const cx = (obj.x1 + obj.x2) * 0.5;
        const cy = (obj.y1 + obj.y2) * 0.5;
        this._snapshot();
        if (axis === "w") {
            const half = value / sc / 2;
            obj.x1 = cx - half; obj.x2 = cx + half;
        } else if (axis === "d") {
            const half = value / sc / 2;
            obj.y1 = cy - half; obj.y2 = cy + half;
        } else if (axis === "h") {
            obj.height = value;
        } else {
            return false;
        }
        if (this.furnitureDefaults[kind]) {
            const dims = this.getSelectedFurnitureDimensions(kind);
            this.furnitureDefaults[kind] = { w: dims.w, d: dims.d, h: dims.h };
        }
        this.draw();
        this.onObjectsChanged?.();
        this.onSelectionChanged?.(this.selected);
        return true;
    }

    getSelectedKitchenHeights() {
        const obj = this.selected?.type === "furniture" ? this.furniture[this.selected.index] : null;
        const src = obj?.kind === "kitchen" ? obj : this.kitchenDefaults;
        return {
            lowerTop: Math.round(src.lowerTop ?? 900),
            upperBottom: Math.round(src.upperBottom ?? 1500),
            upperTop: Math.round(src.upperTop ?? 2400),
            active: obj?.kind === "kitchen",
        };
    }

    setSelectedKitchenHeight(key, valueMm) {
        return this.setPathFurnitureSetting(key,valueMm);
    }

    // Photoshop-style snap: align to existing rect edges / polygon vertices / own start corner.
    // Threshold expressed in canvas pixels for zoom-invariant feel.
    _snapSlabMove(dx, dy, axis = "free", threshold = 14 / Math.max(this.scale, .0001)) {
        if(this.snapEnabled===false){this._slabSnapGuides=null;return {dx,dy};}
        const sel=this.selected,rect=sel?.type === "floor" ? this.floorRects[sel.index] : sel?.type === "ceiling" ? this.ceilingRects[sel.index] : null;
        if (!rect) return {dx,dy};
        const points=rect.points || [{x:rect.x1,y:rect.y1},{x:rect.x2,y:rect.y2}];
        let sx=0,sy=0,bestX=threshold,bestY=threshold,snapX=null,snapY=null;
        for (const wall of this.wallRects) {
            if (axis !== "y" && rect.y2+dy >= wall.y1-threshold && rect.y1+dy <= wall.y2+threshold) {
                for (const edge of [wall.x1,wall.x2]) for (const p of points) {
                    const delta=edge-(p.x+dx);
                    if (Math.abs(delta)<bestX) { bestX=Math.abs(delta);sx=delta;snapX=edge; }
                }
            }
            if (axis !== "x" && rect.x2+dx >= wall.x1-threshold && rect.x1+dx <= wall.x2+threshold) {
                for (const edge of [wall.y1,wall.y2]) for (const p of points) {
                    const delta=edge-(p.y+dy);
                    if (Math.abs(delta)<bestY) { bestY=Math.abs(delta);sy=delta;snapY=edge; }
                }
            }
        }
        this._slabSnapGuides={x:snapX,y:snapY};
        return {dx:dx+sx,dy:dy+sy};
    }

    _snapEdges(ip, ignoreRect = null) {
        if(this.snapEnabled===false){
            const type=this._openingResizeDrag?.slab?null:this._pendingRect?.type||this.tool;
            return ["draw","window","door","hole","cornerCut"].includes(type)
                ? this._snapLocalWall(ip,ignoreRect) : {x:ip.x,y:ip.y};
        }
        const thresh = 14 / Math.max(this.scale, 0.0001);
        let sx = ip.x, sy = ip.y;
        let bestDx = thresh, bestDy = thresh;

        const tryX = ex => { const d = Math.abs(ip.x - ex); if (d < bestDx) { bestDx = d; sx = ex; } };
        const tryY = ey => { const d = Math.abs(ip.y - ey); if (d < bestDy) { bestDy = d; sy = ey; } };

        for (const r of this.wallRects) {
            tryX(r.x1); tryX(r.x2);
            tryY(r.y1); tryY(r.y2);
        }
        for(const p of this._slabPath){tryX(p.x);tryY(p.y);}
        for (const r of this.floorRects) {
            if(r===ignoreRect)continue;
            if(r.points){for(const p of r.points){tryX(p.x);tryY(p.y);}continue;}
            tryX(r.x1); tryX(r.x2);
            tryY(r.y1); tryY(r.y2);
        }
        for (const r of this.ceilingRects) {
            if(r===ignoreRect)continue;
            if(r.points){for(const p of r.points){tryX(p.x);tryY(p.y);}continue;}
            tryX(r.x1); tryX(r.x2);
            tryY(r.y1); tryY(r.y2);
        }
        for (const r of this.doorRects) {
            if(r===ignoreRect)continue;
            tryX(r.x1); tryX(r.x2);
            tryY(r.y1); tryY(r.y2);
        }
        for (const r of this.holeRects) {
            if(r===ignoreRect)continue;
            tryX(r.x1); tryX(r.x2);
            tryY(r.y1); tryY(r.y2);
        }
        for (const r of this.windowRects) {
            if(r===ignoreRect)continue;
            tryX(r.x1); tryX(r.x2);
            tryY(r.y1); tryY(r.y2);
        }
        for (const poly of this.angleWindowPolys) {
            for (const p of poly) { tryX(p.x); tryY(p.y); }
        }
        for (const p of this._angleWindow) { tryX(p.x); tryY(p.y); }
        for (const poly of this.cornerCutPolys) {
            for (const p of poly) { tryX(p.x); tryY(p.y); }
        }
        for (const p of this._cornerCut) { tryX(p.x); tryY(p.y); }
        for (const p of this._furnitureSnapCorners()) { tryX(p.x); tryY(p.y); }
        for (const p of this._furniturePath) { tryX(p.x); tryY(p.y); }
        for (const p of this._wall2Path) { tryX(p.x); tryY(p.y); }
        if (this.closed) {
            for (const p of this.polygon) { tryX(p.x); tryY(p.y); }
        }
        if (this._pendingRect) {
            tryX(this._pendingRect.x1);
            tryY(this._pendingRect.y1);
        }
        return { x: sx, y: sy };
    }

    _nearbyOpeningWall(point) {
        const threshold=14/Math.max(this.scale,.0001);
        let best=null,distance=threshold;
        for(const wall of this.wallRects){
            const x=Math.max(wall.x1,Math.min(wall.x2,point.x)),y=Math.max(wall.y1,Math.min(wall.y2,point.y));
            const d=Math.hypot(point.x-x,point.y-y);
            if(d<distance){best=wall;distance=d;}
        }
        return best;
    }

    _snapLocalWall(point, ignoreRect = null) {
        const threshold=14/Math.max(this.scale,.0001);
        let nearest=null,distance=threshold;
        for(const wall of this.wallRects){
            if(wall===ignoreRect)continue;
            const x=Math.max(wall.x1,Math.min(wall.x2,point.x)),y=Math.max(wall.y1,Math.min(wall.y2,point.y));
            // Finite boundary segments, never the infinite axes of other walls.
            for(const p of [{x:wall.x1,y},{x:wall.x2,y},{x,y:wall.y1},{x,y:wall.y2}]){
                const d=Math.hypot(point.x-p.x,point.y-p.y);
                if(d<distance){nearest={point:p,wall};distance=d;}
            }
        }
        if(!nearest)return {x:point.x,y:point.y};
        const {wall}=nearest;
        let corner=null,cornerDistance=threshold;
        for(const x of [wall.x1,wall.x2])for(const y of [wall.y1,wall.y2]){
            const d=Math.hypot(point.x-x,point.y-y);
            if(d<cornerDistance){corner={x,y};cornerDistance=d;}
        }
        return corner||nearest.point;
    }

    // Test whether an image-space X value coincides exactly with an existing wall/polygon X
    _isSnappedX(val) {
        for (const p of this._furnitureSnapCorners()) if (val === p.x) return true;
        for (const p of this._furniturePath) if (val === p.x) return true;
        for (const r of this.wallRects) if (val === r.x1 || val === r.x2) return true;
        for (const p of this._slabPath) if (val === p.x) return true;
        for (const r of this.floorRects) if (r.points ? r.points.some(p=>val===p.x) : val === r.x1 || val === r.x2) return true;
        for (const r of this.ceilingRects) if (r.points ? r.points.some(p=>val===p.x) : val === r.x1 || val === r.x2) return true;
        for (const r of this.doorRects) if (val === r.x1 || val === r.x2) return true;
        for (const r of this.holeRects) if (val === r.x1 || val === r.x2) return true;
        for (const r of this.windowRects) if (val === r.x1 || val === r.x2) return true;
        for (const poly of this.angleWindowPolys) for (const p of poly) if (val === p.x) return true;
        for (const p of this._angleWindow) if (val === p.x) return true;
        for (const poly of this.cornerCutPolys) for (const p of poly) if (val === p.x) return true;
        for (const p of this._cornerCut) if (val === p.x) return true;
        for (const p of this._wall2Path) if (val === p.x) return true;
        if (this.closed) for (const p of this.polygon) if (val === p.x) return true;
        return false;
    }
    _isSnappedY(val) {
        for (const p of this._furnitureSnapCorners()) if (val === p.y) return true;
        for (const p of this._furniturePath) if (val === p.y) return true;
        for (const r of this.wallRects) if (val === r.y1 || val === r.y2) return true;
        for (const p of this._slabPath) if (val === p.y) return true;
        for (const r of this.floorRects) if (r.points ? r.points.some(p=>val===p.y) : val === r.y1 || val === r.y2) return true;
        for (const r of this.ceilingRects) if (r.points ? r.points.some(p=>val===p.y) : val === r.y1 || val === r.y2) return true;
        for (const r of this.doorRects) if (val === r.y1 || val === r.y2) return true;
        for (const r of this.holeRects) if (val === r.y1 || val === r.y2) return true;
        for (const r of this.windowRects) if (val === r.y1 || val === r.y2) return true;
        for (const poly of this.angleWindowPolys) for (const p of poly) if (val === p.y) return true;
        for (const p of this._angleWindow) if (val === p.y) return true;
        for (const poly of this.cornerCutPolys) for (const p of poly) if (val === p.y) return true;
        for (const p of this._cornerCut) if (val === p.y) return true;
        for (const p of this._wall2Path) if (val === p.y) return true;
        if (this.closed) for (const p of this.polygon) if (val === p.y) return true;
        return false;
    }
    _onWheel(e) {
        e.preventDefault();
        const f  = e.deltaY < 0 ? 1.1 : 1 / 1.1;
        const mx = e.offsetX, my = e.offsetY;
        this.tx = mx - (mx - this.tx) * f;
        this.ty = my - (my - this.ty) * f;
        this.scale *= f;
        this.draw();
    }

    async _onClick(e) {
        if (e.button !== 0) return;
        if (this._suppressNextClick) {
            this._suppressNextClick = false;
            return;
        }
        const cp = this._evCanvas(e);
        const ip = this._c2img(cp.x, cp.y);
        if(this._furniturePlacement){
            if(e.detail>1)return;
            this._updateFurniturePlacement(ip);this._finishFurniturePlacement();return;
        }
        if (!e.from3D && this._hitScaleRef(cp) && !this._hitMoveGizmo(cp) && !this._hitRotateGizmo(cp)) return;

        if(this.tool === "rug")return;
        if(this.tool === "floor" || this.tool === "ceiling") {
            if(e.detail>1)return;
            const point=this._snapEdges(ip),first=this._slabPath[0],last=this._slabPath.at(-1);
            if(first && this._slabPath.length>=3 && Math.hypot(point.x-first.x,point.y-first.y)*this.scale<12){this._finishSlabPath();return;}
            if(!last || Math.hypot(point.x-last.x,point.y-last.y)*this.scale>3)this._slabPath.push({x:point.x,y:point.y});
            this.onStatus?.(`${this.tool === "ceiling" ? "Ceiling" : "Floor"}: click corners; close the contour or press Enter; Esc cancels`);
            this.draw();return;
        }
        if (this.tool === "kitchen" || this.tool === "wardrobe" || this.tool === "cabinet") {
            if ((this.tool === "kitchen" && this.libraryFurniture("kitchen").modelId === "kitchen-new-3") || e.detail > 1) return;
            if(this._choosingFurnitureSide){this._updateFurnitureSide(ip);this._finishFurniturePath();return;}
            const p = this._snapEdges(ip), last = this._furniturePath.at(-1);
            if (!last || Math.hypot(p.x-last.x,p.y-last.y)*this.scale > 3) this._furniturePath.push({x:p.x,y:p.y});
            this.onStatus?.("Click along the wall; Enter to choose the side");
            this.draw();
            return;
        }
        if (this.tool === "select") {
            const hit = this._hitTestRect(ip);
            this.setSelection(hit, true);
            if (this.selected && (!hit || hit.type !== this.selected.type || (hit.index ?? 0) !== (this.selected.index ?? 0))) {
                this.onStatus?.("Selection locked · press Esc to clear");
                this.onSelectionChanged?.(this.selected);
                return;
            }
            this.setSelection(hit, true);
            const label = hit?.type === "camera" ? "Camera"
                        : hit?.type === "furniture" ? (this.furniture[hit.index]?.label || "Object")
                        : hit?.type === "door" ? "Door opening"
                        : hit?.type === "hole" ? "Hole"
                        : hit?.type === "window" ? "Windows"
                        : hit?.type === "angleWindow" ? "Window Angle"
                        : hit?.type === "cornerCut" ? "Corner opening"
                        : hit?.type === "floor" ? "Floor"
                        : hit?.type === "ceiling" ? "Ceiling"
                        : "Wall";
            this.onStatus?.(hit ? `${label} selected · Delete removes it` : "Nothing selected");
            this.onSelectionChanged?.(this.selected);
        } else if (this.tool === "move") {
            const gizmo = this._hitMoveGizmo(cp);
            const hit = this._hitTestRect(ip);
            if (!gizmo && !hit) {
                this.setTool("select");
                this.setSelection(null);
                this.onStatus?.("Select");
                return;
            }
            const target = gizmo ? this.selected : hit;
            if (!this._sameSelection(this.selected, target)) this.setSelection(target, true);
            this.onSelectionChanged?.(this.selected);
            this.onStatus?.("Move: drag selected object on the plan");
        } else if (this.tool === "rotate") {
            const gizmo = this._hitRotateGizmo(cp);
            const hit = this._hitTestRect(ip);
            if (!gizmo && !hit) {
                this.setTool("select");
                this.setSelection(null);
                this.onStatus?.("Select");
                return;
            }
            const target = gizmo ? this.selected : hit;
            if (!this._sameSelection(this.selected, target)) this.setSelection(target, true);
            this.onSelectionChanged?.(this.selected);
            this.onStatus?.(this.selected ? "Rotate: drag around selected object · snaps to 5°" : "Rotate: select a camera first");
        } else if (this.tool === "camera") {
            if(e.detail>1)return;
            this._beginFurniturePlacement("camera",ip);
        } else if (RP3D_FURNITURE_PRESETS[this.tool]) {
            if(e.detail>1)return;
            if(RP3D_FACING_KINDS.has(this.tool))this._beginFurniturePlacement(this.tool,ip);
            else {
                this.addFurnitureAt(this.tool, ip);
                this.onStatus?.(`${RP3D_FURNITURE_PRESETS[this.tool].label} created - use Move or Object Position`);
            }
        } else if (this.tool === "cornerCut") {
            const s = this._snapEdges(ip);
            const first = this._cornerCut[0];
            if (first && this._cornerCut.length >= 3) {
                const firstC = this._img2c(first.x, first.y);
                const snappedC = this._img2c(s.x, s.y);
                if (Math.hypot(cp.x - firstC.x, cp.y - firstC.y) <= 16 ||
                    Math.hypot(snappedC.x - firstC.x, snappedC.y - firstC.y) <= 2) {
                    this.commitCornerCut();
                    this.onStatus?.("Corner opening closed");
                    return;
                }
            }
            this._cornerCut.push({ x: s.x, y: s.y });
            this.draw();
            this.onObjectsChanged?.();
            this.onStatus?.(this._cornerCut.length >= 3 ? "Corner opening: click the first point to close" : "Corner opening: add at least 3 points");
        } else if (this.tool === "scale") {
            if (!this.img) {
                this.onStatus?.("Сначала загрузите план");
                return;
            }
            const v = this._refP1 ? this._snapScalePoint(ip) : this._snapEdges(ip);
            if (!this._refP1) {
                this._refP1 = { x: v.x, y: v.y };
                this.onStatus?.("Set Scale: кликните вторую точку известного размера");
                this.draw();
            } else {
                if (v.x === this._refP1.x && v.y === this._refP1.y) {
                    this._refP1 = null; this.draw();
                    this.onStatus?.("Set Scale: отменено, точки совпали");
                    return;
                }
                const len = Math.hypot(v.x - this._refP1.x, v.y - this._refP1.y);
                if (this._scalePromptOpen) return;
                const first = { ...this._refP1 };
                this._scalePromptOpen = true;
                let raw;
                try {
                    raw = await requestEditorValue({ owner: this.el, title: "Set Scale", label: "Length (mm)", positiveNumber: true,
                        returnFocus: this.el.getRootNode().querySelector('#rp-tool-scale') });
                } finally { this._scalePromptOpen = false; }
                if (!this.el.isConnected || this.tool !== "scale") return;
                const mm  = parseFloat(raw);
                if (isNaN(mm) || mm <= 0) { this._refP1 = null; this.draw(); return; }
                this._snapshot();
                const ratio=(mm/len)/(this.mmPerPx??1);
                for(const obj of this.furniture){const pathKey=`${obj.kind}Path`,depthKey=`${obj.kind}Depth`;if(obj[pathKey]){obj[pathKey]=obj[pathKey].map(p=>({x:p.x*ratio,y:p.y*ratio}));obj[depthKey]=(obj[depthKey]||600)*ratio;}}
                this.mmPerPx  = mm / len;
                this.scaleRef = { x1: first.x, y1: first.y,
                                  x2: v.x,          y2: v.y, mm };
                this._refP1   = null;
                this.onScaleSet?.(this.mmPerPx);
                this.draw();
            }
        }
    }

    _hitTestRect(ip) {
        const hit = (r) => ip.x >= r.x1 && ip.x <= r.x2 && ip.y >= r.y1 && ip.y <= r.y2;
        const hitFurniture = (r) => {
            const cx = (r.x1 + r.x2) * 0.5;
            const cy = (r.y1 + r.y2) * 0.5;
            const a = -(r.angle || 0);
            const dx = ip.x - cx;
            const dy = ip.y - cy;
            const x = cx + dx * Math.cos(a) - dy * Math.sin(a);
            const y = cy + dx * Math.sin(a) + dy * Math.cos(a);
            if(r.kind==="rug"){
                const radius=Math.min(Math.max(0,r.cornerRadius||0)/(this.mmPerPx??1),(r.x2-r.x1)/2,(r.y2-r.y1)/2);
                const px=Math.max(r.x1+radius,Math.min(x,r.x2-radius)),py=Math.max(r.y1+radius,Math.min(y,r.y2-radius));
                return Math.hypot(x-px,y-py)<=radius;
            }
            const pathKey=`${r.kind}Path`;
            if (r[pathKey]) {
                const sc = this.mmPerPx ?? 1;
                return this._pointInPoly({x:(x-cx)*sc,y:(y-cy)*sc}, kitchenFootprint(r[pathKey],r[`${r.kind}Depth`]||600,r[`${r.kind}Side`]||1));
            }
            return x >= Math.min(r.x1, r.x2) && x <= Math.max(r.x1, r.x2) &&
                   y >= Math.min(r.y1, r.y2) && y <= Math.max(r.y1, r.y2);
        };
        const camRadius = 16 / Math.max(this.scale, 0.0001);
        for (let i = this.cameras.length - 1; i >= 0; i--) {
            const cam = this.cameras[i];
            if (Math.hypot(ip.x - cam.x, ip.y - cam.y) <= camRadius) return { type: "camera", index: i };
        }
        const furnitureOrder=this.furniture.map((_,i)=>i).sort((a,b)=>(this.furniture[a].kind==="rug")-(this.furniture[b].kind==="rug")||b-a);
        for(const i of furnitureOrder)if(hitFurniture(this.furniture[i]))return {type:"furniture",index:i};
        for (let i = this.angleWindowPolys.length - 1; i >= 0; i--) {
            if (this._pointInPoly(ip, this.angleWindowPolys[i])) return { type: "angleWindow", index: i };
        }
        for (let i = this.cornerCutPolys.length - 1; i >= 0; i--) {
            if (this._pointInPoly(ip, this.cornerCutPolys[i])) return { type: "cornerCut", index: i };
        }
        for (let i = this.windowRects.length - 1; i >= 0; i--) {
            if (hit(this.windowRects[i])) return { type: "window", index: i };
        }
        for (let i = this.holeRects.length - 1; i >= 0; i--) {
            if (hit(this.holeRects[i])) return { type: "hole", index: i };
        }
        for (let i = this.doorRects.length - 1; i >= 0; i--) {
            if (hit(this.doorRects[i])) return { type: "door", index: i };
        }
        for (let i = this.ceilingRects.length - 1; i >= 0; i--) {
            if (floorContains(this.ceilingRects[i],ip)) return { type: "ceiling", index: i };
        }
        for (let i = this.floorRects.length - 1; i >= 0; i--) {
            if (floorContains(this.floorRects[i],ip)) return { type: "floor", index: i };
        }
        for (let i = this.wallRects.length - 1; i >= 0; i--) {
            if (hit(this.wallRects[i])) return { type: "wall", index: i };
        }
        return null;
    }

    _pointInPoly(p, poly) {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const a = poly[i], b = poly[j];
            const crosses = ((a.y > p.y) !== (b.y > p.y)) &&
                (p.x < (b.x - a.x) * (p.y - a.y) / ((b.y - a.y) || 1e-9) + a.x);
            if (crosses) inside = !inside;
        }
        return inside;
    }

    deleteSelected() {
        if(this._openingResizeDrag)this._finishOpeningResize();
        if (!this.selected) return false;
        const { type, index } = this.selected;
        const list = type === "camera" ? this.cameras
                   : type === "furniture" ? this.furniture
                   : type === "door" ? this.doorRects
                   : type === "hole" ? this.holeRects
                   : type === "window" ? this.windowRects
                   : type === "angleWindow" ? this.angleWindowPolys
                   : type === "cornerCut" ? this.cornerCutPolys
                   : type === "floor" ? this.floorRects
                   : type === "ceiling" ? this.ceilingRects
                   : this.wallRects;
        if (index < 0 || index >= list.length) {
            this.selected = null;
            return false;
        }
        this._snapshot();
        list.splice(index, 1);
        this.selected = null;
        this.draw();
        this.onObjectsChanged?.();
        this.onSelectionChanged?.(null);
        return true;
    }

    _hitScaleRef(cp) {
        if (!this.scaleRef) return false;
        const a = this._img2c(this.scaleRef.x1, this.scaleRef.y1);
        const b = this._img2c(this.scaleRef.x2, this.scaleRef.y2);
        const dx = b.x-a.x, dy = b.y-a.y, len2 = dx*dx+dy*dy;
        const t = len2 ? Math.max(0,Math.min(1,((cp.x-a.x)*dx+(cp.y-a.y)*dy)/len2)) : 0;
        return Math.hypot(cp.x-a.x-t*dx,cp.y-a.y-t*dy) <= 7 ||
            (Math.abs(cp.x-(a.x+b.x)/2) <= 42 && Math.abs(cp.y-(a.y+b.y)/2+10) <= 10);
    }

    async _onDbl(e) {
        if(["floor","ceiling"].includes(this.tool)){e.preventDefault();this._finishSlabPath();return;}
        if (this.tool === "kitchen" || this.tool === "wardrobe" || this.tool === "cabinet") { e.preventDefault(); this._advanceFurniturePath(); return; }
        const cp=this._evCanvas(e);
        if (this._hitScaleRef(cp) && !this._hitMoveGizmo(cp) && !this._hitRotateGizmo(cp)) {
            if (this._scalePromptOpen) return;
            const ref = { ...this.scaleRef };
            this._scalePromptOpen = true;
            let raw;
            try {
                raw = await requestEditorValue({ owner: this.el, title: "Set Scale", label: "Length (mm)", value: String(ref.mm), positiveNumber: true });
            } finally { this._scalePromptOpen = false; }
            const mm = Number(raw), length = Math.hypot(ref.x2-ref.x1,ref.y2-ref.y1);
            if (!this.el.isConnected || !(mm > 0) || !(length > 0)) return;
            this._snapshot();
            this.mmPerPx = mm / length; this.scaleRef = { ...ref, mm }; this._refP1 = null;
            this.onScaleSet?.(this.mmPerPx); this.draw();
        } else if (this.tool === "cornerCut") this.commitCornerCut();
    }

    _wall2ContourToRects(poly) {
        const clean = (poly || []).filter(Boolean);
        if (clean.length < 3) return [];
        const xs = [...new Set(clean.map(p => p.x))].sort((a, b) => a - b);
        const ys = [...new Set(clean.map(p => p.y))].sort((a, b) => a - b);
        const rects = [];
        for (let xi = 0; xi < xs.length - 1; xi++) {
            for (let yi = 0; yi < ys.length - 1; yi++) {
                const x1 = xs[xi], x2 = xs[xi + 1];
                const y1 = ys[yi], y2 = ys[yi + 1];
                if ((x2 - x1) < 1e-6 || (y2 - y1) < 1e-6) continue;
                const cx = (x1 + x2) * 0.5;
                const cy = (y1 + y2) * 0.5;
                if (this._pointInPoly({ x: cx, y: cy }, clean)) rects.push({ x1, y1, x2, y2 });
            }
        }
        return rects;
    }

    commitCornerCut() {
        if (this._cornerCut.length < 3) return false;
        this._snapshot();
        const poly = this._cornerCut.map(p => ({ x: p.x, y: p.y }));
        this.cornerCutPolys.push(poly);
        this.selected = { type: "cornerCut", index: this.cornerCutPolys.length - 1 };
        this._cornerCut = [];
        this.onCornerCutAdded?.();
        this.onObjectsChanged?.();
        this.onSelectionChanged?.(this.selected);
        this.draw();
        return true;
    }

    // ── draw ─────────────────────────────────────────────────
    draw(immediate = false) {
        if (!immediate && (this._moveDrag || this._rotateDrag || this._openingResizeDrag || this._interactive3D)) {
            if (!this._drawFrame) this._drawFrame = requestAnimationFrame(() => {
                this._drawFrame = null;
                this.draw(true);
            });
            return;
        }
        if (this._drawFrame) { cancelAnimationFrame(this._drawFrame); this._drawFrame = null; }
        const { el, ctx } = this;
        this._selectionColor = this._themeAccentColor();
        ctx.clearRect(0, 0, el.width, el.height);
        const embedded = !!el.closest("#rp-root.rp-embedded");
        const embeddedRoot = embedded ? el.closest("#rp-root.rp-embedded") : null;
        const embeddedBg = embeddedRoot
            ? (getComputedStyle(embeddedRoot).getPropertyValue("--col").trim() || "#212227")
            : "#1c1e22";
        if (this.viewportBackground !== false) {
            ctx.fillStyle = embeddedBg;
            ctx.fillRect(0, 0, el.width, el.height);
        }

        // floor plan image
        if (this.img) {
            const emptyWatermark = el.parentElement?.querySelector(".rp-empty-watermark");
            if (emptyWatermark) emptyWatermark.style.display = "none";
            ctx.save();
            ctx.translate(this.tx, this.ty);
            ctx.scale(this.scale, this.scale);
            ctx.globalAlpha = Math.max(0, Math.min(1, this.planOpacity));
            ctx.drawImage(this._planLineImage(), 0, 0);
            ctx.restore();
        } else {
            const emptyWatermark = el.parentElement?.querySelector(".rp-empty-watermark");
            if (emptyWatermark) emptyWatermark.style.display = this.furniture.length || this.wallRects.length || this.floorRects.length ? "none" : "flex";
        }

        this._drawScaleRef();
        this._drawPolygon();
        this._drawFloorRects();
        this._drawCeilingRects();
        this._drawWallRects();
        this._drawWall2Path();
        this._drawDoorRects();
        this._drawHoleRects();
        this._drawWindowRects();
        this._drawAngleWindows();
        this._drawCornerCuts();
        if (this.furnitureView) {
            this.furnitureView.render(this);
            this.ctx = this.furnitureView.overlay.getContext("2d");
        }
        this._drawFurniture();
        this._drawCameras();
        this._drawPlacementPreview();
        this._drawTransformGizmo();
        this._drawOpeningResize();
        this._drawSnapGuides();
        this._drawSnapHints();
        this.ctx = ctx;
    }

    _planLineImage() {
        if(this._lineSource===this.img)return this._lineImage;
        const image=document.createElement("canvas");
        image.width=this.img.naturalWidth;image.height=this.img.naturalHeight;
        const ctx=image.getContext("2d");ctx.drawImage(this.img,0,0);
        const pixels=ctx.getImageData(0,0,image.width,image.height),data=pixels.data;
        // White paper becomes transparent, dark drawing becomes a neutral light line.
        for(let i=0;i<data.length;i+=4){
            data[i+3]*=(255-(data[i]*.2126+data[i+1]*.7152+data[i+2]*.0722))/255;
            data[i]=data[i+1]=data[i+2]=255;
        }
        ctx.putImageData(pixels,0,0);
        this._lineSource=this.img;this._lineImage=image;
        return image;
    }

    _drawWallRects() {
        if (!this.wallRects.length && !this._pendingRect) return;
        const c = this.ctx;
        c.save();

        // Fill once so overlapping walls do not hide more of the source plan.
        c.beginPath();
        for (const r of this.wallRects) {
            const a = this._img2c(r.x1, r.y1), b = this._img2c(r.x2, r.y2);
            c.rect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(b.x-a.x),Math.abs(b.y-a.y));
        }
        c.fillStyle = "rgba(53,53,53,0.45)";
        c.fill();
        // Clip one continuous hatch to the wall union, keeping overlaps uniform.
        c.save();
        c.clip();
        const openings = [...this.doorRects, ...this.windowRects, ...this.holeRects];
        if (["door", "window", "hole"].includes(this._pendingRect?.type)) openings.push(this._pendingRect);
        const cutouts = openings.map(r => [
            {x:r.x1,y:r.y1},{x:r.x2,y:r.y1},{x:r.x2,y:r.y2},{x:r.x1,y:r.y2},
        ]).concat(this.angleWindowPolys, this.cornerCutPolys);
        // Subtract each opening separately: overlapping openings stay empty.
        for (const poly of cutouts) {
            if (poly.length < 3) continue;
            c.beginPath();
            c.rect(0, 0, c.canvas.width, c.canvas.height);
            poly.forEach((p,i) => {
                const q = this._img2c(p.x,p.y);
                if (i) c.lineTo(q.x,q.y); else c.moveTo(q.x,q.y);
            });
            c.closePath();
            c.clip("evenodd");
        }
        c.beginPath();
        const spacing = 10, phase = ((this.tx + this.ty) % spacing + spacing) % spacing;
        for (let x = phase; x < c.canvas.width + c.canvas.height; x += spacing) {
            c.moveTo(x, 0);
            c.lineTo(x - c.canvas.height, c.canvas.height);
        }
        c.strokeStyle = "rgba(190,190,180,0.14)";
        c.lineWidth = 1;
        c.setLineDash([]);
        c.stroke();
        c.restore();
        const selected = this.selected?.type === "wall" ? this.wallRects[this.selected.index] : null;
        if (selected) {
            const a = this._img2c(selected.x1, selected.y1), b = this._img2c(selected.x2, selected.y2);
            c.strokeStyle = this._selectionColor;
            c.lineWidth = 2.5;
            c.setLineDash([5,5]);
            c.strokeRect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(b.x-a.x),Math.abs(b.y-a.y));
            c.setLineDash([]);
        }
        if (this.wallRects.length) this._drawRectUnionOutline(this.wallRects, "#818181", 1);

        if (this._pendingRect?.type === "draw") this._drawPendingRect("#7fc98a", "rgba(127,201,138,0.20)");

        c.restore();
    }

    _rectUnionCells(rects) {
        const src = (rects || []).map(r => ({
            x1: Math.min(r.x1, r.x2), y1: Math.min(r.y1, r.y2),
            x2: Math.max(r.x1, r.x2), y2: Math.max(r.y1, r.y2),
        })).filter(r => (r.x2 - r.x1) > 1e-6 && (r.y2 - r.y1) > 1e-6);
        if (!src.length) return [];

        const xs = new Set(), ys = new Set();
        for (const r of src) {
            xs.add(r.x1); xs.add(r.x2);
            ys.add(r.y1); ys.add(r.y2);
        }
        const xVals = [...xs].sort((a, b) => a - b);
        const yVals = [...ys].sort((a, b) => a - b);
        const cells = [];
        for (let xi = 0; xi < xVals.length - 1; xi++) {
            for (let yi = 0; yi < yVals.length - 1; yi++) {
                const cell = { x1: xVals[xi], y1: yVals[yi], x2: xVals[xi + 1], y2: yVals[yi + 1] };
                const cx = (cell.x1 + cell.x2) * 0.5;
                const cy = (cell.y1 + cell.y2) * 0.5;
                if (src.some(r => cx >= r.x1 && cx <= r.x2 && cy >= r.y1 && cy <= r.y2)) cells.push(cell);
            }
        }
        return cells;
    }

    _drawRectUnionOutline(rects, color, width) {
        const cells = this._rectUnionCells(rects);
        if (!cells.length) return;

        const edges = new Map();
        const add = (x1, y1, x2, y2) => {
            const key = `${x1},${y1},${x2},${y2}`;
            const rev = `${x2},${y2},${x1},${y1}`;
            if (edges.has(rev)) edges.delete(rev);
            else edges.set(key, { x1, y1, x2, y2 });
        };
        for (const r of cells) {
            add(r.x1, r.y1, r.x2, r.y1);
            add(r.x2, r.y1, r.x2, r.y2);
            add(r.x2, r.y2, r.x1, r.y2);
            add(r.x1, r.y2, r.x1, r.y1);
        }

        const c = this.ctx;
        c.save();
        c.strokeStyle = color;
        c.lineWidth = width;
        c.beginPath();
        for (const e of edges.values()) {
            const a = this._img2c(e.x1, e.y1);
            const b = this._img2c(e.x2, e.y2);
            c.moveTo(a.x, a.y);
            c.lineTo(b.x, b.y);
        }
        c.stroke();
        c.restore();
    }

    _drawSlabRects(rects, pendingType, selectedType, stroke, fill) {
        if (!rects.length && this._pendingRect?.type !== pendingType) return;
        const c = this.ctx;
        c.save();
        rects.forEach((r, index) => {
            if(r.points){
                c.beginPath();r.points.forEach((p,i)=>{const q=this._img2c(p.x,p.y);i?c.lineTo(q.x,q.y):c.moveTo(q.x,q.y);});c.closePath();
                c.fillStyle=fill;c.fill();
                const selected=this.selected?.type===selectedType&&this.selected.index===index;
                c.strokeStyle=selected?this._selectionColor:stroke;c.lineWidth=selected?2:1.5;c.setLineDash(selected?[5,5]:[]);c.stroke();c.setLineDash([]);return;
            }
            const a = this._img2c(r.x1, r.y1);
            const b = this._img2c(r.x2, r.y2);
            const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
            const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
            const isSel = this.selected?.type === selectedType && this.selected.index === index;
            c.fillStyle = fill;
            c.fillRect(x, y, w, h);
            if (isSel) {
                c.strokeStyle = this._selectionColor;
                c.lineWidth = 2.5;
                c.setLineDash([5,5]);c.strokeRect(x, y, w, h);c.setLineDash([]);
            }
        });
        if (rects.length) this._drawRectUnionOutline(rects.filter(r=>!r.points), stroke, 1.5);
        if (this._pendingRect?.type === pendingType) this._drawPendingRect(stroke, fill);
        c.restore();
    }

    _finishSlabPath() {
        const type=this.tool === "ceiling" ? "ceiling" : "floor";
        if(!validFloorContour(this._slabPath)){
            this.onStatus?.(`${type === "ceiling" ? "Ceiling" : "Floor"}: add at least three corners without crossing edges`);return false;
        }
        const points=this._slabPath.map(p=>({...p})),list=type === "floor" ? this.floorRects : this.ceilingRects;
        this._snapshot();
        list.push({points,x1:Math.min(...points.map(p=>p.x)),y1:Math.min(...points.map(p=>p.y)),
            x2:Math.max(...points.map(p=>p.x)),y2:Math.max(...points.map(p=>p.y)),
            ...(type === "floor" ? {pattern:this.floorPattern,direction:this.floorDirection} : {})});
        this._slabPath=[];this._pendingRect=null;
        this.selected={type,index:list.length-1};
        if(type === "floor")this.onFloorRectAdded?.();else this.onCeilingRectAdded?.();
        this.onObjectsChanged?.();this.onSelectionChanged?.(this.selected);this.draw();return true;
    }

    _drawSlabPath() {
        if(!this._slabPath.length)return;
        const c=this.ctx,points=[...this._slabPath];
        if(this._mouse)points.push(this._snapEdges(this._c2img(this._mouse.x,this._mouse.y)));
        c.save();c.beginPath();
        points.forEach((p,i)=>{const q=this._img2c(p.x,p.y);i?c.lineTo(q.x,q.y):c.moveTo(q.x,q.y);});
        c.strokeStyle=this._selectionColor;c.lineWidth=1;c.setLineDash([5,5]);c.stroke();
        if(points.length>2){c.closePath();c.fillStyle="rgba(127,201,138,0.14)";c.fill();}
        this._slabPath.forEach(p=>{const q=this._img2c(p.x,p.y);c.fillStyle=this._selectionColor;c.fillRect(q.x-3,q.y-3,6,6);});
        c.restore();
    }

    _drawFloorRects() {
        this._drawSlabRects(this.floorRects, "floor", "floor", "#5b5b5b", "rgba(255,255,255,0.025)");
        if(this.tool === "floor")this._drawSlabPath();
    }

    _drawCeilingRects() {
        this._drawSlabRects(this.ceilingRects, "ceiling", "ceiling", "#656565", "rgba(255,255,255,0.02)");
        if(this.tool === "ceiling")this._drawSlabPath();
    }

    _drawDoorRects() {
        if (!this.doorRects.length && this._pendingRect?.type !== "door") return;
        const c = this.ctx;
        c.save();

        this.doorRects.forEach((r, index) => {
            const a = this._img2c(r.x1, r.y1);
            const b = this._img2c(r.x2, r.y2);
            const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
            const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
            const isSel = this.selected?.type === "door" && this.selected.index === index;
            c.fillStyle   = "rgba(84,184,255,0.16)";
            c.strokeStyle = isSel ? this._selectionColor : "#54b8ff";
            c.lineWidth   = isSel ? 2.5 : 1.5;
            c.setLineDash([6, 3]);
            c.fillRect(x, y, w, h);
            c.strokeRect(x, y, w, h);
            c.setLineDash([]);
        });

        if (this._pendingRect?.type === "door") this._drawPendingRect("#54b8ff", "rgba(84,184,255,0.20)");
        c.restore();
    }

    _drawHoleRects() {
        if (!this.holeRects.length && this._pendingRect?.type !== "hole") return;
        const c = this.ctx;
        c.save();

        this.holeRects.forEach((r, index) => {
            const a = this._img2c(r.x1, r.y1);
            const b = this._img2c(r.x2, r.y2);
            const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
            const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
            const isSel = this.selected?.type === "hole" && this.selected.index === index;
            c.fillStyle   = "rgba(84,184,255,0.16)";
            c.strokeStyle = isSel ? this._selectionColor : "#54b8ff";
            c.lineWidth   = isSel ? 2.5 : 1.5;
            c.setLineDash([6, 3]);
            c.fillRect(x, y, w, h);
            c.strokeRect(x, y, w, h);
            c.setLineDash([]);
        });

        if (this._pendingRect?.type === "hole") this._drawPendingRect("#54b8ff", "rgba(84,184,255,0.20)");
        c.restore();
    }

    _drawWindowRects() {
        if (!this.windowRects.length && this._pendingRect?.type !== "window") return;
        const c = this.ctx;
        c.save();

        this.windowRects.forEach((r, index) => {
            const a = this._img2c(r.x1, r.y1);
            const b = this._img2c(r.x2, r.y2);
            const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
            const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
            const isSel = this.selected?.type === "window" && this.selected.index === index;
            c.fillStyle   = "rgba(94,220,170,0.14)";
            c.strokeStyle = isSel ? this._selectionColor : "#5edcaa";
            c.lineWidth   = isSel ? 2.5 : 1.5;
            c.setLineDash([3, 3]);
            c.fillRect(x, y, w, h);
            c.strokeRect(x, y, w, h);
            c.setLineDash([]);
        });

        if (this._pendingRect?.type === "window") this._drawPendingRect("#5edcaa", "rgba(94,220,170,0.18)");
        c.restore();
    }

    _drawAngleWindows() {
        if (!this.angleWindowPolys.length && !this._angleWindow.length) return;
        const c = this.ctx;
        c.save();

        const drawPoly = (poly, closed, selected = false) => {
            if (!poly.length) return;
            const pts = poly.map(p => this._img2c(p.x, p.y));
            c.beginPath();
            c.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
            if (closed) c.closePath();
            c.fillStyle = "rgba(94,220,170,0.10)";
            c.strokeStyle = selected || !closed ? this._selectionColor : "#5edcaa";
            c.lineWidth = selected ? 2.5 : 1.7;
            c.setLineDash(selected || !closed ? [5, 5] : []);
            if (closed) c.fill();
            c.stroke();
            c.setLineDash([]);
            for (const p of pts) {
                c.beginPath();
                c.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
                c.fillStyle = selected ? this._selectionColor : "#5edcaa";
                c.fill();
            }
            if (!closed && pts.length >= 3) {
                c.beginPath();
                c.arc(pts[0].x, pts[0].y, 8, 0, Math.PI * 2);
                c.strokeStyle = this._selectionColor;
                c.lineWidth = 1.5;
                c.stroke();
            }
        };

        this.angleWindowPolys.forEach((poly, index) =>
            drawPoly(poly, true, this.selected?.type === "angleWindow" && this.selected.index === index));

        const active = [...this._angleWindow];
        if (this.tool === "windowAngle" && this._mouse && active.length) {
            const ip = this._c2img(this._mouse.x, this._mouse.y);
            active.push(this._snapEdges(ip));
        }
        drawPoly(active, false);
        c.restore();
    }

    _drawCornerCuts() {
        if (!this.cornerCutPolys.length && !this._cornerCut.length) return;
        const c = this.ctx;
        c.save();

        const drawPoly = (poly, closed, selected = false) => {
            if (!poly.length) return;
            const pts = poly.map(p => this._img2c(p.x, p.y));
            c.beginPath();
            c.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
            if (closed) c.closePath();
            c.fillStyle = "rgba(255,125,92,0.12)";
            c.strokeStyle = selected || !closed ? this._selectionColor : "#ff7d5c";
            c.lineWidth = selected ? 2.5 : 1.7;
            c.setLineDash(selected || !closed ? [5, 5] : []);
            if (closed) c.fill();
            c.stroke();
            c.setLineDash([]);
            for (const p of pts) {
                c.beginPath();
                c.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
                c.fillStyle = selected ? this._selectionColor : "#ff7d5c";
                c.fill();
            }
            if (!closed && pts.length >= 3) {
                c.beginPath();
                c.arc(pts[0].x, pts[0].y, 8, 0, Math.PI * 2);
                c.strokeStyle = this._selectionColor;
                c.lineWidth = 1.5;
                c.stroke();
            }
        };

        this.cornerCutPolys.forEach((poly, index) =>
            drawPoly(poly, true, this.selected?.type === "cornerCut" && this.selected.index === index));

        const active = [...this._cornerCut];
        if (this.tool === "cornerCut" && this._mouse && active.length) {
            const ip = this._c2img(this._mouse.x, this._mouse.y);
            active.push(this._snapEdges(ip));
        }
        drawPoly(active, false);
        c.restore();
    }

    _drawWall2Path() {
        if (!this._wall2Path.length) return;
        const c = this.ctx;
        const active = [...this._wall2Path];
        if (this.tool === "wall2" && this._mouse && active.length) {
            const ip = this._c2img(this._mouse.x, this._mouse.y);
            active.push(this._snapEdges(ip));
        }
        const pts = active.map(p => this._img2c(p.x, p.y));
        if (!pts.length) return;
        c.save();
        c.strokeStyle = "#e8e4dc";
        c.fillStyle = "#e8e4dc";
        c.lineWidth = 2;
        c.setLineDash([8, 4]);
        c.beginPath();
        c.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
        if (pts.length >= 3) {
            c.closePath();
            c.fillStyle = "rgba(232,228,220,0.10)";
            c.fill();
        }
        c.stroke();
        c.setLineDash([]);
        for (const p of pts) {
            c.beginPath();
            c.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
            c.fill();
        }
        if (this.tool === "wall2" && this._wall2Path.length >= 3) {
            const first = this._img2c(this._wall2Path[0].x, this._wall2Path[0].y);
            c.beginPath();
            c.arc(first.x, first.y, 8, 0, Math.PI * 2);
            c.strokeStyle = this._selectionColor;
            c.lineWidth = 1.5;
            c.stroke();
        }
        c.restore();
    }

    _drawFurniture() {
        const c = this.ctx;
        const selected = this.selected;
        if (selected?.type === "furniture") {
            const r = this.furniture[selected.index];
            if (r) {
                const center = this._img2c((r.x1 + r.x2) / 2, (r.y1 + r.y2) / 2);
                const bounds = this.furnitureView?.bounds[selected.index];
                const unit = 1000 * this.scale / (this.mmPerPx ?? 1);
                const w = Math.abs(r.x2 - r.x1) * this.scale, h = Math.abs(r.y2 - r.y1) * this.scale;
                const x = bounds ? bounds.x * unit : -w / 2, y = bounds ? bounds.y * unit : -h / 2;
                const width = bounds ? bounds.width * unit : w, depth = bounds ? bounds.depth * unit : h;
                c.save();
                c.translate(center.x, center.y);
                c.rotate(r.angle || 0);
                c.strokeStyle = this._selectionColor;
                c.lineWidth = 1;
                c.setLineDash([5, 5]);
                c.beginPath();
                c.roundRect(x - 4, y - 4, width + 8, depth + 8, 5);
                c.stroke();
                c.restore();
            }
        }
        if (this._pendingRect?.type === "rug") this._drawPendingRect("#e8e4dc", "rgba(232,228,220,0.12)");
        if (["box","poster"].includes(this._pendingRect?.type)) this._drawPendingRect("#e8e4dc", "rgba(232,228,220,0.12)");
        if (this._pendingRect?.type === "kitchen") this._drawPendingRect(this._selectionColor, "rgba(127,201,138,0.12)");
    }

    _drawCameras() {
        if (!this.cameras.length) return;
        this.cameras.forEach((cam, index) => {
            this._drawCameraGlyph(cam, {
                selected: this.selected?.type === "camera" && this.selected.index === index,
            });
        });
    }

    _cameraDraftAt(point) {
        return {
            x: point.x,
            y: point.y,
            angle: -Math.PI / 2,
            height: this.cameraDefaultHeight || 1200,
            aspect: "16:9",
            focal: 25,
        };
    }

    _drawCameraGlyph(cam, { selected = false, preview = false } = {}) {
        const c=this.ctx,p=this._img2c(cam.x,cam.y),accent=this._themeAccentColor();
        const fov=rp3dFocalToFov(cam.focal||25,cam.aspect||"16:9")*Math.PI/180;
        const aspect=rp3dCameraSize(cam.aspect).aspect;
        const shape=cameraPlanProjection(cam,{scale:selected?1.15:1,depth:selected?170:preview?112:92,fov,aspect});
        const polygon=points=>{c.beginPath();points.forEach((v,i)=>i?c.lineTo(v.x,v.y):c.moveTo(v.x,v.y));c.closePath();};
        c.save();c.translate(p.x,p.y);
        c.lineJoin="round";c.lineCap="round";
        if(preview){c.globalAlpha=.72;c.setLineDash([6,4]);}
        c.strokeStyle=preview?accent:selected?"#9fe8ff":"rgba(159,232,255,0.62)";
        c.fillStyle=preview?"rgba(94,170,255,0.08)":selected?"rgba(159,232,255,0.055)":"rgba(159,232,255,0.025)";
        c.lineWidth=selected?1.25:preview?1.4:1;
        polygon(shape.outline);c.fill();
        // Stroke the frustum once so coincident projected edges do not darken each other.
        polygon(shape.corners);
        for(const corner of shape.corners){c.moveTo(shape.origin.x,shape.origin.y);c.lineTo(corner.x,corner.y);}
        c.stroke();
        c.strokeStyle=(selected||preview)?accent:"#e8e4dc";
        c.fillStyle=preview?"rgba(28,30,34,0.30)":"rgba(28,30,34,0.75)";
        c.lineWidth=selected?1.8:preview?1.6:1.35;
        for(const face of shape.parts){polygon(face);c.fill();c.stroke();}
        c.restore();
    }

    _themeAccentColor() {
        return RP3D_SELECT_COLOR;
    }

    _drawPlacementPreview() {
        if(this._furniturePlacement?.kind === "camera"){
            this._drawCameraGlyph({...this._cameraDraftAt(this._furniturePlacement),angle:this._furniturePlacement.angle},{preview:true});return;
        }
        if(this._furniturePlacement){
            const draft=this._furniturePlacement,preset=this.libraryFurniture(draft.kind)||RP3D_FURNITURE_PRESETS[draft.kind];
            const center=this._img2c(draft.x,draft.y),sc=this.scale/(this.mmPerPx??1),w=preset.w*sc,d=preset.d*sc,c=this.ctx;
            c.save();c.translate(center.x,center.y);c.rotate(draft.angle);
            c.fillStyle="rgba(127,201,138,0.10)";c.strokeStyle=this._selectionColor;c.lineWidth=1.4;
            c.setLineDash([5,4]);c.fillRect(-w/2,-d/2,w,d);c.strokeRect(-w/2,-d/2,w,d);c.setLineDash([]);
            const tip=d/2+30;
            c.beginPath();c.moveTo(0,0);c.lineTo(0,tip);c.moveTo(-5,tip-8);c.lineTo(0,tip);c.lineTo(5,tip-8);c.stroke();
            c.beginPath();c.arc(0,0,3,0,Math.PI*2);c.fillStyle=this._selectionColor;c.fill();c.restore();return;
        }
        if (!this._mouse) return;
        const ip = this._c2img(this._mouse.x, this._mouse.y);
        if (this.tool === "camera") {
            this._drawCameraGlyph(this._cameraDraftAt(ip), { preview: true });
            return;
        }
        if (this.tool === "kitchen" || this.tool === "wardrobe" || this.tool === "cabinet") { this._drawFurniturePath(); return; }
        if(this.tool === "rug")return;
        const preset = this.libraryFurniture(this.tool) || this.furnitureDefaults[this.tool] || RP3D_FURNITURE_PRESETS[this.tool];
        if (!preset) return;
        const sc = this.mmPerPx ?? 1;
        const w = preset.w / sc;
        const d = preset.d / sc;
        const a = this._img2c(ip.x - w / 2, ip.y - d / 2);
        const b = this._img2c(ip.x + w / 2, ip.y + d / 2);
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        const cw = Math.abs(b.x - a.x);
        const ch = Math.abs(b.y - a.y);
        const c = this.ctx;
        c.save();
        c.fillStyle = "rgba(127,201,138,0.10)";
        c.strokeStyle = this._selectionColor;
        c.lineWidth = 1.4;
        c.setLineDash([5, 4]);
        c.fillRect(x, y, cw, ch);
        c.strokeRect(x, y, cw, ch);
        c.setLineDash([]);
        c.fillStyle = this._selectionColor;
        c.font = "9px 'Inter','Segoe UI',sans-serif";
        c.textAlign = "center";

        c.restore();
    }

    _openingResizeHandles() {
        const sel=this.selected;
        if(["floor","ceiling"].includes(sel?.type))return this._slabResizeHandles();
        const rug=sel?.type==="furniture"&&this.furniture[sel.index]?.kind==="rug";
        if(!sel||(!rug&&!["window","door","hole"].includes(sel.type))||!["select","move",rug?"rug":sel.type].includes(this.tool))return [];
        const rect=rug?this.furniture[sel.index]:({window:this.windowRects,door:this.doorRects,hole:this.holeRects})[sel.type][sel.index];
        if(!rect)return [];
        const axes=rug?["x","y"]:[(rect.x2-rect.x1)>=(rect.y2-rect.y1)?"x":"y"];
        const cx=(rect.x1+rect.x2)/2,cy=(rect.y1+rect.y2)/2,angle=rug?(rect.angle||0):0;
        const project=(x,y)=>this._img2c(cx+(x-cx)*Math.cos(angle)-(y-cy)*Math.sin(angle),cy+(x-cx)*Math.sin(angle)+(y-cy)*Math.cos(angle));
        return axes.flatMap(axis=>[1,2].map(end=>{
            const key=axis+end;
            const a=axis==="x"?project(rect[key],rect.y1):project(rect.x1,rect[key]);
            const b=axis==="x"?project(rect[key],rect.y2):project(rect.x2,rect[key]);
            return {rect,axis,key,rug,a,b,c:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}};
        }));
    }

    _hitOpeningResize(point) {
        const hits=this._openingResizeHandles().map(handle=>{
            if(handle.vertex!=null)return {...handle,distance:Math.hypot(point.x-handle.c.x,point.y-handle.c.y)};
            const dx=handle.b.x-handle.a.x,dy=handle.b.y-handle.a.y;
            const t=Math.max(0,Math.min(1,((point.x-handle.a.x)*dx+(point.y-handle.a.y)*dy)/(dx*dx+dy*dy||1)));
            return {...handle,distance:Math.hypot(point.x-handle.a.x-t*dx,point.y-handle.a.y-t*dy)};
        }).filter(h=>h.distance<=12).sort((a,b)=>(b.vertex!=null)-(a.vertex!=null)||a.distance-b.distance);
        return hits[0]?.distance<=12?hits[0]:null;
    }

    _slabResizeHandles() {
        const sel=this.selected;
        if(!sel||!["floor","ceiling"].includes(sel.type)||!["select","move",sel.type].includes(this.tool)
            ||this._slabPath?.length||this._pendingRect)return [];
        const rect=(sel.type==="floor"?this.floorRects:this.ceilingRects)[sel.index];
        if(!rect)return [];
        if(!rect.points)return ["x","y"].flatMap(axis=>[1,2].map(end=>{
            const key=axis+end,a=axis==="x"?this._img2c(rect[key],rect.y1):this._img2c(rect.x1,rect[key]);
            const b=axis==="x"?this._img2c(rect[key],rect.y2):this._img2c(rect.x2,rect[key]);
            return {rect,slab:true,axis,key,a,b,c:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}};
        }));
        return rect.points.flatMap((point,index,points)=>{
            const next=points[(index+1)%points.length],dx=next.x-point.x,dy=next.y-point.y,length=Math.hypot(dx,dy);
            const normal={x:-dy/length,y:dx/length},a=this._img2c(point.x,point.y),b=this._img2c(next.x,next.y);
            const cursor=Math.abs(normal.x)<.25?"ns-resize":Math.abs(normal.y)<.25?"ew-resize":normal.x*normal.y>0?"nwse-resize":"nesw-resize";
            return [{rect,slab:true,key:`edge${index}`,edge:index,normal,cursor,a,b,c:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}},
                {rect,slab:true,key:`point${index}`,vertex:index,cursor:"move",a,b:a,c:a}];
        });
    }

    _resizeSlab(d, point) {
        const minimum=20/(this.mmPerPx??1),dx=point.x-d.startPoint.x,dy=point.y-d.startPoint.y;
        let patch;
        if(!d.initial.points){
            const candidate={...point,[d.axis]:d.initial[d.key]+(d.axis==="x"?dx:dy)};
            const value=this._snapEdges(candidate,d.rect)[d.axis];
            const next=d.key.endsWith("1")?Math.min(value,d.initial[d.axis+"2"]-minimum):Math.max(value,d.initial[d.axis+"1"]+minimum);
            if(Math.abs(next-d.rect[d.key])<1e-6)return;
            patch={[d.key]:next};
        }else{
            const points=d.initial.points.map(p=>({...p}));
            if(d.vertex!=null){
                const original=points[d.vertex];
                points[d.vertex]=this._snapEdges({x:original.x+dx,y:original.y+dy},d.rect);
            }else{
                const a=points[d.edge],b=points[(d.edge+1)%points.length],n=d.normal;
                let offset=dx*n.x+dy*n.y,correction=Infinity;
                // Snap either endpoint or the midpoint while keeping the edge parallel.
                for(const p of [a,b,{x:(a.x+b.x)/2,y:(a.y+b.y)/2}]){
                    const moved={x:p.x+n.x*offset,y:p.y+n.y*offset},snap=this._snapEdges(moved,d.rect);
                    for(const axis of ["x","y"]){
                        if(Math.abs(n[axis])<1e-6||snap[axis]===moved[axis])continue;
                        const delta=(snap[axis]-moved[axis])/n[axis];
                        if(Math.abs(delta)<Math.min(Math.abs(correction),14/Math.max(this.scale,.0001)))correction=delta;
                    }
                }
                if(Number.isFinite(correction))offset+=correction;
                for(const p of [a,b]){p.x+=n.x*offset;p.y+=n.y*offset;}
            }
            if(!validFloorContour(points)||points.some((p,i)=>Math.hypot(p.x-points[(i+1)%points.length].x,p.y-points[(i+1)%points.length].y)<minimum))return;
            if(points.every((p,i)=>Math.hypot(p.x-d.rect.points[i].x,p.y-d.rect.points[i].y)<1e-6))return;
            const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
            patch={points,x1:Math.min(...xs),x2:Math.max(...xs),y1:Math.min(...ys),y2:Math.max(...ys)};
        }
        if(!d.moved)this._snapshot();
        Object.assign(d.rect,patch);d.moved=true;this.draw();this.onObjectsChanged?.();
    }

    _finishOpeningResize() {
        const drag=this._openingResizeDrag;
        if(!drag)return;
        this._openingResizeDrag=null;this._hoverOpeningEnd=null;
        this._suppressNextClick=true;this._syncCursor();this.draw();
        if(drag.moved){this.onObjectsChanged?.();this.onSelectionChanged?.(this.selected);}
    }

    _drawOpeningResize() {
        const c=this.ctx,handles=this._openingResizeHandles();
        if(!handles.length)return;
        c.save();c.setLineDash([]);c.lineWidth=1.5;
        for(const h of handles){
            const hot=(this._openingResizeDrag?.key||this._hoverOpeningEnd)===h.key;
            c.strokeStyle=hot?"#ffffff":this._selectionColor;
            c.beginPath();c.moveTo(h.a.x,h.a.y);c.lineTo(h.b.x,h.b.y);c.stroke();
            c.fillStyle=hot?"#ffffff":"#242824";
            c.fillRect(h.c.x-4,h.c.y-4,8,8);c.strokeRect(h.c.x-4,h.c.y-4,8,8);
        }
        if(this._openingResizeDrag){
            const d=this._openingResizeDrag,center=this._img2c((d.rect.x1+d.rect.x2)/2,(d.rect.y1+d.rect.y2)/2);
            c.fillStyle="#ffffff";c.font="11px 'Inter','Segoe UI',sans-serif";c.textAlign="center";
            const size=axis=>Math.round((d.rect[axis+"2"]-d.rect[axis+"1"])*(this.mmPerPx??1));
            c.fillText(d.slab?`${size("x")} × ${size("y")} mm`:`${size(d.axis)} mm`,center.x,center.y-14);
        }
        c.restore();
    }

    _drawTransformGizmo() {
        if(this._openingResizeDrag)return;
        if (!this.selected || (this.tool !== "move" && this.tool !== "rotate")) return;
        const center = this._selectionCenter();
        if (!center) return;
        const p = this._img2c(center.x, center.y);
        const c = this.ctx;
        c.save();
        const hot=this._moveDrag?.axis||this._rotateDrag?.axis||this._hoverAxis;
        const color=(axis,base)=>hot===axis?"#ffffff":base;
        c.lineWidth = 1.5;
        c.font = "10px 'Inter','Segoe UI',sans-serif";
        c.textAlign = "center";
        c.textBaseline = "middle";
        if (this.tool === "move") {
            const len = 72;
            const freeSize = 30;
            const freeGap = 0;
            c.strokeStyle = color("x","#e53935");
            c.fillStyle = color("x","#e53935");
            c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x + len, p.y); c.stroke();
            c.beginPath(); c.moveTo(p.x + len + 10, p.y); c.lineTo(p.x + len, p.y - 5); c.lineTo(p.x + len, p.y + 5); c.closePath(); c.fill();
            c.fillText("x", p.x + len + 18, p.y);

            c.strokeStyle = color(this.tool==="move"?"y":"z",this.tool==="move"?"#36c33f":"#70aaff");
            c.fillStyle = color("y","#36c33f");
            c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x, p.y - len); c.stroke();
            c.beginPath(); c.moveTo(p.x, p.y - len - 10); c.lineTo(p.x - 5, p.y - len); c.lineTo(p.x + 5, p.y - len); c.closePath(); c.fill();
            c.fillText("y", p.x, p.y - len - 20);

            if(["camera","furniture"].includes(this.selected.type)) {
                c.save();c.translate(p.x,p.y);c.rotate(-Math.PI/4);
                c.strokeStyle=color("z","#70aaff");c.fillStyle=color("z","#70aaff");
                c.beginPath();c.moveTo(0,0);c.lineTo(len,0);c.stroke();
                c.beginPath();c.moveTo(len+10,0);c.lineTo(len,-5);c.lineTo(len,5);c.closePath();c.fill();
                c.restore();c.fillStyle=color("z","#70aaff");
                c.fillText("z",p.x+(len+20)/Math.SQRT2,p.y-(len+20)/Math.SQRT2);
            }

            // Free movement has its own square handle between the axes. Its
            // bottom/left edges touch X/Y exactly, while its hit-test remains
            // first so diagonal drag cannot accidentally lock to an axis.
            c.strokeStyle = color(this.tool==="move"?"free":"y",this._selectionColor);
            c.fillStyle = "rgba(127,201,138,0.25)";
            c.fillRect(p.x + freeGap, p.y - freeGap - freeSize, freeSize, freeSize);
            c.strokeRect(p.x + freeGap, p.y - freeGap - freeSize, freeSize, freeSize);
        } else if(this.selected.type==="camera") {
            c.strokeStyle=color("view","rgba(232,228,220,0.75)");
            c.beginPath();c.arc(p.x,p.y,70,0,Math.PI*2);c.stroke();
            const colors={x:"#af6f6a",y:"#7fa57b",z:"#6e8fb5"};
            for(const handle of cameraPlanRotationHandles(this.cameras[this.selected.index])){
                c.strokeStyle=color(handle.axis,colors[handle.axis]);c.beginPath();
                handle.points.forEach((q,i)=>i?c.lineTo(p.x+q.x,p.y+q.y):c.moveTo(p.x+q.x,p.y+q.y));c.stroke();
            }
        } else {
            c.strokeStyle = color("y","rgba(232,228,220,0.75)");
            c.beginPath(); c.arc(p.x, p.y, 70, 0, Math.PI * 2); c.stroke();
            c.strokeStyle = color(this.tool==="move"?"free":"y",this._selectionColor);
            c.beginPath(); c.arc(p.x, p.y, 48, 0, Math.PI * 2); c.stroke();
            if(["camera","furniture"].includes(this.selected.type)){
            c.strokeStyle = color("x","#e53935");
            c.beginPath(); c.moveTo(p.x, p.y - 48); c.lineTo(p.x, p.y + 48); c.stroke();
            c.strokeStyle = color(this.tool==="move"?"y":"z",this.tool==="move"?"#36c33f":"#70aaff");
            c.beginPath(); c.moveTo(p.x - 48, p.y); c.lineTo(p.x + 48, p.y); c.stroke();
            }
            c.fillStyle = "rgba(127,201,138,0.18)";
            c.beginPath(); c.arc(p.x, p.y, 6, 0, Math.PI * 2); c.fill();
        }
        c.restore();
    }

    _hitMoveGizmo(cp) {
        if (!this.selected || this.tool !== "move") return null;
        const center = this._selectionCenter();
        if (!center) return null;
        const p = this._img2c(center.x, center.y);
        const len = 72;
        const freeSize = 30;
        const freeGap = 0;
        const freeOn = cp.x >= p.x + freeGap && cp.x <= p.x + freeGap + freeSize
            && cp.y >= p.y - freeGap - freeSize && cp.y <= p.y - freeGap;
        if (freeOn) return { axis: "free" };
        if(["camera","furniture"].includes(this.selected.type)) {
            const dx=cp.x-p.x,dy=cp.y-p.y,along=(dx-dy)/Math.SQRT2,across=Math.abs(dx+dy)/Math.SQRT2;
            if(along>=freeSize*Math.SQRT2&&along<=len+20&&across<=16)return {axis:"z"};
        }
        const xOn = cp.x >= p.x + 6 && cp.x <= p.x + len + 20 && Math.abs(cp.y - p.y) <= 16;
        const yOn = cp.y <= p.y - 6 && cp.y >= p.y - len - 12 && Math.abs(cp.x - p.x) <= 16;
        if (xOn) return { axis: "x" };
        if (yOn) return { axis: "y" };
        return null;
    }

    _hitRotateGizmo(cp) {
        if (!this.selected || this.tool !== "rotate") return null;
        const center = this._selectionCenter();
        if (!center) return null;
        const p = this._img2c(center.x, center.y);
        const dx=cp.x-p.x,dy=cp.y-p.y,d=Math.hypot(dx,dy);
        if(this.selected.type==="camera"){
            const candidates=[{axis:"view",distance:Math.abs(d-70),depth:0}];
            if(d>12)for(const handle of cameraPlanRotationHandles(this.cameras[this.selected.index])){
                for(let i=1;i<handle.points.length;i++){
                    const a=handle.points[i-1],b=handle.points[i],vx=b.x-a.x,vy=b.y-a.y;
                    const length=vx*vx+vy*vy;if(length<1e-8)continue;
                    const t=Math.max(0,Math.min(1,((dx-a.x)*vx+(dy-a.y)*vy)/length));
                    candidates.push({axis:handle.axis,handle,angle:a.angle+(b.angle-a.angle)*t,
                        distance:Math.hypot(dx-a.x-vx*t,dy-a.y-vy*t),depth:a.depth+(b.depth-a.depth)*t});
                }
            }
            candidates.sort((a,b)=>Math.abs(a.distance-b.distance)<.25?b.depth-a.depth:a.distance-b.distance);
            return candidates[0].distance<=10?{rotate:true,...candidates[0]}:null;
        }
        const candidates=[{axis:"y",distance:Math.min(Math.abs(d-48),Math.abs(d-70))}];
        if(["camera","furniture"].includes(this.selected.type)&&d>12){
            if(Math.abs(dy)<=48)candidates.push({axis:"x",distance:Math.abs(dx)});
            if(Math.abs(dx)<=48)candidates.push({axis:"z",distance:Math.abs(dy)});
        }
        const hit=candidates.sort((a,b)=>a.distance-b.distance)[0];
        return hit.distance<=14?{rotate:true,axis:hit.axis}:null;
    }

    _drawPendingRect(stroke, fill) {
        const c = this.ctx;
        const r = this._pendingRect;
        const a = this._img2c(r.x1, r.y1);
        const b = this._img2c(r.x2, r.y2);
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
        const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        c.fillStyle   = "rgba(127,201,138,.12)";
        c.strokeStyle = this._selectionColor;
        c.lineWidth   = 1;
        c.setLineDash([5, 5]);
        c.fillRect(x, y, w, h);
        c.strokeRect(x, y, w, h);
        c.setLineDash([]);

        const wPx = Math.abs(r.x2 - r.x1);
        const hPx = Math.abs(r.y2 - r.y1);
        const wMm = this.mmPerPx ? Math.round(wPx * this.mmPerPx) : Math.round(wPx);
        const hMm = this.mmPerPx ? Math.round(hPx * this.mmPerPx) : Math.round(hPx);
        const unit = this.mmPerPx ? "мм" : "px";
        c.fillStyle   = this._selectionColor;
        c.font        = "11px 'Inter',monospace";
        c.textAlign   = "center";
        c.fillText(`${wMm} × ${hMm} ${unit}`, x + w / 2, y - 6);
    }

    _drawSnapGuides() {
        if(this.snapEnabled===false||this._choosingFurnitureSide)return;
        const slabMove=(this._moveDrag || this._interactive3D) && ["floor","ceiling"].includes(this.selected?.type);
        if (!slabMove && this.tool !== "draw" && this.tool !== "floor" && this.tool !== "ceiling" && this.tool !== "door" && this.tool !== "hole" && this.tool !== "window" && this.tool !== "cornerCut" && this.tool !== "box" && this.tool !== "kitchen" && this.tool !== "wardrobe" && this.tool !== "cabinet" && this.tool !== "rug") return;

        const xs = new Set(), ys = new Set();

        if (slabMove) {
            if(this._slabSnapGuides?.x != null)xs.add(this._slabSnapGuides.x);
            if(this._slabSnapGuides?.y != null)ys.add(this._slabSnapGuides.y);
        } else if (this._pendingRect) {
            // While dragging — guides for both corners of the pending rect
            const r = this._pendingRect;
            if (this._isSnappedX(r.x1))                  xs.add(r.x1);
            if (r.x2 !== r.x1 && this._isSnappedX(r.x2)) xs.add(r.x2);
            if (this._isSnappedY(r.y1))                  ys.add(r.y1);
            if (r.y2 !== r.y1 && this._isSnappedY(r.y2)) ys.add(r.y2);
        } else if (this._mouse) {
            // Hover preview — show what would snap if user clicked NOW
            const ip = this._c2img(this._mouse.x, this._mouse.y);
            const s  = this._snapEdges(ip);
            if (this._isSnappedX(s.x)) xs.add(s.x);
            if (this._isSnappedY(s.y)) ys.add(s.y);
        }

        if (!xs.size && !ys.size) return;

        const c = this.ctx;
        c.save();
        c.strokeStyle = "rgba(127,201,138,0.85)";
        c.lineWidth   = 1;
        c.setLineDash([5, 5]);
        for (const x of xs) {
            const cx = this._img2c(x, 0).x;
            c.beginPath();
            c.moveTo(cx, 0); c.lineTo(cx, this.el.height);
            c.stroke();
        }
        for (const y of ys) {
            const cy = this._img2c(0, y).y;
            c.beginPath();
            c.moveTo(0, cy); c.lineTo(this.el.width, cy);
            c.stroke();
        }
        c.setLineDash([]);
        c.restore();
    }

    _drawSnapHints() {
        if (this.tool !== "scale") return;

        const c = this.ctx;
        c.save();
        c.strokeStyle = "rgba(127,201,138,0.65)";
        c.lineWidth = 1;

        // Existing corners are optional snap targets; Set Scale can also use
        // any two image points, which is useful before walls are drawn.
        const corners = this.snapEnabled===false?[]:this._allCorners();
        for (const p of corners) {
            const cp = this._img2c(p.x, p.y);
            c.beginPath();
            c.arc(cp.x, cp.y, 6, 0, Math.PI * 2);
            c.stroke();
        }

        let cursor = this._mouse;
        if (this._mouse) {
            const rawIp = this._c2img(this._mouse.x, this._mouse.y);
            const snappedIp = this._refP1 ? this._snapScalePoint(rawIp) : null;
            const v = this._refP1 ? null : this._snapToVertex(this._mouse);
            if (v) {
                cursor = this._img2c(v.x, v.y);
                c.beginPath();
                c.arc(cursor.x, cursor.y, 11, 0, Math.PI * 2);
                c.fillStyle   = "rgba(127,201,138,0.22)";
                c.fill();
                c.strokeStyle = "#7fc98a";
                c.lineWidth   = 2;
                c.stroke();
            } else if (snappedIp) {
                cursor = this._img2c(snappedIp.x, snappedIp.y);
                c.beginPath();
                c.arc(cursor.x, cursor.y, 4, 0, Math.PI * 2);
                c.fillStyle = "#7fc98a";
                c.fill();
            } else if (this.img) {
                c.beginPath();
                c.arc(cursor.x, cursor.y, 4, 0, Math.PI * 2);
                c.fillStyle = "#7fc98a";
                c.fill();
            }
        }

        // Preview line from anchored point to cursor.
        if (this._refP1 && cursor) {
            const a = this._img2c(this._refP1.x, this._refP1.y);
            const dx = cursor.x - a.x;
            const dy = cursor.y - a.y;
            const guideLen = Math.max(this.el.width, this.el.height);
            const guideAngle = Math.atan2(dy, dx);
            c.strokeStyle = "#7fc98a";
            c.lineWidth   = 1.5;
            c.setLineDash([5, 4]);
            c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(cursor.x, cursor.y); c.stroke();
            c.strokeStyle = "rgba(127,201,138,0.35)";
            c.lineWidth = 1;
            c.beginPath();
            c.moveTo(a.x - Math.cos(guideAngle) * guideLen, a.y - Math.sin(guideAngle) * guideLen);
            c.lineTo(a.x + Math.cos(guideAngle) * guideLen, a.y + Math.sin(guideAngle) * guideLen);
            c.stroke();
            c.setLineDash([]);
            c.fillStyle = "#7fc98a";
            c.beginPath(); c.arc(a.x, a.y, 4, 0, Math.PI * 2); c.fill();
        }

        c.restore();
    }

    _drawScaleRef() {
        // Committed reference line
        if (this.scaleRef) {
            const a = this._img2c(this.scaleRef.x1, this.scaleRef.y1);
            const b = this._img2c(this.scaleRef.x2, this.scaleRef.y2);
            const c = this.ctx;
            c.save();
            c.strokeStyle = "#7fc98a"; c.lineWidth = 1.5; c.setLineDash([6, 3]);
            c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
            c.setLineDash([]);
            // end ticks
            const ang = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
            for (const pt of [a, b]) {
                c.beginPath();
                c.moveTo(pt.x + Math.cos(ang) * 5, pt.y + Math.sin(ang) * 5);
                c.lineTo(pt.x - Math.cos(ang) * 5, pt.y - Math.sin(ang) * 5);
                c.stroke();
            }
            c.fillStyle = "#7fc98a"; c.font = "10px 'Inter',monospace"; c.textAlign = "center";
            c.fillText(`${this.scaleRef.mm} mm`, (a.x + b.x) / 2, (a.y + b.y) / 2 - 8);
            c.restore();
        }
        // In-progress preview is drawn by _drawSnapHints.
    }

    _drawPolygon() {
        if (!this.polygon.length) return;
        const c   = this.ctx;
        const pts = this.polygon.map(p => this._img2c(p.x, p.y));

        c.save();
        c.strokeStyle = "#e8e4dc"; c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
        if (this.closed) {
            c.closePath();
            c.fillStyle = "rgba(232,228,220,0.08)"; c.fill();
        }
        c.stroke();

        for (const p of pts) {
            c.beginPath();
            c.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
            c.fillStyle   = "#e8e4dc";
            c.strokeStyle = "#2c2e32"; c.lineWidth = 1.5;
            c.fill(); c.stroke();
        }
        c.restore();
    }
}

// ═══════════════════════════════════════════════════════════════
// 3. Viewport3D — Three.js scene with lazy init + polygon walls
// ═══════════════════════════════════════════════════════════════
class Viewport3D {
    constructor(canvas) {
        this.canvas   = canvas;
        this._dead    = false;
        this._raf     = null;
        this._mm      = 0.001;   // 1 mm → 0.001 world units

        this.scene    = null;
        this.camera   = null;
        this.renderCamera = null;
        this.renderer = null;
        this.controls = null;
        // Embedded inside Multinode → pull the THREE.js clear color straight
        // from the host's --col CSS variable so the 3D scene background
        // tracks Paper / Carbon / Purple / Custom themes. Standalone keeps
        // the original hardcoded fallback.
        this._uiBgHex = () => {
          const embeddedRoot = this.canvas?.closest?.("#rp-root.rp-embedded");
          if (!embeddedRoot) return RP3D_UI_BG;
          const css = getComputedStyle(embeddedRoot).getPropertyValue("--col").trim();
          if (css) {
            const parsed = _parseCssColorToHex(css);
            if (parsed != null) return parsed;
          }
          return 0x212227;
        };
        this._selectionFrame = canvas.parentElement.querySelector("#rp-selection-frame");
        this._roomGrp = null;
        this._lightGrp = null;
        this._baseKeyLight = null;
        this._baseStudioEnv = null;
        this._baseStudioEnvTarget = null;

        this._scene = null;     // { polygon: [{x,y}]|null, rects: [{x1,y1,x2,y2}] } in mm
        this._wallH = 2600;
        this._doorH = 2100;
        this._windowLow = 900;
        this._windowHigh = 2500;

        // Wall appearance — shared by polygon walls and rect walls
        this._wallColor   = "#ffffff";
        this._floorColor  = "#554b37";
        this._ceilingColor = "#ffffff";
        this._furnitureColor = "#FFFFFF";
        this._curtainColor = "#ffffff";
        this._windowColor = "#343434";
        this._plinthColor = "#ffffff";
        this._doorColor = "#ffffff";
        this._furnitureColors = { ...furnitureColors };
        this._uniformEnabled = false;
        this._uniformColor = "#d7d7d7";
        this._wallOpacity = 1.0;
        this._ceilingOpacity = 1.0;
        this._ceilingBox = false;
        this._curtainNiche = true;
        this._curtains = true;
        this._objectEdges = false;
        this._plinth = true;
        this._windowTrim = true;
        this._objectEdgeMat = null;
        this._edgeColor   = 0xb8b8b0;
        this._wallMat     = null;   // single shared material; rebuilt with the room
        this._ceilingMat  = null;
        this._renderMode  = "base"; // base | solid | falloff | rendered | realistic | clay
        this._viewMode    = "orbit"; // "orbit" or "camera"
        this._activeCameraIndex = 0;
        this._selected    = null;
        this._tool        = "select";
        this._drag3d      = null;
        this.onSelectionChanged = null;
        this.onTransform = null;
        this._pd = null;
    }

    setWallStyle(color, opacity) {
        if (typeof color === "string")  this._wallColor = color;
        if (typeof opacity === "number") this._wallOpacity = Math.max(0, Math.min(1, opacity));
        // Live update without rebuilding geometry (cheap for slider drag)
        if (this._wallMat) {
            this._wallMat.opacity     = this._wallOpacity;
            this._wallMat.transparent = this._wallOpacity < 0.999;
            this._wallMat.needsUpdate = true;
        }
        if (this._ceilingMat) {
            this._ceilingMat.opacity = this._ceilingOpacity;
            this._ceilingMat.transparent = this._ceilingOpacity < 0.999;
            this._ceilingMat.needsUpdate = true;
        }
        this._updateSceneColors();
    }

    _updateSceneColors() {
        if (!this._colorMaterials) return;
        const cfg=this._modeSettings();
        const colors={wall:cfg.wallColor,floor:cfg.floorColor,ceiling:cfg.ceilingColor,furniture:this._furnitureColor,
            curtains:this._curtainColor,windows:this._windowColor,plinth:this._plinthColor,door:this._doorColor,seams:this._floorSeamColor||"#38342f",...this._furnitureColors};
        for(const [kind,materials] of this._colorMaterials){
            if(kind==="uniform"){
                if(this._uniformEnabled)for(const material of materials)material.color.set(this._uniformColor);
            }else if(!this._uniformEnabled||kind==="seams")for(const material of materials)material.color.set(colors[kind]);
        }
        this.onMaterialColorsChanged?.();
    }

    setSceneColor(kind, color) {
        if (Object.hasOwn(furnitureColors, kind) && /^#[0-9a-f]{6}$/i.test(color)) {
            this._furnitureColors[kind] = color;
            this._updateSceneColors();
            return;
        }
        const field = {
            floor: "_floorColor",
            seams: "_floorSeamColor",
            curtains: "_curtainColor",
            ceiling: "_ceilingColor",
            furniture: "_furnitureColor",
            windows: "_windowColor",
            plinth: "_plinthColor",
            door: "_doorColor",
        }[kind];
        if (!field || typeof color !== "string") return;
        this[field] = color;
        this._updateSceneColors();
    }

    setUniformColor(enabled, color) {
        const changed=this._uniformEnabled!==!!enabled;
        this._uniformEnabled = !!enabled;
        if (/^#[0-9a-f]{6}$/i.test(color)) this._uniformColor = color;
        if(changed)this._buildRoom();
        else this._updateSceneColors();
    }

    setCeilingBoxDisplay(enabled) {
        this._ceilingBox = !!enabled;
        for (const object of this._roomGrp?.children || []) {
            if (object.userData.ceilingSolid) object.visible = !this._ceilingBox;
        }
        // Base shadows are cached; ceiling visibility must invalidate them too.
        this._updateBaseShadowFrustum();
    }

    setCurtainNiche(enabled) {
        this._curtainNiche = !!enabled;
        this._buildRoom();
    }

    setCurtains(enabled) {
        if (this._curtains === !!enabled) return;
        this._curtains = !!enabled;
        this._buildRoom(true);
    }

    setPlinth(enabled) {
        if (this._plinth === !!enabled) return;
        this._plinth = !!enabled;
        this._buildRoom(true);
    }

    setWindowTrim(enabled) {
        if (this._windowTrim === !!enabled) return;
        this._windowTrim = !!enabled;
        this._buildRoom(true);
    }

    setObjectEdges(enabled) {
        this._objectEdges = !!enabled;
        if (this._objectEdgeMat) this._objectEdgeMat.visible = this._objectEdges;
    }

    setSelection(sel) {
        if ((!sel && !this._selected) || (sel && this._selected?.type === sel.type && this._selected.index === (sel.index ?? 0))) return;
        this._selected = sel ? { type: sel.type, index: sel.index ?? 0 } : null;
        if (this._selected?.type === "camera") this._activeCameraIndex = this._selected.index || 0;
        this._refreshSelectionOverlay();
    }

    _refreshSelectionOverlay() {
        this._selectionOutline?.clear();
        if (this._selectionOverlay) {
            this._selectionOverlay.removeFromParent();
            this._selectionOverlay = null;
        }
        if (this._roomGrp) this._addSelectionOverlay(this._roomGrp);
    }

    updateInteractiveObject(sel, object, scale) {
        const origin = this._scene?.origin;
        if (!origin || !object || !["furniture", "camera"].includes(sel?.type)) return false;
        const root = this._roomGrp?.children.find(o => o.userData.selection?.type === sel.type && o.userData.selection.index === sel.index);
        // Cameras have no visible helper while looking through a camera.
        if (!root && !(sel.type === "camera" && this._viewMode === "camera")) return false;
        const list = sel.type === "furniture" ? this._scene.furniture : this._scene.cameras;
        const current = list[sel.index];
        if (!current) return false;
        if (object.kind === "chandelier" && object.ceilingOffset !== current.ceilingOffset) return false;
        // Legacy primitives bake elevation into their vertices; regenerate only that object.
        if (sel.type === "furniture" && root.userData.pivotY === undefined && object.z !== undefined && object.z !== (current.z || 0)) return false;
        const updated = { ...current, angle: typeof object.angle === "number" ? object.angle : sel.type === "camera" ? -Math.PI / 2 : 0 };
        if (sel.type === "furniture") {
            if (object.z !== undefined) updated.z = object.z;
            updated.x1 = object.x1 * scale - origin.x; updated.x2 = object.x2 * scale - origin.x;
            updated.y1 = object.y1 * scale - origin.y; updated.y2 = object.y2 * scale - origin.y;
            root.position.x = (updated.x1 + updated.x2) * 0.5 * this._mm;
            root.position.z = (updated.y1 + updated.y2) * 0.5 * this._mm;
            if(root.userData.pivotY!==undefined)root.position.y=(object.z||0)*this._mm+root.userData.pivotY;
        } else {
            updated.x = object.x * scale - origin.x; updated.y = object.y * scale - origin.y;
            if (root) { root.position.x = updated.x * this._mm; root.position.z = updated.y * this._mm; }
            if (object.height !== undefined) { updated.height = object.height; if (root) root.position.y = object.height * this._mm; }
        }
        if(object.pitch!==undefined)updated.pitch=object.pitch;
        if(object.roll!==undefined)updated.roll=object.roll;
        if(root)root.rotation.set(sel.type==="camera"?(updated.roll||0):(updated.pitch||0),-updated.angle,sel.type==="camera"?(updated.pitch||0):(updated.roll||0),sel.type==="camera"?"YZX":"YXZ");
        list[sel.index] = updated;
        return true;
    }

    updateCarpetSize(sel, object, scale) {
        if (object?.kind !== "rug" || object.modelId !== "rug-1") return false;
        const root = this._roomGrp?.children.find(o => o.userData.selection?.type === "furniture" && o.userData.selection.index === sel.index);
        const mesh = root?.getObjectByName("rug");
        if (!mesh || !this.updateInteractiveObject(sel, object, scale)) return false;
        const geometry = carpetGeometry(Math.max(100, (object.x2-object.x1)*scale), Math.max(100, (object.y2-object.y1)*scale), Math.max(2, object.height || 12), object.cornerRadius);
        // The plan shares this geometry: preserve its identity, releasing both renderers' old buffers.
        mesh.geometry.dispose();
        mesh.geometry.copy(geometry);
        for (const line of mesh.children) {
            if (!line.isLineSegments) continue;
            line.geometry.dispose();
            line.geometry = new _THREE.EdgesGeometry(mesh.geometry);
        }
        this._refreshSelectionOverlay();
        return true;
    }

    updateSlabPreview(sel, object, scale) {
        if (!["floor","ceiling"].includes(sel?.type) || !object || !this._scene || !this._roomGrp) return false;
        const key=sel.type === "floor" ? "floors" : "ceilings", current=this._scene[key][sel.index];
        if (!current) return false;
        let preview=this._slabPreview;
        if (!preview) {
            const root=new _THREE.Group(), moving=new _THREE.Group(), rest=new _THREE.Group();
            root.add(rest,moving);
            const build=(group,rects)=>sel.type === "floor"
                ? this._addFloorSlabs(group,rects,this._floorMat,this._objectEdgeMat)
                : this._addCeilingSlabs(group,rects,this._ceilingMat,this._objectEdgeMat);
            build(rest,this._scene[key].filter((_,i)=>i!==sel.index));build(moving,[current]);
            const geometries=new Set();root.traverse(o=>{if(o.geometry)geometries.add(o.geometry);});
            const hidden=[];
            for(const source of this._roomGrp.children)if(source.userData.roomSlab === sel.type){
                hidden.push({source,visible:source.visible});source.visible=false;
                const pattern=source.userData.floorPattern;
                if(pattern){const clone=source.clone();clone.visible=true;(pattern.index===sel.index?moving:rest).add(clone);}
            }
            this.scene.add(root);
            preview=this._slabPreview={type:sel.type,index:sel.index,root,moving,hidden,geometries,start:current};
        }
        const origin=this._scene.origin,updated={...current,x1:object.x1*scale-origin.x,x2:object.x2*scale-origin.x,y1:object.y1*scale-origin.y,y2:object.y2*scale-origin.y};
        if(object.points)updated.points=object.points.map(p=>({x:p.x*scale-origin.x,y:p.y*scale-origin.y}));
        this._scene[key][sel.index]=updated;
        const dx=(updated.x1-preview.start.x1)*this._mm,dz=(updated.y1-preview.start.y1)*this._mm;
        preview.moving.position.set(dx,0,dz);
        if(this._selectionOverlay)this._selectionOverlay.position.set(dx,0,dz);
        return true;
    }

    _clearSlabPreview() {
        const preview=this._slabPreview;
        if(!preview)return;
        preview.root.removeFromParent();
        preview.geometries.forEach(geometry=>geometry.dispose());
        for(const {source,visible} of preview.hidden)source.visible=visible;
        if(this._selectionOverlay)this._selectionOverlay.position.set(0,0,0);
        this._slabPreview=null;
    }

    updateSlabs(data, type) {
        if (!this._scene || !data || !this._roomGrp || this._scene.polygon?.length) return false;
        const key = type === "floor" ? "floors" : "ceilings";
        const {[key]: before, ...beforeRoom} = this._scene;
        const {[key]: after, ...room} = data;
        if (before.length !== after.length || JSON.stringify(beforeRoom) !== JSON.stringify(room)) return false;
        this._scene = data;
        this._buildRoom(false, type);
        return true;
    }

    updateSceneObjects(data) {
        if (!this._roomGrp || !this._scene || !data) return false;
        const {furniture:beforeFurniture, cameras:beforeCameras, ...beforeRoom} = this._scene;
        const {furniture, cameras, ...room} = data;
        if (JSON.stringify(beforeRoom) !== JSON.stringify(room) || beforeFurniture.length !== furniture.length || beforeCameras.length !== cameras.length) return false;
        // A kitchen affects neighbouring curtains and ceiling niches, even with the cloth hidden.
        if ((this._curtains || this._curtainNiche) && this._selected?.type === "furniture" && furniture[this._selected.index]?.kind === "kitchen") return false;
        const changes = [];
        let replaced = false;
        for (const [type, before, after] of [["furniture",beforeFurniture,furniture],["camera",beforeCameras,cameras]]) {
            for (let index=0; index<after.length; index++) {
                if (JSON.stringify(before[index]) === JSON.stringify(after[index])) continue;
                if (type === "furniture" && (this._curtains || this._curtainNiche) && (before[index].kind === "kitchen" || after[index].kind === "kitchen")) return false;
                const root = this._roomGrp.children.find(o => o.userData.selection?.type === type && o.userData.selection.index === index);
                if (!root) return false;
                changes.push({type,index,root,before:before[index],object:after[index]});
            }
        }
        const shape = (object, type) => {
            const {x,y,x1,y1,x2,y2,z,angle,pitch,roll,...options} = object;
            if (type === "camera") { delete options.height; return options; }
            return {...options,w:x2-x1,d:y2-y1};
        };
        for (const change of changes) {
            const {type,index,root,before,object} = change, sel={type,index}, origin=data.origin;
            const bakedElevation = type === "furniture" && root.userData.pivotY === undefined && before.z !== object.z;
            if (!bakedElevation && JSON.stringify(shape(before,type)) === JSON.stringify(shape(object,type))) {
                const absolute = type === "camera" ? {...object,x:object.x+origin.x,y:object.y+origin.y}
                    : {...object,x1:object.x1+origin.x,x2:object.x2+origin.x,y1:object.y1+origin.y,y2:object.y2+origin.y};
                this.updateInteractiveObject(sel,absolute,1);
                continue;
            }
            const group = new _THREE.Group(), cfg=this._modeSettings();
            if (type === "camera") this._addCameraObjects(group,[object]);
            else {
                const matType=cfg.material === "standard" ? _THREE.MeshStandardMaterial : cfg.material === "lambert" ? _THREE.MeshLambertMaterial : _THREE.MeshBasicMaterial;
                this._addFurnitureObjects(group,[object],matType,this._objectEdgeMat);
                this._finishSceneMaterials(group);
            }
            group.traverse(o => { if(o.userData.selection)o.userData.selection={type,index}; });
            const replacement=group.children[0];
            replaced = true;
            if(this._selectionOverlay?.parent === root)this._selectionOverlay.removeFromParent();
            root.removeFromParent();this._roomGrp.add(replacement);
            const staticIndex=this._openingStaticObjects?.indexOf(root) ?? -1;
            if(staticIndex>=0)this._openingStaticObjects[staticIndex]=replacement;
            const materials=new Set();
            root.traverse(o=>{o.geometry?.dispose();for(const mat of (Array.isArray(o.material)?o.material:[o.material]))if(mat)materials.add(mat);});
            this._roomGrp.traverse(o=>{for(const mat of (Array.isArray(o.material)?o.material:[o.material]))materials.delete(mat);});
            materials.forEach(mat=>mat.dispose());
            if(type === "furniture")this.onFurnitureGeometry?.(this._roomGrp,index);
        }
        this._scene=data;
        if(replaced){this._collectColorMaterials();this._refreshSelectionOverlay();}
        // Interactive transforms already update _scene, but their final shadow bounds still need refresh.
        this._updateBaseShadowFrustum();
        this._updateRenderCamera();
        return true;
    }

    setTool(tool) {
        this._tool = tool || "select";
        this.transform?.showPreview(null);
        if (this.controls && !this._drag3d) this.controls.enabled = this._viewMode !== "camera";
    }

    setRenderMode(mode) {
        const aliases = { flat: "solid", lit: "rendered", ao: "clay", diagnostic: "clay" };
        const nextRaw = aliases[mode] || mode;
        const next = ["base", "solid", "falloff", "rendered", "realistic", "clay"].includes(nextRaw) ? nextRaw : "base";
        if (this._renderMode === next) return;
        this._renderMode = next;
        this._applyRenderMode();
        this._buildRoom();
    }

    // Called from _onResize — lazy-inits on first call
    resize(w, h) {
        const width = Math.max(1, Math.round(w));
        const height = Math.max(1, Math.round(h));
        if (!this.renderer) {
            this._init(width, height);
            this._renderWidth = width;
            this._renderHeight = height;
            return;
        }
        const bufferSize = this._drawingBufferSize || (this._drawingBufferSize = new _THREE.Vector2());
        const pixelRatio = this.renderer.getPixelRatio();
        const expectedWidth = Math.max(1, Math.round(width * pixelRatio));
        const expectedHeight = Math.max(1, Math.round(height * pixelRatio));
        this.renderer.getDrawingBufferSize(bufferSize);
        if (bufferSize.x !== expectedWidth || bufferSize.y !== expectedHeight) {
            this.renderer.setSize(width, height, false);
            this.camera.aspect = width / height;
            this.camera.updateProjectionMatrix();
            if (this.renderCamera && this._viewMode !== "camera") {
                this.renderCamera.aspect = width / height;
                this.renderCamera.updateProjectionMatrix();
            }
        }
        this._renderWidth = width;
        this._renderHeight = height;
    }

    setScene(data, wallH, doorH, windowLow = 900, windowHigh = 2500, openingsOnly = false) {
        const before = this._scene?.origin, after = data?.origin;
        if (before && after && this.camera && this.controls) {
            const dx = (before.x - after.x) * this._mm, dz = (before.y - after.y) * this._mm;
            this.camera.position.x += dx; this.camera.position.z += dz;
            this.controls.target.x += dx; this.controls.target.z += dz;
        }
        this._scene = data;
        this._wallH = wallH;
        this._doorH = doorH;
        this._windowLow = windowLow;
        this._windowHigh = windowHigh;
        this._buildRoom(openingsOnly);
    }

    setViewMode(mode) {
        this._viewMode = mode === "camera" ? "camera" : "orbit";
        if (this.controls) this.controls.enabled = this._viewMode !== "camera";
        this._updateRenderCamera();
        for (const object of this._roomGrp?.children || []) {
            if (object.userData.selection?.type === "camera") object.visible = this._viewMode !== "camera";
        }
        this.transform?.sync();
    }

    captureDataURL() {
        const helpers = [this.transform?.helper, this.transform?.preview].filter(Boolean);
        const visible = helpers.map(o => o.visible);
        helpers.forEach(o => o.visible = false);
        try { return this._captureSceneDataURL(); }
        finally { helpers.forEach((o, i) => o.visible = visible[i]); }
    }

    _captureSceneDataURL() {
        if (!this.renderer) return null;
        const active = this._activeCamera();
        const camObj = this._selectedCamera();
        const backgroundColor = this._viewMode === "camera" && camObj ? 0xffffff : this._uiBgHex();
        const size = camObj ? rp3dCameraSize(camObj.aspect) : null;
        if (!size) {
            this.renderer.setScissorTest(false);
            this.renderer.setClearColor(backgroundColor, 1);
            this.renderer.clear(true, true, true);
            this.renderer.render(this.scene, active);
            return this.canvas.toDataURL("image/png");
        }

        const oldSize = new _THREE.Vector2();
        this.renderer.getSize(oldSize);
        const oldPixelRatio = this.renderer.getPixelRatio();
        const oldAspect = active.aspect;
        this.renderer.setPixelRatio(1);
        this.renderer.setSize(size.width, size.height, false);
        active.aspect = size.aspect;
        active.updateProjectionMatrix();
        this.renderer.setScissorTest(false);
        this.renderer.setClearColor(backgroundColor, 1);
        this.renderer.clear(true, true, true);
        this.renderer.render(this.scene, active);
        const url = this.canvas.toDataURL("image/png");
        this.renderer.setPixelRatio(oldPixelRatio);
        this.renderer.setSize(oldSize.x, oldSize.y, false);
        active.aspect = oldAspect;
        active.updateProjectionMatrix();
        return url;
    }

    dispose() {
        this._dead = true;
        if (this._raf) cancelAnimationFrame(this._raf);
        this._selectionOutline?.dispose();
        this.transform?.dispose();
        this._clearSlabPreview();
        this.canvas.removeEventListener("pointerdown", this._onPickDown, true);
        this.canvas.removeEventListener("pointermove", this._onPickMove, true);
        this.canvas.removeEventListener("pointerup", this._onPickUp, true);
        this.canvas.removeEventListener("pointercancel", this._onPickCancel);
        this.canvas.removeEventListener("pointerleave", this._onPickCancel);
        if (this.controls) this.controls.dispose();
        this._baseStudioEnvTarget?.dispose?.();
        this._baseStudioEnvTarget = null;
        this._baseStudioEnv = null;
        if (this.renderer) { this.renderer.dispose(); this.renderer.forceContextLoss?.(); }
    }

    // ── private ──────────────────────────────────────────────
    _buildBaseStudioEnvironment() {
        if (this._baseStudioEnv || !_THREE || !this.renderer) return this._baseStudioEnv;
        const T = _THREE;
        const envScene = new T.Scene();
        const addPlane = (w, h, color, position, rotation = null) => {
            const plane = new T.Mesh(
                new T.PlaneGeometry(w, h),
                new T.MeshBasicMaterial({ color, side: T.DoubleSide }),
            );
            plane.position.copy(position);
            if (rotation) plane.rotation.copy(rotation);
            envScene.add(plane);
        };

        // Pixaroma 3D Builder's neutral three-point softbox environment,
        // generated locally so Base has no runtime dependency on that node.
        addPlane(40, 40, "#ffffff", new T.Vector3(0, 20, 0), new T.Euler(Math.PI / 2, 0, 0));
        addPlane(40, 40, "#161620", new T.Vector3(0, -20, 0), new T.Euler(-Math.PI / 2, 0, 0));
        addPlane(40, 40, "#7c7c82", new T.Vector3(0, 0, 20), new T.Euler(0, Math.PI, 0));
        addPlane(40, 40, "#3a3a42", new T.Vector3(0, 0, -20));
        addPlane(40, 40, "#7c7c82", new T.Vector3(20, 0, 0), new T.Euler(0, -Math.PI / 2, 0));
        addPlane(40, 40, "#3a3a42", new T.Vector3(-20, 0, 0), new T.Euler(0, Math.PI / 2, 0));
        addPlane(14, 14, "#ffffff", new T.Vector3(10, 14, 12), new T.Euler(-Math.PI / 4, Math.PI / 6, 0));
        addPlane(10, 10, "#c8d0ff", new T.Vector3(-14, 8, -4), new T.Euler(0, Math.PI / 2, 0));

        const pmrem = new T.PMREMGenerator(this.renderer);
        const target = pmrem.fromScene(envScene);
        pmrem.dispose();
        envScene.traverse((object) => {
            object.geometry?.dispose?.();
            object.material?.dispose?.();
        });
        this._baseStudioEnvTarget = target;
        this._baseStudioEnv = target.texture;
        return this._baseStudioEnv;
    }

    setSun(azimuth,elevation) {
        this._sunAzimuth=Number(azimuth);this._sunElevation=Number(elevation);
        const a=this._sunAzimuth*Math.PI/180,e=this._sunElevation*Math.PI/180;
        this._sunDirection=new _THREE.Vector3(Math.cos(a)*Math.cos(e),Math.sin(e),Math.sin(a)*Math.cos(e));
        if(this._lightGrp)for(const light of this._lightGrp.children)if(light.isDirectionalLight)light.position.copy(this._sunDirection).multiplyScalar(8);
        this._updateBaseShadowFrustum();
    }

    _updateBaseShadowFrustum() {
        const light = this._baseKeyLight;
        if (!light || this._renderMode !== "base" || !_THREE) return;
        light.shadow.needsUpdate = true;
        if (!this._roomGrp) return;
        const box = new _THREE.Box3().setFromObject(this._roomGrp);
        if (box.isEmpty()) return;
        light.target.position.set(0, 0, 0);
        light.target.updateMatrixWorld();
        const halfMax = Math.max(
            Math.abs(box.min.x), Math.abs(box.max.x),
            Math.abs(box.min.z), Math.abs(box.max.z),
            Math.abs(box.min.y), Math.abs(box.max.y),
            2,
        ) * 1.2 + 2;
        // Keep Pixaroma's 3:5:4 light direction, but move the orthographic
        // shadow camera outside rooms of any size so large plans cannot end up
        // behind the light and silently lose their shadows.
        light.position.copy((this._sunDirection||new _THREE.Vector3(3, 5, 4).normalize()).clone().multiplyScalar(halfMax * 2 + 2));
        const shadowCamera = light.shadow.camera;
        shadowCamera.left = -halfMax;
        shadowCamera.right = halfMax;
        shadowCamera.top = halfMax;
        shadowCamera.bottom = -halfMax;
        shadowCamera.near = 0.1;
        shadowCamera.far = halfMax * 4 + 10;
        shadowCamera.updateProjectionMatrix();
        light.shadow.needsUpdate = true;
    }

    _modeSettings() {
        const solid = {
            key: "solid",
            label: "Solid",
            bg: 0x5e5e59,
            fog: null,
            material: "basic",
            wallColor: this._wallColor,
            floorColor: this._floorColor,
            ceilingColor: this._ceilingColor,
            edgeColor: 0xc9c9c1,
            edgeOpacity: 0.9,
            gridOpacity: 0.22,
            lights: "ambient",
            shadows: false,
        };
        const base = {
            ...solid,
            key: "base",
            label: "Base",
            material: "standard",
            edgeColor: 0xb8b8b0,
            edgeOpacity: 0.58,
            gridOpacity: 0.14,
            lights: "base",
            shadows: true,
            roughness: 0.55,
            ambientIntensity: 0.32,
            keyIntensity: 1.4,
        };
        const modes = {
            base,
            solid,
            falloff: { ...solid, key: "falloff", label: "Falloff" },
            rendered: {
                ...solid,
                key: "rendered",
                label: "Rendered",
                bg: 0x565650,
                material: "lambert",
                wallColor: this._wallColor,
                floorColor: this._floorColor,
                edgeColor: 0xbdbdb5,
                edgeOpacity: 0.75,
                gridOpacity: 0.16,
                lights: "soft",
            },
            realistic: {
                ...solid,
                key: "realistic",
                label: "Realistic",
                bg: 0x4f504c,
                material: "standard",
                wallColor: this._wallColor,
                floorColor: this._floorColor,
                edgeColor: 0xb0b0a8,
                edgeOpacity: 0.55,
                gridOpacity: 0.12,
                lights: "studio",
            },
            clay: {
                ...solid,
                key: "clay",
                label: "Clay/AO",
                bg: 0x4a4a46,
                material: "lambert",
                wallColor: this._wallColor,
                floorColor: this._floorColor,
                edgeColor: 0xf0f0e8,
                edgeOpacity: 0.95,
                gridOpacity: 0.3,
                lights: "clay",
            },
        };
        const settings = modes[this._renderMode] || base;
        return this._uniformEnabled
            ? { ...settings, wallColor: this._uniformColor, floorColor: this._uniformColor, ceilingColor: this._uniformColor }
            : settings;
    }

    _applyRenderMode() {
        if (!_THREE || !this.scene || !this.renderer) return;
        const T = _THREE;
        const cfg = this._modeSettings();
        const isBase = cfg.key === "base";
        this.renderer.setClearColor(this._uiBgHex());
        this.renderer.shadowMap.enabled = isBase;
        this.renderer.shadowMap.type = isBase ? T.VSMShadowMap : T.PCFSoftShadowMap;
        this.renderer.toneMapping = T.NoToneMapping;
        this.renderer.toneMappingExposure = 1.0;
        this.renderer.outputColorSpace = T.SRGBColorSpace;
        this.scene.environment = isBase ? this._buildBaseStudioEnvironment() : null;
        this.scene.fog = cfg.fog ? new T.Fog(cfg.fog.color, cfg.fog.near, cfg.fog.far) : null;
        if (this._grid?.material) {
            this._grid.material.color.setHex(cfg.edgeColor);
            this._grid.material.opacity = cfg.gridOpacity;
            this._grid.material.transparent = cfg.gridOpacity < 0.999;
            this._grid.material.needsUpdate = true;
        }
        if (this._lightGrp) {
            this._baseKeyLight?.shadow?.dispose?.();
            this.scene.remove(this._lightGrp);
            this._lightGrp.traverse(o => { o.dispose?.(); });
        }
        this._baseKeyLight = null;
        const lights = new T.Group();
        if (cfg.lights === "base") {
            // Pixaroma's original 0.15 / 1.0 balance is attractive on isolated
            // objects, but under-exposes large interior wall normals. Keep the
            // same rig and shadow pipeline while calibrating its exposure so a
            // user-picked #ffffff reaches white on lit room surfaces.
            lights.add(new T.AmbientLight(0xffffff, cfg.ambientIntensity));
            const key = new T.DirectionalLight(0xffffff, cfg.keyIntensity);
            key.position.copy(this._sunDirection||new T.Vector3(3,5,4));
            key.castShadow = true;
            key.shadow.mapSize.set(2048, 2048);
            key.shadow.radius = 4;
            key.shadow.blurSamples = 12;
            key.shadow.bias = -0.0005;
            key.shadow.camera.near = 0.1;
            key.shadow.camera.far = 50;
            key.shadow.camera.left = -10;
            key.shadow.camera.right = 10;
            key.shadow.camera.top = 10;
            key.shadow.camera.bottom = -10;
            key.shadow.autoUpdate = false;
            key.shadow.needsUpdate = true;
            lights.add(key);
            this._baseKeyLight = key;
        } else if (cfg.lights === "ambient") {
            lights.add(new T.AmbientLight(0xffffff, 1.0));
        } else if (cfg.lights === "soft") {
            lights.add(new T.AmbientLight(0xffffff, 0.78));
            lights.add(new T.HemisphereLight(0xffffff, 0x555555, 0.42));
        } else if (cfg.lights === "studio") {
            lights.add(new T.AmbientLight(0xffffff, 0.62));
            lights.add(new T.HemisphereLight(0xffffff, 0x606060, 0.5));
            const key = new T.DirectionalLight(0xffffff, 0.35);
            key.position.copy(this._sunDirection||new T.Vector3(4,6,5));
            lights.add(key);
        } else {
            lights.add(new T.AmbientLight(0xffffff, 0.55));
            lights.add(new T.HemisphereLight(0xffffff, 0x444444, 0.75));
        }
        this._lightGrp = lights;
        this.scene.add(lights);
        if (isBase) this._updateBaseShadowFrustum();
    }

    _init(w, h) {
        const T = _THREE;

        this.renderer = new T.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
        this.renderer.setSize(w, h, false);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.autoClear = false;
        this.renderer.shadowMap.enabled = false;
        this.renderer.shadowMap.type    = T.PCFSoftShadowMap;
        this.renderer.setClearColor(this._uiBgHex());

        this.scene = new T.Scene();
        this.scene.fog = null;

        this.camera = new T.PerspectiveCamera(50, w / h, 0.01, 500);
        this.camera.position.set(6, 4, 6);
        this.camera.lookAt(0, 0, 0);
        this.renderCamera = new T.PerspectiveCamera(50, w / h, 0.01, 500);

        this._grid = new T.GridHelper(30, 60, this._edgeColor, this._edgeColor);
        this._grid.position.y = -0.006;
        this._grid.visible = false;
        this._grid.material.opacity = 0.22;
        this._grid.material.transparent = true;
        this.scene.add(this._grid);
        this._applyRenderMode();

        this.controls = new _OC(this.camera, this.canvas);
        this.controls.enableDamping  = false;
        // Match the 2D viewport: drag the wheel button to pan. Right-drag
        // now dollies (zooms), replacing the previous right-drag pan.
        this.controls.mouseButtons   = { LEFT: T.MOUSE.ROTATE, MIDDLE: T.MOUSE.PAN, RIGHT: T.MOUSE.DOLLY };

        this.controls.addEventListener("end", () => { this.controls.zoomSpeed = 1; });
        this._onPickDown = e => {
            this.controls.zoomSpeed = e.button === 2 ? 6 : 1;
            this._onPointerDown(e);
        };
        this._onPickMove = e => this._onPointerMove(e);
        this._onPickUp = e => this._onPointerUp(e);
        this._onPickCancel = e => this._end3DDrag(e);
        this.transform = new RoomTransform(this);
        this.canvas.addEventListener("pointerdown", this._onPickDown, true);
        this.canvas.addEventListener("pointermove", this._onPickMove, true);
        this.canvas.addEventListener("pointerup", this._onPickUp, true);
        this.canvas.addEventListener("pointercancel", this._onPickCancel);
        this.canvas.addEventListener("pointerleave", this._onPickCancel);

        this._buildRoom();
        this._loop();
    }

    _activeCamera() {
        return this._viewMode === "camera" && this.renderCamera ? this.renderCamera : this.camera;
    }

    fit(selectedOnly = false) {
        if (!this.camera || !this.renderer) return false;
        const selected=selectedOnly && this._selected;
        const target=selected && (this._selectionOverlay || this._roomGrp?.children.find(o=>o.userData.selection?.type===selected.type&&o.userData.selection.index===selected.index));
        if(target && this._viewMode === "camera")this.setViewMode("orbit");
        // Camera mode is already rendered as a contained frame. Reapplying
        // its selected projection is the equivalent of Fit for that viewport.
        if (this._viewMode === "camera") {
            this._updateRenderCamera();
            return true;
        }
        if (!this.controls || !this._roomGrp || !_THREE) return false;
        const T = _THREE;
        let bounds;
        if (target && target === this._selectionOverlay) {
            target.updateWorldMatrix(true, false);
            bounds = target.bounds.clone().applyMatrix4(target.matrixWorld);
        } else bounds = new T.Box3().setFromObject(target || this._roomGrp);
        if (bounds.isEmpty()) {
            this.controls.reset?.();
            return true;
        }
        const center = bounds.getCenter(new T.Vector3());
        const size = bounds.getSize(new T.Vector3());
        // A just-restored empty/degenerate plan can contain helper geometry
        // without a finite Box3. Fall back to OrbitControls' saved view rather
        // than poisoning the camera with NaN coordinates.
        if (![center.x, center.y, center.z, size.x, size.y, size.z].every(Number.isFinite)) {
            this.controls.reset?.();
            return true;
        }
        const radius = Math.max(0.1, size.length() / 2);
        const vFov = T.MathUtils.degToRad(this.camera.fov);
        const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(0.01, this.camera.aspect));
        let distance = radius / Math.sin(Math.max(0.01, Math.min(vFov, hFov) / 2)) * 1.1;
        const direction = this.camera.position.clone().sub(this.controls.target);
        if (direction.lengthSq() < 1e-8) direction.set(1, 0.7, 1);
        direction.normalize();
        if(target && selected.type === "furniture"){
            // A focus from outside the room can land behind the object's wall.
            const blockers=[];
            this._roomGrp.updateMatrixWorld(true);
            this._roomGrp.traverse(o=>{if(o.isMesh && o.visible && ["wall","ceiling"].includes(o.userData.selection?.type))blockers.push(o);});
            const clearance=dir=>new T.Raycaster(center,dir,.02,distance).intersectObjects(blockers,false)[0]?.distance ?? distance;
            if(clearance(direction)<distance){
                const object=this._scene.furniture[selected.index],angle=object?.angle||0;
                const front=new T.Vector3(-Math.sin(angle),.25,Math.cos(angle)).normalize();
                if(clearance(front)>clearance(direction))direction.copy(front);
                const roomDistance=clearance(direction);
                if(roomDistance<distance)distance=Math.min(distance,Math.max(.15,roomDistance*.9));
            }
        }
        this.controls.target.copy(center);
        this.camera.position.copy(center).addScaledVector(direction, distance);
        this.camera.near = Math.max(0.01, distance / 100);
        this.camera.far = Math.max(500, distance * 20);
        this.camera.updateProjectionMatrix();
        this.controls.update();
        this.controls.saveState?.();
        return true;
    }

    _selectedCamera() {
        const cameras = this._scene?.cameras || [];
        if (!cameras.length) return null;
        const idx = this._selectedCameraIndex();
        if (idx >= 0) return cameras[idx];
        return cameras[0];
    }

    _selectedCameraIndex() {
        const cameras = this._scene?.cameras || [];
        if (!cameras.length) return -1;
        // Picking a scene object after entering Camera View keeps the same viewpoint.
        if (this._viewMode === "camera" && cameras[this._activeCameraIndex]) return this._activeCameraIndex;
        if (this._selected?.type === "camera" && cameras[this._selected.index]) return this._selected.index;
        if (cameras[this._activeCameraIndex]) return this._activeCameraIndex;
        return 0;
    }

    _updateRenderCamera() {
        if (!this.renderCamera || !this.camera) return;
        const cam = this._selectedCamera();
        if (!cam) {
            this.renderCamera.copy(this.camera);
            return;
        }
        const s = this._mm;
        // The selected preset defines both the saved camera output and the
        // interactive camera frame. The viewport only contains that frame.
        const aspect = rp3dCameraSize(cam.aspect).aspect;
        const fov = rp3dFocalToFov(cam.focal || 25, cam.aspect || "16:9");
        const h = (typeof cam.height === "number" ? cam.height : 1200) * s;
        const a = typeof cam.angle === "number" ? cam.angle : -Math.PI / 2;
        this.renderCamera.fov = Math.max(8, Math.min(120, fov));
        this.renderCamera.aspect = aspect;
        this.renderCamera.near = 0.01;
        this.renderCamera.far = 500;
        this.renderCamera.position.set(cam.x * s, h, cam.y * s);
        this.renderCamera.up.set(0, 1, 0);
        // Match the helper's +X lens direction, including the vertical pole.
        this.renderCamera.quaternion.setFromEuler(new _THREE.Euler(cam.roll||0,-a,cam.pitch||0,"YZX"));
        this.renderCamera.quaternion.multiply(new _THREE.Quaternion().setFromAxisAngle(new _THREE.Vector3(0,1,0),-Math.PI/2));
        this.renderCamera.updateProjectionMatrix();
    }

    _renderViewport() {
        if (!this.renderer) return;
        // In embedded mode the canvas is affected by both Three.js and host
        // layout rules. The parent pane is the authoritative viewport, so use
        // its size and verify the actual drawing buffer every frame.
        const pane = this.canvas.parentElement;
        const cssWidth = Math.max(1, Math.round(pane?.clientWidth || this.canvas.clientWidth));
        const cssHeight = Math.max(1, Math.round(pane?.clientHeight || this.canvas.clientHeight));
        this.resize(cssWidth, cssHeight);
        const cam = this._activeCamera();
        const camObj = this._viewMode === "camera" ? this._selectedCamera() : null;
        const backgroundAlpha = this.viewportBackground === false ? 0 : 1;
        if (!camObj) {
            this.renderer.setScissorTest(false);
            this.renderer.setClearColor(this._uiBgHex(), backgroundAlpha);
            this.renderer.clear(true, true, true);
            this.renderer.render(this.scene, cam);
            return;
        }
        const { vx, vy, vw, vh, clipX, clipY, clipW, clipH } = this._activeRenderRect();
        // WebGLRenderer's viewport/scissor APIs take CSS pixels and apply
        // renderer.pixelRatio internally.  Passing the drawing-buffer size
        // here applied LiteGraph/browser zoom a second time (e.g. 0.8 × 0.8),
        // making the camera frame exactly 80% too small.
        const w = this._renderWidth || cssWidth;
        const h = this._renderHeight || cssHeight;
        this.renderer.setScissorTest(false);
        this.renderer.setClearColor(this._uiBgHex(), backgroundAlpha);
        this.renderer.clear(true, true, true);
        this.renderer.setViewport(vx, vy, vw, vh);
        // Match the saved Room preview: preserve the chosen camera aspect and
        // fit its long side into the available pane (object-fit: contain).
        // Scissor only the actual image rect, never the Camera sidebar.
        this.renderer.setScissor(clipX, clipY, clipW, clipH);
        this.renderer.setScissorTest(true);
        // The exterior seen through openings is pure white in the camera image.
        // Keep the surrounding editor canvas on its own theme/opacity setting.
        this.renderer.setClearColor(0xffffff, 1);
        this.renderer.clear(true, false, false);
        this.renderer.render(this.scene, cam);
        this.renderer.setScissorTest(false);
        this.renderer.setViewport(0, 0, w, h);
    }

    _activeRenderRect() {
        const canvas = this.renderer?.domElement;
        // Three.js setViewport/setScissor receive CSS-pixel coordinates, not
        // canvas.width/canvas.height (those are device-pixel buffer sizes).
        // This distinction matters when the Multinode DOM widget or browser
        // runs below 100% zoom.
        const w = Math.max(1, this._renderWidth || canvas?.clientWidth || 1);
        const h = Math.max(1, this._renderHeight || canvas?.clientHeight || 1);
        const camObj = this._viewMode === "camera" ? this._selectedCamera() : null;
        if (!camObj) return { vx: 0, vy: 0, vw: w, vh: h, clipX: 0, clipY: 0, clipW: w, clipH: h, w, h };

        // Keep the selected camera format intact inside the editor viewport.
        const aw = w;
        const ah = h;
        const size = rp3dCameraSize(camObj.aspect || "16:9");
        const areaAspect = aw / ah;
        let vw = aw, vh = ah, vx = 0, vy = 0;
        // This is the same contain calculation used by the saved camera image
        // after closing the editor.  The old embedded code also reserved a
        // 40px top strip, which made the preview miss the viewport edge.
        if (areaAspect > size.aspect) {
            vw = Math.round(ah * size.aspect);
            vx = Math.round((aw - vw) / 2);
        } else {
            vh = Math.round(aw / size.aspect);
            vy = Math.round((ah - vh) / 2);
        }
        return { vx, vy, vw, vh, clipX: vx, clipY: vy, clipW: vw, clipH: vh, w, h };
    }

    _pointerNDC(e) {
        if (!this.renderer) return null;
        const rect = this.canvas.getBoundingClientRect();
        const vp = this._activeRenderRect();
        const px = (e.clientX - rect.left) * (vp.w / Math.max(1, rect.width));
        const pyTop = (e.clientY - rect.top) * (vp.h / Math.max(1, rect.height));
        const pyBottom = vp.h - pyTop;
        if (px < vp.clipX || px > vp.clipX + vp.clipW || pyBottom < vp.clipY || pyBottom > vp.clipY + vp.clipH) return null;
        return new _THREE.Vector2(
            ((px - vp.vx) / Math.max(1, vp.vw)) * 2 - 1,
            ((pyBottom - vp.vy) / Math.max(1, vp.vh)) * 2 - 1,
        );
    }

    _buildRoom(openingsOnly = false, slabType = null) {
        if (!this.scene) return;
        this._clearSlabPreview();
        const T = _THREE;
        const s = this._mm;
        // Opening dimensions and trim/curtain toggles leave slabs and furniture unchanged.
        // Keep their GPU buffers and the plan's shared furniture geometry alive.
        const rebuildCeiling = slabType === "ceiling" || (slabType === "floor" && this._curtainNiche);
        const retained = (openingsOnly || slabType) && !this._scene?.polygon?.length
            ? (this._openingStaticObjects || []).filter(object => {
                if (!slabType || object.userData.roomSlab === undefined) return true;
                if (object.userData.roomSlab === "ceiling") return !rebuildCeiling;
                if (slabType !== "floor") return true;
                const pattern = object.userData.floorPattern;
                if (!pattern) return false;
                const next = this._scene.floors[pattern.index], before = pattern.rect;
                if (!next) return false;
                const dx = next.x1-before.x1, dy = next.y1-before.y1;
                const {x1:bx1,y1:by1,x2:bx2,y2:by2,points:bp,...beforeSettings}=before;
                const {x1:nx1,y1:ny1,x2:nx2,y2:ny2,points:np,...nextSettings}=next;
                if (JSON.stringify(beforeSettings) !== JSON.stringify(nextSettings)
                    || Math.abs((bx2-bx1)-(nx2-nx1))>1e-5 || Math.abs((by2-by1)-(ny2-ny1))>1e-5
                    || !!bp !== !!np || (bp && (bp.length !== np.length || bp.some((p,i)=>Math.abs(p.x+dx-np[i].x)>1e-5 || Math.abs(p.y+dy-np[i].y)>1e-5)))) return false;
                object.position.x += dx*s;object.position.z += dy*s;
                pattern.rect = next;
                return true;
            }) : [];
        const retainedMaterials = new Set();
        if (retained.length) { retainedMaterials.add(this._floorMat); retainedMaterials.add(this._ceilingMat); }
        for (const object of retained) {
            if (this._selectionOverlay?.parent === object) this._selectionOverlay.removeFromParent();
            object.removeFromParent();
            object.traverse(o => {
                for (const material of (Array.isArray(o.material) ? o.material : [o.material])) {
                    if (material) retainedMaterials.add(material);
                }
            });
        }

        this._selectionOutline?.clear();
        // Remove old room
        if (this._roomGrp) {
            this.scene.remove(this._roomGrp);
            this._roomGrp.traverse(o => {
                o.geometry?.dispose();
                for (const material of (Array.isArray(o.material) ? o.material : [o.material])) {
                    if (material && !retainedMaterials.has(material)) material.dispose();
                }
            });
        }

        this._selectionOverlay = null;
        const group = new T.Group();
        const H  = this._wallH * s;
        const cfg = this._modeSettings();
        const lit = cfg.material !== "basic";

        const edgeMat = retainedMaterials.has(this._objectEdgeMat) ? this._objectEdgeMat
            : new T.LineBasicMaterial({ color: cfg.edgeColor, transparent: true, opacity: cfg.edgeOpacity });
        edgeMat.visible = this._objectEdges;
        this._objectEdgeMat = edgeMat;
        const matType = cfg.material === "standard" ? T.MeshStandardMaterial
                      : cfg.material === "lambert" ? T.MeshLambertMaterial
                      : T.MeshBasicMaterial;
        const wallColor = cfg.wallColor;
        const wallMat = new matType({
            color:       wallColor,
            side:        T.DoubleSide,
            transparent: this._wallOpacity < 0.999,
            opacity:     this._wallOpacity,
            roughness:    cfg.material === "standard" ? (cfg.roughness ?? 0.82) : undefined,
            metalness:    cfg.material === "standard" ? 0.0 : undefined,
        });
        this._wallMat = wallMat;
        wallMat.userData.roomColor = "wall";
        const flrMat  = retained.length ? this._floorMat : new matType({
            color: cfg.floorColor,
            side: T.DoubleSide,
            roughness: cfg.material === "standard" ? (cfg.roughness ?? 0.88) : undefined,
            metalness: cfg.material === "standard" ? 0.0 : undefined,
        });
        this._floorMat = flrMat;
        flrMat.userData.roomColor = "floor";
        const ceilingMat = retained.length ? this._ceilingMat : new matType({
            color:       cfg.ceilingColor,
            side:        T.DoubleSide,
            transparent: this._ceilingOpacity < 0.999,
            opacity:     this._ceilingOpacity,
            roughness:    cfg.material === "standard" ? (cfg.roughness ?? 0.86) : undefined,
            metalness:    cfg.material === "standard" ? 0.0 : undefined,
        });
        this._ceilingMat = ceilingMat;
        ceilingMat.userData.roomColor = "ceiling";
        const doorMat = new matType({
            color: this._doorColor,
            side: T.DoubleSide,
            roughness: cfg.material === "standard" ? (cfg.roughness ?? 0.84) : undefined,
            metalness: cfg.material === "standard" ? 0.0 : undefined,
        });
        const trimMat = new matType({
            color: this._windowColor,
            side: T.DoubleSide,
            roughness: cfg.material === "standard" ? (cfg.roughness ?? 0.78) : undefined,
            metalness: cfg.material === "standard" ? 0.0 : undefined,
        });

        doorMat.userData.roomColor="door";
        trimMat.userData.roomColor="windows";
        const data     = this._scene;
        const poly     = data?.polygon;
        const rawRects = data?.rects || [];
        const rawFloorRects = data?.floors || [];
        const rawCeilingRects = data?.ceilings || [];
        const furniture = data?.furniture || [];
        const rects    = this._unionWallRects(rawRects);
        const ceilingRects = rawCeilingRects;
        this._buildRects = rects;
        const doors    = data?.doors || [];
        const holes    = data?.holes || [];
        const windows  = data?.windows || [];
        const cornerWindows = this._cornerWindowLayout(windows, rawRects);
        this._windowCuts = cornerWindows.cuts;
        const holeOpenings = this._windowGroupOpenings(holes, windows, rects);
        const angleWindows = data?.angle_windows || [];
        const cornerCuts = data?.corner_cuts || [];
        const hasPoly  = !!(poly && poly.length >= 3);
        const hasRects = !!(rects && rects.length > 0);
        const hasFloors = rawFloorRects.length > 0;
        const hasCeilings = ceilingRects.length > 0;

        if (!retained.length || slabType === "floor") {
            const start = group.children.length;
            if (hasFloors) {
                this._addFloorSlabs(group,rawFloorRects,flrMat,edgeMat);
                rawFloorRects.forEach((r,index)=>{
                    if(retained.some(o=>o.userData.floorPattern?.index === index))return;
                    const patternStart=group.children.length;
                    this._addFloorPatternLines(group,[r],data?.floor_pattern || "plain",cfg.floorColor);
                    for(const object of group.children.slice(patternStart))object.userData.floorPattern={index,rect:r};
                });
            }
            for (const object of group.children.slice(start)) object.userData.roomSlab="floor";
        }
        if (!retained.length || rebuildCeiling) {
            const start = group.children.length;
            if (hasCeilings) this._addCeilingSlabs(group, ceilingRects, ceilingMat, edgeMat);
            for (const object of group.children.slice(start)) object.userData.roomSlab="ceiling";
        }
        const staticObjects = [...retained,...group.children];

        // ── Polygon-based walls (saved scenes): thin walls + floor + ceiling ──
        if (hasPoly) {
            const n = poly.length;
            const shape = new T.Shape();
            shape.moveTo(poly[0].x * s, poly[0].y * s);
            for (let i = 1; i < n; i++) shape.lineTo(poly[i].x * s, poly[i].y * s);
            shape.closePath();
            const flrGeo = new T.ShapeGeometry(shape);
            flrGeo.rotateX(Math.PI / 2);
            const floor = new T.Mesh(flrGeo, flrMat);
            floor.receiveShadow = lit;
            group.add(floor);

            for (let i = 0; i < n; i++) {
                const a = poly[i], b = poly[(i + 1) % n];
                const ax = a.x * s, az = a.y * s;
                const bx = b.x * s, bz = b.y * s;
                const verts = new Float32Array([ax,0,az, bx,0,bz, bx,H,bz, ax,H,az]);
                const geo   = new T.BufferGeometry();
                geo.setAttribute("position", new T.BufferAttribute(verts, 3));
                geo.setIndex([0,1,2, 0,2,3]);
                geo.computeVertexNormals();
                const mesh = new T.Mesh(geo, wallMat);
                mesh.castShadow = lit;
                mesh.receiveShadow = lit;
                group.add(mesh);

                group.add(new T.Line(
                    new T.BufferGeometry().setFromPoints([
                        new T.Vector3(ax,0,az), new T.Vector3(bx,0,bz),
                        new T.Vector3(bx,H,bz), new T.Vector3(ax,H,az),
                        new T.Vector3(ax,0,az),
                    ]), edgeMat));
            }
            const ceilPts = poly.map(p => new T.Vector3(p.x * s, H, p.y * s));
            ceilPts.push(ceilPts[0]);
            group.add(new T.Line(new T.BufferGeometry().setFromPoints(ceilPts), edgeMat));
        }

        // ── Rectangle-based walls (from Wall tool): boxes with door openings ──
        if (hasRects) {
            const windowCuts = cornerWindows.cuts;
            this._addWallUnionWithOpenings(group, rects, [...doors, ...holeOpenings], windows, angleWindows, cornerCuts, wallMat, edgeMat, windowCuts);
            this._addRectOutlineLines(group, rawRects, 0, edgeMat, 12);
            this._addRectOutlineLines(group, rawRects, this._wallH, edgeMat, -12);
            this._addRectVerticalLines(group, rawRects, 0, this._wallH, edgeMat, {
                polys: cornerCuts,
                rects: windowCuts,
            });
            if (this._plinth) {
                const cuts = this._removeDuplicateRects([...doors, ...holes].flatMap(r => this._openingCutsForWalls(r, rects)));
                const plinthMat = trimMat.clone();
                plinthMat.color.set(this._plinthColor);
                plinthMat.userData.roomColor="plinth";
                this._addPlinth(group, rects, cuts, plinthMat, edgeMat);
            }
            if (this._windowTrim) {
                this._addWindowTrim(group, windows.filter((w,i)=>!cornerWindows.indices.has(i)), rects, rawFloorRects, trimMat, edgeMat);
                this._addCornerWindowTrim(group, cornerWindows, rawRects, rawFloorRects, trimMat);
            }
        }

        if (doors.length) {
            doors.forEach((d, index) => this._addDoorAssembly(group, d, doorMat, edgeMat, index));
        }
        if (holes.length) {
            holeOpenings.forEach((h, index) => this._addHoleAssembly(group, h, doorMat, edgeMat, index));
        }
        if (windows.length) {
            for (const windowGroup of this._groupTouchingWindows(windows)) {
                const cutRects = this._removeDuplicateRects([
                    ...cornerWindows.runs.filter(r=>windowGroup.indices.includes(r.index)).map(r=>r.rect),
                    ...cornerWindows.joints.filter(j=>windowGroup.indices.includes(j.index)).map(j=>j.cut),
                ]);
                if (windowGroup.items.length > 1) {
                    this._addWindowGroupAssembly(
                        group,
                        cutRects.length ? cutRects : windowGroup.items,
                        edgeMat,
                        windowGroup.firstIndex,
                    );
                } else {
                    this._addWindowAssembly(group, windowGroup.items[0], edgeMat, windowGroup.firstIndex);
                }
            }
        }
        if (this._curtains) this._addCurtains(group,matType);
        if (cornerCuts.length) {
            cornerCuts.forEach((poly, index) => this._addCornerCutEdges(group, poly, edgeMat, index));
        }
        if (angleWindows.length) {
            angleWindows.forEach((poly, index) => this._addAngleWindowAssembly(group, poly, trimMat, edgeMat, index));
        }
        if (!retained.length) {
            const start = group.children.length;
            this._addFurnitureObjects(group, furniture, matType, edgeMat);
            staticObjects.push(...group.children.slice(start));
        }
        this._finishSceneMaterials(group);
        for (const object of retained) group.add(object);
        this._openingStaticObjects = staticObjects;
        this._collectColorMaterials(group);
        if (!retained.length) this.onFurnitureGeometry?.(group);
        this._addCameraObjects(group, data?.cameras || []);
        this._addSelectionOverlay(group);

        this._roomGrp = group;
        this.scene.add(group);
        this._updateBaseShadowFrustum();
        this._buildRects = null;
    }

    _finishSceneMaterials(group) {
        const cfg = this._modeSettings();
        // Tint scene geometry only; camera guides and selection overlays retain their colors.
        if (this._uniformEnabled) group.traverse(mesh => {
            if (!mesh.isMesh || mesh.userData.surfaceDetail) return;
            for (const material of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
                if (!material?.color) continue;
                material.color.set(this._uniformColor);
                material.map = null;
                material.vertexColors = false;
                material.emissive?.set(0x000000);
                material.needsUpdate = true;
            }
        });
        if (cfg.key === "falloff") this._applyFalloff(group);
    }

    _collectColorMaterials(group = this._roomGrp) {
        this._colorMaterials=new Map([["uniform",new Set()]]);
        group.traverse(object=>{
            if(!object.isMesh || object.userData.rpSelectionOverlay || object.userData.selection?.type === "camera")return;
            for(const material of (Array.isArray(object.material)?object.material:[object.material])){
                if(!material?.color)continue;
                if(!object.userData.surfaceDetail)this._colorMaterials.get("uniform").add(material);
                const kind=material.userData.roomColor;
                if(kind){
                    if(!this._colorMaterials.has(kind))this._colorMaterials.set(kind,new Set());
                    this._colorMaterials.get(kind).add(material);
                }
            }
        });
    }

    _applyFalloff(group) {
        const materials = new Set();
        group.traverse(mesh => {
            if (!mesh.isMesh) return;
            for (const material of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) materials.add(material);
        });
        for (const material of materials) {
            material.onBeforeCompile = shader => {
                shader.vertexShader = shader.vertexShader
                    .replace('#include <common>', '#include <common>\nvarying vec3 vRoomWorldNormal;')
                    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoomWorldNormal = normalize((vec4(normalMatrix * normal, 0.0) * viewMatrix).xyz);');
                shader.fragmentShader = shader.fragmentShader
                    .replace('#include <common>', '#include <common>\nvarying vec3 vRoomWorldNormal;')
                    .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= (dot(normalize(vRoomWorldNormal).xz, normalize(vRoomWorldNormal).xz) < 1e-8 ? 0.90 : 0.78);');
            };
            material.customProgramCacheKey = () => "room-falloff-v2";
            material.needsUpdate = true;
        }
    }

    _normRect(r) {
        return {
            x1: Math.min(r.x1, r.x2),
            y1: Math.min(r.y1, r.y2),
            x2: Math.max(r.x1, r.x2),
            y2: Math.max(r.y1, r.y2),
        };
    }

    _intersectRect(a, b) {
        a = this._normRect(a); b = this._normRect(b);
        const x1 = Math.max(a.x1, b.x1), y1 = Math.max(a.y1, b.y1);
        const x2 = Math.min(a.x2, b.x2), y2 = Math.min(a.y2, b.y2);
        return (x2 > x1 && y2 > y1) ? { x1, y1, x2, y2 } : null;
    }

    _rectLongAxis(rect, ratio = 1.12) {
        const r = this._normRect(rect);
        const w = Math.abs(r.x2 - r.x1);
        const h = Math.abs(r.y2 - r.y1);
        if (w > h * ratio) return "x";
        if (h > w * ratio) return "y";
        return null;
    }

    _activeWallRects() {
        return this._buildRects || this._scene?.rects || [];
    }

    _unionWallRects(rects) {
        const src = (rects || []).map(r => this._normRect(r))
            .filter(r => (r.x2 - r.x1) > 1e-6 && (r.y2 - r.y1) > 1e-6);
        if (src.length <= 1) return src;

        const xs = new Set();
        const ys = new Set();
        for (const r of src) {
            xs.add(r.x1); xs.add(r.x2);
            ys.add(r.y1); ys.add(r.y2);
        }
        const xVals = [...xs].sort((a, b) => a - b);
        const yVals = [...ys].sort((a, b) => a - b);
        const cells = [];

        for (let xi = 0; xi < xVals.length - 1; xi++) {
            for (let yi = 0; yi < yVals.length - 1; yi++) {
                const cell = { x1: xVals[xi], y1: yVals[yi], x2: xVals[xi + 1], y2: yVals[yi + 1] };
                if ((cell.x2 - cell.x1) <= 1e-6 || (cell.y2 - cell.y1) <= 1e-6) continue;
                const cx = (cell.x1 + cell.x2) * 0.5;
                const cy = (cell.y1 + cell.y2) * 0.5;
                if (src.some(r => cx >= r.x1 && cx <= r.x2 && cy >= r.y1 && cy <= r.y2)) cells.push(cell);
            }
        }

        return this._mergeAdjacentRects(cells);
    }

    _mergeAdjacentRects(rects) {
        let out = rects.map(r => this._normRect(r));
        let changed = true;
        while (changed) {
            changed = false;
            outer:
            for (let i = 0; i < out.length; i++) {
                for (let j = i + 1; j < out.length; j++) {
                    const a = out[i], b = out[j];
                    const sameY = Math.abs(a.y1 - b.y1) < 1e-6 && Math.abs(a.y2 - b.y2) < 1e-6;
                    const touchX = Math.abs(a.x2 - b.x1) < 1e-6 || Math.abs(b.x2 - a.x1) < 1e-6;
                    if (sameY && touchX) {
                        out[i] = { x1: Math.min(a.x1, b.x1), y1: a.y1, x2: Math.max(a.x2, b.x2), y2: a.y2 };
                        out.splice(j, 1);
                        changed = true;
                        break outer;
                    }

                    const sameX = Math.abs(a.x1 - b.x1) < 1e-6 && Math.abs(a.x2 - b.x2) < 1e-6;
                    const touchY = Math.abs(a.y2 - b.y1) < 1e-6 || Math.abs(b.y2 - a.y1) < 1e-6;
                    if (sameX && touchY) {
                        out[i] = { x1: a.x1, y1: Math.min(a.y1, b.y1), x2: a.x2, y2: Math.max(a.y2, b.y2) };
                        out.splice(j, 1);
                        changed = true;
                        break outer;
                    }
                }
            }
        }
        return out;
    }

    _addSlabContour(group, floor, mat, edgeMat, selection = null, yBaseMm = -200, heightMm = 200) {
        const T=_THREE,s=this._mm,shape=new T.Shape();
        floor.points.forEach((p,i)=>i?shape.lineTo(p.x*s,p.y*s):shape.moveTo(p.x*s,p.y*s));
        shape.closePath();
        const geometry=new T.ExtrudeGeometry(shape,{depth:heightMm*s,bevelEnabled:false,steps:1});
        geometry.rotateX(Math.PI/2);
        geometry.translate(0,(yBaseMm+heightMm)*s,0);
        const mesh=new T.Mesh(geometry,mat);
        mesh.receiveShadow=true;mesh.castShadow=yBaseMm>=0;
        if(selection)mesh.userData.selection=selection;
        group.add(mesh);
        if(edgeMat){const edges=new T.LineSegments(new T.EdgesGeometry(geometry),edgeMat);if(selection)edges.userData.selection=selection;group.add(edges);}
    }

    _addFloorSlabs(group, rects, material, edgeMat) {
        this._addSlabUnion(group,rects.filter(r=>!r.points),-200,200,material,edgeMat,"floor");
        rects.forEach((r,index)=>{if(r.points)this._addSlabContour(group,r,material,edgeMat,{type:"floor",index});});
        this._addRectOutlineLines(group,rects.filter(r=>!r.points),0,edgeMat,12);
        this._addRectOutlineLines(group,rects.filter(r=>!r.points),-200,edgeMat,-12);
    }

    _addSlabUnion(group, rects, yBaseMm, heightMm, mat, edgeMat, type = "slab", edgesOnly = false) {
        const pieces = this._unionWallRects(rects);
        const yBase = yBaseMm * this._mm;
        const height = heightMm * this._mm;
        for (const r of pieces) {
            if (edgesOnly) this._addBoxEdges(group, r, yBase, height, edgeMat, { type, index: 0 });
            else this._addBox(group, r, yBase, height, mat, edgeMat, { type, index: 0 });
        }
    }

    _windowWallFaces() {
        const walls=this._scene?.rects||[],ceilings=this._scene?.ceilings||[];
        const cuts=(this._scene?.windows||[]).flatMap((w,index)=>this._openingCutsForWalls(w,walls).map(c=>({...c,index})));
        const faces=[];
        for(const face of this._plinthRuns(walls,[],0)){
            const horizontal=face.axis==="h",openings=[];
            for(const c of cuts){
                if(((c.x2-c.x1)>=(c.y2-c.y1))!==horizontal)continue;
                const a=horizontal?c.x1:c.y1,b=horizontal?c.x2:c.y2,t1=horizontal?c.y1:c.x1,t2=horizontal?c.y2:c.x2;
                if(face.fixed<t1-1e-4||face.fixed>t2+1e-4||Math.min(b,face.b)-Math.max(a,face.a)<=1e-4)continue;
                const side=this._roomSideOfFace(c,horizontal,ceilings,walls)||this._roomSideOfFace(c,horizontal,this._scene?.floors||[],walls);
                if(side&&side!==face.side)continue;
                openings.push({a:Math.max(a,face.a),b:Math.min(b,face.b),index:c.index});
            }
            if(openings.length)faces.push({...face,openings});
        }
        return faces;
    }

    _addCurtains(group, matType) {
        const panels=curtainPanels(this._windowWallFaces(),this._scene?.furniture||[]);
        if(!panels.length)return;
        const material=new matType({color:this._curtainColor,side:_THREE.DoubleSide,vertexColors:true});
        material.userData.roomColor="curtains";
        if(material.isMeshStandardMaterial)material.roughness=1;
        for(const panel of panels){
            const along=panel.start+panel.width/2,across=panel.fixed+panel.side*85;
            const point=panel.axis==="h"?{x:along,y:across}:{x:across,y:along};
            const inCeiling=(this._scene?.ceilings||[]).some(c=>floorContains(c,point));
            const top=this._wallH+(this._curtainNiche&&inCeiling?130:-15);
            const geometry=curtainGeometry(panel.width,top,panel.index*2+(panel.end>0?1:0));
            const position=geometry.attributes.position;
            for(let i=0;i<position.count;i++){
                const along=panel.start*.001+position.getX(i),across=panel.fixed*.001+panel.side*position.getZ(i);
                position.setXYZ(i,panel.axis==="h"?along:across,position.getY(i),panel.axis==="h"?across:along);
            }
            geometry.computeVertexNormals();
            const mesh=new _THREE.Mesh(geometry,material);
            mesh.name="window-curtain";mesh.userData.selection={type:"window",index:panel.index};
            mesh.userData.curtainWidth=panel.width;
            mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
        }
    }

    _ceilingParts(rects) {
        if (!this._curtainNiche) return {flat:rects,recessed:[]};
        const walls=this._scene?.rects||[];
        const strips=curtainNicheStrips(this._windowWallFaces(),this._scene?.furniture||[]);
        const flat=[],recessed=[],inside=(r,x,y)=>x>r.x1&&x<r.x2&&y>r.y1&&y<r.y2;
        for(const rect of rects){
            const r=this._normRect(rect),overlaps=c=>c.x1<r.x2&&c.x2>r.x1&&c.y1<r.y2&&c.y2>r.y1;
            const local=strips.filter(overlaps);
            if(!local.length){flat.push(r);continue;}
            const blockers=walls.map(w=>this._normRect(w)).filter(overlaps);
            const xs=new Set([r.x1,r.x2]),ys=new Set([r.y1,r.y2]);
            for(const c of [...local,...blockers]){
                xs.add(Math.max(r.x1,c.x1));xs.add(Math.min(r.x2,c.x2));
                ys.add(Math.max(r.y1,c.y1));ys.add(Math.min(r.y2,c.y2));
            }
            const xx=[...xs].sort((a,b)=>a-b),yy=[...ys].sort((a,b)=>a-b);
            for(let i=0;i<xx.length-1;i++)for(let j=0;j<yy.length-1;j++){
                const cell={x1:xx[i],x2:xx[i+1],y1:yy[j],y2:yy[j+1]},x=(cell.x1+cell.x2)/2,y=(cell.y1+cell.y2)/2;
                (local.some(c=>inside(c,x,y))&&!blockers.some(c=>inside(c,x,y))?recessed:flat).push(cell);
            }
        }
        return {flat:this._mergeAdjacentRects(flat),recessed:this._mergeAdjacentRects(recessed)};
    }

    _addCeilingSlabs(group, rects, mat, edgeMat) {
        const start = group.children.length;
        const rectangular=this._unionWallRects(rects.filter(r=>!r.points));
        const {flat,recessed}=this._ceilingParts(rectangular);
        this._addSlabUnion(group,flat,this._wallH,200,mat,edgeMat,"ceiling");
        this._addSlabUnion(group,recessed,this._wallH+150,50,mat,edgeMat,"ceiling");
        rects.forEach((slab,index)=>{
            if(!slab.points)return;
            const triangles=_THREE.ShapeUtils.triangulateShape(slab.points.map(p=>new _THREE.Vector2(p.x,p.y)),[]);
            const parts=this._ceilingParts([slab]);
            for(const [kind,height,thickness] of [["flat",this._wallH,200],["recessed",this._wallH+150,50]]){
                for(const rect of parts[kind])for(const points of clipSlabContour(slab.points,rect,triangles))
                    this._addSlabContour(group,{points},mat,edgeMat,{type:"ceiling",index},height,thickness);
            }
        });
        if (mat === this._ceilingMat) {
            for (const object of group.children.slice(start)) if (object.isMesh) {
                object.userData.ceilingSolid = true;
                object.visible = !this._ceilingBox;
            }
        }
        if(edgeMat){
            this._addRectOutlineLines(group,flat,this._wallH,edgeMat,-12);
            this._addRectOutlineLines(group,recessed,this._wallH+150,edgeMat,-12);
            this._addRectOutlineLines(group,rectangular,this._wallH+200,edgeMat,12);
        }
    }

    _addRectOutlineLines(group, rects, yMm, edgeMat, yOffsetMm = 0, selection = null) {
        if (!rects?.length || !edgeMat) return;
        const T = _THREE;
        const s = this._mm;
        const pts = [];
        const addEdge = (x1, z1, x2, z2) => {
            const y = (yMm + yOffsetMm) * s;
            pts.push(new T.Vector3(x1 * s, y, z1 * s), new T.Vector3(x2 * s, y, z2 * s));
        };
        for (const e of this._rectBoundary(rects).edges) addEdge(e.x1, e.y1, e.x2, e.y2);
        if (!pts.length) return;
        const line = new T.LineSegments(new T.BufferGeometry().setFromPoints(pts), edgeMat);
        if (selection) line.userData.selection = selection;
        group.add(line);
    }

    _addFloorPatternLines(group, rects, fallbackPattern = "plain", floorColor) {
        if (!rects?.length) return;
        const T = _THREE;
        const s = this._mm;
        const y = 0.5 * s;
        const pts = [];
        const clip = (r, x1, z1, x2, z2) => {
            const dx = x2 - x1;
            const dz = z2 - z1;
            let t0 = 0;
            let t1 = 1;
            for (const [p, q] of [
                [-dx, x1 - r.x1],
                [ dx, r.x2 - x1],
                [-dz, z1 - r.y1],
                [ dz, r.y2 - z1],
            ]) {
                if (Math.abs(p) < 1e-9) {
                    if (q < 0) return null;
                    continue;
                }
                const t = q / p;
                if (p < 0) t0 = Math.max(t0, t);
                else t1 = Math.min(t1, t);
                if (t0 > t1) return null;
            }
            return {
                x1: x1 + dx * t0,
                z1: z1 + dz * t0,
                x2: x1 + dx * t1,
                z2: z1 + dz * t1,
            };
        };
        const addLocal = (r, cx, cz, cos, sin, u1, v1, u2, v2) => {
            const segment = clip(
                r,
                cx + u1 * cos - v1 * sin,
                cz + u1 * sin + v1 * cos,
                cx + u2 * cos - v2 * sin,
                cz + u2 * sin + v2 * cos,
            );
            if (!segment) return;
            const a={x:segment.x1,y:segment.z1},b={x:segment.x2,y:segment.z2};
            const pieces=r.points?clipFloorSegment(r.points,a,b):[[a,b]];
            for(const [start,end] of pieces)pts.push(new T.Vector3(start.x*s,y,start.y*s),new T.Vector3(end.x*s,y,end.y*s));
        };

        for (const raw of rects) {
            const pattern = RP3D_FLOOR_PATTERNS.includes(raw.pattern)
                ? raw.pattern
                : fallbackPattern;
            if (pattern === "plain") continue;
            const r = {...this._normRect(raw),points:raw.points};
            const cx = (r.x1 + r.x2) * 0.5;
            const cz = (r.y1 + r.y2) * 0.5;
            const radius = Math.hypot(r.x2 - r.x1, r.y2 - r.y1) * 0.55;
            const angle = T.MathUtils.degToRad(Number.isFinite(raw.direction) ? raw.direction : 0);
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            const add = (u1, v1, u2, v2) => addLocal(r, cx, cz, cos, sin, u1, v1, u2, v2);

            if (pattern === "tile") {
                const step = 500;
                for (let u = Math.ceil(-radius / step) * step; u <= radius; u += step) add(u, -radius, u, radius);
                for (let v = Math.ceil(-radius / step) * step; v <= radius; v += step) add(-radius, v, radius, v);
            } else if (pattern === "parquet") {
                const plankWidth = 160;
                const plankLength = 900;
                let row = 0;
                for (let v = Math.floor(-radius / plankWidth) * plankWidth; v <= radius; v += plankWidth, row++) {
                    add(-radius, v, radius, v);
                    const offset = row % 2 ? plankLength * 0.5 : 0;
                    for (let u = Math.floor((-radius - offset) / plankLength) * plankLength + offset; u <= radius; u += plankLength) {
                        add(u, v, u, v + plankWidth);
                    }
                }
            } else if (pattern === "herringbone") {
                const plankLength = 560;
                const plankWidth = 120;
                const diagonal = plankLength / Math.SQRT2;
                const addPlank = (x1, z1, x2, z2) => {
                    const dx = x2 - x1;
                    const dz = z2 - z1;
                    const length = Math.hypot(dx, dz);
                    if (length < 1e-6) return;
                    const nx = -dz / length * plankWidth * 0.5;
                    const nz = dx / length * plankWidth * 0.5;
                    add(x1 + nx, z1 + nz, x2 + nx, z2 + nz);
                    add(x2 + nx, z2 + nz, x2 - nx, z2 - nz);
                    add(x2 - nx, z2 - nz, x1 - nx, z1 - nz);
                    add(x1 - nx, z1 - nz, x1 + nx, z1 + nz);
                };
                let row = 0;
                for (let v = -radius - diagonal * 2; v <= radius + diagonal * 2; v += diagonal, row++) {
                    const offset = row % 2 ? diagonal : 0;
                    for (let u = -radius - diagonal * 2; u <= radius + diagonal * 2; u += diagonal * 2) {
                        const x = u + offset;
                        addPlank(x, v, x + diagonal, v + diagonal);
                        addPlank(x + diagonal, v + diagonal, x + diagonal * 2, v);
                    }
                }
            } else if (pattern === "chevron") {
                const run = 560;
                const plankWidth = 180;
                const addChevron = (x, z) => {
                    const apexX = x + run;
                    const apexZ = z + run;
                    add(x, z, apexX, apexZ);
                    add(apexX, apexZ, apexX, apexZ + plankWidth);
                    add(apexX, apexZ + plankWidth, x, z + plankWidth);
                    add(x, z + plankWidth, x, z);
                    add(apexX, apexZ, x + run * 2, z);
                    add(x + run * 2, z, x + run * 2, z + plankWidth);
                    add(x + run * 2, z + plankWidth, apexX, apexZ + plankWidth);
                };
                for (let v = -radius - run * 2; v <= radius + run * 2; v += plankWidth) {
                    for (let u = -radius - run * 2; u <= radius + run * 2; u += run * 2) addChevron(u, v);
                }
            } else {
                const plankWidth = 140;
                for (let v = Math.floor(-radius / plankWidth) * plankWidth; v <= radius; v += plankWidth) {
                    add(-radius, v, radius, v);
                }
            }
        }
        if (!pts.length) return;
        // Physical 2 mm joints: perspective naturally reduces their width with distance.
        const vertices=[],halfWidth=.001;
        for(let i=0;i<pts.length;i+=2){
            const a=pts[i],b=pts[i+1],dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
            if(len<1e-8)continue;
            const ox=-dz/len*halfWidth,oz=dx/len*halfWidth;
            const q=[[a.x+ox,a.y,a.z+oz],[a.x-ox,a.y,a.z-oz],[b.x-ox,b.y,b.z-oz],[b.x+ox,b.y,b.z+oz]];
            for(const j of [0,1,2,0,2,3])vertices.push(...q[j]);
        }
        const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geometry.computeVertexNormals();
        const material=new T.MeshBasicMaterial({color:this._floorSeamColor||'#38342f',side:T.DoubleSide,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
        material.userData.roomColor="seams";
        const seams=new T.Mesh(geometry,material);seams.userData.surfaceDetail=true;
        seams.name = "floor-seams";
        group.add(seams);
    }

    _plinthRuns(rects, cuts, thickMm) {
        const src = (rects || []).map(r => this._normRect(r))
            .filter(r => (r.x2 - r.x1) > 1e-6 && (r.y2 - r.y1) > 1e-6);
        if (!src.length) return [];

        const xVals = [...new Set(src.flatMap(r => [r.x1, r.x2]))].sort((a, b) => a - b);
        const yVals = [...new Set(src.flatMap(r => [r.y1, r.y2]))].sort((a, b) => a - b);
        const key = (xi, yi) => `${xi},${yi}`;
        const filled = new Set();
        for (let xi = 0; xi < xVals.length - 1; xi++) {
            for (let yi = 0; yi < yVals.length - 1; yi++) {
                const cx = (xVals[xi] + xVals[xi + 1]) * 0.5;
                const cy = (yVals[yi] + yVals[yi + 1]) * 0.5;
                if (src.some(r => cx >= r.x1 && cx <= r.x2 && cy >= r.y1 && cy <= r.y2))
                    filled.add(key(xi, yi));
            }
        }

        // Directed wall faces.  _rectBoundary cannot be reused here: it merges
        // collinear edges and drops which side the wall is on, and the plinth
        // has to sit on the room side.  `side` is +1 when the room lies towards
        // the greater coordinate across the face.
        const faces = [];
        for (const k of filled) {
            const [xi, yi] = k.split(",").map(Number);
            const x1 = xVals[xi], x2 = xVals[xi + 1];
            const y1 = yVals[yi], y2 = yVals[yi + 1];
            if (!filled.has(key(xi, yi - 1))) faces.push({ axis: "h", fixed: y1, a: x1, b: x2, side: -1 });
            if (!filled.has(key(xi, yi + 1))) faces.push({ axis: "h", fixed: y2, a: x1, b: x2, side:  1 });
            if (!filled.has(key(xi - 1, yi))) faces.push({ axis: "v", fixed: x1, a: y1, b: y2, side: -1 });
            if (!filled.has(key(xi + 1, yi))) faces.push({ axis: "v", fixed: x2, a: y1, b: y2, side:  1 });
        }

        const groups = new Map();
        for (const f of faces) {
            const gk = `${f.axis}|${f.fixed.toFixed(4)}|${f.side}`;
            if (!groups.has(gk)) groups.set(gk, []);
            groups.get(gk).push(f);
        }
        const runs = [];
        for (const segs of groups.values()) {
            segs.sort((p, q) => p.a - q.a);
            let cur = { ...segs[0] };
            for (let i = 1; i < segs.length; i++) {
                if (segs[i].a <= cur.b + 1e-6) cur.b = Math.max(cur.b, segs[i].b);
                else { runs.push(cur); cur = { ...segs[i] }; }
            }
            runs.push(cur);
        }

        // Doorways and pass-through openings break the run.  The cut rects come
        // from _openingCutForWall, which already stretches them across the full
        // wall thickness, so a face always falls inside the cut it belongs to
        // even when the door was drawn thinner than the wall.
        const tol = 1e-3;
        const out = [];
        for (const run of runs) {
            let spans = [{ a: run.a, b: run.b, cornerA: true, cornerB: true }];
            for (const rawCut of (cuts || [])) {
                const c = this._normRect(rawCut);
                const across = run.axis === "h" ? [c.y1, c.y2] : [c.x1, c.x2];
                if (run.fixed < across[0] - tol || run.fixed > across[1] + tol) continue;
                const along = run.axis === "h" ? [c.x1, c.x2] : [c.y1, c.y2];
                const next = [];
                for (const sp of spans) {
                    if (along[1] <= sp.a + tol || along[0] >= sp.b - tol) { next.push(sp); continue; }
                    if (along[0] > sp.a + tol) next.push({ a: sp.a, b: along[0], cornerA: sp.cornerA, cornerB: false });
                    if (along[1] < sp.b - tol) next.push({ a: along[1], b: sp.b, cornerA: false, cornerB: sp.cornerB });
                }
                spans = next;
            }
            for (const sp of spans) {
                if (sp.b - sp.a <= thickMm) continue;
                // Mitre: stretch into the corner so neighbouring runs meet, but
                // never past a door reveal.
                out.push({
                    axis: run.axis, fixed: run.fixed, side: run.side,
                    a: sp.a - (sp.cornerA ? thickMm : 0),
                    b: sp.b + (sp.cornerB ? thickMm : 0),
                });
            }
        }
        return out;
    }

    _roomSideOfFace(c, horiz, floorRects, wallRects) {
        const probe = 200;  // mm past the face, well clear of any wall
        const along = horiz ? (c.x1 + c.x2) * 0.5 : (c.y1 + c.y2) * 0.5;
        const t1 = horiz ? c.y1 : c.x1, t2 = horiz ? c.y2 : c.x2;
        const at = (t) => horiz ? [along, t] : [t, along];
        const inside = (p, list) => (list || []).some(raw => {
            if(raw.points)return floorContains(raw,{x:p[0],y:p[1]});
            const r = this._normRect(raw);
            return p[0] >= r.x1 && p[0] <= r.x2 && p[1] >= r.y1 && p[1] <= r.y2;
        });
        const plus = at(t2 + probe), minus = at(t1 - probe);
        // The room is where the floor is; for an exterior wall that is the only
        // thing that tells the two sides apart.
        const fp = inside(plus, floorRects), fm = inside(minus, floorRects);
        if (fp !== fm) return fp ? 1 : -1;
        const wp = inside(plus, wallRects), wm = inside(minus, wallRects);
        if (wp !== wm) return wp ? -1 : 1;
        return 0;
    }

    _cornerWindowLayout(windows, walls) {
        const runs=windows.flatMap((w,index)=>this._openingCutsForWalls(w,walls).map(rect=>{
            const horizontal=this._rectLongAxis(w)==="x";
            return {index,rect,horizontal,a:horizontal?rect.x1:rect.y1,b:horizontal?rect.x2:rect.y2,
                mid:horizontal?(rect.y1+rect.y2)/2:(rect.x1+rect.x2)/2};
        }));
        const joints=[],indices=new Set();
        for(let i=0;i<runs.length;i++)for(let k=i+1;k<runs.length;k++){
            const a=runs[i],b=runs[k];
            if(a.index===b.index||a.horizontal===b.horizontal||!this._windowsCanGroup(windows[a.index],windows[b.index]))continue;
            const h=a.horizontal?a:b,v=a.horizontal?b:a,x=v.mid,y=h.mid;
            const hEnd=Math.abs(x-h.a)<Math.abs(x-h.b)?"start":"end";
            const vEnd=Math.abs(y-v.a)<Math.abs(y-v.b)?"start":"end";
            // Only ends can form an L joint; crossing windows are not a corner.
            if(Math.abs(x-(hEnd==="start"?h.a:h.b))>(v.rect.x2-v.rect.x1)+1e-4 ||
               Math.abs(y-(vEnd==="start"?v.a:v.b))>(h.rect.y2-h.rect.y1)+1e-4)continue;
            if(h[hEnd]||v[vEnd])continue;
            const joint={x,y,index:Math.min(a.index,b.index),cut:{x1:v.rect.x1,x2:v.rect.x2,y1:h.rect.y1,y2:h.rect.y2}};
            // The corner must actually belong to the wall union.
            if(!walls.some(w=>this._intersectRect(w,joint.cut)))continue;
            h[hEnd]=joint;v[vEnd]=joint;joints.push(joint);indices.add(a.index);indices.add(b.index);
        }
        const cuts=this._removeDuplicateRects([...runs.map(r=>r.rect),...joints.map(j=>j.cut)]);
        return {runs,joints,indices,cuts};
    }

    _addCornerWindowTrim(group, layout, walls, floors, mat) {
        if(!layout.joints.length)return;
        const low=Math.max(0,Math.min(this._windowLow??900,this._wallH));
        const high=Math.max(low,Math.min(this._windowHigh??2500,this._wallH));
        if(high-low<1)return;
        const FW=60,FD=60,sills=[];
        const put=(rect,y1,y2,index,name)=>{
            const start=group.children.length;
            this._addBox(group,rect,y1*this._mm,(y2-y1)*this._mm,mat,null,{type:"window",index});
            for(const mesh of group.children.slice(start))mesh.name=name;
        };
        for(const run of layout.runs.filter(r=>layout.indices.has(r.index))){
            const {rect:r,horizontal:h,index,mid}=run;
            const a=run.start?(h?run.start.x:run.start.y):run.a,b=run.end?(h?run.end.x:run.end.y):run.b;
            const rect=(a1,a2,c1,c2)=>h?{x1:a1,x2:a2,y1:c1,y2:c2}:{x1:c1,x2:c2,y1:a1,y2:a2};
            // Rails butt against one shared corner post: no doubled jambs or overlapping rails.
            const ra=a+(run.start?FW/2:0),rb=b-(run.end?FW/2:0),f1=mid-FD/2,f2=mid+FD/2;
            put(rect(ra,rb,f1,f2),low,Math.min(low+FW,high),index,"window-corner-rail");
            put(rect(ra,rb,f1,f2),Math.max(low,high-FW),high,index,"window-corner-rail");
            if(!run.start)put(rect(a,a+FW,f1,f2),low+FW,high-FW,index,"window-jamb");
            if(!run.end)put(rect(b-FW,b,f1,f2),low+FW,high-FW,index,"window-jamb");
            const room=this._roomSideOfFace(r,h,floors,walls),t1=h?r.y1:r.x1,t2=h?r.y2:r.x2;
            if(room)sills.push(rect(a-(run.start?FD/2:50),b+(run.end?FD/2:50),room>0?f2-1:t1-50,room>0?t2+50:f1+1));
        }
        for(const j of layout.joints)put({x1:j.x-FW/2,x2:j.x+FW/2,y1:j.y-FD/2,y2:j.y+FD/2},low,high,j.index,"window-corner-post");
        // A planar union makes the sill continuous, including the inside L corner.
        for(const r of this._unionWallRects(sills)){
            const owner=layout.runs.find(run=>layout.indices.has(run.index)&&this._intersectRect(r,run.rect));
            put(r,low,low+30,owner?.index??layout.joints[0].index,"window-corner-sill");
        }
    }

    _addWindowTrim(group, windows, wallRects, floorRects, mat, edgeMat) {
        const T = _THREE;
        const s = this._mm;
        const low = Math.max(0, Math.min(this._windowLow ?? 900, this._wallH));
        const high = Math.max(low, Math.min(this._windowHigh ?? 2500, this._wallH));
        if (high - low < 1) return;

        const FW = 60;        // mm, frame face width - the rail the model needs
        const FD = 60;        // mm, frame depth, centred in the reveal
        const SILL_T = 30;    // mm, sill thickness
        const SILL_OUT = 50;  // mm, sill projection into the room
        const SILL_SIDE = 50; // mm, sill overhang past the reveal on each side
        const bite = 1;       // mm buried, so no two faces are ever co-planar

        const box = (x1, x2, y1, y2, z1, z2, selection) => {
            const w = (x2 - x1) * s, h = (y2 - y1) * s, d = (z2 - z1) * s;
            if (w <= 0 || h <= 0 || d <= 0) return;
            const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
            m.position.set((x1 + x2) * 0.5 * s, (y1 + y2) * 0.5 * s, (z1 + z2) * 0.5 * s);
            if(selection)m.userData.selection=selection;
            group.add(m);
        };

        for (const win of windows || []) {
            const frameLow=win.windowGroup?0:low;
            for (const raw of this._openingCutsForWalls(win, wallRects)) {
                const c = this._normRect(raw);
                const horiz = (c.x2 - c.x1) >= (c.y2 - c.y1);   // wall runs along x
                const a = horiz ? c.x1 : c.y1;                  // opening, along the wall
                const b = horiz ? c.x2 : c.y2;
                const t1 = horiz ? c.y1 : c.x1;                 // across, the wall thickness
                const t2 = horiz ? c.y2 : c.x2;
                if (b - a <= 2 * FW + 1) continue;

                // along-range, height-range, across-range -> a box in plan space
                const put = (a1, a2, y1, y2, c1, c2) =>
                    horiz ? box(a1, a2, y1, y2, c1, c2,win.openingSelection) : box(c1, c2, y1, y2, a1, a2,win.openingSelection);

                const mid = (t1 + t2) * 0.5;
                const f1 = mid - FD * 0.5, f2 = mid + FD * 0.5;
                if(win.windowGroup)put(a,b,this._doorH,Math.min(this._doorH+FW,high),f1,f2); // transom above the passage
                else put(a, b, low, low + FW, f1, f2);                 // bottom rail
                put(a, b, high - FW, high, f1, f2);                     // top rail
                put(a, a + FW, win.windowGroup?frameLow:low+FW, high - FW, f1, f2); // jamb
                put(b - FW, b, win.windowGroup?frameLow:low+FW, high - FW, f1, f2); // jamb

                // The sill is a board lying ON the bottom of the opening, running
                // from behind the frame out past the wall face.  Hanging it below
                // the opening instead buries it in the wall and leaves only a
                // thin ledge with two floating horns, and it leaves the reveal
                // floor bare.
                const room = this._roomSideOfFace(c, horiz, floorRects, wallRects);
                if (room && !win.windowGroup) {
                    const n = room > 0 ? f2 - bite : t1 - SILL_OUT;
                    const f = room > 0 ? t2 + SILL_OUT : f1 + bite;
                    put(a - SILL_SIDE, b + SILL_SIDE, low, low + SILL_T, n, f);
                }
            }
        }
    }

    _addPlinth(group, rects, cuts, mat, edgeMat) {
        const T = _THREE;
        const s = this._mm;
        const H = 100;      // mm, standard skirting height
        const TH = 10;      // mm, standard skirting thickness
        const bite = 1;     // mm buried in wall and floor, so faces never co-plane
        const runs = this._plinthRuns(rects, cuts, TH);
        if (!runs.length) return;

        const lit = this._modeSettings().material !== "basic";
        const pts = [];
        for (const run of runs) {
            const near = run.side > 0 ? run.fixed - bite : run.fixed - TH;
            const far  = run.side > 0 ? run.fixed + TH   : run.fixed + bite;
            const box = run.axis === "h"
                ? { x1: run.a, x2: run.b, y1: near, y2: far }
                : { x1: near, x2: far, y1: run.a, y2: run.b };
            const w = (box.x2 - box.x1) * s;
            const d = (box.y2 - box.y1) * s;
            if (w <= 0 || d <= 0) continue;

            const mesh = new T.Mesh(new T.BoxGeometry(w, (H + bite) * s, d), mat);
            mesh.position.set((box.x1 + box.x2) * 0.5 * s,
                              (H - bite) * 0.5 * s,
                              (box.y1 + box.y2) * 0.5 * s);
            mesh.castShadow = lit;
            mesh.receiveShadow = lit;
            group.add(mesh);

            // The top edge is the whole point of the exercise - draw it.
            const y = H * s;
            const ex = run.side > 0 ? far : near;
            if (run.axis === "h") {
                pts.push(new T.Vector3(run.a * s, y, ex * s), new T.Vector3(run.b * s, y, ex * s));
            } else {
                pts.push(new T.Vector3(ex * s, y, run.a * s), new T.Vector3(ex * s, y, run.b * s));
            }
        }
        if (pts.length && edgeMat) {
            group.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(pts), edgeMat));
        }
    }

    _addRectVerticalLines(group, rects, y1Mm, y2Mm, edgeMat, clipRegions = null, selection = null) {
        if (!rects?.length || !edgeMat || y2Mm <= y1Mm) return;
        const T = _THREE;
        const s = this._mm;
        const pts = [];
        const clipPolys = Array.isArray(clipRegions) ? clipRegions : (clipRegions?.polys || []);
        const clipRects = Array.isArray(clipRegions?.rects) ? clipRegions.rects : [];
        const corners = this._rectBoundary(rects).corners;
        for (const { x, y: z } of corners) {
            const segments = this._verticalSegmentsAfterOpeningCuts(x, z, y1Mm, y2Mm, clipPolys, clipRects);
            for (const seg of segments) {
                pts.push(
                    new T.Vector3(x * s, seg.y1 * s, z * s),
                    new T.Vector3(x * s, seg.y2 * s, z * s),
                );
            }
        }
        if (!pts.length) return;
        const line = new T.LineSegments(new T.BufferGeometry().setFromPoints(pts), edgeMat);
        if (selection) line.userData.selection = selection;
        group.add(line);
    }

    _verticalSegmentsAfterOpeningCuts(x, z, y1Mm, y2Mm, clipPolys = [], clipRects = []) {
        let segments = [{ y1: y1Mm, y2: y2Mm }];
        if (!clipPolys?.length && !clipRects?.length) return segments;

        const wallH = Math.max(0, this._wallH);
        const low = Math.max(y1Mm, Math.max(0, Math.min(this._windowLow ?? 900, wallH)));
        const high = Math.min(y2Mm, Math.max(low, Math.min(this._windowHigh ?? 2500, wallH)));
        if (high <= low) return segments;

        const insideCut = clipPolys.some(poly => this._pointInPolyOrNear({ x, y: z }, poly, 8)) ||
            clipRects.some(rect => {
                const r = this._normRect(rect);
                return x >= r.x1 - 8 && x <= r.x2 + 8 && z >= r.y1 - 8 && z <= r.y2 + 8;
            });
        if (!insideCut) return segments;

        const next = [];
        for (const seg of segments) {
            if (high <= seg.y1 || low >= seg.y2) {
                next.push(seg);
                continue;
            }
            if (low > seg.y1) next.push({ y1: seg.y1, y2: low });
            if (high < seg.y2) next.push({ y1: high, y2: seg.y2 });
        }
        return next.filter(seg => seg.y2 - seg.y1 > 1e-6);
    }

    _addOpeningUnionEdges(group, rects, y1Mm, y2Mm, edgeMat, selection = null, includeVerticals = true) {
        if (!rects?.length || !edgeMat || y2Mm <= y1Mm) return;
        this._addRectOutlineLines(group, rects, y1Mm, edgeMat, 0, selection);
        this._addRectOutlineLines(group, rects, y2Mm, edgeMat, 0, selection);
        if (includeVerticals) this._addRectVerticalLines(group, rects, y1Mm, y2Mm, edgeMat, [], selection);
    }

    _addCornerCutEdges(group, poly, edgeMat, index = 0) {
        if (!Array.isArray(poly) || poly.length < 3 || !edgeMat) return;
        const T = _THREE;
        const s = this._mm;
        const y1 = Math.max(0, Math.min(this._windowLow ?? 900, this._wallH));
        const y2 = Math.max(y1, Math.min(this._windowHigh ?? 2500, this._wallH));
        if (y2 <= y1) return;
        const pts = [];
        for (let i = 0; i < poly.length; i++) {
            const a = poly[i];
            const b = poly[(i + 1) % poly.length];
            pts.push(
                new T.Vector3(a.x * s, y1 * s, a.y * s), new T.Vector3(b.x * s, y1 * s, b.y * s),
                new T.Vector3(a.x * s, y2 * s, a.y * s), new T.Vector3(b.x * s, y2 * s, b.y * s),
                new T.Vector3(a.x * s, y1 * s, a.y * s), new T.Vector3(a.x * s, y2 * s, a.y * s),
            );
        }
        const line = new T.LineSegments(new T.BufferGeometry().setFromPoints(pts), edgeMat);
        line.userData.selection = { type: "cornerCut", index };
        group.add(line);
    }

    _rectBoundary(rects) {
        const src = (rects || []).map(r => this._normRect(r))
            .filter(r => (r.x2 - r.x1) > 1e-6 && (r.y2 - r.y1) > 1e-6);
        if (!src.length) return { edges: [], corners: [] };

        const xs = new Set();
        const ys = new Set();
        for (const r of src) {
            xs.add(r.x1); xs.add(r.x2);
            ys.add(r.y1); ys.add(r.y2);
        }
        const xVals = [...xs].sort((a, b) => a - b);
        const yVals = [...ys].sort((a, b) => a - b);
        const filled = new Set();
        const key = (xi, yi) => `${xi},${yi}`;

        for (let xi = 0; xi < xVals.length - 1; xi++) {
            for (let yi = 0; yi < yVals.length - 1; yi++) {
                const x1 = xVals[xi], x2 = xVals[xi + 1];
                const y1 = yVals[yi], y2 = yVals[yi + 1];
                if ((x2 - x1) <= 1e-6 || (y2 - y1) <= 1e-6) continue;
                const cx = (x1 + x2) * 0.5;
                const cy = (y1 + y2) * 0.5;
                if (src.some(r => cx >= r.x1 && cx <= r.x2 && cy >= r.y1 && cy <= r.y2)) {
                    filled.add(key(xi, yi));
                }
            }
        }

        const raw = [];
        const add = (x1, y1, x2, y2) => raw.push({ x1, y1, x2, y2 });
        for (const rawKey of filled) {
            const [xi, yi] = rawKey.split(",").map(Number);
            const x1 = xVals[xi], x2 = xVals[xi + 1];
            const y1 = yVals[yi], y2 = yVals[yi + 1];
            if (!filled.has(key(xi, yi - 1))) add(x1, y1, x2, y1);
            if (!filled.has(key(xi + 1, yi))) add(x2, y1, x2, y2);
            if (!filled.has(key(xi, yi + 1))) add(x2, y2, x1, y2);
            if (!filled.has(key(xi - 1, yi))) add(x1, y2, x1, y1);
        }

        const cornerMap = new Map();
        const addCornerAxis = (x, y, axis) => {
            const k = `${x.toFixed(4)},${y.toFixed(4)}`;
            if (!cornerMap.has(k)) cornerMap.set(k, { x, y, axes: new Set() });
            cornerMap.get(k).axes.add(axis);
        };
        for (const e of raw) {
            const axis = Math.abs(e.x2 - e.x1) >= Math.abs(e.y2 - e.y1) ? "h" : "v";
            addCornerAxis(e.x1, e.y1, axis);
            addCornerAxis(e.x2, e.y2, axis);
        }
        const corners = [...cornerMap.values()]
            .filter(p => p.axes.has("h") && p.axes.has("v"))
            .map(({ x, y }) => ({ x, y }));

        const edges = this._mergeBoundaryEdges(raw);
        return { edges, corners };
    }

    _mergeBoundaryEdges(edges) {
        const mergeGroups = (items, fixedKey, aKey, bKey, makeEdge) => {
            const groups = new Map();
            for (const e of items) {
                const fixed = e[fixedKey].toFixed(4);
                const a = Math.min(e[aKey], e[bKey]);
                const b = Math.max(e[aKey], e[bKey]);
                if (!groups.has(fixed)) groups.set(fixed, []);
                groups.get(fixed).push([a, b, e[fixedKey]]);
            }
            const out = [];
            for (const segs of groups.values()) {
                segs.sort((a, b) => a[0] - b[0]);
                let [a0, b0, fixed] = segs[0];
                for (let i = 1; i < segs.length; i++) {
                    const [a, b] = segs[i];
                    if (Math.abs(a - b0) < 1e-6 || a <= b0) b0 = Math.max(b0, b);
                    else {
                        out.push(makeEdge(fixed, a0, b0));
                        a0 = a; b0 = b;
                    }
                }
                out.push(makeEdge(fixed, a0, b0));
            }
            return out;
        };
        const horizontal = edges.filter(e => Math.abs(e.y1 - e.y2) < 1e-6);
        const vertical = edges.filter(e => Math.abs(e.x1 - e.x2) < 1e-6);
        return [
            ...mergeGroups(horizontal, "y1", "x1", "x2", (y, x1, x2) => ({ x1, y1: y, x2, y2: y })),
            ...mergeGroups(vertical, "x1", "y1", "y2", (x, y1, y2) => ({ x1: x, y1, x2: x, y2 })),
        ];
    }

    _addWallUnionWithOpenings(group, rects, doors, windows, angleWindows, cornerCuts, wallMat, edgeMat, windowCutRects = null) {
        const T = _THREE;
        const s = this._mm;
        const wallH = Math.max(0, this._wallH);
        if (!rects?.length || wallH <= 0) return;

        const doorH = Math.max(0, Math.min(this._doorH, wallH));
        const winLow = Math.max(0, Math.min(this._windowLow ?? 900, wallH));
        const winHigh = Math.max(winLow, Math.min(this._windowHigh ?? 2500, wallH));
        const normRects = rects.map(r => this._normRect(r));

        const doorCuts = [];
        for (const d of doors || []) {
            for (const rect of this._openingCutsForWalls(d, normRects)) doorCuts.push({ rect, y1: 0, y2: d.openingTop ?? doorH });
        }
        const windowCuts = (windowCutRects ?? (windows||[]).flatMap(w=>this._openingCutsForWalls(w,normRects)))
            .map(rect=>({rect,y1:winLow,y2:winHigh}));
        const regularCuts = [...doorCuts, ...windowCuts];

        const angleCuts = [];
        const cornerCutCuts = (cornerCuts || []).map(poly => ({
            poly,
            bounds: this._polyBounds(poly),
            y1: winLow,
            y2: winHigh,
        })).filter(c => Number.isFinite(c.bounds.x1) && Number.isFinite(c.bounds.y1));

        const xs = new Set();
        const zs = new Set();
        const levels = new Set([0, wallH]);
        const addRectLines = (r) => {
            xs.add(r.x1); xs.add(r.x2);
            zs.add(r.y1); zs.add(r.y2);
        };
        for (const r of normRects) addRectLines(r);
        for (const c of regularCuts) {
            addRectLines(c.rect);
            levels.add(c.y1); levels.add(c.y2);
        }
        for (const c of angleCuts) {
            addRectLines(c.bounds);
            levels.add(c.y1); levels.add(c.y2);
            for (const p of c.poly) {
                xs.add(p.x);
                zs.add(p.y);
            }
        }
        for (const c of cornerCutCuts) {
            addRectLines(c.bounds);
            levels.add(c.y1); levels.add(c.y2);
            for (const p of c.poly) {
                xs.add(p.x);
                zs.add(p.y);
            }
        }

        const xVals = [...xs].sort((a, b) => a - b);
        const zVals = [...zs].sort((a, b) => a - b);
        const yVals = [...levels].filter(v => v >= 0 && v <= wallH).sort((a, b) => a - b);
        if (xVals.length < 2 || zVals.length < 2 || yVals.length < 2) return;

        const solid = new Set();
        const hasPoint = (r, x, z) => x >= r.x1 && x <= r.x2 && z >= r.y1 && z <= r.y2;
        const key = (xi, zi, yi) => `${xi},${zi},${yi}`;

        for (let yi = 0; yi < yVals.length - 1; yi++) {
            for (let xi = 0; xi < xVals.length - 1; xi++) {
                for (let zi = 0; zi < zVals.length - 1; zi++) {
                    const cell = { x1: xVals[xi], y1: zVals[zi], x2: xVals[xi + 1], y2: zVals[zi + 1] };
                    if ((cell.x2 - cell.x1) <= 1e-6 || (cell.y2 - cell.y1) <= 1e-6) continue;
                    const cx = (cell.x1 + cell.x2) * 0.5;
                    const cz = (cell.y1 + cell.y2) * 0.5;
                    if (!normRects.some(r => hasPoint(r, cx, cz))) continue;

                    let cut = false;
                    for (const c of regularCuts) {
                        if (c.y1 < yVals[yi + 1] && c.y2 > yVals[yi] && hasPoint(c.rect, cx, cz)) {
                            cut = true;
                            break;
                        }
                    }
                    if (!cut) {
                        for (const c of angleCuts) {
                            if (c.y1 < yVals[yi + 1] && c.y2 > yVals[yi] && this._pointInPoly({ x: cx, y: cz }, c.poly)) {
                                cut = true;
                                break;
                            }
                        }
                    }
                    if (!cut) {
                        for (const c of cornerCutCuts) {
                            if (c.y1 < yVals[yi + 1] && c.y2 > yVals[yi] && this._pointInPoly({ x: cx, y: cz }, c.poly)) {
                                cut = true;
                                break;
                            }
                        }
                    }
                    if (!cut) solid.add(key(xi, zi, yi));
                }
            }
        }

        const positions = [];
        const indices = [];
        const addVertex = (x, y, z) => {
            positions.push(x * s, y * s, z * s);
            return positions.length / 3 - 1;
        };
        const addQuad = (a, b, c, d) => {
            const base = positions.length / 3;
            addVertex(...a); addVertex(...b); addVertex(...c); addVertex(...d);
            indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
        };

        for (const raw of solid) {
            const [xi, zi, yi] = raw.split(",").map(Number);
            const x1 = xVals[xi], x2 = xVals[xi + 1];
            const z1 = zVals[zi], z2 = zVals[zi + 1];
            const y1 = yVals[yi], y2 = yVals[yi + 1];

            if (!solid.has(key(xi - 1, zi, yi))) addQuad([x1, y1, z2], [x1, y2, z2], [x1, y2, z1], [x1, y1, z1]);
            if (!solid.has(key(xi + 1, zi, yi))) addQuad([x2, y1, z1], [x2, y2, z1], [x2, y2, z2], [x2, y1, z2]);
            if (!solid.has(key(xi, zi - 1, yi))) addQuad([x1, y1, z1], [x1, y2, z1], [x2, y2, z1], [x2, y1, z1]);
            if (!solid.has(key(xi, zi + 1, yi))) addQuad([x2, y1, z2], [x2, y2, z2], [x1, y2, z2], [x1, y1, z2]);
            if (!solid.has(key(xi, zi, yi - 1))) addQuad([x1, y1, z1], [x2, y1, z1], [x2, y1, z2], [x1, y1, z2]);
            if (!solid.has(key(xi, zi, yi + 1))) addQuad([x1, y2, z2], [x2, y2, z2], [x2, y2, z1], [x1, y2, z1]);
        }

        if (!positions.length) return;
        const geo = new T.BufferGeometry();
        geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();

        const mesh = new T.Mesh(geo, wallMat);
        const lit = this._modeSettings().material !== "basic";
        mesh.castShadow = lit;
        mesh.receiveShadow = lit;
        mesh.userData.selection = { type: "wall", index: 0 };
        group.add(mesh);
        if (edgeMat) group.add(new T.LineSegments(new T.EdgesGeometry(geo), edgeMat));
        if (edgeMat) {
            for (const c of doorCuts) this._addBoxEdges(group, c.rect, c.y1 * s, (c.y2 - c.y1) * s, edgeMat);
            for (const c of angleCuts) this._addBoxEdges(group, c.bounds, c.y1 * s, (c.y2 - c.y1) * s, edgeMat);
        }
    }

    _openingCutForWall(wall, opening, tolerance = 20) {
        const w = this._normRect(wall);
        const o = this._normRect(opening);
        const wallAxis = this._rectLongAxis(w);
        const openingAxis = this._rectLongAxis(o);
        if (wallAxis && openingAxis && wallAxis !== openingAxis) return null;

        const wallW = w.x2 - w.x1, wallH = w.y2 - w.y1;
        const ix1 = Math.max(w.x1, o.x1), ix2 = Math.min(w.x2, o.x2);
        const iy1 = Math.max(w.y1, o.y1), iy2 = Math.min(w.y2, o.y2);

        if (wallAxis === "x") {
            const crossesThickness = o.y2 >= w.y1 - tolerance && o.y1 <= w.y2 + tolerance;
            if (!crossesThickness || ix2 <= ix1) return null;
            return { x1: ix1, y1: w.y1, x2: ix2, y2: w.y2 };
        }

        if (wallAxis === "y") {
            const crossesThickness = o.x2 >= w.x1 - tolerance && o.x1 <= w.x2 + tolerance;
            if (!crossesThickness || iy2 <= iy1) return null;
            return { x1: w.x1, y1: iy1, x2: w.x2, y2: iy2 };
        }

        const i = this._intersectRect(w, o);
        return i ? this._normRect(i) : null;
    }

    _openingCutsForWalls(opening, walls = this._activeWallRects()) {
        return this._removeDuplicateRects((walls || [])
            .map(wall => this._openingCutForWall(wall, opening))
            .filter(Boolean));
    }

    _openingAppliesToWall(wall, opening) {
        return !!this._openingCutForWall(wall, opening);
    }

    _subtractOneRect(base, cut) {
        base = this._normRect(base);
        const i = this._intersectRect(base, cut);
        if (!i) return [base];
        const out = [];
        if (i.x1 > base.x1) out.push({ x1: base.x1, y1: base.y1, x2: i.x1, y2: base.y2 });
        if (i.x2 < base.x2) out.push({ x1: i.x2, y1: base.y1, x2: base.x2, y2: base.y2 });
        if (i.y1 > base.y1) out.push({ x1: i.x1, y1: base.y1, x2: i.x2, y2: i.y1 });
        if (i.y2 < base.y2) out.push({ x1: i.x1, y1: i.y2, x2: i.x2, y2: base.y2 });
        return out.filter(r => (r.x2 - r.x1) > 1e-6 && (r.y2 - r.y1) > 1e-6);
    }

    _pointInPoly(p, poly) {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const a = poly[i], b = poly[j];
            const crosses = ((a.y > p.y) !== (b.y > p.y)) &&
                (p.x < (b.x - a.x) * (p.y - a.y) / ((b.y - a.y) || 1e-9) + a.x);
            if (crosses) inside = !inside;
        }
        return inside;
    }

    _pointInPolyOrNear(p, poly, tolerance = 1) {
        if (!Array.isArray(poly) || poly.length < 3) return false;
        if (this._pointInPoly(p, poly)) return true;
        const tol2 = tolerance * tolerance;
        for (let i = 0; i < poly.length; i++) {
            const a = poly[i];
            const b = poly[(i + 1) % poly.length];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const len2 = dx * dx + dy * dy;
            if (len2 <= 1e-9) continue;
            const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
            const px = a.x + dx * t;
            const py = a.y + dy * t;
            const ddx = p.x - px;
            const ddy = p.y - py;
            if (ddx * ddx + ddy * ddy <= tol2) return true;
        }
        return false;
    }

    _polyBounds(poly) {
        return {
            x1: Math.min(...poly.map(p => p.x)),
            y1: Math.min(...poly.map(p => p.y)),
            x2: Math.max(...poly.map(p => p.x)),
            y2: Math.max(...poly.map(p => p.y)),
        };
    }

    _polyToWallCells(wall, poly) {
        const wb = this._normRect(wall);
        const pb = this._polyBounds(poly);
        if (!this._intersectRect(wb, pb)) return [];

        const xs = new Set([wb.x1, wb.x2]);
        const ys = new Set([wb.y1, wb.y2]);
        for (const p of poly) {
            if (p.x > wb.x1 && p.x < wb.x2) xs.add(p.x);
            if (p.y > wb.y1 && p.y < wb.y2) ys.add(p.y);
        }
        for (const x of [pb.x1, pb.x2]) if (x > wb.x1 && x < wb.x2) xs.add(x);
        for (const y of [pb.y1, pb.y2]) if (y > wb.y1 && y < wb.y2) ys.add(y);

        const xVals = [...xs].sort((a, b) => a - b);
        const yVals = [...ys].sort((a, b) => a - b);
        const cells = [];
        for (let xi = 0; xi < xVals.length - 1; xi++) {
            for (let yi = 0; yi < yVals.length - 1; yi++) {
                const cell = { x1: xVals[xi], y1: yVals[yi], x2: xVals[xi + 1], y2: yVals[yi + 1] };
                const cx = (cell.x1 + cell.x2) * 0.5;
                const cy = (cell.y1 + cell.y2) * 0.5;
                if ((cell.x2 - cell.x1) > 1e-6 && (cell.y2 - cell.y1) > 1e-6 && this._pointInPoly({ x: cx, y: cy }, poly)) {
                    cells.push(cell);
                }
            }
        }
        return cells;
    }

    _angleWindowCutsForWall(wall, poly) {
        const cuts = this._polyToWallCells(wall, poly);
        if (!cuts.length) return cuts;

        const wallNorm = this._normRect(wall);
        const wallAxis = this._rectLongAxis(wallNorm);
        const polyBounds = this._polyBounds(poly);
        for (const otherRaw of this._activeWallRects()) {
            const other = this._normRect(otherRaw);
            if (other.x1 === wallNorm.x1 && other.y1 === wallNorm.y1 && other.x2 === wallNorm.x2 && other.y2 === wallNorm.y2) continue;
            if (wallAxis && this._rectLongAxis(other) === wallAxis) continue;

            const overlap = this._intersectRect(wallNorm, other);
            if (!overlap || !this._intersectRect(overlap, polyBounds)) continue;
            const otherCells = this._polyToWallCells(other, poly);
            if (!otherCells.length) continue;
            cuts.push(overlap);
        }

        return this._removeDuplicateRects(cuts);
    }

    _removeDuplicateRects(rects) {
        const out = [];
        const seen = new Set();
        for (const raw of rects) {
            const r = this._normRect(raw);
            const key = `${r.x1.toFixed(4)},${r.y1.toFixed(4)},${r.x2.toFixed(4)},${r.y2.toFixed(4)}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(r);
        }
        return out;
    }

    _addWallWithOpenings(group, wall, doors, windows, angleWindows, wallMat, edgeMat, windowCutRects = null) {
        const s = this._mm;
        const wallH = Math.max(0, this._wallH);
        const doorH = Math.max(0, Math.min(this._doorH, wallH));
        const winLow = Math.max(0, Math.min(this._windowLow ?? 900, wallH));
        const winHigh = Math.max(winLow, Math.min(this._windowHigh ?? 2500, wallH));
        const cuts = [];

        for (const d of doors || []) if (this._openingAppliesToWall(wall, d)) cuts.push({ rect: d, y1: 0, y2: d.openingTop ?? doorH });
        if(windowCutRects)for(const rect of windowCutRects){if(this._intersectRect(wall,rect))cuts.push({rect,y1:winLow,y2:winHigh});}
        else for (const w of windows || []) if (this._openingAppliesToWall(wall, w)) cuts.push({ rect: w, y1: winLow, y2: winHigh });
        for (const poly of angleWindows || []) {
            for (const rect of this._angleWindowCutsForWall(wall, poly)) cuts.push({ rect, y1: winLow, y2: winHigh });
        }
        if (!cuts.length) {
            this._addWallBox(group, wall, 0, wallH * s, wallMat, edgeMat);
            return;
        }

        const bounds = new Set([0, wallH]);
        for (const c of cuts) {
            bounds.add(c.y1);
            bounds.add(c.y2);
        }
        const levels = [...bounds].filter(v => v >= 0 && v <= wallH).sort((a, b) => a - b);

        for (let i = 0; i < levels.length - 1; i++) {
            const y1 = levels[i], y2 = levels[i + 1];
            if (y2 <= y1) continue;
            const activeCuts = cuts.filter(c => c.y1 < y2 && c.y2 > y1).map(c => c.rect);
            let pieces = [this._normRect(wall)];
            for (const cut of activeCuts) {
                const next = [];
                for (const p of pieces) next.push(...this._subtractOneRect(p, cut));
                pieces = next;
            }
            for (const p of pieces) this._addWallBox(group, p, y1 * s, (y2 - y1) * s, wallMat, edgeMat);
        }
    }

    _addWallBox(group, rect, yBase, height, wallMat, edgeMat) {
        this._addBox(group, rect, yBase, height, wallMat, edgeMat);
    }

    _addBox(group, rect, yBase, height, mat, edgeMat, selection = null) {
        const T = _THREE;
        const s = this._mm;
        const r = this._normRect(rect);
        const w = (r.x2 - r.x1) * s;
        const d = (r.y2 - r.y1) * s;
        if (w < 1e-6 || d < 1e-6 || height < 1e-6) return;
        const cx = ((r.x1 + r.x2) * 0.5) * s;
        const cz = ((r.y1 + r.y2) * 0.5) * s;

        const geo = new T.BoxGeometry(w, height, d);
        const mesh = new T.Mesh(geo, mat);
        mesh.position.set(cx, yBase + height / 2, cz);
        const lit = this._modeSettings().material !== "basic";
        mesh.castShadow    = lit;
        mesh.receiveShadow = lit;
        if (selection) mesh.userData.selection = selection;
        group.add(mesh);

        if (edgeMat) {
            const eg = new T.EdgesGeometry(geo);
            const ln = new T.LineSegments(eg, edgeMat);
            ln.position.copy(mesh.position);
            if (selection) ln.userData.selection = selection;
            group.add(ln);
        }
    }

    _addBoxEdges(group, rect, yBase, height, edgeMat, selection = null) {
        if (!edgeMat) return;
        const T = _THREE;
        const s = this._mm;
        const r = this._normRect(rect);
        const w = (r.x2 - r.x1) * s;
        const d = (r.y2 - r.y1) * s;
        if (w < 1e-6 || d < 1e-6 || height < 1e-6) return;
        const geo = new T.BoxGeometry(w, height, d);
        const edges = new T.EdgesGeometry(geo);
        const line = new T.LineSegments(edges, edgeMat);
        line.position.set(((r.x1 + r.x2) * 0.5) * s, yBase + height / 2, ((r.y1 + r.y2) * 0.5) * s);
        if (selection) line.userData.selection = selection;
        group.add(line);
    }

    _onPointerDown(e) {
        if (e.button !== 0) { this._pd = null; return; }
        this._pd = { x: e.clientX, y: e.clientY };
        if (this.transform?.down(e)) return;
        if (this._viewMode !== "camera" && this.onPlacement?.("down", this.transform?.ground(e), e)) {
            this._placing3D = true;
            this.controls.enabled = false;
            this.canvas.setPointerCapture?.(e.pointerId);
            this.transform.stop(e);
        }
    }

    _onPointerMove(e) {
        if (this.transform?.move(e)) return;
        if (this._viewMode !== "camera") this.onPlacement?.("move", this.transform?.ground(e), e);
        if (this._placing3D) this.transform.stop(e);
    }

    _onPointerUp(e) {
        if (e.button !== 0) { this._pd = null; return; }
        if (this._drag3d) { this._end3DDrag(e); return; }
        if (this._placing3D) {
            this._placing3D = false;
            this.onPlacement?.("up", this.transform?.ground(e), e);
            this.controls.enabled = this._viewMode !== "camera";
            if (this.canvas.hasPointerCapture?.(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
            this.transform.stop(e);
        } else this._pickObject(e);
        this._pd = null;
    }

    _end3DDrag(e) {
        this._pd = null;
        this.transform?.end(e);
        if (this._placing3D) {
            this._placing3D = false;
            this.onPlacement?.("cancel", null, e);
            if (this.controls) this.controls.enabled = this._viewMode !== "camera";
            if (e?.pointerId != null && this.canvas.hasPointerCapture?.(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
        }
    }

    _pickObject(e) {
        if (e.button !== 0) return;
        if (!this._roomGrp || !this.camera || !this.renderer || !this._pd) return;
        if (Math.hypot(e.clientX - this._pd.x, e.clientY - this._pd.y) > 4) return;
        const T = _THREE;
        const mouse = this._pointerNDC(e);
        if (!mouse) {
            this.setSelection(null);
            this.onSelectionChanged?.(null);
            return;
        }
        const raycaster = new T.Raycaster();
        raycaster.params.Line.threshold = 0.03;
        raycaster.setFromCamera(mouse, this._activeCamera());
        const hits = raycaster.intersectObjects(this._roomGrp.children, true);
        const hit = hits.find(h => {
            if (!h.object?.userData?.selection) return false;
            for (let object = h.object; object; object = object.parent) if (!object.visible) return false;
            return true;
        });
        const sel = this._selectionForHit(hit);
        this.setSelection(sel);
        this.onSelectionChanged?.(sel);
    }

    _selectionForHit(hit) {
        const selection = hit?.object?.userData?.selection;
        if (!selection || !this._scene || !hit?.point) return selection || null;
        const rects = selection.type === "wall" ? this._scene.rects
                    : selection.type === "floor" ? this._scene.floors
                    : selection.type === "ceiling" ? this._scene.ceilings
                    : null;
        if (!Array.isArray(rects) || rects.length < 2) return selection;

        if(selection.type==="floor" || selection.type==="ceiling"){
            const p={x:hit.point.x/this._mm,y:hit.point.z/this._mm};
            for(let index=rects.length-1;index>=0;index--)if(floorContains(rects[index],p))return {type:selection.type,index};
            return selection;
        }
        let preferredAxis = null;
        if (selection.type === "wall" && hit.face?.normal?.clone && hit.object?.matrixWorld) {
            const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
            if (Math.abs(normal.y) < 0.7) {
                preferredAxis = Math.abs(normal.x) > Math.abs(normal.z) ? "y" : "x";
            }
        }
        const index = rp3dRectIndexAtPoint(
            rects,
            { x: hit.point.x / this._mm, y: hit.point.z / this._mm },
            preferredAxis,
            selection.index ?? 0,
        );
        return index >= 0 ? { type: selection.type, index } : selection;
    }

    _rawRectForSelection(sel) {
        if (!sel || !this._scene) return null;
        const list = sel.type === "ceiling" ? this._scene.ceilings
                   : sel.type === "floor" ? this._scene.floors
                   : sel.type === "wall" ? this._scene.rects
                   : sel.type === "window" ? this._scene.windows
                   : null;
        if (sel.type === "angleWindow" && Array.isArray(this._scene.angle_windows)) {
            const poly = this._scene.angle_windows[Math.min(sel.index || 0, this._scene.angle_windows.length - 1)];
            return Array.isArray(poly) ? this._polyBounds(poly) : null;
        }
        if (sel.type === "cornerCut" && Array.isArray(this._scene.corner_cuts)) {
            const poly = this._scene.corner_cuts[Math.min(sel.index || 0, this._scene.corner_cuts.length - 1)];
            return Array.isArray(poly) ? this._polyBounds(poly) : null;
        }
        if (!Array.isArray(list) || !list.length) return null;
        return this._normRect(list[Math.min(sel.index || 0, list.length - 1)]);
    }

    _addFurnitureObjects(group, furniture, matType, edgeMat) {
        if (!furniture?.length) return;
        const T = _THREE;
        const s = this._mm;
        const cfg = this._modeSettings();
        const mat = new matType({
            color: this._furnitureColor,
            roughness: cfg.material === "standard" ? (cfg.roughness ?? 0.86) : undefined,
            metalness: cfg.material === "standard" ? 0.0 : undefined,
        });
        const accent = new matType({
            color: this._furnitureColor,
            roughness: cfg.material === "standard" ? (cfg.roughness ?? 0.9) : undefined,
            metalness: cfg.material === "standard" ? 0.0 : undefined,
        });
        mat.userData.roomColor=accent.userData.roomColor="furniture";
        furniture.forEach((obj, index) => {
            const r = this._normRect(obj);
            const w = Math.max(1, r.x2 - r.x1) * s;
            const d = Math.max(1, r.y2 - r.y1) * s;
            const h = Math.max(1, obj.height || 500) * s;
            const zBase = (obj.kind === "chandelier" ? (obj.z || 0) : Math.max(0, obj.z || 0)) * s;
            const sel = { type: "furniture", index };
            const root = new T.Group();
            root.position.set(((r.x1 + r.x2) * 0.5) * s, 0, ((r.y1 + r.y2) * 0.5) * s);
            root.rotation.set(obj.pitch||0,-(obj.angle||0),obj.roll||0,"YXZ");
            root.userData.selection = sel;
            const entry = furnitureCatalog.find(e => e.id === obj.modelId);
            if (entry) {
                const model = buildFurnitureModel(entry,{...obj,dimensions:{w:w*1000,d:d*1000,h:h*1000}});
                const bounds = new T.Box3().setFromObject(model), center=bounds.getCenter(new T.Vector3());
                const fit = new T.Group();
                model.position.set(-center.x,-bounds.min.y,-center.z);
                fit.add(model);
                root.userData.pivotY=(bounds.max.y-bounds.min.y)/2;
                root.position.y=zBase+root.userData.pivotY;fit.position.y=-root.userData.pivotY;
                model.traverse(mesh => {
                    mesh.userData.selection=sel;
                    if (!mesh.isMesh) return;
                    const source=mesh.material;
                    const role=source.userData.roomColor;
                    const options={color:this._furnitureColors[role]||source.color,side:source.side,flatShading:source.flatShading,transparent:source.transparent,opacity:source.opacity};
                    if (cfg.material==="standard") Object.assign(options,{roughness:source.roughness,metalness:source.metalness});
                    mesh.material=new matType(options);
                    if(role)mesh.material.userData.roomColor=role;
                    if(edgeMat && cfg.edgeOpacity>0) {
                        const line=new T.LineSegments(new T.EdgesGeometry(mesh.geometry),edgeMat);
                        line.userData.selection=sel;mesh.add(line);
                    }
                });
                root.add(fit);group.add(root);return;
            }
            const addLocalBox = (cx, cz, bw, bd, yBase, bh, material) => {
                if (bw <= 1e-6 || bd <= 1e-6 || bh <= 1e-6) return;
                const geo = new T.BoxGeometry(bw, bh, bd);
                const mesh = new T.Mesh(geo, material);
                mesh.position.set(cx, yBase + bh / 2, cz);
                mesh.userData.selection = sel;
                root.add(mesh);
                if (edgeMat) {
                    const line = new T.LineSegments(new T.EdgesGeometry(geo), edgeMat);
                    line.position.copy(mesh.position);
                    line.userData.selection = sel;
                    root.add(line);
                }
            };
            const addClippedLocalBox = (cx, cz, bw, bd, yBase, bh, material) => {
                const x1 = Math.max(-w / 2, cx - bw / 2);
                const x2 = Math.min( w / 2, cx + bw / 2);
                const z1 = Math.max(-d / 2, cz - bd / 2);
                const z2 = Math.min( d / 2, cz + bd / 2);
                addLocalBox((x1 + x2) * 0.5, (z1 + z2) * 0.5, x2 - x1, z2 - z1, yBase, bh, material);
            };
            const addLocalCylinder = (cx, cz, bw, bd, yBase, bh, material) => {
                if (bw <= 1e-6 || bd <= 1e-6 || bh <= 1e-6) return;
                const geo = new T.CylinderGeometry(0.5, 0.5, bh, 48);
                const mesh = new T.Mesh(geo, material);
                mesh.scale.set(bw, 1, bd);
                mesh.position.set(cx, yBase + bh / 2, cz);
                mesh.userData.selection = sel;
                root.add(mesh);
                if (edgeMat) {
                    const line = new T.LineSegments(new T.EdgesGeometry(geo), edgeMat);
                    line.scale.copy(mesh.scale);
                    line.position.copy(mesh.position);
                    line.userData.selection = sel;
                    root.add(line);
                }
            };
            const addRoundedLocalBox = (cx, cz, bw, bd, yBase, bh, radius, material) => {
                if (bw <= 1e-6 || bd <= 1e-6 || bh <= 1e-6) return;
                const r = Math.min(Math.max(0, radius), bw / 2, bd / 2);
                if (r <= 1e-6) {
                    addLocalBox(cx, cz, bw, bd, yBase, bh, material);
                    return;
                }
                const hw = bw / 2;
                const hd = bd / 2;
                const shape = new T.Shape();
                shape.moveTo(-hw + r, -hd);
                shape.lineTo(hw - r, -hd);
                shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
                shape.lineTo(hw, hd - r);
                shape.quadraticCurveTo(hw, hd, hw - r, hd);
                shape.lineTo(-hw + r, hd);
                shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
                shape.lineTo(-hw, -hd + r);
                shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
                const geo = new T.ExtrudeGeometry(shape, {
                    depth: bh,
                    bevelEnabled: false,
                    curveSegments: 8,
                });
                geo.rotateX(-Math.PI / 2);
                const mesh = new T.Mesh(geo, material);
                mesh.position.set(cx, yBase, cz);
                mesh.userData.selection = sel;
                root.add(mesh);
                if (edgeMat) {
                    const line = new T.LineSegments(new T.EdgesGeometry(geo, Math.PI / 4), edgeMat);
                    line.position.copy(mesh.position);
                    line.userData.selection = sel;
                    root.add(line);
                }
            };
            if (obj.kind === "chair") {
                const seatTop = Math.max(1, obj.seatHeight || 500) * s;
                const seatTh = Math.min(80 * s, seatTop * 0.35);
                const backH = Math.max(seatTop + 100 * s, h);
                addLocalBox(0, d * 0.09, w, d * 0.82, zBase + seatTop - seatTh, seatTh, mat);
                addLocalBox(0, -d * 0.41, w, d * 0.18, zBase, backH, accent);
                const legW = Math.min(w, d) * 0.09;
                for (const sx of [-1, 1])
                    addLocalBox(sx * (w - legW) / 2, d * 0.42 - legW / 2, legW, legW, zBase, seatTop - seatTh, accent);
            } else if (obj.kind === "table" || obj.kind === "coffeeTable") {
                const legW = Math.min(w, d) * 0.12;
                addLocalBox(0, 0, w, d, zBase + h * 0.86, h * 0.14, mat);
                for (const sx of [-1, 1]) for (const sz of [-1, 1])
                    addLocalBox(sx * (w - legW) / 2, sz * (d - legW) / 2, legW, legW, zBase, h * 0.86, accent);
            } else if (obj.kind === "bed") {
                const floorGap = Math.min(50 * s, Math.max(0, h - s));
                const usableH = Math.max(1e-6, h - floorGap);
                const frameH = usableH * 0.22;
                const pillowH = usableH * 0.22;
                const mattressH = Math.max(1e-6, usableH - frameH - pillowH);
                const frameInset = Math.min(80 * s, w * 0.09, d * 0.09);
                const frameW = Math.max(1e-6, w - frameInset * 2);
                const frameD = Math.max(1e-6, d - frameInset * 2);
                const mattressBase = zBase + floorGap + frameH;
                const pillowGap = Math.min(60 * s, w * 0.06);
                const pillowInset = Math.min(90 * s, w * 0.08);
                const pillowW = Math.max(1e-6, (w - pillowInset * 2 - pillowGap) / 2);
                const pillowD = Math.min(d * 0.24, 420 * s);
                const pillowZ = -d / 2 + pillowD * 0.72;
                const pillowBase = mattressBase + mattressH - pillowH * 0.35;

                addRoundedLocalBox(0, 0, frameW, frameD, zBase + floorGap, frameH, Math.min(90 * s, frameW * 0.12, frameD * 0.12), accent);
                addRoundedLocalBox(0, 0, w, d, mattressBase, mattressH, Math.min(120 * s, w * 0.12, d * 0.12), mat);
                for (const side of [-1, 1]) {
                    addRoundedLocalBox(
                        side * (pillowW + pillowGap) / 2,
                        pillowZ,
                        pillowW,
                        pillowD,
                        pillowBase,
                        pillowH,
                        Math.min(70 * s, pillowW * 0.28, pillowD * 0.28),
                        accent,
                    );
                }
            } else if (obj.kind === "sofa") {
                const seatTop = 500 * s;
                const armH = 700 * s;
                const backH = Math.max(900 * s, h);
                const partT = 100 * s;
                const backOuterZ = -d / 2;
                const backInnerZ = backOuterZ + partT;
                const frontZ = d / 2;
                const seatD = Math.max(1, frontZ - backInnerZ);
                const seatCz = backInnerZ + seatD * 0.5;
                const innerW = Math.max(1, w - partT * 2);

                addClippedLocalBox(0, backOuterZ + partT / 2, w, partT, zBase, backH, accent);
                addClippedLocalBox(-w / 2 + partT / 2, seatCz, partT, seatD, zBase, armH, accent);
                addClippedLocalBox(w / 2 - partT / 2, seatCz, partT, seatD, zBase, armH, accent);
                addClippedLocalBox(0, seatCz, innerW, seatD, zBase, seatTop, mat);
            } else if (obj.kind === "kitchen") {
                const lowerTop = Math.max(1, obj.lowerTop ?? 900) * s;
                const upperBottom = Math.max(lowerTop, obj.upperBottom ?? 1500) * s;
                const upperTop = Math.max(upperBottom + s, obj.upperTop ?? 2400) * s;
                addLocalBox(0, 0, w, d, zBase, lowerTop, mat);
                addLocalBox(0, 0, w, d, zBase + upperBottom, upperTop - upperBottom, accent);
            } else if (["poster", "box", "cylinder"].includes(obj.kind)) {
                const primitiveMat=mat.clone();
                primitiveMat.color.set(this._furnitureColors[obj.kind]||"#FFFFFF");
                primitiveMat.userData.roomColor=obj.kind;
                if (obj.kind === "cylinder") addLocalCylinder(0,0,w,d,zBase,h,primitiveMat);
                else addLocalBox(0,0,w,d,zBase,h,primitiveMat);
            } else {
                addLocalBox(0, 0, w, d, zBase, h, mat);
            }
            root.userData.pivotY=h/2;root.position.y=zBase+h/2;
            for(const child of root.children)child.position.y-=zBase+h/2;
            group.add(root);
        });
    }

    _addCameraObjects(group, cameras) {
        if (!cameras?.length) return;
        const T = _THREE;
        const s = this._mm;
        cameras.forEach((cam, index) => {
            const root = new T.Group();
            const h = (typeof cam.height === "number" ? cam.height : 1200) * s;
            const a = typeof cam.angle === "number" ? cam.angle : -Math.PI / 2;
            const bodyMat = new T.MeshBasicMaterial({ color: 0x1c1e22, transparent: true, opacity: 0.86 });
            const bodyLineMat = new T.LineBasicMaterial({ color: 0xe8e4dc });
            const fovLineMat = new T.LineBasicMaterial({
                color: 0x9fe8ff,
                transparent: true,
                opacity: 0.62,
            });
            const fovFillMat = new T.MeshBasicMaterial({
                color: 0x9fe8ff,
                transparent: true,
                opacity: 0.025,
                side: T.DoubleSide,
                depthWrite: false,
            });
            root.position.set(cam.x * s, h, cam.y * s);
            root.rotation.set(cam.roll||0,-a,cam.pitch||0,"YZX");
            root.userData.selection = { type: "camera", index };
            root.visible = this._viewMode !== "camera";

            const addOutlinedPart = (geometry, position = null, rotation = null) => {
                const mesh = new T.Mesh(geometry, bodyMat);
                if (position) mesh.position.copy(position);
                if (rotation) mesh.rotation.copy(rotation);
                mesh.userData.selection = { type: "camera", index };
                root.add(mesh);
                const edges = new T.LineSegments(new T.EdgesGeometry(geometry), bodyLineMat);
                if (position) edges.position.copy(position);
                if (rotation) edges.rotation.copy(rotation);
                edges.userData.selection = { type: "camera", index };
                root.add(edges);
            };

            // Same silhouette as 2D: compact dark body, small top handle and
            // a four-sided lens.
            addOutlinedPart(new T.BoxGeometry(0.18, 0.12, 0.10));
            addOutlinedPart(new T.BoxGeometry(0.08, 0.035, 0.065), new T.Vector3(-0.04, 0.078, 0));
            addOutlinedPart(
                new T.ConeGeometry(0.065, 0.12, 4),
                new T.Vector3(0.15, 0, 0),
                new T.Euler(0, 0, -Math.PI / 2),
            );

            const f = 0.62;
            const fov = rp3dFocalToFov(cam.focal || 25, cam.aspect || "16:9") * Math.PI / 180;
            const aspect = rp3dCameraSize(cam.aspect || "16:9").aspect;
            const nearW = Math.max(0.12, Math.min(0.46, f * Math.tan(fov / 2) * aspect));
            const nearH = Math.max(0.08, nearW / Math.max(0.25, aspect));
            const apex = new T.Vector3(0.20, 0, 0);
            const farTopRight = new T.Vector3(f, nearH, nearW);
            const farTopLeft = new T.Vector3(f, nearH, -nearW);
            const farBottomLeft = new T.Vector3(f, -nearH, -nearW);
            const farBottomRight = new T.Vector3(f, -nearH, nearW);
            const pts = [
                apex, farTopRight, apex, farTopLeft, apex, farBottomLeft, apex, farBottomRight,
                farTopRight, farTopLeft, farBottomLeft, farBottomRight, farTopRight,
            ];
            const frustum = new T.Line(new T.BufferGeometry().setFromPoints(pts), fovLineMat);
            frustum.userData.selection = { type: "camera", index };
            root.add(frustum);
            const fovFillGeometry = new T.BufferGeometry().setFromPoints([
                apex, farTopRight, farTopLeft,
                apex, farTopLeft, farBottomLeft,
                apex, farBottomLeft, farBottomRight,
                apex, farBottomRight, farTopRight,
            ]);
            const fovFill = new T.Mesh(fovFillGeometry, fovFillMat);
            fovFill.userData.selection = { type: "camera", index };
            root.add(fovFill);
            group.add(root);
        });
    }

    _addSelectionOverlay(group) {
        const selected = this._selected;
        if (!selected || !this._scene) return;
        const T = _THREE, bounds = new T.Box3();
        const outline = this._selectionOutline ||= new RoomSelectionOutline(T);
        let parent = group;
        const rect = this._rawRectForSelection(selected);
        if (rect) {
            // Union geometry has no per-item mesh. Reuse its builders for this item alone.
            const data = this._scene, mask = outline.root, mat = outline.material;
            if (selected.type === "floor") this._addFloorSlabs(mask, [data.floors[selected.index]], mat, null);
            else if (selected.type === "ceiling") this._addCeilingSlabs(mask, [data.ceilings[selected.index]], mat, null);
            else if (selected.type === "wall") {
                const holes = this._windowGroupOpenings(data.holes || [], data.windows || [], data.rects || []);
                this._addWallUnionWithOpenings(mask, [rect], [...(data.doors || []), ...holes], data.windows || [], data.angle_windows || [], data.corner_cuts || [], mat, null, this._windowCuts);
            } else {
                // An opening is empty space; outline its volume, not only its trim.
                const low = Math.max(0, Math.min(this._windowLow ?? 900, this._wallH));
                const high = Math.max(low, Math.min(this._windowHigh ?? 2500, this._wallH));
                const points = selected.type === "angleWindow" ? data.angle_windows[selected.index]
                    : selected.type === "cornerCut" ? data.corner_cuts[selected.index] : null;
                if (points) this._addSlabContour(mask, {points}, mat, null, null, low, high - low);
                else this._addBox(mask, rect, low * this._mm, (high - low) * this._mm, mat, null);
            }
            mask.traverse(mesh => { if (mesh.geometry) outline.ownedGeometry.add(mesh.geometry); });
            bounds.setFromObject(mask);
        } else {
            if (selected.type === "furniture" || selected.type === "camera") {
                parent = group.children.find(o => o.userData.selection?.type === selected.type && o.userData.selection.index === selected.index);
                if (!parent) return;
            }
            parent.updateWorldMatrix(true, true);
            const inverse = parent.matrixWorld.clone().invert(), relative = new T.Matrix4(), part = new T.Box3();
            parent.traverse(mesh => {
                const id = mesh.userData.selection;
                if (!mesh.isMesh || id?.type !== selected.type || id.index !== selected.index) return;
                if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
                bounds.union(part.copy(mesh.geometry.boundingBox).applyMatrix4(relative.multiplyMatrices(inverse, mesh.matrixWorld)));
                const copy = new T.Mesh(mesh.geometry, outline.material);
                copy.matrixAutoUpdate = false;
                copy.matrix.copy(relative);
                outline.root.add(copy);
            });
        }
        if (bounds.isEmpty()) return;
        const anchor = new T.Object3D();
        anchor.bounds = bounds;
        anchor.userData.rpSelectionOverlay = true;
        parent.add(anchor);
        this._selectionOverlay = anchor;
    }

    _drawSelectionFrame() {
        const frame = this._selectionFrame, anchor = this._selectionOverlay;
        if (!anchor || !anchor.parent.visible) {
            if (frame.style.display !== "none") frame.style.display = "none";
            return;
        }
        const camera = this._activeCamera();
        const {vx, vy, vw, vh, h} = this._activeRenderRect();
        const d = this._selectionOutline.draw(this.renderer, camera, anchor.matrixWorld, vw, vh);
        frame.style.display = d ? "" : "none";
        frame.style.left = vx + "px"; frame.style.top = (h - vy - vh) + "px";
        frame.style.width = vw + "px"; frame.style.height = vh + "px";
        if (frame.firstElementChild.getAttribute("d") !== d) {
            for (const path of frame.children) path.setAttribute("d", d);
        }
    }

    _addDoorAssembly(group, rect, doorMat, edgeMat, index = 0) {
        const T = _THREE, s = this._mm;
        const r = this._normRect(rect);
        const height = Math.min(this._doorH, this._wallH);
        const horizontal = (r.x2 - r.x1) >= (r.y2 - r.y1);
        const width = horizontal ? r.x2 - r.x1 : r.y2 - r.y1;
        const depth = horizontal ? r.y2 - r.y1 : r.x2 - r.x1;
        const gap = 5;
        if (height <= gap * 2 || width <= gap * 2 || depth <= 0) return;
        const selection = { type: "door", index };
        const body = { ...r };
        if (horizontal) { body.x1 += gap; body.x2 -= gap; }
        else { body.y1 += gap; body.y2 -= gap; }
        this._addBox(group, body, gap * s, (height - gap * 2) * s, doorMat, edgeMat, selection);

        // Recessed dark jamb behind the real 5 mm gap, visible from both sides.
        const recessMat = new T.MeshBasicMaterial({ color: 0x252525 });
        const hardwareMat = doorMat.clone();
        delete hardwareMat.userData.roomColor;
        hardwareMat.color.set(0x666a6c);
        if (hardwareMat.isMeshStandardMaterial) { hardwareMat.metalness = 0.65; hardwareMat.roughness = 0.3; }
        const assembly = new T.Group();
        assembly.position.set((r.x1 + r.x2) * 0.5 * s, 0, (r.y1 + r.y2) * 0.5 * s);
        if (!horizontal) assembly.rotation.y = Math.PI / 2;
        const add = (geometry, material, x, y, z, name) => {
            const mesh = new T.Mesh(geometry, material);
            mesh.position.set(x * s, y * s, z * s);
            mesh.name = name;
            mesh.userData.selection = selection;
            mesh.userData.surfaceDetail = true;
            mesh.castShadow = mesh.receiveShadow = true;
            assembly.add(mesh);
            return mesh;
        };
        const box = (w, h, d) => new T.BoxGeometry(w * s, h * s, d * s);
        const recessedDepth = Math.max(depth * 0.5, depth - 20);
        for (const side of [-1, 1]) {
            add(box(gap, height, recessedDepth), recessMat, side * (width - gap) / 2, height / 2, 0, "door-reveal");
        }
        for (const y of [gap / 2, height - gap / 2]) {
            add(box(width - gap * 2, gap, recessedDepth), recessMat, 0, y, 0, "door-reveal");
        }
        const handleX = width / 2 - Math.min(65, width / 4);
        const handleY = Math.min(1000, height * 0.5);
        const leverLength = Math.min(120, width * 0.3);
        for (const side of [-1, 1]) {
            const rosette = add(new T.CylinderGeometry(24 * s, 24 * s, 5 * s, 24), hardwareMat,
                handleX, handleY, side * (depth / 2 + 2.5), "door-handle");
            rosette.rotation.x = Math.PI / 2;
            const stem = add(new T.CylinderGeometry(8 * s, 8 * s, 40 * s, 12), hardwareMat,
                handleX, handleY, side * (depth / 2 + 25), "door-handle");
            stem.rotation.x = Math.PI / 2;
            add(box(leverLength, 14, 18), hardwareMat, handleX - leverLength / 2 + 8,
                handleY, side * (depth / 2 + 45), "door-handle");
        }
        group.add(assembly);
    }

    _addWindowAssembly(group, rect, edgeMat, index = 0) {
        const r = this._normRect(rect);
        const lowMm = Math.max(0, Math.min(this._windowLow ?? 900, this._wallH));
        const highMm = Math.max(lowMm, Math.min(this._windowHigh ?? 2500, this._wallH));
        const targets = this._openingCutsForWalls(r);
        const rects = targets.length ? targets : [r];
        this._addOpeningUnionEdges(group, rects, lowMm, highMm, edgeMat, { type: "window", index });
    }

    _addWindowGroupAssembly(group, rects, edgeMat, index = 0) {
        const lowMm = Math.max(0, Math.min(this._windowLow ?? 900, this._wallH));
        const highMm = Math.max(lowMm, Math.min(this._windowHigh ?? 2500, this._wallH));
        if (highMm <= lowMm) return;

        const cells = this._mergeAdjacentRects(this._removeCellOverlaps(rects.map(r => this._normRect(r))));
        if (!cells.length) return;

        this._addOpeningUnionEdges(group, cells, lowMm, highMm, edgeMat, { type: "window", index }, false);
    }

    _addHoleAssembly(group, rect, trimMat, edgeMat, index = 0) {
        if(rect.windowGroup){
            const selection={type:"hole",index};
            const cuts=this._openingCutsForWalls(rect);
            this._addOpeningUnionEdges(group,cuts,0,rect.openingTop,edgeMat,selection);
            if(this._windowTrim)this._addWindowTrim(group,[{...rect,openingSelection:selection}],this._activeWallRects(),[],trimMat,edgeMat);
            return;
        }
        const s = this._mm;
        const r = this._normRect(rect);
        const h = Math.min(this._doorH, this._wallH) * s;
        if (h <= 1e-6) return;
        const selection = { type: "hole", index };
        this._addHoleReveals(group, r, 0, h, trimMat, edgeMat, selection);
        this._addHoleTrim(group, r, 0, h, trimMat, edgeMat, selection);
    }

    _windowGroupOpenings(holes, windows, walls) {
        const high=Math.min(this._windowHigh??2500,this._wallH);
        if(high<=Math.min(this._doorH,this._wallH))return holes;
        const cuts=holes.map(h=>this._openingCutsForWalls(h,walls));
        const connected=windows.flatMap(w=>this._openingCutsForWalls(w,walls));
        const joined=new Set();
        const touches=(a,b)=>{
            const axis=this._rectLongAxis(a);
            if(!axis||axis!==this._rectLongAxis(b))return false;
            const across=axis==="x"?["y1","y2"]:["x1","x2"];
            if(across.some(key=>Math.abs(a[key]-b[key])>1e-4))return false;
            return this._rectsTouchOrOverlap(a,b,1e-4);
        };
        // Connected passages can continue the same window group, without bridging a gap.
        let changed=true;
        while(changed){
            changed=false;
            cuts.forEach((items,index)=>{
                if(!joined.has(index)&&items.some(a=>connected.some(b=>touches(a,b)))){
                    joined.add(index);connected.push(...items);changed=true;
                }
            });
        }
        return holes.map((h,index)=>joined.has(index)?{...h,windowGroup:true,openingTop:high}:h);
    }

    _addHoleReveals(group, rect, low, height, trimMat, edgeMat, selection = null) {
        const s = this._mm;
        const r = this._normRect(rect);
        const xLen = r.x2 - r.x1;
        const yLen = r.y2 - r.y1;
        const reveal = 25;
        const revealH = reveal * s;

        if (xLen >= yLen) {
            const sideW = Math.min(reveal, xLen * 0.45);
            this._addBox(group, { x1: r.x1,         y1: r.y1, x2: r.x1 + sideW, y2: r.y2 }, low, height, trimMat, edgeMat, selection);
            this._addBox(group, { x1: r.x2 - sideW, y1: r.y1, x2: r.x2,         y2: r.y2 }, low, height, trimMat, edgeMat, selection);
        } else {
            const sideW = Math.min(reveal, yLen * 0.45);
            this._addBox(group, { x1: r.x1, y1: r.y1,         x2: r.x2, y2: r.y1 + sideW }, low, height, trimMat, edgeMat, selection);
            this._addBox(group, { x1: r.x1, y1: r.y2 - sideW, x2: r.x2, y2: r.y2 },         low, height, trimMat, edgeMat, selection);
        }

        this._addBox(group, r, low + height - revealH, revealH, trimMat, edgeMat, selection);
    }

    _addHoleTrim(group, rect, low, height, trimMat, edgeMat, selection = null) {
        const s = this._mm;
        const r = this._normRect(rect);
        const xLen = r.x2 - r.x1;
        const yLen = r.y2 - r.y1;
        const trim = 55;
        const depthPad = 30;
        const trimH = trim * s;

        if (xLen >= yLen) {
            this._addBox(group, { x1: r.x1 - trim, y1: r.y1 - depthPad, x2: r.x1,        y2: r.y2 + depthPad }, low, height + trimH, trimMat, edgeMat, selection);
            this._addBox(group, { x1: r.x2,        y1: r.y1 - depthPad, x2: r.x2 + trim, y2: r.y2 + depthPad }, low, height + trimH, trimMat, edgeMat, selection);
            this._addBox(group, { x1: r.x1 - trim, y1: r.y1 - depthPad, x2: r.x2 + trim, y2: r.y2 + depthPad }, low + height, trimH, trimMat, edgeMat, selection);
        } else {
            this._addBox(group, { x1: r.x1 - depthPad, y1: r.y1 - trim, x2: r.x2 + depthPad, y2: r.y1        }, low, height + trimH, trimMat, edgeMat, selection);
            this._addBox(group, { x1: r.x1 - depthPad, y1: r.y2,        x2: r.x2 + depthPad, y2: r.y2 + trim }, low, height + trimH, trimMat, edgeMat, selection);
            this._addBox(group, { x1: r.x1 - depthPad, y1: r.y1 - trim, x2: r.x2 + depthPad, y2: r.y2 + trim }, low + height, trimH, trimMat, edgeMat, selection);
        }
    }

    _removeCellOverlaps(cells) {
        const out = [];
        for (const cell of cells) {
            let pieces = [this._normRect(cell)];
            for (const accepted of out) {
                const next = [];
                for (const p of pieces) next.push(...this._subtractOneRect(p, accepted));
                pieces = next;
                if (!pieces.length) break;
            }
            out.push(...pieces);
        }
        return out;
    }

    _rectsTouchOrOverlap(a, b, tolerance = 10) {
        a = this._normRect(a);
        b = this._normRect(b);
        return !(a.x2 < b.x1 - tolerance ||
                 b.x2 < a.x1 - tolerance ||
                 a.y2 < b.y1 - tolerance ||
                 b.y2 < a.y1 - tolerance);
    }

    _windowsCanGroup(a, b) {
        a = this._normRect(a);
        b = this._normRect(b);
        const axisA = this._rectLongAxis(a);
        const axisB = this._rectLongAxis(b);
        if (!axisA || !axisB || axisA === axisB) return false;
        return this._rectsTouchOrOverlap(a, b, 1e-4);
    }

    _groupTouchingWindows(windows) {
        return groupTouchingWindows((windows || []).map(rect => this._normRect(rect)),
            (a, b) => this._windowsCanGroup(a, b));
    }

    _addAngleWindowAssembly(group, poly, trimMat, edgeMat, index = 0) {
        // Disabled until corner windows get a separate, stable boolean/cut pass.
    }

    _loop() {
        if (this._dead) return;
        this._raf = requestAnimationFrame(() => this._loop());
        // Fullscreen 2D hides the 3D pane without closing the editor.
        if (document.hidden || !this.canvas.getClientRects().length) return;
        if (this._viewMode !== "camera") this.controls?.update();
        this._updateRenderCamera();
        this.transform?.sync();
        this._renderViewport();
        this._drawSelectionFrame();
    }
}

// ═══════════════════════════════════════════════════════════════
// 4. RoomPlannerEditor — controller
// ═══════════════════════════════════════════════════════════════
class RoomPlannerEditor {
    constructor(nodeId) {
        this.nodeId = nodeId;
        this.overlay = null;
        this.plan    = null;
        this.vp3d    = null;
        this._camInt = null;
        this._rsz    = () => this._onResize();
        this._keyH   = (e) => this._onKey(e);
        this._inlineColorTarget = "";
        this._activatePanelMode = null;
        this._libraryInspectorKind = null;
        this._hoveredViewport = null;
        this._lastViewport = "2d";
        this._viewportPointerH = (e) => {
            const pane = e.currentTarget?.id;
            if (pane === "rp-p2d") this._hoveredViewport = this._lastViewport = "2d";
            if (pane === "rp-p3d") this._hoveredViewport = this._lastViewport = "3d";
        };
        this._viewportPointerLeaveH = () => { this._hoveredViewport = null; };
        this._resizeObserver = null;
        this.onSave  = null;
        this.onClose = null;
        this.onEmbeddedOpen = null;
        this.sceneUid = null;
        this.container = null;
        this.embedded = false;
        this.mountElement = null;
        this.shadowRoot = null;
        this._activeProject = null;
        this._projectBusy = false;
        this._projects = [];
        this._selectedProjectId = "";
        this._onboardingEnabled = true;
    }

    async open(initialSceneJson = "{}", opts = {}) {
        if (!await ensureThree()) {
            alert("[Room Planner 3D]\nThree.js not available.\nBundled files are missing or blocked. Check browser console for details.");
            return;
        }

        this.container = opts.container || null;
        this.embedded = !!this.container;
        if (this.embedded) {
            const previousEditor = this.container[RP3D_EMBEDDED_EDITOR_KEY];
            if (previousEditor && previousEditor !== this) previousEditor.close?.();
            this.container[RP3D_EMBEDDED_EDITOR_KEY] = this;
            // Clean up a stale host left by an older cache-busted revision. The
            // actual editor instance above is still closed first when known.
            this.container.querySelectorAll(`.${RP3D_EMBEDDED_HOST_CLASS}`).forEach((host) => host.remove());
        } else {
            const previousEditor = globalThis[RP3D_ACTIVE_EDITOR_KEY];
            if (previousEditor && previousEditor !== this) previousEditor.close?.();
            if (_activeEditor && _activeEditor !== this) _activeEditor.close();
        }
        this.overlay = this._buildDOM();
        if (this.embedded) {
            this.overlay.classList.add("rp-embedded");
            // Room dimensions remain in the expanded bottom utility bar. The
            // command/category controls are regrouped into one right sidebar
            // below, without changing their ids or event contracts.
            try {
                const p2d = this.overlay.querySelector("#rp-p2d");
                const p3d = this.overlay.querySelector("#rp-p3d");
                const tb = this.overlay.querySelector(".rp-tb");
                const statusBar = this.overlay.querySelector(".rp-s");
                const toolsPanel = this.overlay.querySelector("#rp-p2d .rp-tools-panel");
                if (p3d && tb) {
                    const tb3 = document.createElement("div");
                    tb3.id = "rp-tb-3d";
                    tb3.className = "rp-tb-3d";
                    // Each visible room dimension becomes part of the 3D toolbar.
                    tb.querySelectorAll(".rp-dim").forEach(d => tb3.appendChild(d));
                    // drop trailing separators left behind in the source toolbar
                    tb.querySelectorAll(".rp-sep").forEach(s => {
                        if (!s.nextElementSibling) s.remove();
                    });
                    (statusBar || p3d).appendChild(tb3);
                }
                // Keep references to the ceiling state and object-position
                // controls before regrouping them for the embedded shell.
                const ceilingTools = this.overlay.querySelector("#rp-selected-tools");
                const curtainTools = this.overlay.querySelector("#rp-curtain-tools");
                const curtainNicheTools = this.overlay.querySelector("#rp-curtain-niche-tools");
                const outputCameraTools = this.overlay.querySelector("#rp-output-camera-tools");
                const sunTools = this.overlay.querySelector("#rp-sun-tools");
                const cameraViewTools = this.overlay.querySelector("#rp-camera-view-tools");
                const plinthTools = this.overlay.querySelector("#rp-plinth-tools");
                const windowTrimTools = this.overlay.querySelector("#rp-win-trim-tools");
                const objectEdgesTools = this.overlay.querySelector("#rp-object-edges-tools");
                const snapTools = this.overlay.querySelector("#rp-plan-snap-tools");
                const objectPosition = this.overlay.querySelector("#rp-object-pos");
                // Keep each viewport's compact controls with its own right
                // panel: 2D opacity/fullscreen above Furniture and 3D full-
                // screen above Camera. This leaves the plan canvas uncluttered
                // and avoids detached controls floating in the top centre.
                const full2d = this.overlay.querySelector("#rp-full-2d");
                const planControls = this.overlay.querySelector("#rp-p2d .rp-planctrl");
                const furniturePanel = this.overlay.querySelector("#rp-p2d .rp-furniture-panel");
                let planOpacity = null;
                if (full2d && planControls && furniturePanel) {
                    planOpacity = document.createElement("div");
                    planOpacity.className = "rp-plan-opacity-control";
                    planOpacity.innerHTML = '<span class="rp-lbl">Plan opacity</span>';
                    const planAlpha = planControls.querySelector("#rp-plan-a");
                    const planAlphaValue = planControls.querySelector("#rp-plan-a-v");
                    if (planAlpha && planAlphaValue && statusBar) {
                        planOpacity.append(planAlpha, planAlphaValue);
                        statusBar.insertBefore(planOpacity, statusBar.querySelector("#rp-tb-3d"));
                    }
                    const full2dAnchor = document.createElement("div");
                    full2dAnchor.className = "rp-viewport-fullbtn";
                    full2dAnchor.append(full2d);
                    p2d?.append(full2dAnchor);
                    planControls.remove();
                    this.overlay.classList.remove("rp-full-2d", "rp-full-3d");
                    full2d.classList.remove("rp-active");
                }
                if (statusBar) {
                    const bottomLeftTools = document.createElement("div");
                    bottomLeftTools.className = "rp-bottom-left-tools";
                    const objectUnit = objectPosition?.nextElementSibling;
                    objectPosition?.classList.add("rp-bottom-position-controls");
                    for (const axis of ["x", "y", "z"]) {
                        const axisControl = objectPosition?.querySelector(`.rp-object-axis-${axis}`);
                        const axisLabel = axisControl?.querySelector(".rp-cam");
                        axisControl?.classList.add("rp-bottom-control", "rp-bottom-position-control");
                        if (axisLabel) {
                            axisLabel.classList.remove("rp-cam");
                            axisLabel.classList.add("rp-lbl");
                            axisLabel.textContent = `Position ${axis.toUpperCase()}`;
                        }
                    }
                    planOpacity?.classList.add("rp-bottom-control");
                    if (objectUnit?.matches(".rp-cam")) {
                        objectUnit.classList.add("rp-bottom-unit");
                        objectPosition?.appendChild(objectUnit);
                    }
                    [planOpacity, objectPosition].forEach((control) => {
                        if (control) bottomLeftTools.appendChild(control);
                    });
                    statusBar.insertBefore(bottomLeftTools, statusBar.querySelector("#rp-tb-3d"));
                }
                const workspace = this.overlay.querySelector(".rp-vp");
                const full3d = this.overlay.querySelector("#rp-full-3d");
                const cameraPanel = this.overlay.querySelector("#rp-p3d .rp-camera-tools");
                if (workspace && p2d && p3d && tb && toolsPanel && furniturePanel && full3d && cameraPanel) {
                    const full3dAnchor = document.createElement("div");
                    full3dAnchor.className = "rp-viewport-fullbtn";
                    full3dAnchor.append(full3d);
                    p3d?.append(full3dAnchor);
                    cameraPanel.setAttribute("data-rp-collapsed", "false");

                    const rightStack = document.createElement("div");
                    rightStack.className = "rp-right-stack";
                    const roomActionsSlot = document.createElement("div");
                    roomActionsSlot.className = "rp-room-actions-slot";

                    const modeTabs = document.createElement("div");
                    modeTabs.className = "rp-unified-mode-tabs";
                    modeTabs.setAttribute("role", "tablist");
                    modeTabs.setAttribute("aria-label", "Room editor controls");
                    const modePages = document.createElement("div");
                    modePages.className = "rp-unified-mode-pages";
                    const makePage = (mode) => {
                        const page = document.createElement("section");
                        page.id = `rp-unified-page-${mode}`;
                        page.className = "rp-unified-mode-page";
                        page.dataset.rpPanelMode = mode;
                        page.setAttribute("role", "tabpanel");
                        modePages.appendChild(page);
                        return page;
                    };
                    const planPage = makePage("plan");
                    const toolsPage = makePage("tools");
                    const furniturePage = makePage("furniture");
                    const cameraPage = makePage("camera");
                    const displayPage = makePage("display");
                    const renderPage = makePage("render");
                    const infoPage = makePage("info");

                    const cameraTool = toolsPanel.querySelector("#rp-tool-camera");
                    planPage.appendChild(tb);
                    toolsPage.appendChild(toolsPanel);
                    toolsPage.appendChild(tb.querySelector("#rp-floor-tools"));
                    furniturePage.appendChild(furniturePanel);
                    if (cameraTool) cameraPage.appendChild(cameraTool);
                    cameraPage.appendChild(cameraPanel);

                    // Move live controls to preserve their listeners and scene state.
                    const commonControls = document.createElement("div");
                    commonControls.className = "rp-unified-common-controls";
                    const colorSection = cameraPanel.querySelector(".rp-color-section");
                    const displaySection = cameraPanel.querySelector("#rp-render-mode")?.closest(".rp-camera-section");
                    const projectSection = cameraPanel.querySelector(".rp-project-section");
                    const inlineColorPicker = cameraPanel.querySelector("#rp-inline-color-picker");
                    const geometryTitle = document.createElement("div");
                    geometryTitle.className = "rp-lbl rp-display-section-title";
                    geometryTitle.textContent = "Geometry Color";
                    const displayTitle = displaySection?.querySelector(":scope > .rp-lbl");
                    if (displayTitle) {
                        displayTitle.classList.add("rp-display-section-title");
                        displayTitle.textContent = "Display Mode";
                    }
                    [geometryTitle, colorSection, inlineColorPicker].forEach((node) => {
                        if (node) displayPage.appendChild(node);
                    });
                    if (displaySection) renderPage.appendChild(displaySection);
                    renderPage.append(objectEdgesTools, plinthTools, windowTrimTools, curtainTools, curtainNicheTools, outputCameraTools, snapTools);
                    const optionalSettingsTitle = document.createElement("div");
                    optionalSettingsTitle.className = "rp-lbl rp-optional-settings-title";
                    optionalSettingsTitle.textContent = "Optional Settings";
                    const historyActionsSlot = document.createElement("div");
                    historyActionsSlot.className = "rp-room-history-slot";
                    commonControls.appendChild(optionalSettingsTitle);
                    if (ceilingTools) commonControls.appendChild(ceilingTools);
                    if (cameraViewTools) commonControls.appendChild(cameraViewTools);
                    if (sunTools) commonControls.appendChild(sunTools);
                    commonControls.appendChild(historyActionsSlot);
                    if (projectSection) commonControls.appendChild(projectSection);

                    // The four source panels are detached from `this.overlay`
                    // while `modePages` is assembled. Read each icon from its
                    // retained live node instead of querying the overlay, or
                    // the tab buttons are created with empty markup.
                    const iconMarkup = (root, selector) => root?.querySelector(selector)?.outerHTML || "";
                    const displayIconMarkup = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1.4a1.7 1.7 0 0 0 0-3.4h-1.1a1.8 1.8 0 0 1 0-3.6H16a5 5 0 0 0 5-5c0-3.4-4-6-9-6Z"/><circle cx="7.5" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="10" cy="6.8" r="1" fill="currentColor" stroke="none"/><circle cx="14.2" cy="6.7" r="1" fill="currentColor" stroke="none"/><circle cx="17.2" cy="9.4" r="1" fill="currentColor" stroke="none"/></svg>';
                    const tabSpecs = [
                        ["plan", "Plan controls", iconMarkup(tb, "#rp-load-plan svg")],
                        ["tools", "Building tools", iconMarkup(toolsPanel, "#rp-tool-draw svg")],
                        ["furniture", "Primitives", iconMarkup(furniturePanel, "#rp-tool-chair svg")],
                        ["camera", "Cameras", cameraTool?.querySelector("svg")?.outerHTML || ""],
                        ["display", "Color", displayIconMarkup],
                        ["render", "Display Mode", '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 2v16a8 8 0 0 1 0-16Z"/></svg>'],
                        ["info", "Info", '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7" r="1" fill="currentColor" stroke="none"/></svg>'],
                    ];
                    const activatePanelMode = (mode) => {
                        modeTabs.querySelectorAll("[data-rp-panel-mode]").forEach((button) => {
                            const active = button.dataset.rpPanelMode === mode;
                            button.classList.toggle("rp-active", active);
                            button.setAttribute("aria-selected", String(active));
                            button.tabIndex = active ? 0 : -1;
                        });
                        modePages.querySelectorAll("[data-rp-panel-mode]").forEach((page) => {
                            page.hidden = page.dataset.rpPanelMode !== mode;
                        });
                        this._syncOnboardingHint();
                    };
                    this._activatePanelMode = activatePanelMode;
                    tabSpecs.forEach(([mode, label, icon]) => {
                        const button = document.createElement("button");
                        button.type = "button";
                        button.className = "rp-unified-mode-tab";
                        button.dataset.rpPanelMode = mode;
                        button.setAttribute("role", "tab");
                        button.setAttribute("aria-controls", `rp-unified-page-${mode}`);
                        button.setAttribute("aria-label", label);
                        button.title = label;
                        button.innerHTML = icon;
                        button.addEventListener("click", () => activatePanelMode(mode));
                        modeTabs.appendChild(button);
                    });
                    modeTabs.addEventListener("keydown", (event) => {
                        if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
                        const tabs = [...modeTabs.querySelectorAll('[role="tab"]')];
                        const index = tabs.indexOf(event.target.closest?.('[role="tab"]'));
                        if (index < 0) return;
                        let next;
                        const rtl = getComputedStyle(modeTabs).direction === "rtl";
                        if (event.key === "Home") next = 0;
                        else if (event.key === "End") next = tabs.length - 1;
                        else if (event.key === "ArrowRight") next = (index + (rtl ? -1 : 1) + tabs.length) % tabs.length;
                        else if (event.key === "ArrowLeft") next = (index + (rtl ? 1 : -1) + tabs.length) % tabs.length;
                        else return;
                        event.preventDefault();
                        event.stopPropagation();
                        activatePanelMode(tabs[next].dataset.rpPanelMode);
                        tabs[next].focus();
                    });

                    rightStack.append(roomActionsSlot, modeTabs, modePages, commonControls);
                    if (this.container?.closest(".ro-forge")) {
                        this.overlay.classList.add("rp-studio");
                        ensurePhosphorStyles();
                        for (const path of ["./vendor/phosphor-light/style.css", "./vendor/phosphor-fill/style.css", "./room_studio.css?build=20261114-editor-header"]) {
                            const link = document.createElement("link");
                            link.rel = "stylesheet"; link.href = new URL(path, import.meta.url).href;
                            this.shadowRoot.append(link);
                        }
                        const toolsCard = document.createElement("section");
                        toolsCard.className = "rp-studio-tools";
                        const heading = document.createElement("header");
                        heading.className = "rp-studio-header";
                        const title = document.createElement("strong"); title.textContent = "Tools";
                        heading.append(title, roomActionsSlot);
                        toolsCard.append(heading, modeTabs);
                        const settingsScroll = document.createElement("div");
                        settingsScroll.className = "rp-settings-scroll";
                        settingsScroll.append(modePages, commonControls);
                        rightStack.replaceChildren(toolsCard, settingsScroll);
                        const utilityControls = document.createElement("div");
                        utilityControls.className = "rp-studio-utilities";
                        const planSettings = document.createElement("div");
                        planSettings.id = "rp-plan-settings";
                        if (planOpacity) planSettings.append(planOpacity);
                        for (const [control, title, icon] of [
                            [statusBar?.querySelector("#rp-tb-3d"), "Dimensions", "ruler"],
                            [objectPosition, "Position", "arrows-out-cardinal"],
                            [sunTools, "Sun", "sun"],
                            [planSettings, "Plan", "blueprint"],
                        ]) {
                            if (!control) continue;
                            control.classList.add("rp-settings-block");
                            control.setAttribute("role", "group");
                            control.setAttribute("aria-label", title);
                            const heading = document.createElement("div");
                            heading.className = "rp-settings-heading";
                            heading.innerHTML = phosphorIcon(icon, 16).replace("ph-light", "ph-fill");
                            const label = document.createElement("span");
                            label.textContent = title;
                            heading.append(label);
                            control.prepend(heading);
                            utilityControls.append(control);
                        }
                        statusBar?.querySelector(".rp-bottom-left-tools")?.remove();
                        const foldSection = (title, nodes) => {
                            const section = document.createElement("details");
                            section.className = "rp-disclosure";
                            const summary = document.createElement("summary");
                            summary.innerHTML = studioIcon("gear-fill");
                            const label = document.createElement("span");
                            label.textContent = title;
                            summary.append(label);
                            const body = document.createElement("div");
                            body.className = "rp-disclosure-body";
                            body.append(...nodes.filter(Boolean));
                            section.append(summary, body);
                            return section;
                        };
                        geometryTitle.remove();
                        displayTitle?.remove();
                        optionalSettingsTitle.remove();
                        commonControls.prepend(foldSection("Optional Settings", [utilityControls]));
                        for (const control of [cameraViewTools, ceilingTools]) {
                            if (control) commonControls.insertBefore(control, historyActionsSlot);
                        }
                        const tabIcons = { plan: "compass-tool", tools: "wall", furniture: "chair", camera: "video-camera", display: "paint-bucket", render: "cube-transparent", info: "info" };
                        modeTabs.querySelectorAll("button").forEach(button => {
                            button.innerHTML = phosphorIcon(tabIcons[button.dataset.rpPanelMode], 18).replace("ph-light", "ph-fill");
                        });
                    }
                    if (this.overlay.classList.contains("rp-studio")) {
                        const icons = {select:"cursor",move:"arrows-out-cardinal",rotate:"arrow-clockwise",scale:"ruler",camera:"camera"};
                        for (const [tool, icon] of Object.entries(icons)) {
                            const glyph = rightStack.querySelector(`#rp-tool-${tool} svg, #rp-tool-${tool} .ph-light`);
                            if (glyph) glyph.outerHTML = phosphorIcon(icon,18).replace("ph-light","ph-fill");
                        }
                        const upload = rightStack.querySelector("#rp-load-plan svg, #rp-load-plan .ph-light");
                        if (upload) upload.outerHTML = phosphorIcon("upload-simple",18).replace("ph-light","ph-fill");
                    }
                    this._disposeRoomInfo = attachRoomInfo(infoPage, modeTabs);
                    workspace.append(rightStack);
                    activatePanelMode("plan");
                    full3d.classList.remove("rp-active");
                }
            } catch (e) { console.warn("[RoomPlanner] dim reparent failed:", e); }
        }
        (this.container || document.body).appendChild(this.mountElement || this.overlay);
        if (!this.embedded) {
            _activeEditor = this;
            globalThis[RP3D_ACTIVE_EDITOR_KEY] = this;
        }
        if (this.embedded) this.onEmbeddedOpen?.(this.overlay);

        this.plan = new PlanCanvas(this.overlay.querySelector("#rp-c2d"));
        this.vp3d = new Viewport3D(this.overlay.querySelector("#rp-c3d"));
        this.plan.furnitureView = new RoomPlanFurnitureView(this.plan.el);
        this.vp3d.onFurnitureGeometry = (group, index = null) => {
            this.plan.furnitureView.setScene(group, this.vp3d._scene?.origin, index, this.plan.furniture);
            this.plan.draw();
        };
        const studioRoot = this.embedded ? this.container?.closest(".rms-one.ro-studio") : null;
        if (studioRoot) {
            this.plan.viewportBackground = false;
            this.vp3d.viewportBackground = false;
            this.plan.draw();
        }
        this.vp3d.onSelectionChanged = (sel) => this._selectObject(sel, "3d");
        this.vp3d.onTransform = (tr) => {
            if (!this.plan || (!this.plan.selected && tr.kind !== "end")) return;
            if (tr.kind === "begin") {
                this.plan._interactive3D = true;
                this._transformOrigin = {...this.vp3d._scene?.origin};
                this.plan._slabSnapGuides=null;
                this.plan.beginInteractiveTransform();
            } else if (tr.kind === "pose") {
                this._apply3DPose(tr);
            } else if (tr.kind === "end") {
                this.plan._interactive3D = false;
                this.plan.draw();
                this._sync3D();
                this._syncInspector(this.plan.selected);
            }
        };

        this.vp3d.onPlacement = (stage, point, event) => this._placeIn3D(stage, point, event);
        this.vp3d.createPlacementPreview = descriptor => this._placementPreview(descriptor);

        // Restore state from saved scene_json
        // Restore editable geometry immediately; the optional backdrop loads
        // separately and must never overwrite edits made while it is loading.
        let saved = {};
        try { saved = JSON.parse(initialSceneJson) || {}; } catch {}
        this._savedState = saved;
        this.overlay.querySelector("#rp-output-camera").checked=saved.output_camera!==false;
        this.overlay.querySelector("#rp-sun-azimuth").value=saved.sun_azimuth??53.13;
        this.overlay.querySelector("#rp-sun-elevation").value=saved.sun_elevation??45;
        for(const key of ["azimuth","elevation"])this.overlay.querySelector(`#rp-sun-${key}-value`).textContent=`${Math.round(this.overlay.querySelector(`#rp-sun-${key}`).value)}°`;
        this.vp3d.setSun(saved.sun_azimuth??53.13,saved.sun_elevation??45);
        this._restoredOrbitView = false;
        this._activeProject = typeof saved.project_id === "string" && saved.project_id
            ? { id: saved.project_id, name: String(saved.project_name || "Room project") }
            : null;
        // Naming an empty project does not complete its plan/scale/walls setup.
        this._onboardingEnabled = saved.onboarding_complete !== true
            && !saved.wall_rects?.length && !(saved.closed && saved.polygon?.length >= 3);
        this._syncProjectControls();
        this.sceneUid = rp3dCleanStorageId(saved.scene_uid) || rp3dNewSceneUid();
        this._persistedPlan = null;

        if (saved.wall_height) this.overlay.querySelector("#rp-wh").value  = saved.wall_height;
        if (saved.door_height) this.overlay.querySelector("#rp-dh").value  = saved.door_height;
        if (typeof saved.window_low === "number")  this.overlay.querySelector("#rp-wl").value  = saved.window_low;
        if (typeof saved.window_high === "number") this.overlay.querySelector("#rp-wt").value  = saved.window_high;
        const restoredCamH = typeof saved.camera_height === "number" ? saved.camera_height
            : (Array.isArray(saved.cameras) && typeof saved.cameras[0]?.height === "number" ? saved.cameras[0].height : 1200);
        this.overlay.querySelector("#rp-fov").value = restoredCamH;
        if (typeof saved.render_mode === "string") {
            const renderMode = !saved.display_defaults_v2 && saved.render_mode === "solid"
                ? "rendered"
                : saved.render_mode;
            this.vp3d.setRenderMode(renderMode);
        }

        const uniformColor = /^#[0-9a-f]{6}$/i.test(saved.uniform_color) ? saved.uniform_color : "#d7d7d7";
        this.overlay.querySelector("#rp-uniform-enabled").checked = saved.uniform_enabled === true;
        this.overlay.querySelector("#rp-uniform-color").value = uniformColor;
        this.vp3d.setUniformColor(saved.uniform_enabled === true, uniformColor);

        // Appearance: room surface colors/opacity + plan image opacity
        let restoredWallColor = null;
        if (typeof saved.wall_color === "string") {
            const wallColor = !saved.display_defaults_v2 && saved.wall_color.toLowerCase() === "#a8a49c"
                ? "#ffffff"
                : saved.wall_color;
            restoredWallColor = wallColor;
            this.overlay.querySelector("#rp-color").value = wallColor;
            this.vp3d.setWallStyle(wallColor, null);
        }
        [
            ["floor_color", "#rp-floor-color", "floor"],
            ["floor_seam_color", "#rp-floor-seam-color", "seams"],
            ["ceiling_color", "#rp-ceiling-color", "ceiling"],
            ["curtain_color", "#rp-curtain-color", "curtains"],
            ["window_color", "#rp-window-color", "windows"],
            ["plinth_color", "#rp-plinth-color", "plinth"],
            ["door_color", "#rp-door-color", "door"],
        ].forEach(([savedKey, selector, kind]) => {
            const color = saved[savedKey];
            if (typeof color !== "string") return;
            const input = this.overlay.querySelector(selector);
            if (input) input.value = color;
            this.vp3d.setSceneColor(kind, color);
        });
        if (typeof saved.ceiling_color !== "string" && restoredWallColor) {
            this.overlay.querySelector("#rp-ceiling-color").value = restoredWallColor;
            this.vp3d.setSceneColor("ceiling", restoredWallColor);
        }
        if (typeof saved.furniture_color === "string") this.vp3d.setSceneColor("furniture", saved.furniture_color);
        const furniturePalette = restoreFurnitureColors({box: saved.furniture_color, cylinder: saved.furniture_color, ...saved.furniture_palette});
        for (const [kind] of RP3D_FURNITURE_COLORS) {
            const color = furniturePalette[kind];
            this.overlay.querySelector(`#rp-${kind}-color`).value = color;
            this.vp3d.setSceneColor(kind, color);
        }
        if (typeof saved.wall_opacity === "number") {
            // Preserve the appearance of older scenes even though opacity is
            // no longer exposed as a Room 3D editor control.
            this.vp3d.setWallStyle(null, saved.wall_opacity);
        }
        this.plan.snapEnabled=saved.plan_snap!==false;
        this.overlay.querySelector("#rp-plan-snap").checked=this.plan.snapEnabled;
        if (typeof saved.plan_opacity === "number") {
            const pct = Math.round(saved.plan_opacity * 100);
            this.overlay.querySelector("#rp-plan-a").value   = pct;
            this.overlay.querySelector("#rp-plan-a-v").textContent = `${pct}%`;
            this.plan.setPlanOpacity(saved.plan_opacity);
        }
        this.overlay.querySelector("#rp-curtain-niche").checked = saved.curtain_niche !== false;
        this.vp3d.setCurtainNiche(saved.curtain_niche !== false);
        this.overlay.querySelector("#rp-curtains").checked = saved.curtains !== false;
        this.vp3d.setCurtains(saved.curtains !== false);
        if (typeof saved.ceiling_display_box === "boolean") {
            this.overlay.querySelector("#rp-ceil-box").checked = saved.ceiling_display_box;
            this.vp3d.setCeilingBoxDisplay(saved.ceiling_display_box);
        }
        this.overlay.querySelector("#rp-object-edges").checked = saved.object_edges === true;
        this.vp3d.setObjectEdges(saved.object_edges === true);
        this.overlay.querySelector("#rp-plinth").checked = saved.plinth !== false;
        this.vp3d.setPlinth(saved.plinth !== false);
        this.overlay.querySelector("#rp-win-trim").checked = saved.window_trim !== false;
        this.vp3d.setWindowTrim(saved.window_trim !== false);
        this._syncColorTriggers();

        const restoreDrawing = () => {
            if (Array.isArray(saved.polygon))     this.plan.polygon   = saved.polygon;
            if (typeof saved.closed === "boolean") this.plan.closed   = saved.closed;
            if (saved.scale_ref)                  this.plan.scaleRef  = saved.scale_ref;
            if (typeof saved.mm_per_px === "number") this.plan.mmPerPx = saved.mm_per_px;
            if (Array.isArray(saved.wall_rects))  this.plan.wallRects = saved.wall_rects;
            if (Array.isArray(saved.floor_rects)) this.plan.floorRects = saved.floor_rects;
            if (typeof saved.floor_pattern === "string") this.plan.floorPattern = saved.floor_pattern;
            this.plan.floorDirection = saved.floor_direction || 0;
            if (Array.isArray(saved.ceiling_rects)) this.plan.ceilingRects = saved.ceiling_rects;
            if (Array.isArray(saved.door_rects))  this.plan.doorRects = saved.door_rects;
            if (Array.isArray(saved.hole_rects))  this.plan.holeRects = saved.hole_rects;
            if (Array.isArray(saved.window_rects)) this.plan.windowRects = saved.window_rects;
            if (Array.isArray(saved.angle_window_polys)) this.plan.angleWindowPolys = saved.angle_window_polys;
            if (Array.isArray(saved.corner_cut_polys)) this.plan.cornerCutPolys = saved.corner_cut_polys;
            if (Array.isArray(saved.cameras)) {
                this.plan.cameras = saved.cameras.filter(cam => cam && typeof cam === "object" && !Array.isArray(cam)).map(cam => {
                    const camera = { ...cam };
                    if ("aspect" in camera && (typeof camera.aspect !== "string" || !Object.hasOwn(RP3D_CAMERA_ASPECTS, camera.aspect))) {
                        camera.aspect = "16:9";
                    }
                    if ("focal" in camera) {
                        const focal = typeof camera.focal === "string" || typeof camera.focal === "number" ? Number(camera.focal) : 0;
                        camera.focal = Number.isFinite(focal) && focal > 0 ? focal : 25;
                    }
                    return camera;
                });
            }
            if (Array.isArray(saved.furniture)) this.plan.furniture = saved.furniture.map(({originalColors, ...obj})=>{
                if(obj.kind==="sofa")obj.sections=furnitureOptions({kind:"sofa",id:obj.modelId},obj).sections;
                return migrateKitchen(obj,this.plan.mmPerPx??1);
            });
            if (saved.library_defaults) this.plan.libraryDefaults = Object.fromEntries(Object.entries(saved.library_defaults).map(([kind,{originalColors,...settings}])=>{
                if(kind==="sofa")settings.sections=furnitureOptions({kind,id:settings.modelId},settings).sections;
                return [kind,settings];
            }));
            if (this.plan.libraryDefaults.kitchen && !furnitureCatalog.some(e=>e.id===this.plan.libraryDefaults.kitchen.modelId)) this.plan.libraryDefaults.kitchen.modelId="kitchen-new-1";
            if(this.plan.libraryDefaults.cabinet && this.plan.libraryDefaults.cabinet.modelId!=="cabinet-1")delete this.plan.libraryDefaults.cabinet;
            if(saved.cabinet_defaults)Object.assign(this.plan.cabinetDefaults,saved.cabinet_defaults);
            if (saved.wardrobe_defaults) Object.assign(this.plan.wardrobeDefaults,saved.wardrobe_defaults);
            if (saved.poster_defaults) Object.assign(this.plan.furnitureDefaults.poster,saved.poster_defaults);
            if (saved.kitchen_defaults) Object.assign(this.plan.kitchenDefaults,saved.kitchen_defaults);
            this.plan.cameraDefaultHeight = parseInt(this.overlay.querySelector("#rp-fov").value) || 1200;
            this.plan.draw();
            this._sync3D();
            this._syncOnboardingHint();
            const savedSel = saved.selected_object && typeof saved.selected_object.type === "string"
                ? { type: saved.selected_object.type, index: saved.selected_object.index ?? 0 }
                : null;
            const activeCamera = Number.isInteger(saved.active_camera_index) && this.plan.cameras[saved.active_camera_index]
                ? saved.active_camera_index : (savedSel?.type === "camera" && this._selectionExists(savedSel) ? savedSel.index : 0);
            if (saved.view_mode === "camera" && this.plan.cameras.length) {
                this._showCameraView(activeCamera);
                // An object may have been picked for editing after the camera switch.
                if (savedSel && savedSel.type !== "camera" && this._selectionExists(savedSel)) this._selectObject(savedSel, "restore");
            } else {
                if (savedSel && this._selectionExists(savedSel)) this._selectObject(savedSel, "restore");
                this.vp3d._activeCameraIndex = activeCamera;
            }
            this._setStatus("");
        };

        restoreDrawing();
        const planUrl = saved.plan_data_url || (saved.plan_path ? api.apiURL(inputAssetViewUrl(saved.plan_path)) : "");
        if (planUrl) {
            this.plan.loadImage(planUrl, {
                origin: "disk",
                onLoaded: () => {
                    if (!saved.plan_data_url && /(?:^|[\/])rp3d_plan_[^/]+_[0-9a-f]{32}\.png$/.test(saved.plan_path || "")) {
                        this._persistedPlan = { image: this.plan.img, path: saved.plan_path };
                    }
                    if (saved.plan_view) Object.assign(this.plan, saved.plan_view);
                    this.plan.draw(); this._syncOnboardingHint();
                },
                onError: () => {
                    this._setStatus("Не удалось загрузить план (файл удалён?) — сцена восстановлена без подложки");
                },
            });
        }

        // Connect 2D → 3D
        this.plan.onPolygonClosed = () => {
            this._syncOnboardingHint();
            this._sync3D();
        };
        this.plan.onFurniturePlacement = draft => {
            const v=this.vp3d;
            if(!draft){v.transform.showPreview(null);return;}
            if(v._selected){v.setSelection(null);this._syncInspector(null,true);}
            const sc=this.plan.mmPerPx??1,origin=v._scene?.origin||this.plan._sceneOrigin();
            if(draft.kind === "camera"){
                v.transform.showPreview({kind:"camera",facing:true},new _THREE.Vector3((draft.x*sc-origin.x)*.001,0,(draft.y*sc-origin.y)*.001),draft.angle);return;
            }
            const dims=this.plan.libraryFurniture(draft.kind),entry=furnitureCatalog.find(e=>e.id===dims.modelId);
            const descriptor={kind:draft.kind,modelId:dims.modelId,facing:true,object:{...furnitureOptions(entry,dims),x1:-dims.w/2,x2:dims.w/2,y1:-dims.d/2,y2:dims.d/2,height:dims.h}};
            v.transform.showPreview(descriptor,new _THREE.Vector3((draft.x*sc-origin.x)*.001,0,(draft.y*sc-origin.y)*.001),draft.angle);
        };
        this.plan.onBoxDraft = rect => {
            if(!rect||!["box","poster"].includes(rect.type)){if(this._planBoxPreview){this.vp3d.transform.showPreview(null);this._planBoxPreview=false;}return;}
            this._planBoxPreview=true;
            const sc=this.plan.mmPerPx??1,origin=this.vp3d._scene?.origin||{x:0,y:0};
            const w=Math.max(1,Math.abs(rect.x2-rect.x1)*sc),d=Math.max(1,Math.abs(rect.y2-rect.y1)*sc);
            this.vp3d.transform.showPreview({kind:rect.type,object:{x1:-w/2,x2:w/2,y1:-d/2,y2:d/2,height:rect.type==="poster"?this.plan.furnitureDefaults.poster.h:100}},new _THREE.Vector3(((rect.x1+rect.x2)/2*sc-origin.x)*.001,0,((rect.y1+rect.y2)/2*sc-origin.y)*.001));
        };
        this.plan.onScaleSet = (mmPerPx) => {
            this._activateTool("select");
            this._setStatus(`План откалиброван: 1px = ${mmPerPx.toFixed(3)} мм · новые стены будут в реальном масштабе`);
            this._syncOnboardingHint();
            this._sync3D();
        };
        this.plan.onStatus = (msg) => this._setStatus(msg);
        this.plan.onWallRectAdded = () => { this._syncOnboardingHint(); this._updateApply(); };
        this.plan.onFloorRectAdded = () => { this._updateApply(); };
        this.plan.onCeilingRectAdded = () => { this._updateApply(); };
        this.plan.onDoorRectAdded = () => { this._updateApply(); };
        this.plan.onHoleRectAdded = () => { this._updateApply(); };
        this.plan.onWindowRectAdded = () => { this._updateApply(); };
        this.plan.onAngleWindowAdded = () => { this._updateApply(); };
        this.plan.onCornerCutAdded = () => { this._updateApply(); };
        this.plan.onCameraAdded = () => {
            this._activateTool("move");
            this._updateApply();
        };
        this.plan.onFurnitureAdded = () => { this._updateApply(); };
        this.plan.onObjectsChanged = () => {
            if (this.plan._moveDrag || this.plan._rotateDrag || this.plan._openingResizeDrag || this.vp3d._drag3d) {
                this._sync3D();
                return;
            }
            this._syncOnboardingHint();
            this._updateApply();
            this._sync3D();
            this._syncViewModeButton();
        };
        this.plan.onSelectionChanged = (sel) => this._selectObject(sel, "2d");
        this._syncOnboardingHint();

        if (typeof ResizeObserver !== "undefined") {
            this._resizeObserver = new ResizeObserver(() => this._onResize());
            this._resizeObserver.observe(this.overlay.querySelector("#rp-p2d"));
            this._resizeObserver.observe(this.overlay.querySelector("#rp-p3d"));
        }

        this._openFrame = requestAnimationFrame(() => {
            this._onResize();
            this._openFrame = requestAnimationFrame(() => { this._openFrame = null; this._onResize(); });
            this._wire();
        });
        window.addEventListener("resize", this._rsz);
        window.addEventListener("keydown", this._keyH, true);
        // Comfy's graph shortcuts see the shadow host instead of the focused field.
        this._textClipboardH = event => {
            const target = event.composedPath?.()[0];
            if (!this.overlay?.contains(target) || !target?.closest?.('input,textarea,select,[contenteditable="true"],[contenteditable=""]')) return;
            if (event.type === "keydown" && (!(event.ctrlKey || event.metaKey) || !["KeyA","KeyC","KeyX","KeyV","KeyZ","KeyY"].includes(event.code))) return;
            if (event.type === "keydown" && !event.altKey && ["KeyZ", "KeyY"].includes(event.code)) {
                consumeEditorHistoryShortcut(event, app.extensionManager?.workflow?.activeWorkflow?.changeTracker, { preserveNative: true });
                return;
            }
            event.stopImmediatePropagation();
        };
        for (const type of ["keydown","copy","cut","paste"]) window.addEventListener(type, this._textClipboardH, true);
        this._wireDnD();
    }

    close() {
        clearTimeout(this._snapToastTimer);
        this._snapToastTimer=null;
        this.plan?._stopPan();
        if(this._colorFrame)cancelAnimationFrame(this._colorFrame);
        this._colorFrame=null;
        if (this._openFrame) cancelAnimationFrame(this._openFrame);
        this._openFrame = null;
        if (this._sceneFrame) cancelAnimationFrame(this._sceneFrame);
        if (this.plan?._drawFrame) cancelAnimationFrame(this.plan._drawFrame);
        this.plan?.cancelImageLoad();
        this._planFileReader?.abort();
        this.localization?.dispose();
        this.localization = null;
        window.removeEventListener("resize", this._rsz);
        window.removeEventListener("keydown", this._keyH, true);
        for (const type of ["keydown","copy","cut","paste"]) window.removeEventListener(type, this._textClipboardH, true);
        this.overlay?.querySelector("#rp-p2d")?.removeEventListener("pointermove", this._viewportPointerH);
        this.overlay?.querySelector("#rp-p3d")?.removeEventListener("pointermove", this._viewportPointerH);
        this.overlay?.querySelector("#rp-p2d")?.removeEventListener("pointerleave", this._viewportPointerLeaveH);
        this.overlay?.querySelector("#rp-p3d")?.removeEventListener("pointerleave", this._viewportPointerLeaveH);
        this._resizeObserver?.disconnect();
        this._resizeObserver = null;
        if (this._docDragGuard) {
            document.removeEventListener("dragover", this._docDragGuard, true);
            document.removeEventListener("drop",     this._docDragGuard, true);
            this._docDragGuard = null;
        }
        clearInterval(this._camInt);
        this._disposeRoomInfo?.();
        this._disposeRoomInfo = null;
        this.plan?.furnitureView?.dispose();
        this.vp3d?.dispose();
        (this.mountElement || this.overlay)?.remove();
        if (this.container?.[RP3D_EMBEDDED_EDITOR_KEY] === this) {
            delete this.container[RP3D_EMBEDDED_EDITOR_KEY];
        }
        this.mountElement = null;
        this.shadowRoot = null;
        this._activatePanelMode = null;
        this._libraryInspectorKind = null;
        if (_activeEditor === this) _activeEditor = null;
        if (globalThis[RP3D_ACTIVE_EDITOR_KEY] === this) delete globalThis[RP3D_ACTIVE_EDITOR_KEY];
        this.onClose?.();
    }

    undo() {
        this.vp3d?._end3DDrag();
        if(this.plan){this.plan._historyGesture=false;this.plan._historyCaptured=false;}
        if (!this.plan?.undo()) {
            this._setStatus("Nothing to undo");
            return false;
        }
        this._syncOnboardingHint();
        this._updateApply();
        this._sync3D();
        this._syncInspector(this.plan.selected);
        this._setStatus("Undo");
        return true;
    }

    redo() {
        this.vp3d?._end3DDrag();
        if(this.plan){this.plan._historyGesture=false;this.plan._historyCaptured=false;}
        if (!this.plan?.redo()) {
            this._setStatus("Nothing to redo");
            return false;
        }
        this._syncOnboardingHint();
        this._updateApply();
        this._sync3D();
        this._syncInspector(this.plan.selected);
        this._setStatus("Redo");
        return true;
    }

    _onKey(e) {
        if (e.defaultPrevented || e.isComposing) return;
        // Document-level keyboard events are retargeted to the shadow host.
        // Prefer the original event target, with shadow-local focus as fallback,
        // so dialogs and fields retain their own keyboard behavior.
        const focusedElement = this.shadowRoot?.activeElement || document.activeElement;
        const keyTarget = e.composedPath?.()[0] || (this.overlay?.contains(focusedElement) ? focusedElement : e.target);
        if (keyTarget?.closest?.('dialog, [role="dialog"]')) return;
        const tag = keyTarget?.tagName;
        const clipboardProxy = keyTarget?.classList?.contains("ro-clipboard-proxy");
        const inField = (!clipboardProxy && (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT")) || keyTarget?.isContentEditable;
        const command = e.ctrlKey || e.metaKey;
        const undoShortcut = command && !e.altKey && e.code === "KeyZ" && !e.shiftKey;
        const redoShortcut = command && !e.altKey && !e.shiftKey && e.code === "KeyY";
        if (!inField && command && !e.altKey && e.shiftKey && e.code === "KeyZ") {
            consumeEditorHistoryShortcut(e, app.extensionManager?.workflow?.activeWorkflow?.changeTracker);
            return;
        }
        if (!inField && ((command && ["KeyS", "KeyD"].includes(e.code)) || e.key === "Backspace")) {
            e.preventDefault(); e.stopImmediatePropagation();
            return;
        }
        if (!inField && (undoShortcut || redoShortcut)) {
            consumeEditorHistoryShortcut(e, app.extensionManager?.workflow?.activeWorkflow?.changeTracker);
        }
        if(!inField && this.plan?._furniturePlacement){
            if(e.key==="Enter"||e.key==="Escape"){
                e.preventDefault();e.stopImmediatePropagation();
                if(e.key==="Enter"){if(!e.repeat)this.plan._finishFurniturePlacement();}
                else {this.plan._cancelFurniturePlacement();this._activateTool("select");this.plan.draw();}
                return;
            }
        }
        if (!inField && this.plan?._furniturePlacement && (undoShortcut || redoShortcut)) return;
        if (!inField && ["kitchen","wardrobe","cabinet"].includes(this.plan?.tool) && this.plan._furniturePath.length) {
            if (e.key === "Enter") { e.preventDefault(); e.stopImmediatePropagation(); if(!e.repeat)this.plan._advanceFurniturePath(); this.vp3d?.transform?.showPreview(null); return; }
            if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); this.plan.cancelDrag(); this._activateTool("select"); this.vp3d?.transform?.showPreview(null); return; }
        }
        if(!inField && ["floor","ceiling"].includes(this.plan?.tool) && this.plan._slabPath.length){
            if(e.key==="Enter" || e.key==="Escape" || undoShortcut){
                e.preventDefault();e.stopImmediatePropagation();
                if(e.key==="Enter")this.plan._finishSlabPath();
                else if(e.key==="Escape"){this.plan.cancelDrag();this._activateTool("select");this.vp3d?.transform?.showPreview(null);}
                else {this.plan._slabPath.pop();this.plan.draw();}
                return;
            }
        }
        if (undoShortcut || redoShortcut) {
            if (inField) return;
            if(undoShortcut&&this.plan?._furniturePath?.length){if(this.plan._choosingFurnitureSide)this.plan._choosingFurnitureSide=false;else this.plan._furniturePath.pop();this.plan.draw();return;}
            if (undoShortcut) this.undo();
            else this.redo();
            return;
        }
        // `event.key` changes with RU/EN layout; `event.code` is the physical
        // key, which makes Room 3D shortcuts match the compositor behavior.
        const key = ({
            KeyS: "s", KeyW: "w", KeyA: "a",
            KeyR: "r", KeyC: "c", KeyZ: "z",
        })[e.code] || (e.key || "").toLowerCase();
        if (e.altKey && key === "w") {
            if (inField) return;
            e.preventDefault();
            if (this._hoveredViewport) {
                this._toggleViewport(this._hoveredViewport);
            } else {
                this._setStatus("Alt+W: наведите курсор на 2D или 3D viewport");
            }
        } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !inField && key === "s") {
            e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)this._togglePlanSnap();
        } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !inField && key === "a") {
            e.preventDefault();
            this._activateTool("select");
            this._setStatus("Select");
        } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !inField && key === "w") {
            e.preventDefault();
            this._activateTool("move");
            this._setStatus("Move");
        } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !inField && key === "r") {
            e.preventDefault();
            this._activateTool("rotate");
            this._setStatus("Rotate");
        } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !inField && key === "c") {
            e.preventDefault();
            if (!this._hideCameraList()) this._requestCameraView();
        } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !inField && key === "z") {
            e.preventDefault();
            this._fitActiveViewport();
        } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopImmediatePropagation();
            this._hideInlineColorPicker();
            if (inField) keyTarget.blur();
            // A mouse-clicked tool button keeps native focus after its active
            // state is cleared, exposing the browser's white focus ring. ESC
            // is an explicit cancel action, so release that focus while
            // leaving keyboard focus styles intact for normal Tab navigation.
            if (this.overlay?.contains(focusedElement) && typeof focusedElement?.blur === "function") {
                focusedElement.blur();
            }
            this._hideCameraList();
            this.plan.cancelDrag();
            this._clearSelection();
            this.vp3d?.transform?.showPreview(null);
            this._activateTool("select");
            this._setStatus("Select");
        } else if (e.key === "Delete" && !inField) {
            e.preventDefault();
            if (this.plan.deleteSelected()) {
                this._updateApply();
                this._sync3D();
                this._setStatus("Выбранный объект удалён");
            }
        }
    }

    _clearSelection() {
        if (this.vp3d?._drag3d) this.vp3d._end3DDrag();
        if (this.plan?._moveDrag || this.plan?._rotateDrag || this.plan?._openingResizeDrag) {
            this.plan.cancelDrag();
            this._sync3D();
        }
        this.plan?.setSelection(null, true);
        this.vp3d?.setSelection(null);
        this._syncInspector(null, true);
        this._setStatus("Selection cleared");
    }

    _fitActiveViewport() {
        const viewport = this._hoveredViewport || this._lastViewport;
        const fitted = viewport === "3d" ? this.vp3d?.fit(true) : this.plan?.fit(true);
        this._syncViewModeButton();
        this._setStatus(fitted ? `${viewport.toUpperCase()} fit` : `Nothing to fit in ${viewport.toUpperCase()}`);
    }

    _selectObject(sel, source = "ui") {
        if (source !== "2d") this.plan?.setSelection(sel, true);
        if (source !== "3d") this.vp3d?.setSelection(sel);
        if (this.plan?._interactive3D) return;
        this._showSelectionPanel(sel);
        this._syncInspector(sel, true);
        this.updateOutputDimensionsBadge?.();
        if (!sel) {
            this._activateTool("select");
            this._setStatus("Selection cleared");
            return;
        }
        const label = sel?.type === "camera" ? "Camera"
                    : sel?.type === "furniture" ? (this.plan?.furniture?.[sel.index]?.label || "Object")
                    : sel?.type === "ceiling" ? "Ceiling"
                    : sel?.type === "floor" ? "Floor"
                    : sel?.type === "wall" ? "Wall"
                    : sel?.type === "door" ? "Door"
                    : sel?.type === "hole" ? "Hole"
                    : sel?.type === "window" ? "Windows"
                    : sel?.type === "angleWindow" ? "Window Angle"
                    : sel?.type === "cornerCut" ? "Corner opening"
                    : null;
        if (label) this._setStatus(`${label} selected`);
    }

    _showSelectionPanel(sel) {
        this._libraryInspectorKind = null;
        if (!this._selectionExists(sel)) return;
        const tool = sel.type === "furniture" ? this.plan.furniture[sel.index].kind
            : ({wall:"draw",floor:"floor",ceiling:"ceiling",window:"window",angleWindow:"window",door:"door",hole:"hole",cornerCut:"hole",camera:"camera"})[sel.type];
        if (!tool) return;
        const page = sel.type === "furniture" ? "furniture" : sel.type === "camera" ? "camera" : "tools";
        this._libraryInspectorKind = sel.type === "furniture" ? tool : "";
        const colorsOpen = this.overlay.querySelector('button[data-rp-panel-mode="display"][aria-selected="true"]');
        if (!colorsOpen) this._activatePanelMode?.(page);
        // Highlight the object's category without enabling its placement tool.
        for (const id of [...Object.keys(ROOM_TOOL_ICONS), "camera", "tv", "rug"]) {
            this.overlay.querySelector(`#rp-tool-${id}`)?.classList.toggle("rp-active", id === tool);
        }
    }

    _selectionExists(sel) {
        if (!sel || !this.plan) return false;
        const list = sel.type === "camera" ? this.plan.cameras
                   : sel.type === "wall" ? this.plan.wallRects
                   : sel.type === "floor" ? this.plan.floorRects
                   : sel.type === "ceiling" ? this.plan.ceilingRects
                   : sel.type === "door" ? this.plan.doorRects
                   : sel.type === "hole" ? this.plan.holeRects
                   : sel.type === "window" ? this.plan.windowRects
                   : sel.type === "angleWindow" ? this.plan.angleWindowPolys
                   : sel.type === "cornerCut" ? this.plan.cornerCutPolys
                   : sel.type === "furniture" ? this.plan.furniture
                   : null;
        return Array.isArray(list) && sel.index >= 0 && sel.index < list.length;
    }

    _syncInspector(sel = this.plan?.selected, followSelection = false) {
        this._syncPaletteSelection(sel, followSelection);
        if (!sel) this._libraryInspectorKind = null;
        const ceilingPanel = this.overlay?.querySelector("#rp-selected-tools");
        const cameraPanel = this.overlay?.querySelector("#rp-camera-tools");
        if (ceilingPanel) ceilingPanel.style.display = "flex";
        if (cameraPanel) cameraPanel.style.display = "flex";
        this._syncCameraInspector(sel?.type === "camera" ? (sel.index || 0) : -1);
        this._syncObjectPosition();
        this._syncFloorInspector(sel);
        this._syncBoxInspector();
        this._syncLibraryInspector();
        this._syncFurnitureSizeInspector("table", "#rp-table-tools", "#rp-table");
        this._syncFurnitureSizeInspector("sofa", "#rp-sofa-tools", "#rp-sofa");
        this._syncFurnitureSizeInspector("bed", "#rp-bed-tools", "#rp-bed");
        this._syncFloorInspector(this.plan.selected);
        this._syncKitchenInspector();
        this._syncWardrobeInspector();this._syncWardrobeInspector("cabinet");
    }

    _syncFloorInspector(sel = this.plan?.selected) {
        if (!this.overlay || !this.plan) return;
        const panel = this.overlay.querySelector("#rp-floor-tools");
        if (!panel) return;
        const show = sel?.type === "floor" || this.plan.tool === "floor";
        panel.style.display = show ? "flex" : "none";
        const selectedFloor = sel?.type === "floor" ? this.plan.floorRects[sel.index] : null;
        const current = selectedFloor?.pattern || this.plan.floorPattern || "chevron";
        const direction = Number.isFinite(selectedFloor?.direction)
            ? selectedFloor.direction
            : (this.plan.floorDirection || 0);
        panel.querySelectorAll("[data-floor-pattern]").forEach(btn =>
            btn.classList.toggle("rp-active", btn.dataset.floorPattern === current));
        panel.querySelectorAll("[data-floor-direction]").forEach(btn =>
            btn.classList.toggle("rp-active", Number(btn.dataset.floorDirection) === direction));
    }

    _syncBoxInspector() {
        if (!this.overlay || !this.plan) return;
        const dims = this.plan.getSelectedBoxDimensions?.();
        const q = sel => this.overlay.querySelector(sel);
        const panel = q("#rp-box-tools");
        const show = !!dims || ["box","cylinder","poster"].includes(this.plan.tool);
        if (panel) panel.style.display = show ? "flex" : "none";
        if (dims) {
            q("#rp-box-w").value = String(dims.w);
            q("#rp-box-d").value = String(dims.d);
            q("#rp-box-h").value = String(dims.h);
        } else if(this.plan.tool==="poster") {
            for(const axis of ["w","d","h"])q(`#rp-box-${axis}`).value=String(this.plan.furnitureDefaults.poster[axis]);
        } else {
            const h = this.plan.boxDefaultHeight || 1000;
            if (!q("#rp-box-h").matches(":focus")) q("#rp-box-h").value = String(h);
        }
    }

    _apply3DPose(tr) {
        const p=this.plan, sel=p.selected, origin=this._transformOrigin, sc=p.mmPerPx??1;
        if (!sel || !Number.isFinite(origin?.x)) return;
        if (p._interactiveSnapshotPending) { p._snapshot(); p._interactiveSnapshotPending=false; }
        const x=(tr.position[0]*1000+origin.x)/sc, y=(tr.position[2]*1000+origin.y)/sc;
        const obj=sel.type==="camera"?p.cameras[sel.index]:sel.type==="furniture"?p.furniture[sel.index]:null;
        if (obj) {
            const euler=new _THREE.Euler().setFromQuaternion(new _THREE.Quaternion().fromArray(tr.quaternion),sel.type==="camera"?"YZX":"YXZ");
            obj.angle=-euler.y||0;
            obj.pitch=sel.type==="camera"?euler.z:euler.x;
            obj.roll=sel.type==="camera"?euler.x:euler.z;
            if(sel.type==="camera") Object.assign(obj,{x,y,height:Math.max(0,Math.round(tr.position[1]*1000))});
            else {
                const dx=x-(obj.x1+obj.x2)/2,dy=y-(obj.y1+obj.y2)/2;
                obj.x1+=dx;obj.x2+=dx;obj.y1+=dy;obj.y2+=dy;
                obj.z=Math.max(0,Math.round((tr.position[1]-(tr.pivot||0))*1000));
                if(obj.kind==="chandelier")obj.ceilingOffset=Math.max(0,(p.ceilingHeight||2600)-obj.height-obj.z);
            }
        } else {
            const center=p._selectionCenter(sel);
            if(center){
                let dx=x-center.x,dy=y-center.y;
                if(["floor","ceiling"].includes(sel.type)){
                    const camera=this.vp3d._activeCamera(),distance=camera.position.distanceTo(this.vp3d.transform.proxy.position);
                    const viewHeight=camera.isOrthographicCamera ? (camera.top-camera.bottom)/camera.zoom : 2*distance*Math.tan(camera.fov*Math.PI/360);
                    const threshold=14*viewHeight/Math.max(1,this.vp3d.canvas.clientHeight)*1000/sc;
                    const axis=this.vp3d.transform.control.axis;
                    ({dx,dy}=p._snapSlabMove(dx,dy,axis === "X" ? "x" : axis === "Z" ? "y" : "free",threshold));
                }
                p._translateSelected(dx,dy);
            }
        }
        p.draw();this._sync3D();
    }

    _worldToPlan(point) {
        const sc=this.plan.mmPerPx??1, center=this.plan._sceneOrigin();
        const origin=this.vp3d._scene?.origin || {x:center.x*sc,y:center.y*sc};
        return {x:(point.x*1000+origin.x)/sc,y:(point.z*1000+origin.y)/sc};
    }

    _makePlacementDraggable(button, descriptor) {
        button.draggable=true;
        button.addEventListener("dragstart", e=>{
            this._dragPlacement=descriptor;
            e.dataTransfer.effectAllowed="copy";
            e.dataTransfer.setData("application/x-rms-room-object",JSON.stringify(descriptor));
            e.stopPropagation();
        });
        button.addEventListener("dragend",()=>{this._dragPlacement=null;if(!this.plan._furniturePlacement)this.vp3d?.transform?.showPreview(null);});
    }

    _placementPreview(descriptor) {
        const group=new _THREE.Group(),p=this.plan,kind=descriptor.kind;
        if(kind==="camera") { const camera=p._cameraDraftAt({x:0,y:0});if(descriptor.facing)camera.angle=0;this.vp3d._addCameraObjects(group,[camera]);return group; }
        const entry=furnitureCatalog.find(e=>e.id===(descriptor.modelId||p.libraryFurniture(kind)?.modelId)&&e.kind===kind);
        const defaults=p.libraryFurniture(kind)||p.furnitureDefaults[kind]||{w:600,d:600,h:p.boxDefaultHeight||1000};
        const dims=descriptor.modelId&&descriptor.modelId!==defaults.modelId?furnitureDimensions(entry):defaults;
        let obj={...defaults,kind,modelId:entry?.id,x1:-dims.w/2,x2:dims.w/2,y1:-dims.d/2,y2:dims.d/2,height:dims.h,z:kind==="tv"?900:(defaults.z||0),angle:0,...descriptor.object};
        if(kind==="kitchen"||kind==="wardrobe"||kind==="cabinet") {
            const settings=p[`${kind}Defaults`],island=entry?.id==="kitchen-new-3",depth=settings[`${kind}Depth`],side=settings[`${kind}Side`];
            Object.assign(obj,settings,{height:kind!=="kitchen"?settings.height:island||!settings.upperEnabled?settings.lowerTop:settings.upperTop});
            if(!island)Object.assign(obj,{y1:-depth/2,y2:depth/2,[`${kind}Path`]:[{x:-dims.w/2,y:-side*depth/2},{x:dims.w/2,y:-side*depth/2}]});
            Object.assign(obj,descriptor.object);
        }
        if(kind==="chandelier")obj.z=(p.ceilingHeight||2600)-(obj.ceilingOffset??200)-obj.height;
        this.vp3d._addFurnitureObjects(group,[obj],_THREE.MeshBasicMaterial,null);
        if(descriptor.facing){
            const arrow=new _THREE.ArrowHelper(new _THREE.Vector3(0,0,1),new _THREE.Vector3(0,(obj.height+(obj.z||0))*.001+.06,0),Math.max(.4,dims.d*.0005+.25),0x7fc98a,.12,.08);
            group.add(arrow);
        }
        return group;
    }

    _dropIn3D(descriptor, point) {
        if(!point || !descriptor || !["camera","box","cylinder",...Object.keys(RP3D_FURNITURE_PRESETS)].includes(descriptor.kind))return;
        const p=this.plan,kind=descriptor.kind,ip=this._worldToPlan(point),sc=p.mmPerPx??1;
        const entry=descriptor.modelId?furnitureCatalog.find(e=>e.id===descriptor.modelId&&e.kind===kind):null;
        if(descriptor.modelId&&!entry)return;
        if(kind === "camera" || RP3D_FACING_KINDS.has(kind)){
            if(entry){const current=p.libraryFurniture(kind);p.libraryDefaults[kind]=entry.id===current?.modelId?{...current}:{modelId:entry.id,label:entry.name,...furnitureOptions(entry),...furnitureDimensions(entry)};}
            this._activateTool(kind);p._beginFurniturePlacement(kind,ip);return;
        }
        p._historyGesture=false;p._snapshot();p._historyGesture=true;p._historyCaptured=true;
        // A catalogue drop adds a new object; it never changes the currently selected model.
        if(entry) {
            const current=p.libraryFurniture(kind);
            p.libraryDefaults[kind]=entry.id===current?.modelId?{...current}:{modelId:entry.id,label:entry.name,...furnitureOptions(entry),...furnitureDimensions(entry)};
        }
        this._activateTool(kind);
        if(kind==="wardrobe"||kind==="cabinet"||(kind==="kitchen"&&p.libraryFurniture(kind).modelId!=="kitchen-new-3")) {
            const width=p.libraryFurniture(kind).w/sc;
            const settings=p[`${kind}Defaults`],y=ip.y-settings[`${kind}Side`]*settings[`${kind}Depth`]/sc/2;
            p._furniturePath=[{x:ip.x-width/2,y},{x:ip.x+width/2,y}];p._finishFurniturePath();
        } else if(kind==="box"||kind==="cylinder"||kind==="poster"||kind==="rug"||kind==="kitchen") {
            const dims=p.libraryFurniture(kind)||p.furnitureDefaults[kind]||{w:600,d:600};
            p._pendingRect={x1:ip.x-dims.w/sc/2,x2:ip.x+dims.w/sc/2,y1:ip.y-dims.d/sc/2,y2:ip.y+dims.d/sc/2,type:kind};p._onUp({button:0,from3D:true});
        } else p.addFurnitureAt(kind,ip);
        p._historyGesture=false;
        this._activateTool("move");this._selectObject(p.selected,"3d");p.draw();this._sync3D();
    }

    _placeIn3D(stage, point, event) {
        const p=this.plan,v=this.vp3d,tool=p.tool;
        if(stage==="cancel") {p._pendingRect=null;if(!p._furniturePlacement)v.transform.showPreview(null);p.draw();return true;}
        const supported=tool==="camera"||tool==="box"||tool==="cylinder"||!!RP3D_FURNITURE_PRESETS[tool];
        if(!supported||!point) {v.transform.showPreview(null);return false;}
        const ip=this._worldToPlan(point),cp=p._img2c(ip.x,ip.y),rect=p.el.getBoundingClientRect();
        const e={clientX:rect.left+cp.x,clientY:rect.top+cp.y,button:0,detail:1,from3D:true,preventDefault(){},stopPropagation(){}};
        const rectangle=tool==="box"||tool==="cylinder"||tool==="poster"||tool==="rug"||(tool==="kitchen"&&p.libraryFurniture(tool).modelId==="kitchen-new-3");
        if(stage==="down") {if(rectangle)p._onDown(e);return true;}
        if(stage==="up") {
            if(rectangle){p._onMove(e);p._onUp(e);}
            else if(v._pd&&Math.hypot(event.clientX-v._pd.x,event.clientY-v._pd.y)<=4) p._onClick(e);
            if(!p._furniturePlacement)v.transform.showPreview(null);return true;
        }
        p._onMove(e);
        if(p._furniturePlacement)return true;
        let descriptor={kind:tool},at=point.clone();
        const sc=p.mmPerPx??1,origin=v._scene?.origin||p._sceneOrigin();
        if(p._pendingRect) {
            const r=p._pendingRect,w=Math.abs(r.x2-r.x1)*sc,d=Math.abs(r.y2-r.y1)*sc;
            descriptor.object={x1:-w/2,x2:w/2,y1:-d/2,y2:d/2,...(tool==="box"?{height:100}:{})};
            at.set(((r.x1+r.x2)/2*sc-origin.x)*.001,0,((r.y1+r.y2)/2*sc-origin.y)*.001);
        } else if((tool==="kitchen"||tool==="wardrobe"||tool==="cabinet")&&!rectangle) {
            if(!p._furniturePath.length){v.transform.showPreview(null);return true;}
            const path=(p._choosingFurnitureSide?p._furniturePath:[...p._furniturePath,p._snapEdges(ip)]).map(q=>({x:q.x*sc,y:q.y*sc})),settings={...p[`${tool}Defaults`]};
            if(p._choosingFurnitureSide)settings[`${tool}Side`]=p._furnitureSide;
            try {
                const b=kitchenBounds(kitchenFootprint(path,settings[`${tool}Depth`],settings[`${tool}Side`]));
                const x=(b.x1+b.x2)/2,y=(b.y1+b.y2)/2;
                descriptor.object={...settings,[`${tool}Path`]:path.map(q=>({x:q.x-x,y:q.y-y})),x1:b.x1-x,x2:b.x2-x,y1:b.y1-y,y2:b.y2-y,height:tool!=="kitchen"?settings.height:settings.upperEnabled?settings.upperTop:settings.lowerTop};
                at.set((x-origin.x)*.001,0,(y-origin.y)*.001);
            }catch{v.transform.showPreview(null);return true;}
        }
        v.transform.showPreview(descriptor,at);return true;
    }

    _cameraTopView() {
        const p=this.plan,index=p.selected?.type==="camera"?p.selected.index:this.vp3d._activeCameraIndex||0,cam=p.cameras[index];
        if(!cam)return;
        const points=[...p.polygon,...p.wallRects.flatMap(r=>[{x:r.x1,y:r.y1},{x:r.x2,y:r.y2}]),...p.floorRects.flatMap(r=>[{x:r.x1,y:r.y1},{x:r.x2,y:r.y2}]),...p.furniture.flatMap(r=>[{x:r.x1,y:r.y1},{x:r.x2,y:r.y2}])];
        const sc=p.mmPerPx??1;
        const xs=points.map(q=>q.x),ys=points.map(q=>q.y);
        const x1=points.length?Math.min(...xs):cam.x-2000/sc,x2=points.length?Math.max(...xs):cam.x+2000/sc;
        const y1=points.length?Math.min(...ys):cam.y-2000/sc,y2=points.length?Math.max(...ys):cam.y+2000/sc;
        const tan=Math.tan(rp3dFocalToFov(cam.focal||25,cam.aspect||"16:9")*Math.PI/360),aspect=rp3dCameraSize(cam.aspect).aspect;
        p._snapshot();
        Object.assign(cam,{x:(x1+x2)/2,y:(y1+y2)/2,angle:-Math.PI/2,pitch:-Math.PI/2,roll:0,height:Math.round(Math.max(1000,Math.max((x2-x1)*sc/aspect,(y2-y1)*sc)/2/tan*1.1+(this.vp3d._wallH||2600)))});
        this._selectObject({type:"camera",index},"ui");p.draw();this._sync3D();this._setViewMode("camera");
    }

    _syncLibraryInspector() {
        if (!this.plan || !this.overlay) return;
        const q = selector => this.overlay.querySelector(selector), panel=q("#rp-library-settings");
        if (!panel) return;
        const selected=this.plan.selected?.type==="furniture"?this.plan.furniture[this.plan.selected.index]:null;
        const placement=furnitureCatalog.some(e=>e.kind===this.plan.tool);
        const kind=this._libraryInspectorKind ?? (placement?this.plan.tool:selected?.kind);
        const entries=furnitureCatalog.filter(e=>e.kind===kind);
        panel.hidden=!entries.length;
        if (!entries.length) return;
        panel.dataset.kind=kind;
        const obj=selected?.kind===kind?selected:this.plan.libraryFurniture(kind);
        const choices=q("#rp-library-models");
        if(choices.dataset.kind!==kind){
            choices.dataset.kind=kind;
            const images=furnitureThumbnails(entries);
            choices.replaceChildren(...entries.map((entry,i)=>{
                const button=document.createElement("button");button.type="button";button.className="rp-library-choice";
                button.dataset.modelId=entry.id;button.setAttribute("aria-label",entry.name);
                this._makePlacementDraggable(button, {kind, modelId:entry.id});
                const image=document.createElement("img");image.src=images[i];image.alt="";
                const name=document.createElement("span");name.textContent=entry.name.replace(/^\d+ · /,"");
                button.append(image,name);
                button.addEventListener("click",()=>{this.plan.setLibraryFurniture(kind,"modelId",entry.id);this._syncInspector();});
                return button;
            }));
        }
        choices.querySelectorAll("button").forEach(button=>{
            const active=button.dataset.modelId===obj?.modelId;
            button.classList.toggle("rp-active",active);button.setAttribute("aria-pressed",String(active));
        });
        const entry=entries.find(e=>e.id===obj?.modelId), options=entry?furnitureOptions(entry,obj):{};
        panel.querySelectorAll("[data-library-option]").forEach(label=>label.hidden=label.dataset.libraryOption!==kind||!entry);
        for (const key of ["corner","bedSize"]) q(`#rp-library-${key}`).value=options[key]??"";
        for(const key of ["sections","cornerRadius","ceilingOffset"]){
            const input=q(`#rp-library-${key}`),slider=q(`#rp-library-${key}-scrub`);
            input.disabled=slider.disabled=!entry;
            let value=options[key]||0;
            if(key==="cornerRadius"&&kind==="rug"){
                const sc=this.plan.mmPerPx??1,limit=Math.floor(obj?.x1===undefined?Math.min(obj.w,obj.d)/2:Math.min(Math.abs(obj.x2-obj.x1),Math.abs(obj.y2-obj.y1))*sc/2);
                input.max=slider.max=String(limit);value=Math.min(Math.round(value),limit);
            }
            if(!input.matches(":focus"))input.value=String(value);
            if(key!=="ceilingOffset") {
                slider.value=String(value);
                rp3dSyncSliderFill(slider);
            }
        }
        const sc=this.plan.mmPerPx??1;
        for(const key of ["w","d","h"]) {
            const input=q(`#rp-library-${key}`);input.disabled=!entry;
            input.closest("label").hidden=(key==="d"&&!!entry?.footprintRatio)||kind==="wardrobe"||kind==="cabinet"||(kind==="kitchen"&&(obj?.modelId!=="kitchen-new-3"||key==="h"));
            const dimensionName=key==="w"?(entry?.round?"Diameter":"Width"):key==="d"?"Depth":"Height";
            input.closest("label").querySelector("span").textContent=dimensionName;
            input.setAttribute("aria-label",`Furniture ${dimensionName.toLowerCase()}`);
            q(`#rp-library-${key}-scrub`).setAttribute("aria-label",`Adjust furniture ${dimensionName.toLowerCase()}`);
            if(entry)input.min=String(furnitureMinimums(entry,obj)[key]);
            const value=obj?.x1===undefined?obj?.[key]:(key==='h'?obj.height:Math.abs(key==='w'?obj.x2-obj.x1:obj.y2-obj.y1)*sc);
            if (!input.matches(":focus")) input.value=Math.round(value||0);
            q(`#rp-library-${key}-scrub`).disabled=!entry;
        }
    }

    _syncFurnitureSizeInspector(kind, panelSelector, inputPrefix) {
        if (!this.overlay || !this.plan) return;
        const q = sel => this.overlay.querySelector(sel);
        const dims = this.plan.getSelectedFurnitureDimensions?.(kind);
        const panel = q(panelSelector);
        const picked = this.plan.selected?.type === "furniture" ? this.plan.furniture[this.plan.selected.index] : null;
        const active = !picked?.modelId && (dims?.active || (this.plan.tool === kind && !this.plan.libraryFurniture(kind)));
        if (panel) panel.style.display = active ? "flex" : "none";
        if (!dims) return;
        const w = q(`${inputPrefix}-w`);
        const d = q(`${inputPrefix}-d`);
        const h = q(`${inputPrefix}-h`);
        if (w && !w.matches(":focus")) w.value = String(dims.w);
        if (d && !d.matches(":focus")) d.value = String(dims.d);
        if (h && !h.matches(":focus")) h.value = String(dims.h);
    }

    _syncWardrobeInspector(cabinetKind="wardrobe") {
        if (!this.overlay || !this.plan) return;
        const selected=this.plan.selected?.type==="furniture"?this.plan.furniture[this.plan.selected.index]:null;
        const obj=selected?.kind===cabinetKind?selected:this.plan[`${cabinetKind}Defaults`];
        const panel=this.overlay.querySelector(`#rp-${cabinetKind}-tools`);
        if(!panel)return;
        const kind=this._libraryInspectorKind ?? (furnitureCatalog.some(e=>e.kind===this.plan.tool)?this.plan.tool:selected?.kind);
        panel.style.display=kind===cabinetKind?"flex":"none";
        for(const [key,id] of [[`${cabinetKind}Depth`,"depth"],["height","height"],[`${cabinetKind}Side`,"side"],[`${cabinetKind}Modules`,"modules"]]){
            const input=panel.querySelector(`#rp-${cabinetKind}-${id}`);
            if(!input.matches(":focus"))input.value=String(obj[key]);
        }
        const modules=panel.querySelector(`#rp-${cabinetKind}-modules`),scrub=panel.querySelector(`#rp-${cabinetKind}-modules-scrub`);
        modules.min=Math.min(12,Math.max(2,(obj[`${cabinetKind}Path`]?.length||2)-1));
        scrub.min=modules.min;scrub.value=modules.value;
        rp3dSyncSliderFill(scrub);
    }

    _syncKitchenInspector() {
        if (!this.overlay || !this.plan) return;
        const q = sel => this.overlay.querySelector(sel);
        const vals = this.plan.getSelectedKitchenHeights?.();
        if (!vals) return;
        q("#rp-kit-lower").value = String(vals.lowerTop);
        q("#rp-kit-upper-b").value = String(vals.upperBottom);
        q("#rp-kit-upper-t").value = String(vals.upperTop);
        const selected=this.plan.selected?.type === "furniture" ? this.plan.furniture[this.plan.selected.index] : null;
        const kind=this._libraryInspectorKind ?? (furnitureCatalog.some(e=>e.kind===this.plan.tool)?this.plan.tool:selected?.kind);
        const show = kind === "kitchen";
        const obj=vals.active?selected:this.plan.kitchenDefaults;
        const island=(vals.active?selected.modelId:this.plan.libraryFurniture("kitchen").modelId)==="kitchen-new-3";
        q("#rp-kit-help").textContent=island?"Island: drag a rectangle on the plan":"Click along the wall; Enter to choose the side";
        q("#rp-kit-depth").value=obj.kitchenDepth||600;
        q("#rp-kit-side").value=String(obj.kitchenSide||1);
        q("#rp-kit-modules").value=obj.kitchenModules||6;
        q("#rp-kit-modules").min=Math.min(12,Math.max(2,(obj.kitchenPath?.length||2)-1));
        q("#rp-kit-modules-scrub").min=q("#rp-kit-modules").min;
        q("#rp-kit-modules-scrub").value=q("#rp-kit-modules").value;
        rp3dSyncSliderFill(q("#rp-kit-modules-scrub"));
        q("#rp-kit-upper-enabled").checked=obj.upperEnabled!==false;
        for(const id of ["#rp-kit-depth","#rp-kit-side","#rp-kit-upper-enabled"])q(id).closest(".rp-kitchen-row,.rp-box-dim").hidden=island;
        for(const id of ["#rp-kit-upper-b","#rp-kit-upper-t"])q(id).closest(".rp-box-dim").hidden=island||obj.upperEnabled===false;
        const panel = q("#rp-kitchen-tools");
        if (panel) panel.style.display = show ? "flex" : "none";
    }

    _syncObjectPosition() {
        if (!this.overlay || !this.plan) return;
        const pos = this.plan.getSelectedObjectPosition();
        const q = sel => this.overlay.querySelector(sel);
        q("#rp-object-pos-title").textContent = pos ? "Object Position" : "Object Position";
        for (const axis of ["x", "y", "z"]) {
            const input = q(`#rp-op-${axis}`);
            if (!input) continue;
            const scrub = q(`#rp-op-${axis}-scrub`);
            const enabled = !!pos && (axis !== "z" || ["camera", "furniture"].includes(this.plan.selected?.type));
            input.value = String(pos?.[axis] ?? 0);
            input.disabled = !enabled;
            if (scrub) scrub.disabled = !enabled;
        }
    }

    _syncCameraInspector(index) {
        const cam = index >= 0 ? this.plan?.cameras?.[index] : null;
        if (!this.overlay) return;
        const q = sel => this.overlay.querySelector(sel);
        const panel = q("#rp-camera-tools");
        panel?.classList.toggle("rp-camera-disabled", !cam);
        if(q("#rp-camera-top"))q("#rp-camera-top").disabled=!cam;
        if (!cam) {
            q("#rp-cam-res").textContent = "No camera selected";
            panel?.querySelectorAll("[data-aspect],[data-focal]").forEach(btn => {
                btn.classList.remove("rp-active");
                btn.disabled = true;
            });
            return;
        }
        q("#rp-fov").value = String(Math.round(cam.height ?? 1200));
        this.plan.cameraDefaultHeight = parseInt(q("#rp-fov").value) || 1200;
        panel?.querySelectorAll("[data-aspect],[data-focal]").forEach(btn => btn.disabled = false);
        panel?.querySelectorAll("[data-aspect]").forEach(btn =>
            btn.classList.toggle("rp-active", btn.dataset.aspect === (cam.aspect || "16:9")));
        panel?.querySelectorAll("[data-focal]").forEach(btn =>
            btn.classList.toggle("rp-active", parseInt(btn.dataset.focal) === (cam.focal || 25)));
        const size = rp3dCameraSize(cam.aspect || "16:9");
        q("#rp-cam-res").textContent = `${size.width}x${size.height}`;
    }

    _hideCameraList() {
        const panel = this.overlay?.querySelector("#rp-camera-list");
        if (!panel || panel.style.display !== "flex") return false;
        panel.style.display = "none";
        return true;
    }

    _showCameraList() {
        const panel = this.overlay?.querySelector("#rp-camera-list");
        const list = this.overlay?.querySelector("#rp-camera-list-items");
        if (!panel || !list) return;
        list.innerHTML = "";
        const cameras = this.plan?.cameras || [];
        if (!cameras.length) {
            const empty = document.createElement("div");
            empty.className = "rp-cam-empty";
            empty.textContent = "No cameras";
            list.appendChild(empty);
        } else {
            cameras.forEach((cam, index) => {
                const size = rp3dCameraSize(cam.aspect || "16:9");
                const item = document.createElement("button");
                item.className = "rp-cam-item";
                item.type = "button";
                const title = document.createElement("span");
                title.textContent = `CAM ${index + 1}`;
                const details = document.createElement("small");
                details.textContent = `${cam.aspect || "16:9"} · ${cam.focal || 25}mm · ${size.width}x${size.height}`;
                item.append(title, details);
                const showCamera = () => {
                    this._showCameraView(index);
                    this._hideCameraList();
                    this._setStatus(`Camera view: CAM ${index + 1}`);
                };
                item.addEventListener("click", showCamera);
                item.addEventListener("contextmenu", e => {
                    e.preventDefault();
                    showCamera();
                });
                list.appendChild(item);
            });
        }
        panel.style.display = "flex";
    }

    _setPlanStatus(message) {
        this._setStatus(message);
        const status = this.overlay?.querySelector('#rp-plan-status');
        if (status) {
            status.textContent = message;
            status.hidden = !message;
        }
    }

    _togglePlanSnap() {
        const input=this.overlay.querySelector("#rp-plan-snap");
        input.checked=!this.plan.snapEnabled;
        input.dispatchEvent(new Event("change",{bubbles:true}));
    }

    _showSnapToast() {
        const viewport=this.overlay?.querySelector(".rp-vp");
        if(!viewport)return;
        let toast=viewport.querySelector("#rp-snap-toast");
        if(!toast){
            toast=document.createElement("div");toast.id="rp-snap-toast";
            toast.setAttribute("role","status");toast.setAttribute("aria-live","polite");
            toast.innerHTML=`${phosphorIcon("magnet",16)}<span data-no-i18n></span>`;
            viewport.append(toast);
        }
        toast.classList.toggle("rp-snap-on",this.plan.snapEnabled);
        toast.querySelector("span").textContent=translate(this.plan.snapEnabled?"Snapping enabled":"Snapping disabled");
        toast.hidden=false;
        clearTimeout(this._snapToastTimer);
        this._snapToastTimer=setTimeout(()=>{toast.hidden=true;this._snapToastTimer=null;},1500);
    }

    _activateTool(id) {
        const selected = this.plan.selected;
        const furnitureTool = Object.hasOwn(RP3D_FURNITURE_PRESETS, id) || id === "box" || id === "cylinder";
        if (furnitureTool && selected && (selected.type !== "furniture" || this.plan.furniture[selected.index]?.kind !== id)) {
            this._clearSelection();
        }
        this._libraryInspectorKind = null;
        this.plan.onBoxDraft?.(null);
        this.plan.setTool(id);
        this.vp3d?.setTool(id);
        this._syncFloorInspector();
        ["select", "move", "rotate", "scale", "draw", "floor", "ceiling", "window", "door", "hole", "camera", "chair", "armchair", "cabinet", "wardrobe", "shelf", "table", "sofa", "bed", "coffeeTable", "box", "cylinder", "kitchen", "tv", "rug", "floorLamp", "tableLamp", "chandelier", "poster"].forEach(t =>
            this.overlay.querySelector(`#rp-tool-${t}`)?.classList.toggle("rp-active", t === id));
        this._updateApply();
        this._syncBoxInspector();
        this._syncLibraryInspector();
        this._syncFurnitureSizeInspector("table", "#rp-table-tools", "#rp-table");
        this._syncFurnitureSizeInspector("sofa", "#rp-sofa-tools", "#rp-sofa");
        this._syncFurnitureSizeInspector("bed", "#rp-bed-tools", "#rp-bed");
        this._syncKitchenInspector();
        this._syncWardrobeInspector();this._syncWardrobeInspector("cabinet");
    }

    _updateApply() {
        // Legacy Apply button removed: tools commit directly on mouse up.
    }

    _loadPlanFile(file) {
        this._planFileReader?.abort();
        const reader = new FileReader();
        this._planFileReader = reader;
        reader.onload = () => {
            this._planFileReader = null;
            if (!this.overlay?.isConnected) return;
            this._setPlanStatus('');
            this.plan.clearAll();
            if (this._savedState) this._savedState.plan_path = null;
            this._syncOnboardingHint();
            this.plan.loadImage(reader.result, { origin: "user", onLoaded: () => this._syncOnboardingHint() });
            this._setStatus(`Loaded ${file.name}`);
        };
        reader.onerror = () => {
            this._planFileReader = null;
            this._setPlanStatus('Could not load floor plan image');
        };
        reader.readAsDataURL(file);
    }

    _wireDnD() {
        const ov = this.overlay;
        const canvas = this.vp3d.canvas;
        for (const kind of ["camera", "box", "cylinder", ...Object.keys(RP3D_FURNITURE_PRESETS)]) {
            const button = ov.querySelector(`#rp-tool-${kind}`);
            if (button) this._makePlacementDraggable(button, {kind});
        }
        const accept = e => [...(e.dataTransfer?.types || [])].includes("application/x-rms-room-object");
        canvas.addEventListener("dragover", e => {
            if (!accept(e)) return;
            e.preventDefault(); e.stopPropagation();
            e.dataTransfer.dropEffect = this.vp3d._viewMode === "camera" ? "none" : "copy";
            if (this.vp3d._viewMode !== "camera") this.vp3d.transform.showPreview(this._dragPlacement, this.vp3d.transform.ground(e));
        });
        canvas.addEventListener("dragleave", () => {if(!this.plan._furniturePlacement)this.vp3d.transform.showPreview(null);});
        canvas.addEventListener("dblclick", e => {
            if(this.vp3d._viewMode!=="camera" && ["kitchen","wardrobe","cabinet"].includes(this.plan.tool)) {
                e.preventDefault();e.stopPropagation();this.plan._advanceFurniturePath();this.vp3d.transform.showPreview(null);
            }
        });
        canvas.addEventListener("drop", e => {
            if (!accept(e)) return;
            e.preventDefault(); e.stopPropagation();
            let descriptor;
            try { descriptor = JSON.parse(e.dataTransfer.getData("application/x-rms-room-object")); } catch { return; }
            if (this.vp3d._viewMode !== "camera") this._dropIn3D(descriptor, this.vp3d.transform.ground(e));
            if(!this.plan._furniturePlacement)this.vp3d.transform.showPreview(null); this._dragPlacement = null;
        });
        let depth = 0;
        // stop=true on every listener — prevents the event from bubbling into
        // ComfyUI's workflow-canvas drop handler (which would create a LoadImage node)
        const stop = e => { e.preventDefault(); e.stopPropagation(); };

        ov.addEventListener("dragenter", e => {
            stop(e);
            if (this.embedded) return;
            depth++;
            ov.classList.add("rp-drag");
        });
        ov.addEventListener("dragover", e => {
            stop(e);
            e.dataTransfer.dropEffect = this.embedded ? "none" : "copy";
        });
        ov.addEventListener("dragleave", e => {
            stop(e);
            depth = Math.max(0, depth - 1);
            if (depth === 0) ov.classList.remove("rp-drag");
        });
        ov.addEventListener("drop", e => {
            stop(e);
            depth = 0;
            ov.classList.remove("rp-drag");
            if (this.embedded) return;
            const f = e.dataTransfer.files?.[0];
            if (!f || !f.type.startsWith("image/")) {
                this._setStatus("Drop an image file (PNG/JPG)");
                return;
            }
            this._loadPlanFile(f);
        });

        // Belt-and-suspenders: while overlay exists, block any drop that didn't
        // land on overlay from invoking ComfyUI/browser defaults
        this._docDragGuard = e => {
            if (!ov.contains(e.target)) e.preventDefault();
        };
        document.addEventListener("dragover", this._docDragGuard, true);
        document.addEventListener("drop",     this._docDragGuard, true);
    }

    _sync3D(immediate = false) {
        this.plan.syncFurnitureCeilingHeight(parseInt(this.overlay.querySelector("#rp-wh").value) || 2600);
        const selected = this.plan.selected;
        if (selected && (this.plan._moveDrag || this.plan._rotateDrag || this.plan._openingResizeDrag || this.vp3d._drag3d)) {
            if ((this.plan._moveDrag || this.vp3d._drag3d) && ["floor","ceiling"].includes(selected.type)) {
                const slab=(selected.type === "floor" ? this.plan.floorRects : this.plan.ceilingRects)[selected.index];
                if(this.vp3d.updateSlabPreview(selected,slab,this.plan.mmPerPx??1)){this._syncObjectPosition();return;}
            }
            const object = selected.type === "furniture" ? this.plan.furniture[selected.index]
                : selected.type === "camera" ? this.plan.cameras[selected.index] : null;
            if (!this.plan._openingResizeDrag && this.vp3d.updateInteractiveObject(selected, object, this.plan.mmPerPx ?? 1)) {
                this._syncObjectPosition();
                return;
            }
            if (!immediate) {
                if (!this._sceneFrame) this._sceneFrame = requestAnimationFrame(() => {
                    this._sceneFrame = null;
                    this._sync3D(true);
                });
                return;
            }
            if (this.plan._openingResizeDrag?.rug && this.vp3d.updateCarpetSize(selected, object, this.plan.mmPerPx ?? 1)) {
                this.plan.furnitureView.updateBounds(selected.index);
                this.plan.draw();
                this._syncObjectPosition();
                return;
            }
        }
        if (this._sceneFrame) { cancelAnimationFrame(this._sceneFrame); this._sceneFrame = null; }
        if (this.plan.normalizeFurniture?.()) this.plan.draw();
        const resizingOpening = !!this.plan._openingResizeDrag && !this.plan._openingResizeDrag.rug;
        const data = this.plan.getWorldData(this.vp3d._drag3d ? this._transformOrigin
            : resizingOpening ? this.vp3d._scene?.origin : null);
        const wH = parseInt(this.overlay.querySelector("#rp-wh").value) || 2600;
        const dH = parseInt(this.overlay.querySelector("#rp-dh").value) || 2100;
        const wL = rp3dIntOr(this.overlay.querySelector("#rp-wl").value, 900);
        const wT = parseInt(this.overlay.querySelector("#rp-wt").value) || 2500;
        if (["floor","ceiling"].includes(selected?.type)
            && wH === this.vp3d._wallH && dH === this.vp3d._doorH && wL === this.vp3d._windowLow && wT === this.vp3d._windowHigh
            && this.vp3d.updateSlabs(this.plan.getWorldData(this.vp3d._scene?.origin), selected.type)) {
            this.vp3d.setSelection(selected);this._syncObjectPosition();
            return;
        }
        if (!resizingOpening && ["furniture","camera"].includes(selected?.type)
            && wH === this.vp3d._wallH && dH === this.vp3d._doorH && wL === this.vp3d._windowLow && wT === this.vp3d._windowHigh
            && this.vp3d.updateSceneObjects(this.plan.getWorldData(this.vp3d._scene?.origin))) {
            this.vp3d.setSelection(selected);
            this.plan.draw();this._syncObjectPosition();
            return;
        }
        this.vp3d.setScene(data, wH, dH, wL, wT, resizingOpening);
        this.vp3d.setSelection(this.plan.selected);
        this._syncObjectPosition();
        if (data) {
            const parts = [];
            if (data.polygon) parts.push(`полигон (${data.polygon.length})`);
            if (data.rects.length) parts.push(`стен: ${data.rects.length}`);
            if (data.floors.length) parts.push(`пол: ${data.floors.length}`);
            if (data.ceilings.length) parts.push(`потолок: ${data.ceilings.length}`);
            if (data.doors.length) parts.push(`проёмов: ${data.doors.length}`);
            if (data.holes?.length) parts.push(`hole: ${data.holes.length}`);
            if (data.windows.length) parts.push(`окон: ${data.windows.length}`);
            if (data.angle_windows.length) parts.push(`угловых окон: ${data.angle_windows.length}`);
            if (data.corner_cuts?.length) parts.push(`corner cuts: ${data.corner_cuts.length}`);
            if (parts.length) this._setStatus(parts.join(" · ") + " → 3D");
        }
        this.updateOutputDimensionsBadge?.();
    }

    _syncPaletteSelection(sel = this.plan?.selected, followSelection = false) {
        if (!this.overlay) return;
        const ids = new Set();
        if (this._selectionExists(sel)) {
            if (sel.type === "furniture") {
                const kind = this.plan.furniture[sel.index].kind;
                for (const {items} of RP3D_PRIMITIVE_GROUPS) {
                    const entry = items.find(([id]) => id === kind);
                    if (!entry) continue;
                    const [, , primary = kind, secondary] = entry;
                    ids.add(`rp-${primary}-color`);
                    if (secondary) ids.add(`rp-${secondary}-color`);
                    break;
                }
            } else {
                const targets = {
                    wall: ["rp-color", ...(this.vp3d?._plinth ? ["rp-plinth-color"] : [])],
                    floor: ["rp-floor-color", "rp-floor-seam-color"], ceiling: ["rp-ceiling-color"],
                    door: ["rp-door-color"], hole: ["rp-door-color"], cornerCut: ["rp-door-color"],
                    window: ["rp-window-color", ...(this.vp3d?._curtains ? ["rp-curtain-color"] : [])],
                    angleWindow: ["rp-window-color", ...(this.vp3d?._curtains ? ["rp-curtain-color"] : [])],
                };
                (targets[sel.type] || []).forEach(id => ids.add(id));
            }
            if (ids.size && this.vp3d?._uniformEnabled) ids.add("rp-uniform-color");
        }
        this.overlay.querySelectorAll(".rp-color-field").forEach(field => {
            const selected = [...field.querySelectorAll("[data-color-target]")].some(button => ids.has(button.dataset.colorTarget));
            field.classList.toggle("rp-color-selected", selected);
            if (selected) field.setAttribute("aria-current", "true");
            else field.removeAttribute("aria-current");
        });
        if (followSelection) {
            const target = ids.has("rp-uniform-color") ? "rp-uniform-color"
                : ids.has(this._inlineColorTarget) ? this._inlineColorTarget : ids.values().next().value || "";
            if (target !== this._inlineColorTarget) this._selectPaletteColor?.(target);
        }
    }

    _syncColorTriggers() {
        if (!this.overlay) return;
        this._syncPaletteSelection();
        this.overlay.querySelectorAll("[data-color-target]").forEach((button) => {
            const input = this.overlay.querySelector(`#${button.dataset.colorTarget}`);
            if (input?.value) button.style.setProperty("background", input.value, "important");
        });
    }

    _resetColors() {
        const colors = [...this.overlay.querySelectorAll('.rp-color-section input[type="color"]')]
            .filter(input => input.value !== input.defaultValue);
        const uniform = this.overlay.querySelector("#rp-uniform-enabled");
        if (!colors.length && uniform.checked === uniform.defaultChecked) return;
        this.plan._historyGesture = false;
        this.plan._snapshot();
        this.plan._restoringHistory = true;
        try {
            for (const input of colors) {
                input.value = input.defaultValue;
                input.dispatchEvent(new Event("input", { bubbles: true }));
            }
            if (uniform.checked !== uniform.defaultChecked) {
                uniform.checked = uniform.defaultChecked;
                uniform.dispatchEvent(new Event("change", { bubbles: true }));
            }
        } finally {
            this.plan._restoringHistory = false;
            this._historySettings = this.plan.captureEditorSettings();
        }
    }

    _hideInlineColorPicker() {
        if (!this._inlineColorTarget) return false;
        this._selectPaletteColor?.(null);
        return true;
    }

    _wireInlineColorPicker() {
        const q = sel => this.overlay.querySelector(sel);
        const picker=q("#rp-inline-color-picker"),surface=q("#rp-inline-color-sv"),marker=q("#rp-inline-color-marker");
        const hueInput=q("#rp-inline-color-hue"),hexInput=q("#rp-inline-color-hex"),eyedropper=q("#rp-inline-color-eyedropper"),label=q("#rp-inline-color-label");
        let hsv={h:0,s:0,v:0},writing=false;
        const render=()=>{
            surface.style.setProperty("--rp-picker-hue",String(hsv.h));
            marker.style.left=`${hsv.s*100}%`;marker.style.top=`${(1-hsv.v)*100}%`;
            hueInput.value=String(Math.round(hsv.h));hexInput.value=rp3dHsvToHex(hsv.h,hsv.s,hsv.v).toUpperCase();
        };
        const select=target=>{
            this._inlineColorTarget=target||"";
            const input=target?q(`#${target}`):null;
            picker.classList.toggle("rp-picker-disabled",!input);
            surface.setAttribute("aria-disabled",String(!input));
            hueInput.disabled=hexInput.disabled=!input;
            eyedropper.disabled=!input||!("EyeDropper" in window);
            label.textContent="Select a color";
            this.overlay.querySelectorAll("[data-color-target]").forEach(button=>{
                const active=button.dataset.colorTarget===target;
                button.setAttribute("aria-pressed",String(active));
                if(active)label.textContent=button.dataset.colorLabel||"Color";
            });
            label.title=label.textContent;
            hsv=input?rp3dHexToHsv(input.value):{h:0,s:0,v:0};render();
        };
        this._selectPaletteColor=select;
        const apply=()=>{
            if(!this._inlineColorTarget)return;
            render();
            const input=q(`#${this._inlineColorTarget}`),color=rp3dHsvToHex(hsv.h,hsv.s,hsv.v);
            if(input.value.toLowerCase()===color)return;
            input.value=color;writing=true;
            try{input.dispatchEvent(new Event("input",{bubbles:true}));}finally{writing=false;}
        };
        const updateFromSurface=event=>{
            if(!this._inlineColorTarget)return;
            const bounds=surface.getBoundingClientRect();
            if(!bounds.width||!bounds.height)return;
            hsv.s=Math.max(0,Math.min(1,(event.clientX-bounds.left)/bounds.width));
            hsv.v=1-Math.max(0,Math.min(1,(event.clientY-bounds.top)/bounds.height));apply();
        };
        this.overlay.querySelectorAll("[data-color-target]").forEach(button=>{
            button.addEventListener("click",()=>select(this._inlineColorTarget===button.dataset.colorTarget?null:button.dataset.colorTarget));
            q(`#${button.dataset.colorTarget}`).addEventListener("input",()=>{
                if(!writing&&this._inlineColorTarget===button.dataset.colorTarget){hsv=rp3dHexToHsv(q(`#${this._inlineColorTarget}`).value);render();}
            });
        });
        hueInput.addEventListener("input",()=>{hsv.h=Number(hueInput.value)||0;apply();});
        hexInput.addEventListener("change",()=>{const next=rp3dHexToHsv(hexInput.value);if(next)hsv=next;apply();});
        if("EyeDropper" in window)eyedropper.addEventListener("click",async()=>{
            const target=this._inlineColorTarget;if(!target)return;
            try{
                const picked=await new window.EyeDropper().open();
                if(!picker.isConnected||this._inlineColorTarget!==target)return;
                const next=rp3dHexToHsv(picked.sRGBHex);if(next){hsv=next;apply();}
            }catch(error){if(error?.name!=="AbortError")console.warn("[RoomPlanner] color pick failed",error);}
        });
        else eyedropper.title="Screen color picker is unavailable in this ComfyUI build";
        surface.addEventListener("pointerdown",event=>{
            if(!this._inlineColorTarget)return;
            event.preventDefault();surface.setPointerCapture(event.pointerId);updateFromSurface(event);
        });
        surface.addEventListener("pointermove",event=>{if(surface.hasPointerCapture(event.pointerId))updateFromSurface(event);});
        select(null);
    }

    _wire() {
        const q = sel => this.overlay.querySelector(sel);
        this.overlay.querySelectorAll(".rp-range,.rp-scrub,.rp-pos-scrub").forEach(rp3dSyncSliderFill);
        this.overlay.addEventListener("input", event => {
            if (event.target.matches(".rp-range,.rp-scrub,.rp-pos-scrub")) rp3dSyncSliderFill(event.target);
        });
        q("#rp-p2d").addEventListener("pointermove", this._viewportPointerH);
        q("#rp-p3d").addEventListener("pointermove", this._viewportPointerH);
        q("#rp-p2d").addEventListener("pointerleave", this._viewportPointerLeaveH);
        q("#rp-p3d").addEventListener("pointerleave", this._viewportPointerLeaveH);

        // Collapsible category headers (Tools / Furniture / Camera).
        // Each header is a <button class="rp-cat-toggle"> whose parent owns
        // data-rp-collapsed. Click flips the state; CSS handles visibility.
        // Chevron-button click toggles the collapsed state of its panel. The
        // fullscreen button is a sibling, not a parent — it does its own thing.
        this.overlay.querySelectorAll(".rp-chev-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const panel = btn.closest("[data-rp-collapsed]");
                if (!panel) return;
                const collapsed = panel.getAttribute("data-rp-collapsed") === "true";
                panel.setAttribute("data-rp-collapsed", collapsed ? "false" : "true");
            });
        });
        q("#rp-save").addEventListener("click",  () => this._save());
        q("#rp-project-save").addEventListener("click", () => this._saveProject());
        q("#rp-project-rename").addEventListener("click", () => {
            const project = this._selectedProject();
            if (project) this._renameProject(project);
            else this._setStatus("Choose a project first");
        });
        q("#rp-project-delete").addEventListener("click", () => {
            const project = this._selectedProject();
            if (project) this._deleteProject(project);
            else this._setStatus("Choose a project first");
        });
        q("#rp-project-duplicate").addEventListener("click", () => {
            const project = this._selectedProject();
            if (project) this._duplicateProject(project);
            else this._setStatus("Choose a project first");
        });
        q("#rp-project-import").addEventListener("click", () => q("#rp-project-import-file").click());
        q("#rp-project-import-file").addEventListener("change", (event) => {
            const file = event.currentTarget.files?.[0] || null;
            event.currentTarget.value = "";
            if (file) this._importPortableProject(file);
        });
        q("#rp-project-export").addEventListener("click", () => this._exportPortableProject());
        q("#rp-project-open-folder").addEventListener("click", () => this._openProjectsFolder());
        q("#rp-scene-export-toggle").addEventListener("click", (event) => {
            const menu = q("#rp-scene-export-menu");
            const expanded = menu.hidden;
            menu.hidden = !expanded;
            event.currentTarget.setAttribute("aria-expanded", String(expanded));
        });
        q("#rp-scene-export-menu").addEventListener("click", (event) => {
            const option = event.target.closest("[data-scene-export]");
            if (option) this._exportScene(option.dataset.sceneExport);
        });
        q("#rp-project-select").addEventListener("change", (event) => {
            const projectId = event.currentTarget.value || "";
            this._selectedProjectId = projectId;
            if (projectId) this._openProject(projectId);
        });
        this._refreshProjectList();

        // Floor plan file
        q("#rp-load-plan").addEventListener("keydown", e => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            e.stopPropagation();
            q("#rp-file").click();
        });
        q("#rp-file").addEventListener("change", e => {
            const f = e.target.files[0]; if (!f) return;
            this._loadPlanFile(f);
            e.target.value = "";
        });

        for (const key of ["corner","bedSize","sections","cornerRadius","ceilingOffset","w","d","h"]) {
            const input=q(`#rp-library-${key}`);
            const dimension=["w","d","h","ceilingOffset"].includes(key),ranged=["sections","cornerRadius"].includes(key);
            const update=()=>{
                if ((dimension||ranged) && (!input.value || !Number.isFinite(Number(input.value)))) return;
                const kind=q("#rp-library-settings").dataset.kind;
                this.plan.setLibraryFurniture(kind,key,input.value);
                this._syncInspector();
            };
            input.addEventListener("change",()=>{update();if(ranged)input.value=q(`#rp-library-${key}-scrub`).value;});
            if (dimension||ranged) input.addEventListener("input",update);
            if (dimension) this._wireHeightScrubber(q(`#rp-library-${key}-scrub`),input,update);
            if (ranged) q(`#rp-library-${key}-scrub`).addEventListener("input",event=>{input.value=event.target.value;update();});
        }
        // Tool buttons
        const tools = ["select", "move", "rotate", "scale", "draw", "floor", "ceiling", "window", "door", "hole", "camera", "chair", "armchair", "cabinet", "wardrobe", "shelf", "table", "sofa", "bed", "coffeeTable", "box", "cylinder", "kitchen", "tv", "rug", "floorLamp", "tableLamp", "chandelier", "poster"];
        tools.forEach(id => {
            q(`#rp-tool-${id}`).addEventListener("click", () => {
                this._activateTool(id);
                const hints = {
                    select: "ЛКМ — выбрать стену/проём/окно · Delete — удалить · СКМ — панорамирование",
                    scale:  "ЛКМ по началу известного размера на плане · 2-й клик по концу → введите длину в мм",
                    draw:   "Drag on plan to draw a wall rectangle",
                    floor:  "Drag on plan to draw floor slab",
                    ceiling:"Drag on plan to draw ceiling slab",
                    window: "Windows: drag one opening on each touching wall to create a corner window",
                    door:   "Drag on plan to draw a door opening",
                    hole:   "Зажми ЛКМ и тяни — чистый проём от 0 до Door H, без дверной коробки",
                    chair:  "Click on plan to place a 450 x 450 chair, seat at 500 mm, back above",
                    table:  "Click on plan to place a 900 x 900 x 730 mm table",
                    sofa:   "Click on plan to place a sofa. Seat is 500 mm, arms are 700 mm",
                    bed:    "Click on plan to place a 1600 x 2100 x 500 mm bed",
                    coffeeTable: "Click on plan to place a 450 x 450 x 450 mm coffee table",
                    box:    "Drag on plan to draw a custom box. Object Position Z lifts it above 0",
                    cylinder: "Drag on plan to draw a custom cylinder. Object Position Z lifts it above 0",
                    wardrobe:"Click along the wall; Enter to choose the side",
                    cabinet:"Click along the wall; Enter to choose the side",
                    tv:"Click to place a TV; adjust its height with Object Position Z",
                    rug:"Drag to draw a carpet; set Corner radius in its settings",
                    kitchen:"Click along the wall; Enter to choose the side",
                };
                this._setStatus(hints[id] || "");
            });
        });

        q("#rp-clear").addEventListener("click", () => this._newProject());

        // Height sliders → real-time 3D update
        const syncH = () => {
            const wH = parseInt(q("#rp-wh").value) || 2600;
            const dH = parseInt(q("#rp-dh").value) || 2100;
            let wL = rp3dIntOr(q("#rp-wl").value, 900);
            let wT = parseInt(q("#rp-wt").value) || 2500;
            if (wT < wL + 100) {
                wT = wL + 100;
                q("#rp-wt").value = String(wT);
            }
            this._sync3D();
            this._syncKitchenInspector();
            this._syncWardrobeInspector();
        };
        q("#rp-wh").addEventListener("input", syncH);
        q("#rp-dh").addEventListener("input", syncH);
        q("#rp-wl").addEventListener("input", syncH);
        q("#rp-wt").addEventListener("input", syncH);
        this._wireHeightScrubber(q("#rp-wh-scrub"), q("#rp-wh"), syncH);
        this._wireHeightScrubber(q("#rp-dh-scrub"), q("#rp-dh"), syncH);
        this._wireHeightScrubber(q("#rp-wl-scrub"), q("#rp-wl"), syncH);
        this._wireHeightScrubber(q("#rp-wt-scrub"), q("#rp-wt"), syncH);

        const syncCamH = () => {
            const input = q("#rp-fov");
            const value = Number(input.value);
            const h = Number.isFinite(value) ? Math.max(0, value) : 1200;
            input.value = String(h);
            this.plan.cameraDefaultHeight = h;
            const sel = this.plan.selected;
            if (sel?.type !== "camera") return;
            const index = sel.index;
            if (!this.plan.cameras[index]) return;
            this.plan.cameras[index].height = h;
            this._sync3D();
            this._syncCameraInspector(index);
        };
        q("#rp-fov").addEventListener("input", syncCamH);

        const updateUniformColor = () => {
            this.vp3d.setUniformColor(q("#rp-uniform-enabled").checked, q("#rp-uniform-color").value);
            this._syncColorTriggers();
        };
        q("#rp-uniform-enabled").addEventListener("change", () => {
            updateUniformColor();
            if (this.plan.selected) this._syncPaletteSelection(this.plan.selected, true);
        });
        q("#rp-uniform-color").addEventListener("input", updateUniformColor);

        // Room surface color pickers
        q("#rp-color").addEventListener("input", e => {
            this.vp3d.setWallStyle(e.target.value, null);
            this._syncColorTriggers();
        });
        [
            ["#rp-floor-color", "floor"],
            ["#rp-floor-seam-color", "seams"],
            ["#rp-ceiling-color", "ceiling"],
            ["#rp-curtain-color", "curtains"],
            ["#rp-window-color", "windows"],
            ["#rp-plinth-color", "plinth"],
            ["#rp-door-color", "door"],
            ...RP3D_FURNITURE_COLORS.map(([kind])=>[`#rp-${kind}-color`,kind]),
        ].forEach(([selector, kind]) => {
            q(selector).addEventListener("input", e => {
                this.vp3d.setSceneColor(kind, e.target.value);
                this._syncColorTriggers();
            });
        });
        this._wireInlineColorPicker();
        this._syncColorTriggers();
        q("#rp-color-reset").addEventListener("click", () => this._resetColors());

        // Plan image opacity slider
        const planA = q("#rp-plan-a"), planAv = q("#rp-plan-a-v");
        planA.addEventListener("input", e => {
            const p = parseInt(e.target.value);
            planAv.textContent = `${p}%`;
            this.plan.setPlanOpacity(p / 100);
        });

        q("#rp-curtains").addEventListener("change", e => this.vp3d.setCurtains(e.target.checked));
        q("#rp-curtain-niche").addEventListener("change", e => this.vp3d.setCurtainNiche(e.target.checked));
        q("#rp-ceil-box").addEventListener("change", e => {
            this.vp3d.setCeilingBoxDisplay(e.target.checked);
            this._syncInspector(this.plan.selected);
        });

        for(const id of ["#rp-sun-azimuth","#rp-sun-elevation"])q(id).addEventListener("input",()=>{
            this.vp3d.setSun(q("#rp-sun-azimuth").value,q("#rp-sun-elevation").value);
            for(const key of ["azimuth","elevation"])q(`#rp-sun-${key}-value`).textContent=`${Math.round(q(`#rp-sun-${key}`).value)}°`;
        });
        q("#rp-plinth").addEventListener("change", e => this.vp3d.setPlinth(e.target.checked));
        q("#rp-win-trim").addEventListener("change", e => this.vp3d.setWindowTrim(e.target.checked));
        q("#rp-object-edges").addEventListener("change", e => {
            this.vp3d.setObjectEdges(e.target.checked);
        });

        const updateCamera = (patch) => {
            const sel = this.plan.selected;
            if (sel?.type !== "camera") return;
            const index = sel.index;
            const cam = this.plan.cameras[index];
            if (!cam) return;
            this.plan._snapshot();
            Object.assign(cam, patch);
            this.plan.draw();
            this._sync3D();
            this._syncCameraInspector(index);
        };
        q("#rp-camera-tools").querySelectorAll("[data-aspect]").forEach(btn => {
            btn.addEventListener("click", () => updateCamera({ aspect: btn.dataset.aspect }));
        });
        q("#rp-camera-tools").querySelectorAll("[data-focal]").forEach(btn => {
            btn.addEventListener("click", () => updateCamera({ focal: parseInt(btn.dataset.focal) || 25 }));
        });
        q("#rp-camera-top").addEventListener("click", () => this._cameraTopView());
        q("#rp-plan-snap").addEventListener("change",event=>{
            this.plan.snapEnabled=event.target.checked;this.plan._slabSnapGuides=null;
            this.plan.draw();
            this._setStatus(this.plan.snapEnabled?"Snapping on (S)":"Snapping off (S)");
            this._showSnapToast();
        });
        q("#rp-full-2d").addEventListener("click", () => this._toggleViewport("2d"));
        q("#rp-full-3d").addEventListener("click", () => this._toggleViewport("3d"));
        q("#rp-render-mode").addEventListener("click", (event) => {
            const option = event.target.closest("[data-render-mode]");
            if (option) this._setRenderMode(option.dataset.renderMode);
        });
        q("#rp-camera-view").addEventListener("change", (event) => {
            this._setViewMode(event.target.checked ? "camera" : "orbit");
            // Multiple cameras open a chooser before Camera View can become
            // active. Reflect the real viewport state, not the attempted one.
            this._syncViewModeButton();
        });
        q("#rp-camera-list-close").addEventListener("click", () => this._hideCameraList());
        q("#rp-floor-tools").querySelectorAll("[data-floor-pattern]").forEach(btn => {
            btn.addEventListener("click", () => {
                this.plan?.setFloorPattern(btn.dataset.floorPattern);
                this._syncFloorInspector(this.plan.selected);
            });
        });
        q("#rp-floor-tools").querySelectorAll("[data-floor-direction]").forEach(btn => {
            btn.addEventListener("click", () => {
                this.plan?.setFloorDirection(Number(btn.dataset.floorDirection));
                this._syncFloorInspector(this.plan.selected);
            });
        });
        this._syncRenderModeOptions();
        this._syncViewModeButton();
        this._syncInspector(this.plan.selected, true);

        const updateObjectAxis = (axis) => {
            const input = q(`#rp-op-${axis}`);
            const value = parseInt(input.value) || 0;
            if (this.plan?.setSelectedObjectPosition(axis, value)) {
                this._syncInspector(this.plan.selected);
            }
        };
        for (const axis of ["x", "y", "z"]) {
            const input = q(`#rp-op-${axis}`);
            const scrub = q(`#rp-op-${axis}-scrub`);
            input.addEventListener("input", () => updateObjectAxis(axis));
            this._wireHeightScrubber(scrub, input, () => updateObjectAxis(axis));
        }
        const updateBoxDim = (axis) => {
            const input = q(`#rp-box-${axis}`);
            const value = Math.max(1, parseInt(input.value) || 1);
            input.value = String(value);
            if (this.plan?.setSelectedBoxDimension(axis, value)) {
                this._syncInspector(this.plan.selected);
            }
        };
        for (const axis of ["w", "d", "h"]) {
            const input = q(`#rp-box-${axis}`);
            const scrub = q(`#rp-box-${axis}-scrub`);
            input.addEventListener("input", () => updateBoxDim(axis));
            this._wireHeightScrubber(scrub, input, () => updateBoxDim(axis));
        }
        const updateFurnitureDim = (kind, prefix, axis) => {
            const input = q(`${prefix}-${axis}`);
            const value = Math.max(1, parseInt(input.value) || 1);
            input.value = String(value);
            this.plan?.setSelectedFurnitureDimension(kind, axis, value);
            this._syncFurnitureSizeInspector(kind, `${prefix}-tools`, prefix);
        };
        for (const [kind, prefix] of [["table", "#rp-table"], ["sofa", "#rp-sofa"], ["bed", "#rp-bed"]]) {
            for (const axis of ["w", "d", "h"]) {
                const input = q(`${prefix}-${axis}`);
                const scrub = q(`${prefix}-${axis}-scrub`);
                input.addEventListener("input", () => updateFurnitureDim(kind, prefix, axis));
                this._wireHeightScrubber(scrub, input, () => updateFurnitureDim(kind, prefix, axis));
            }
        }
        for(const kind of ["kitchen","wardrobe","cabinet"]){
            const prefix=kind==="kitchen"?"kit":kind;
            const fields=[[`${kind}Depth`,"depth"],[`${kind}Modules`,"modules"],[`${kind}Side`,"side"],
                ...(kind==="kitchen"?[["upperEnabled","upper-enabled"]]:[["height","height"]])];
            for(const [key,id] of fields){
                const input=q(`#rp-${prefix}-${id}`),scrub=q(`#rp-${prefix}-${id}-scrub`);
                const update=()=>{
                    if(input.type==="number"&&input.value==="")return;
                    this.plan.setPathFurnitureSetting(key,input.type==="checkbox"?input.checked:input.value,kind);
                    if(kind==="kitchen")this._syncKitchenInspector();
                    else this._syncWardrobeInspector(kind);
                };
                input.addEventListener(input.type==="number"?"input":"change",update);
                if(id==="depth"||id==="height")this._wireHeightScrubber(scrub,input,update);
                if(id==="modules")scrub.addEventListener("input",event=>{input.value=event.target.value;update();});
            }
        }
        const updateKitchenHeight = (key, inputId) => {
            const input = q(inputId);
            const value = Math.max(1, parseInt(input.value) || 1);
            input.value = String(value);
            this.plan?.setSelectedKitchenHeight(key, value);
            this._syncKitchenInspector();
        };
        [
            ["lowerTop", "#rp-kit-lower", "#rp-kit-lower-scrub"],
            ["upperBottom", "#rp-kit-upper-b", "#rp-kit-upper-b-scrub"],
            ["upperTop", "#rp-kit-upper-t", "#rp-kit-upper-t-scrub"],
        ].forEach(([key, inputId, scrubId]) => {
            const input = q(inputId);
            const scrub = q(scrubId);
            input.addEventListener("input", () => updateKitchenHeight(key, inputId));
            this._wireHeightScrubber(scrub, input, () => updateKitchenHeight(key, inputId));
        });
        this._syncObjectPosition();
        this._syncBoxInspector();
        this._syncLibraryInspector();
        this._syncFurnitureSizeInspector("table", "#rp-table-tools", "#rp-table");
        this._syncFurnitureSizeInspector("sofa", "#rp-sofa-tools", "#rp-sofa");
        this._syncFurnitureSizeInspector("bed", "#rp-bed-tools", "#rp-bed");
        this._syncKitchenInspector();
        this._syncWardrobeInspector();this._syncWardrobeInspector("cabinet");

        this._wireHistorySettings();

        // Set select as default active
        q("#rp-tool-select").classList.add("rp-active");
    }

    _wireHistorySettings() {
        const ids=["rp-wh","rp-dh","rp-wl","rp-wt","rp-fov","rp-plan-a","rp-uniform-enabled","rp-uniform-color","rp-color","rp-floor-color","rp-floor-seam-color","rp-ceiling-color","rp-curtain-color","rp-window-color","rp-plinth-color","rp-door-color","rp-ceil-box","rp-curtain-niche","rp-curtains","rp-plinth","rp-win-trim","rp-object-edges","rp-output-camera","rp-plan-snap","rp-sun-azimuth","rp-sun-elevation",...RP3D_FURNITURE_COLORS.map(([kind])=>`rp-${kind}-color`)];
        const read=()=>({controls:Object.fromEntries(ids.map(id=>{const input=this.overlay.querySelector(`#${id}`);return [id,input.type==="checkbox"?input.checked:input.value];})),renderMode:this.vp3d._renderMode});
        this.plan.captureEditorSettings=read;
        this.plan.restoreEditorSettings=state=>{
            this.plan._restoringHistory=true;
            try{
                for(const [id,value] of Object.entries(state.controls)){
                    const input=this.overlay.querySelector(`#${id}`),key=input.type==="checkbox"?"checked":"value";
                    if(input[key]===value)continue;
                    input[key]=value;
                    input.dispatchEvent(new Event(input.type==="checkbox"?"change":"input",{bubbles:true}));
                }
                this._setRenderMode(state.renderMode);
                this._historySettings=read();
            }finally{this.plan._restoringHistory=false;}
        };
        this._historySettings=read();
        const start=()=>{this.plan._historyGesture=true;this.plan._historyCaptured=false;this._historySettings=read();};
        this.overlay.addEventListener("pointerdown",start,true);
        this.overlay.addEventListener("focusin",start,true);
        this.overlay.addEventListener("keydown",e=>{if(!e.repeat&&!e.ctrlKey&&!e.metaKey&&!/^(INPUT|TEXTAREA)$/.test(e.target.tagName))start();},true);
        for(const type of ["input","change"])this.overlay.addEventListener(type,event=>{
            if(this.plan._restoringHistory)return;
            if(ids.includes(event.target.id)&&JSON.stringify(read())!==JSON.stringify(this._historySettings))this.plan._snapshot(this._historySettings);
            queueMicrotask(()=>{if(this.overlay)this._historySettings=read();});
        },true);
        this.overlay.querySelector("#rp-render-mode").addEventListener("click",event=>{
            if(event.target.closest("[data-render-mode]")){this.plan._snapshot(this._historySettings);queueMicrotask(()=>{if(this.overlay)this._historySettings=read();});}
        },true);
    }

    _wireHeightScrubber(slider, input, onChange) {
        let last = 0;
        const reset = () => {
            last = 0;
            slider.value = "0";
            rp3dSyncSliderFill(slider);
        };
        slider.addEventListener("pointerdown", () => {
            last = parseInt(slider.value) || 0;
        });
        slider.addEventListener("input", () => {
            const cur = parseInt(slider.value) || 0;
            const delta = cur - last;
            if (!delta) return;
            const minRaw = parseInt(input.min);
            const maxRaw = parseInt(input.max);
            const min = Number.isFinite(minRaw) ? minRaw : -Infinity;
            const max = Number.isFinite(maxRaw) ? maxRaw : Infinity;
            const next = Math.max(min, Math.min(max, (parseInt(input.value) || 0) + delta * 100));
            input.value = String(next);
            last = cur;
            onChange();
        });
        slider.addEventListener("pointerup", reset);
        slider.addEventListener("pointercancel", reset);
        slider.addEventListener("blur", reset);
    }

    _toggleViewport(which) {
        const root = this.overlay;
        const cls = which === "2d" ? "rp-full-2d" : "rp-full-3d";
        const other = which === "2d" ? "rp-full-3d" : "rp-full-2d";
        const enable = !root.classList.contains(cls);
        root.classList.remove("rp-full-2d", "rp-full-3d");
        if (enable) root.classList.add(cls);
        root.querySelector("#rp-full-2d").classList.toggle("rp-active", enable && which === "2d");
        root.querySelector("#rp-full-3d").classList.toggle("rp-active", enable && which === "3d");
        root.classList.remove(other);
        this.rehomeViewportStatus?.();
        requestAnimationFrame(() => this._onResize());
    }

    _setRenderMode(mode) {
        this.vp3d.setRenderMode(mode);
        this._syncRenderModeOptions();
        this._setStatus(`Display: ${this.vp3d._modeSettings().label}`);
    }

    _syncRenderModeOptions() {
        const group = this.overlay?.querySelector("#rp-render-mode");
        if (!group || !this.vp3d) return;
        const current = this.vp3d._renderMode || "base";
        group.querySelectorAll("[data-render-mode]").forEach((option) => {
            const active = option.dataset.renderMode === current;
            option.classList.toggle("rp-active", active);
            option.setAttribute("aria-checked", String(active));
        });
    }

    _setViewMode(mode) {
        const next = mode === "camera" ? "camera" : "orbit";
        if (next === "camera") {
            if (this._requestCameraView()) this._setStatus("3D View: Camera");
            return;
        }
        this.vp3d.setViewMode(next);
        this._syncViewModeButton();
        this._setStatus("3D View: Orbit");
    }

    _requestCameraView() {
        const cameras = this.plan?.cameras || [];
        if (!cameras.length || !this.vp3d) {
            this._setStatus("Create a Camera first");
            return false;
        }
        if (cameras.length === 1) return this._showCameraView(0);
        this._showCameraList();
        this._setStatus("Choose a camera view");
        return false;
    }

    _showCameraView(index = null) {
        const cameras = this.plan?.cameras || [];
        if (!cameras.length || !this.vp3d) {
            this._setStatus("Create a Camera first");
            return false;
        }
        const requested = Number.isInteger(index)
            ? index
            : (this.plan.selected?.type === "camera" ? this.plan.selected.index : this.vp3d._activeCameraIndex);
        const activeIndex = Math.max(0, Math.min(cameras.length - 1, Number.isInteger(requested) ? requested : 0));
        this._sync3D();
        this.vp3d._activeCameraIndex = activeIndex;
        this.vp3d.setViewMode("camera");
        this._selectObject({ type: "camera", index: activeIndex });
        this._syncViewModeButton();
        this._setStatus(`Camera view: CAM ${activeIndex + 1}`);
        return true;
    }

    _syncViewModeButton() {
        if (!this.overlay || !this.vp3d) return;
        const hasCamera = !!this.plan?.cameras?.length;
        if (!hasCamera && this.vp3d._viewMode === "camera") this.vp3d.setViewMode("orbit");
        const camera = this.vp3d._viewMode === "camera";
        const cameraToggle = this.overlay.querySelector("#rp-camera-view");
        const cameraToggleRow = this.overlay.querySelector("#rp-camera-view-tools");
        if (cameraToggle) {
            cameraToggle.checked = camera;
            cameraToggle.disabled = !hasCamera;
        }
        cameraToggleRow?.classList.toggle("rp-disabled", !hasCamera);
    }

    _sceneStorageId() {
        this.sceneUid = rp3dCleanStorageId(this.sceneUid) || rp3dNewSceneUid();
        return this.sceneUid;
    }

    _planImageDataURL() {
        if (this.plan?._origDataUrl) return this.plan._origDataUrl;
        const img = this.plan?.img;
        if (!img) return null;
        try {
            const canvas = document.createElement("canvas");
            canvas.width = img.naturalWidth || img.width;
            canvas.height = img.naturalHeight || img.height;
            const ctx = canvas.getContext("2d");
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            return canvas.toDataURL("image/png");
        } catch (err) {
            console.warn("[RP3D] Could not clone plan image for unique scene storage:", err);
            return null;
        }
    }

    snapshotScene() {
        const q = sel => this.overlay.querySelector(sel);
        const storageId = this._sceneStorageId();
        const planPath = this._savedState?.plan_path || null;
        const renderPath = this._savedState?.render_path || null;
        return {
            scene_uid:   storageId,
            saved_at:    this._savedState?.saved_at || 0,
            project_id:  this._activeProject?.id || null,
            project_name:this._activeProject?.name || null,
            onboarding_complete: !this._onboardingEnabled,
            render_path:  renderPath,
            plan_path:    planPath,
            polygon:      this.plan.polygon,
            closed:       this.plan.closed,
            scale_ref:    this.plan.scaleRef,
            mm_per_px:    this.plan.mmPerPx,
            wall_rects:   this.plan.wallRects,
            floor_rects:  this.plan.floorRects,
            floor_pattern:this.plan.floorPattern || "chevron",
            floor_direction:this.plan.floorDirection || 0,
            ceiling_rects:this.plan.ceilingRects,
            door_rects:   this.plan.doorRects,
            hole_rects:   this.plan.holeRects,
            window_rects: this.plan.windowRects,
            angle_window_polys: this.plan.angleWindowPolys,
            corner_cut_polys: this.plan.cornerCutPolys,
            cameras:      this.plan.cameras,
            furniture:    this.plan.furniture,
            library_defaults: this.plan.libraryDefaults,
            poster_defaults: this.plan.furnitureDefaults.poster,
            kitchen_defaults: this.plan.kitchenDefaults,
            wardrobe_defaults: this.plan.wardrobeDefaults,
            cabinet_defaults: this.plan.cabinetDefaults,
            wall_height:  parseInt(q("#rp-wh").value)  || 2600,
            door_height:  parseInt(q("#rp-dh").value)  || 2100,
            window_low:   rp3dIntOr(q("#rp-wl").value, 900),
            window_high:  parseInt(q("#rp-wt").value)  || 2500,
            camera_height: parseInt(q("#rp-fov").value) || 1200,
            selected_object: this.plan.selected,
            view_mode: this.vp3d?._viewMode || "orbit",
            active_camera_index: this.vp3d?._selectedCameraIndex() ?? -1,
            furniture_palette: Object.fromEntries(RP3D_FURNITURE_COLORS.map(([kind])=>[kind,q(`#rp-${kind}-color`).value])),
            uniform_enabled: q("#rp-uniform-enabled").checked,
            uniform_color: q("#rp-uniform-color").value,
            wall_color:   q("#rp-color").value,
            floor_color:  q("#rp-floor-color").value,
            floor_seam_color: q("#rp-floor-seam-color").value,
            output_camera: q("#rp-output-camera").checked,
            sun_azimuth: Number(q("#rp-sun-azimuth").value),
            sun_elevation: Number(q("#rp-sun-elevation").value),
            ceiling_color:q("#rp-ceiling-color").value,
            furniture_color: this.vp3d._furnitureColor,
            curtain_color: q("#rp-curtain-color").value,
            window_color: q("#rp-window-color").value,
            plinth_color: q("#rp-plinth-color").value,
            door_color: q("#rp-door-color").value,
            // Keep this field for backward-compatible scene restoration;
            // the editor no longer presents an opacity control.
            wall_opacity: this.vp3d?._wallOpacity ?? 1,
            plan_opacity: rp3dIntOr(q("#rp-plan-a").value, 30) / 100,
            plan_snap: this.plan.snapEnabled,
            ceiling_display_box: q("#rp-ceil-box").checked,
            curtain_niche: q("#rp-curtain-niche").checked,
            curtains: q("#rp-curtains").checked,
            plinth: q("#rp-plinth").checked,
            window_trim: q("#rp-win-trim").checked,
            object_edges: q("#rp-object-edges").checked,
            render_mode:  this.vp3d?._renderMode || "base",
            display_defaults_v2: true,
        };
    }

    serializeDraft() {
        const scene = this.snapshotScene();
        scene.plan_data_url = this.plan._origDataUrl || this._savedState?.plan_data_url || null;
        scene.plan_view = { scale: this.plan.scale, tx: this.plan.tx, ty: this.plan.ty };
        if (this.vp3d.camera && this.vp3d.controls) scene.orbit_view = {
            position: this.vp3d.camera.position.toArray(), target: this.vp3d.controls.target.toArray(),
        };
        return JSON.stringify(scene);
    }

    async _save() {
        if (this._saving) return null;
        this._saving = true;
        this._lastSaveError = null;
        const btn = this.overlay.querySelector("#rp-save");
        btn.textContent = "Saving"; btn.disabled = true;
        try {
            const storageId = this._sceneStorageId();

            // 1) Persist the plan source image under this scene's stable UID.
            //    Node ids can repeat across workflows, so saved files must not use node id.
            let planPath = this._savedState?.plan_path || null;
            const planImage = this.plan?.img;
            const reusePlan = planImage && this._persistedPlan?.image === planImage && this._persistedPlan.path === planPath;
            const planDataURL = reusePlan ? null : this._planImageDataURL();
            if (planDataURL) {
                const planRes = await this._roomRequest("/multinode_room/save_plan", {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        node_id: storageId,
                        image_data: planDataURL,
                    }),
                });
                if (!planRes.path) throw new Error("Plan upload returned no file path");
                planPath = planRes.path;
            }

            // 2) Capture and persist the 3D render only when the scene has objects.
            const hasSceneObjects = this.plan?.hasSceneObjects?.() ?? !!this.plan?.getWorldData?.();
            let dataURL = null;
            let renderPath = null;
            if (hasSceneObjects) {
                dataURL = this._capturePreferredPreview();
                if (!dataURL) throw new Error("captureDataURL returned null");

                // The render is what generation consumes, so a failure here is
                // fatal on purpose and surfaces on the Save button.
                const result = await this._roomRequest("/multinode_room/save_render", {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ node_id: storageId, image_data: dataURL }),
                });
                renderPath = result.path;
                if (!renderPath) throw new Error("Render upload returned no file path");
            }

            // 3) Serialize full editor state into scene_json (so reopen restores everything)
            const sceneJson = JSON.stringify({ ...this.snapshotScene(), saved_at: Date.now(), plan_path: planPath, render_path: renderPath });
            await this._roomRequest("/multinode_room/save_scene", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    node_id: storageId,
                    scene_json: sceneJson,
                }),
            });
            await this.onSave?.(sceneJson, dataURL);
            this._savedState = JSON.parse(sceneJson);
            if (planDataURL) {
                this._persistedPlan = { image: planImage, path: planPath };
                if (this.plan.img === planImage) this.plan._origDataUrl = null;
            }
            this._lastSavedSceneJson = sceneJson;
            btn.textContent = "Saved";
            if (!this.embedded) setTimeout(() => this.close(), 500);
            else setTimeout(() => { btn.textContent = "Save"; btn.disabled = false; }, 800);
            return sceneJson;
        } catch (err) {
            this._lastSaveError = err;
            console.error("[RoomPlanner3D] save error:", err);
            btn.textContent = "Retry"; btn.disabled = false;
            return null;
        } finally {
            this._saving = false;
        }
    }

    _capturePreferredPreview() {
        if (!this.vp3d) return null;
        const previousMode = this.vp3d._viewMode || "orbit";
        const preferredMode = this.overlay?.querySelector("#rp-output-camera")?.checked !== false && this.plan?.cameras?.length ? "camera" : previousMode;
        try {
            this.vp3d.setViewMode(preferredMode);
            return this.vp3d.captureDataURL();
        } finally {
            this.vp3d.setViewMode(previousMode);
            this._syncViewModeButton();
        }
    }

    _setStatus(msg) {
        this.onExternalStatus?.(msg);
        const el = this.overlay?.querySelector("#rp-status");
        if (el) el.textContent = msg;
    }

    // Shared by the in-editor command and Multinode's side-panel control, so
    // the live editor and the persisted Room 3D state cannot diverge.
    clearScene() {
        if (!this.plan || !this.vp3d || !this.overlay) return;
        this._planFileReader?.abort();
        this._setPlanStatus('');
        const q = sel => this.overlay.querySelector(sel);
        // Clearing starts an independent unsaved scene.  In particular, do
        // not let the next Save overwrite the project that was open before
        // Clear; the visible Save project control will ask for a fresh name.
        this._activeProject = null;
        this._selectedProjectId = "";
        this.sceneUid = rp3dNewSceneUid();
        this._onboardingEnabled = true;
        this._syncProjectControls();
        // Put the selector back into its explicit unsaved state instead of
        // making an older project look like it is currently open.
        void this._refreshProjectList();
        this.plan.clearAll();
        if (this._savedState) this._savedState.plan_path = null;
        this._syncOnboardingHint();
        this.vp3d.setScene(
            null,
            parseInt(q("#rp-wh")?.value) || 2600,
            parseInt(q("#rp-dh")?.value) || 2100,
            rp3dIntOr(q("#rp-wl")?.value, 900),
            parseInt(q("#rp-wt")?.value) || 2500,
        );
        this._updateApply();
        this._syncInspector(null, true);
        this._setStatus("Scene cleared · save as a new project when ready");
    }

    _sceneExportName() {
        return rp3dSafeFileStem(this._activeProject?.name || this._selectedProject()?.name || "room_scene");
    }

    _roomExportRecords() {
        if (!this.plan?.hasSceneObjects() || !this.vp3d?._roomGrp || !_THREE) {
            throw new Error("The scene has no geometry to export");
        }
        const room = this.vp3d._roomGrp;
        room.updateWorldMatrix(true, true);
        const records = [];
        let meshNumber = 0;
        room.traverse((object) => {
            if (!object.isMesh || !object.geometry?.getAttribute?.("position")) return;
            let cursor = object;
            let selection = null;
            let excluded = false;
            while (cursor) {
                if (cursor.userData?.rpSelectionOverlay || cursor.userData?.selection?.type === "camera") {
                    excluded = true;
                    break;
                }
                if (!selection && cursor.userData?.selection) selection = cursor.userData.selection;
                if (cursor === room) break;
                cursor = cursor.parent;
            }
            if (excluded) return;

            let geometry = object.geometry.clone();
            if (geometry.index) {
                const expanded = geometry.toNonIndexed();
                geometry.dispose();
                geometry = expanded;
            }
            geometry.applyMatrix4(object.matrixWorld);
            if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
            const position = geometry.getAttribute("position");
            const normal = geometry.getAttribute("normal");
            if (!position || !normal || position.count < 3 || position.count % 3 !== 0) {
                geometry.dispose();
                return;
            }
            const positions = new Float32Array(position.count * 3);
            const normals = new Float32Array(position.count * 3);
            for (let index = 0; index < position.count; index++) {
                const offset = index * 3;
                positions[offset] = position.getX(index);
                positions[offset + 1] = position.getY(index);
                positions[offset + 2] = position.getZ(index);
                normals[offset] = normal.getX(index);
                normals[offset + 1] = normal.getY(index);
                normals[offset + 2] = normal.getZ(index);
            }
            geometry.dispose();

            const sourceMaterial = Array.isArray(object.material) ? object.material[0] : object.material;
            const color = sourceMaterial?.color
                ? [sourceMaterial.color.r, sourceMaterial.color.g, sourceMaterial.color.b]
                : [0.8, 0.8, 0.8];
            const opacity = Number.isFinite(sourceMaterial?.opacity) ? Math.max(0, Math.min(1, sourceMaterial.opacity)) : 1;
            const roughness = Number.isFinite(sourceMaterial?.roughness) ? Math.max(0, Math.min(1, sourceMaterial.roughness)) : 0.82;
            const rawName = selection?.type
                ? `${selection.type}_${Number.isInteger(selection.index) ? selection.index + 1 : meshNumber + 1}`
                : object.name || `mesh_${meshNumber + 1}`;
            records.push({
                name: `${rp3dSafeFileStem(rawName, "mesh")}_${meshNumber + 1}`,
                positions,
                normals,
                material: { color, opacity, roughness },
            });
            meshNumber += 1;
        });
        if (!records.length) throw new Error("The scene has no exportable room geometry");
        return records;
    }

    async _exportScene(format) {
        try {
            const records = this._roomExportRecords();
            const stem = this._sceneExportName();
            if (format === "obj") {
                const files = rp3dObjMtlFiles(records);
                const zip = rp3dStoredZip([
                    { name: "scene.obj", data: files.obj },
                    { name: "scene.mtl", data: files.mtl },
                ]);
                rp3dDownloadBlob(new Blob([zip], { type: "application/zip" }), `${stem}_OBJ_MTL.zip`);
                this._setStatus("Scene exported as OBJ + MTL · units: mm");
                return;
            }
            if (format === "glb") {
                const glb = rp3dGlbBytes(records);
                rp3dDownloadBlob(new Blob([glb], { type: "model/gltf-binary" }), `${stem}.glb`);
                this._setStatus("Scene exported as GLB · physical dimensions preserved");
                return;
            }
            throw new Error("Unknown export format");
        } catch (error) {
            console.warn("[RP3D] scene export failed:", error);
            this._setStatus(`Could not export scene: ${error.message || error}`);
        } finally {
            const menu = this.overlay?.querySelector("#rp-scene-export-menu");
            const toggle = this.overlay?.querySelector("#rp-scene-export-toggle");
            if (menu) menu.hidden = true;
            toggle?.setAttribute("aria-expanded", "false");
        }
    }

    /**
     * Call a /multinode_room endpoint and return its payload, or throw.
     *
     * Every failure mode lands on the same path: a transport error, an HTTP
     * error, a body that is not JSON at all (an unhandled server exception
     * answers with HTML), or a JSON body reporting a status other than "ok".
     * Callers decide whether that is fatal; none of them has to remember to
     * guard `.json()` itself.
     */
    async _roomRequest(path, options = {}, failureMessage = "Room request failed") {
        const response = await api.fetchApi(path, options);
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || payload.status !== "ok") {
            throw new Error(payload.message || `${failureMessage} (HTTP ${response.status})`);
        }
        return payload;
    }

    async _projectRequest(path, options = {}) {
        return this._roomRequest(path, options, "Project request failed");
    }

    _setProjectBusy(busy) {
        this._projectBusy = busy;
        const section = this.overlay?.querySelector(".rp-project-section");
        section?.querySelectorAll("button, select").forEach((control) => { control.disabled = busy; });
        const button = section?.querySelector("#rp-project-save");
        if (button) button.textContent = busy ? "Working…" : "Save project";
        if (!busy) this._syncProjectControls();
    }

    _syncProjectControls() {
        const save = this.overlay?.querySelector("#rp-project-save");
        const isUnsaved = !this._activeProject?.id;
        if (save) {
            save.hidden = !isUnsaved;
            save.disabled = this._projectBusy;
        }
        const hasSelectedProject = !!this._selectedProjectId;
        ["#rp-project-duplicate", "#rp-project-rename", "#rp-project-delete", "#rp-project-export"].forEach((selector) => {
            this.overlay?.querySelector(selector)?.toggleAttribute("disabled", this._projectBusy || !hasSelectedProject);
        });
        ["#rp-clear", "#rp-project-import", "#rp-project-open-folder", "#rp-scene-export-toggle"].forEach((selector) => {
            this.overlay?.querySelector(selector)?.toggleAttribute("disabled", this._projectBusy);
        });
        this.overlay?.querySelector("#rp-project-select")?.toggleAttribute("disabled", this._projectBusy);
        this.onProjectState?.();
    }

    _selectedProject() {
        return this._projects.find((project) => project.id === this._selectedProjectId) || null;
    }

    async _promptProjectName(promptText, initialName = "Room project") {
        const answer = await requestEditorValue({ owner: this.overlay, title: promptText, value: initialName });
        if (answer === null) return null;
        const name = answer.trim();
        if (!name) {
            this._setStatus("Enter a project name");
            return null;
        }
        return name;
    }

    async _refreshProjectList() {
        const select = this.overlay?.querySelector("#rp-project-select");
        if (!select) return;
        const addOption = (label, value = "", disabled = false) => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = label;
            option.disabled = disabled;
            select.append(option);
        };
        try {
            const data = await this._projectRequest("/multinode_room/projects");
            const projects = Array.isArray(data.projects) ? data.projects : [];
            const preferredId = this._activeProject?.id || "";
            this._projects = projects;
            if (this._activeProject && !projects.some((project) => project.id === this._activeProject.id)) {
                this._activeProject = null;
            }
            select.replaceChildren();
            if (!projects.length) {
                this._selectedProjectId = "";
                addOption("No saved projects", "", true);
                this._syncProjectControls();
                return;
            }
            if (!this._activeProject?.id) addOption("New project (not saved)", "", true);
            projects.forEach((project) => addOption(project.name || "Untitled room", project.id));
            this._selectedProjectId = projects.some((project) => project.id === preferredId)
                ? preferredId
                : "";
            select.value = this._selectedProjectId;
            this._syncProjectControls();
        } catch (error) {
            console.warn("[RP3D] project list failed:", error);
            this._projects = [];
            this._selectedProjectId = "";
            select.replaceChildren();
            addOption("Projects unavailable", "", true);
            this._syncProjectControls();
        }
    }

    async _saveProject() {
        if (this._projectBusy || this._activeProject?.id) return;
        // Name the project before serialising or writing anything. Cancelling
        // the prompt therefore leaves the current unsaved scene untouched.
        const name = await this._promptProjectName("New project name");
        if (!name) return;
        this._setProjectBusy(true);
        try {
            const sceneJson = await this._save();
            if (!sceneJson) throw new Error("Could not save the current scene");
            const data = await this._persistProjectSnapshot(sceneJson, { id: "", name });
            this._activeProject = data.project;
            this._syncOnboardingHint();
            this._syncProjectControls();
            await this._refreshProjectList();
            this._setStatus(`Project saved: ${data.project.name}`);
        } catch (error) {
            console.warn("[RP3D] project save failed:", error);
            this._setStatus(`Could not save project: ${error.message || error}`);
        } finally {
            this._setProjectBusy(false);
        }
    }

    async _newProject(name = null) {
        if (this._projectBusy) return false;
        name ??= await this._promptProjectName("New project name", "");
        if (!name) return false;
        this._setProjectBusy(true);
        try {
            if (this._activeProject?.id) {
                const sceneJson = await this._save();
                if (!sceneJson) throw new Error("Could not save the current scene");
                if (!await this._autoSaveActiveProject(sceneJson)) throw new Error("Could not save the current project");
            }
            // Create the named empty project before replacing the current scene.
            const data = await this._persistProjectSnapshot("{}", { id: "", name }, null);
            this.clearScene();
            this._resetColors();
            this.vp3d.setSceneColor("furniture", furnitureColors.box);
            // A new project must not inherit the previous project's palette via Undo.
            this.plan._undoStack = [];
            this.plan._redoStack = [];
            this._activeProject = data.project;
            this._selectedProjectId = data.project.id;
            this._syncProjectControls();
            await this._refreshProjectList();
            this._setStatus(`Project created: ${data.project.name}`);
            return true;
        } catch (error) {
            console.warn("[RP3D] new project preparation failed:", error);
            this._setStatus(`Could not start a new project: ${error.message || error}`);
            return false;
        } finally {
            this._setProjectBusy(false);
        }
    }

    async _persistProjectSnapshot(sceneJson, project, planImage = this._planImageDataURL()) {
        return this._projectRequest("/multinode_room/projects/save", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                id: project?.id || "",
                name: project?.name || "Room project",
                scene_json: sceneJson,
                plan_image: planImage,
            }),
        });
    }

    async _openProjectsFolder() {
        if (this._projectBusy) return;
        try {
            await this._projectRequest("/multinode_room/projects/open-folder", { method: "POST" });
            this._setStatus("Room 3D projects folder opened");
        } catch (error) {
            console.warn("[RP3D] open projects folder failed:", error);
            this._setStatus(`Could not open projects folder: ${error.message || error}`);
        }
    }

    async _exportPortableProject() {
        const project = this._selectedProject();
        if (!project || this._projectBusy) {
            if (!project) this._setStatus("Choose a project first");
            return;
        }
        this._setProjectBusy(true);
        try {
            if (this._activeProject?.id === project.id) {
                const sceneJson = await this._save();
                if (!sceneJson) throw new Error("Could not save the current scene");
                const saved = await this._persistProjectSnapshot(sceneJson, this._activeProject);
                this._activeProject = saved.project;
            }
            const response = await api.fetchApi(`/multinode_room/projects/export?id=${encodeURIComponent(project.id)}`);
            if (!response.ok) {
                const payload = await response.json().catch(() => ({}));
                throw new Error(payload.message || `Project export failed (HTTP ${response.status})`);
            }
            const blob = await response.blob();
            rp3dDownloadBlob(blob, `${rp3dSafeFileStem(project.name, "room_project")}.rmsroom`);
            this._setStatus(`Project exported: ${project.name}`);
        } catch (error) {
            console.warn("[RP3D] portable project export failed:", error);
            this._setStatus(`Could not export project: ${error.message || error}`);
        } finally {
            this._setProjectBusy(false);
        }
    }

    async _importPortableProject(file) {
        if (!file || this._projectBusy) return;
        this._setProjectBusy(true);
        let imported = null;
        try {
            const response = await api.fetchApi("/multinode_room/projects/import", {
                method: "POST",
                headers: { "Content-Type": "application/vnd.rmsroom+zip" },
                body: file,
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok || payload.status !== "ok" || !payload.project?.id) {
                throw new Error(payload.message || `Project import failed (HTTP ${response.status})`);
            }
            imported = payload.project;
            this._setStatus(`Project imported: ${imported.name}`);
        } catch (error) {
            console.warn("[RP3D] portable project import failed:", error);
            this._setStatus(`Could not import project: ${error.message || error}`);
        } finally {
            this._setProjectBusy(false);
        }
        if (!imported) return;
        await this._refreshProjectList();
        await this._openProject(imported.id);
    }

    async _autoSaveActiveProject(sceneJson) {
        if (!sceneJson || !this._activeProject?.id) return null;
        try {
            const data = await this._persistProjectSnapshot(sceneJson, this._activeProject);
            this._activeProject = data.project;
            return data.project;
        } catch (error) {
            console.warn("[RP3D] automatic project save failed:", error);
            return null;
        }
    }

    async _openProject(projectId, { currentAlreadySaved = false } = {}) {
        if (this._projectBusy) return;
        this._setProjectBusy(true);
        try {
            // Preserve the current node scene and, if it is named, its saved
            // project snapshot before replacing this editor with another one.
            if (!currentAlreadySaved) {
                const currentSceneJson = await this._save();
                if (!currentSceneJson) throw new Error("Could not save the current scene");
                if (this._activeProject?.id) {
                    const savedProject = await this._autoSaveActiveProject(currentSceneJson);
                    if (!savedProject) throw new Error("Could not save the current project");
                }
            }
            const data = await this._projectRequest(`/multinode_room/projects/open?id=${encodeURIComponent(projectId)}`);
            const scene = JSON.parse(data.scene_json || "{}");
            scene.scene_uid = rp3dNewSceneUid();
            scene.render_path = null;
            scene.project_id = data.project.id;
            scene.project_name = data.project.name;
            const container = this.container;
            this._activeProject = data.project;
            // The same editor instance is reused for a project switch. Fully
            // dispose its old overlay first; otherwise its controls and any
            // Multinode-owned header actions remain stacked in the DOM.
            this.close();
            await this.open(JSON.stringify(scene), { container });
            // Project actions save the new preview immediately, before the
            // scheduled resize frame has initialized its WebGL renderer.
            this._onResize();
            this._setStatus(`Project opened: ${data.project.name}`);
        } catch (error) {
            console.warn("[RP3D] project open failed:", error);
            this._setStatus(`Could not open project: ${error.message || error}`);
        } finally {
            this._setProjectBusy(false);
        }
    }

    async _renameProject(project) {
        const name = await this._promptProjectName("Rename project", project.name || "Room project");
        if (!name) return;
        try {
            const data = await this._projectRequest("/multinode_room/projects/rename", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: project.id, name }),
            });
            if (this._activeProject?.id === project.id) this._activeProject = data.project;
            this._syncProjectControls();
            await this._refreshProjectList();
            this._setStatus(`Project renamed: ${data.project.name}`);
        } catch (error) {
            console.warn("[RP3D] project rename failed:", error);
            this._setStatus(`Could not rename project: ${error.message || error}`);
        }
    }

    async _duplicateProject(project) {
        if (!project?.id || this._projectBusy) return;
        const sourceWasActive = this._activeProject?.id === project.id;
        this._setProjectBusy(true);
        let duplicate = null;
        try {
            if (sourceWasActive) {
                const sceneJson = await this._save();
                if (!sceneJson) throw new Error("Could not save the current scene");
                const saved = await this._persistProjectSnapshot(sceneJson, this._activeProject);
                this._activeProject = saved.project;
            }
            const data = await this._projectRequest("/multinode_room/projects/duplicate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: project.id }),
            });
            duplicate = data.project;
            this._setStatus(`Project duplicated: ${duplicate.name}`);
        } catch (error) {
            console.warn("[RP3D] project duplicate failed:", error);
            this._setStatus(`Could not duplicate project: ${error.message || error}`);
        } finally {
            this._setProjectBusy(false);
        }
        if (!duplicate?.id) return;
        await this._refreshProjectList();
        await this._openProject(duplicate.id, { currentAlreadySaved: sourceWasActive });
    }

    async _deleteProject(project) {
        if (!window.confirm(`Delete project “${project.name}”?`)) return;
        try {
            await this._projectRequest("/multinode_room/projects/delete", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: project.id }),
            });
            if (this._activeProject?.id === project.id) this._activeProject = null;
            this._syncProjectControls();
            await this._refreshProjectList();
            this._setStatus(`Project deleted: ${project.name}`);
        } catch (error) {
            console.warn("[RP3D] project delete failed:", error);
            this._setStatus(`Could not delete project: ${error.message || error}`);
        }
    }

    // Continue setup across saves until the first walls are built.
    _syncOnboardingHint() {
        if (!this.overlay || !this.plan) return;
        // Remove a prior hint even when this scene should not show guidance.
        this.overlay.querySelectorAll(".rp-onboarding-pulse")
            .forEach((element) => element.classList.remove("rp-onboarding-pulse"));
        if (this.plan.hasAnyWall()) this._onboardingEnabled = false;
        if (!this._onboardingEnabled) return;
        const step = !this.plan.img ? "load"
            : !this.plan.scaleRef ? "scale"
            : "wall";
        const targetByStep = {
            load: "#rp-load-plan",
            scale: "#rp-tool-scale",
            wall: "#rp-tool-draw",
        };
        let target = this.overlay.querySelector(targetByStep[step]);
        const page = target?.closest(".rp-unified-mode-page");
        if (page?.hidden) target = this.overlay.querySelector(`button[data-rp-panel-mode="${page.dataset.rpPanelMode}"]`);
        target?.classList.add("rp-onboarding-pulse");
    }

    _onResize() {
        if (!this.overlay) return;
        const p2d = this.overlay.querySelector("#rp-p2d");
        const p3d = this.overlay.querySelector("#rp-p3d");
        // WebGL canvas dimensions use CSS pixels. getBoundingClientRect()
        // returns already-scaled screen pixels under browser/LiteGraph zoom,
        // which made the renderer permanently smaller than its viewport.
        const w2 = p2d?.clientWidth || 0, h2 = p2d?.clientHeight || 0;
        const w3 = p3d?.clientWidth || 0, h3 = p3d?.clientHeight || 0;
        if (this.plan && w2 > 0 && h2 > 0) this.plan.resize(w2, h2);
        if (this.vp3d && w3 > 0 && h3 > 0) {
            this.vp3d.resize(w3, h3);
            if (this._savedState?.orbit_view && !this._restoredOrbitView) {
                const view = this._savedState.orbit_view;
                this.vp3d.camera.position.fromArray(view.position);
                this.vp3d.controls.target.fromArray(view.target);
                this.vp3d.controls.update();
                this._restoredOrbitView = true;
            }
        }
    }

    _buildDOM() {
        // SVG icons (monochrome, inherit currentColor)
        const ICON = {
            ...ROOM_TOOL_ICONS,
            load:   `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 11V2M4.5 5.5L8 2l3.5 3.5M3 14h10"/></svg>`,
            select: `<svg viewBox="0 0 16 16" fill="currentColor"><path d="M3 2.5v11l3.2-3 1.8 4 1.5-.6-1.7-3.9 4.2-.3z"/></svg>`,
            move:   `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v12M8 2L5.5 4.5M8 2l2.5 2.5M8 14l-2.5-2.5M8 14l2.5-2.5M2 8h12M2 8l2.5-2.5M2 8l2.5 2.5M14 8l-2.5-2.5M14 8l-2.5 2.5"/></svg>`,
            rotate: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 6.5A4.5 4.5 0 1 1 10 3"/><path d="M10 3h3v3"/></svg>`,
            wall2:  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12h4V5h8"/><circle cx="2" cy="12" r="1"/><circle cx="6" cy="12" r="1"/><circle cx="6" cy="5" r="1"/><circle cx="14" cy="5" r="1"/></svg>`,
            windowAngle: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13V4h9"/><path d="M3 8h5v5"/><circle cx="3" cy="13" r="1"/><circle cx="3" cy="4" r="1"/><circle cx="12" cy="4" r="1"/></svg>`,
            cornerCut: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12V4h10"/><path d="M3 8h6v4"/><path d="M6 5l5 5M11 5L6 10"/></svg>`,
            camera: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h3l1.5-2h7L17 7h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4"/><path d="M18 10h.01"/></svg>`,
            scale:  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2 8h12M4 5l-2 3 2 3M12 5l2 3-2 3M6 6.5v3M10 6.5v3"/></svg>`,
            clear:  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5h10M6 4.5V2.5h4v2M5 4.5l.7 9.5h4.6l.7-9.5"/></svg>`,
            expand: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3H3v3M10 3h3v3M6 13H3v-3M10 13h3v-3"/><path d="M3 3l4 4M13 3l-4 4M3 13l4-4M13 13l-4-4"/></svg>`,
        };

        const TOOL_BTN = (id, icon, label, shortcut = "") =>
            `<button id="rp-tool-${id}" class="rp-tbtn" title="${label}${shortcut ? ` (${shortcut})` : ""}">${icon}<span>${label}</span></button>`;

        // Standalone mode can share one document stylesheet. Embedded mode
        // receives its own copy inside a ShadowRoot: the original standalone
        // Room Planner uses the same historic #rp-root/.rp-* selectors, so a
        // document-level stylesheet from either editor must never reach the
        // other one.
        let roomStyle = document.getElementById(RP3D_STYLE_ID);
        if (!roomStyle || this.embedded) {
            roomStyle = document.createElement("style");
            roomStyle.id = RP3D_STYLE_ID;
            roomStyle.textContent = `
#rp-root { position:fixed;inset:0;background:#1c1e22;z-index:9999;
           display:flex;flex-direction:column;
           font-family:'Inter','Segoe UI',system-ui,-apple-system,sans-serif;
           color:#e8e4dc;font-size:12px;user-select:none; }
#rp-root *,#rp-root *::before,#rp-root *::after { box-sizing:border-box; }
#rp-root.rp-embedded { position:absolute; z-index:auto; border-radius:12px; overflow:hidden;
    font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif; }
:host { display:block; position:absolute; inset:0; min-width:0; min-height:0; overflow:hidden; border-radius:inherit; }
/* Multinode owns the chrome. Drop the planner's own logo, title and Save button —
 * the Multinode tab header + Generate button cover the same ground. */
#rp-root.rp-embedded .rp-title,
#rp-root.rp-embedded #rp-save { display:none !important; }
/* Multinode exposes project controls in its bottom panel. Keep the internal
   elements mounted for the existing project handlers and state updates. */
#rp-root.rp-embedded .rp-project-section { display:none !important; }
#rp-root.rp-embedded .rp-editor-viewport-status {
    position:absolute; top:12px; left:12px; z-index:11; display:flex; align-items:center; gap:6px;
    pointer-events:none;
}
#rp-root.rp-embedded .rp-output-dimensions-badge {
    display:flex; align-items:center; gap:7px; padding:5px 10px;
    border:1px solid rgba(255,255,255,.10); border-radius:8px;
    background:rgba(14,15,17,.92); color:#f5f5f7;
    font-family:var(--mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
    font-size:9.5px; font-weight:600; line-height:1; letter-spacing:.1em; text-transform:uppercase;
    backdrop-filter:blur(4px); -webkit-backdrop-filter:blur(4px);
    pointer-events:none; user-select:none;
}
#rp-root.rp-embedded .rp-output-dimensions-badge::before {
    content:""; width:6px; height:6px; flex:0 0 6px; border-radius:50%; background:var(--one-acc);
}
#rp-root.rp-embedded .rp-room-actions-slot > .ro-room-actions {
    position:static; display:grid; width:100%; min-width:0;
    grid-template-columns:minmax(0,1fr); gap:var(--rp-control-gap, 6px); transform:none;
}
#rp-root.rp-embedded .rp-room-history-slot > .ro-room-history-actions {
    position:static; display:grid; width:100%; min-width:0;
    grid-template-columns:repeat(2,minmax(0,1fr)); gap:var(--rp-control-gap, 6px); transform:none;
}
#rp-root.rp-embedded .rp-room-actions-slot .ro-pillbtn,
#rp-root.rp-embedded .rp-room-history-slot .ro-pillbtn {
    position:static; display:flex; align-items:center; justify-content:center; gap:6px;
    width:100%; min-width:0; height:30px; padding:0 8px; border-radius:8px;
    border:1px solid var(--border); background:var(--pill); color:var(--muted2);
    font-family:inherit; font-size:11.5px; font-weight:600; cursor:pointer;
    transition:background .15s ease,color .15s ease,border-color .15s ease;
}
#rp-root.rp-embedded .rp-room-actions-slot .ro-pillbtn:hover { background:var(--pill-hi); color:var(--txt-2); }
#rp-root.rp-embedded .rp-room-history-slot .ro-pillbtn:hover { background:var(--pill-hi); color:var(--txt-2); }
#rp-root.rp-embedded .rp-room-history-slot .ro-pillbtn { padding:0; }
#rp-root.rp-embedded .rp-room-actions-slot .ro-room-save-btn {
    grid-column:1 / -1; background:color-mix(in srgb,var(--acc) 12%,var(--surf));
    color:var(--acc); border-color:color-mix(in srgb,var(--acc) 72%,var(--border));
}
#rp-root.rp-embedded .rp-editor-layout-toggle {
    display:grid; place-items:center; flex:0 0 26px;
    width:26px; height:26px; padding:0; border:1px solid rgba(255,255,255,.10); border-radius:8px;
    background:rgba(14,15,17,.92); color:#f5f5f7; cursor:pointer;
    pointer-events:auto;
    backdrop-filter:blur(4px); -webkit-backdrop-filter:blur(4px);
}
#rp-root.rp-embedded .rp-editor-layout-toggle:hover,
#rp-root.rp-embedded .rp-editor-layout-toggle:focus-visible {
    border-color:color-mix(in srgb, var(--one-acc) 64%, rgba(255,255,255,.10));
    color:var(--one-acc); outline:none;
}
#rp-root.rp-embedded .rp-editor-layout-toggle svg {
    display:block; width:14px; height:14px; fill:none; stroke:currentColor; stroke-width:1.8;
    stroke-linecap:round; stroke-linejoin:round;
}
/* Reflow the header toolbar and the secondary toolbar so every input remains
 * accessible inside a narrow embedded viewport (no clipping, no overlap). */
#rp-root.rp-embedded .rp-h,
#rp-root.rp-embedded .rp-tb { flex-wrap:wrap; height:auto; row-gap:6px; padding:6px 12px;
    background:#212227; border-bottom:1px solid #2c2e32; }
#rp-root.rp-embedded .rp-h > *,
#rp-root.rp-embedded .rp-tb > * { flex-shrink:0; }
/* Global tools panel (CEILING toggle + wall/door/win inputs) is absolute by
 * default; in embedded mode dock it inline so it joins the wrap flow. */
#rp-root.rp-embedded .rp-global-tools { position:static; transform:none; left:auto; }
/* Camera tools strip (CAMERA, aspect, focal, color, opacity, mode) sits over the
 * 3D viewport; pin it at the top with a translucent background and let it wrap. */
#rp-root.rp-embedded .rp-camera-tools { flex-wrap:wrap; height:auto; min-height:40px;
    background:rgba(28,29,33,.78); backdrop-filter:blur(6px); }
/* Multinode embedded skin. Keep planner behavior, but make the controls read as
 * part of the Multinode shell instead of the standalone RMS editor. */
#rp-root.rp-embedded {
    --one-acc: var(--acc, #7fc98a);
    --one-acc-txt: var(--acc-txt, #1c1d20);
    --one-card: var(--card, #191a1e);
    --one-col: var(--col, #212227);
    --one-ctl: var(--ctl, #26272b);
    --one-line: var(--border, rgba(255,255,255,.06));
    --one-line-strong: var(--border-hi, rgba(255,255,255,.14));
    --one-txt: var(--txt, #e7e8ea);
    --one-muted: var(--muted, #6f737a);
    --one-muted2: var(--muted2, #9a9ea6);
    --rp-layout-gap: var(--ro-layout-gap, 8px);
    --rp-control-gap: 6px;
    --rp-left-panel-width: 132px;
    --rp-right-panel-width: var(--ro-side-panel-width, 300px);
    background: transparent;
    color: var(--one-txt);
}
#rp-root.rp-embedded .rp-vp,
#rp-root.rp-embedded .rp-pn {
    background: transparent;
}
#rp-root.rp-embedded .rp-h,
#rp-root.rp-embedded .rp-tb {
    min-height: 42px;
    padding: 7px 12px;
    gap: 8px;
    background: var(--one-col);
    border-bottom: 1px solid var(--one-line);
}
#rp-root.rp-embedded .rp-tbtn,
#rp-root.rp-embedded .rp-chip,
#rp-root.rp-embedded .rp-fullbtn,
#rp-root.rp-embedded .rp-modebtn,
#rp-root.rp-embedded .rp-camera-list-close {
    /* Shell button contract — see --btn-* on .rms-one in multinode.js. */
    min-height: 30px;
    border-radius: 8px;
    border-color: var(--btn-border, var(--one-line));
    background: var(--btn-bg, var(--one-ctl));
    color: var(--btn-fg, var(--one-muted2));
    letter-spacing: 0;
    text-transform: none;
    font-size: 11px;
    font-weight: 600;
}
#rp-root.rp-embedded .rp-tbtn {
    padding: 0 10px;
}
#rp-root.rp-embedded .rp-chip {
    height: 26px;
    min-width: 32px;
}
#rp-root.rp-embedded .rp-tbtn:hover,
#rp-root.rp-embedded .rp-chip:hover,
#rp-root.rp-embedded .rp-fullbtn:hover,
#rp-root.rp-embedded .rp-modebtn:hover,
#rp-root.rp-embedded .rp-camera-list-close:hover {
    background: var(--btn-bg-hover, var(--surf-hi, #2e3034));
    border-color: var(--one-line-strong);
    color: var(--btn-fg-hover, var(--one-txt));
}
#rp-root.rp-embedded .rp-tbtn.rp-active,
#rp-root.rp-embedded .rp-chip.rp-active,
#rp-root.rp-embedded .rp-fullbtn.rp-active,
#rp-root.rp-embedded .rp-modebtn.rp-active {
    background: var(--btn-on-bg, color-mix(in srgb, var(--one-acc) 12%, var(--one-ctl)));
    border-color: var(--btn-on-border, color-mix(in srgb, var(--one-acc) 72%, var(--one-line)));
    color: var(--btn-on-fg, var(--one-txt));
    box-shadow: var(--btn-on-shadow, none);
}
#rp-root.rp-embedded .rp-tbtn.rp-active:hover,
#rp-root.rp-embedded .rp-chip.rp-active:hover,
#rp-root.rp-embedded .rp-fullbtn.rp-active:hover,
#rp-root.rp-embedded .rp-modebtn.rp-active:hover {
    background: var(--btn-on-bg-hover, var(--surf-hi, #2e3034));
    color: var(--btn-on-fg, var(--one-txt));
    filter: var(--btn-on-filter, none);
}
@keyframes rp-onboarding-pulse {
    0%, 100% {
        border-color: color-mix(in srgb, var(--one-acc) 52%, var(--one-line));
        box-shadow: 0 0 0 0 color-mix(in srgb, var(--one-acc) 0%, transparent);
        filter: brightness(1);
    }
    50% {
        border-color: var(--one-acc);
        box-shadow: 0 0 16px -3px color-mix(in srgb, var(--one-acc) 76%, transparent),
            inset 0 0 0 1px color-mix(in srgb, var(--one-acc) 34%, transparent);
        filter: brightness(1.12);
    }
}
#rp-root.rp-embedded :is(.rp-tbtn,.rp-unified-mode-tab).rp-onboarding-pulse {
    animation: rp-onboarding-pulse 1.6s ease-in-out infinite;
    color: var(--one-txt);
}
@media (prefers-reduced-motion: reduce) {
    #rp-root.rp-embedded :is(.rp-tbtn,.rp-unified-mode-tab).rp-onboarding-pulse { animation: none; }
}
#rp-root.rp-embedded .rp-in,
#rp-root.rp-embedded .rp-pos-in {
    height: 30px;
    border-radius: 8px;
    border-color: var(--one-line);
    background: var(--one-ctl);
    color: var(--one-txt);
}
#rp-root.rp-embedded .rp-in:focus,
#rp-root.rp-embedded .rp-pos-in:focus {
    border-color: var(--one-line-strong);
}
#rp-root.rp-embedded .rp-lbl,
#rp-root.rp-embedded .rp-u,
#rp-root.rp-embedded .rp-res,
#rp-root.rp-embedded .rp-pct,
#rp-root.rp-embedded .rp-cam,
#rp-root.rp-embedded #rp-status {
    color: var(--one-muted);
}
#rp-root.rp-embedded .rp-selected-tools,
#rp-root.rp-embedded .rp-box-tools,
#rp-root.rp-embedded .rp-camera-list,
#rp-root.rp-embedded .rp-cam-item {
    border-color: var(--one-line);
    border-radius: 10px;
    background: var(--one-ctl);
}
#rp-root.rp-embedded .rp-side-panel {
    top: 52px;
    bottom: 12px;
    width: 148px;
    gap: 8px;
    padding: 12px;
    border: 1px solid var(--one-line);
    border-radius: 12px;
    background: var(--one-col);
    box-shadow: 0 14px 34px -18px rgba(0,0,0,.8);
}
#rp-root.rp-embedded .rp-tools-panel {
    left: 12px;
}
#rp-root.rp-embedded .rp-furniture-panel {
    right: 12px;
}
#rp-root.rp-embedded .rp-side-panel .rp-tbtn {
    width: 100%;
    justify-content: flex-start;
}
#rp-root.rp-embedded .rp-camera-tools,
#rp-root.rp-embedded .rp-vctrl {
    background: rgba(33,34,39,.92);
    border-bottom: 1px solid var(--one-line);
    color: var(--one-muted2);
    backdrop-filter: none;
}
#rp-root.rp-embedded .rp-switch span {
    border-color: var(--one-line);
    background: #3a3c41;
}
#rp-root.rp-embedded .rp-switch span::after {
    background: #fff;
}
#rp-root.rp-embedded .rp-switch input:checked + span {
    background: var(--one-acc);
    border-color: var(--one-acc);
}
#rp-root.rp-embedded .rp-switch input:checked + span::after {
    background: #fff;
}
#rp-root.rp-embedded .rp-scrub,
#rp-root.rp-embedded .rp-range,
#rp-root.rp-embedded .rp-pos-scrub {
    -webkit-appearance: none;
    appearance: none;
    height: 6px;
    border-radius: 3px;
    background: var(--range-track, #2c2d31);
    accent-color: var(--one-acc);
}
#rp-root.rp-embedded .rp-scrub::-webkit-slider-thumb,
#rp-root.rp-embedded .rp-range::-webkit-slider-thumb,
#rp-root.rp-embedded .rp-pos-scrub::-webkit-slider-thumb {
    width: 14px;
    height: 14px;
    background: var(--one-acc);
    box-shadow: 0 1px 4px rgba(0,0,0,.55);
}
#rp-root.rp-embedded .rp-scrub::-moz-range-track,
#rp-root.rp-embedded .rp-range::-moz-range-track,
#rp-root.rp-embedded .rp-pos-scrub::-moz-range-track {
    height: 6px;
    border: 0;
    border-radius: 3px;
    background: var(--range-track, #2c2d31);
}
#rp-root.rp-embedded .rp-scrub::-moz-range-thumb,
#rp-root.rp-embedded .rp-range::-moz-range-thumb,
#rp-root.rp-embedded .rp-pos-scrub::-moz-range-thumb {
    width: 14px;
    height: 14px;
    border: 0;
    border-radius: 50%;
    background: var(--one-acc);
    box-shadow: 0 1px 4px rgba(0,0,0,.55);
}
#rp-root.rp-embedded .rp-color {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    border-color: var(--one-line);
    background: var(--one-ctl);
}
#rp-root.rp-embedded .rp-s {
    background: var(--one-col);
    border-top: 0;
    justify-content: center;
    gap: 14px;
    padding: 0 12px;
    border-radius: 12px;
    margin: 0;
}
#rp-root.rp-embedded .rp-s #rp-status {
    display: none;
}
#rp-root.rp-embedded .rp-s #rp-selected-tools {
    flex: 0 0 auto;
    height: 24px;
    padding: 0 10px;
    margin: 0;
    border-radius: 8px;
}
#rp-root.rp-embedded .rp-s .rp-object-pos {
    position: static;
    left: auto;
    top: auto;
    transform: none;
    flex: 0 0 auto;
}
/* Embedded panel geometry: no standalone header/strips. Controls become
 * independent rounded Multinode panels over the viewports. */
#rp-root.rp-embedded .rp-h {
    display: none !important;
}
#rp-root.rp-embedded .rp-tb {
    position: absolute;
    top: 12px;
    /* Anchor the left toolbar to the 2D viewport region — 3D dimensions have
     * been moved to #rp-tb-3d which lives inside #rp-p3d. */
    left: 12px;
    right: 50%;
    margin-right: 8px;
    z-index: 9;
    width: auto;
    min-height: 0;
    max-height: 112px;
    overflow-x: hidden;
    overflow-y: auto;
    padding: 10px;
    border: 0;
    border-radius: 12px;
    background: var(--one-col);
    box-shadow: none;
}
/* 3D dimensions toolbar — anchored to and centered over the 3D viewport.
 * Auto-hides with the viewport because it's a child of #rp-p3d. */
#rp-root.rp-embedded #rp-tb-3d {
    position: absolute;
    top: 12px;
    left: 14px;
    right: 176px;
    transform: none;
    z-index: 9;
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: none;
    min-height: 0;
    max-height: 112px;
    overflow-x: auto;
    overflow-y: auto;
    padding: 10px;
    border: 0;
    border-radius: 12px;
    background: var(--one-col);
    box-shadow: none;
    pointer-events: auto;
}
#rp-root.rp-embedded #rp-tb-3d .rp-dim { flex: 0 0 auto; }
#rp-root.rp-embedded .rp-sep {
    display: none;
}
#rp-root.rp-embedded .rp-vp {
    position: relative;
    padding: 0;
}
#rp-root.rp-embedded .rp-pn + .rp-pn {
    border-left: 0;
}
#rp-root.rp-embedded .rp-side-panel {
    top: 52px;
    bottom: 14px;
    width: 148px;
    box-shadow: none;
    overflow-x: hidden;
    overflow-y: auto;
}
#rp-root.rp-embedded .rp-tools-panel {
    left: 14px;
}
#rp-root.rp-embedded .rp-furniture-panel {
    left: auto;
    right: 14px;
}
#rp-root.rp-embedded .rp-planctrl {
    top: 78px;
    left: 50%;
    right: auto;
    transform: translateX(-50%);
    height: 34px;
    width: auto;
    min-width: 214px;
    padding: 0 10px;
    gap: 8px;
    border: 0;
    border-radius: 12px;
    background: var(--one-col);
    box-shadow: none;
    pointer-events: auto;
}
#rp-root.rp-embedded .rp-camera-tools {
    top: 78px;
    left: auto;
    right: 14px;
    bottom: 14px;
    width: 148px;
    min-height: 0;
    max-height: none;
    flex-direction: column;
    justify-content: flex-start;
    align-items: stretch;
    align-content: stretch;
    gap: 8px;
    padding: 12px;
    border: 0;
    border-radius: 12px;
    background: var(--one-col);
    box-shadow: none;
    overflow-x: hidden;
    overflow-y: auto;
    pointer-events: auto;
}
#rp-root.rp-embedded .rp-camera-tools .rp-camset {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
#rp-root.rp-embedded .rp-camera-tools .rp-lbl,
#rp-root.rp-embedded .rp-camera-tools .rp-res,
#rp-root.rp-embedded .rp-camera-tools .rp-u,
#rp-root.rp-embedded .rp-camera-tools .rp-pct {
    margin: 0;
    text-align: left;
}
#rp-root.rp-embedded .rp-camera-tools .rp-range {
    width: 100%;
}
#rp-root.rp-embedded .rp-camera-tools .rp-color {
    width: 100%;
}
#rp-root.rp-embedded .rp-camera-tools #rp-render-mode,
#rp-root.rp-embedded .rp-camera-tools #rp-full-3d {
    width: 100%;
}
#rp-root.rp-embedded .rp-camera-tools > * {
    pointer-events: auto;
}
#rp-root.rp-embedded .rp-vctrl {
    border: 0;
}
#rp-root.rp-embedded .rp-viewport-fullbtn {
    position: absolute;
    top: 78px;
    right: 176px;
    z-index: 7;
    width: 30px;
    height: 30px;
    box-shadow: none;
}
#rp-root.rp-embedded .rp-camera-list {
    top: 62px;
    right: 14px;
    border-radius: 12px;
    background: var(--one-col);
}
#rp-root button { font-family:inherit;cursor:pointer;transition:color .15s,background .15s,border-color .15s; }
#rp-root canvas { display:block;width:100%;height:100%; }
#rp-root #rp-selection-frame { position:absolute;pointer-events:none;overflow:hidden;stroke:color-mix(in srgb,var(--studio-active-color,var(--acc,#b9de80)) 85%,white); }
#rp-selection-frame path { vector-effect:non-scaling-stroke; }
#rp-root svg { display:inline-block;vertical-align:middle; }
#rp-root.rp-drag { outline:2px dashed #e8e4dc;outline-offset:-12px; }
#rp-root.rp-drag::after { content:"DROP TO LOAD PLAN";position:absolute;inset:0;display:flex;
           align-items:center;justify-content:center;font-size:14px;letter-spacing:4px;
           color:#e8e4dc;background:rgba(28,30,34,.78);pointer-events:none;z-index:50; }

.rp-h    { display:flex;align-items:center;height:52px;padding:0 24px;
           background:#1c1e22;border-bottom:1px solid #2c2e32;flex-shrink:0;gap:14px; }
.rp-title{ font-size:11px;letter-spacing:4px;text-transform:uppercase;color:#e8e4dc;font-weight:500; }
.rp-spacer { flex:1; }
.rp-save { background:#e8e4dc;color:#1c1e22;border:none;padding:9px 28px;border-radius:2px;
           font-size:11px;font-weight:600;letter-spacing:3px;text-transform:uppercase; }
.rp-save:hover { background:#fff; }
.rp-save:disabled { opacity:.5;cursor:default; }

.rp-tb   { position:relative;display:flex;align-items:center;gap:4px;min-height:52px;
           height:auto;padding:6px 20px 7px;background:#1c1e22;border-bottom:1px solid #2c2e32;
           flex-shrink:0;overflow:visible; }
.rp-tbtn { display:inline-flex;align-items:center;gap:7px;background:transparent;
           color:#8a8c90;border:1px solid transparent;padding:5px 11px;border-radius:2px;
           font-size:10.5px;letter-spacing:1.5px;text-transform:uppercase; }
.rp-tbtn svg { width:13px;height:13px;flex-shrink:0; }
.rp-tbtn:hover { color:#e8e4dc;background:#26282c; }
.rp-tbtn.rp-active { color:#1c1e22;background:#e8e4dc; }
.rp-sep  { width:1px;height:18px;background:#2c2e32;margin:0 6px; }

.rp-lbl  { font-size:9.5px;color:#5a5c60;letter-spacing:1.5px;text-transform:uppercase;margin-left:4px; }
.rp-in   { width:60px;padding:4px 7px;border-radius:2px;background:#26282c;border:1px solid #2c2e32;
           color:#e8e4dc;font-family:inherit;font-size:11px;outline:none; }
.rp-in:focus { border-color:#5a5c60; }
.rp-in::-webkit-inner-spin-button,.rp-in::-webkit-outer-spin-button{-webkit-appearance:none;margin:0;}
.rp-u    { color:#5a5c60;font-size:10px;margin-left:-2px; }
.rp-dim  { display:flex;flex-direction:column;justify-content:center;gap:6px;height:44px;margin:0 4px; }
.rp-dim-row{ display:flex;align-items:center;gap:5px;height:20px; }
.rp-selected-tools{ display:flex;align-items:center;gap:8px;height:30px;margin-left:0;padding:0 12px;
           min-width:max-content;border:1px solid #2c2e32;background:#202226;border-radius:2px; }
.rp-selected-tools .rp-lbl{ white-space:nowrap; }
.rp-kitchen-row{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;}
.rp-kitchen-row .rp-in{width:80px!important;}
#rp-root #rp-kitchen-tools [hidden]{display:none!important;}
.rp-floor-tools{ display:none; }
.rp-global-tools{ position:absolute;top:10px;left:75%;transform:translateX(-50%);
           display:flex;align-items:center;gap:4px;z-index:3; }
.rp-color-section{display:flex;flex-direction:column;gap:4px;min-width:0}
#rp-root .rp-color-group{min-width:0;margin:0;padding:0}
#rp-root .rp-color-group-title{margin:0 0 4px;padding:4px 0 0;border-top:1px solid var(--one-line,#ffffff14);font:600 10px/1.4 'Segoe UI',sans-serif;color:var(--one-acc,#bfd987);text-align:center}
#rp-root .rp-primitive-group-title{grid-column:1 / -1;width:100%;margin:4px 0 0}
#rp-root .rp-color-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 14px}
#rp-root .rp-color-field{display:grid;grid-template-columns:minmax(0,1fr) 24px;align-items:center;gap:5px;min-width:0}
#rp-root .rp-single-color{grid-template-columns:minmax(0,1fr) 34px 24px;gap:12px}
#rp-root .rp-color-field.rp-color-pair{grid-template-columns:minmax(0,1fr) 24px 24px}
#rp-root .rp-color-field .rp-color{width:24px;height:24px;padding:0;border-radius:7px;justify-self:end}
#rp-root .rp-color-field.rp-color-selected{background:color-mix(in srgb,var(--one-acc,#bfd987) 14%,transparent);box-shadow:0 0 0 2px color-mix(in srgb,var(--one-acc,#bfd987) 14%,transparent);border-radius:5px}
#rp-root .rp-color-field.rp-color-selected .rp-color-label{color:var(--one-acc,#bfd987);font-weight:600}
#rp-root .rp-color-label{display:flex;align-items:center;gap:5px;min-width:0}
#rp-root .rp-color-label :is(svg,i){flex:0 0 14px;width:14px;height:14px}
#rp-root .rp-color-label>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#rp-root .rp-single-color .rp-switch:focus-within{outline:1px solid var(--one-acc,#b8dd80);outline-offset:2px;border-radius:10px}
.rp-switch{ position:relative;display:inline-flex;align-items:center;width:34px;height:18px; }
.rp-switch input{ position:absolute;opacity:0;pointer-events:none; }
.rp-switch span{ width:34px;height:18px;border:1px solid #3a3c40;border-radius:9px;background:#26282c;
                 transition:background .15s,border-color .15s; }
.rp-switch span::after{ content:"";position:absolute;width:12px;height:12px;left:3px;top:3px;
                        border-radius:50%;background:#8a8c90;transition:transform .15s,background .15s; }
.rp-switch input:checked + span{ background:#e8e4dc;border-color:#e8e4dc; }
.rp-switch input:checked + span::after{ transform:translateX(16px);background:#1c1e22; }
.rp-camera-tools{ position:absolute;top:0;left:0;right:0;
           display:flex;align-items:center;justify-content:center;gap:8px;height:40px;padding:0 14px;
           border:0;background:#202226;border-radius:0;
           z-index:4;pointer-events:none; }
.rp-camera-tools > *{ pointer-events:auto; }
.rp-camera-tools.rp-camera-disabled [data-aspect],
.rp-camera-tools.rp-camera-disabled [data-focal]{ opacity:.38;cursor:default;pointer-events:none; }
.rp-camera-tools.rp-camera-disabled #rp-cam-res{ color:#5a5c60;min-width:116px; }
.rp-box-tools.rp-camera-disabled{ opacity:.45; }
.rp-box-tools.rp-camera-disabled input{ pointer-events:none; }
.rp-box-tools{ display:none;flex-direction:column;gap:4px;margin-left:6px;padding:6px 8px;
           border:1px solid #2c2e32;background:#202226;border-radius:2px; }
.rp-sun-control{display:grid;grid-template-columns:76px minmax(0,1fr) 42px;align-items:center;gap:6px;min-height:28px;}
.rp-sun-control .rp-range{width:100%;min-width:0;}
.rp-box-dim{ display:flex;align-items:center;gap:5px;height:20px; }
.rp-box-dim .rp-scrub{ width:86px; }
.rp-box-dim .rp-in{ width:58px; }
.rp-side-panel{ position:absolute;top:40px;bottom:0;width:126px;z-index:4;
           display:flex;flex-direction:column;gap:7px;padding:11px 9px;
           border:0;background:transparent;border-radius:0;backdrop-filter:none;
           overflow:auto; }
.rp-tools-panel{ left:0;border-right:none; }
.rp-furniture-panel{ right:0;border-left:none; }
.rp-library-settings{grid-column:1 / -1;display:flex;flex-direction:column;gap:7px;width:100%;padding:8px 0 12px;flex-shrink:0}
.rp-library-settings[hidden],.rp-library-settings [hidden]{display:none!important}
.rp-library-settings label{display:grid;grid-template-columns:76px minmax(0,1fr);align-items:center;gap:6px;font:10px 'Segoe UI',sans-serif;color:var(--one-muted,#b8b9b3)}
.rp-library-settings :is(select,input){width:100%;min-width:0;height:28px;padding:0 7px;border:0;border-radius:7px;background:var(--one-ctl,#464944);color:var(--one-txt,#e8e5d9);font:10px 'Segoe UI',sans-serif}
.rp-library-settings .rp-library-dimension{grid-template-columns:55px minmax(0,1fr) 46px;gap:6px}
.rp-library-settings .rp-library-dimension .rp-scrub{padding:0;height:16px;background:transparent;border:0;border-radius:0;accent-color:var(--one-acc,#e9c9a4)}
.rp-library-settings .rp-library-dimension .rp-in{width:46px;padding:0 2px;text-align:center}
.rp-library-models{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin:2px 0 8px}
.rp-library-choice{display:flex;flex-direction:column;align-items:center;min-width:0;padding:3px 2px 7px;border:1px solid transparent;border-radius:10px;background:var(--one-ctl,#464944);color:var(--one-txt,#e8e5d9);cursor:pointer}
.rp-library-choice img{width:100%;height:66px;object-fit:contain;pointer-events:none}
.rp-library-choice span{max-width:100%;font:9px 'Segoe UI',sans-serif;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rp-library-choice.rp-active{background:var(--forge-active-button-bg,#657158);color:var(--forge-active-button-fg,#fff);border-color:var(--one-acc,#e9c9a4)}
.rp-library-settings select option{background:var(--one-col,#343831);color:var(--one-txt,#e8e5d9)}

.rp-side-panel .rp-lbl{ margin:0 0 4px 1px; }
.rp-side-panel .rp-tbtn{ width:100%;justify-content:flex-start;padding:7px 8px;gap:8px; }
.rp-side-panel .rp-tbtn span{ overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
.rp-furniture-panel .rp-box-tools{ width:100%;margin:2px 0 0 0;padding:7px 6px;gap:6px;
           background:rgba(38,40,44,.34); }
.rp-furniture-panel .rp-box-dim{ height:auto;display:grid;grid-template-columns:12px 1fr;gap:4px 5px; }
.rp-furniture-panel .rp-box-dim .rp-lbl{ grid-column:1;grid-row:1 / span 2;align-self:center;margin:0; }
.rp-furniture-panel .rp-box-dim .rp-scrub{ grid-column:2;width:100%; }
.rp-furniture-panel .rp-box-dim .rp-in{ grid-column:2;width:100%;height:22px; }
.rp-camset{ display:flex;align-items:center;gap:3px; }
.rp-chip{ display:inline-flex;align-items:center;justify-content:center;height:24px;min-width:31px;
          padding:0 6px;border:1px solid #3a3c40;border-radius:2px;background:transparent;
          color:#8a8c90;font-size:9px;font-weight:600;letter-spacing:.3px; }
.rp-chip:hover,.rp-chip.rp-active{ color:#e8e4dc;background:#26282c;border-color:#5a5c60; }
.rp-aspect-icon{ display:block;border:2px solid currentColor;border-radius:1px; }
.rp-aspect-16-9{ width:18px;height:10px; }
.rp-aspect-4-3{ width:16px;height:12px; }
.rp-aspect-1-1{ width:13px;height:13px; }
.rp-aspect-3-4{ width:12px;height:16px; }
.rp-aspect-9-16{ width:10px;height:18px; }
.rp-res{ color:#8a8c90;font-size:10px;font-variant-numeric:tabular-nums;min-width:74px;text-align:right; }
.rp-scrub{ -webkit-appearance:none;appearance:none;width:108px;height:3px;background:#2c2e32;
           border-radius:2px;outline:none;cursor:ew-resize;margin:0; }
.rp-scrub::-webkit-slider-thumb{ -webkit-appearance:none;appearance:none;width:10px;height:10px;
                                 background:#8a8c90;border-radius:50%;border:none;cursor:ew-resize; }
.rp-scrub::-moz-range-thumb{ width:10px;height:10px;background:#8a8c90;border-radius:50%;
                             border:none;cursor:ew-resize; }
.rp-scrub:hover::-webkit-slider-thumb{ background:#e8e4dc; }
.rp-scrub:hover::-moz-range-thumb{ background:#e8e4dc; }

.rp-vp   { position:relative;flex:1;display:flex;min-height:0;background:#1c1e22; }
#rp-root #rp-snap-toast { position:absolute;top:14px;right:14px;z-index:25;display:flex;align-items:center;gap:7px;padding:10px 13px;border-radius:10px;background:var(--one-col,#242424);color:var(--one-txt,#c6c8cc);font-size:12px;line-height:18px;pointer-events:none;box-shadow:0 3px 14px #0003; }
#rp-root #rp-snap-toast.rp-snap-on { color:var(--one-acc,#bfd987); }
#rp-root #rp-snap-toast[hidden] { display:none; }
#rp-root.rp-embedded #rp-snap-toast { right:calc(var(--rp-right-panel-width) + var(--rp-layout-gap) + 14px); }
.rp-pn   { flex:1;position:relative;overflow:hidden;background:#1c1e22; }
/* Embedded mode lets the host theme drive the viewport panes. */
#rp-root.rp-embedded .rp-vp,
#rp-root.rp-embedded .rp-pn { background: var(--one-col) !important; }
.rp-pn + .rp-pn { border-left:none; }
#rp-root.rp-full-2d #rp-p3d,
#rp-root.rp-full-3d #rp-p2d { display:none; }
#rp-root.rp-full-2d .rp-pn,
#rp-root.rp-full-3d .rp-pn { border-left:none; }
.rp-pl   { display:none;position:absolute;top:14px;left:18px;font-size:9px;letter-spacing:2.5px;
           color:#5a5c60;pointer-events:none;z-index:1;text-transform:uppercase;font-weight:500; }
.rp-vctrl{ position:absolute;top:0;right:0;display:flex;align-items:center;justify-content:center;gap:10px;
           height:40px;padding:0 14px;background:#202226;
           border:0;border-radius:0;z-index:3;backdrop-filter:none;
           pointer-events:none; }
/* Make container itself click-through so canvas drag still works under it;
   but its individual controls remain clickable */
.rp-vctrl > input,.rp-vctrl > button { pointer-events:auto; }
.rp-vctrl .rp-lbl { margin-left:0; }
.rp-planctrl{ left:0;right:0;transform:none; }
.rp-fullbtn{ display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;
             padding:0;border:1px solid #3a3c40;border-radius:2px;background:transparent;
             color:#8a8c90; }
.rp-fullbtn svg{ width:13px;height:13px; }
.rp-fullbtn:hover,.rp-fullbtn.rp-active{ color:#e8e4dc;background:#26282c;border-color:#5a5c60; }
.rp-display-mode-options{ display:grid;grid-template-columns:minmax(0,1fr);gap:var(--rp-control-gap, 6px);width:100%; }
.rp-modebtn{ display:inline-flex;align-items:center;justify-content:center;height:22px;padding:0 8px;
             border:1px solid #3a3c40;border-radius:2px;background:transparent;color:#8a8c90;
             font-size:9px;letter-spacing:1.5px;text-transform:uppercase; }
.rp-modebtn:hover,.rp-modebtn.rp-active{ color:#e8e4dc;background:#26282c;border-color:#5a5c60; }
.rp-camera-list{ position:absolute;top:52px;right:14px;display:none;flex-direction:column;gap:8px;
                 width:230px;max-height:340px;padding:10px;background:rgba(28,30,34,.94);
                 border:1px solid #3a3c40;border-radius:2px;z-index:8;backdrop-filter:blur(6px); }
.rp-camera-list-head{ display:flex;align-items:center;gap:8px; }
.rp-camera-list-title{ flex:1;color:#8a8c90;font-size:9px;letter-spacing:1.8px;text-transform:uppercase; }
.rp-camera-list-close{ display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;
                       border:1px solid #3a3c40;border-radius:2px;background:transparent;color:#8a8c90;
                       font-size:14px;line-height:1;padding:0; }
.rp-camera-list-close:hover{ color:#e8e4dc;background:#26282c;border-color:#5a5c60; }
.rp-camera-list-items{ display:flex;flex-direction:column;gap:4px;overflow:auto; }
.rp-cam-item{ display:flex;flex-direction:column;align-items:flex-start;gap:3px;width:100%;
              padding:7px 8px;border:1px solid #2c2e32;border-radius:2px;background:#202226;
              color:#e8e4dc;text-align:left; }
.rp-cam-item:hover{ border-color:#5a5c60;background:#26282c; }
.rp-cam-item span{ font-size:10px;letter-spacing:1.5px;text-transform:uppercase; }
.rp-cam-item small{ color:#8a8c90;font-size:9px;font-variant-numeric:tabular-nums; }
.rp-cam-empty{ color:#8a8c90;font-size:10px;letter-spacing:1px;padding:8px; }

.rp-color{ -webkit-appearance:none;appearance:none;width:22px;height:22px;padding:0;
           border:1px solid #3a3c40;border-radius:2px;background:transparent;cursor:pointer; }
.rp-color::-webkit-color-swatch-wrapper { padding:2px; }
.rp-color::-webkit-color-swatch { border:none;border-radius:1px; }
.rp-color::-moz-color-swatch { border:none;border-radius:1px; }
.rp-color-input{ display:none !important; }
.rp-color-trigger{ display:block; }
.rp-color-trigger:focus-visible{ outline:1px solid #e8e4dc;outline-offset:2px; }
.rp-inline-color-picker{ display:flex;flex-direction:column;gap:5px;width:176px;padding:8px;
                         border:1px solid #3a3c40;border-radius:4px;background:#202226;color:#e8e4dc; }
.rp-inline-color-picker.rp-picker-disabled > :not(.rp-inline-color-head),
.rp-inline-color-picker.rp-picker-disabled .rp-inline-color-head > span{opacity:.45;}
.rp-inline-color-picker.rp-picker-disabled .rp-inline-color-sv{cursor:default;}
.rp-inline-color-picker.rp-picker-disabled .rp-inline-color-marker{display:none;}
.rp-color-trigger[aria-pressed="true"]{outline:2px solid var(--one-acc,#b8dd80);outline-offset:2px;}
.rp-inline-color-head{ display:flex;align-items:center;justify-content:space-between;gap:8px;
                       color:#8a8c90;font-size:9px;letter-spacing:1px;text-transform:uppercase; }
.rp-inline-color-head button{ width:20px;height:20px;padding:0;border:1px solid #3a3c40;border-radius:3px;
                              background:#26282c;color:#e8e4dc;cursor:pointer;font:inherit;font-size:15px;line-height:1; }
.rp-inline-color-head button:hover{ border-color:#5a5c60;background:#303236; }
#rp-inline-color-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#rp-root #rp-color-reset{flex:0 0 auto;width:auto;height:20px;padding:0 6px;border-radius:5px;font:9px/18px 'Segoe UI',sans-serif;letter-spacing:normal;text-transform:none;color:var(--one-acc,#bfd987)}
#rp-root #rp-color-reset:focus-visible{outline:1px solid var(--one-acc,#bfd987);outline-offset:2px}
.rp-inline-color-sv{ position:relative;height:72px;overflow:hidden;border:1px solid #3a3c40;border-radius:3px;cursor:crosshair;
                     touch-action:none;background:linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(var(--rp-picker-hue, 0) 100% 50%)); }
.rp-inline-color-marker{ position:absolute;width:12px;height:12px;border:2px solid #fff;border-radius:50%;
                         box-sizing:border-box;transform:translate(-50%,-50%);box-shadow:0 0 0 1px rgba(0,0,0,.6);pointer-events:none; }
.rp-inline-color-hue{ -webkit-appearance:none;appearance:none;width:100%;height:10px;margin:0;border:1px solid #3a3c40;border-radius:3px;outline:none;
                      background:linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00);cursor:pointer; }
.rp-inline-color-hue::-webkit-slider-thumb{ -webkit-appearance:none;appearance:none;width:10px;height:14px;border:1px solid #fff;border-radius:2px;background:#202226;cursor:pointer; }
.rp-inline-color-hue::-moz-range-thumb{ width:10px;height:14px;border:1px solid #fff;border-radius:2px;background:#202226;cursor:pointer; }
.rp-inline-color-hex{ display:grid;grid-template-columns:minmax(0,1fr) 24px;align-items:center;gap:5px;color:#8a8c90;font-size:11px; }
.rp-inline-color-hex input{ width:100%;min-width:0;height:24px;padding:0 6px;border:1px solid #3a3c40;border-radius:3px;outline:none;background:#26282c;color:#e8e4dc;font:inherit;font-size:10px; }
.rp-inline-color-hex input:focus{ border-color:#5a5c60; }
.rp-inline-color-eyedropper{ display:grid;place-items:center;width:24px;height:24px;padding:0;border:1px solid #3a3c40;border-radius:3px;background:#26282c;color:#e8e4dc;cursor:pointer; }
.rp-inline-color-eyedropper svg{ width:13px;height:13px; }
.rp-inline-color-eyedropper:hover:not(:disabled){ border-color:#5a5c60;background:#303236; }
.rp-inline-color-eyedropper:disabled{ cursor:default;opacity:.38; }

.rp-range{ -webkit-appearance:none;appearance:none;width:72px;height:4px;background:#3a3c40;
           border-radius:2px;outline:none;cursor:pointer;margin:0; }
.rp-range::-webkit-slider-thumb { -webkit-appearance:none;appearance:none;width:12px;height:12px;
                                  background:#e8e4dc;border-radius:50%;cursor:pointer;border:none; }
.rp-range::-moz-range-thumb { width:12px;height:12px;background:#e8e4dc;border-radius:50%;
                              cursor:pointer;border:none; }
.rp-range:hover::-webkit-slider-thumb { background:#fff; }
.rp-range:hover::-moz-range-thumb { background:#fff; }
.rp-pct  { color:#8a8c90;font-size:10px;font-variant-numeric:tabular-nums;min-width:26px;
           text-align:right; }

.rp-s    { position:relative;display:flex;align-items:center;gap:18px;height:28px;padding:0 24px;
           background:#1c1e22;border-top:1px solid #2c2e32;flex-shrink:0;font-size:10px; }
#rp-status { color:#8a8c90;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
             letter-spacing:.5px; }
.rp-cam  { color:#5a5c60;letter-spacing:1.5px;text-transform:uppercase;font-size:9px; }
.rp-cam b{ color:#e8e4dc;font-weight:500;font-variant-numeric:tabular-nums;margin:0 3px;font-size:10px; }
.rp-object-pos{ position:absolute;left:50%;top:0;transform:translateX(-50%);display:flex;align-items:center;
                gap:6px;height:28px; }
.rp-pos-in{ width:58px;height:20px;padding:3px 6px;border-radius:2px;background:#26282c;
            border:1px solid #2c2e32;color:#e8e4dc;font-family:inherit;font-size:10px;
            font-variant-numeric:tabular-nums;outline:none; }
.rp-pos-in:focus{ border-color:#5a5c60; }
.rp-pos-in::-webkit-inner-spin-button,.rp-pos-in::-webkit-outer-spin-button{-webkit-appearance:none;margin:0;}
.rp-pos-scrub{ -webkit-appearance:none;appearance:none;width:54px;height:3px;background:#3a3c40;
               border-radius:2px;outline:none;cursor:ew-resize;margin:0; }
.rp-pos-scrub::-webkit-slider-thumb{ -webkit-appearance:none;appearance:none;width:9px;height:9px;
                                     background:#e8e4dc;border-radius:50%;border:none;cursor:ew-resize; }
.rp-pos-scrub::-moz-range-thumb{ width:9px;height:9px;background:#e8e4dc;border-radius:50%;border:none;cursor:ew-resize; }

/* Final Multinode embedded layout pass. Keep these rules after the standalone
   styles so the embedded room editor keeps its panel grid inside Multinode. */
#rp-root.rp-embedded .rp-tb {
    position: absolute !important;
    top: 12px !important;
    left: 12px !important;
    right: 14px !important;
    width: auto !important;
    border: 0 !important;
    border-radius: 12px !important;
    background: var(--one-col) !important;
    box-shadow: none !important;
}
#rp-root.rp-embedded .rp-vp {
    gap: var(--rp-layout-gap);
}
#rp-root.rp-embedded .rp-pn {
    min-width: 0;
}
#rp-root.rp-embedded .rp-side-panel,
#rp-root.rp-embedded .rp-camera-tools,
#rp-root.rp-embedded .rp-vctrl,
#rp-root.rp-embedded .rp-camera-list,
#rp-root.rp-embedded .rp-planctrl,
#rp-root.rp-embedded .rp-tb {
    box-shadow: none !important;
    filter: none !important;
    border: 0 !important;
    background: transparent !important;
}
#rp-root.rp-embedded .rp-side-panel {
    top: 52px !important;
    bottom: 14px !important;
    width: 148px !important;
    border-radius: 0 !important;
}
#rp-root.rp-embedded #rp-p2d > .rp-tools-panel {
    left: 14px !important;
    right: auto !important;
}
#rp-root.rp-embedded #rp-p2d > .rp-furniture-panel {
    left: auto !important;
    right: 14px !important;
}
#rp-root.rp-embedded #rp-p3d > .rp-camera-tools {
    top: 78px !important;
    left: auto !important;
    right: 14px !important;
    bottom: 14px !important;
    width: 148px !important;
    height: auto !important;
    min-height: 0 !important;
    display: flex !important;
    flex-direction: column !important;
    align-items: stretch !important;
    justify-content: flex-start !important;
    border-radius: 0 !important;
}
#rp-root.rp-embedded #rp-p2d > .rp-viewport-fullbtn,
#rp-root.rp-embedded #rp-p3d > .rp-viewport-fullbtn {
    position: absolute !important;
    top: 78px !important;
    right: 176px !important;
    z-index: 7 !important;
    width: 30px !important;
    height: 30px !important;
    box-shadow: none !important;
}
#rp-root.rp-embedded #rp-p2d > .rp-planctrl {
    top: 78px !important;
    left: 50% !important;
    right: auto !important;
    transform: translateX(-50%) !important;
    border-radius: 0 !important;
}
#rp-root.rp-embedded #rp-p2d > .rp-planctrl #rp-full-2d {
    flex: 0 0 26px !important;
    width: 26px !important;
    height: 26px !important;
    margin-left: 2px !important;
}
#rp-root.rp-embedded #rp-p3d > .rp-fullscreen-anchor-3d {
    position: absolute !important;
    top: 78px !important;
    left: 50% !important;
    transform: translateX(-50%) !important;
    z-index: 7 !important;
    display: flex !important;
    align-items: center !important;
    justify-content: center !important;
    pointer-events: auto !important;
}
#rp-root.rp-embedded #rp-p3d > .rp-fullscreen-anchor-3d #rp-full-3d {
    width: 26px !important;
    height: 26px !important;
}
/* Per-pane panel surfaces use the shell's one shared panel gutter. */
#rp-root.rp-embedded .rp-vp {
    gap: var(--rp-layout-gap) !important;
    padding: 0 !important;
    background: var(--one-card) !important;
}
#rp-root.rp-embedded .rp-pn {
    background: var(--one-col) !important;
    border: 0 !important;
    border-radius: 12px !important;
    overflow: hidden !important;
    min-width: 0 !important;
}
#rp-root.rp-embedded .rp-s {
    position: absolute !important;
    left: 0 !important;
    right: 0 !important;
    bottom: 0 !important;
    z-index: 10 !important;
    width: auto !important;
    margin: 0 !important;
    background: var(--one-col) !important;
    border: 0 !important;
    border-radius: 12px !important;
}
#rp-root.rp-embedded #rp-p3d > #rp-tb-3d {
    left: 14px !important;
    right: 176px !important;
    width: auto !important;
    max-width: none !important;
    transform: none !important;
    overflow-x: auto !important;
    overflow-y: hidden !important;
    scrollbar-width: thin;
}
#rp-root.rp-embedded #rp-p3d > .rp-camera-tools {
    max-width: calc(100% - 28px) !important;
    overflow-x: hidden !important;
    overflow-y: auto !important;
}
#rp-root.rp-embedded .rp-empty-watermark {
    position: absolute;
    inset: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
}
#rp-root.rp-embedded .rp-empty-watermark-inner {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
}
#rp-root.rp-embedded .rp-empty-watermark img {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 58%;
    height: auto;
    transform: translate(-50%, -50%);
    opacity: .10;
}
#rp-root.rp-embedded .rp-empty-watermark-inner > div {
    position: relative;
    z-index: 1;
    padding: 8px;
    color: #8a8c90;
    font-size: 11px;
    letter-spacing: 2px;
    text-align: center;
    text-transform: uppercase;
}
/* Slider/number spacing in the top toolbar — sliders should breathe. */
#rp-root.rp-embedded .rp-dim { gap: 8px !important; margin: 0 8px !important; }
#rp-root.rp-embedded .rp-dim-row { gap: 8px !important; }
#rp-root.rp-embedded .rp-tb { gap: 10px !important; }
/* Collapsible category headers inside Tools / Furniture / Camera panels.
 * The "▾" chevron rotates -90° when collapsed; everything except the toggle
 * header is hidden. Default state is set per-panel via data-rp-collapsed
 * attribute in the HTML template. */
#rp-root.rp-embedded .rp-cat-toggle {
    box-sizing: border-box; display: flex; align-items: center;
    justify-content: space-between; width: 100%; padding: 6px 4px 8px;
    color: var(--one-muted2); user-select: none; gap: 10px;
}
#rp-root.rp-embedded .rp-cat-toggle .rp-lbl {
    margin: 0; font-size: 11px; letter-spacing: .14em; text-transform: uppercase;
}
/* Action cluster on the right of the header: chevron + (optional) fullscreen.
 * Both are real <button> siblings (not nested) and share identical visual
 * treatment so they read as a unit. */
#rp-root.rp-embedded .rp-cat-actions {
    display: inline-flex; align-items: center; gap: 6px;
}
#rp-root.rp-embedded .rp-chev-btn,
#rp-root.rp-embedded .rp-cat-fullbtn {
    all: unset; box-sizing: border-box;
    display: inline-flex; align-items: center; justify-content: center;
    width: 26px; height: 26px; font-size: 16px; line-height: 1;
    border-radius: 8px; border: 1px solid var(--one-line); background: var(--one-ctl);
    color: var(--one-muted2); padding: 0; cursor: pointer;
    transition: transform .15s, color .15s, background .15s, border-color .15s;
}
#rp-root.rp-embedded .rp-cat-fullbtn svg { width: 13px; height: 13px; }
#rp-root.rp-embedded .rp-chev-btn:hover,
#rp-root.rp-embedded .rp-cat-fullbtn:hover,
#rp-root.rp-embedded .rp-cat-fullbtn.rp-active {
    color: var(--one-txt); background: var(--surf-hi, var(--one-ctl)); border-color: var(--one-line-strong);
}
#rp-root.rp-embedded [data-rp-collapsed="true"] > :not(.rp-cat-toggle) { display: none !important; }
#rp-root.rp-embedded .rp-side-panel > .rp-pane-control-strip,
#rp-root.rp-embedded .rp-camera-tools > .rp-pane-control-strip {
    position: static !important;
    display: flex !important;
    align-items: center !important;
    gap: 5px;
    width: 100%;
    min-height: 30px;
    margin: 0;
    padding: 0 4px;
    border: 0 !important;
    border-radius: 0 !important;
    background: transparent !important;
    transform: none !important;
    pointer-events: auto;
}
#rp-root.rp-embedded .rp-pane-control-strip .rp-range {
    flex: 1 1 50px;
    min-width: 50px;
    width: auto;
}
#rp-root.rp-embedded .rp-pane-control-strip .rp-pct {
    min-width: 26px;
    text-align: right;
}
#rp-root.rp-embedded .rp-pane-control-strip .rp-fullbtn {
    display: inline-flex !important;
    visibility: visible !important;
    opacity: 1 !important;
    flex: 0 0 26px;
    width: 26px !important;
    height: 26px !important;
    margin: 0;
}
#rp-root.rp-embedded .rp-camera-control-strip #rp-view-mode {
    flex: 1 1 auto;
    width: auto !important;
    min-width: 0;
}
/* The compact strip must remain available while Furniture/Camera content is
 * collapsed; only the long list of object-specific controls is hidden. */
#rp-root.rp-embedded [data-rp-collapsed="true"] > :not(.rp-cat-toggle):not(.rp-pane-control-strip) {
    display: none !important;
}
#rp-root.rp-embedded [data-rp-collapsed="true"] .rp-chev { transform: rotate(-90deg); }
/* Collapsed side-panel shrinks to the header height (override the absolute
 * bottom anchor so it doesn't stretch the whole pane). */
#rp-root.rp-embedded .rp-side-panel[data-rp-collapsed="true"],
#rp-root.rp-embedded .rp-camera-tools[data-rp-collapsed="true"] {
    bottom: auto !important; height: auto !important; padding: 12px !important;
}
/* Each overlay is one compact control surface: its slider/view/fullscreen and
 * Furniture/Camera header share the same background and subtle border. */
#rp-root.rp-embedded #rp-p2d > .rp-side-panel,
#rp-root.rp-embedded #rp-p3d > .rp-camera-tools {
    background: var(--one-col) !important;
    border: 1px solid var(--one-line) !important;
    border-radius: 8px !important;
    box-shadow: none !important;
}
/* The planning toolbar stays in its 2D viewport card. */
#rp-root.rp-embedded #rp-p2d > .rp-tb {
    top: 12px !important;
    left: 12px !important;
    right: 12px !important;
    width: auto !important;
    max-width: none !important;
    min-height: 42px !important;
    max-height: 96px !important;
    padding: 6px 8px !important;
    border: 1px solid var(--one-line) !important;
    border-radius: 8px !important;
    background: var(--one-col) !important;
}
#rp-root.rp-embedded #rp-p2d > .rp-tools-panel,
#rp-root.rp-embedded #rp-p2d > .rp-furniture-panel {
    top: 64px !important;
}
/* The utility panel belongs only to the two viewport columns. Reserve its
 * height on those cards, while the unified right sidebar continues to the
 * bottom edge like the generation panel on the left. */
#rp-root.rp-embedded .rp-vp {
    margin-bottom: 0 !important;
}
#rp-root.rp-embedded .rp-vp > .rp-pn {
    margin-bottom: calc(52px + var(--rp-layout-gap)) !important;
}
/* Both bottom tool groups mirror the two equal viewport tracks. */
#rp-root.rp-embedded .rp-s > #rp-tb-3d {
    display: grid !important;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    align-items: stretch !important;
    gap: 6px !important;
    min-height: 0 !important;
    padding: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    background: transparent !important;
    overflow: visible !important;
}
#rp-root.rp-embedded .rp-bottom-left-tools {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    align-items: stretch;
    gap: 6px;
    min-width: 0;
}
/* Keep the bottom utilities visually light: the shared toolbar is the only
 * surface. Each utility contains just its label, slider and editable value. */
#rp-root.rp-embedded #rp-tb-3d .rp-dim,
#rp-root.rp-embedded .rp-bottom-control,
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="furniture"] .rp-box-dim {
    display: grid !important;
    grid-template-columns: auto minmax(28px, 1fr) 42px;
    grid-template-rows: 24px;
    align-items: center;
    gap: 5px !important;
    height: 34px !important;
    min-width: 0;
    margin: 0 !important;
    padding: 4px 6px !important;
    border: 0 !important;
    border-radius: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
}
#rp-root.rp-embedded #rp-tb-3d .rp-dim > .rp-scrub,
#rp-root.rp-embedded .rp-bottom-control > .rp-range,
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="furniture"] .rp-box-dim > .rp-scrub {
    grid-column: 2;
    grid-row: 1;
    width: 100% !important;
}
#rp-root.rp-embedded #rp-tb-3d .rp-dim-row {
    display: contents !important;
}
#rp-root.rp-embedded #rp-tb-3d .rp-dim-row .rp-lbl {
    grid-column: 1;
    grid-row: 1;
    margin: 0;
    white-space: nowrap;
}
#rp-root.rp-embedded #rp-tb-3d .rp-dim-row .rp-in {
    grid-column: 3;
    grid-row: 1;
    width: 42px !important;
    height: 24px;
    padding: 2px 4px;
    text-align: center;
}
#rp-root.rp-embedded #rp-tb-3d .rp-dim-row .rp-u {
    display: none !important;
}
#rp-root.rp-embedded .rp-s {
    display: grid !important;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: center !important;
    left: 0 !important;
    right: calc(var(--rp-right-panel-width) + var(--rp-layout-gap)) !important;
    bottom: 0 !important;
    height: 52px !important;
    padding: 6px 0 !important;
    gap: var(--rp-layout-gap) !important;
}
#rp-root.rp-embedded .rp-s > .rp-bottom-left-tools,
#rp-root.rp-embedded .rp-s > #rp-tb-3d {
    grid-row: 1;
    position: static !important;
    top: auto !important;
    right: auto !important;
    bottom: auto !important;
    left: auto !important;
    transform: none !important;
    width: 100%;
    margin: 0 !important;
    min-width: 0;
    justify-self: stretch;
}
#rp-root.rp-embedded .rp-s > .rp-bottom-left-tools {
    grid-column: 1;
}
#rp-root.rp-embedded .rp-s > #rp-tb-3d {
    grid-column: 2;
}
#rp-root.rp-embedded .rp-s .rp-object-axis {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}
#rp-root.rp-embedded .rp-bottom-position-controls {
    display: contents !important;
}
#rp-root.rp-embedded .rp-bottom-position-controls > #rp-object-pos-title,
#rp-root.rp-embedded .rp-bottom-position-controls > .rp-bottom-unit {
    display: none !important;
}
#rp-root.rp-embedded .rp-bottom-position-control > .rp-lbl {
    grid-column: 1;
    grid-row: 1;
    margin: 0;
    white-space: nowrap;
}
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="furniture"] .rp-box-dim > .rp-lbl {
    grid-column: 1;
    grid-row: 1;
    margin: 0;
    white-space: nowrap;
}
#rp-root.rp-embedded .rp-bottom-position-control > .rp-pos-scrub {
    grid-column: 2;
    grid-row: 1;
    width: 100% !important;
}
#rp-root.rp-embedded .rp-bottom-position-control > .rp-pos-in {
    grid-column: 3;
    grid-row: 1;
    width: 42px !important;
    height: 24px;
    padding: 2px 4px;
    text-align: center;
}
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="furniture"] .rp-box-dim > .rp-in {
    grid-column: 3;
    grid-row: 1;
    width: 42px !important;
    height: 24px;
    padding: 2px 4px;
    text-align: center;
}
#rp-root.rp-embedded .rp-bottom-position-control:has(.rp-pos-in:disabled) {
    opacity: .42;
}
#rp-root.rp-embedded :is(#rp-kitchen-tools,#rp-wardrobe-tools,#rp-cabinet-tools) .rp-box-dim {
    grid-template-columns:55px minmax(28px,1fr) 42px;
}
#rp-root.rp-embedded .rp-plan-opacity-control {
    min-width: 0;
}
#rp-root.rp-embedded .rp-plan-opacity-control .rp-lbl {
    grid-column: 1;
    grid-row: 1;
    margin: 0;
    white-space: nowrap;
}
#rp-root.rp-embedded .rp-plan-opacity-control .rp-range {
    width: 100%;
    min-width: 0;
}
#rp-root.rp-embedded .rp-plan-opacity-control .rp-pct {
    grid-column: 3;
    grid-row: 1;
    display: grid;
    place-items: center;
    width: 42px;
    height: 24px;
    min-width: 0;
    padding: 2px 4px;
    border: 1px solid var(--one-line);
    border-radius: 8px;
    background: var(--one-ctl);
    text-align: center;
}
/* Fullscreen is a small centred control in each viewport, independent from
 * Furniture and Camera settings. */
#rp-root.rp-embedded #rp-p2d > .rp-viewport-fullbtn,
#rp-root.rp-embedded #rp-p3d > .rp-viewport-fullbtn {
    position: absolute !important;
    top: 8px !important;
    left: 50% !important;
    right: auto !important;
    z-index: 8 !important;
    display: flex !important;
    align-items: center !important;
    justify-content: center !important;
    transform: translateX(-50%) !important;
    pointer-events: auto !important;
}
#rp-root.rp-embedded .rp-viewport-fullbtn .rp-fullbtn {
    display: inline-flex !important;
    width: 26px !important;
    height: 26px !important;
}
/* The left tools column is deliberately compact. Furniture flows below Tools;
 * only its header is a card, its expanded item list remains unframed. */
#rp-root.rp-embedded #rp-p2d > .rp-tools-panel {
    width: 126px !important;
    padding: 8px !important;
    gap: 5px !important;
}
#rp-root.rp-embedded #rp-p2d > .rp-tools-panel > .rp-tbtn {
    min-height: 27px;
    padding: 0 7px;
    font-size: 10px;
}
#rp-root.rp-embedded #rp-p2d > .rp-tools-panel > .rp-tb {
    position: sticky !important;
    top: 0 !important;
    right: auto !important;
    bottom: auto !important;
    left: auto !important;
    z-index: 2;
    display: flex !important;
    flex-direction: column;
    align-items: stretch;
    width: 100% !important;
    min-height: 0 !important;
    max-height: none !important;
    margin: 0 !important;
    padding: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
    transform: none !important;
    overflow: visible !important;
    gap: 6px !important;
}
#rp-root.rp-embedded #rp-p2d > .rp-tools-panel > .rp-tb .rp-tbtn {
    width: 100%;
    min-height: 27px;
    padding: 0 7px;
    justify-content: flex-start;
    font-size: 10px;
}
#rp-root.rp-embedded #rp-p2d > .rp-tools-panel > .rp-tb .rp-sep,
#rp-root.rp-embedded #rp-p2d > .rp-tools-panel > .rp-tb .rp-global-tools {
    display: none !important;
}
/* The complete left command stack is a real 2D viewport sidebar, rather than
 * a floating card: one continuous surface with a single vertical divider. */
#rp-root.rp-embedded #rp-p2d > .rp-tools-panel {
    top: 0 !important;
    bottom: 0 !important;
    left: 0 !important;
    width: 132px !important;
    padding: 12px 10px !important;
    gap: 6px !important;
    border: 0 !important;
    border-right: 1px solid var(--one-line) !important;
    border-radius: 0 !important;
    background: var(--one-card) !important;
    box-shadow: none !important;
}
#rp-root.rp-embedded #rp-p2d > .rp-tools-panel > .rp-cat-toggle,
#rp-root.rp-embedded #rp-p2d .rp-furniture-panel > .rp-cat-toggle {
    min-height: 27px;
    padding: 0 4px !important;
}
#rp-root.rp-embedded #rp-p2d > .rp-tools-panel > .rp-furniture-panel {
    gap: 6px !important;
}
#rp-root.rp-embedded #rp-p2d > .rp-tools-panel > .rp-furniture-panel {
    position: static !important;
    top: auto !important;
    right: auto !important;
    bottom: auto !important;
    left: auto !important;
    width: 100% !important;
    margin-top: 4px;
    padding: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    background: transparent !important;
    overflow: visible !important;
}
/* Tools and Furniture are sibling sections: collapsing one must never hide
 * the other. The shared left-stack owns the continuous sidebar surface. */
#rp-root.rp-embedded #rp-p2d > .rp-left-stack {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 4;
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 132px;
    padding: 12px 10px;
    border-right: 1px solid var(--one-line);
    background: var(--one-card);
    overflow-x: hidden;
    overflow-y: auto;
}
#rp-root.rp-embedded #rp-p2d > .rp-left-stack > .rp-tools-panel,
#rp-root.rp-embedded #rp-p2d > .rp-left-stack > .rp-furniture-panel {
    position: static !important;
    top: auto !important;
    right: auto !important;
    bottom: auto !important;
    left: auto !important;
    display: flex !important;
    flex: 0 0 auto;
    width: 100% !important;
    margin: 0 !important;
    padding: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
    overflow: visible !important;
    gap: 6px !important;
}
#rp-root.rp-embedded #rp-p2d > .rp-left-stack > .rp-tools-panel > .rp-tb {
    position: sticky !important;
    top: 0 !important;
    z-index: 2;
    display: flex !important;
    flex-direction: column;
    align-items: stretch;
    width: 100% !important;
    min-height: 0 !important;
    max-height: none !important;
    margin: 0 !important;
    padding: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    background: var(--one-card) !important;
    transform: none !important;
    overflow: visible !important;
    gap: 6px !important;
}
#rp-root.rp-embedded #rp-p2d > .rp-left-stack > .rp-tools-panel > .rp-tb .rp-tbtn,
#rp-root.rp-embedded #rp-p2d > .rp-left-stack > .rp-tools-panel > .rp-tbtn,
#rp-root.rp-embedded #rp-p2d > .rp-left-stack > .rp-furniture-panel > .rp-tbtn {
    width: 100%;
    min-height: 27px;
    padding: 0 7px;
    justify-content: flex-start;
    font-size: 10px;
}
#rp-root.rp-embedded #rp-p2d > .rp-left-stack > .rp-tools-panel > .rp-tb .rp-sep,
#rp-root.rp-embedded #rp-p2d > .rp-left-stack > .rp-tools-panel > .rp-tb .rp-global-tools {
    display: none !important;
}
#rp-root.rp-embedded #rp-p2d > .rp-left-stack .rp-cat-toggle {
    min-height: 27px;
    padding: 0 4px !important;
    justify-content: space-between;
}
#rp-root.rp-embedded #rp-p2d > .rp-left-stack .rp-cat-toggle .rp-cat-actions {
    flex: 0 0 26px;
    width: 26px;
    justify-content: flex-end;
}
#rp-root.rp-embedded #rp-p2d > .rp-left-stack > .rp-furniture-panel > .rp-tbtn {
    border-color: var(--one-line);
    background: var(--one-ctl);
}
#rp-root.rp-embedded #rp-p2d .rp-furniture-panel > .rp-cat-toggle {
    min-height: 28px;
    padding: 4px 6px;
    border: 0;
    border-radius: 0;
    background: transparent;
}
#rp-root.rp-embedded #rp-p2d .rp-furniture-panel > .rp-tbtn,
#rp-root.rp-embedded #rp-p2d .rp-furniture-panel > .rp-box-tools {
    border-color: var(--one-line);
    background: var(--one-ctl);
}
#rp-root.rp-embedded #rp-p2d .rp-furniture-panel > .rp-tbtn {
    min-height: 27px;
    padding: 0 7px;
    font-size: 10px;
}
/* Right viewport mirror: a permanent Camera sidebar using the same Multinode
 * surface, divider, rhythm and control treatment as the left command sidebar. */
#rp-root.rp-embedded #rp-p3d > .rp-right-stack {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 4;
    width: 168px;
    padding: 12px 10px;
    border-left: 1px solid var(--one-line);
    background: var(--one-card);
    overflow-x: hidden;
    overflow-y: auto;
}
#rp-root.rp-embedded #rp-p3d > .rp-right-stack > .rp-camera-tools {
    position: static !important;
    display: flex !important;
    flex-direction: column;
    align-items: stretch !important;
    justify-content: flex-start !important;
    width: 100% !important;
    min-height: 0 !important;
    height: auto !important;
    margin: 0 !important;
    padding: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
    overflow: visible !important;
    gap: 8px !important;
}
#rp-root.rp-embedded #rp-p3d > .rp-right-stack .rp-cat-toggle {
    min-height: 27px;
    padding: 0 4px !important;
}
#rp-root.rp-embedded #rp-p3d > .rp-right-stack .rp-camera-section {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 5px;
    padding-top: 8px;
    border-top: 0;
}
#rp-root.rp-embedded #rp-p3d > .rp-right-stack .rp-camera-section .rp-lbl {
    margin: 0;
    color: var(--one-muted);
    font-size: 9px;
    letter-spacing: 1.2px;
}
#rp-root.rp-embedded #rp-p3d > .rp-right-stack .rp-camset {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
}
#rp-root.rp-embedded #rp-p3d > .rp-right-stack .rp-chip,
#rp-root.rp-embedded #rp-p3d > .rp-right-stack .rp-modebtn {
    min-height: 27px;
    border-color: var(--one-line);
    border-radius: 7px;
    background: var(--one-ctl);
    color: var(--one-muted2);
    font-size: 10px;
    letter-spacing: 0;
    text-transform: none;
}
#rp-root.rp-embedded #rp-p3d > .rp-right-stack .rp-modebtn {
    width: 100% !important;
    justify-content: flex-start;
    padding: 0 8px;
}
#rp-root.rp-embedded #rp-p3d > .rp-right-stack .rp-chip {
    min-width: 27px;
    padding: 0 6px;
}
#rp-root.rp-embedded #rp-p3d > .rp-right-stack .rp-res {
    min-width: 0;
    text-align: left;
    color: var(--one-muted);
}
#rp-root.rp-embedded #rp-p3d > .rp-right-stack .rp-color-section {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    padding-top: 0;
}
#rp-root.rp-embedded #rp-p3d > .rp-right-stack .rp-color-section .rp-color {
    width: 24px !important;
    height: 24px !important;
    padding: 0;
    border-radius: 7px;
    border-color: var(--one-line);
    background: var(--one-ctl);
}
#rp-root.rp-embedded #rp-p3d > .rp-right-stack .rp-opacity-section {
    display: grid;
    grid-template-columns: auto minmax(34px, 1fr) 30px;
    align-items: center;
    gap: 5px;
}
#rp-root.rp-embedded #rp-p3d > .rp-right-stack .rp-opacity-section .rp-range {
    width: 100%;
    min-width: 0;
}
#rp-root.rp-embedded #rp-p3d > .rp-right-stack .rp-opacity-section .rp-pct {
    min-width: 30px;
    text-align: right;
}
/* Embedded Room 3D: two equal viewports plus one unified control panel,
 * inheriting the shell's two-card panel width. */
#rp-root.rp-embedded .rp-vp {
    display: grid !important;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) var(--rp-right-panel-width);
    gap: var(--rp-layout-gap) !important;
    padding: 0 !important;
    background: var(--one-card) !important;
    overflow-x: auto;
}
#rp-root.rp-embedded .rp-vp > .rp-pn {
    min-width: 0;
    min-height: 0;
    border: 0 !important;
    border-radius: 12px !important;
    background: var(--one-col) !important;
    overflow: hidden !important;
}
/* Three.js may leave an inline canvas size from an earlier reflow. The live
 * 3D camera canvas must always cover its complete viewport card. */
#rp-root.rp-embedded canvas {
    /* The Multinode stage applies object-fit:contain to every descendant
     * canvas. That rule must not shrink Room 3D's interactive WebGL canvases
     * inside an otherwise full-size viewport card. */
    object-fit: fill !important;
}
#rp-root.rp-embedded #rp-p3d > #rp-c3d {
    width: 100% !important;
    height: 100% !important;
}
#rp-root.rp-embedded .rp-vp > .rp-left-stack,
#rp-root.rp-embedded .rp-vp > .rp-right-stack {
    position: static !important;
    z-index: auto;
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 12px 10px;
    border: 0;
    border-radius: 12px;
    background: var(--one-col);
    box-shadow: none;
    overflow-x: hidden;
    overflow-y: auto;
}
#rp-root.rp-embedded .rp-vp > .rp-left-stack {
    gap: 6px;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack {
    gap: var(--rp-control-gap);
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack > .rp-room-actions-slot {
    display: flex;
    flex: 0 0 auto;
    min-width: 0;
}
#rp-root.rp-embedded .rp-vp > .rp-left-stack > .rp-tools-panel,
#rp-root.rp-embedded .rp-vp > .rp-left-stack > .rp-furniture-panel,
#rp-root.rp-embedded .rp-vp > .rp-right-stack > .rp-camera-tools {
    position: static !important;
    display: flex !important;
    flex: 0 0 auto;
    flex-direction: column;
    align-items: stretch !important;
    width: 100% !important;
    height: auto !important;
    min-height: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
    overflow: visible !important;
}
#rp-root.rp-embedded .rp-vp > .rp-left-stack > .rp-tools-panel,
#rp-root.rp-embedded .rp-vp > .rp-left-stack > .rp-furniture-panel { gap: 6px !important; }
#rp-root.rp-embedded .rp-vp > .rp-right-stack > .rp-camera-tools { gap: 8px !important; }
#rp-root.rp-embedded .rp-vp > .rp-left-stack > .rp-tools-panel > .rp-tb {
    position: sticky !important;
    top: 0 !important;
    z-index: 2;
    display: flex !important;
    flex-direction: column;
    align-items: stretch;
    width: 100% !important;
    min-height: 0 !important;
    max-height: none !important;
    margin: 0 !important;
    padding: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    background: var(--one-col) !important;
    transform: none !important;
    overflow: visible !important;
    gap: 6px !important;
}
#rp-root.rp-embedded .rp-vp > .rp-left-stack > .rp-tools-panel > .rp-tb .rp-sep,
#rp-root.rp-embedded .rp-vp > .rp-left-stack > .rp-tools-panel > .rp-tb .rp-global-tools { display: none !important; }
#rp-root.rp-embedded .rp-vp > .rp-left-stack .rp-tbtn {
    width: 100%;
    min-height: 27px;
    padding: 0 7px;
    justify-content: flex-start;
    font-size: 10px;
}
#rp-root.rp-embedded .rp-vp > .rp-left-stack .rp-cat-toggle {
    min-height: 27px;
    padding: 0 4px !important;
    justify-content: space-between;
}
#rp-root.rp-embedded .rp-vp > .rp-left-stack .rp-cat-toggle .rp-cat-actions {
    flex: 0 0 26px;
    width: 26px;
    justify-content: flex-end;
}
#rp-root.rp-embedded .rp-vp > .rp-left-stack .rp-furniture-panel > .rp-tbtn,
#rp-root.rp-embedded .rp-vp > .rp-left-stack .rp-furniture-panel > .rp-box-tools {
    border-color: var(--one-line);
    background: var(--one-ctl);
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-cat-toggle {
    min-height: 27px;
    padding: 0 4px !important;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-camera-section {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 5px;
    padding-top: 8px;
    border-top: 0;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-camera-section .rp-lbl {
    margin: 0;
    color: var(--one-muted);
    font-size: 9px;
    letter-spacing: 1.2px;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-camset { display: flex; flex-wrap: wrap; gap: 5px; }
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-chip,
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-modebtn {
    min-height: 27px;
    border-color: var(--one-line);
    border-radius: 7px;
    background: var(--one-ctl);
    color: var(--one-muted2);
    font-size: 10px;
    letter-spacing: 0;
    text-transform: none;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-modebtn {
    width: 100% !important;
    justify-content: flex-start;
    padding: 0 8px;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-section {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
    margin-top: auto;
    padding-top: 8px;
    border-top: 0;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-section > .rp-lbl {
    width: 100%;
    margin: 0;
    color: var(--one-muted);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 1.2px;
    text-align: center;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-section > #rp-project-save {
    min-height: 31px;
    justify-content: center;
    border-radius: 8px;
    font-size: 10px;
    font-weight: 600;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-inline-color-picker {
    width: 100%;
    box-sizing: border-box;
    flex: 0 0 auto;
    margin: 0;
    padding: 8px;
    border-color: var(--one-line);
    border-radius: 8px;
    background: var(--one-ctl);
    color: var(--one-muted);
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-inline-color-head button,
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-inline-color-hex input,
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-inline-color-eyedropper {
    border-color: var(--one-line);
    background: var(--one-col);
    color: var(--one-txt);
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-inline-color-sv,
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-inline-color-hue {
    border-color: var(--one-line);
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 172px;
    overflow-y: auto;
    scrollbar-width: thin;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-select {
    width: 100%;
    min-height: 31px;
    border: 1px solid var(--one-line);
    border-radius: 8px;
    outline: none;
    background: var(--one-ctl);
    color: var(--one-txt);
    color-scheme: dark;
    font: inherit;
    font-size: 10px;
    font-weight: 600;
    padding: 0 7px;
}
#rp-root.rp-embedded #rp-project-save[hidden] { display: none !important; }
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-select:focus {
    border-color: var(--btn-on-border, color-mix(in srgb, var(--one-acc) 72%, var(--one-line)));
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--one-acc) 26%, transparent);
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--rp-control-gap);
    width: 100%;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-actions .rp-project-action {
    min-width: 0;
    padding: 0 5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-scene-export-menu {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--rp-control-gap);
    width: 100%;
    padding: 6px;
    box-sizing: border-box;
    border: 1px solid var(--one-line);
    border-radius: 9px;
    background: var(--one-ctl);
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-scene-export-menu[hidden] {
    display: none !important;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-scene-export-menu .rp-project-action {
    min-width: 0;
    color: var(--one-txt);
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-empty {
    color: var(--one-muted);
    font-size: 10px;
    line-height: 1.3;
    padding: 5px 1px;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    gap: 4px;
    align-items: center;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-open,
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-action {
    min-height: 31px;
    border: 1px solid var(--one-line);
    border-radius: 8px;
    background: var(--one-ctl);
    color: var(--one-muted2);
    font: inherit;
    font-size: 10px;
    font-weight: 600;
    cursor: pointer;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-open {
    min-width: 0;
    padding: 0 7px;
    overflow: hidden;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-action {
    padding: 0 6px;
    font-size: 10px;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-open:hover,
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-action:hover {
    border-color: var(--one-line-strong);
    background: var(--surf-hi, #2e3034);
    color: var(--one-txt);
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-current .rp-project-open {
    border-color: var(--btn-on-border, color-mix(in srgb, var(--one-acc) 72%, var(--one-line)));
    background: var(--btn-on-bg, color-mix(in srgb, var(--one-acc) 12%, var(--one-ctl)));
    color: var(--btn-on-fg, var(--one-txt));
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-delete:hover {
    border-color: #bd6a6a;
    color: #f0aaaa;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-project-action:disabled {
    cursor: default;
    opacity: 0.45;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-chip { min-width: 27px; padding: 0 6px; }
/* The side-panel base control rule is more specific than the generic active
 * rule above, so declare the selected theme treatment at the same level. */
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-chip.rp-active,
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-modebtn.rp-active {
    background: var(--btn-on-bg, color-mix(in srgb, var(--one-acc) 12%, var(--one-ctl)));
    border-color: var(--btn-on-border, color-mix(in srgb, var(--one-acc) 72%, var(--one-line)));
    color: var(--btn-on-fg, var(--one-txt));
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-res { min-width: 0; text-align: left; color: var(--one-muted); }
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-color-section {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    padding-top: 0;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-color-section .rp-color {
    width: 24px !important;
    height: 24px !important;
    padding: 0;
    border-radius: 7px;
    border-color: var(--one-line);
    background: var(--one-ctl);
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-opacity-section {
    display: grid;
    grid-template-columns: auto minmax(34px, 1fr) 30px;
    align-items: center;
    gap: 5px;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-opacity-section .rp-range { width: 100%; min-width: 0; }
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-opacity-section .rp-pct { min-width: 30px; text-align: right; }
/* One exclusive category at a time. The ceiling switch and Projects remain
 * outside the pages, so they stay visible in every mode. */
#rp-root.rp-embedded .rp-vp > .rp-right-stack {
    width: 100%;
    gap: var(--rp-control-gap);
}
#rp-root.rp-embedded .rp-unified-mode-tabs {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: var(--rp-control-gap);
    flex: 0 0 auto;
    width: 100%;
}
#rp-root.rp-embedded .rp-unified-mode-tab {
    display: grid;
    place-items: center;
    min-width: 0;
    height: 34px;
    padding: 0;
    border: 1px solid var(--one-line);
    border-radius: 8px;
    background: var(--one-ctl);
    color: var(--one-muted2);
    cursor: pointer;
}
#rp-root.rp-embedded .rp-unified-mode-tab:hover,
#rp-root.rp-embedded .rp-unified-mode-tab:focus-visible {
    border-color: var(--one-line-strong);
    color: var(--one-txt);
    outline: none;
}
#rp-root.rp-embedded .rp-unified-mode-tab.rp-active {
    border-color: var(--btn-on-border, color-mix(in srgb, var(--one-acc) 72%, var(--one-line)));
    background: var(--btn-on-bg, color-mix(in srgb, var(--one-acc) 12%, var(--one-ctl)));
    color: var(--btn-on-fg, var(--one-txt));
}
#rp-root.rp-embedded .rp-unified-mode-tab svg {
    display: block;
    width: 17px;
    height: 17px;
}
#rp-root.rp-embedded .rp-info { color: var(--one-txt); font: 11px/1.55 'Segoe UI', sans-serif; }
#rp-root.rp-embedded .rp-info h3,
#rp-root.rp-embedded .rp-info summary { margin: 10px 0 6px; color: var(--one-acc); font: 600 11px/1.4 'Segoe UI', sans-serif; }
#rp-root.rp-embedded .rp-info h3:first-child { margin-top: 0; }
#rp-root.rp-embedded .rp-info summary { cursor: pointer; }
#rp-root.rp-embedded .rp-info ol { margin: 0; padding-inline-start: 19px; }
#rp-root.rp-embedded .rp-info li { padding-inline-start: 2px; margin-bottom: 7px; }
#rp-root.rp-embedded .rp-info li::marker { color: var(--one-acc); }
#rp-root.rp-embedded .rp-info p { margin: 6px 0; }
#rp-root.rp-embedded .rp-info dl { margin: 0; }
#rp-root.rp-embedded .rp-info dl > div { display: grid; grid-template-columns: 82px minmax(0, 1fr); gap: 8px; padding: 5px 0; border-bottom: 1px solid var(--one-line); }
#rp-root.rp-embedded .rp-info dt,
#rp-root.rp-embedded .rp-info dd { margin: 0; min-width: 0; }
#rp-root.rp-embedded .rp-info kbd { font: 600 10px/1.5 monospace; color: var(--one-acc); white-space: nowrap; }
#rp-root.rp-embedded .rp-info .rp-info-modes { list-style: none; padding: 0; margin: 10px 0 14px; }
#rp-root.rp-embedded .rp-info .rp-info-modes > li { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 8px; padding: 0; margin: 0 0 10px; }
#rp-root.rp-embedded .rp-info-mode-icon { display: grid; place-items: start center; padding-top: 1px; color: var(--one-muted); }
#rp-root.rp-embedded .rp-info-mode-icon :is(svg, i) { width: 18px; height: 18px; }
#rp-root.rp-embedded .rp-info .rp-info-modes p { margin: 2px 0 0; }
#rp-root.rp-embedded .rp-info-mode-current :is(strong, .rp-info-mode-icon) { color: var(--one-acc); }
#rp-root.rp-embedded .rp-unified-common-controls > #rp-selected-tools {
    display: flex !important;
    justify-content: space-between;
    width: 100%;
    min-width: 0;
    height: 34px;
    margin: 0;
    padding: 0 2px;
    border: 0 !important;
    border-radius: 0;
    background: transparent !important;
    box-shadow: none !important;
}
#rp-root.rp-embedded .rp-unified-common-controls > #rp-selected-tools .rp-lbl {
    margin: 0;
}
#rp-root.rp-embedded .rp-unified-common-controls > #rp-camera-view-tools {
    display: flex !important;
    justify-content: space-between;
    width: 100%;
    min-width: 0;
    height: 34px;
    margin: 0;
    padding: 0 2px;
    border: 0 !important;
    border-radius: 0;
    background: transparent !important;
    box-shadow: none !important;
}
#rp-root.rp-embedded .rp-unified-common-controls > #rp-camera-view-tools .rp-lbl {
    margin: 0;
}
#rp-root.rp-embedded .rp-unified-common-controls > #rp-camera-view-tools.rp-disabled {
    opacity: 0.45;
}
#rp-root.rp-embedded .rp-unified-mode-pages {
    flex: 0 0 auto;
    min-width: 0;
    width: 100%;
}
#rp-root.rp-embedded .rp-unified-mode-page[hidden] { display: none !important; }
#rp-root.rp-embedded .rp-unified-mode-page {
    min-width: 0;
    width: 100%;
}
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="display"] {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 9px;
}
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="display"] .rp-display-section-title {
    display: block;
    width: 100%;
    margin: 2px 0 0;
    text-align: center;
}
#rp-root.rp-embedded .rp-vp > .rp-right-stack .rp-unified-mode-page[data-rp-panel-mode="display"] > .rp-color-section {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    padding-top: 0;
}
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="render"] > .rp-camera-section {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
    padding-top: 2px;
}
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="display"] > .rp-inline-color-picker {
    width: 100%;
    box-sizing: border-box;
}
#rp-root.rp-embedded .rp-unified-mode-page > .rp-tb,
#rp-root.rp-embedded .rp-unified-mode-page > .rp-tools-panel,
#rp-root.rp-embedded .rp-unified-mode-page > .rp-furniture-panel {
    position: static !important;
    display: grid !important;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: stretch !important;
    width: 100% !important;
    min-height: 0 !important;
    height: auto !important;
    margin: 0 !important;
    padding: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
    transform: none !important;
    overflow: visible !important;
    gap: var(--rp-control-gap) !important;
}
#rp-root.rp-embedded .rp-unified-mode-page > .rp-tb .rp-sep,
#rp-root.rp-embedded .rp-unified-mode-page > .rp-tb .rp-global-tools,
#rp-root.rp-embedded .rp-unified-mode-page > .rp-side-panel > .rp-cat-toggle,
#rp-root.rp-embedded .rp-unified-mode-page > .rp-camera-tools > .rp-cat-toggle {
    display: none !important;
}
#rp-root.rp-embedded .rp-unified-mode-page .rp-tbtn {
    width: 100% !important;
    min-width: 0;
    min-height: 31px;
    padding: 0 9px;
    justify-content: flex-start;
    border-color: var(--one-line);
    background: var(--one-ctl);
    font-size: 10px;
}
/* The grid rule above owns only the neutral button layout.  Its later source
 * order used to mask the generic .rp-active rule, leaving the chosen tool gray
 * until hover.  Re-assert the shared theme contract at the same specificity so
 * every selected tool stays visibly active. */
#rp-root.rp-embedded .rp-unified-mode-page .rp-tbtn.rp-active {
    background: var(--btn-on-bg, color-mix(in srgb, var(--one-acc) 12%, var(--one-ctl)));
    border-color: var(--btn-on-border, color-mix(in srgb, var(--one-acc) 72%, var(--one-line)));
    color: var(--btn-on-fg, var(--one-txt));
    box-shadow: var(--btn-on-shadow, none);
}
#rp-root.rp-embedded .rp-unified-mode-page .rp-tbtn.rp-active:hover {
    background: var(--btn-on-bg-hover, var(--btn-on-bg, var(--one-acc)));
    color: var(--btn-on-fg, var(--one-txt));
    filter: var(--btn-on-filter, none);
}
#rp-root.rp-embedded .rp-unified-mode-page .rp-box-tools {
    grid-column: 1 / -1;
    width: 100%;
    margin: 0 !important;
    padding: 0 !important;
    gap: 4px !important;
    border: 0 !important;
    border-radius: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
}
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="furniture"] .rp-box-tools > .rp-lbl {
    width: 100%;
    margin: 0 0 2px !important;
    text-align: center;
}
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="camera"] > #rp-tool-camera {
    width: 100% !important;
    min-height: 36px;
    margin-bottom: 7px;
    justify-content: center !important;
    gap: 9px;
}
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="camera"] > #rp-tool-camera svg {
    width: 18px;
    height: 18px;
}
#rp-camera-top {
    width: 100%;
    min-height: 34px;
    justify-content: center !important;
    background: var(--rms-card, #292b28);
    border-radius: 8px;
}
#rp-camera-top:disabled { opacity: .38; cursor: default; }
#rp-root.rp-embedded .rp-unified-mode-tab[data-rp-panel-mode="camera"] svg {
    width: 20px;
    height: 20px;
}
#rp-root.rp-embedded .rp-unified-mode-page > .rp-camera-tools {
    position: static !important;
    display: flex !important;
    flex-direction: column;
    align-items: stretch !important;
    justify-content: flex-start !important;
    width: 100% !important;
    min-height: 0 !important;
    height: auto !important;
    margin: 0 !important;
    padding: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
    overflow: visible !important;
    gap: 8px !important;
}
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="camera"] .rp-aspect-section > .rp-lbl,
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="camera"] .rp-focal-section > .rp-lbl {
    display: block;
    width: 100%;
    text-align: center !important;
}
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="camera"] .rp-aspect-section > .rp-camset,
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="camera"] .rp-focal-section > .rp-camset {
    display: grid !important;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: var(--rp-control-gap);
    width: 100%;
}
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="camera"] .rp-aspect-section .rp-chip,
#rp-root.rp-embedded .rp-unified-mode-page[data-rp-panel-mode="camera"] .rp-focal-section .rp-chip {
    width: 100%;
    min-width: 0;
    min-height: 34px;
    height: 34px;
    padding: 0;
    border-radius: 8px;
}
#rp-root.rp-embedded .rp-unified-common-controls {
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    margin-top: auto;
    padding-top: 10px;
    border-top: 1px solid var(--one-line);
}
#rp-root.rp-embedded .rp-unified-common-controls > .rp-optional-settings-title {
    display: block;
    width: 100%;
    margin: 0 0 2px;
    color: var(--one-muted);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 1.2px;
    text-align: center;
}
#rp-root.rp-embedded .rp-unified-common-controls > .rp-camera-section {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 5px;
    padding-top: 0;
}
#rp-root.rp-embedded .rp-unified-common-controls > .rp-project-section {
    margin-top: 0 !important;
    padding-top: 0 !important;
}
/* "Fullscreen" expands the chosen viewport into the other viewport's grid
 * slot. The unified controls remain in the fixed right track. */
#rp-root.rp-embedded.rp-full-2d .rp-vp {
    display: grid !important;
    grid-template-columns: minmax(0, 1fr) 0 var(--rp-right-panel-width);
}
#rp-root.rp-embedded.rp-full-2d .rp-vp > #rp-p2d { grid-column: 1 / 3; }
#rp-root.rp-embedded.rp-full-2d .rp-vp > #rp-p3d { display: none !important; }
#rp-root.rp-embedded.rp-full-3d .rp-vp {
    display: grid !important;
    grid-template-columns: 0 minmax(0, 1fr) var(--rp-right-panel-width);
}
#rp-root.rp-embedded.rp-full-3d .rp-vp > #rp-p2d { display: none !important; }
#rp-root.rp-embedded.rp-full-3d .rp-vp > #rp-p3d { grid-column: 1 / 3; }
/* Room 3D is rendered in its own shadow root, so it cannot inherit the shell's
 * scrollbar policy. Keep every overflow surface wheel/touch-scrollable while
 * hiding native tracks, thumbs and arrow buttons consistently. */
#rp-root.rp-embedded,
#rp-root.rp-embedded * {
    scrollbar-width: none !important;
    -ms-overflow-style: none;
}
#rp-root.rp-embedded::-webkit-scrollbar,
#rp-root.rp-embedded *::-webkit-scrollbar {
    display: none;
    width: 0;
    height: 0;
}
/* Translated text actions can wrap, while icon tools retain their geometry. */
#rp-root.rp-embedded :is(.rp-project-action,.rp-modebtn,.rp-save){min-width:0;min-height:30px;height:auto!important;white-space:normal!important;overflow-wrap:anywhere;line-height:1.35;padding:7px 9px!important}
#rp-root.rp-embedded :is(.rp-studio-header,.rp-project-actions,.rp-selected-tools){flex-wrap:wrap}
#rp-root.rp-embedded .rp-lbl{white-space:normal;overflow-wrap:anywhere}
#rp-root.rp-embedded .rp-bottom-control .rp-lbl{white-space:normal!important;line-height:1.35;overflow-wrap:anywhere}
#rp-root.rp-embedded .rp-bottom-control{height:auto!important;min-height:34px;grid-template-rows:minmax(24px,auto)}
#rp-root :is(button,input,select,[role="button"]):focus-visible{outline:2px solid var(--one-acc,#bdc99d)!important;outline-offset:2px}
`;
            if (!this.embedded) document.head.appendChild(roomStyle);
        }

        const wrap = document.createElement("div");
        wrap.innerHTML = `<div id="rp-root">
  <div class="rp-h">
    <span class="rp-title">Room Planner 3D</span>
    <div class="rp-spacer"></div>
    <button id="rp-save" class="rp-save" title="Save">Save</button>
  </div>

  <div class="rp-tb">
    <label id="rp-load-plan" role="button" tabindex="0" class="rp-tbtn" title="Load floor plan image (or drag & drop)">
      ${ICON.load}<span>Load Plan</span>
      <input id="rp-file" type="file" accept="image/*" style="display:none">
    </label>
    ${TOOL_BTN("scale",  ICON.scale,  "Set Scale")}
    <div class="rp-sep"></div>
    ${TOOL_BTN("select", ICON.select, "Select", "A")}
    ${TOOL_BTN("move",   ICON.move,   "Move", "W")}
    ${TOOL_BTN("rotate", ICON.rotate, "Rotate", "R")}
    <div id="rp-plan-status" role="status" aria-live="polite" hidden
      style="grid-column:1/-1;flex-basis:100%;min-width:0;white-space:normal;overflow-wrap:anywhere;font-size:11px;line-height:1.4;color:var(--one-txt,#c6c8cc);padding:6px 2px"></div>
    <div class="rp-global-tools">
        <div id="rp-floor-tools" class="rp-selected-tools rp-floor-tools">
          <span class="rp-lbl">Floor finish</span>
          <div class="rp-floor-grid">
            <button class="rp-chip" type="button" data-floor-pattern="plain">Flat</button>
            <button class="rp-chip" type="button" data-floor-pattern="tile">Tile</button>
            <button class="rp-chip" type="button" data-floor-pattern="parquet">Parquet</button>
            <button class="rp-chip" type="button" data-floor-pattern="herringbone">Herring</button>
            <button class="rp-chip" type="button" data-floor-pattern="chevron">Chevron</button>
            <button class="rp-chip" type="button" data-floor-pattern="deck">Deck</button>
          </div>
          <span class="rp-lbl">Direction</span>
          <div class="rp-floor-direction">
            <button class="rp-chip" type="button" data-floor-direction="0">0°</button>
            <button class="rp-chip" type="button" data-floor-direction="45">45°</button>
            <button class="rp-chip" type="button" data-floor-direction="90">90°</button>
            <button class="rp-chip" type="button" data-floor-direction="135">135°</button>
          </div>
        </div>
      <div id="rp-curtain-tools" class="rp-selected-tools"><span class="rp-lbl" id="rp-curtains-label">Curtains</span><label class="rp-switch" title="Side curtains, 200–800 mm wide"><input id="rp-curtains" type="checkbox" checked aria-labelledby="rp-curtains-label"><span></span></label></div>
      <div id="rp-curtain-niche-tools" class="rp-selected-tools"><span class="rp-lbl" id="rp-curtain-niche-label">Curtain niche</span><label class="rp-switch" title="150 mm wide × 150 mm deep, across the window and gathered curtains"><input id="rp-curtain-niche" type="checkbox" checked aria-labelledby="rp-curtain-niche-label"><span></span></label></div>
      <div id="rp-selected-tools" class="rp-selected-tools">
        <span class="rp-lbl" id="rp-ceil-box-label">Ceiling Display as Box</span>
        <label class="rp-switch" title="Show ceiling as edges only">
          <input id="rp-ceil-box" type="checkbox" aria-labelledby="rp-ceil-box-label">
          <span></span>
        </label>
      </div>
      <div id="rp-output-camera-tools" class="rp-selected-tools"><span class="rp-lbl" id="rp-output-camera-label">Always output camera view</span><label class="rp-switch"><input id="rp-output-camera" type="checkbox" aria-labelledby="rp-output-camera-label" checked><span></span></label></div>
      <div id="rp-plan-snap-tools" class="rp-selected-tools"><span class="rp-lbl" id="rp-plan-snap-label" title="Snapping (S)">Snapping</span><label class="rp-switch" title="Snapping (S)"><input id="rp-plan-snap" type="checkbox" aria-labelledby="rp-plan-snap-label" checked><span></span></label></div>
      <div id="rp-sun-tools" class="rp-box-tools" style="display:flex">
        <div class="rp-sun-control"><label class="rp-lbl" for="rp-sun-azimuth">Sun rotation</label><input id="rp-sun-azimuth" class="rp-range" type="range" min="0" max="360" step="0.01" value="53.13"><output class="rp-pct" id="rp-sun-azimuth-value" for="rp-sun-azimuth">53°</output></div>
        <div class="rp-sun-control"><label class="rp-lbl" for="rp-sun-elevation">Sun elevation</label><input id="rp-sun-elevation" class="rp-range" type="range" min="5" max="90" step="1" value="45"><output class="rp-pct" id="rp-sun-elevation-value" for="rp-sun-elevation">45°</output></div>
      </div>
      <div id="rp-camera-view-tools" class="rp-selected-tools">
        <span class="rp-lbl" id="rp-camera-view-label">Camera View</span>
        <label class="rp-switch" title="Use a placed camera in the 3D viewport">
          <input id="rp-camera-view" type="checkbox" aria-labelledby="rp-camera-view-label">
          <span></span>
        </label>
      </div>
      <div id="rp-plinth-tools" class="rp-selected-tools"><span class="rp-lbl">Plinth</span><label class="rp-switch"><input id="rp-plinth" type="checkbox" checked><span></span></label></div>
      <div id="rp-win-trim-tools" class="rp-selected-tools"><span class="rp-lbl">Window frame and sill</span><label class="rp-switch"><input id="rp-win-trim" type="checkbox" checked><span></span></label></div>
      <div id="rp-object-edges-tools" class="rp-selected-tools">
        <span class="rp-lbl" id="rp-object-edges-label">Object edges</span>
        <label class="rp-switch" title="Show object edges in every display mode">
          <input id="rp-object-edges" type="checkbox" aria-labelledby="rp-object-edges-label">
          <span></span>
        </label>
      </div>
      <div class="rp-sep"></div>
      <div class="rp-dim">
        <input id="rp-wh-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub" title="Drag to change wall height by 100 mm steps">
        <div class="rp-dim-row">
          <span class="rp-lbl">Wall</span>
          <input id="rp-wh" type="number" value="2600" step="50" min="1500" max="6000" class="rp-in">
          <span class="rp-u">mm</span>
        </div>
      </div>
      <div class="rp-dim">
        <input id="rp-dh-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub" title="Drag to change door height by 100 mm steps">
        <div class="rp-dim-row">
          <span class="rp-lbl">Door</span>
          <input id="rp-dh" type="number" value="2100" step="50" min="1500" max="4000" class="rp-in">
          <span class="rp-u">mm</span>
        </div>
      </div>
      <div class="rp-dim">
        <input id="rp-wl-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub" title="Drag to change window bottom by 100 mm steps">
        <div class="rp-dim-row">
          <span class="rp-lbl">Win Low</span>
          <input id="rp-wl" type="number" value="900" step="50" min="0" max="5000" class="rp-in">
          <span class="rp-u">mm</span>
        </div>
      </div>
      <div class="rp-dim">
        <input id="rp-wt-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub" title="Drag to change window top by 100 mm steps">
        <div class="rp-dim-row">
          <span class="rp-lbl">Win Top</span>
          <input id="rp-wt" type="number" value="2500" step="50" min="100" max="6000" class="rp-in">
          <span class="rp-u">mm</span>
        </div>
      </div>
      <input id="rp-fov" type="hidden" value="1200">
    </div>
  </div>

  <div class="rp-vp">
    <div id="rp-p2d" class="rp-pn">
      <div class="rp-pl">2D Plan</div>
      <div class="rp-side-panel rp-tools-panel" data-rp-collapsed="false">
        <div class="rp-cat-toggle"><span class="rp-lbl">Tools</span><span class="rp-cat-actions"><button type="button" class="rp-chev-btn rp-chev" title="Collapse">▾</button></span></div>
        ${TOOL_BTN("draw",   ICON.draw,   "Wall")}
        ${TOOL_BTN("floor",  ICON.floor,  "Floor")}
        ${TOOL_BTN("ceiling",ICON.ceiling,"Ceiling")}
        ${TOOL_BTN("window", ICON.window, "Windows")}
        ${TOOL_BTN("door",   ICON.door,   "Door")}
        ${TOOL_BTN("hole",   ICON.hole,   "Hole")}
        ${TOOL_BTN("camera", ICON.camera, "Create Camera")}
      </div>
      <div class="rp-side-panel rp-furniture-panel" data-rp-collapsed="false">
        <div class="rp-cat-toggle"><span class="rp-lbl">Primitives</span><span class="rp-cat-actions"><button type="button" class="rp-chev-btn rp-chev" title="Collapse">▾</button></span></div>
        ${RP3D_PRIMITIVE_GROUPS.map(({label, items}) => `
          <h3 class="rp-color-group-title rp-primitive-group-title">${label}</h3>
          ${items.map(([kind, name]) => TOOL_BTN(kind, ROOM_TOOL_ICONS[kind], name)).join("")}
        `).join("")}
        <div id="rp-table-tools" class="rp-box-tools">
          <div class="rp-box-dim"><span class="rp-lbl">W</span><input id="rp-table-w-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-table-w" type="number" value="900" step="50" min="1" class="rp-in"></div>
          <div class="rp-box-dim"><span class="rp-lbl">D</span><input id="rp-table-d-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-table-d" type="number" value="900" step="50" min="1" class="rp-in"></div>
          <div class="rp-box-dim"><span class="rp-lbl">H</span><input id="rp-table-h-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-table-h" type="number" value="730" step="50" min="1" class="rp-in"></div>
        </div>
        <div id="rp-sofa-tools" class="rp-box-tools">
          <div class="rp-box-dim"><span class="rp-lbl">W</span><input id="rp-sofa-w-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-sofa-w" type="number" value="2000" step="50" min="300" class="rp-in"></div>
          <div class="rp-box-dim"><span class="rp-lbl">D</span><input id="rp-sofa-d-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-sofa-d" type="number" value="700" step="50" min="300" class="rp-in"></div>
          <div class="rp-box-dim"><span class="rp-lbl">H</span><input id="rp-sofa-h-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-sofa-h" type="number" value="900" step="50" min="900" class="rp-in"></div>
        </div>
        <div id="rp-bed-tools" class="rp-box-tools">
          <div class="rp-box-dim"><span class="rp-lbl">W</span><input id="rp-bed-w-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-bed-w" type="number" value="1600" step="50" min="1" class="rp-in"></div>
          <div class="rp-box-dim"><span class="rp-lbl">D</span><input id="rp-bed-d-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-bed-d" type="number" value="2100" step="50" min="1" class="rp-in"></div>
          <div class="rp-box-dim"><span class="rp-lbl">H</span><input id="rp-bed-h-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-bed-h" type="number" value="500" step="50" min="1" class="rp-in"></div>
        </div>
        <div id="rp-library-settings" class="rp-library-settings" hidden>
          <div id="rp-library-models" class="rp-library-models" role="group" aria-label="Furniture models"></div>
          <label data-library-option="sofa">Shape<select id="rp-library-corner" aria-label="Sofa shape"><option value="straight">Straight</option><option value="left">Corner · left</option><option value="right">Corner · right</option></select></label>
          <label data-library-option="bed">Bed size<select id="rp-library-bedSize" aria-label="Bed size"><option value="single">Single</option><option value="double">Double</option></select></label>
          <label data-library-option="sofa" class="rp-library-dimension"><span>Modules</span><input id="rp-library-sections-scrub" type="range" min="1" max="5" step="1" value="3" class="rp-scrub" aria-label="Sofa modules"><input id="rp-library-sections" type="number" min="1" max="5" step="1" value="3" class="rp-in" aria-label="Sofa modules"></label>
          ${["w","d","h"].map((axis,i)=>`<label class="rp-library-dimension"><span>${["Width","Depth","Height"][i]}</span><input id="rp-library-${axis}-scrub" aria-label="Adjust furniture ${["width","depth","height"][i]}" type="range" min="-8" max="8" step="1" value="0" class="rp-scrub"><input id="rp-library-${axis}" aria-label="Furniture ${["width","depth","height"][i]}" title="Millimetres" type="number" min="50" max="12000" step="1" class="rp-in"></label>`).join("")}
          <label data-library-option="chandelier" class="rp-library-dimension"><span>Ceiling offset</span><input id="rp-library-ceilingOffset-scrub" type="range" min="-8" max="8" step="1" value="0" class="rp-scrub" aria-label="Adjust ceiling offset"><input id="rp-library-ceilingOffset" type="number" min="0" max="6000" step="10" value="200" class="rp-in" title="Distance from ceiling to top of shade, mm" aria-label="Ceiling offset"></label>
          <label data-library-option="rug" class="rp-library-dimension"><span>Corner radius</span><input id="rp-library-cornerRadius-scrub" type="range" min="0" max="1200" step="1" value="200" class="rp-scrub" aria-label="Carpet corner radius"><input id="rp-library-cornerRadius" type="number" min="0" max="1200" step="10" value="200" class="rp-in" title="Millimetres" aria-label="Carpet corner radius"></label>
        </div>
        <div id="rp-box-tools" class="rp-box-tools">
          <div class="rp-box-dim"><span class="rp-lbl">W</span><input id="rp-box-w-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-box-w" type="number" value="500" step="50" min="1" class="rp-in"></div>
          <div class="rp-box-dim"><span class="rp-lbl">D</span><input id="rp-box-d-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-box-d" type="number" value="500" step="50" min="1" class="rp-in"></div>
          <div class="rp-box-dim"><span class="rp-lbl">H</span><input id="rp-box-h-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-box-h" type="number" value="1000" step="50" min="1" class="rp-in"></div>
        </div>
        <div id="rp-wardrobe-tools" class="rp-box-tools">
          <div class="rp-box-dim"><label class="rp-lbl" for="rp-wardrobe-depth">Depth</label><input id="rp-wardrobe-depth-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub" aria-label="Adjust wardrobe depth"><input id="rp-wardrobe-depth" type="number" min="200" max="1800" step="10" value="600" class="rp-in" title="Millimetres"></div>
          <div class="rp-box-dim"><label class="rp-lbl" for="rp-wardrobe-height">Height</label><input id="rp-wardrobe-height-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub" aria-label="Adjust wardrobe height"><input id="rp-wardrobe-height" type="number" min="300" max="4500" step="50" value="2400" class="rp-in" title="Millimetres"></div>
          <div class="rp-box-dim"><label class="rp-lbl" for="rp-wardrobe-modules">Sections</label><input id="rp-wardrobe-modules-scrub" type="range" min="2" max="12" value="6" step="1" class="rp-scrub" aria-label="Wardrobe sections"><input id="rp-wardrobe-modules" type="number" min="2" max="12" step="1" value="6" class="rp-in"></div>
          <label class="rp-kitchen-row"><span class="rp-lbl">Side</span><select id="rp-wardrobe-side" class="rp-in"><option value="1">Right</option><option value="-1">Left</option></select></label>
          <div class="rp-lbl">Click along the wall; Enter to choose the side</div>
        </div>
        <div id="rp-cabinet-tools" class="rp-box-tools">
          <div class="rp-box-dim"><label class="rp-lbl" for="rp-cabinet-depth">Depth</label><input id="rp-cabinet-depth-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub" aria-label="Adjust sideboard depth"><input id="rp-cabinet-depth" type="number" min="200" max="1800" step="10" value="450" class="rp-in" title="Millimetres"></div>
          <div class="rp-box-dim"><label class="rp-lbl" for="rp-cabinet-height">Height</label><input id="rp-cabinet-height-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub" aria-label="Adjust sideboard height"><input id="rp-cabinet-height" type="number" min="300" max="4500" step="50" value="750" class="rp-in" title="Millimetres"></div>
          <div class="rp-box-dim"><label class="rp-lbl" for="rp-cabinet-modules">Sections</label><input id="rp-cabinet-modules-scrub" type="range" min="2" max="12" value="6" step="1" class="rp-scrub" aria-label="Sideboard sections"><input id="rp-cabinet-modules" type="number" min="2" max="12" step="1" value="6" class="rp-in"></div>
          <label class="rp-kitchen-row"><span class="rp-lbl">Side</span><select id="rp-cabinet-side" class="rp-in"><option value="1">Right</option><option value="-1">Left</option></select></label>
          <div class="rp-lbl">Click along the wall; Enter to choose the side</div>
        </div>
        <div id="rp-kitchen-tools" class="rp-box-tools">
          <div class="rp-box-dim"><label class="rp-lbl" for="rp-kit-depth">Depth</label><input id="rp-kit-depth-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub" aria-label="Adjust kitchen depth"><input id="rp-kit-depth" type="number" min="200" max="1800" step="10" value="600" class="rp-in" title="Millimetres"></div>
          <div class="rp-box-dim"><label class="rp-lbl" for="rp-kit-modules">Modules</label><input id="rp-kit-modules-scrub" type="range" min="2" max="12" value="6" step="1" class="rp-scrub" aria-label="Kitchen modules"><input id="rp-kit-modules" type="number" min="2" max="12" step="1" value="6" class="rp-in"></div>
          <div class="rp-kitchen-row"><span class="rp-lbl" id="rp-kit-upper-label">Upper cabinets</span><label class="rp-switch"><input id="rp-kit-upper-enabled" type="checkbox" aria-labelledby="rp-kit-upper-label" checked><span></span></label></div>
          <div id="rp-kit-help" class="rp-lbl">Click along the wall; Enter to choose the side</div>
          <div class="rp-box-dim"><span class="rp-lbl">L</span><input id="rp-kit-lower-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-kit-lower" type="number" value="900" step="50" min="1" class="rp-in" title="Upper mark of lower boxes"></div>
          <div class="rp-box-dim"><span class="rp-lbl">B</span><input id="rp-kit-upper-b-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-kit-upper-b" type="number" value="1500" step="50" min="1" class="rp-in" title="Lower mark of upper boxes"></div>
          <div class="rp-box-dim"><span class="rp-lbl">T</span><input id="rp-kit-upper-t-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-scrub"><input id="rp-kit-upper-t" type="number" value="2400" step="50" min="1" class="rp-in" title="Upper mark of upper boxes"></div>
          <label class="rp-kitchen-row"><span class="rp-lbl">Side</span><select id="rp-kit-side" class="rp-in"><option value="1">Right</option><option value="-1">Left</option></select></label>
        </div>
      </div>
      <canvas id="rp-c2d"></canvas>
      <div class="rp-empty-watermark">
        <div class="rp-empty-watermark-inner">
          <div>ADD A FLOOR PLAN TO START</div>
        </div>
      </div>
      <div class="rp-vctrl rp-planctrl">
        <input id="rp-plan-a" type="range" min="0" max="100" value="30" class="rp-range">
        <span id="rp-plan-a-v" class="rp-pct">30%</span>
        <button id="rp-full-2d" type="button" class="rp-fullbtn rp-cat-fullbtn" title="Toggle 2D fullscreen (Alt+W)">${ICON.expand}</button>
      </div>
    </div>
    <div id="rp-p3d" class="rp-pn">
      <canvas id="rp-c3d"></canvas>
      <svg id="rp-selection-frame" aria-hidden="true" style="display:none" fill="none" stroke-dasharray="7 7"><path stroke="#171717" stroke-width="3" opacity=".65"/><path stroke-width="1.5"/></svg>
      <div id="rp-camera-tools" class="rp-camera-tools" data-rp-collapsed="false">
        <div class="rp-cat-toggle"><span class="rp-lbl">Camera settings</span></div>
        <div class="rp-camera-section rp-aspect-section">
          <span class="rp-lbl">Aspect ratio</span>
          <div class="rp-camset" title="Output aspect ratio, long side 2000 px">
            <button class="rp-chip" data-aspect="16:9"><span class="rp-aspect-icon rp-aspect-16-9"></span></button>
            <button class="rp-chip" data-aspect="4:3"><span class="rp-aspect-icon rp-aspect-4-3"></span></button>
            <button class="rp-chip" data-aspect="1:1"><span class="rp-aspect-icon rp-aspect-1-1"></span></button>
            <button class="rp-chip" data-aspect="3:4"><span class="rp-aspect-icon rp-aspect-3-4"></span></button>
            <button class="rp-chip" data-aspect="9:16"><span class="rp-aspect-icon rp-aspect-9-16"></span></button>
          </div>
          <span id="rp-cam-res" class="rp-res">2000x1125</span>
        </div>
        <div class="rp-camera-section rp-focal-section">
          <span class="rp-lbl">Focal length</span>
          <div class="rp-camset" title="Camera focal length">
            <button class="rp-chip" data-focal="10">10</button>
            <button class="rp-chip" data-focal="15">15</button>
            <button class="rp-chip" data-focal="25">25</button>
            <button class="rp-chip" data-focal="35">35</button>
            <button class="rp-chip" data-focal="45">45</button>
          </div>
        </div>
        <div class="rp-camera-section"><button id="rp-camera-top" class="rp-tbtn" type="button">${phosphorIcon("camera")}<span>Top view</span></button></div>
        <div class="rp-camera-section rp-color-section">
          <div class="rp-color-field rp-single-color">
            <label class="rp-lbl rp-color-label" for="rp-uniform-enabled" title="Single color">${ROOM_TOOL_ICONS.box}<span>Single color</span></label>
            <label class="rp-switch"><input id="rp-uniform-enabled" type="checkbox" aria-label="Single color"><span></span></label>
            <button class="rp-color rp-color-trigger" type="button" data-color-target="rp-uniform-color" data-color-label="Single color" aria-label="Single color" title="Single color"></button>
            <input id="rp-uniform-color" type="color" value="#d7d7d7" class="rp-color-input" tabindex="-1" aria-hidden="true">
          </div>
          ${RP3D_PRIMITIVE_GROUPS.map(({id, label, items}) => `
            <section class="rp-color-group" aria-labelledby="rp-colors-${id}">
              <h3 id="rp-colors-${id}" class="rp-color-group-title">${label}</h3>
              <div class="rp-color-grid">
                ${items.map(([kind, name, colorKind = kind, secondary]) => rp3dFurnitureColorField(colorKind, name, secondary)).join("")}
              </div>
            </section>
          `).join("")}
          <section class="rp-color-group" aria-labelledby="rp-colors-room">
            <h3 id="rp-colors-room" class="rp-color-group-title">Rooms</h3>
            <div class="rp-color-grid">
              ${rp3dColorField("rp-color", "Wall color", "Walls", "draw", "#ffffff")}
              ${rp3dColorField("rp-floor-color", "Floor color", "Floor", "floor", "#554b37")}
              ${rp3dColorField("rp-ceiling-color", "Ceiling color", "Ceiling", "ceiling", "#ffffff")}
              ${rp3dColorField("rp-floor-seam-color", "Floor seam color", "Seams", "seams", "#38342f")}
              ${rp3dColorField("rp-door-color", "Door color", "Doors", "door", "#ffffff")}
              ${rp3dColorField("rp-window-color", "Window frame color", "Frames", "window", "#343434")}
              ${rp3dColorField("rp-plinth-color", "Plinth color", "Plinth", "plinth", "#ffffff")}
              ${rp3dColorField("rp-curtain-color", "Curtain color", "Curtains", "curtains", "#ffffff")}
            </div>
          </section>
        </div>

        <div class="rp-camera-section">
          <span class="rp-lbl">Display mode</span>
          <div id="rp-render-mode" class="rp-display-mode-options" role="radiogroup" aria-label="Display mode">
            <button type="button" class="rp-modebtn" data-render-mode="base" role="radio" aria-checked="false">Base</button>
            <button type="button" class="rp-modebtn" data-render-mode="solid" role="radio" aria-checked="false">Solid</button>
            <button type="button" class="rp-modebtn" data-render-mode="falloff" role="radio" aria-checked="false">Falloff</button>
            <button type="button" class="rp-modebtn" data-render-mode="rendered" role="radio" aria-checked="false">Rendered</button>
            <button type="button" class="rp-modebtn" data-render-mode="realistic" role="radio" aria-checked="false">Realistic</button>
            <button type="button" class="rp-modebtn" data-render-mode="clay" role="radio" aria-checked="false">Clay/AO</button>
          </div>
        </div>
        <div class="rp-project-section">
          <span class="rp-lbl">Projects</span>
          <button id="rp-project-save" class="rp-modebtn" type="button" title="Save the current Room 3D scene as a named project">Save project</button>
          <select id="rp-project-select" class="rp-project-select" title="Saved Room 3D projects" aria-label="Saved projects"></select>
          <div class="rp-project-actions rp-project-action-grid">
            <button id="rp-clear" class="rp-project-action" type="button" title="Start a new empty project">New Project</button>
            <button id="rp-project-duplicate" class="rp-project-action" type="button" title="Duplicate the selected project with an independent floor plan">Duplicate Project</button>
            <button id="rp-project-rename" class="rp-project-action" type="button">Rename</button>
            <button id="rp-project-delete" class="rp-project-action rp-project-delete" type="button">Delete</button>
            <button id="rp-project-import" class="rp-project-action" type="button" title="Import one portable .rmsroom project">Import Project</button>
            <button id="rp-project-export" class="rp-project-action" type="button" title="Export the selected project as one portable .rmsroom file">Export Project</button>
            <button id="rp-project-open-folder" class="rp-project-action" type="button" title="Open the local Room 3D projects folder">Open Folder</button>
            <button id="rp-scene-export-toggle" class="rp-project-action" type="button" aria-haspopup="menu" aria-expanded="false">Export Scene</button>
          </div>
          <div id="rp-scene-export-menu" class="rp-scene-export-menu" role="menu" hidden>
            <button class="rp-project-action" type="button" role="menuitem" data-scene-export="obj">OBJ + MTL</button>
            <button class="rp-project-action" type="button" role="menuitem" data-scene-export="glb">GLB</button>
          </div>
          <input id="rp-project-import-file" type="file" accept=".rmsroom,application/vnd.rmsroom+zip" hidden>
        </div>
        <div id="rp-inline-color-picker" class="rp-inline-color-picker">
          <div class="rp-inline-color-head"><span id="rp-inline-color-label">Select a color</span><button id="rp-color-reset" type="button" title="Restore all colors and turn off Single color.">Reset defaults</button></div>
          <div id="rp-inline-color-sv" class="rp-inline-color-sv"><span id="rp-inline-color-marker" class="rp-inline-color-marker"></span></div>
          <input id="rp-inline-color-hue" class="rp-inline-color-hue" type="range" min="0" max="360" value="0" aria-label="Hue">
          <div class="rp-inline-color-hex"><input id="rp-inline-color-hex" type="text" inputmode="text" maxlength="7" value="#000000" aria-label="Hex color"><button id="rp-inline-color-eyedropper" class="rp-inline-color-eyedropper" type="button" title="Pick color from screen" aria-label="Pick color from screen">${selectedIconSvg("eyedropper-24-filled")}</button></div>
        </div>
        <button id="rp-full-3d" type="button" class="rp-fullbtn rp-cat-fullbtn" title="Toggle 3D fullscreen (Alt+W)">${ICON.expand}</button>
      </div>
      <div id="rp-camera-list" class="rp-camera-list">
        <div class="rp-camera-list-head">
          <span class="rp-camera-list-title">Cameras</span>
          <button id="rp-camera-list-close" class="rp-camera-list-close" title="Close camera list (C)" type="button">${studioIcon("panel-close")}</button>
        </div>
        <div id="rp-camera-list-items" class="rp-camera-list-items"></div>
      </div>
    </div>
  </div>

  <div class="rp-s">
    <span id="rp-status"></span>
    <div id="rp-object-pos" class="rp-object-pos">
      <span id="rp-object-pos-title" class="rp-cam">Object Position</span>
      <span class="rp-object-axis rp-object-axis-x"><span class="rp-cam">X</span><input id="rp-op-x-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-pos-scrub"><input id="rp-op-x" type="number" value="0" step="50" class="rp-pos-in"></span>
      <span class="rp-object-axis rp-object-axis-y"><span class="rp-cam">Y</span><input id="rp-op-y-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-pos-scrub"><input id="rp-op-y" type="number" value="0" step="50" class="rp-pos-in"></span>
      <span class="rp-object-axis rp-object-axis-z"><span class="rp-cam">Z</span><input id="rp-op-z-scrub" type="range" min="-8" max="8" value="0" step="1" class="rp-pos-scrub"><input id="rp-op-z" type="number" value="0" step="50" min="0" class="rp-pos-in"></span>
    </div>
    <span class="rp-cam">mm</span>
  </div>
</div>`;
        const overlay = wrap.firstElementChild;
        for (const [id, label] of [
            ["rp-wh", "Wall"], ["rp-dh", "Door"], ["rp-wl", "Win Low"],
            ["rp-wt", "Win Top"], ["rp-plan-a", "Plan opacity"],
            ...["x", "y", "z"].flatMap(axis => [
                [`rp-op-${axis}`, `Position ${axis.toUpperCase()}`],
                [`rp-op-${axis}-scrub`, `Position ${axis.toUpperCase()}`],
            ]),
        ]) overlay.querySelector(`#${id}`)?.setAttribute("aria-label", label);
        for (const button of overlay.querySelectorAll('button[data-aspect]')) {
            button.setAttribute("aria-label", button.dataset.aspect);
        }
        this.mountElement = overlay;
        this.shadowRoot = null;
        if (this.embedded) {
            const host = document.createElement("div");
            host.className = RP3D_EMBEDDED_HOST_CLASS;
            host.style.cssText = "position:absolute;inset:0;display:block;min-width:0;min-height:0;overflow:hidden;border-radius:inherit;";
            const shadow = host.attachShadow({ mode: "open" });
            shadow.append(roomStyle, overlay);
            this.mountElement = host;
            this.shadowRoot = shadow;
            this.localization?.dispose();
            this.localization = attachLocalization(overlay);
        }
        return overlay;
    }
}

// ═══════════════════════════════════════════════════════════════
// 5. ComfyUI Extension
// ═══════════════════════════════════════════════════════════════

/* ===== RMS Multinode bridge =====
 * Mounts the room planner editor inside a caller-provided DOM container so
 * Multinode can embed it in its right pane without forking the editor code.
 */
(function installRoomPlannerBridge() {
  const layoutExpandIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>`;
  const layoutCollapseIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>`;
  const bridge = (window.Multinode_Bridge_Internal = window.Multinode_Bridge_Internal || {});
  bridge.openRoomPlanner = async function openRoomPlanner(container, sceneJson, onSave, opts = {}) {
    if (!container) throw new Error("openRoomPlanner: container is required");
    const editor = new RoomPlannerEditor(opts.nodeId || `multinode_${Math.random().toString(36).slice(2, 8)}`);
    editor.onSave = (json, dataURL) => onSave?.(json, dataURL);
    editor.onExternalStatus = opts.onStatus;
    await editor.open(typeof sceneJson === "string" ? sceneJson : "{}", { container });
    let layoutFullscreen = opts.layoutFullscreen === true;
    let layoutToggle = null;
    let viewportStatus = null;
    let outputDimensionsBadge = null;
    let layoutReflowFrame = 0;
    let layoutSnapshot = null;
    const scheduleLayoutReflow = () => {
      const plan = editor.plan;
      // Preserve a user's pan/zoom only after the plan image exists. During
      // startup the bridge opens before the image load event, so snapshotting
      // the empty canvas here would later overwrite loadImage().fit().
      if (!layoutSnapshot && plan?.img && plan.el?.width > 0 && plan.el?.height > 0) {
        layoutSnapshot = {
          plan,
          width: plan.el.width,
          height: plan.el.height,
          scale: plan.scale,
          tx: plan.tx,
          ty: plan.ty,
        };
      }
      if (layoutReflowFrame) return;
      // The shell class changes after the button callback. Two animation
      // frames let CSS/grid and ResizeObserver settle before the renderers are
      // measured, while the snapshot keeps the same image-space point centred.
      layoutReflowFrame = requestAnimationFrame(() => {
        layoutReflowFrame = requestAnimationFrame(() => {
          layoutReflowFrame = 0;
          const snapshot = layoutSnapshot;
          layoutSnapshot = null;
          editor._onResize();
          if (!snapshot || editor.plan !== snapshot.plan) {
            // If the image loaded while the layout was settling, fit it only
            // after the viewport has reached its final compact/full size.
            if (!snapshot && editor.plan?.img) editor.plan.fit();
            return;
          }
          const width = editor.plan.el.width;
          const height = editor.plan.el.height;
          const oldScale = Math.max(0.0001, Number(snapshot.scale) || 1);
          const resizeScale = Math.min(width / snapshot.width, height / snapshot.height);
          if (!Number.isFinite(resizeScale) || resizeScale <= 0) return;
          const focusX = (snapshot.width / 2 - snapshot.tx) / oldScale;
          const focusY = (snapshot.height / 2 - snapshot.ty) / oldScale;
          editor.plan.scale = oldScale * resizeScale;
          editor.plan.tx = width / 2 - focusX * editor.plan.scale;
          editor.plan.ty = height / 2 - focusY * editor.plan.scale;
          editor.plan.draw();
        });
      });
    };
    const setLayoutFullscreen = (enabled) => {
      layoutFullscreen = enabled === true;
      editor.overlay?.classList.toggle("rp-editor-layout-fullscreen", layoutFullscreen);
      if (layoutToggle) {
        const action = layoutFullscreen ? "compact" : "fullscreen";
        layoutToggle.innerHTML = layoutFullscreen ? layoutCollapseIcon : layoutExpandIcon;
        layoutToggle.title = `Switch Edit to ${action} mode`;
        layoutToggle.setAttribute("aria-label", layoutToggle.title);
        layoutToggle.setAttribute("aria-pressed", String(layoutFullscreen));
      }
      scheduleLayoutReflow();
    };
    editor.setLayoutFullscreen = setLayoutFullscreen;
    const updateOutputDimensionsBadge = () => {
      if (!outputDimensionsBadge) return;
      const cameras = Array.isArray(editor.plan?.cameras) ? editor.plan.cameras : [];
      const activeCameraIndex = editor.vp3d?._selectedCameraIndex?.() ?? -1;
      const selectedObject = activeCameraIndex >= 0
        ? { type: "camera", index: activeCameraIndex }
        : editor.plan?.selected;
      const longEdge = typeof opts.getOutputLongEdge === "function"
        ? opts.getOutputLongEdge()
        : opts.outputLongEdge;
      const dimensions = outputDimensionsForRoom({ cameras, selected_object: selectedObject }, longEdge);
      const label = formatImageDimensions(snapDimensions(dimensions, 16)) || "—";
      if (outputDimensionsBadge.textContent !== label) outputDimensionsBadge.textContent = label;
      outputDimensionsBadge.title = label === "—" ? "Future image size is not known yet" : `Future image: ${label}`;
    };
    editor.updateOutputDimensionsBadge = updateOutputDimensionsBadge;
    const planViewport = editor.overlay?.querySelector("#rp-p2d");
    const cameraViewport = editor.overlay?.querySelector("#rp-p3d");
    const statusHost = cameraViewport || planViewport;
    if (statusHost) {
      viewportStatus = document.createElement("div");
      viewportStatus.className = "rp-editor-viewport-status";
      outputDimensionsBadge = document.createElement("div");
      outputDimensionsBadge.className = "rp-output-dimensions-badge";
      outputDimensionsBadge.setAttribute("role", "status");
      outputDimensionsBadge.setAttribute("aria-live", "polite");
      viewportStatus.appendChild(outputDimensionsBadge);
      statusHost.appendChild(viewportStatus);
    }
    if (typeof opts.onLayoutToggle === "function") {
      layoutToggle = document.createElement("button");
      layoutToggle.type = "button";
      layoutToggle.className = "rp-editor-layout-toggle";
      layoutToggle.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const nextFullscreen = !layoutFullscreen;
        setLayoutFullscreen(nextFullscreen);
        try { opts.onLayoutToggle(nextFullscreen); }
        catch (error) { console.warn("[RMS Room Planner] layout toggle failed:", error); }
      });
      (viewportStatus || statusHost)?.appendChild(layoutToggle);
    }
    const rehomeViewportStatus = () => {
      if (!viewportStatus || !editor.overlay) return;
      const target = editor.overlay.classList.contains("rp-full-2d")
        ? planViewport
        : (cameraViewport || planViewport);
      if (target && viewportStatus.parentElement !== target) target.appendChild(viewportStatus);
    };
    editor.rehomeViewportStatus = rehomeViewportStatus;
    rehomeViewportStatus();
    updateOutputDimensionsBadge();
    setLayoutFullscreen(layoutFullscreen);
    return {
      editor,
      async projectAction(action, payload) {
        await editor._refreshProjectList();
        const project = editor._projects.find(item => item.id === payload?.id) || editor._selectedProject();
        if (project) editor._selectedProjectId = project.id;
        switch (action) {
          case "save":
            if (editor._activeProject?.id) {
              const scene = await editor._save();
              if (scene) await editor._autoSaveActiveProject(scene);
            } else await editor._saveProject();
            break;
          case "select": await editor._openProject(payload.id); break;
          case "new": if (!await editor._newProject(payload?.name)) return; break;
          case "duplicate": if (project) await editor._duplicateProject(project); break;
          case "rename": if (project) await editor._renameProject(project); break;
          case "delete": if (project) await editor._deleteProject(project); break;
          case "import": await editor._importPortableProject(payload.file); break;
          case "export": await editor._exportPortableProject(); break;
          case "folder": await editor._openProjectsFolder(); break;
          case "scene": await editor._exportScene(payload.format); break;
          default: throw new Error("Unknown project action");
        }
        if (!["export", "folder", "scene"].includes(action)) await editor._save();
        await editor._refreshProjectList();
      },
      async serializeAndSave() {
        const sceneJson = await editor._save();
        if (!sceneJson) throw editor._lastSaveError || new Error("Room scene save did not complete");
        return sceneJson;
      },
      async save() {
        const selection = editor.plan.selected ? { ...editor.plan.selected } : null;
        editor._clearSelection();
        try {
          const sceneJson = await editor._save();
          if (!sceneJson) throw editor._lastSaveError || new Error("Room scene save did not complete");
          if (editor._activeProject?.id && !await editor._autoSaveActiveProject(sceneJson)) {
            throw new Error("Room project save failed; retry Save and close");
          }
          return sceneJson;
        } catch (error) {
          editor._selectObject(selection);
          throw error;
        }
      },
      async clear() {
        editor.clearScene();
        await editor._save();
        return editor._lastSavedSceneJson || "{}";
      },
      undo() { return editor.undo(); },
      redo() { return editor.redo(); },
      dispose() {
        if (layoutReflowFrame) cancelAnimationFrame(layoutReflowFrame);
        layoutReflowFrame = 0;
        layoutSnapshot = null;
        editor.updateOutputDimensionsBadge = null;
        editor.rehomeViewportStatus = null;
        viewportStatus?.remove();
        try { editor.close(); } catch (e) { console.warn("[RMS Bridge] dispose:", e); }
      },
    };
  };
})();
