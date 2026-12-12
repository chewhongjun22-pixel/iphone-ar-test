import assert from 'node:assert/strict';

// Both the downloadable pilot and the publicly hosted game run without a relay.
export function soloPilot(code) {
  assert.match(code, /function connect\(\)/);
  const solo = code.replace(/function connect\(\)\s*\{[\s\S]*?\n\}/,
    "function connect(){disconnect();put('signal','Solo practice')}")
    .replace(/byId\('command'\)\.href=[^;\n}]+/, "byId('command').href='#console'");
  assert.doesNotMatch(solo, /new WebSocket|['"]\/live['"]/);
  return solo;
}
