#!/usr/bin/env python3
"""
Zero-drift linter for SAFETY.md.

SAFETY.md audits every boundary site in TEVM's shipped JavaScript: state-mutating RPC
dispatch, the native and WASM engine lifecycle, network and fork I/O, parsing of
untrusted text, and process, filesystem, and environment access. This script finds the
sites by scanning the production sources, then requires SAFETY.md to hold exactly one
row per site with the same occurrence count, a valid evidence tier, and evidence that
exists:

    [FV]    a Lean theorem (`path.lean::Name`) or an SMT proof (`verify/smt/proofs/*.smt2`)
    [FUZZ]  a fuzz or differential-fuzz harness
    [TEST]  a unit or integration test
    [ARG]   a written argument, for sites no executable evidence covers

It fails on a new unaudited site, a stale row, a changed count, a missing evidence
file, a missing theorem, or an evidence kind weaker than the row's tier claims.

Usage:
    python3 scripts/check-safety-audit.py             # lint (the CI spelling)
    python3 scripts/check-safety-audit.py --scaffold  # print rows for unaudited sites
    python3 scripts/check-safety-audit.py --json FILE # write a machine-readable summary

Dependencies: Python 3 standard library.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Dict, List, Set, Tuple

REPO = Path(__file__).resolve().parent.parent
SAFETY = REPO / "SAFETY.md"
SMT_PROOFS_DIR = REPO / "verify" / "smt" / "proofs"
SMT_RUNNER = REPO / "verify" / "smt" / "run_smt_suite.py"

# Shipped source roots. Tests, fixtures, generated contract artifacts, and type-only
# files are not boundary sites.
ROOTS = ("packages", "extensions", "tevm", "cli")
SOURCE_SUFFIXES = (".js", ".ts", ".tsx", ".mjs", ".cjs")
EXCLUDED_PARTS = {
    "node_modules",
    "dist",
    "types",
    "docs",
    "coverage",
    "fixtures",
    "test",
    "bench",
    "__fuzz__",
    "artifacts",
}
EXCLUDED_NAME = re.compile(r"\.(spec|test|bench|typecheck|d)\.[cm]?[jt]sx?$|\.sol\.ts$|\.config\.[cm]?[jt]s$")

# category -> pattern. Each match outside a comment is one occurrence.
CATEGORIES: Dict[str, re.Pattern[str]] = {
    # Requests that change node state or its configuration.
    "state-mutation": re.compile(
        r"""['"`](?:anvil_|evm_|hardhat_|tevm_|eth_send|debug_setHead)[A-Za-z0-9]*['"`]"""
    ),
    # The native addon and WASM module: loading, construction, release.
    "engine-lifecycle": re.compile(
        r"\bcreateRequire\b|\bnew NativeNode\b|\bWebAssembly\.|\bgetBuiltinModule\b|(?:\bawait|\breturn|=>|=)\s+import\(|\.free\(\)|\bbackend\??\.close\(\)|\bnode\.close\(\)"
    ),
    # Sockets, HTTP, and upstream fork transports.
    "network": re.compile(
        r"\bfetch\(|\bcreateServer\(|\.listen\(|\bnew WebSocketServer\b|\bnew WebSocket\b|\bhttp\(|\bcreateConnection\("
    ),
    # Text or bytes from a backend, a socket, or a file turned into values.
    "untrusted-parse": re.compile(r"\bJSON\.parse\(|\bnew TextDecoder\b|\bnew StringDecoder\b"),
    # Serialized requests handed to the engine backend: the one path to EVM state.
    "backend-dispatch": re.compile(r"\.rpc\(|\.rpcAsync\("),
    # Processes, files, and environment variables.
    "process-fs-env": re.compile(
        r"\bprocess\.env\b|\bchild_process\b|\bexecSync\(|\bexecFile(?:Sync)?\(|(?<!\.)\bexec\(|\bspawn(?:Sync)?\(|\breadFile(?:Sync)?\(|\bwriteFile(?:Sync)?\(|\bmkdir(?:Sync)?\(|\brm(?:dir)?(?:Sync)?\(|\bunlink(?:Sync)?\(|\bmkdtemp(?:Sync)?\("
    ),
    # Code built from data.
    "dynamic-code": re.compile(r"\beval\(|\bnew Function\("),
}

TIERS = ("[FV]", "[FUZZ]", "[TEST]", "[ARG]")
ROW = re.compile(r"^\| `([^`]+)` \| ([a-z-]+) \| (\d+) \| (\[[A-Z]+\]) \| (.*?) \| (.*?) \|$")
MIN_ARGUMENT = 60
INVENTORY_HEADING = "## Boundary inventory"

_smt_theorem_cache: Set[str] | None = None


