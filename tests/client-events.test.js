import { test, describe, mock } from "node:test";
import assert from "node:assert/strict";
import { AlertStateModel, EVENTS } from "../src/client/AlertStateModel.js";
import { IncidentWidget } from "../src/client/IncidentWidget.js";

/** Minimal DOM stand-in so the widget can run under plain Node. */
class FakeEl {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.parent = null;
    this.attrs = {}; this.listeners = []; this.textContent = ""; this.className = "";
  }
  set innerHTML(_) { throw new Error("innerHTML must never be used"); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  append(...cs) { cs.forEach((c) => this.appendChild(c)); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  addEventListener(type, fn, opts = {}) { this.listeners.push({ type, fn, once: !!opts.once }); }
  removeEventListener(type, fn) { this.listeners = this.listeners.filter((l) => !(l.type === type && l.fn === fn)); }
  click(event = { preventDefault() {} }) {
    for (const l of [...this.listeners]) {
      if (l.type !== "click") continue;
      if (l.once) this.removeEventListener("click", l.fn);
      l.fn(event);
    }
  }
}
const fakeDoc = { createElement: (t) => new FakeEl(t) };
const setup = () => {
  const model = new AlertStateModel();
  const mount = new FakeEl("div");
  const widget = new IncidentWidget(model, mount, fakeDoc);
  return { model, mount, widget };
};

describe("AlertStateModel (synthetic events)", () => {
  test("triggerAlert dispatches a bubbling CustomEvent with structured detail", () => {
    const model = new AlertStateModel();
    const spy = mock.fn();
    model.addEventListener(EVENTS.ALERT_TRIGGERED, spy);
    model.triggerAlert("INC-1", "critical", "Pressure high");

    assert.equal(spy.mock.callCount(), 1);
    const ev = spy.mock.calls[0].arguments[0];
    assert.equal(ev.bubbles, true);
    assert.deepEqual(Object.keys(ev.detail).sort(), ["incidentId", "message", "severity", "timestamp"]);
    assert.equal(ev.detail.incidentId, "INC-1");
  });

  test("resolveAlert emits alert:resolved with the id; unknown id is a no-op", () => {
    const model = new AlertStateModel();
    const spy = mock.fn();
    model.addEventListener(EVENTS.ALERT_RESOLVED, spy);
    model.triggerAlert("INC-1", "warning", "x");
    assert.equal(model.resolveAlert("INC-1"), true);
    assert.equal(model.resolveAlert("nope"), false);
    assert.equal(spy.mock.callCount(), 1);
    assert.equal(spy.mock.calls[0].arguments[0].detail.incidentId, "INC-1");
    assert.equal(model.getActiveAlerts().length, 0);
  });
});

describe("IncidentWidget", () => {
  test("critical alert uses role=alert; resolution uses role=status", () => {
    const { model, widget } = setup();
    const status = widget._status;
    model.triggerAlert("INC-1", "critical", "Boom");
    assert.equal(status.getAttribute("role"), "alert");
    model.resolveAlert("INC-1");
    assert.equal(status.getAttribute("role"), "status");
    assert.match(status.textContent, /INC-1 resolved/);
  });

  test("XSS: markup in sensor text is stored as plain text, never as HTML", () => {
    const { model, widget } = setup();
    const payload = '<img src=x onerror="alert(1)">';
    // FakeEl.innerHTML throws, so reaching here without error proves it is unused.
    model.triggerAlert("INC-<b>1</b>", "critical", payload);
    const li = widget._list.children[0];
    assert.ok(li.children.some((c) => c.textContent.includes(payload)));
  });

  test("Dismiss click calls preventDefault (spy) and resolves the alert", () => {
    const { model, widget } = setup();
    model.triggerAlert("INC-1", "critical", "x");
    const button = widget._list.children[0].children.at(-1);
    assert.equal(button.tagName, "button");

    const event = { preventDefault: mock.fn() };
    button.click(event);

    assert.equal(event.preventDefault.mock.callCount(), 1);
    assert.equal(model.getActiveAlerts().length, 0);
    assert.equal(widget._list.children.length, 0);
  });

  test("Dismiss listener is { once: true }: second click does nothing", () => {
    const { model, widget } = setup();
    model.triggerAlert("INC-1", "critical", "x");
    const button = widget._list.children[0].children.at(-1);
    button.click();
    assert.equal(button.listeners.length, 0);
  });

  test("destroy() removes the exact cached references and stops handler execution", () => {
    const model = new AlertStateModel();
    const added = [];
    const removed = [];
    const origAdd = model.addEventListener.bind(model);
    const origRemove = model.removeEventListener.bind(model);
    model.addEventListener = (t, f, o) => { added.push([t, f]); origAdd(t, f, o); };
    model.removeEventListener = (t, f, o) => { removed.push([t, f]); origRemove(t, f, o); };

    const mount = new FakeEl("div");
    const widget = new IncidentWidget(model, mount, fakeDoc);
    const status = widget._status;
    model.triggerAlert("INC-1", "critical", "before");
    const before = status.textContent;

    widget.destroy();

    // Same function identities were detached.
    assert.equal(removed.length, 2);
    for (const pair of added) {
      assert.ok(removed.some(([t, f]) => t === pair[0] && f === pair[1]));
    }
    // References are nulled and DOM removed.
    assert.equal(widget._onAlert, null);
    assert.equal(widget._list, null);
    assert.equal(mount.children.length, 0);

    // Later events no longer reach the widget.
    model.triggerAlert("INC-2", "critical", "after");
    assert.equal(status.textContent, before);
    assert.doesNotThrow(() => widget.destroy()); // idempotent
  });
});
