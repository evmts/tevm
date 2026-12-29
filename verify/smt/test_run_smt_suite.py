#!/usr/bin/env python3
"""Fail-closed self-test: the SMT suite must reject each kind of drift.

Run: python3 verify/smt/test_run_smt_suite.py
"""

import importlib.util
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("run_smt_suite", HERE / "run_smt_suite.py")
suite = importlib.util.module_from_spec(spec)
sys.modules["run_smt_suite"] = suite
spec.loader.exec_module(suite)


class FailClosed(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.saved = (suite.PINS_FILE, suite.PROOFS, suite.VACUITY, dict(suite._source_cache))
        shutil.copytree(suite.PROOFS, self.tmp / "proofs")
        shutil.copy(suite.PINS_FILE, self.tmp / "model_pins.json")
        suite.PINS_FILE = self.tmp / "model_pins.json"
        suite.PROOFS = self.tmp / "proofs"
        suite.VACUITY = suite.PROOFS / "vacuity"

    def tearDown(self):
        suite.PINS_FILE, suite.PROOFS, suite.VACUITY, cache = self.saved
        suite._source_cache.clear()
        suite._source_cache.update(cache)
        shutil.rmtree(self.tmp)

    def read(self, rel):
        return (HERE.parent.parent / rel).read_text()

    def test_clean_tree_passes(self):
        self.assertEqual(suite.check_constants(), [])
        self.assertEqual(suite.check_pins(), [])
        self.assertEqual(suite.check_files(), [])

    def test_mutated_pin_fails(self):
        pins = json.loads(suite.PINS_FILE.read_text())
        key = sorted(pins)[0]
        pins[key] = "0" * 16
        suite.PINS_FILE.write_text(json.dumps(pins))
        errors = suite.check_pins()
        self.assertEqual(len(errors), 1)
        self.assertIn("source drift", errors[0])

    def test_edited_source_fails(self):
        original = self.read(suite.POLLER)
        self.assertIn("lastBlock = after - 1n", original)
        suite._source_cache[suite.POLLER] = original.replace(
            "if (after - lastBlock > MAX_BLOCK_REPLAY) lastBlock = after - 1n",
            "if (after - lastBlock > MAX_BLOCK_REPLAY) lastBlock = after - 2n",
        )
        errors = suite.check_pins()
        self.assertTrue(any("createBlockPoller.js::emitBlocks" in e for e in errors), errors)

    def test_changed_constant_fails(self):
        suite._source_cache[suite.POLLER] = self.read(suite.POLLER).replace(
            "const MAX_BLOCK_REPLAY = 64n", "const MAX_BLOCK_REPLAY = 128n"
        )
        errors = suite.check_constants()
        self.assertTrue(any("MAX_BLOCK_REPLAY is 128" in e for e in errors), errors)

    def test_provider_limit_drift_fails(self):
        original = self.read(suite.FETCHER)
        suite._source_cache[suite.FETCHER] = original.replace("depth < 32", "depth < 31")
        self.assertTrue(any("provider cause depth is 31" in e for e in suite.check_constants()))
        self.assertTrue(any("::providerError" in e for e in suite.check_pins()))

    def test_missing_pin_file_fails(self):
        suite.PINS_FILE.unlink()
        self.assertTrue(any("missing" in e for e in suite.check_pins()))

    def test_stale_and_unpinned_entries_fail(self):
        pins = json.loads(suite.PINS_FILE.read_text())
        removed = sorted(pins)[0]
        del pins[removed]
        pins["packages/node/src/gone.js::gone"] = "0" * 16
        suite.PINS_FILE.write_text(json.dumps(pins))
        errors = suite.check_pins()
        self.assertTrue(any("unpinned model source " + removed in e for e in errors), errors)
        self.assertTrue(any("stale pin" in e for e in errors), errors)

    def test_edited_or_unlisted_proof_file_fails(self):
        target = suite.PROOFS / "block_poller_replay_bound.smt2"
        target.write_text(target.read_text().replace("(assert (not ", "(assert ("))
        (suite.PROOFS / "extra.smt2").write_text("(check-sat)\n")
        errors = suite.check_files()
        self.assertTrue(any("proof drift" in e for e in errors), errors)
        self.assertTrue(any("unlisted proof file" in e for e in errors), errors)

    def test_removed_proof_file_fails(self):
        (suite.PROOFS / "disk_options_never_reach_wasm.smt2").unlink()
        self.assertTrue(any("missing proof file" in e for e in suite.check_files()))

    def test_hypothesis_helpers_are_pinned(self):
        pins = json.loads(suite.PINS_FILE.read_text())
        for expected in (
            f"{suite.RESOLVE}::validateBackendOptions",
            f"{suite.RESOLVE}::validateExecutionOptions",
            f"{suite.CONFIGURE}::configureFork",
        ):
            self.assertIn(expected, pins)

        original = self.read(suite.RESOLVE)
        suite._source_cache[suite.RESOLVE] = original.replace(
            "pass either `backend` or `wasm`, not both",
            "mutated backend validation message",
        )
        errors = suite.check_pins()
        self.assertTrue(any("validateBackendOptions" in e for e in errors), errors)

    def test_fork_routing_sources_are_pinned(self):
        for path, symbol, condition in (
            (suite.ENGINE, "createZevmEngine", "await configureEngine(execute, setup, chainId, forkHandled)"),
            (suite.FORK, "resolveFork", "blockHash === undefined"),
            (suite.CONFIGURE, "configureFork", "!injected || blockHash === undefined"),
            (suite.WASM, "createWasmBackend", "fork?.blockHash === undefined"),
            (suite.WASM, "resetWasmFork", "await configureFork("),
        ):
            with self.subTest(symbol=symbol):
                suite._source_cache[path] = self.read(path).replace(condition, f"/* changed */ {condition}", 1)
                errors = suite.check_pins()
                self.assertTrue(any(f"{path}::{symbol}" in e for e in errors), errors)
                suite._source_cache.pop(path)

    def test_full_client_mapping_and_presence_are_pinned(self):
        config = "packages/node/src/fullClientConfig.js"
        for path, symbol, before, after in (
            (config, "fields", "'history_retention'", "'retention'"),
            (config, "fullClientConfig", "options[key] === undefined", "!options[key]"),
            (config, "fullClientConfig", "config[key] !== undefined", "Boolean(config[key])"),
            (suite.RESOLVE, "resolveFullClientOptions", "fullClientConfig.isSet(config)", "false"),
            (suite.RESOLVE, "resolveEngineOptions", "...fullClient,", ""),
            (suite.SELECT, "selectEngineBackend", "fork !== undefined ||\n\t\t\tfullClientConfig.isSet(resolved.nativeConfig)", "fork !== undefined"),
            (suite.SELECT, "selectEngineBackend", "if (fullClientConfig.isSet(resolved.nativeConfig))", "if (false)"),
        ):
            with self.subTest(path=path, before=before):
                original = self.read(path)
                self.assertIn(before, original)
                suite._source_cache[path] = original.replace(before, after, 1)
                errors = suite.check_pins()
                suite._source_cache.pop(path)
                self.assertTrue(any(f"source drift in {path}::{symbol}" in e for e in errors), errors)

    def test_fork_routing_witnesses(self):
        theorem = next(t for t in suite.THEOREMS if t.name == "fork_configured_exactly_once")
        for scenario in (
            "(and pickCustom hasHash checksExisting (not engineResets))",
            "(and pickCustom fork (not hasHash) engineResets)",
            "(and pickNative hasHash engineResets checksPin)",
            "(and pickWasmExplicit hasHash wasmSupportsFork wasmResets checksPin)",
            "(and pickWasmAuto fork wasmSupportsFork wasmForwards)",
            "(and pickWasmAuto fork (not wasmSupportsFork) (not hasHash) wasmResets)",
            "(and pickWasm (not fork) (not checksPin))",
        ):
            with self.subTest(scenario=scenario):
                path = self.tmp / "witness.smt2"
                text = theorem.vacuity_text().replace("(check-sat)", f"(assert {scenario})\n(check-sat)")
                path.write_text(text)
                self.assertEqual(suite.solve(path)[0], "sat")

    def test_dispatch_routes_are_reachable(self):
        theorem = next(t for t in suite.THEOREMS if t.name == "synchronous_dispatch_requires_local_native")
        exclusions = ("fork", "wasmRequested", "hasBackend", *suite.DISK_OPTION_VARS)

        # Require each option alone to trigger the guard, even when native loading is available.
        def isolated(reason):
            absent = " ".join(f"(not {other})" for other in exclusions if other != reason)
            return f"(and syncDispatch hasCreateRequire {reason} {absent} throwsDispatch)"

        for scenario in (
            "(and syncDispatch hasCreateRequire (not isServer) pickNative)",
            "(and syncDispatch (not hasCreateRequire) isServer wasmFalse pickNative)",
            "(and syncDispatch (not wasmFalse) throwsUnavailable)",
            "(and invalidDispatch throwsDispatch)",
            "(and hasBackend (not validBackend) throwsBackend)",
            "(and (not syncDispatch) pickWasmAuto)",
            "(and (not syncDispatch) throwsDisk)",
            "(and invalidDispatch hasBackend throwsDispatch)",
            *(isolated(reason) for reason in exclusions),
        ):
            with self.subTest(scenario=scenario):
                path = self.tmp / "dispatch.smt2"
                text = theorem.vacuity_text().replace("(check-sat)", f"(assert {scenario})\n(check-sat)")
                path.write_text(text)
                self.assertEqual(suite.solve(path)[0], "sat")

    def test_lexer_aware_span_handles_strings_comments_and_multiline_params(self):
        fake = "fake/multiline.js"
        suite._source_cache[fake] = (
            "export const multi = (\n"
            "  a,\n"
            "  b,\n"
            ") => {\n"
            "  const braceInStr = '}' // comment }\n"
            "  const tpl = `hello ${a ? '}' : '{'}`\n"
            "  return braceInStr + tpl + b\n"
            "}\n"
        )
        _, span = suite.extract_span(suite.Pin(fake, "multi"))
        self.assertIn("return braceInStr + tpl + b", span)
        self.assertTrue(span.rstrip().endswith("}"))


if __name__ == "__main__":
    unittest.main()
