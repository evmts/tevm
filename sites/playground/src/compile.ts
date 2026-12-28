import ts from 'typescript'

type Binding = { module: string; name: string; alias: string }

/** Erase types and lift the remaining named imports out of the async function body. */
export function compile(code: string) {
	const imports: Binding[] = []
	const keep = (statement: ts.Statement) => {
		// TypeScript emits an empty export when it erases the last type import.
		if (ts.isExportDeclaration(statement)) {
			const clause = statement.exportClause
			return !(clause && ts.isNamedExports(clause) && !clause.elements.length && !statement.moduleSpecifier)
		}
		if (!ts.isImportDeclaration(statement)) return true
		const { importClause, moduleSpecifier } = statement
		const bindings = importClause?.namedBindings
		if (importClause?.name || !bindings || !ts.isNamedImports(bindings) || !ts.isStringLiteral(moduleSpecifier))
			throw new SyntaxError('This playground supports named imports only.')
		for (const spec of bindings.elements) {
			imports.push({ module: moduleSpecifier.text, name: (spec.propertyName ?? spec.name).text, alias: spec.name.text })
		}
		return false
	}
	const { outputText, diagnostics } = ts.transpileModule(code, {
		reportDiagnostics: true,
		compilerOptions: {
			target: ts.ScriptTarget.ES2022,
			module: ts.ModuleKind.ESNext,
			verbatimModuleSyntax: true,
		},
		transformers: {
			after: [() => (file) => ts.factory.updateSourceFile(file, file.statements.filter(keep))],
		},
	})
	const error = diagnostics?.find((d) => d.category === ts.DiagnosticCategory.Error)
	if (error) {
		const line = error.file?.getLineAndCharacterOfPosition(error.start ?? 0).line
		const message = ts.flattenDiagnosticMessageText(error.messageText, '\n')
		throw new SyntaxError(line === undefined ? message : `${message} (line ${line + 1})`)
	}
	return { js: outputText, imports }
}
