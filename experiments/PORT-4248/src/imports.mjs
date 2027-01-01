// Point a sample's leading static imports at the bundled runtime, preserving every line number.
// Only the import prologue is scanned, so "import" inside strings and templates is never touched.
const trivia = /(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y
const statement = /import\s+(?:(?:type\s+)?[\w$*{}\s,]+?\s+from\s*|)(['"])([^'"\n]+)\1[ \t]*;?/y

export const linkImports = (code, resolve) => {
	let output = ''
	let position = 0
	const take = (pattern) => {
		pattern.lastIndex = position
		const match = pattern.exec(code)
		if (match) position = pattern.lastIndex
		return match
	}
	while (true) {
		output += take(trivia)[0]
		const match = take(statement)
		if (!match) return output + code.slice(position)
		const [text, quote, specifier] = match
		const at = text.lastIndexOf(quote + specifier + quote)
		output += `${text.slice(0, at)}${JSON.stringify(resolve(specifier))}${text.slice(at + specifier.length + 2)}`
	}
}
