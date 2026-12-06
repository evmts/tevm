#!/usr/bin/env python3
"""
Source-level audit of the Lean specifications under specs/lean/.

Fails when any `.lean` file contains `sorry`, `admit`, `native_decide`, a user `axiom`,
`unsafe`, or `implemented_by` outside a comment, when a package's `lean-toolchain`
differs from the others, or when a specification is missing from `specs/lean/audit`.
Prints the module and theorem counts the README quotes.

The build-time half of the audit is `lake build` in specs/lean/audit, which checks the
axioms every theorem depends on.

Usage: python3 scripts/verify/check-lean-specs.py [--json FILE]
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent.parent
LEAN = REPO / "specs" / "lean"
FORBIDDEN = re.compile(r"\b(sorry|admit|native_decide|implemented_by|unsafe)\b|^\s*axiom\b", re.M)


def strip_comments(text: str) -> str:
    """Remove `/- ... -/` blocks (nested) and `--` line comments."""
    out = []
    depth = 0
    i = 0
    while i < len(text):
        if text.startswith("/-", i):
            depth += 1
            i += 2
        elif depth and text.startswith("-/", i):
            depth -= 1
            i += 2
        elif depth:
            if text[i] == "\n":
                out.append("\n")
            i += 1
        elif text.startswith("--", i):
            while i < len(text) and text[i] != "\n":
                i += 1
        else:
            out.append(text[i])
            i += 1
    return "".join(out)


def main() -> int:
    errors = []
    packages = sorted(p.parent for p in LEAN.glob("*/lakefile.toml"))
    toolchains = {p.name: (p / "lean-toolchain").read_text().strip() for p in packages}
    if len(set(toolchains.values())) != 1:
        errors.append(f"lean-toolchain pins differ: {toolchains}")
    audit = (LEAN / "audit" / "Audit.lean").read_text()
    modules = 0
    theorems = 0
    per_module = {}
    for package in packages:
        for path in sorted(package.glob("*.lean")):
            rel = path.relative_to(REPO)
            code = strip_comments(path.read_text())
            for match in FORBIDDEN.finditer(code):
                line = code.count("\n", 0, match.start()) + 1
                errors.append(f"{rel}:{line}: forbidden `{match.group(0).strip()}`")
            modules += 1
            count = len(re.findall(r"^(?:private |protected )?theorem\s", code, re.M))
            if count:
                per_module[str(rel)] = count
                theorems += count
                if package.name != "audit" and f"import {path.stem}" not in audit:
                    errors.append(f"{rel}: the specification is not imported by specs/lean/audit/Audit.lean")
    summary = {
        "packages": len(packages),
        "modules": modules,
        "theorems": theorems,
        "theorems_per_module": per_module,
        "toolchain": sorted(set(toolchains.values())),
        "errors": len(errors),
    }
    if "--json" in sys.argv:
        Path(sys.argv[sys.argv.index("--json") + 1]).write_text(json.dumps(summary, indent=2) + "\n")
    for error in errors:
        print(f"FAIL {error}", file=sys.stderr)
    print(
        f"lean specs: {len(packages)} packages, {modules} modules, {theorems} theorems, "
        f"toolchain {', '.join(summary['toolchain'])}, {len(errors)} error(s)"
    )
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
