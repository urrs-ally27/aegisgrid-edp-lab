import { test, describe, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { TelemetryBroker, createBroker } from "../src/server/TelemetryBroker.js";

const good = { sensorId: "S-1", reading: 50, unit: "psi" };

describe("TelemetryBroker ingestion", () => {
  test("normal reading emits telemetry:normal", async () => {
    const broker = new TelemetryBroker();
    const pending = once(broker, "telemetry:normal");
    assert.equal(broker.ingestPacket(good), true);
    const [packet] = await pending;
    assert.deepEqual(packet, good);
  });

  test("critical reading emits telemetry:critical", async () => {
    const broker = new TelemetryBroker({ criticalThreshold: 90 });
    const pending = once(broker, "telemetry:critical");
    broker.ingestPacket({ ...good, reading: 95 });
    const [packet] = await pending;
    assert.equal(packet.reading, 95);
  });

  test("invalid packet emits 'error' with a TypeError", async () => {
    const broker = new TelemetryBroker();
    const pending = once(broker, "error");
    assert.equal(broker.ingestPacket({ sensorId: "S-1", unit: "psi" }), false);
    const [err] = await pending;
    assert.ok(err instanceof TypeError);
    assert.match(err.message, /reading must be a finite number/);
  });

  test("unhandled 'error' throws, default handler prevents the crash", () => {
    assert.throws(() => new TelemetryBroker().ingestPacket(null), TypeError);
    const safe = createBroker(undefined, () => {});
    assert.doesNotThrow(() => safe.ingestPacket(null));
  });
});

describe("TelemetryBroker forwarding (fetch stub)", () => {
  afterEach(() => mock.restoreAll());

  test("HTTP 200 forwards payload and emits telemetry:forwarded", async () => {
    const stub = mock.method(globalThis, "fetch", async () => ({ ok: true, status: 200 }));
    const broker = new TelemetryBroker({ endpoint: "http://sink.test/ingest" });
    const pending = once(broker, "telemetry:forwarded");

    assert.equal(await broker.forwardPacket(good), true);
    await pending;

    assert.equal(stub.mock.callCount(), 1);
    const [url, init] = stub.mock.calls[0].arguments;
    assert.equal(url, "http://sink.test/ingest");
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(init.body), good);
  });

  test("HTTP 500 emits 'error' and resolves false", async () => {
    mock.method(globalThis, "fetch", async () => ({ ok: false, status: 500 }));
    const broker = new TelemetryBroker();
    const pending = once(broker, "error");

    assert.equal(await broker.forwardPacket(good), false);
    const [err] = await pending;
    assert.match(err.message, /HTTP 500/);
  });

  test("network rejection is routed to 'error' as well", async () => {
    mock.method(globalThis, "fetch", async () => { throw new Error("ECONNRESET"); });
    const broker = createBroker();
    const seen = [];
    broker.subscribe("error", (e) => seen.push(e.message));
    assert.equal(await broker.forwardPacket(good), false);
    assert.ok(seen.includes("ECONNRESET"));
  });
});

describe("TelemetryBroker shutdown", () => {
  test("removes all listeners and stops ingesting", () => {
    const broker = new TelemetryBroker();
    let calls = 0;
    broker.subscribe("telemetry:normal", () => calls++);
    broker.shutdown();
    assert.equal(broker.listenerCount("telemetry:normal"), 0);
    assert.equal(broker.ingestPacket(good), false);
    assert.equal(calls, 0);
  });
});
