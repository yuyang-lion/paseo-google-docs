#!/usr/bin/env python3
"""Convert docs/*.md (PRD, TECH_SPEC, USER_MANUAL) to Word. Requires python-docx."""
import re
import sys
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "word"
FILES = {
    "PRD.md": "Paseo-Google-Docs-PRD-v0.2.0.docx",
    "TECH_SPEC.md": "Paseo-Google-Docs-TechSpec-v0.2.0.docx",
    "USER_MANUAL.md": "Paseo-Google-Docs-UserManual-v0.2.0.docx",
    "TEST_PLAN.md": "Paseo-Google-Docs-TestPlan-v0.2.0.docx",
}
INLINE = re.compile(r"(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))")


def set_font(run, mono=False):
    name = "Menlo" if mono else "Calibri"
    run.font.name = name
    run._element.rPr.rFonts.set(qn("w:eastAsia"), "Menlo" if mono else "PingFang SC")
    if mono:
        run.font.size = Pt(9)
        run.font.color.rgb = RGBColor(0xB3, 0x1D, 0x28)


def add_inline(par, text):
    for part in INLINE.split(text):
        if not part:
            continue
        if part.startswith("**") and part.endswith("**"):
            r = par.add_run(part[2:-2])
            r.bold = True
            set_font(r)
        elif part.startswith("`") and part.endswith("`"):
            set_font(par.add_run(part[1:-1]), mono=True)
        elif part.startswith("["):
            m = re.match(r"\[([^\]]+)\]\(([^)]+)\)", part)
            r = par.add_run(f"{m.group(1)} ({m.group(2)})" if m.group(2).startswith("http") else m.group(1))
            set_font(r)
        else:
            set_font(par.add_run(part))


def shade(cell, color):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), color)
    tcPr.append(shd)


def add_table(doc, rows):
    header = rows[0]
    body = [r for r in rows[2:]]
    t = doc.add_table(rows=1, cols=len(header))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(header):
        c = t.rows[0].cells[i]
        c.text = ""
        add_inline(c.paragraphs[0], h)
        for r in c.paragraphs[0].runs:
            r.bold = True
        shade(c, "DCE6F7")
    for row in body:
        cells = t.add_row().cells
        for i in range(len(header)):
            cells[i].text = ""
            add_inline(cells[i].paragraphs[0], row[i] if i < len(row) else "")
    for row in t.rows:
        for c in row.cells:
            for p in c.paragraphs:
                for r in p.runs:
                    r.font.size = Pt(9.5)
    doc.add_paragraph()


def split_row(line):
    return [c.strip().replace("\\|", "|") for c in line.strip().strip("|").split(" | ")] if " | " in line else [
        c.strip() for c in line.strip().strip("|").split("|")
    ]


def convert(src: Path, dst: Path):
    doc = Document()
    st = doc.styles["Normal"]
    st.font.name = "Calibri"
    st.element.rPr.rFonts.set(qn("w:eastAsia"), "PingFang SC")
    st.font.size = Pt(10.5)
    for lvl in range(1, 5):
        hs = doc.styles[f"Heading {lvl}"]
        hs.font.name = "Calibri"
        hs.element.rPr.rFonts.set(qn("w:eastAsia"), "PingFang SC")
        hs.font.color.rgb = RGBColor(0x1A, 0x47, 0x8A)

    lines = src.read_text(encoding="utf-8").splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]
        if line.startswith("```"):
            lang = line[3:].strip()
            j = i + 1
            buf = []
            while j < len(lines) and not lines[j].startswith("```"):
                buf.append(lines[j])
                j += 1
            i = j + 1
            if lang == "mermaid":
                p = doc.add_paragraph()
                r = p.add_run("（流程 / 架构图见 Markdown 或 Google 文档中的步骤表与文字说明；Mermaid 图在 Word 中不渲染。）")
                r.italic = True
                set_font(r)
                continue
            p = doc.add_paragraph()
            r = p.add_run("\n".join(buf))
            set_font(r, mono=True)
            r.font.color.rgb = RGBColor(0x20, 0x20, 0x20)
            continue
        if line.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                rows.append(split_row(lines[i]))
                i += 1
            if len(rows) >= 2:
                add_table(doc, rows)
            continue
        m = re.match(r"^(#{1,4})\s+(.*)", line)
        if m:
            lvl = len(m.group(1))
            h = doc.add_heading(level=0 if lvl == 1 else lvl - 0)
            h.text = ""
            add_inline(h, m.group(2))
            i += 1
            continue
        if line.strip() == "---":
            i += 1
            continue
        m = re.match(r"^(\s*)([-*])\s+(.*)", line)
        if m:
            p = doc.add_paragraph(style="List Bullet" if len(m.group(1)) < 2 else "List Bullet 2")
            add_inline(p, m.group(3))
            i += 1
            continue
        m = re.match(r"^(\s*)\d+\.\s+(.*)", line)
        if m:
            p = doc.add_paragraph(style="List Number" if len(m.group(1)) < 2 else "List Number 2")
            add_inline(p, m.group(2))
            i += 1
            continue
        if line.startswith(">"):
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Pt(14)
            add_inline(p, line.lstrip("> ").strip())
            for r in p.runs:
                r.italic = True
            i += 1
            continue
        if line.strip():
            add_inline(doc.add_paragraph(), line.strip())
        i += 1
    dst.parent.mkdir(exist_ok=True)
    doc.save(dst)
    print("wrote", dst)


if __name__ == "__main__":
    for s, d in FILES.items():
        convert(ROOT / s, OUT / d)
    sys.exit(0)
