; backend_selection_total_and_exclusive
; Backend selection chooses one route or rejects the options before loading.
; validBackend means an injected backend implements rpc and close. Native routing includes deferred ESM loading.
; Loader and constructor errors are outside the routing decision.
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
(assert (not (and (and (or pickCustom pickWasm pickNative throwsDispatch throwsBackend throwsUnavailable throwsDisk) (not (and pickCustom pickWasm)) (not (and pickCustom pickNative)) (not (and pickCustom throwsDispatch)) (not (and pickCustom throwsBackend)) (not (and pickCustom throwsUnavailable)) (not (and pickCustom throwsDisk)) (not (and pickWasm pickNative)) (not (and pickWasm throwsDispatch)) (not (and pickWasm throwsBackend)) (not (and pickWasm throwsUnavailable)) (not (and pickWasm throwsDisk)) (not (and pickNative throwsDispatch)) (not (and pickNative throwsBackend)) (not (and pickNative throwsUnavailable)) (not (and pickNative throwsDisk)) (not (and throwsDispatch throwsBackend)) (not (and throwsDispatch throwsUnavailable)) (not (and throwsDispatch throwsDisk)) (not (and throwsBackend throwsUnavailable)) (not (and throwsBackend throwsDisk)) (not (and throwsUnavailable throwsDisk))) (=> invalidDispatch throwsDispatch) (=> (and syncDispatch (or hasBackend wasmRequested fork hasDisk)) throwsDispatch) (=> (and syncDispatch (not throwsDispatch) (not hasCreateRequire) (not isServer)) throwsUnavailable))))
(check-sat)
