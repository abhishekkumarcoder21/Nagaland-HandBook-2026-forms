"""
Phase 2 & Phase 3: Excel Template Discovery & Proposed Form Configuration Generator
Read-only inspection of all departmental Excel workbooks in source_files/departments/.
Never modifies or overwrites any source file.
"""

from __future__ import annotations

import csv
import datetime as dt
import html
import json
import os
import re
from pathlib import Path
from typing import Any

import openpyxl
from openpyxl.utils import get_column_letter
import xlrd

BASE_DIR = Path(__file__).resolve().parent.parent
SOURCE_DEPTS_DIR = BASE_DIR / "source_files" / "departments"
SOURCE_DOCS_DIR = BASE_DIR / "source_files" / "documents"
REPORTS_DIR = BASE_DIR / "reports"


# Explicit chapter/file -> canonical department mapping with confidence & review notes.
# Files that are metadata/TOC or share an agency (e.g. DES) are explicitly flagged for Admin review.
WORKBOOK_DEPARTMENT_MAP: list[tuple[str, dict[str, Any]]] = [
    (r"^0\s*\.\s*Content", {
        "department_code": "META_TOC",
        "department_name": "Handbook Table of Contents (Reference File)",
        "chapter_ref": "0",
        "mapping_confidence": "ADMIN_REVIEW_REQUIRED",
        "is_departmental_template": False,
        "review_note": "Master table of contents workbook, not a departmental data-entry template.",
    }),
    (r"^annexure-I", {
        "department_code": "META_ANNEXURE_I",
        "department_name": "Annexure-I Publication Metadata (Reference File)",
        "chapter_ref": "Annexure-I",
        "mapping_confidence": "ADMIN_REVIEW_REQUIRED",
        "is_departmental_template": False,
        "review_note": "Publication metadata sheet, not a departmental data-entry template.",
    }),
    (r"^1\s*&\s*2\.", {
        "department_code": "DEPT_01_02_DES_DEMOGRAPHY",
        "department_name": "Directorate of Economics & Statistics (General, Geography & Demography)",
        "chapter_ref": "1 & 2",
        "mapping_confidence": "MEDIUM",
        "is_departmental_template": True,
        "review_note": "Chapters 1 & 2 (General, Geographic & Demographic Profile). Confirm whether assigned to Economics & Statistics or separate Census/General nodal account.",
    }),
    (r"^3\.", {
        "department_code": "DEPT_03_DES_ECONOMY",
        "department_name": "Directorate of Economics & Statistics (Economy of the State)",
        "chapter_ref": "3",
        "mapping_confidence": "MEDIUM",
        "is_departmental_template": True,
        "review_note": "Legacy .xls workbook; GSVA/NSVA compiled by Economics & Statistics. Confirm account assignment (shared with Ch 1&2 / Ch 26 or separate).",
    }),
    (r"^4\.", {"department_code": "DEPT_04_AGRICULTURE", "department_name": "Department of Agriculture", "chapter_ref": "4", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^5\.", {"department_code": "DEPT_05_HORTICULTURE", "department_name": "Department of Horticulture", "chapter_ref": "5", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^6\.", {"department_code": "DEPT_06_SERICULTURE", "department_name": "Department of Sericulture", "chapter_ref": "6", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^7\.", {"department_code": "DEPT_07_VETERINARY", "department_name": "Department of Animal Husbandry & Veterinary Services", "chapter_ref": "7", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^8\.", {"department_code": "DEPT_08_FOREST", "department_name": "Department of Environment, Forests & Climate Change", "chapter_ref": "8", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^9\.", {
        "department_code": "DEPT_09_SOIL_WATER_CONSERVATION",
        "department_name": "Department of Soil & Water Conservation",
        "chapter_ref": "9",
        "mapping_confidence": "HIGH",
        "is_departmental_template": True,
        "review_note": "Workbook covers Chapter 9 (Climate & Rainfall) submitted by Soil & Water Conservation.",
    }),
    (r"^10\.", {"department_code": "DEPT_10_FISHERIES", "department_name": "Department of Fisheries & Aquatic Resources", "chapter_ref": "10", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^11\.", {"department_code": "DEPT_11_INDUSTRIES_COMMERCE", "department_name": "Department of Industries & Commerce", "chapter_ref": "11", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^12\.", {"department_code": "DEPT_12_POWER", "department_name": "Department of Power", "chapter_ref": "12", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^13\.\s*1\s*&\s*2", {"department_code": "DEPT_13A_PWD_RB_HIGHWAY", "department_name": "Public Works Department (R&B, Highway)", "chapter_ref": "13.1-13.2", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^13\.\s*3\s*&\s*4", {"department_code": "DEPT_13B_TRANSPORT_COMMUNICATION", "department_name": "Department of Transport & Communication", "chapter_ref": "13.3-13.5", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^14\.", {"department_code": "DEPT_14_POST_OFFICE", "department_name": "Department of Posts (Post Office)", "chapter_ref": "14", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^15\.", {"department_code": "DEPT_15_TOURISM", "department_name": "Department of Tourism", "chapter_ref": "15", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^16\.", {"department_code": "DEPT_16_BANKING", "department_name": "Banking / Lead Bank (SLBC)", "chapter_ref": "16", "mapping_confidence": "MEDIUM", "is_departmental_template": True, "review_note": "Confirm nodal Banking/SLBC account owner."}),
    (r"^17\.", {"department_code": "DEPT_17_COOPERATIVE", "department_name": "Department of Co-operation", "chapter_ref": "17", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^18\.", {"department_code": "DEPT_18_HEALTH", "department_name": "Department of Health & Family Welfare", "chapter_ref": "18", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^19\.", {"department_code": "DEPT_19_SCHOOL_EDUCATION", "department_name": "Department of School Education", "chapter_ref": "19", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^20\.", {"department_code": "DEPT_20_HIGHER_EDUCATION", "department_name": "Department of Higher Education", "chapter_ref": "20", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^21\.", {"department_code": "DEPT_21_TECHNICAL_EDUCATION", "department_name": "Directorate of Technical Education", "chapter_ref": "21", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^22\.", {"department_code": "DEPT_22_EMPLOYMENT", "department_name": "Directorate of Employment, Skill Development & Entrepreneurship", "chapter_ref": "22", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^23\.", {"department_code": "DEPT_23_PUBLIC_FINANCE", "department_name": "Department of Finance (Public Finance)", "chapter_ref": "23", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^24\.", {"department_code": "DEPT_24_TAXES", "department_name": "Department of Taxes", "chapter_ref": "24", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^25\.", {"department_code": "DEPT_25_EXCISE", "department_name": "Department of Excise", "chapter_ref": "25", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^26\.", {"department_code": "DEPT_26_PRICE", "department_name": "Directorate of Economics & Statistics (Price)", "chapter_ref": "26", "mapping_confidence": "MEDIUM", "is_departmental_template": True, "review_note": "Confirm whether Price Statistics (Ch 26) uses a dedicated account or shared DES account."}),
    (r"^27\.", {"department_code": "DEPT_27_POLICE_PRISON", "department_name": "Nagaland Police & Prisons", "chapter_ref": "27", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^28\.", {"department_code": "DEPT_28_FIRE_EMERGENCY", "department_name": "Directorate of Fire & Emergency Services", "chapter_ref": "28", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^29\.", {"department_code": "DEPT_29_GEOLOGY_MINING", "department_name": "Department of Geology & Mining", "chapter_ref": "29", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^30\.", {"department_code": "DEPT_30_LEGAL_METROLOGY", "department_name": "Department of Legal Metrology & Consumer Protection", "chapter_ref": "30", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^31\.", {"department_code": "DEPT_31_LABOUR", "department_name": "Department of Labour", "chapter_ref": "31", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^32\.", {"department_code": "DEPT_32_PHED", "department_name": "Public Health Engineering Department (PHED)", "chapter_ref": "32", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^33\.", {"department_code": "DEPT_33_SOCIAL_WELFARE", "department_name": "Department of Social Welfare (Social Security & Welfare Service)", "chapter_ref": "33", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^34\.", {"department_code": "DEPT_34_FOOD_CIVIL_SUPPLIES", "department_name": "Department of Food & Civil Supplies", "chapter_ref": "34", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^35\.", {"department_code": "DEPT_35_RURAL_DEVELOPMENT", "department_name": "Department of Rural Development", "chapter_ref": "35", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^36\.", {"department_code": "DEPT_36_DISTRICT_ADMIN", "department_name": "District Administration / Commissioner Nagaland", "chapter_ref": "36", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^37\.\s*1\.", {"department_code": "DEPT_37_01_WATER_RESOURCES", "department_name": "Department of Water Resources", "chapter_ref": "37.1", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^37\.\s*2\.", {"department_code": "DEPT_37_02_IPR", "department_name": "Directorate of Information & Public Relations (IPR)", "chapter_ref": "37.2", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^37\.\s*3-4\.", {"department_code": "DEPT_37_03_ART_CULTURE", "department_name": "Department of Art & Culture", "chapter_ref": "37.3-37.4", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^37\.\s*5\.", {"department_code": "DEPT_37_05_ITC", "department_name": "Department of Information Technology & Communication", "chapter_ref": "37.5", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^37\.\s*6\.", {"department_code": "DEPT_37_06_NAGALAND_HOUSE", "department_name": "Nagaland House", "chapter_ref": "37.6", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^37\.\s*7\.", {"department_code": "DEPT_37_07_CEO_NAGALAND", "department_name": "Chief Electoral Officer (CEO) Nagaland", "chapter_ref": "37.7", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^37\.\s*8-9\.", {"department_code": "DEPT_37_08_LAND_RECORDS", "department_name": "Department of Land Records & Survey", "chapter_ref": "37.8-37.9", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^37\.\s*10\.", {"department_code": "DEPT_37_10_PASSPORT", "department_name": "Home Department / Passport Cell (Passport Statistics)", "chapter_ref": "37.10", "mapping_confidence": "MEDIUM", "is_departmental_template": True, "review_note": "Confirm nodal department for Passport Issued & Pending Applications (RPO/Home)."}),
    (r"^37\.\s*11\.", {"department_code": "DEPT_37_11_PIMS", "department_name": "Personnel & Administrative Reforms (PIMS)", "chapter_ref": "37.11", "mapping_confidence": "MEDIUM", "is_departmental_template": True, "review_note": "Confirm PIMS nodal department (P&AR / Finance PIMS cell)."}),
    (r"^37\.12-13\.", {"department_code": "DEPT_37_12_PLANNING", "department_name": "Department of Planning & Transformation", "chapter_ref": "37.12-37.13", "mapping_confidence": "HIGH", "is_departmental_template": True}),
    (r"^37\.14-15\.", {"department_code": "DEPT_37_14_YOUTH_SPORTS", "department_name": "Department of Youth Resources & Sports", "chapter_ref": "37.14-37.15", "mapping_confidence": "HIGH", "is_departmental_template": True}),
]


def clean_text(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, (dt.datetime, dt.date)):
        return val.isoformat()
    s = str(val).replace("\xa0", " ")
    s = re.sub(r"\s+", " ", s).strip()
    return s


def is_empty(val: Any) -> bool:
    return clean_text(val) == ""


def json_safe(val: Any) -> Any:
    if val is None:
        return None
    if isinstance(val, (dt.datetime, dt.date, dt.time)):
        return val.isoformat()
    if isinstance(val, (int, float, bool, str)):
        return val
    return str(val)


def map_workbook_to_department(filename: str) -> dict[str, Any]:
    for pattern, info in WORKBOOK_DEPARTMENT_MAP:
        if re.match(pattern, filename, flags=re.IGNORECASE):
            return dict(info)
    return {
        "department_code": f"UNMAPPED_{re.sub(r'[^A-Za-z0-9]+', '_', filename).upper()[:30]}",
        "department_name": Path(filename).stem,
        "chapter_ref": "UNKNOWN",
        "mapping_confidence": "ADMIN_REVIEW_REQUIRED",
        "is_departmental_template": True,
        "review_note": "Could not automatically match filename to known chapter/department.",
    }


def extract_units_from_text(text: str) -> str | None:
    if not text:
        return None
    patterns = [
        r"\(([^)]*(?:Rs\.?|lakh|crore|tonne|metric|hectare|ha\b|sq\.?\s*km|sq\.?\s*m|km|mm|°c|\*c|%|percent|qtl|quintal|mw|kv|mu|litre|liters|nos\.?|number|person|student)[^)]*)\)",
        r"\bin\s+(Rs\.?\s*in\s*lakh|lakh|crore|hectares?|metric\s+tonnes?|sq\.?\s*km|qtls?\.?|mm|mw|km)\b",
    ]
    for pat in patterns:
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            return clean_text(m.group(1))
    return None


def is_column_index_row(row_vals: dict[int, Any], active_cols: list[int]) -> bool:
    """Detect statistical handbook column numbering rows like [1, 2, 3, ..., N]."""
    nums: list[int] = []
    non_empty_cols = [c for c in active_cols if not is_empty(row_vals.get(c))]
    if len(non_empty_cols) < 3:
        return False
    for c in non_empty_cols:
        v = row_vals.get(c)
        if isinstance(v, (int, float)) and not isinstance(v, bool) and float(v).is_integer():
            nums.append(int(v))
        elif isinstance(v, str) and v.strip().isdigit():
            nums.append(int(v.strip()))
        else:
            return False
    # Typically starts with 1, 2, 3 and monotonically increases
    return nums[0] == 1 and nums[1] == 2 and all(nums[i] <= nums[i + 1] for i in range(len(nums) - 1))


def is_note_or_source_row(row_vals: dict[int, Any]) -> bool:
    texts = [clean_text(v) for v in row_vals.values() if not is_empty(v)]
    if not texts:
        return False
    joined = " ".join(texts)
    if re.match(r"^(?:source|note|notes|n\.b\.|remark|remarks|\*+|#)\s*[:\-]?", joined, flags=re.IGNORECASE):
        return True
    if len(texts) == 1 and ("report not received" in joined.lower() or "not applicable" in joined.lower() or len(joined) > 90):
        return True
    return False


def infer_column_type(values: list[Any], num_formats: list[str], is_formula_col: bool, col_header: str) -> tuple[str, str]:
    """Return (data_type, form_control_type) strictly from observed values and formats."""
    if is_formula_col:
        return "calculated", "readonly_number"

    non_empty = [v for v in values if not is_empty(v)]
    header_l = col_header.lower()

    if not non_empty:
        if any(k in header_l for k in ["date", "dob", "as on"]):
            return "date", "date"
        if any(k in header_l for k in ["remark", "note", "description", "address", "detail"]):
            return "long_text", "textarea"
        return "text", "text"

    bool_count = 0
    date_count = 0
    int_count = 0
    float_count = 0
    pct_count = 0
    long_text_count = 0
    text_count = 0

    for idx, v in enumerate(non_empty):
        fmt = num_formats[idx] if idx < len(num_formats) else ""
        if isinstance(v, bool):
            bool_count += 1
        elif isinstance(v, (dt.datetime, dt.date)):
            date_count += 1
        elif isinstance(v, (int, float)):
            if "%" in str(fmt):
                pct_count += 1
            elif isinstance(v, int) or (isinstance(v, float) and v.is_integer() and "." not in str(v)):
                int_count += 1
            else:
                float_count += 1
        else:
            s = clean_text(v)
            if re.match(r"^\d{4}-\d{2}-\d{2}$", s) or re.match(r"^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$", s):
                date_count += 1
            elif s.lower() in {"yes", "no", "true", "false"}:
                bool_count += 1
            else:
                # Check numeric string
                s_num = s.replace(",", "").rstrip("%")
                try:
                    fval = float(s_num)
                    if s.endswith("%"):
                        pct_count += 1
                    elif "." in s_num:
                        float_count += 1
                    else:
                        int_count += 1
                except ValueError:
                    if len(s) > 80 or "\n" in str(v):
                        long_text_count += 1
                    else:
                        text_count += 1

    total = len(non_empty)
    if date_count / total >= 0.7:
        return "date", "date"
    if bool_count == total and total >= 2 and all(str(v).strip().lower() in {"true", "false", "yes", "no"} for v in non_empty):
        return "boolean", "checkbox"
    if pct_count / total >= 0.7 or ("%" in header_l and (int_count + float_count + pct_count) / total >= 0.7):
        return "percentage", "number"
    if (int_count + float_count) / total >= 0.75:
        if float_count > 0:
            return "decimal", "number"
        return "integer", "number"
    if long_text_count > 0:
        return "long_text", "textarea"
    return "text", "text"


def inspect_xlsx_sheet(ws_formula, ws_val) -> dict[str, Any]:
    # Collect populated coordinates ignoring stray far-right empty/whitespace cells
    raw_cells: dict[tuple[int, int], Any] = {}
    val_cells: dict[tuple[int, int], Any] = {}
    formats: dict[tuple[int, int], str] = {}
    comments: list[dict[str, Any]] = []

    for (r, c), cell in ws_formula._cells.items():
        if c > 120:
            # Check if genuinely populated or just whitespace artifact
            if is_empty(cell.value):
                continue
        if not is_empty(cell.value):
            raw_cells[(r, c)] = cell.value
            formats[(r, c)] = str(cell.number_format or "")
        if cell.comment:
            comments.append({"cell": f"{get_column_letter(c)}{r}", "comment": clean_text(cell.comment.text)})

    for (r, c), cell in ws_val._cells.items():
        if c > 120 and is_empty(cell.value):
            continue
        if not is_empty(cell.value):
            val_cells[(r, c)] = cell.value

    if not raw_cells:
        return {
            "worksheet_name": ws_formula.title,
            "is_empty": True,
            "data_row_count": 0,
            "column_count": 0,
            "columns": [],
            "formula_columns": [],
            "blank_columns": [],
            "merged_cells_count": 0,
            "existing_data_validations": [],
            "notes_and_instructions": [],
            "sample_records": [],
            "issues": ["Worksheet is completely empty."],
        }

    # Filter out isolated stray cells far beyond the core table (e.g., Col 16384 or stray formula scratch cols)
    all_rows = sorted({r for r, _ in raw_cells})
    col_counts: dict[int, int] = {}
    for _, c in raw_cells:
        col_counts[c] = col_counts.get(c, 0) + 1
    max_row = max(all_rows)
    # Find contiguous column block starting from min col
    populated_cols = sorted(col_counts.keys())
    max_col = max(c for c in populated_cols if c <= 80) if any(c <= 80 for c in populated_cols) else max(populated_cols)
    stray_far_cols = [c for c in populated_cols if c > max_col]

    # Build merge map: (r, c) -> (min_r, max_r, min_c, max_c, top_left_val)
    merges_raw = []
    merged_lookup: dict[tuple[int, int], tuple[int, int, int, int, Any]] = {}
    for mr in ws_formula.merged_cells.ranges:
        if mr.min_col > max_col + 5:
            continue
        merges_raw.append(str(mr))
        tl_val = raw_cells.get((mr.min_row, mr.min_col))
        for rr in range(mr.min_row, min(mr.max_row, max_row) + 1):
            for cc in range(mr.min_col, min(mr.max_col, max_col) + 1):
                merged_lookup[(rr, cc)] = (mr.min_row, mr.max_row, mr.min_col, mr.max_col, tl_val)

    # Helper to get raw or value at (r, c)
    def row_dict(r: int, source: dict[tuple[int, int], Any]) -> dict[int, Any]:
        return {c: source[(r, c)] for c in range(1, max_col + 1) if (r, c) in source}

    # Identify title / subtitle / header rows from top non-empty rows
    non_empty_rows = [r for r in all_rows if any(c <= max_col for (rr, c) in raw_cells if rr == r)]

    title_rows: list[tuple[int, str]] = []
    header_candidate_rows: list[int] = []

    # Heuristic: scan top 15 non-empty rows to separate full-width titles/notes from table headers
    for idx_r, r in enumerate(non_empty_rows[:15]):
        rd = row_dict(r, raw_cells)
        distinct_cols = sorted(rd.keys())
        # Full-width merged title or single-cell title before headers start
        first_c = distinct_cols[0]
        is_full_merge = False
        if (r, first_c) in merged_lookup:
            mr1, mr2, mc1, mc2, _ = merged_lookup[(r, first_c)]
            if (mc2 - mc1 + 1) >= max(3, int(max_col * 0.5)) and len(distinct_cols) <= 2:
                is_full_merge = True
        first_txt = clean_text(rd[first_c])
        next_non_empty_cols = 0
        if idx_r + 1 < len(non_empty_rows):
            next_non_empty_cols = len(row_dict(non_empty_rows[idx_r + 1], raw_cells))
        looks_like_title = (
            len(distinct_cols) == 1
            and (
                re.match(r"^(table|annexure|nagaland|statement|district-wise|number of|area|gross|net|status|list of|progress|performance|contents)", first_txt, re.I)
                or is_full_merge
                or (max_col >= 4 and len(first_txt) > 25)
            )
            and not header_candidate_rows
        )
        # Also catch subtitle/unit lines like "As on 1st August 2025 ... (Rs. in lakh)" or "Financial Performance | (Rs. In Lakhs)"
        looks_like_subtitle = (
            not header_candidate_rows
            and len(distinct_cols) <= 2
            and max_col >= 3
            and (
                bool(re.search(r"(as on|for fy|rs\.?\s*in|in hectare|in metric|in sq\.?\s*km|source:|note:|performance|lakhs|crores)", first_txt, re.I))
                or is_full_merge
                or (next_non_empty_cols >= 4)
            )
        )
        if looks_like_title or looks_like_subtitle:
            title_rows.append((r, " | ".join(clean_text(rd[c]) for c in distinct_cols)))
            continue

        # Otherwise this is likely header start!
        header_candidate_rows.append(r)
        break

    if not header_candidate_rows and non_empty_rows:
        header_candidate_rows.append(non_empty_rows[0])

    header_start = header_candidate_rows[0]
    header_end = header_start

    # Check if header spans multiple rows (due to vertical merges starting in header_start,
    # or horizontal merges in header_start with sub-headers in the next row, before data starts)
    for next_r in range(header_start + 1, min(header_start + 5, max_row + 1)):
        rd_next = row_dict(next_r, raw_cells)
        if not rd_next:
            break
        if is_column_index_row(rd_next, list(range(1, max_col + 1))):
            break
        # Check if previous header row has horizontal merges or vertical merges extending into next_r
        prev_has_multimerge = any(
            (r_prev, c) in merged_lookup and (
                merged_lookup[(r_prev, c)][1] >= next_r  # vertical merge spans next_r
                or merged_lookup[(r_prev, c)][3] > merged_lookup[(r_prev, c)][2]  # horizontal group merge
            )
            for r_prev in range(header_start, header_end + 1)
            for c in range(1, max_col + 1)
        )
        # Or next_r contains mostly short text subheaders (not numeric data rows)
        vals_next = list(rd_next.values())
        non_num_ratio = sum(1 for v in vals_next if isinstance(v, str) and not v.strip().replace(".", "").isdigit()) / max(len(vals_next), 1)
        first_val_next = clean_text(rd_next.get(1) or rd_next.get(2) or "")
        looks_like_data_start = isinstance(rd_next.get(1), (int, float)) or re.match(r"^(kohima|dimapur|mokukchung|mokokchung|tuensang|wokha|phek|mon|peren|zunheboto|kiphire|longleng|noklak|shamator|niuland|chumoukedima|tseminyu|meluri|nagaland|total|1\.?\s)", first_val_next, re.I)
        if prev_has_multimerge and non_num_ratio >= 0.7 and not looks_like_data_start:
            header_end = next_r
        else:
            break

    # Detect column index row (1, 2, 3...) right after header_end
    col_index_row = None
    data_start_row = header_end + 1
    for probe_r in range(header_end + 1, min(header_end + 3, max_row + 1)):
        rd_p = row_dict(probe_r, raw_cells)
        if rd_p and is_column_index_row(rd_p, list(range(1, max_col + 1))):
            col_index_row = probe_r
            data_start_row = probe_r + 1
            break

    # Determine active table columns (excluding trailing stray formula columns like Col 18 =PROPER(B4))
    table_cols: list[int] = []
    stray_table_cols: list[int] = []
    for c in range(1, max_col + 1):
        has_header = any(
            (r, c) in raw_cells or ((r, c) in merged_lookup and not is_empty(merged_lookup[(r, c)][4]))
            for r in range(header_start, header_end + 1)
        )
        col_data_vals = [raw_cells.get((r, c)) for r in range(data_start_row, max_row + 1) if (r, c) in raw_cells]
        if has_header:
            table_cols.append(c)
        elif col_data_vals:
            # Column with no header: check if it's an embedded data column (between other columns) or trailing stray
            if c < max_col and any(
                any((r, cc) in raw_cells for r in range(header_start, header_end + 1))
                for cc in range(c + 1, max_col + 1)
            ):
                table_cols.append(c)
            elif len(col_data_vals) >= 3 and not all(isinstance(v, str) and "=PROPER" in v.upper() for v in col_data_vals):
                table_cols.append(c)
            else:
                stray_table_cols.append(c)

    if not table_cols:
        table_cols = [c for c in range(1, max_col + 1)]

    # Build column headers (preserving exact hierarchical + leaf names)
    columns_meta: list[dict[str, Any]] = []
    for c in table_cols:
        header_parts: list[str] = []
        for r in range(header_start, header_end + 1):
            v = raw_cells.get((r, c))
            if is_empty(v) and (r, c) in merged_lookup:
                v = merged_lookup[(r, c)][4]
            txt = clean_text(v)
            if txt and (not header_parts or header_parts[-1] != txt):
                header_parts.append(txt)
        leaf_header = header_parts[-1] if header_parts else ""
        full_header = " - ".join(header_parts) if header_parts else f"(Unnamed Column {get_column_letter(c)})"
        columns_meta.append({
            "col_index": c,
            "col_letter": get_column_letter(c),
            "leaf_header": leaf_header,
            "header_hierarchy": header_parts,
            "full_header": full_header,
            "has_header": bool(header_parts),
        })

    # Inspect data rows vs notes/footers/section headers
    data_rows: list[dict[str, Any]] = []
    notes_and_instructions: list[str] = [t for _, t in title_rows]
    section_dividers: list[dict[str, Any]] = []
    total_rows_detected: list[int] = []

    for r in range(data_start_row, max_row + 1):
        rd_raw = {c: raw_cells[(r, c)] for c in table_cols if (r, c) in raw_cells}
        if not rd_raw:
            continue
        rd_val = {c: val_cells.get((r, c), raw_cells.get((r, c))) for c in table_cols if (r, c) in raw_cells or (r, c) in val_cells}

        # Check note / source row
        if is_note_or_source_row(rd_raw):
            note_txt = " | ".join(clean_text(v) for v in rd_raw.values() if not is_empty(v))
            notes_and_instructions.append(f"Row {r}: {note_txt}")
            continue

        # Check full-width section divider inside body
        if len(rd_raw) == 1:
            only_c, only_v = next(iter(rd_raw.items()))
            if (r, only_c) in merged_lookup and (merged_lookup[(r, only_c)][3] - merged_lookup[(r, only_c)][2] + 1) >= 2:
                section_dividers.append({"row": r, "title": clean_text(only_v)})
                continue
            if only_c <= 2 and re.match(r"^[A-Z]\.\s+", clean_text(only_v)):
                section_dividers.append({"row": r, "title": clean_text(only_v)})
                continue

        # Track total/summary row
        first_two = " ".join(clean_text(rd_val.get(c, "")) for c in table_cols[:2]).lower()
        if re.search(r"\b(grand\s+total|total|nagaland\s+total)\b", first_two) and not re.search(r"total\s+no\.", first_two):
            total_rows_detected.append(r)

        data_rows.append({"row_number": r, "raw": rd_raw, "values": rd_val})

    # Per-column analysis: data types, formulas, blanks, units, validations
    dvs = []
    for dv in ws_formula.data_validations.dataValidation:
        dvs.append({
            "type": str(dv.type),
            "operator": str(dv.operator) if dv.operator else None,
            "formula1": str(dv.formula1) if dv.formula1 is not None else None,
            "formula2": str(dv.formula2) if dv.formula2 is not None else None,
            "sqref": str(dv.sqref),
            "allow_blank": bool(dv.allow_blank),
        })

    dropdown_values_by_col: dict[str, list[str]] = {}
    for dv in dvs:
        if dv["type"] == "list" and dv["formula1"]:
            f1 = dv["formula1"].strip()
            opts: list[str] = []
            if f1.startswith('"') and f1.endswith('"'):
                opts = [o.strip() for o in f1.strip('"').split(",") if o.strip()]
            dropdown_values_by_col[dv["sqref"]] = opts

    title_unit_hint = extract_units_from_text(" ".join(t for _, t in title_rows))

    formula_columns: list[str] = []
    blank_columns: list[str] = []
    enriched_columns: list[dict[str, Any]] = []

    for col in columns_meta:
        c = col["col_index"]
        col_raw_vals = [dr["raw"].get(c) for dr in data_rows if c in dr["raw"]]
        col_eval_vals = [dr["values"].get(c) for dr in data_rows if c in dr["values"]]
        col_fmts = [formats.get((dr["row_number"], c), "") for dr in data_rows if c in dr["raw"]]

        formula_samples = [str(v) for v in col_raw_vals if isinstance(v, str) and v.startswith("=")]
        is_formula = len(formula_samples) > 0 and len(formula_samples) >= max(1, int(len(col_raw_vals) * 0.5))
        if is_formula:
            formula_columns.append(col["full_header"])

        non_empty_eval = [v for v in col_eval_vals if not is_empty(v)]
        is_blank_col = len(non_empty_eval) == 0 and len(col_raw_vals) == 0
        if is_blank_col:
            blank_columns.append(col["full_header"])

        dtype, control_type = infer_column_type(col_eval_vals, col_fmts, is_formula, col["full_header"])

        # Check if a data validation applies to this column letter
        col_dropdowns: list[str] = []
        for dv in dvs:
            if dv["type"] == "list" and re.search(rf"\b{col['col_letter']}\d+", dv["sqref"]):
                col_dropdowns = dropdown_values_by_col.get(dv["sqref"], [])
                if col_dropdowns:
                    control_type = "select"

        col_unit = extract_units_from_text(col["full_header"]) or (
            title_unit_hint if dtype in {"integer", "decimal", "calculated"} else None
        )

        # Numeric range observed (informational only; NOT auto-enforced unless supported)
        numeric_vals = []
        for v in non_empty_eval:
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                numeric_vals.append(float(v))

        sample_vals = [json_safe(v) for v in non_empty_eval[:3]]

        enriched_columns.append({
            **col,
            "data_type": dtype,
            "control_type": control_type,
            "unit": col_unit,
            "is_formula_column": is_formula,
            "sample_formula": formula_samples[0] if formula_samples else None,
            "is_blank_column": is_blank_col,
            "non_empty_count": len(non_empty_eval),
            "dropdown_options": col_dropdowns,
            "observed_min": min(numeric_vals) if numeric_vals else None,
            "observed_max": max(numeric_vals) if numeric_vals else None,
            "sample_values": sample_vals,
        })

    # Sample records (first 3 data rows mapped by column header)
    sample_records: list[dict[str, Any]] = []
    for dr in data_rows[:3]:
        rec = {"_excel_row": dr["row_number"]}
        for col in enriched_columns:
            c = col["col_index"]
            rec[col["full_header"]] = json_safe(dr["values"].get(c))
        sample_records.append(rec)

    # Categorize merges
    body_merges = [
        str(mr) for mr in ws_formula.merged_cells.ranges
        if mr.min_row >= data_start_row and mr.min_col <= max_col
    ]
    header_merges = [
        str(mr) for mr in ws_formula.merged_cells.ranges
        if header_start <= mr.min_row <= header_end and mr.min_col <= max_col
    ]

    stacked_tables = [
        {"row": r, "title": clean_text(val)}
        for (r, c), val in sorted(raw_cells.items())
        if c <= 3 and isinstance(val, str) and re.search(r"\btable\s*no\.?\s*\d", val, re.I)
    ]

    sheet_issues: list[str] = []
    if len(stacked_tables) > 1:
        sheet_issues.append(
            f"Multiple stacked tables detected on single worksheet ({len(stacked_tables)} tables: "
            + "; ".join(f"R{t['row']}: {t['title'][:45]}" for t in stacked_tables)
            + "). Admin confirmation required to split into separate form sections/subforms."
        )
    if header_end > header_start:
        sheet_issues.append(f"Multi-row merged header detected (rows {header_start}-{header_end}).")
    if body_merges:
        sheet_issues.append(f"Contains {len(body_merges)} merged cell range(s) inside data rows (hierarchical/grouped rows).")
    if blank_columns:
        sheet_issues.append(f"Blank data column(s): {', '.join(blank_columns)}.")
    if any(not c["has_header"] for c in enriched_columns):
        unnamed = [c["col_letter"] for c in enriched_columns if not c["has_header"]]
        sheet_issues.append(f"Column(s) missing header cell in header row: {', '.join(unnamed)}.")
    if stray_table_cols or stray_far_cols:
        sheet_issues.append(f"Stray/scratch cell(s) outside main table at column(s): {stray_table_cols + stray_far_cols}.")
    if section_dividers:
        sheet_issues.append(f"Contains {len(section_dividers)} inline section divider row(s) inside table.")

    return {
        "worksheet_name": ws_formula.title,
        "is_empty": False,
        "title_rows": [{"row": r, "text": t} for r, t in title_rows],
        "stacked_tables": stacked_tables,
        "header_start_row": header_start,
        "header_end_row": header_end,
        "column_index_row": col_index_row,
        "data_start_row": data_start_row,
        "data_row_count": len(data_rows),
        "total_rows_detected": total_rows_detected,
        "column_count": len(enriched_columns),
        "columns": enriched_columns,
        "merged_cells_count": len(merges_raw),
        "header_merges": header_merges,
        "body_merges_count": len(body_merges),
        "body_merges_sample": body_merges[:10],
        "existing_data_validations": dvs,
        "formula_columns": formula_columns,
        "blank_columns": blank_columns,
        "section_dividers": section_dividers,
        "notes_and_instructions": notes_and_instructions,
        "cell_comments": comments,
        "sample_records": sample_records,
        "issues": sheet_issues,
    }


def inspect_xls_sheet(book: xlrd.book.Book, sh: xlrd.sheet.Sheet) -> dict[str, Any]:
    raw_cells: dict[tuple[int, int], Any] = {}
    for r in range(sh.nrows):
        for c in range(sh.ncols):
            ctype = sh.cell_type(r, c)
            val = sh.cell_value(r, c)
            if ctype == xlrd.XL_CELL_DATE:
                val = xlrd.xldate_as_datetime(val, book.datemode)
            if not is_empty(val):
                raw_cells[(r + 1, c + 1)] = val

    if not raw_cells:
        return {
            "worksheet_name": sh.name,
            "is_empty": True,
            "data_row_count": 0,
            "column_count": 0,
            "columns": [],
            "formula_columns": [],
            "blank_columns": [],
            "merged_cells_count": 0,
            "existing_data_validations": [],
            "notes_and_instructions": [],
            "sample_records": [],
            "issues": ["Worksheet is completely empty."],
        }

    max_col = max(c for _, c in raw_cells)
    max_row = max(r for r, _ in raw_cells)
    merged_lookup: dict[tuple[int, int], tuple[int, int, int, int, Any]] = {}
    merges_raw: list[str] = []
    for (rlo, rhi, clo, chi) in sh.merged_cells:
        min_r, max_r, min_c, max_c = rlo + 1, rhi, clo + 1, chi
        merges_raw.append(f"{get_column_letter(min_c)}{min_r}:{get_column_letter(max_c)}{max_r}")
        tl_val = raw_cells.get((min_r, min_c))
        for rr in range(min_r, max_r + 1):
            for cc in range(min_c, max_c + 1):
                merged_lookup[(rr, cc)] = (min_r, max_r, min_c, max_c, tl_val)

    all_rows = sorted({r for r, _ in raw_cells})
    title_rows: list[tuple[int, str]] = []
    header_start = all_rows[0]
    for r in all_rows[:10]:
        rd = {c: raw_cells[(r, c)] for c in range(1, max_col + 1) if (r, c) in raw_cells}
        cols = sorted(rd.keys())
        first_txt = clean_text(rd[cols[0]])
        if len(cols) <= 2 and (
            re.match(r"^(table|as on|gross|net|nagaland)", first_txt, re.I)
            or (r, cols[0]) in merged_lookup
        ):
            title_rows.append((r, " | ".join(clean_text(rd[c]) for c in cols)))
            continue
        header_start = r
        break

    header_end = header_start
    data_start_row = header_end + 1
    columns_meta: list[dict[str, Any]] = []
    for c in range(1, max_col + 1):
        txt = clean_text(raw_cells.get((header_start, c)))
        if not txt and (header_start, c) in merged_lookup:
            txt = clean_text(merged_lookup[(header_start, c)][4])
        if txt or any((r, c) in raw_cells for r in range(data_start_row, max_row + 1)):
            columns_meta.append({
                "col_index": c,
                "col_letter": get_column_letter(c),
                "leaf_header": txt,
                "header_hierarchy": [txt] if txt else [],
                "full_header": txt if txt else f"(Unnamed Column {get_column_letter(c)})",
                "has_header": bool(txt),
            })

    data_rows: list[dict[str, Any]] = []
    notes = [t for _, t in title_rows]
    for r in range(data_start_row, max_row + 1):
        rd = {col["col_index"]: raw_cells[(r, col["col_index"])] for col in columns_meta if (r, col["col_index"]) in raw_cells}
        if not rd:
            continue
        if is_note_or_source_row(rd):
            notes.append(f"Row {r}: " + " | ".join(clean_text(v) for v in rd.values()))
            continue
        data_rows.append({"row_number": r, "raw": rd, "values": rd})

    title_unit_hint = extract_units_from_text(" ".join(t for _, t in title_rows))
    enriched_columns: list[dict[str, Any]] = []
    blank_columns: list[str] = []
    for col in columns_meta:
        c = col["col_index"]
        vals = [dr["values"].get(c) for dr in data_rows if c in dr["values"]]
        non_empty = [v for v in vals if not is_empty(v)]
        if not non_empty:
            blank_columns.append(col["full_header"])
        dtype, control_type = infer_column_type(non_empty, [""] * len(non_empty), False, col["full_header"])
        numeric_vals = [float(v) for v in non_empty if isinstance(v, (int, float)) and not isinstance(v, bool)]
        enriched_columns.append({
            **col,
            "data_type": dtype,
            "control_type": control_type,
            "unit": extract_units_from_text(col["full_header"]) or (title_unit_hint if dtype in {"integer", "decimal"} else None),
            "is_formula_column": False,
            "sample_formula": None,
            "is_blank_column": len(non_empty) == 0,
            "non_empty_count": len(non_empty),
            "dropdown_options": [],
            "observed_min": min(numeric_vals) if numeric_vals else None,
            "observed_max": max(numeric_vals) if numeric_vals else None,
            "sample_values": [json_safe(v) for v in non_empty[:3]],
        })

    sample_records = []
    for dr in data_rows[:3]:
        rec = {"_excel_row": dr["row_number"]}
        for col in enriched_columns:
            rec[col["full_header"]] = json_safe(dr["values"].get(col["col_index"]))
        sample_records.append(rec)

    return {
        "worksheet_name": sh.name,
        "is_empty": False,
        "title_rows": [{"row": r, "text": t} for r, t in title_rows],
        "header_start_row": header_start,
        "header_end_row": header_end,
        "column_index_row": None,
        "data_start_row": data_start_row,
        "data_row_count": len(data_rows),
        "total_rows_detected": [],
        "column_count": len(enriched_columns),
        "columns": enriched_columns,
        "merged_cells_count": len(merges_raw),
        "header_merges": [],
        "body_merges_count": len(merges_raw),
        "body_merges_sample": merges_raw[:10],
        "existing_data_validations": [],
        "formula_columns": [],
        "blank_columns": blank_columns,
        "section_dividers": [],
        "notes_and_instructions": notes,
        "cell_comments": [],
        "sample_records": sample_records,
        "issues": ["Legacy .xls binary format (recommend preserving source and supporting xlrd ingestion)."],
    }


def build_proposed_form_config(wb_entry: dict[str, Any]) -> dict[str, Any]:
    """Phase 3: Propose form configuration per workbook & worksheet."""
    sheets = wb_entry["worksheets"]
    non_empty_sheets = [s for s in sheets if not s.get("is_empty")]

    # Determine worksheet role in form
    if not wb_entry["is_departmental_template"]:
        ws_strategy = "reference_only_not_a_form"
    elif len(non_empty_sheets) == 1:
        ws_strategy = "single_form"
    else:
        ws_strategy = "multi_worksheet_sections_or_subforms"

    proposed_worksheets = []
    for idx, s in enumerate(non_empty_sheets, 1):
        fields = []
        proposed_rules = []
        for f_idx, col in enumerate(s["columns"], 1):
            col_l = col["full_header"].lower()
            is_sl_no = col_l in {"sl.no.", "sl.no", "sl. no.", "sl. no", "s.no", "sl no", "sl no."}
            is_district = "district" in col_l
            required_hint = is_district or f_idx <= 2 and not is_sl_no

            field_rules = []
            if required_hint:
                field_rules.append({"rule_type": "required", "source": "proposed_primary_identifier", "enforced_by_default": False})
            if col["data_type"] in {"integer", "decimal"} and col["observed_min"] is not None and col["observed_min"] >= 0:
                field_rules.append({"rule_type": "min_value", "value": 0, "source": "observed_non_negative_data", "enforced_by_default": False})
            if col["data_type"] == "percentage":
                field_rules.append({"rule_type": "range", "min": 0, "max": 100, "source": "percentage_column_hint", "enforced_by_default": False})
            if col["dropdown_options"]:
                field_rules.append({"rule_type": "allowed_values", "options": col["dropdown_options"], "source": "excel_data_validation", "enforced_by_default": True})
            if col["is_formula_column"]:
                field_rules.append({"rule_type": "calculated_readonly", "formula": col["sample_formula"], "source": "excel_formula", "enforced_by_default": True})

            fields.append({
                "field_order": f_idx,
                "source_column_letter": col["col_letter"],
                "source_column_name": col["leaf_header"] or col["full_header"],
                "display_label": col["full_header"],
                "data_type": col["data_type"],
                "control_type": col["control_type"],
                "unit": col["unit"],
                "is_readonly": col["is_formula_column"],
                "formula_expression": col["sample_formula"],
                "dropdown_options": col["dropdown_options"],
                "proposed_validation_rules": field_rules,
            })
            proposed_rules.extend([{**r, "field": col["full_header"]} for r in field_rules])

        proposed_worksheets.append({
            "worksheet_order": idx,
            "worksheet_name": s["worksheet_name"],
            "proposed_role": "subform_tab" if len(non_empty_sheets) > 1 else "primary_form",
            "title": s["title_rows"][0]["text"] if s["title_rows"] else s["worksheet_name"],
            "field_count": len(fields),
            "existing_row_count": s["data_row_count"],
            "fields": fields,
            "proposed_rules_count": len(proposed_rules),
            "needs_admin_review": bool(s["issues"]),
            "review_reasons": s["issues"],
        })

    return {
        "filename": wb_entry["filename"],
        "department_code": wb_entry["department_code"],
        "department_name": wb_entry["department_name"],
        "chapter_ref": wb_entry["chapter_ref"],
        "is_departmental_template": wb_entry["is_departmental_template"],
        "mapping_confidence": wb_entry["mapping_confidence"],
        "worksheet_strategy": ws_strategy,
        "worksheet_count": len(proposed_worksheets),
        "total_fields": sum(w["field_count"] for w in proposed_worksheets),
        "worksheets": proposed_worksheets,
    }


def render_html_report(inventory: list[dict[str, Any]], issues: list[dict[str, Any]]) -> str:
    total_files = len(inventory)
    dept_files = sum(1 for x in inventory if x["is_departmental_template"])
    total_sheets = sum(x["worksheet_count"] for x in inventory)
    total_cols = sum(sum(s["column_count"] for s in x["worksheets"]) for x in inventory)
    total_rows = sum(sum(s["data_row_count"] for s in x["worksheets"]) for x in inventory)

    rows_html = []
    for item in inventory:
        badge_color = "#166534" if item["mapping_confidence"] == "HIGH" else ("#92400e" if item["mapping_confidence"] == "MEDIUM" else "#991b1b")
        ws_list = "<br>".join(
            f"<code>{html.escape(s['worksheet_name'])}</code> ({s['column_count']} cols, {s['data_row_count']} rows"
            + (f", {len(s['formula_columns'])} formula cols" if s.get("formula_columns") else "")
            + ")"
            for s in item["worksheets"]
        )
        all_issues = item.get("workbook_issues", []) + [
            f"[{s['worksheet_name']}] {iss}"
            for s in item["worksheets"]
            for iss in s.get("issues", [])
        ]
        issues_html = "<br>".join(html.escape(i) for i in all_issues[:6])
        if len(all_issues) > 6:
            issues_html += f"<br><em>+{len(all_issues) - 6} more</em>"
        rows_html.append(f"""
        <tr>
          <td><strong>{html.escape(item['chapter_ref'])}</strong></td>
          <td><code>{html.escape(item['filename'])}</code></td>
          <td>{html.escape(item['department_name'])}<br><small style="color:#4b5563">{html.escape(item['department_code'])}</small></td>
          <td><span style="background:{badge_color};color:#fff;padding:2px 8px;border-radius:4px;font-size:12px">{html.escape(item['mapping_confidence'])}</span></td>
          <td>{item['worksheet_count']}</td>
          <td>{ws_list}</td>
          <td style="font-size:12px">{issues_html or '<span style="color:#166534">Clean</span>'}</td>
        </tr>""")

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Nagaland Handbook 2026 - Excel Template Analysis</title>
  <style>
    body {{ font-family: 'Segoe UI', Arial, sans-serif; margin: 24px; background: #f8faf9; color: #1f2937; }}
    h1 {{ color: #14532d; margin-bottom: 4px; }}
    .meta {{ color: #4b5563; margin-bottom: 20px; }}
    .cards {{ display: grid; grid-template-columns: repeat(5, minmax(140px, 1fr)); gap: 12px; margin-bottom: 24px; }}
    .card {{ background: #fff; border: 1px solid #d1fae5; border-left: 4px solid #166534; padding: 12px 16px; border-radius: 6px; }}
    .card .num {{ font-size: 24px; font-weight: 700; color: #14532d; }}
    .card .lbl {{ font-size: 12px; color: #4b5563; text-transform: uppercase; }}
    table {{ width: 100%; border-collapse: collapse; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,0.08); }}
    th {{ background: #14532d; color: #fff; text-align: left; padding: 10px 12px; font-size: 13px; }}
    td {{ border-bottom: 1px solid #e5e7eb; padding: 10px 12px; vertical-align: top; font-size: 13px; }}
    tr:hover {{ background: #f0fdf4; }}
    code {{ background: #f3f4f6; padding: 1px 4px; border-radius: 3px; font-size: 12px; }}
  </style>
</head>
<body>
  <h1>Nagaland Statistical Handbook 2026 — Excel Template Discovery Report</h1>
  <p class="meta">Generated on {dt.datetime.now().strftime('%Y-%m-%d %H:%M:%S')} | Read-only inspection of <code>source_files/departments/</code></p>
  <div class="cards">
    <div class="card"><div class="num">{total_files}</div><div class="lbl">Source Excel Files</div></div>
    <div class="card"><div class="num">{dept_files}</div><div class="lbl">Departmental Templates</div></div>
    <div class="card"><div class="num">{total_sheets}</div><div class="lbl">Total Worksheets</div></div>
    <div class="card"><div class="num">{total_cols}</div><div class="lbl">Detected Columns</div></div>
    <div class="card"><div class="num">{total_rows}</div><div class="lbl">Sample/Existing Rows</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Chapter</th>
        <th>Workbook Filename</th>
        <th>Mapped Department</th>
        <th>Confidence</th>
        <th>Sheets</th>
        <th>Worksheets Summary</th>
        <th>Issues / Admin Review Flags</th>
      </tr>
    </thead>
    <tbody>
      {''.join(rows_html)}
    </tbody>
  </table>
</body>
</html>
"""


def main() -> None:
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    files = sorted(
        f for f in os.listdir(SOURCE_DEPTS_DIR)
        if f.lower().endswith((".xlsx", ".xls")) and not f.startswith("~$")
    )

    inventory: list[dict[str, Any]] = []
    column_dictionary: list[dict[str, Any]] = []
    issues_report: list[dict[str, Any]] = []
    proposed_configs: list[dict[str, Any]] = []

    for fn in files:
        fpath = SOURCE_DEPTS_DIR / fn
        mapping = map_workbook_to_department(fn)
        wb_issues: list[str] = []
        if mapping.get("review_note"):
            wb_issues.append(mapping["review_note"])

        worksheets_info: list[dict[str, Any]] = []
        if fn.lower().endswith(".xls"):
            book = xlrd.open_workbook(str(fpath), formatting_info=True)
            for sname in book.sheet_names():
                sh = book.sheet_by_name(sname)
                worksheets_info.append(inspect_xls_sheet(book, sh))
        else:
            wb_f = openpyxl.load_workbook(str(fpath), data_only=False)
            wb_v = openpyxl.load_workbook(str(fpath), data_only=True)
            for sname in wb_f.sheetnames:
                worksheets_info.append(inspect_xlsx_sheet(wb_f[sname], wb_v[sname]))
            wb_f.close()
            wb_v.close()

        entry = {
            "filename": fn,
            "file_extension": fpath.suffix.lower(),
            "file_size_bytes": fpath.stat().st_size,
            "department_code": mapping["department_code"],
            "department_name": mapping["department_name"],
            "chapter_ref": mapping["chapter_ref"],
            "is_departmental_template": mapping["is_departmental_template"],
            "mapping_confidence": mapping["mapping_confidence"],
            "worksheet_count": len(worksheets_info),
            "worksheet_names": [w["worksheet_name"] for w in worksheets_info],
            "total_columns": sum(w["column_count"] for w in worksheets_info),
            "total_data_rows": sum(w["data_row_count"] for w in worksheets_info),
            "workbook_issues": wb_issues,
            "worksheets": worksheets_info,
        }
        inventory.append(entry)
        proposed_configs.append(build_proposed_form_config(entry))

        for ws in worksheets_info:
            for col in ws["columns"]:
                column_dictionary.append({
                    "filename": fn,
                    "department_code": mapping["department_code"],
                    "department_name": mapping["department_name"],
                    "worksheet_name": ws["worksheet_name"],
                    "col_index": col["col_index"],
                    "col_letter": col["col_letter"],
                    "leaf_header": col["leaf_header"],
                    "full_header": col["full_header"],
                    "data_type": col["data_type"],
                    "control_type": col["control_type"],
                    "unit": col["unit"],
                    "is_formula_column": col["is_formula_column"],
                    "sample_formula": col["sample_formula"],
                    "is_blank_column": col["is_blank_column"],
                    "dropdown_options": col["dropdown_options"],
                    "sample_values": col["sample_values"],
                })

            if wb_issues or ws.get("issues"):
                issues_report.append({
                    "filename": fn,
                    "department_code": mapping["department_code"],
                    "department_name": mapping["department_name"],
                    "mapping_confidence": mapping["mapping_confidence"],
                    "worksheet_name": ws["worksheet_name"],
                    "workbook_issues": wb_issues,
                    "worksheet_issues": ws.get("issues", []),
                })

    # Write department_inventory.json
    (REPORTS_DIR / "department_inventory.json").write_text(
        json.dumps(inventory, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    # Write department_inventory.csv
    with (REPORTS_DIR / "department_inventory.csv").open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        writer.writerow([
            "chapter_ref", "filename", "department_code", "department_name",
            "is_departmental_template", "mapping_confidence", "worksheet_count",
            "worksheet_names", "total_columns", "total_data_rows",
            "formula_column_count", "has_merged_cells", "has_data_validations", "issues_summary"
        ])
        for item in inventory:
            formula_cnt = sum(len(s.get("formula_columns", [])) for s in item["worksheets"])
            has_merges = any(s.get("merged_cells_count", 0) > 0 for s in item["worksheets"])
            has_dvs = any(len(s.get("existing_data_validations", [])) > 0 for s in item["worksheets"])
            iss = item["workbook_issues"] + [
                f"{s['worksheet_name']}: {i}" for s in item["worksheets"] for i in s.get("issues", [])
            ]
            writer.writerow([
                item["chapter_ref"],
                item["filename"],
                item["department_code"],
                item["department_name"],
                item["is_departmental_template"],
                item["mapping_confidence"],
                item["worksheet_count"],
                " | ".join(item["worksheet_names"]),
                item["total_columns"],
                item["total_data_rows"],
                formula_cnt,
                has_merges,
                has_dvs,
                " ; ".join(iss),
            ])

    # Write excel_column_dictionary.json
    (REPORTS_DIR / "excel_column_dictionary.json").write_text(
        json.dumps(column_dictionary, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    # Write template_issues.json
    (REPORTS_DIR / "template_issues.json").write_text(
        json.dumps(issues_report, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    # Write template_analysis.html
    (REPORTS_DIR / "template_analysis.html").write_text(
        render_html_report(inventory, issues_report), encoding="utf-8"
    )

    # Write proposed_form_configs.json (Phase 3)
    (REPORTS_DIR / "proposed_form_configs.json").write_text(
        json.dumps(proposed_configs, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    print(f"Inspected {len(inventory)} workbooks, {sum(x['worksheet_count'] for x in inventory)} worksheets, {len(column_dictionary)} columns.")
    print(f"Flagged {len(issues_report)} worksheet/workbook issue entries.")


if __name__ == "__main__":
    main()
