// Builds the WebAssembly core from core-rs/ (Rust, no dependencies), twice from the same code, and writes both to src/ as base64:
//   femcore-wasm.js    uses the processor's vector instructions (WebAssembly SIMD); this is the one the page carries
//   femcore-basic.js   without them, for browsers that do not know them (Safari before 16.4, Chrome before 91); it gives the same answers, slower
// and the mesher from mesh-rs/ (the same modules, small rather than quick) as femmesh-wasm.js, which the page reads when a shape is to be meshed.
// Needs Rust with the wasm32-unknown-unknown target:  rustup target add wasm32-unknown-unknown
const { execSync } = require('child_process');
const fs = require('fs'), path = require('path');
const solver = path.join(__dirname, '..', 'core-rs'), mesh = path.join(__dirname, '..', 'mesh-rs');
const target = process.env.CARGO_TARGET_DIR || path.join(solver, 'target');
// A second pass over the compiled core (wasm-opt, from the binaryen package) makes it about a tenth smaller. It keeps the order of every
// floating-point operation, so the answers stay the same to the last bit. Without the package the core is used as compiled.
const opt = path.join(__dirname, 'node_modules', '.bin', 'wasm-opt');
function core(name, constant, simd, mesher) {
  const crate = mesher ? mesh : solver, dir = path.join(target, mesher ? 'mesher' : simd ? 'simd' : 'basic');
  const env = Object.assign({}, process.env, { CARGO_TARGET_DIR: dir, RUSTFLAGS: ((process.env.RUSTFLAGS || '') + (simd ? ' -C target-feature=+simd128' : '')).trim() });
  execSync('cargo build --release --target wasm32-unknown-unknown', { cwd: crate, stdio: 'inherit', env });
  const built = path.join(dir, 'wasm32-unknown-unknown', 'release', mesher ? 'femmesh.wasm' : 'femcore.wasm'), small = built.replace(/\.wasm$/, '.opt.wasm');
  let file = built;
  if (fs.existsSync(opt) && !process.env.FEM_NO_WASM_OPT) {
    const feats = ['bulk-memory', 'bulk-memory-opt', 'sign-ext', 'nontrapping-float-to-int', 'mutable-globals', 'multivalue', 'reference-types'].concat(simd ? ['simd'] : []).map((f) => '--enable-' + f).join(' ');
    execSync('"' + opt + '" ' + (mesher ? '-Os ' : '-O3 ') + feats + ' "' + built + '" -o "' + small + '"', { stdio: 'inherit' });
    file = small;
  }
  const wasm = fs.readFileSync(file), out = path.join(__dirname, '..', 'src', name);
  fs.writeFileSync(out, '/* WebAssembly ' + (mesher ? 'mesher' : 'core') + (simd || mesher ? '' : ' without vector instructions') + ', built from ' + (mesher ? 'mesh-rs' : 'core-rs') + '/ by build/wasm.js. Do not edit. */\nvar ' + constant + ' = \'' + wasm.toString('base64') + '\';\nif (typeof module !== \'undefined\' && module.exports) module.exports = ' + constant + ';\n');
  console.log('wasm ' + wasm.length + ' bytes -> ' + out);
}
const only = process.argv[2];   // node wasm.js core | basic | mesher builds one of the three
if (!only || only === 'core') core('femcore-wasm.js', 'FEMCORE_WASM', true);
if (!only || only === 'basic') core('femcore-basic.js', 'FEMCORE_BASIC', false);
if (!only || only === 'mesher') core('femmesh-wasm.js', 'FEMMESH_WASM', false, true);
