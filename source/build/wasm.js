// Builds the WebAssembly core from core-rs/ (Rust, no dependencies) and writes src/femcore-wasm.js with it as base64.
// Needs Rust with the wasm32-unknown-unknown target:  rustup target add wasm32-unknown-unknown
const { execSync } = require('child_process');
const fs = require('fs'), path = require('path');
const crate = path.join(__dirname, '..', 'core-rs');
const target = process.env.CARGO_TARGET_DIR || path.join(crate, 'target');
execSync('cargo build --release --target wasm32-unknown-unknown', { cwd: crate, stdio: 'inherit' });
const built = path.join(target, 'wasm32-unknown-unknown', 'release', 'femcore.wasm');
// A second pass over the compiled core (wasm-opt, from the binaryen package) makes it about a tenth smaller. It keeps the order of every
// floating-point operation, so the answers stay the same to the last bit. Without the package the core is used as compiled.
const opt = path.join(__dirname, 'node_modules', '.bin', 'wasm-opt'), small = built.replace(/\.wasm$/, '.opt.wasm');
let file = built;
if (fs.existsSync(opt) && !process.env.FEM_NO_WASM_OPT) {
  const feats = ['bulk-memory', 'bulk-memory-opt', 'sign-ext', 'nontrapping-float-to-int', 'mutable-globals', 'multivalue', 'reference-types'].map((f) => '--enable-' + f).join(' ');
  execSync('"' + opt + '" -O3 ' + feats + ' "' + built + '" -o "' + small + '"', { stdio: 'inherit' });
  file = small;
}
const wasm = fs.readFileSync(file);
const out = path.join(__dirname, '..', 'src', 'femcore-wasm.js');
fs.writeFileSync(out, '/* WebAssembly core, built from core-rs/ by build/wasm.js. Do not edit. */\nvar FEMCORE_WASM = \'' + wasm.toString('base64') + '\';\nif (typeof module !== \'undefined\' && module.exports) module.exports = FEMCORE_WASM;\n');
console.log('wasm ' + wasm.length + ' bytes -> ' + out);
