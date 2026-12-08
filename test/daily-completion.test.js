import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import { startDailyCompletionTracking } from "../src/content/daily-completion.js";
import { MESSAGE_TYPES, STORAGE_KEYS } from "../src/shared/constants.js";
import { dailyCompletionRule } from "../src/shared/daily-completion.js";
import { createDefaultData } from "../src/shared/storage.js";
import { getDailyStatus } from "../src/shared/validation.js";

const neopets = "https://www.neopets.com";
const settle = () => new Promise((resolve) => setImmediate(resolve));
const begin = MESSAGE_TYPES.beginDailyCompletion;
const record = MESSAGE_TYPES.recordDailyCompletion;

function observeFixture(path, html, navigationType = "navigate") {
  const { document } = parseHTML(html);
  const messages = [];
  const announcements = [];
  let handler;
  let mutation;
  document.addEventListener = (_type, callback) => {
    handler = callback;
  };
  document.removeEventListener = () => {
    handler = null;
  };
  const stop = startDailyCompletionTracking({
    page: {
      document,
      location: { href: `${neopets}${path}` },
      performance: { getEntriesByType: () => [{ type: navigationType }] },
      MutationObserver: class {
        constructor(callback) {
          mutation = callback;
        }
        observe() {}
        disconnect() {
          mutation = null;
        }
      },
      setTimeout: () => 1,
      clearTimeout: () => undefined,
    },
    send: async ({ type }) => {
      messages.push(type);
      return type === record ? { ok: true, itemName: "Test daily" } : { ok: true };
    },
    onTracked: (message) => announcements.push(message),
  });
  return {
    messages,
    announcements,
    stop,
    click: (selector, isTrusted = true) =>
      handler?.({ target: document.querySelector(selector), isTrusted }),
    change: (selector, text) => {
      document.querySelector(selector).textContent = text;
      mutation?.();
    },
  };
}

test("opening an auto-tracked daily or clicking another control does not start a cooldown", () => {
  const fixture = observeFixture(
    "/prehistoric/omelette.phtml",
    '<div id="GiantOmeletteContent"><button id="grab">Grab some Omelette</button><button id="help">Help</button><p></p></div>',
  );
  fixture.click("#help");
  fixture.click("#grab", false);
  fixture.change("p", "You manage to take a slice!");
  assert.deepEqual(fixture.messages, []);
  fixture.stop();
});

test("a trusted action waits for confirmed in-page success and records it only once", async () => {
  const fixture = observeFixture(
    "/prehistoric/omelette.phtml",
    '<div id="GiantOmeletteContent"><button>Grab some Omelette</button><p></p></div>',
  );
  fixture.click("button");
  fixture.change("p", "The omelette has been eaten. Come back later!");
  assert.deepEqual(fixture.messages, [begin]);
  fixture.change("p", "You manage to take a slice!");
  fixture.change("p", "You manage to take a slice!!!");
  await settle();
  assert.deepEqual(fixture.messages, [begin, record]);
  assert.deepEqual(fixture.announcements, ["Test daily"]);
  fixture.stop();
});

test("a full-page claim result is reported on navigation but not replayed on reload or history restoration", () => {
  const path = "/jelly/jelly.phtml";
  const result =
    '<div id="container__2020"><p>You take some Chocolate Jelly!!! Congratulations!</p></div>';
  assert.deepEqual(observeFixture(path, result).messages, [record]);
  assert.deepEqual(observeFixture(path, result, "reload").messages, []);
  assert.deepEqual(observeFixture(path, result, "back_forward").messages, []);
  assert.deepEqual(
    observeFixture(
      path,
      '<div id="container__2020">NO! You cannot take more than one jelly per day!</div>',
    ).messages,
    [],
  );
});

test("the Advent Calendar waits for the official claim button to switch to the prize view", async () => {
  const fixture = observeFixture(
    "/winter/adventcalendar.phtml",
    '<button id="adventCollectButton">Collect My Prize!!!</button><div id="bonus">Bonus prize</div>',
  );
  fixture.click("#adventCollectButton");
  fixture.change("#bonus", "A prize from Reina");
  assert.deepEqual(fixture.messages, [begin]);
  fixture.change("#adventCollectButton", "View Today’s Prize");
  await settle();
  assert.deepEqual(fixture.messages, [begin, record]);
});

test("completion rules recognize the first-party healing and cannon outcomes on their exact pages", () => {
  const springs = dailyCompletionRule(`${neopets}/faerieland/springs.phtml`);
  assert.match("All of your Neopets gain fifteen hit points.", springs.result);
  assert.match("An elixir appears in her hand. She hands it to you...", springs.result);
  assert.doesNotMatch("Please wait before your pets can be healed again.", springs.result);
  const anchor = dailyCompletionRule(`${neopets}/pirates/anchormanagement.phtml`);
  assert.match("The krawken leaves behind: a Dubloon", anchor.result);
  assert.doesNotMatch("Do ye see somethin' in the sea?", anchor.result);
  assert.equal(dailyCompletionRule("https://example.com/faerieland/springs.phtml"), null);
  assert.equal(dailyCompletionRule(`${neopets}/inventory.phtml`), null);
});

function memoryStorage(initial = {}) {
  const values = structuredClone(initial);
  return {
    get: async (keys) => {
      const requested = keys === null ? Object.keys(values) : [keys].flat();
      return Object.fromEntries(requested.map((key) => [key, structuredClone(values[key])]));
    },
    set: async (patch) => Object.assign(values, structuredClone(patch)),
    remove: async (keys) => {
      for (const key of [keys].flat()) delete values[key];
    },
  };
}

test("the background records a confirmed claim once and starts the existing timer", async () => {
  const previousChrome = globalThis.chrome;
  const local = memoryStorage({ [STORAGE_KEYS.data]: createDefaultData() });
  let onMessage;
  globalThis.chrome = {
    runtime: {
      id: "extension",
      onMessage: {
        addListener: (listener) => {
          onMessage = listener;
        },
      },
      onStartup: { addListener() {} },
      onInstalled: { addListener() {} },
    },
    storage: { local, session: memoryStorage() },
  };
  try {
    await import("../src/background.js");
    const url = `${neopets}/faerieland/springs.phtml`;
    const sender = { id: "extension", frameId: 0, url, tab: { id: 1, url } };
    const send = (type, from = sender) =>
      new Promise((resolve) => onMessage({ type }, from, resolve));
    assert.deepEqual(await send(record), { ok: true });
    assert.equal((await send(begin, { ...sender, frameId: 2 })).ok, false);
    assert.deepEqual(await send(begin), { ok: true });
    assert.deepEqual(await send(record, { ...sender, tab: { id: 2, url } }), { ok: true });
    const results = await Promise.all([send(record), send(record)]);
    assert.deepEqual(results, [{ ok: true, itemName: "Healing Springs" }, { ok: true }]);
    const data = (await local.get(STORAGE_KEYS.data))[STORAGE_KEYS.data];
    const item = data.groups
      .flatMap((group) => group.items)
      .find(({ url: itemUrl }) => itemUrl === url);
    const { lastCompleted } = data.state[item.id];
    assert.equal(
      getDailyStatus(item, data.state[item.id], lastCompleted).availableAt,
      lastCompleted + 30 * 60_000,
    );
    assert.equal(data.history.length, 1);
    assert.equal(data.settings.enabled, true);
  } finally {
    globalThis.chrome = previousChrome;
  }
});