def smt_theorem_names() -> Set[str]:
    global _smt_theorem_cache
    if _smt_theorem_cache is None:
        if SMT_RUNNER.is_file():
            _smt_theorem_cache = set(re.findall(r'name="([a-z0-9_]+)"', SMT_RUNNER.read_text()))
        else:
            _smt_theorem_cache = set()
    return _smt_theorem_cache


_REGEX_PREFIX_KEYWORDS = {
    "return",
    "throw",
    "case",
    "in",
    "of",
    "typeof",
    "void",
    "delete",
    "yield",
    "await",
    "else",
    "do",
    "new",
}


def strip_comments(text: str) -> str:
    """Blank out block comments and `//` comments (including inline) while preserving strings, regexes, and line structure."""
    out: List[str] = []
    i = 0
    n = len(text)
    in_quote = ""
    last_token = ""
    while i < n:
        ch = text[i]
        nxt = text[i + 1] if i + 1 < n else ""
        if in_quote:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                out.append(nxt)
                i += 2
                continue
            if ch == in_quote:
                in_quote = ""
                last_token = "str"
            i += 1
            continue
        if ch in ("'", '"', "`"):
            in_quote = ch
            out.append(ch)
            i += 1
            continue
        if ch == "/" and nxt == "/":
            i += 2
            while i < n and text[i] != "\n":
                out.append(" ")
                i += 1
            continue
        if ch == "/" and nxt == "*":
            out.append("  ")
            i += 2
            while i < n and not (text[i] == "*" and i + 1 < n and text[i + 1] == "/"):
                out.append("\n" if text[i] == "\n" else " ")
                i += 1
            if i < n:
                out.append("  ")
                i += 2
            continue
        if ch == "/" and last_token in ("", "op", "kw"):
            # Skip regex literal so quotes/slashes inside /.../ are never misread.
            out.append(ch)
            i += 1
            in_class = False
            while i < n and text[i] != "\n":
                rc = text[i]
                out.append(rc)
                if rc == "\\" and i + 1 < n:
                    out.append(text[i + 1])
                    i += 2
                    continue
                if rc == "[":
                    in_class = True
                elif rc == "]":
                    in_class = False
                elif rc == "/" and not in_class:
                    i += 1
                    break
                i += 1
            last_token = "str"
            continue
        out.append(ch)
        if ch.isalpha() or ch in ("_", "$"):
            j = i + 1
            while j < n and (text[j].isalnum() or text[j] in ("_", "$")):
                out.append(text[j])
                j += 1
            word = text[i:j]
            last_token = "kw" if word in _REGEX_PREFIX_KEYWORDS else "id"
            i = j
            continue
        if ch.isdigit():
            last_token = "num"
        elif ch in (")", "]", "}"):
            last_token = "close"
        elif not ch.isspace():
            last_token = "op"
        i += 1
    return "".join(out)


def source_files() -> List[Path]:
    files = []
    for root in ROOTS:
        root_dir = REPO / root
        if not root_dir.is_dir():
            continue
        for path in sorted(root_dir.rglob("*")):
            rel = path.relative_to(REPO)
            if not path.is_file() or path.suffix not in SOURCE_SUFFIXES:
                continue
            if EXCLUDED_PARTS & set(rel.parts) or EXCLUDED_NAME.search(path.name):
                continue
            if root == "tevm":
                # tevm/ has no src/ directory: scan hand-written cli.js and TypeScript facade shims,
                # skipping generated tsup build outputs (index.js / index.cjs).
                if path.name in ("index.js", "index.cjs"):
                    continue
            elif "src" not in rel.parts:
                continue
            files.append(path)
    return files


def scan() -> Dict[Tuple[str, str], int]:
    sites: Dict[Tuple[str, str], int] = {}
    for path in source_files():
        text = strip_comments(path.read_text())
        for category, pattern in CATEGORIES.items():
            count = len(pattern.findall(text))
            if count:
                sites[(str(path.relative_to(REPO)), category)] = count
    return sites


def parse_rows() -> Tuple[Dict[Tuple[str, str], dict], List[str]]:
    rows: Dict[Tuple[str, str], dict] = {}
    errors: List[str] = []
    if not SAFETY.exists():
        return rows, ["SAFETY.md is missing"]
    in_inventory = False
    for number, line in enumerate(SAFETY.read_text().splitlines(), 1):
        if line.startswith("## "):
            in_inventory = line.strip() == INVENTORY_HEADING
        if not in_inventory or not line.startswith("| `"):
            continue
        m = ROW.match(line)
        if not m:
            errors.append(f"SAFETY.md:{number}: malformed audit row")
            continue
        key = (m.group(1), m.group(2))
        if key in rows:
            errors.append(f"SAFETY.md:{number}: duplicate row for {key[0]} {key[1]}")
        rows[key] = {
            "line": number,
            "count": int(m.group(3)),
            "tier": m.group(4),
            "evidence": re.findall(r"`([^`]+)`", m.group(5)),
            "argument": m.group(6).strip(),
        }
    return rows, errors


