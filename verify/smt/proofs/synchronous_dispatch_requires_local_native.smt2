; synchronous_dispatch_requires_local_native
; Synchronous dispatch selects exactly the available local in-memory native routes.
; Native route selection only. Addon loading and subsequent RPC behavior are outside this model.
; models: packages/node/src/selectEngineBackend.js::selectEngineBackend
; models: packages/node/src/resolveEngineOptions.js::resolveEngineOptions
; models: packages/node/src/resolveEngineOptions.js::validateBackendOptions
; models: packages/node/src/resolveEngineOptions.js::resolveFullClientOptions
; models: packages/node/src/fullClientConfig.js::fields
; models: packages/node/src/fullClientConfig.js::fullClientConfig
; expected: unsat (hypotheses and the negated claim have no model)
(set-logic ALL)
(declare-const hasBackend Bool)
(declare-const validBackend Bool)
(declare-const wasmRequested Bool)
(declare-const wasmFalse Bool)
(declare-const hasCreateRequire Bool)
(declare-const isServer Bool)
(declare-const fork Bool)
(declare-const syncDispatch Bool)
(declare-const invalidDispatch Bool)
(declare-const optDatadir Bool)
(declare-const optStorageEngine Bool)
(declare-const optCacheMb Bool)
(declare-const optHistoryRetention Bool)
(declare-const optEra1Dir Bool)
(declare-const optGenesisAllocPath Bool)
(declare-const optAllowEngineMethods Bool)
(define-fun hasDisk () Bool (or optDatadir optStorageEngine optCacheMb optHistoryRetention optEra1Dir optGenesisAllocPath optAllowEngineMethods))
(define-fun throwsDispatch () Bool (or invalidDispatch (and syncDispatch (or hasBackend wasmRequested fork hasDisk))))
(define-fun dispatchOk () Bool (not throwsDispatch))
(define-fun throwsBackend () Bool (and dispatchOk hasBackend (not validBackend)))
(define-fun pickCustom () Bool (and dispatchOk hasBackend validBackend))
(define-fun pickWasmExplicit () Bool (and dispatchOk (not hasBackend) wasmRequested))
(define-fun needsHost () Bool (and dispatchOk (not hasBackend) (not wasmRequested)))
(define-fun pickNative () Bool (and needsHost (or hasCreateRequire isServer)))
(define-fun noNative () Bool (and needsHost (not hasCreateRequire) (not isServer)))
(define-fun throwsUnavailable () Bool (and noNative (or wasmFalse syncDispatch)))
(define-fun canFallback () Bool (and noNative (not wasmFalse) (not syncDispatch)))
(define-fun throwsDisk () Bool (and canFallback hasDisk))
(define-fun pickWasmAuto () Bool (and canFallback (not hasDisk)))
(define-fun pickWasm () Bool (or pickWasmExplicit pickWasmAuto))
(define-fun selected () Bool (or pickCustom pickWasm pickNative))
(assert (not (and syncDispatch invalidDispatch)))
(assert (not (and wasmRequested wasmFalse)))
(assert (not (and hasBackend (or wasmRequested wasmFalse))))
(assert (not (and hasDisk wasmRequested)))
(assert (not (and (=> invalidDispatch (not selected)) (=> syncDispatch (and (not pickWasm) (not pickCustom) (= pickNative (and (not hasBackend) (not wasmRequested) (not fork) (not hasDisk) (or hasCreateRequire isServer))))))))
(check-sat)
