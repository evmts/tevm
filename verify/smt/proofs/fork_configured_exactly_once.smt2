; fork_configured_exactly_once
; Each requested fork takes one initialization path. Injected hash pins are checked without reset.
; Models routing through successful initialization, not the contents of a backend's confirmation.
; models: packages/node/src/selectEngineBackend.js::selectEngineBackend
; models: packages/node/src/resolveEngineOptions.js::resolveEngineOptions
; models: packages/node/src/resolveEngineOptions.js::validateBackendOptions
; models: packages/node/src/resolveEngineOptions.js::resolveFullClientOptions
; models: packages/node/src/fullClientConfig.js::fields
; models: packages/node/src/fullClientConfig.js::fullClientConfig
; models: packages/node/src/createZevmEngine.js::createZevmEngine
; models: packages/node/src/configureEngine.js::configureEngine
; models: packages/node/src/configureEngine.js::configureFork
; models: packages/node/src/createWasmBackend.js::createWasmBackend
; models: packages/node/src/createWasmBackend.js::resetWasmFork
; models: packages/node/src/resolveFork.js::resolveFork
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
(declare-const hasHash Bool)
(declare-const wasmSupportsFork Bool)
(define-fun forkHandled () Bool pickWasm)
(define-fun engineConfigures () Bool (and fork (not forkHandled)))
(define-fun constructorFork () Bool (and wasmSupportsFork (not hasHash)))
(define-fun wasmForwards () Bool (and pickWasm fork constructorFork))
(define-fun wasmResets () Bool (and pickWasm fork (not constructorFork)))
(define-fun engineResets () Bool (and engineConfigures (or (not hasBackend) (not hasHash))))
(define-fun checksExisting () Bool (and engineConfigures hasBackend hasHash))
(define-fun checksPin () Bool (and (or engineConfigures wasmResets) hasHash))
(assert (not (and syncDispatch invalidDispatch)))
(assert (not (and wasmRequested wasmFalse)))
(assert (not (and hasBackend (or wasmRequested wasmFalse))))
(assert (not (and hasDisk wasmRequested)))
(assert selected)
(assert (=> hasHash fork))
(assert (not (and hasHash optDatadir)))
(assert (not (and (and (or (not fork) engineResets wasmForwards wasmResets checksExisting) (not (and (not fork) engineResets)) (not (and (not fork) wasmForwards)) (not (and (not fork) wasmResets)) (not (and (not fork) checksExisting)) (not (and engineResets wasmForwards)) (not (and engineResets wasmResets)) (not (and engineResets checksExisting)) (not (and wasmForwards wasmResets)) (not (and wasmForwards checksExisting)) (not (and wasmResets checksExisting))) (= checksPin hasHash) (= checksExisting (and pickCustom hasHash)) (=> (and hasHash pickNative) engineResets) (=> (and hasHash pickWasm) wasmResets))))
(check-sat)