def evidence_kind(reference: str) -> Tuple[str, str]:
    """Classify one evidence reference and return (kind, error)."""
    path_text, _, symbol = reference.partition("::")
    path = REPO / path_text
    if not path.is_file():
        return "", f"evidence file {path_text} does not exist"
    if path.suffix == ".lean":
        if not symbol:
            return "", f"Lean evidence {reference} must name a theorem (`file.lean::Name`)"
        declared = re.findall(
            r"^[ \t]*(?:@\[[^\]]+\]\s*)?(?:private |protected )?(?:theorem|lemma)\s+([^\s:({\[]+)",
            path.read_text(),
            re.M,
        )
        if not any(symbol == name or symbol.endswith("." + name) for name in declared):
            return "", f"theorem {symbol} is not declared in {path_text}"
        return "[FV]", ""
    if path.suffix == ".smt2":
        if path.resolve().parent != SMT_PROOFS_DIR.resolve():
            return "", f"SMT evidence {path_text} must live directly in verify/smt/proofs/ (not vacuity/)"
        if path.stem not in smt_theorem_names():
            return "", f"SMT proof {path_text} is not registered in verify/smt/run_smt_suite.py"
        return "[FV]", ""
    if symbol:
        return "", f"only Lean evidence takes a `::Name` suffix: {reference}"
    name = path.name
    if re.search(r"\.(fuzz|spec|test)\.[cm]?[jt]sx?$", name) and ("fuzz" in name or "fuzz" in path.parts):
        return "[FUZZ]", ""
    if re.search(r"\.(spec|test)\.[cm]?[jt]sx?$", name):
        return "[TEST]", ""
    return "", f"evidence {path_text} is not a proof, a fuzz harness, or a test"


def lint() -> Tuple[List[str], dict]:
    sites = scan()
    rows, errors = parse_rows()
    for key, count in sorted(sites.items()):
        if key not in rows:
            errors.append(f"unaudited boundary site: {key[0]} {key[1]} ({count} occurrence(s)); add a SAFETY.md row")
        elif rows[key]["count"] != count:
            errors.append(
                f"SAFETY.md:{rows[key]['line']}: drift in {key[0]} {key[1]}: audited {rows[key]['count']} occurrence(s), source has {count}"
            )
    tiers = {tier: 0 for tier in TIERS}
    for key, row in sorted(rows.items()):
        where = f"SAFETY.md:{row['line']}"
        if key not in sites:
            errors.append(f"{where}: stale row: {key[0]} has no {key[1]} site")
        if row["tier"] not in TIERS:
            errors.append(f"{where}: unknown tier {row['tier']}")
            continue
        tiers[row["tier"]] += 1
        kinds = []
        for reference in row["evidence"]:
            kind, error = evidence_kind(reference)
            if error:
                errors.append(f"{where}: {error}")
            else:
                kinds.append(kind)
        if row["tier"] == "[ARG]":
            if len(row["argument"]) < MIN_ARGUMENT:
                errors.append(f"{where}: an [ARG] row needs a written argument of at least {MIN_ARGUMENT} characters")
        elif row["tier"] not in kinds:
            errors.append(f"{where}: tier {row['tier']} claimed without {row['tier']} evidence")
        if not row["argument"]:
            errors.append(f"{where}: the invariant column is empty")
    summary = {
        "files_scanned": len(source_files()),
        "sites": len(sites),
        "occurrences": sum(sites.values()),
        "rows": len(rows),
        "tiers": tiers,
        "categories": {c: sum(1 for (_, cat) in sites if cat == c) for c in CATEGORIES},
        "errors": len(errors),
    }
    return errors, summary


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--scaffold", action="store_true", help="print rows for unaudited sites")
    parser.add_argument("--json", metavar="FILE", help="write a machine-readable summary")
    args = parser.parse_args()

    if args.scaffold:
        rows, _ = parse_rows()
        for (path, category), count in sorted(scan().items()):
            if (path, category) not in rows:
                print(f"| `{path}` | {category} | {count} | [ARG] |  |  |")
        return 0

    errors, summary = lint()
    if args.json:
        Path(args.json).write_text(json.dumps(summary, indent=2) + "\n")
    for error in errors:
        print(f"FAIL {error}", file=sys.stderr)
    tiers = " ".join(f"{tier}={count}" for tier, count in summary["tiers"].items())
    print(
        f"safety audit: {summary['sites']} boundary sites ({summary['occurrences']} occurrences) in "
        f"{summary['files_scanned']} files, {summary['rows']} rows, {tiers}, {summary['errors']} drift error(s)"
    )
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
