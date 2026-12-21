const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createRequestGate } = require("./request-gate.cjs");

test("closing with nothing in flight finishes at once", async () => {
  const gate = createRequestGate();
  assert.equal(await gate.close(1000), true);
  assert.equal(gate.closed, true);
  gate.open();
  assert.equal(gate.closed, false);
});

test("closing waits for every request in flight to finish", async () => {
  const gate = createRequestGate();
  gate.enter();
  gate.enter();
  let finished;
  const closing = gate.close(1000).then((value) => (finished = value));
  assert.equal(gate.closed, true);
  gate.leave();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(finished, undefined);
  gate.leave();
  assert.equal(await closing, true);
});

test("closing gives up after the limit and stays closed until opened", async () => {
  const gate = createRequestGate();
  gate.enter();
  assert.equal(await gate.close(10), false);
  assert.equal(gate.closed, true);
  gate.open();
  gate.leave();
  assert.equal(await gate.close(10), true);
});
