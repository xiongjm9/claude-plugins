import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");

function load() {
  let registration;
  const sandbox = {
    console,
    setInterval,
    clearInterval,
    window: {
      __ModuleLoader__: {
        load(def) { registration = def; },
      },
    },
  };
  vm.runInNewContext(source, sandbox, { filename: "client.js" });
  assert.equal(registration.id, "dsh-workspace-recency");
  return registration.factory(() => {
    throw new Error("client bundle must not require platform modules");
  });
}

function createList(initial) {
  let snap = initial;
  const listeners = new Set();
  return {
    get snap() { return snap; },
    set(next) {
      snap = next;
      for (const listener of [...listeners]) listener();
    },
    list: {
      getSnapshot() { return snap; },
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
  };
}

function harness() {
  const workspaces = createList({
    phase: "ready",
    items: [
      { workspaceId: "a", sessionIds: ["s1"], title: "A" },
      { workspaceId: "b", sessionIds: ["s2"], title: "B" },
      { workspaceId: "c", sessionIds: ["s3"], title: "C" },
    ],
  });
  const sessions = createList({
    byId: {
      s1: { updatedAt: 10 },
      s2: { updatedAt: 50 },
      s3: { updatedAt: 30 },
    },
  });
  let orderBy = "updated";
  const viewListeners = new Set();
  const view = {
    getSnapshot() { return { orderBy, sessionOrderByAccount: {} }; },
    subscribe(listener) {
      viewListeners.add(listener);
      return () => viewListeners.delete(listener);
    },
    actions: {
      setOrderBy(mode, orders) {
        orderBy = mode;
        view.orders = orders;
        for (const listener of [...viewListeners]) listener();
      },
    },
  };
  const store = { create: () => view };
  const slotListeners = new Set();
  const entries = [];
  const slots = {
    register(options) {
      if (options && options.name === "sidebar.workspaces") entries.push({ options });
      for (const listener of [...slotListeners]) listener();
      return () => {};
    },
    entries() { return entries; },
    subscribe(_name, listener) {
      slotListeners.add(listener);
      return () => slotListeners.delete(listener);
    },
  };
  const moves = [];
  workspaces.insertBefore = async (workspaceId, beforeWorkspaceId) => {
    moves.push([workspaceId, beforeWorkspaceId]);
  };
  const api = load();
  api.apply({
    get(name) {
      if (name === "workspaces") return workspaces;
      if (name === "sessions") return sessions;
      if (name === "slots") return slots;
      return undefined;
    },
  });
  return { workspaces, sessions, slots, store, view, moves, entries };
}

test("client bundle is a classic ModuleLoader script", () => {
  assert.match(source, /window\.__ModuleLoader__\.load/);
  assert.doesNotMatch(source, /\bexport\s/);
  assert.doesNotMatch(source, /\bimport\s/);
  new vm.Script(source);
  const api = load();
  assert.deepEqual(Array.from(api.inject), ["workspaces", "sessions", "slots"]);
  assert.equal(typeof api.apply, "function");
});

test("updated mode sorts workspace folders by newest session and keeps the snapshot stable", () => {
  const { workspaces, sessions, slots, store } = harness();
  slots.register({ name: "sidebar.workspaces", store });
  const first = workspaces.list.getSnapshot();
  assert.deepEqual(first.items.map((ws) => ws.workspaceId), ["b", "c", "a"]);
  assert.equal(workspaces.list.getSnapshot(), first);

  sessions.set({
    byId: {
      s1: { updatedAt: 80 },
      s2: { updatedAt: 50 },
      s3: { updatedAt: 30 },
    },
  });
  const next = workspaces.list.getSnapshot();
  assert.deepEqual(next.items.map((ws) => ws.workspaceId), ["a", "b", "c"]);
  assert.equal(workspaces.list.getSnapshot(), next);
});

test("manual mode keeps the host order", () => {
  const { workspaces, slots, store, view } = harness();
  view.actions.setOrderBy("manual", {});
  slots.register({ name: "sidebar.workspaces", store });
  const snap = workspaces.list.getSnapshot();
  assert.equal(snap, workspaces.snap);
  assert.deepEqual(snap.items.map((ws) => ws.workspaceId), ["a", "b", "c"]);
});

test("dragging a folder freezes the recency order and switches to manual", async () => {
  const { workspaces, slots, store, view, moves } = harness();
  slots.register({ name: "sidebar.workspaces", store });
  await workspaces.insertBefore("c", "b");
  assert.deepEqual(moves.slice(0, 3), [
    ["a", undefined],
    ["c", "a"],
    ["b", "c"],
  ]);
  assert.deepEqual(moves[3], ["c", "b"]);
  assert.equal(view.getSnapshot().orderBy, "manual");
  assert.deepEqual(view.orders.b, ["s2"]);
});

test("a sidebar store registered before apply is read from the slot entries", () => {
  const workspaces = createList({
    items: [
      { workspaceId: "a", sessionIds: ["s1"] },
      { workspaceId: "b", sessionIds: ["s2"] },
      { workspaceId: "c", sessionIds: ["s3"] },
    ],
  });
  const sessions = createList({
    byId: {
      s1: { updatedAt: 10 },
      s2: { updatedAt: 50 },
      s3: { updatedAt: 30 },
    },
  });
  const view = {
    getSnapshot() { return { orderBy: "updated" }; },
    subscribe() { return () => {}; },
  };
  const slots = {
    register() { return () => {}; },
    entries() { return [{ options: { store: { create: () => view } } }]; },
    subscribe() { return () => {}; },
  };
  load().apply({
    get(name) {
      if (name === "workspaces") return workspaces;
      if (name === "sessions") return sessions;
      if (name === "slots") return slots;
      return undefined;
    },
  });
  assert.deepEqual(workspaces.list.getSnapshot().items.map((ws) => ws.workspaceId), ["b", "c", "a"]);
});
