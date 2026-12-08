import assert from "node:assert/strict";
import test from "node:test";
import { createDefaultData } from "../src/shared/storage.js";
import { STORAGE_KEYS } from "../src/shared/constants.js";

test("disabled startup still registers listeners so later settings can mount the dashboard", async () => {
  const data = createDefaultData();
  data.settings.enabled = false;
  const registered = { storage: null, runtime: null, pagehide: null };
  const previousChrome = globalThis.chrome;
  const previousWindow = globalThis.window;
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => ({ [STORAGE_KEYS.data]: data }),
        set: async () => undefined,
      },
      onChanged: {
        addListener: (listener) => {
          registered.storage = listener;
        },
        removeListener: () => undefined,
      },
    },
    runtime: {
      id: "test-extension",
      onMessage: {
        addListener: (listener) => {
          registered.runtime = listener;
        },
        removeListener: () => undefined,
      },
    },
  };
  globalThis.window = {
    addEventListener: (type, listener) => {
      if (type === "pagehide") registered.pagehide = listener;
    },
  };
  try {
    await import(`../src/content/index.js?disabled-startup=${Date.now()}`);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(typeof registered.storage, "function");
    assert.equal(typeof registered.runtime, "function");
    assert.equal(typeof registered.pagehide, "function");
  } finally {
    globalThis.chrome = previousChrome;
    globalThis.window = previousWindow;
  }
});

const { startDashboard } = await import("../src/content/index.js");

const settle = () => new Promise((resolve) => setImmediate(resolve));

function harness(load, url = "https://www.neopets.com/shops/wizard.phtml") {
  const listeners = new Map();
  const page = {
    location: { href: url },
    matchMedia: () => ({ matches: true }),
    addEventListener: (type, handler) => listeners.set(type, handler),
    removeEventListener: (type) => listeners.delete(type),
  };
  const listenersFor = () => {
    const listeners = new Set();
    return {
      addListener: (handler) => listeners.add(handler),
      removeListener: (handler) => listeners.delete(handler),
      listeners,
    };
  };
  const storage = listenersFor();
  const runtime = listenersFor();
  const apps = [];
  let resumes = 0;
  const extension = {
    storage: { onChanged: storage },
    runtime: { id: "test", onMessage: runtime },
  };
  startDashboard({
    page,
    extension,
    load,
    resumePurchase: async () => {
      resumes++;
    },
    createApp: (data) => {
      const app = {
        data,
        mounts: 0,
        cleanups: 0,
        dailyRefreshes: 0,
        refreshVisibleStatus() {
          this.dailyRefreshes++;
        },
        cleanup() {
          this.cleanups++;
        },
        mount() {
          this.mounts++;
          this.root = {
            isConnected: true,
            focus() {},
            remove() {
              this.isConnected = false;
            },
          };
        },
      };
      apps.push(app);
      return app;
    },
  });
  return {
    page,
    apps,
    storage,
    runtime,
    resumes: () => resumes,
    emit: (type, persisted) => listeners.get(type)?.({ persisted }),
    save: (data) => {
      for (const fn of storage.listeners) fn({ [STORAGE_KEYS.data]: { newValue: data } }, "local");
    },
    focus: () => {
      let result;
      for (const fn of runtime.listeners)
        fn({ type: "ui.focusDashboard" }, { id: "test" }, (r) => {
          result = r;
        });
      return result;
    },
  };
}

test("restoring a cached page remounts once without replaying purchase startup", async () => {
  const data = createDefaultData();
  const h = harness(async () => data, "https://www.neopets.com/objects.phtml?type=shop&obj_type=2");
  await settle();
  assert.equal(h.apps[0].activeTab, "mainShop");
  assert.equal(h.resumes(), 1);
  h.apps[0].activeTab = "dailies";
  h.emit("pagehide", true);
  assert.equal(h.apps[0].cleanups, 1);
  assert.equal(h.storage.listeners.size, 0);
  h.emit("pageshow", true);
  h.emit("pageshow", true);
  await settle();
  assert.equal(h.apps.length, 2);
  assert.equal(h.apps[1].activeTab, "dailies");
  assert.equal(h.resumes(), 1);
  assert.deepEqual(h.focus(), { ok: true });
  h.emit("pagehide", false);
  assert.equal(h.runtime.listeners.size, 0);
});

test("new settings win an in-flight startup read", async () => {
  let finish;
  const h = harness(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const data = createDefaultData();
  data.settings.theme = "dark";
  h.save(data);
  finish(createDefaultData());
  await settle();
  assert.equal(h.apps.length, 1);
  assert.equal(h.apps[0].data.settings.theme, "dark");
  assert.equal(h.apps[0].activeTab, "buying");
});

test("a manually closed dashboard stays closed across settings saves and reopens from the popup", async () => {
  const h = harness(async () => createDefaultData());
  await settle();
  h.apps[0].closedForPage = true;
  h.apps[0].root.remove();
  const data = createDefaultData();
  data.settings.theme = "dark";
  h.save(data);
  assert.equal(h.apps[1].mounts, 0);
  assert.deepEqual(h.focus(), { ok: true });
  assert.equal(h.apps[1].mounts, 1);
  assert.equal(h.apps[1].closedForPage, false);
});

test("the extension can be disabled while cached and reads current settings on return", async () => {
  let data = createDefaultData();
  const h = harness(async () => data, "https://www.neopets.com/market.phtml?type=your");
  await settle();
  assert.equal(h.apps[0].activeTab, "pricing");
  h.emit("pagehide", true);
  data = createDefaultData();
  data.settings.enabled = false;
  h.emit("pageshow", true);
  await settle();
  assert.equal(h.apps.length, 1);
  assert.deepEqual(h.focus(), { ok: false });
  h.save(createDefaultData());
  assert.deepEqual(h.focus(), { ok: true });
  assert.equal(h.apps[1].activeTab, "pricing");
});

test("cooldown changes update the current dashboard without remounting it", async () => {
  const data = createDefaultData();
  const h = harness(async () => structuredClone(data));
  await settle();
  const item = data.groups[0].items[0];
  const timestamp = Date.now();
  data.state[item.id] = { completed: 1, lastCompleted: timestamp, dateKey: "2026-12-08" };
  data.history.push({ itemId: item.id, timestamp });
  h.save(data);
  assert.equal(h.apps.length, 1);
  assert.equal(h.apps[0].cleanups, 0);
  assert.equal(h.apps[0].dailyRefreshes, 1);
  assert.equal(h.apps[0].data.state[item.id].lastCompleted, timestamp);
});
