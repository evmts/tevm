; backend_selection_total_and_exclusive
; Backend selection picks exactly one backend or throws; it never does both or neither.
; Assumes an injected backend implements rpc and close. Native routing includes deferred ESM loading.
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
(declare-const wasmRequested Bool)
(declare-const wasmFalse Bool)
(declare-const hasCreateRequire Bool)
(declare-const isServer Bool)
(declare-const invalidDispatch Bool)
(declare-const syncDispatch Bool)
(declare-const fork Bool)
(declare-const optDatadir Bool)
(declare-const optStorageEngine Bool)
(declare-const optCacheMb Bool)
(declare-const optHistoryRetention Bool)
(declare-const optEra1Dir Bool)
(declare-const optGenesisAllocPath Bool)
(declare-const optAllowEngineMethods Bool)
(define-fun hasDisk () Bool (or optDatadir optStorageEngine optCacheMb optHistoryRetention optEra1Dir optGenesisAllocPath optAllowEngineMethods))
(define-fun throwsDispatch () Bool (or invalidDispatch (and syncDispatch (or hasBackend wasmRequested fork hasDisk))))
(define-fun pickCustom () Bool (and (not throwsDispatch) hasBackend))
(define-fun pickWasmExplicit () Bool (and (not throwsDispatch) (not hasBackend) wasmRequested))
(define-fun tryNative () Bool (and (not throwsDispatch) (not hasBackend) (not wasmRequested)))
(define-fun pickNative () Bool (and tryNative (or hasCreateRequire isServer)))
(define-fun noNative () Bool (and tryNative (not hasCreateRequire) (not isServer)))
(define-fun throwsUnavailable () Bool (and noNative (or wasmFalse syncDispatch)))
(define-fun throwsDisk () Bool (and noNative (not throwsUnavailable) hasDisk))
(define-fun pickWasmAuto () Bool (and noNative (not throwsUnavailable) (not hasDisk)))
(define-fun pickWasm () Bool (or pickWasmExplicit pickWasmAuto))
(define-fun selected () Bool (or pickCustom pickWasm pickNative))
(assert (not (and invalidDispatch syncDispatch)))
(assert (not (and wasmRequested wasmFalse)))
(assert (not (and hasBackend (or wasmRequested wasmFalse))))
(assert (not (and hasDisk wasmRequested)))
(assert (not (and (and (or pickCustom pickWasm pickNative throwsUnavailable throwsDisk throwsDispatch) (not (and pickCustom pickWasm)) (not (and pickCustom pickNative)) (not (and pickCustom throwsUnavailable)) (not (and pickCustom throwsDisk)) (not (and pickCustom throwsDispatch)) (not (and pickWasm pickNative)) (not (and pickWasm throwsUnavailable)) (not (and pickWasm throwsDisk)) (not (and pickWasm throwsDispatch)) (not (and pickNative throwsUnavailable)) (not (and pickNative throwsDisk)) (not (and pickNative throwsDispatch)) (not (and throwsUnavailable throwsDisk)) (not (and throwsUnavailable throwsDispatch)) (not (and throwsDisk throwsDispatch))) (=> invalidDispatch throwsDispatch) (=> (and syncDispatch (or hasBackend wasmRequested fork hasDisk)) throwsDispatch) (=> (and syncDispatch (not throwsDispatch) (not hasCreateRequire) (not isServer)) throwsUnavailable) (=> (and syncDispatch selected) (and pickNative (not fork) (not hasDisk))))))
(check-sat)
