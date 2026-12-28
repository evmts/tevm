#!/usr/bin/env python3
"""
TEVM standalone SMT-LIB2 verification suite.

Each theorem models one decision in TEVM's host JavaScript (or in the Lean reference
model the differential suites tie to the native engine) and is written to a
self-contained file in `verify/smt/proofs/`. A theorem file asserts its hypotheses and
the NEGATION of its claim, so the expected answer is `unsat`: no counterexample exists.
Every theorem with hypotheses also has `proofs/vacuity/<name>.smt2`, which asserts only
the hypotheses and must be `sat`: contradictory hypotheses would prove anything.

Replay one proof by hand:
    z3 verify/smt/proofs/block_poller_replay_bound.smt2

The suite fails closed:
  * Model drift. The source text of every modeled function is hashed and compared with
    `verify/smt/model_pins.json`. An edited function fails until its pin is refreshed.
    Have an independent reviewer, including an AI reviewer such as Fable, check
    the model against the changed source. Resolve findings before running
    `--update-pins`. A missing or stale pin file fails too.
  * Constant drift. Numeric constants the models use are read from the source and
    compared with the model's literals.
  * Proof drift. The committed `.smt2` files must equal the generated text, and no
    unlisted file may sit in `proofs/`.
  * Solver answers. `unknown`, a timeout, or a missing solver is a failure.

Usage:
    python3 verify/smt/run_smt_suite.py            # check pins, files, and solve
    python3 verify/smt/run_smt_suite.py --check    # the same; the CI spelling
    python3 verify/smt/run_smt_suite.py --write    # regenerate proofs/*.smt2
    python3 verify/smt/run_smt_suite.py --update-pins
    python3 verify/smt/run_smt_suite.py --list

Dependencies: Python 3 standard library and `z3` on PATH.
"""

from __future__ import annotations

import argparse
import dataclasses
import hashlib
import json
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
PROOFS = HERE / "proofs"
VACUITY = PROOFS / "vacuity"
PINS_FILE = HERE / "model_pins.json"
TIMEOUT_SECONDS = 60

POLLER = "packages/node/src/createBlockPoller.js"
PARSE = "packages/node/src/parseRpcResponse.js"
FETCHER = "packages/jsonrpc/src/createJsonRpcFetcher.js"
RESOLVE = "packages/node/src/resolveEngineOptions.js"
SELECT = "packages/node/src/selectEngineBackend.js"
FULL_CLIENT = "packages/node/src/fullClientConfig.js"
CONFIGURE = "packages/node/src/configureEngine.js"
ENGINE = "packages/node/src/createZevmEngine.js"
WASM = "packages/node/src/createWasmBackend.js"
FORK = "packages/node/src/resolveFork.js"
BODY = "packages/server/src/internal/getRequestBody.js"
ROLLBACK = "packages/actions/src/withStorageRollback.js"
SNAPSHOT = "packages/actions/src/withSnapshot.js"
MCP_SNAPSHOT = "packages/mcp/src/withSnapshot.js"
SIMULATE_SNAPSHOT = "packages/actions/src/simulateWithSnapshot.js"
TRACE_CALL = "packages/actions/src/traceSimulateCall.js"
MCP_STATE_DIFF = "packages/mcp/src/diffAccountState.js"
MCP_MINE_CALL = "packages/mcp/src/mineCall.js"
PROTOCOL_LEAN = "specs/lean/protocol/ProtocolSpec.lean"

# ---------------------------------------------------------------------------
# Source extraction (read-only)
# ---------------------------------------------------------------------------


@dataclasses.dataclass(frozen=True)
class Pin:
    """One pinned source span: `symbol` declared in `path`."""

    path: str
    symbol: str

    @property
    def key(self) -> str:
        return f"{self.path}::{self.symbol}"


_source_cache: Dict[str, str] = {}


def _rel(path: Path) -> str:
    """`path` relative to the repository when it is inside it."""
    try:
        return str(path.relative_to(REPO))
    except ValueError:
        return str(path)


def read_source(rel: str) -> str:
    if rel not in _source_cache:
        _source_cache[rel] = (REPO / rel).read_text()
    return _source_cache[rel]


