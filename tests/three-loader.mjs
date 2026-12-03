// Node test loader: map the browser bare specifier `three` to the vendored
// offline Three.js module. No npm install or network access is required.
const THREE_URL = new URL('../assets/vendor/three.module.js', import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'three') return { url: THREE_URL, shortCircuit: true };
  return nextResolve(specifier, context);
}
