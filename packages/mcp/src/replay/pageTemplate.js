/** Page styles. System fonts only, because the file must load without a network. */
const STYLE = `
:root{color-scheme:light dark;--bg:#fbfbfa;--panel:#fff;--ink:#16181d;--dim:#5c6370;--line:#e3e4e8;--bad:#b3261e;--good:#1a7f4b;--warn:#8a5a00;--tint:#fdf1f0}
@media(prefers-color-scheme:dark){:root{--bg:#101216;--panel:#171a20;--ink:#eceef2;--dim:#9aa1ae;--line:#2a2e37;--bad:#ff8a80;--good:#6fdc9f;--warn:#f2c14e;--tint:#2a1a1b}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{max-width:1040px;margin:0 auto;padding:40px 20px 64px}
.kicker{color:var(--dim);margin:0 0 8px;font-size:14px;overflow-wrap:anywhere}
h1{font-size:clamp(22px,4vw,34px);line-height:1.2;margin:0 0 12px;letter-spacing:-.015em;overflow-wrap:anywhere}
h1.reverted{color:var(--bad)}h1.success{color:var(--good)}h1.warning{color:var(--warn)}
#where{margin:0 0 4px;font-family:ui-monospace,monospace;font-size:15px;overflow-wrap:anywhere}#proof,#again{margin:0;color:var(--dim)}#again:not(:empty){margin-top:12px}#values{margin:20px 0 0;font-size:15px}
h2{font-size:15px;margin:40px 0 12px}
form{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) auto auto;gap:12px;align-items:end}
label{display:grid;gap:4px;font-size:13px;color:var(--dim)}
input,button{font:inherit;min-height:44px;border-radius:8px;border:1px solid var(--line);background:var(--panel);color:var(--ink);padding:8px 12px}
input{width:100%;font-family:ui-monospace,monospace;font-size:14px}
button{cursor:pointer;white-space:nowrap}button.primary{background:var(--ink);color:var(--bg);border-color:var(--ink)}
:focus-visible{outline:2px solid #4c7dff;outline-offset:2px}
ol{list-style:none;margin:0;padding:0 0 0 18px;border-left:1px solid var(--line)}
#calls{padding:0;border:0}
li{margin:6px 0}
.call{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline;padding:8px 12px;background:var(--panel);border:1px solid var(--line);border-radius:8px}
.blamed>.call{border-left:3px solid var(--bad)}.cause>.call{border-color:var(--bad);background:var(--tint)}
.type,.gas,.address{font-size:12px;color:var(--dim)}.gas{margin-left:auto;white-space:nowrap}.name{flex-basis:100%}.name b{font-weight:600}
code,.name{font-family:ui-monospace,monospace;font-size:13px;overflow-wrap:anywhere}
.error{margin:4px 12px 8px;font-size:14px;color:var(--dim);overflow-wrap:anywhere}.cause>.error{color:var(--bad);font-weight:600}
dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:4px 16px;margin:0;font-size:14px}dt{color:var(--dim)}dd{margin:0;font-family:ui-monospace,monospace;font-size:13px;overflow-wrap:anywhere}
footer{margin-top:40px;color:var(--dim);font-size:13px}
@media(max-width:720px){main{padding-top:24px}form{grid-template-columns:1fr 1fr}.gas{margin-left:0}}
@media(max-width:420px){form{grid-template-columns:1fr}}
`

/** The policy blocks every request, so the page cannot use a network even if the file is served from a website. */
const POLICY =
	"default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"

/** @param {string} text */
const escapeText = (text) => text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`)

/**
 * Builds the replay page. Bundle values reach the page as JSON or escaped text, never as markup.
 *
 * @param {{facts: ReadonlyArray<readonly [string, string]>, replayJson: string, engineBase64: string, runtime: string}} parts - Page contents.
 * @returns {string} Complete HTML document.
 *
 * @example
 * ```js
 * import { pageTemplate } from './pageTemplate.js'
 *
 * pageTemplate({ facts: [['Chain', '1']], replayJson: '{}', engineBase64: '', runtime: '' })
 * ```
 */
export const pageTemplate = ({ facts, replayJson, engineBase64, runtime }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tevm revert replay</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<p class="kicker">Tevm revert replay</p>
<div role="status">
<h1 id="verdict">Running the transaction…</h1>
<p id="where"></p>
<p id="proof">The engine and chain state are inside this file.</p>
</div>
<dl id="values"></dl>
<section><h2>Calls</h2><ol id="calls"></ol></section>
<section>
<h2>Change an input and run it again</h2>
<form id="form">
<label>Gas limit<input id="gas" inputmode="numeric" pattern="[0-9]+" required></label>
<label>Value (wei)<input id="value" inputmode="numeric" pattern="[0-9]+" required></label>
<label>Block time (Unix seconds)<input id="time" inputmode="numeric" pattern="[0-9]+" required></label>
<button class="primary" type="submit">Run</button>
<button type="button" id="reset">Reset</button>
</form>
<p id="again"></p>
</section>
<section><h2>Transaction</h2><dl>${facts.map(([name, value]) => `<dt>${escapeText(name)}</dt><dd>${escapeText(value)}</dd>`).join('')}</dl></section>
<footer><p>Names and messages come from the contracts. Treat them as untrusted text.</p><button type="button" id="save">Save as JSON</button></footer>
</main>
<script type="application/json" id="replay">${replayJson.replace(/</g, '\\u003c')}</script>
<script type="application/octet-stream" id="engine">${engineBase64}</script>
<script>${runtime.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')}</script>
</body>
</html>
`
