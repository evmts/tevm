; disk_options_never_reach_wasm
; Disk storage options never select the in-memory WASM backend.
; Regression: before the DISK_CONFIG_KEYS guard the automatic browser fallback dropped them.
; models: packages/node/src/selectEngineBackend.js::selectEngineBackend
; models: packages/node/src/selectEngineBackend.js::DISK_CONFIG_KEYS
; models: packages/node/src/resolveEngineOptions.js::validateFullClientOptions
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const hasBackend Bool)
(declare-const wasmRequested Bool)
(declare-const wasmFalse Bool)
(declare-const hasCreateRequire Bool)
(declare-const isServer Bool)
(declare-const fork Bool)
(declare-const hasDisk Bool)
(define-fun pickCustom () Bool hasBackend)
(define-fun pickWasmExplicit () Bool (and (not hasBackend) wasmRequested))
(define-fun pickNative () Bool (and (not hasBackend) (not wasmRequested) (or hasCreateRequire isServer)))
(define-fun noNative () Bool (and (not hasBackend) (not wasmRequested) (not hasCreateRequire) (not isServer)))
(define-fun throwsUnavailable () Bool (and noNative wasmFalse))
(define-fun throwsDisk () Bool (and noNative (not wasmFalse) hasDisk))
(define-fun pickWasmAuto () Bool (and noNative (not wasmFalse) (not hasDisk)))
(define-fun pickWasm () Bool (or pickWasmExplicit pickWasmAuto))
(define-fun selected () Bool (or pickCustom pickWasm pickNative))
(define-fun forkHandled () Bool pickWasm)
(define-fun resetIssued () Bool (and fork (not forkHandled)))
(define-fun backendForks () Bool (and fork pickWasm))
(assert (not (and wasmRequested wasmFalse)))
(assert (not (and hasBackend (or wasmRequested wasmFalse))))
(assert (not (and hasDisk wasmRequested)))
(assert (not (=> hasDisk (not pickWasm))))
(check-sat)
