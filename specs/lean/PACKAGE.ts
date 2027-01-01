/// <reference path="../../smithers.d.ts" />
const S = Smithers

import { scopedShell } from '../../factory/scoped-shell.js'
import { Package as pkg_errors } from '../../packages/errors/PACKAGE.js'

// specs/lean has no package.json, so each suite enters the directory with `cd`
// instead of `pnpm --dir … exec`.
const Shell = scopedShell('specs/lean')

// The five Lean 4 reference specifications, their differential suites, and the proof audit. Each suite
// builds its oracle with an incremental `lake build`, then compares the compiled Lean
// model with the live implementation case by case (`node --test`).
//
// Two inputs live outside the workspace and cannot be declared as files:
// - The Lean toolchain. Each suite's `lean-toolchain` pins the version, and `lake` comes
//   from PATH or from elan's install directory (see oracle.mjs). `lake` is not a declared
//   S.Host binary: the suites spawn it themselves.
// - The sibling Voltaire checkout that `protocol` and `primitives` compare against
//   (VOLTAIRE_DIR, default `../voltaire`), like the `../zevm` addon behind
//   //factory/native-addon.sha256.

// Shared harness setup: repository and Voltaire paths, the incremental oracle build.
const oracle = S.file('oracle.mjs')

// The ../zevm addon is outside the workspace. build-native.mjs records its SHA-256 here,
// so a rebuilt addon re-keys the suites that execute it.
const nativeAddon = S.file('//factory/native-addon.sha256')

// One suite's Lean package: the specification and the oracle entry point, the lakefile,
// the manifest and the toolchain pin. `.lake/` is build output and is never key material.
const leanPackage = (dir: string) =>
	S.Filegroup({
		srcs: S.glob([`${dir}/*.lean`, `${dir}/lakefile.toml`, `${dir}/lake-manifest.json`, `${dir}/lean-toolchain`]),
	})

const protocolSpec = leanPackage('protocol')
const primitivesSpec = leanPackage('primitives')
const hostSpec = leanPackage('host')
const engineSpec = leanPackage('engine')
const transitionSpec = leanPackage('transition')
const auditSpec = leanPackage('audit')

const protocolHarness = S.file('protocol/diff-fuzz.test.mjs')
const primitivesHarness = S.Filegroup({
	// The suite rebuilds the proposed Voltaire fix from this patch and verifies it.
	srcs: S.glob(['primitives/diff-fuzz.test.mjs', 'primitives/upstream/**']),
})
const hostHarness = S.file('host/diff-fuzz.test.mjs')
const engineHarness = S.file('engine/diff-fuzz.test.mjs')
const transitionHarness = S.file('transition/diff-fuzz.test.mjs')
const auditHarness = S.file('audit/audit.test.mjs')

// The live TEVM sources the suites load without a package build.
const engineSources = S.Filegroup({
	// createZevmEngine.js, plus the @tevm/utils module the suites resolve its import to.
	// NativeRpcError.js imports the built @tevm/errors.
	srcs: [...S.glob(['//packages/node/src/**', '//packages/utils/src/**']), pkg_errors.build],
})
const hostSources = S.Filegroup({
	srcs: S.glob([
		'//packages/server/src/internal/extractJsonRpcFrames.js',
		'//packages/utils/src/decodeHardhatConsoleLog.js',
		'//scripts/prepare-changeset-publish.mjs',
	]),
})

// EIP-7939 CLZ, EIP-7883/7823 ModExp, EIP-7825 transaction gas cap, EIP-7934 block size,
// EIP-4844/7918 blob fees and EIP-7892 blob schedules: Voltaire TS and the native engine.
const protocol = Shell.Test({
	command: 'node --test protocol/diff-fuzz.test.mjs',
	data: [protocolSpec, protocolHarness, oracle, engineSources, nativeAddon],
})

// Fee market, precompile dispatch, P256VERIFY, checked Uint math and Hex: Voltaire TS,
// @tevm/utils and ZEVM's strict JSON-RPC quantity and data parsing.
const primitives = Shell.Test({
	command: 'node --test primitives/diff-fuzz.test.mjs',
	data: [primitivesSpec, primitivesHarness, oracle, engineSources, nativeAddon],
})

// JSON-RPC stream framing, Hardhat console.log formatting, and the semver
// and workspace-protocol rules of the publish guard. Pure JavaScript: no native addon.
const host = Shell.Test({
	command: 'node --test host/diff-fuzz.test.mjs',
	data: [hostSpec, hostHarness, oracle, hostSources],
})

// The createZevmEngine lifecycle and the dev-node snapshot/revert state machine, on the
// native addon and on a pluggable backend with injected faults.
const engine = Shell.Test({
	command: 'node --test engine/diff-fuzz.test.mjs',
	data: [engineSpec, engineHarness, oracle, engineSources, nativeAddon],
})

// The block poller, backend response classification, and storage rollback: @tevm/node and
// @tevm/actions JavaScript. Pure JavaScript: no native addon.
const transition = Shell.Test({
	command: 'node --test transition/diff-fuzz.test.mjs',
	data: [
		transitionSpec,
		transitionHarness,
		oracle,
		engineSources,
		S.file('//packages/actions/src/withStorageRollback.js'),
	],
})

// Elaborates all five specifications and rejects a theorem that depends on `sorryAx`,
// `native_decide`, or a user axiom.
const audit = Shell.Test({
	command: 'node --test audit/audit.test.mjs',
	data: [auditSpec, auditHarness, oracle, protocolSpec, primitivesSpec, hostSpec, engineSpec, transitionSpec],
})

// Dependency-free historical decisions and the existing framing model.
const history = Shell.Test({
	command: 'node --test history/differential.test.mjs history/framing.test.mjs history/audit.test.mjs',
	data: [
		S.Filegroup({
			srcs: S.glob([
				'history/**',
				'host/lean-toolchain',
				'host/HostSpec.lean',
				'//packages/errors/src/**/*.js',
				'//packages/errors/package.json',
				'//scripts/factory/changeset-candidate-lib.mjs',
				'//scripts/factory/emit-docs-markdown.mjs',
				'//scripts/factory/generate-llms-txt.mjs',
				'//scripts/factory/lib.mjs',
				'//packages/server/package.json',
				'//packages/server/src/internal/extractJsonRpcFrames.js',
			]),
		}),
	],
})

// All five differential suites and the proof audit: `smthrs //specs/lean:check`.
const check = S.Suite({
	tests: [protocol, primitives, host, engine, transition, audit, history],
})

export const Package = S.Package({
	targets: {
		audit,
		auditSpec,
		check,
		engine,
		engineSpec,
		history,
		host,
		hostSpec,
		primitives,
		primitivesSpec,
		protocol,
		protocolSpec,
		transition,
		transitionSpec,
	},
})