_JS_REGEX_KEYWORDS = {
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


def _matching_close(text: str, open_index: int) -> int:
    """Find the matching closing delimiter for `{`, `(`, or `[` while skipping JS strings, comments, templates, and regexes."""
    pairs = {"{": "}", "(": ")", "[": "]"}
    opener = text[open_index]
    closer = pairs[opener]
    depth = 0
    i = open_index
    n = len(text)
    last_token = "op"
    # Stack of active template-literal interpolation brace depths
    template_expr_depths: List[int] = []
    in_template = False

    while i < n:
        ch = text[i]
        nxt = text[i + 1] if i + 1 < n else ""

        if in_template:
            if ch == "\\" and i + 1 < n:
                i += 2
                continue
            if ch == "`":
                in_template = False
                last_token = "str"
                i += 1
                continue
            if ch == "$" and nxt == "{":
                template_expr_depths.append(0)
                in_template = False
                last_token = "op"
                i += 2
                continue
            i += 1
            continue

        # Comments
        if ch == "/" and nxt == "/":
            i += 2
            while i < n and text[i] != "\n":
                i += 1
            continue
        if ch == "/" and nxt == "*":
            i += 2
            while i < n and not (text[i] == "*" and i + 1 < n and text[i + 1] == "/"):
                i += 1
            i += 2
            continue

        # Strings and template literals
        if ch in ("'", '"'):
            quote = ch
            i += 1
            while i < n:
                if text[i] == "\\" and i + 1 < n:
                    i += 2
                    continue
                if text[i] == quote:
                    i += 1
                    break
                i += 1
            last_token = "str"
            continue
        if ch == "`":
            in_template = True
            i += 1
            continue

        # Regex literal
        if ch == "/" and last_token in ("", "op", "kw"):
            i += 1
            in_class = False
            while i < n and text[i] != "\n":
                rc = text[i]
                if rc == "\\" and i + 1 < n:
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

        # Template interpolation braces
        if template_expr_depths:
            if ch == "{":
                template_expr_depths[-1] += 1
            elif ch == "}":
                if template_expr_depths[-1] == 0:
                    template_expr_depths.pop()
                    in_template = True
                    i += 1
                    continue
                template_expr_depths[-1] -= 1

        if ch == opener:
            depth += 1
        elif ch == closer:
            depth -= 1
            if depth == 0:
                return i

        if ch.isalpha() or ch in ("_", "$"):
            j = i + 1
            while j < n and (text[j].isalnum() or text[j] in ("_", "$")):
                j += 1
            word = text[i:j]
            last_token = "kw" if word in _JS_REGEX_KEYWORDS else "id"
            i = j
            continue
        if ch.isdigit():
            last_token = "num"
        elif ch in (")", "]", "}"):
            last_token = "close"
        elif not ch.isspace():
            last_token = "op"
        i += 1

    raise LookupError("unbalanced source span")


def extract_span(pin: Pin) -> Tuple[int, str]:
    """Return (1-based line, text) of the declaration of `pin.symbol`.

    JavaScript: `const|let|function <symbol>`. A declaration whose first line ends in
    `{`, `[`, or `(` runs through the line of the matching close (continuing through a
    following `{ ... }` body when `(` opens a multi-line parameter list); any other
    declaration is its first line.
    Lean: `def <symbol>` through the next blank line.
    """
    text = read_source(pin.path)
    name = re.escape(pin.symbol)
    if pin.path.endswith(".lean"):
        matches = list(re.finditer(r"^def " + name + r"\b.*?(?=\n\s*\n)", text, re.M | re.S))
    else:
        matches = list(
            re.finditer(r"^[ \t]*(?:export )?(?:async )?(?:const|let|function) " + name + r"\b", text, re.M)
        )
    if len(matches) != 1:
        raise LookupError(f"{pin.path}: expected one declaration of `{pin.symbol}`, found {len(matches)}")
    m = matches[0]
    line = text.count("\n", 0, m.start()) + 1
    if pin.path.endswith(".lean"):
        return line, m.group(0)
    end_of_line = text.find("\n", m.end())
    if end_of_line == -1:
        end_of_line = len(text)
    first_line = text[m.start() : end_of_line]
    # A one-line constant is that line. A declaration whose first line ends in an opening
    # bracket runs to the matching close, and through the end of that line.
    opener = first_line.rstrip()[-1:]
    if opener not in ("{", "[", "("):
        return line, first_line
    close = _matching_close(text, m.start() + first_line.rindex(opener))
    # Multi-line parameter list `(a,\n b) => { ... }` or `function f(a,\n b) { ... }`:
    # continue from the parameter list's `)` through the function body's matching `}`.
    if opener == "(":
        after = text[close + 1 :]
        body_open = re.match(r"\s*(?:=>\s*)?\{", after)
        if body_open:
            close = _matching_close(text, close + 1 + body_open.end() - 1)
    line_end = text.find("\n", close)
    if line_end == -1:
        line_end = len(text)
    return line, text[m.start() : line_end]


def span_hash(pin: Pin) -> str:
    _, body = extract_span(pin)
    normalized = "\n".join(l.rstrip() for l in body.strip().splitlines())
    return hashlib.sha256(normalized.encode()).hexdigest()[:16]


@dataclasses.dataclass(frozen=True)
class Constant:
    """A literal the SMT models rely on, read back from the source."""

    path: str
    pattern: str
    expected: int
    what: str


PROVIDER_LIMIT = 32

CONSTANTS: Sequence[Constant] = (
    Constant(FETCHER, r"depth < (\d+) && current instanceof RpcError", PROVIDER_LIMIT, "provider cause depth"),
    Constant(POLLER, r"const MAX_BLOCK_REPLAY = (\d+)n", 64, "MAX_BLOCK_REPLAY"),
    Constant(RESOLVE, r"options\.cacheMb < (\d+)\)", 16, "cacheMb minimum"),
    Constant(BODY, r"receivedBytes -= (\d+)", 2, "split surrogate pair correction"),
    Constant(MCP_MINE_CALL, r"const OSAKA_TX_GAS_CAP = ([0-9_]+)n", 16_777_216, "EIP-7825 transaction gas cap"),
    Constant(PROTOCOL_LEAN, r"def gasPerBlob : Nat := (\d+)", 131072, "GAS_PER_BLOB"),
)


def check_constants() -> List[str]:
    errors = []
    for c in CONSTANTS:
        found = re.findall(c.pattern, read_source(c.path))
        if len(found) != 1:
            errors.append(f"{c.path}: {c.what}: expected one match of /{c.pattern}/, found {len(found)}")
        elif int(found[0]) != c.expected:
            errors.append(f"{c.path}: {c.what} is {found[0]}, the models assume {c.expected}")
    return errors


# ---------------------------------------------------------------------------
# Theorems
# ---------------------------------------------------------------------------


@dataclasses.dataclass(frozen=True)
class Theorem:
    name: str
    title: str
    pins: Sequence[Pin]
    declarations: Sequence[str]
    hypotheses: Sequence[str]
    claim: str
    notes: str = ""

    def _header(self, kind: str) -> List[str]:
        lines = [f"; {self.name}{kind}", f"; {self.title}"]
        if self.notes:
            lines += [f"; {l}" for l in self.notes.strip().splitlines()]
        lines += [f"; models: {p.key}" for p in self.pins]
        return lines

    def proof_text(self) -> str:
        lines = self._header("")
        lines += ["; expected: unsat (hypotheses and the negated claim have no model)", "(set-logic ALL)"]
        lines += list(self.declarations)
        lines += [f"(assert {h})" for h in self.hypotheses]
        lines += [f"(assert (not {self.claim}))", "(check-sat)", ""]
        return "\n".join(lines)

    def vacuity_text(self) -> Optional[str]:
        if not self.hypotheses:
            return None
        lines = self._header(" (vacuity)")
        lines += ["; expected: sat (the hypotheses are consistent)", "(set-logic ALL)"]
        lines += list(self.declarations)
        lines += [f"(assert {h})" for h in self.hypotheses]
        lines += ["(check-sat)", ""]
        return "\n".join(lines)


def ints(*names: str) -> List[str]:
    return [f"(declare-const {n} Int)" for n in names]


def bools(*names: str) -> List[str]:
    return [f"(declare-const {n} Bool)" for n in names]


def exactly_one(*names: str) -> str:
    pairs = [f"(not (and {a} {b}))" for i, a in enumerate(names) for b in names[i + 1 :]]
    return f"(and (or {' '.join(names)}) {' '.join(pairs)})"


def define(name: str, sort: str, body: str) -> str:
    return f"(define-fun {name} () {sort} {body})"


SAFE = 2**53 - 1
U64 = 2**64

EMIT = Pin(POLLER, "emitBlocks")
REPLAY_CONST = Pin(POLLER, "MAX_BLOCK_REPLAY")
PARSE_FN = Pin(PARSE, "parseRpcResponse")
PROVIDER_FN = Pin(FETCHER, "providerError")
RPC_CODE_FN = Pin(FETCHER, "rpcCode")

# parseRpcResponse path conditions over the facts it reads.
RPC_DECLS = bools("isObject", "version2", "idEq", "idNull", "hasResult", "hasError", "errorOk") + [
    define("idAccepted", "Bool", "(or idEq (and idNull hasError (not hasResult)))"),
    define("wellFormed", "Bool", "(and isObject version2 idAccepted (not (= hasResult hasError)))"),
    define("returnsResult", "Bool", "(and wellFormed (not hasError))"),
    define("throwsRpcError", "Bool", "(and wellFormed hasError errorOk)"),
    define("throwsFault", "Bool", "(or (not wellFormed) (and hasError (not errorOk)))"),
]
# `expectedId` is a number, so an id cannot be both `null` and equal to it.
RPC_HYPS = ["(not (and idEq idNull))"]

# One presence bit per row of fullClientConfig's fields. fromOptions copies all
# defined values and isSet tests the corresponding native keys for !== undefined.
# In particular, historyRetention: 0 and allowEngineMethods: false set their bits.
DISK_OPTION_VARS = (
    "optDatadir",
    "optStorageEngine",
    "optCacheMb",
    "optHistoryRetention",
    "optEra1Dir",
    "optGenesisAllocPath",
    "optAllowEngineMethods",
)

SELECT_PINS = (
    Pin(SELECT, "selectEngineBackend"),
    Pin(RESOLVE, "resolveEngineOptions"),
    Pin(RESOLVE, "validateBackendOptions"),
    Pin(RESOLVE, "resolveFullClientOptions"),
    Pin(FULL_CLIENT, "fields"),
    Pin(FULL_CLIENT, "fullClientConfig"),
)

# After validation, wasmRequested means true or a source accepted by isWasmSource.
# The resolver and selector share that predicate. We assume stable options and
# predicate results, and abstract away the binary representation of a source.
# Dispatch is either sync, invalid, or one of async/omitted. A fork is present
# precisely when resolveEngineOptions populated wasmOptions.fork. A native
# selection denotes the loader route, before addon loading or initialization.
SELECT_DECLS = bools(
    "hasBackend", "validBackend", "wasmRequested", "wasmFalse", "hasCreateRequire",
    "isServer", "fork", "syncDispatch", "invalidDispatch", *DISK_OPTION_VARS
) + [
    define("hasDisk", "Bool", f"(or {' '.join(DISK_OPTION_VARS)})"),
    define("throwsDispatch", "Bool", "(or invalidDispatch (and syncDispatch (or hasBackend wasmRequested fork hasDisk)))"),
    define("dispatchOk", "Bool", "(not throwsDispatch)"),
    define("throwsBackend", "Bool", "(and dispatchOk hasBackend (not validBackend))"),
    define("pickCustom", "Bool", "(and dispatchOk hasBackend validBackend)"),
    define("pickWasmExplicit", "Bool", "(and dispatchOk (not hasBackend) wasmRequested)"),
    define("needsHost", "Bool", "(and dispatchOk (not hasBackend) (not wasmRequested))"),
    define("pickNative", "Bool", "(and needsHost (or hasCreateRequire isServer))"),
    define("noNative", "Bool", "(and needsHost (not hasCreateRequire) (not isServer))"),
    define("throwsUnavailable", "Bool", "(and noNative (or wasmFalse syncDispatch))"),
    define("canFallback", "Bool", "(and noNative (not wasmFalse) (not syncDispatch))"),
    define("throwsDisk", "Bool", "(and canFallback hasDisk)"),
    define("pickWasmAuto", "Bool", "(and canFallback (not hasDisk))"),
    define("pickWasm", "Bool", "(or pickWasmExplicit pickWasmAuto)"),
    define("selected", "Bool", "(or pickCustom pickWasm pickNative)"),
]
# Mutually exclusive modes and combinations rejected by resolveEngineOptions.
SELECT_HYPS = [
    "(not (and syncDispatch invalidDispatch))",
    "(not (and wasmRequested wasmFalse))",
    "(not (and hasBackend (or wasmRequested wasmFalse)))",
    "(not (and hasDisk wasmRequested))",
]

# After successful option validation, follow the fork through both initialization paths.
# wasmSupportsFork is the constructor capability, independent of backend selection.
FORK_DECLS = SELECT_DECLS + bools("hasHash", "wasmSupportsFork") + [
    define("forkHandled", "Bool", "pickWasm"),
    define("engineConfigures", "Bool", "(and fork (not forkHandled))"),
    define("constructorFork", "Bool", "(and wasmSupportsFork (not hasHash))"),
    define("wasmForwards", "Bool", "(and pickWasm fork constructorFork)"),
    define("wasmResets", "Bool", "(and pickWasm fork (not constructorFork))"),
    # configureFork skips reset only for an injected, hash-pinned backend.
    define("engineResets", "Bool", "(and engineConfigures (or (not hasBackend) (not hasHash)))"),
    define("checksExisting", "Bool", "(and engineConfigures hasBackend hasHash)"),
    define("checksPin", "Bool", "(and (or engineConfigures wasmResets) hasHash)"),
]
FORK_HYPS = SELECT_HYPS + ["selected", "(=> hasHash fork)", "(not (and hasHash optDatadir))"]

# One fetch within emitBlocks. The cursor includes the clamp and any successful
# prefix. A thrown request exits before assignment, just like a null response.
FETCH = ints("cursor", "after", "current", "subscription") + bools("listening", "returned", "nonNull") + [
    define("requested", "Int", "(+ cursor 1)"),
    define("emit", "Bool", "(and returned nonNull (= current subscription) listening)"),
    define("saved", "Int", "(ite emit requested cursor)"),
]
FETCH_GUARD = ["(>= cursor 0)", "(< cursor after)", "(<= (- after cursor) 64)"]

THEOREMS: Sequence[Theorem] = (
    Theorem(
        name="block_poller_retry",
        title="A missing or thrown fetch leaves the same number first on the next poll at the same head.",
        pins=(EMIT, REPLAY_CONST),
        declarations=FETCH + [
            define("restart", "Int", "(ite (> (- after saved) 64) (- after 1) saved)"),
        ],
        hypotheses=FETCH_GUARD + ["(= current subscription)", "listening", "(not (and returned nonNull))"],
        claim="(and (not emit) (= saved cursor) (< restart after) (= (+ restart 1) requested))",
        notes="Assumes serialized polls, same baselined subscription, and cursor after clamping.",
    ),
    Theorem(
        name="block_poller_stale_fetch",
        title="Even a successful block response cannot advance the cursor or emit after listener loss or replacement.",
        pins=(EMIT, REPLAY_CONST),
        declarations=FETCH,
        hypotheses=FETCH_GUARD + ["returned", "nonNull", "(or (not (= current subscription)) (not listening))"],
        claim="(and (not emit) (= saved cursor))",
        notes="The cursor is the one immediately before awaiting the block, including any clamp.",
    ),
    Theorem(
        name="block_poller_replay_bound",
        title="After the clamp, one poll has at most MAX_BLOCK_REPLAY blocks left to emit.",
        pins=(EMIT, REPLAY_CONST),
        declarations=ints("last", "after")
        + [define("start", "Int", "(ite (> (- after last) 64) (- after 1) last)")],
        hypotheses=["(>= last 0)", "(>= after last)"],
        claim="(and (<= (- after start) 64) (>= start last) (<= start after))",
        notes="`after >= last` is the replay branch: the baseline branch returned earlier.",
    ),
    Theorem(
        name="block_poller_clamp_emits_tip_only",
        title="A gap above MAX_BLOCK_REPLAY replays exactly the tip block, and `after - 1n` is not negative.",
        pins=(EMIT, REPLAY_CONST),
        declarations=ints("last", "after")
        + [define("start", "Int", "(ite (> (- after last) 64) (- after 1) last)")],
        hypotheses=["(>= last 0)", "(> (- after last) 64)"],
        claim="(and (= (- after start) 1) (>= start 0) (> start last))",
    ),
    Theorem(
        name="block_poller_loop_step_invariant",
        title="Each loop iteration keeps start <= lastBlock <= after and strictly shrinks the remaining gap.",
        pins=(EMIT,),
        declarations=ints("start", "l", "after") + [define("next", "Int", "(+ l 1)")],
        hypotheses=["(<= start l)", "(<= l after)", "(< l after)"],
        claim="(and (<= start next) (<= next after) (< (- after next) (- after l)) (>= (- after next) 0))",
        notes="`l < after` is the loop guard; `next` is the value assigned to lastBlock.",
    ),
    Theorem(
        name="block_poller_branch_guard",
        title="The replay branch runs only for the baselined subscription with a head at or above lastBlock.",
        pins=(EMIT,),
        declarations=ints("baselined", "current", "after", "last"),
        hypotheses=["(not (or (not (= baselined current)) (< after last)))"],
        claim="(and (= baselined current) (>= (- after last) 0))",
    ),
    Theorem(
        name="rpc_response_result_requires_matching_id",
        title="parseRpcResponse returns a result only for this request's id, with `result` and without `error`.",
        pins=(PARSE_FN,),
        declarations=RPC_DECLS,
        hypotheses=RPC_HYPS,
        claim="(=> returnsResult (and idEq (not idNull) hasResult (not hasError) isObject version2))",
    ),
    Theorem(
        name="rpc_response_null_id_only_for_errors",
        title="A null id is accepted only on the NativeRpcError path, never to deliver a result.",
        pins=(PARSE_FN,),
        declarations=RPC_DECLS,
        hypotheses=RPC_HYPS,
        claim="(and (=> (and idNull returnsResult) false)"
        " (=> throwsRpcError (and hasError (not hasResult) errorOk (or idEq idNull))))",
    ),
    Theorem(
        name="rpc_response_outcomes_partition",
        title="Every parsed response takes exactly one of: result, NativeRpcError, transport fault.",
        pins=(PARSE_FN,),
        declarations=RPC_DECLS,
        hypotheses=RPC_HYPS,
        claim=exactly_one("returnsResult", "throwsRpcError", "throwsFault"),
    ),
    Theorem(
        name="rpc_provider_cause_progress",
        title="Only HTTP or usable coded causes advance, consuming one unit of budget even on cycles.",
        pins=(PROVIDER_FN, RPC_CODE_FN),
        declarations=ints("depth", "current", "cause")
        + bools("readable", "http", "object", "isNull", "hasCode", "usableCode")
        + [
            define("limit", "Int", str(PROVIDER_LIMIT)),
            define("reject", "Bool", "(and (not http) (or (not object) isNull (not hasCode) (not usableCode)))"),
            define("advance", "Bool", "(and readable (not reject))"),
            define("nextDepth", "Int", "(ite advance (+ depth 1) depth)"),
            define("nextRef", "Int", "(ite advance cause current)"),
        ],
        hypotheses=["(>= depth 0)", "(< depth limit)"],
        claim="(and (= advance (and readable (or http (and object (not isNull) hasCode usableCode))))"
        " (=> advance (and (= nextRef cause) (>= (- limit nextDepth) 0)"
        " (< (- limit nextDepth) (- limit depth))))"
        " (=> (not advance) (= nextRef current)))",
        notes="One RpcError loop body. References may alias. readable means all attempted reads succeed.\n"
        "http denotes a RpcRequestError cause. usableCode abstracts rpcCode returning a defined number.",
    ),
    Theorem(
        name="rpc_provider_http_boundary",
        title="An HTTP envelope behind at most 32 traversable wrappers is reached, including at the limit.",
        pins=(PROVIDER_FN,),
        declarations=ints("depth", "wrappers")
        + [
            define("limit", "Int", str(PROVIDER_LIMIT)),
            define("loop", "Bool", "(and (< depth limit) (< depth wrappers))"),
            define("returned", "Int", "(ite (= depth wrappers) (+ depth 1) depth)"),
        ],
        hypotheses=["(>= depth 0)", "(<= depth wrappers)", "(<= depth limit)", "(not loop)"],
        claim="(and (= depth (ite (< wrappers limit) wrappers limit))"
        " (= returned (ite (<= wrappers limit) (+ wrappers 1) limit)))",
        notes="Normal exit on a readable chain of RpcError wrappers followed by one RpcRequestError.\n"
        "All intermediate causes permit advance. The post-loop read returns its envelope one edge farther.",
    ),
    Theorem(
        name="request_body_split_surrogate_exact",
        title="A surrogate pair split across two string chunks is counted as its 4 UTF-8 bytes.",
        pins=(Pin(BODY, "onData"),),
        declarations=ints("p0", "c0")
        + [
            # Buffer.byteLength encodes a lone surrogate as U+FFFD: 3 bytes.
            define("prevBytes", "Int", "(+ p0 3)"),
            define("chunkBytes", "Int", "(+ 3 c0)"),
            define("counted", "Int", "(- (+ prevBytes chunkBytes) 2)"),
            define("joined", "Int", "(+ p0 4 c0)"),
        ],
        hypotheses=["(>= p0 0)", "(>= c0 0)"],
        claim="(= counted joined)",
        notes="p0: bytes before the trailing high surrogate; c0: bytes after the leading low surrogate.",
    ),
    Theorem(
        name="request_body_received_monotone",
        title="receivedBytes strictly grows on every non-empty chunk, so an exceeded limit stays exceeded.",
        pins=(Pin(BODY, "onData"), Pin(BODY, "onEnd")),
        declarations=ints("received", "chunkBytes", "maxBody")
        + bools("corrected")
        + [define("delta", "Int", "(ite corrected (- chunkBytes 2) chunkBytes)")],
        hypotheses=[
            "(>= received 0)",
            "(>= chunkBytes 1)",
            # The correction applies only to a chunk that starts with a lone low surrogate (3 bytes).
            "(=> corrected (>= chunkBytes 3))",
        ],
        claim="(and (>= delta 1) (=> (> received maxBody) (> (+ received delta) maxBody)))",
    ),
    Theorem(
        name="engine_options_safe_integer_gate",
        title="An accepted chainId, interval, blockNumber, or historyRetention is an exact u64; cacheMb is at least 16.",
        pins=(Pin(RESOLVE, "validateIntegers"), Pin(RESOLVE, "resolveFullClientOptions")),
        declarations=ints("v", "cacheMb")
        + [
            define("safe", "Bool", f"(and (<= (- {SAFE}) v) (<= v {SAFE}))"),
            define("accepted", "Bool", "(and safe (>= v 0))"),
            define("cacheSafe", "Bool", f"(and (<= (- {SAFE}) cacheMb) (<= cacheMb {SAFE}))"),
            define("cacheAccepted", "Bool", "(and cacheSafe (not (< cacheMb 16)))"),
        ],
        hypotheses=[],
        claim=f"(and (=> accepted (and (>= v 0) (< v {U64}))) (=> cacheAccepted (and (>= cacheMb 16) (< cacheMb {U64}))))",
        notes="Number.isSafeInteger bounds the magnitude by 2^53 - 1, where doubles are exact.",
    ),
    Theorem(
        name="engine_options_chain_id_agreement",
        title="When chainId and common.id are both accepted, the resolved chain ID equals both.",
        pins=(Pin(RESOLVE, "validateIntegers"), Pin(RESOLVE, "resolveEngineOptions")),
        declarations=ints("chainId", "commonId")
        + bools("hasChainId", "hasCommonId")
        + [
            define("rejected", "Bool", "(and hasChainId hasCommonId (not (= chainId commonId)))"),
            define("resolved", "Int", "(ite hasChainId chainId commonId)"),
        ],
        hypotheses=["(not rejected)"],
        claim="(and (=> hasChainId (= resolved chainId)) (=> (and hasCommonId hasChainId) (= resolved commonId))"
        " (=> (and hasCommonId (not hasChainId)) (= resolved commonId)))",
    ),
    Theorem(
        name="engine_options_pq_defaults_off",
        title="With the automatic hardfork schedule, each flag defaults to off unless explicitly enabled.",
        pins=(Pin(RESOLVE, "resolveEngineOptions"), Pin(RESOLVE, "validateExecutionOptions")),
        declarations=bools("hardforkSet", "pqSet", "isBogota", "eipDefined", "eipValue", "preDefined", "preValue")
        + [
            define("explicit", "Bool", "(or hardforkSet pqSet)"),
            define("enableEip8141", "Bool", "(ite (and pqSet eipDefined) eipValue isBogota)"),
            define("enablePqPrecompiles", "Bool", "(ite (and pqSet preDefined) preValue false)"),
        ],
        # An omitted hardfork leaves the backend schedule alone. The resolver reports 'auto',
        # so neither Bogota alias can supply a default, even when postQuantum is present.
        hypotheses=["(=> (not hardforkSet) (not isBogota))"],
        claim="(and (=> (not explicit) (and (not enableEip8141) (not enablePqPrecompiles)))"
        " (=> (not hardforkSet) (and (= enableEip8141 (and pqSet eipDefined eipValue))"
        " (= enablePqPrecompiles (and pqSet preDefined preValue)))))",
    ),
    Theorem(
        name="fork_configured_exactly_once",
        title="Each requested fork takes one initialization path. Injected hash pins are checked without reset.",
        pins=SELECT_PINS + (
            Pin(ENGINE, "createZevmEngine"),
            Pin(CONFIGURE, "configureEngine"),
            Pin(CONFIGURE, "configureFork"),
            Pin(WASM, "createWasmBackend"),
            Pin(WASM, "resetWasmFork"),
            Pin(FORK, "resolveFork"),
        ),
        declarations=FORK_DECLS,
        hypotheses=FORK_HYPS,
        claim="(and " + exactly_one("(not fork)", "engineResets", "wasmForwards", "wasmResets", "checksExisting")
        + " (= checksPin hasHash) (= checksExisting (and pickCustom hasHash))"
        " (=> (and hasHash pickNative) engineResets) (=> (and hasHash pickWasm) wasmResets))",
        notes="Models routing through successful initialization, not the contents of a backend's confirmation.",
    ),
    Theorem(
        name="backend_selection_total_and_exclusive",
        title="Backend selection chooses one route or rejects the options before loading.",
        pins=SELECT_PINS,
        declarations=SELECT_DECLS,
        hypotheses=SELECT_HYPS,
        claim="(and "
        + exactly_one(
            "pickCustom", "pickWasm", "pickNative", "throwsDispatch", "throwsBackend", "throwsUnavailable", "throwsDisk"
        )
        + " (=> invalidDispatch throwsDispatch)"
        " (=> (and syncDispatch (or hasBackend wasmRequested fork hasDisk)) throwsDispatch)"
        " (=> (and syncDispatch (not throwsDispatch) (not hasCreateRequire) (not isServer)) throwsUnavailable))",
        notes="validBackend means an injected backend implements rpc and close. Native routing includes deferred ESM loading.\n"
        "Loader and constructor errors are outside the routing decision.",
    ),
    Theorem(
        name="synchronous_dispatch_requires_local_native",
        title="Synchronous dispatch selects exactly the available local in-memory native routes.",
        pins=SELECT_PINS,
        declarations=SELECT_DECLS,
        hypotheses=SELECT_HYPS,
        claim="(and (=> invalidDispatch (not selected))"
        " (=> syncDispatch (and (not pickWasm) (not pickCustom)"
        " (= pickNative (and (not hasBackend) (not wasmRequested) (not fork) (not hasDisk)"
        " (or hasCreateRequire isServer))))))",
        notes="Native route selection only. Addon loading and subsequent RPC behavior are outside this model.",
    ),
    Theorem(
        name="disk_options_never_reach_wasm",
        title="Disk storage options (including historyRetention and allowEngineMethods) never select the in-memory WASM backend.",
        pins=SELECT_PINS,
        declarations=SELECT_DECLS,
        hypotheses=SELECT_HYPS,
        claim="(=> hasDisk (not pickWasm))",
        notes="Each full-client option is present when defined, including historyRetention: 0 and allowEngineMethods: false.",
    ),
    Theorem(
        name="storage_rollback_original_exit_restores",
        title="When withStorageRollback rethrows the callback's own error, the slot holds the saved word.",
        pins=(Pin(ROLLBACK, "withStorageRollback"),),
        declarations=[
            "(declare-const previous (_ BitVec 256))",
            "(declare-const afterRun (_ BitVec 256))",
            "(declare-const attempted Bool)",
            "(declare-const restoreThrew Bool)",
            "(declare-const restoreStored Bool)",
            # A throwing write stores nothing.
            define("afterRestore", "(_ BitVec 256)", "(ite (and restoreStored (not restoreThrew)) previous afterRun)"),
            # `read()` is truthful, and the comparison is case-insensitive hex: value equality.
            define("readBackMatches", "Bool", "(= afterRestore previous)"),
            define("aggregate", "Bool", "(and attempted (or restoreThrew (not readBackMatches)))"),
            define("original", "Bool", "(not aggregate)"),
            define("final", "(_ BitVec 256)", "(ite attempted afterRestore afterRun)"),
        ],
        # Without an attempted write this function sent no anvil_setStorageAt.
        hypotheses=["(=> (not attempted) (= afterRun previous))"],
        claim="(=> original (= final previous))",
        notes="The callback has failed. `afterRun` is whatever its writes left; the backend may drop the restore.",
    ),
    Theorem(
        name="snapshot_revert_always_attempted_and_checked",
        title="withSnapshot returns or rethrows the callback outcome only after evm_revert answered `true`.",
        pins=(Pin(SNAPSHOT, "withSnapshot"), Pin(MCP_SNAPSHOT, "withSnapshot"), Pin(MCP_SNAPSHOT, "restore")),
        declarations=bools("idValid", "runFailed", "revertThrew", "revertedTrue")
        + [
            define("ranCallback", "Bool", "idValid"),
            define("revertOk", "Bool", "(and (not revertThrew) revertedTrue)"),
            define("returnsValue", "Bool", "(and ranCallback (not runFailed) revertOk)"),
            define("rethrowsCallbackError", "Bool", "(and ranCallback runFailed revertOk)"),
            define("throwsRevertFailure", "Bool", "(and ranCallback (not revertOk))"),
            define("throwsNoSnapshot", "Bool", "(not idValid)"),
        ],
        hypotheses=[],
        claim="(and (=> (or returnsValue rethrowsCallbackError) revertOk)"
        " (=> (and ranCallback (not revertOk)) throwsRevertFailure)"
        " " + exactly_one("throwsNoSnapshot", "returnsValue", "rethrowsCallbackError", "throwsRevertFailure") + ")",
        notes="State the callback changed is never left in place silently: a failed revert always throws.",
    ),
    Theorem(
        name="trace_probe_stops_after_method_not_found",
        title="Snapshot simulation sends at most one pair of trace requests to a node without debug_traceCall.",
        pins=(
            Pin(SIMULATE_SNAPSHOT, "simulateWithSnapshot"),
            Pin(SIMULATE_SNAPSHOT, "executeCall"),
            Pin(TRACE_CALL, "traceSimulateCall"),
        ),
        # One iteration of the call loop. `answered` and `missed` count the calls traced so
        # far by whether either tracer returned -32601.
        declarations=ints("answered", "missed", "requests")
        + bools("requested", "enabled", "firstMissing", "secondMissing")
        + [
            define("sent", "Int", "(ite enabled 2 0)"),
            define("disables", "Bool", "(and enabled (or firstMissing secondMissing))"),
            define("requestsNext", "Int", "(+ requests sent)"),
            define("enabledNext", "Bool", "(and enabled (not disables))"),
            define("missedNext", "Int", "(ite disables (+ missed 1) missed)"),
            define("answeredNext", "Int", "(ite (and enabled (not disables)) (+ answered 1) answered)"),
        ],
        hypotheses=[
            "(>= answered 0)",
            "(>= missed 0)",
            "(<= missed 1)",
            "(= enabled (and requested (= missed 0)))",
            "(= requests (* 2 (+ answered missed)))",
        ],
        claim="(and (<= missedNext 1) (= enabledNext (and requested (= missedNext 0)))"
        " (= requestsNext (* 2 (+ answeredNext missedNext)))"
        " (=> disables (and (= sent 2) (not enabledNext) (= answeredNext answered)))"
        " (=> (not requested) (= sent 0)) (=> (= missed 1) (and (= sent 0) (not enabledNext))))",
        notes="The last two conjuncts are corollaries of the invariant on `enabled`.\n"
        "The loop starts with enabled = requested and zero counts, which satisfies the hypotheses.\n"
        "The step preserves them, so a node where every trace is missing receives two requests in total.",
    ),
    Theorem(
        name="mcp_state_diff_restores_poststate_slot",
        title="A diffMode slot delta is exact: it is present only for a change, and applying it gives the poststate.",
        pins=(Pin(MCP_STATE_DIFF, "diffAccountState"),),
        # One storage key of one account that exists on both sides. A missing key reads as zero.
        declarations=ints("rawBefore", "rawAfter")
        + bools("hasBefore", "hasAfter")
        + [
            define("before", "Int", "(ite hasBefore rawBefore 0)"),
            define("after", "Int", "(ite hasAfter rawAfter 0)"),
            define("visited", "Bool", "(or hasBefore hasAfter)"),
            define("recorded", "Bool", "(and visited (not (= before after)))"),
            define("applied", "Int", "(ite recorded after before)"),
        ],
        hypotheses=[],
        claim="(and (= applied after) (= recorded (not (= before after))))",
        notes="sameQuantity compares the values as integers, so the model does too.\n"
        "Visiting only the poststate keys breaks the first conjunct for a cleared slot.\n"
        "Comparing a missing key as different from zero breaks the second.",
    ),
    Theorem(
        name="mcp_replay_gas_within_block_and_transaction_caps",
        title="Replay gas for a call that cannot be estimated fits the block and the EIP-7825 transaction cap.",
        pins=(Pin(MCP_MINE_CALL, "chooseGas"),),
        declarations=ints("blockGasLimit")
        + [define("gas", "Int", "(ite (> blockGasLimit 16777216) 16777216 blockGasLimit)")],
        hypotheses=[],
        claim="(and (<= gas blockGasLimit) (<= gas 16777216)"
        " (or (= gas blockGasLimit) (= gas 16777216)))",
        notes="The last conjunct shows the choice is the largest admissible one.",
    ),
    Theorem(
        name="excess_blob_gas_no_underflow",
        title="EIP-4844/7918 excess blob gas: the truncating subtraction runs only where it cannot truncate.",
        pins=(Pin(PROTOCOL_LEAN, "calcExcessBlobGasOsaka"), Pin(PROTOCOL_LEAN, "calcExcessBlobGasPreOsaka")),
        declarations=ints("excess", "used", "target", "scaled")
        + bools("reserveActive")
        + [
            define("targetGas", "Int", "(* 131072 target)"),
            define(
                "osaka",
                "Int",
                "(ite (< (+ excess used) targetGas) 0 (ite reserveActive (+ excess scaled) (- (+ excess used) targetGas)))",
            ),
        ],
        hypotheses=[
            "(>= excess 0)",
            "(>= used 0)",
            "(>= target 0)",
            # `used * (max - target) / max`, bounded by ProtocolSpec.scaled_le.
            "(>= scaled 0)",
            "(<= scaled used)",
        ],
        claim="(and (>= osaka 0) (<= osaka (+ excess used)))",
        notes="Models the Lean reference definitions that specs/lean/protocol compares with Voltaire and the native engine.",
    ),
    Theorem(
        name="excess_blob_gas_below_target_resets",
        title="A parent at or below the blob target never raises the pre-Osaka excess; below target Osaka resets to 0.",
        pins=(Pin(PROTOCOL_LEAN, "calcExcessBlobGasOsaka"), Pin(PROTOCOL_LEAN, "calcExcessBlobGasPreOsaka")),
        declarations=ints("excess", "used", "target", "scaled")
        + bools("reserveActive")
        + [
            define("targetGas", "Int", "(* 131072 target)"),
            # Lean `Nat` subtraction truncates at zero.
            define("preOsaka", "Int", "(ite (>= (+ excess used) targetGas) (- (+ excess used) targetGas) 0)"),
            define(
                "osaka",
                "Int",
                "(ite (< (+ excess used) targetGas) 0 (ite reserveActive (+ excess scaled) (- (+ excess used) targetGas)))",
            ),
        ],
        hypotheses=["(>= excess 0)", "(>= used 0)", "(>= target 0)", "(>= scaled 0)", "(<= scaled used)"],
        claim="(and (=> (<= used targetGas) (<= preOsaka excess))"
        " (=> (< (+ excess used) targetGas) (and (= osaka 0) (= preOsaka 0)))"
        " (=> (not reserveActive) (= osaka preOsaka)))",
    ),
)


# ---------------------------------------------------------------------------
# Checks
# ---------------------------------------------------------------------------


def all_pins() -> List[Pin]:
    seen: Dict[str, Pin] = {}
    for t in THEOREMS:
        for p in t.pins:
            seen[p.key] = p
    return [seen[k] for k in sorted(seen)]


def current_pins() -> Dict[str, str]:
    return {p.key: span_hash(p) for p in all_pins()}


def check_pins() -> List[str]:
    if not PINS_FILE.exists():
        return [f"{_rel(PINS_FILE)} is missing; review the models and run --update-pins"]
    try:
        recorded = json.loads(PINS_FILE.read_text())
    except json.JSONDecodeError as e:
        return [f"{_rel(PINS_FILE)} is not valid JSON: {e}"]
    errors = []
    try:
        current = current_pins()
    except LookupError as e:
        return [f"model is stale: {e}"]
    for key, digest in current.items():
        if key not in recorded:
            errors.append(f"unpinned model source {key}")
        elif recorded[key] != digest:
            errors.append(f"source drift in {key}: pinned {recorded[key]}, now {digest}; re-review the SMT model")
    for key in recorded:
        if key not in current:
            errors.append(f"stale pin {key}: no theorem models it")
    return errors


def expected_files() -> Dict[Path, str]:
    files: Dict[Path, str] = {}
    for t in THEOREMS:
        files[PROOFS / f"{t.name}.smt2"] = t.proof_text()
        vacuity = t.vacuity_text()
        if vacuity is not None:
            files[VACUITY / f"{t.name}.smt2"] = vacuity
    return files


def check_files() -> List[str]:
    errors = []
    expected = expected_files()
    for path, text in expected.items():
        if not path.exists():
            errors.append(f"missing proof file {_rel(path)}; run --write")
        elif path.read_text() != text:
            errors.append(f"proof drift in {_rel(path)}: file differs from the generated theorem")
    on_disk = set(PROOFS.glob("*.smt2")) | set(VACUITY.glob("*.smt2"))
    for path in sorted(on_disk - set(expected)):
        errors.append(f"unlisted proof file {_rel(path)}")
    return errors


def solve(path: Path) -> Tuple[str, float]:
    started = time.monotonic()
    try:
        run = subprocess.run(
            ["z3", f"-T:{TIMEOUT_SECONDS}", str(path)], capture_output=True, text=True, timeout=TIMEOUT_SECONDS + 10
        )
    except subprocess.TimeoutExpired:
        return "timeout", time.monotonic() - started
    lines = run.stdout.strip().splitlines()
    answer = lines[0] if len(lines) == 1 and run.returncode == 0 else f"error: {run.stdout.strip()} {run.stderr.strip()}"
    return answer, time.monotonic() - started


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true", help="check pins, files, and solve (the default)")
    parser.add_argument("--write", action="store_true", help="regenerate proofs/*.smt2")
    parser.add_argument("--update-pins", action="store_true", help="record the current source hashes")
    parser.add_argument("--list", action="store_true", help="list theorems and pinned spans")
    parser.add_argument("--json", metavar="FILE", help="write a machine-readable summary")
    args = parser.parse_args()

    names = [t.name for t in THEOREMS]
    if len(set(names)) != len(names):
        print("duplicate theorem name", file=sys.stderr)
        return 1

    if args.list:
        for t in THEOREMS:
            print(f"{t.name}: {t.title}")
            for p in t.pins:
                line, _ = extract_span(p)
                print(f"    {p.path}:{line} {p.symbol} {span_hash(p)}")
        return 0

    if args.update_pins:
        PINS_FILE.write_text(json.dumps(current_pins(), indent=2, sort_keys=True) + "\n")
        print(f"pinned {len(current_pins())} source spans in {_rel(PINS_FILE)}")
    if args.write:
        VACUITY.mkdir(parents=True, exist_ok=True)
        expected = expected_files()
        for path in set(PROOFS.glob("*.smt2")) | set(VACUITY.glob("*.smt2")):
            if path not in expected:
                path.unlink()
        for path, text in expected.items():
            path.write_text(text)
        print(f"wrote {len(expected)} files under {_rel(PROOFS)}")
    if args.update_pins or args.write:
        return 0

    errors = check_constants() + check_pins() + check_files()
    if errors:
        for e in errors:
            print(f"FAIL {e}", file=sys.stderr)
        print(f"smt suite: {len(errors)} drift error(s); nothing was solved", file=sys.stderr)
        return 1
    if shutil.which("z3") is None:
        print("FAIL z3 is not on PATH", file=sys.stderr)
        return 1

    failures = 0
    results = []
    for path, _ in sorted(expected_files().items()):
        want = "sat" if path.parent == VACUITY else "unsat"
        answer, seconds = solve(path)
        ok = answer == want
        failures += 0 if ok else 1
        results.append({"file": _rel(path), "expected": want, "answer": answer, "seconds": round(seconds, 3)})
        print(f"{'ok  ' if ok else 'FAIL'} {path.relative_to(PROOFS)}: {answer} (expected {want}, {seconds:.2f}s)")

    proofs = sum(1 for r in results if r["expected"] == "unsat")
    summary = {
        "theorems": len(THEOREMS),
        "proofs": proofs,
        "vacuity_checks": len(results) - proofs,
        "source_pins": len(all_pins()),
        "constants": len(CONSTANTS),
        "failures": failures,
        "results": results,
    }
    if args.json:
        Path(args.json).write_text(json.dumps(summary, indent=2) + "\n")
    print(
        f"smt suite: {proofs} proofs unsat, {len(results) - proofs} vacuity checks sat, "
        f"{len(all_pins())} source pins, {len(CONSTANTS)} constants, {failures} failure(s)"
    )
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
