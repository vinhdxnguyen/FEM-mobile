// Builds the WebAssembly core from core-rs/ (Rust, no dependencies) and writes src/femcore-wasm.js with it as base64.
// Needs Rust with the wasm32-unknown-unknown target:  rustup target add wasm32-unknown-unknown
const { execSync } = require('child_process');
const fs = require('fs'), path = require('path');
const crate = path.join(__dirname, '..', 'core-rs');
const target = process.env.CARGO_TARGET_DIR || path.join(crate, 'target');
execSync('cargo build --release --target wasm32-unknown-unknown', { cwd: crate, stdio: 'inherit' });
const wasm = fs.readFileSync(path.join(target, 'wasm32-unknown-unknown', 'release', 'femcore.wasm'));
const out = path.join(__dirname, '..', 'src', 'femcore-wasm.js');
fs.writeFileSync(out, '/* WebAssembly core, built from core-rs/ by build/wasm.js. Do not edit. */\nvar FEMCORE_WASM = \'' + wasm.toString('base64') + '\';\nif (typeof module !== \'undefined\' && module.exports) module.exports = FEMCORE_WASM;\n');
console.log('wasm ' + wasm.length + ' bytes -> ' + out);
