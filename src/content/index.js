import { STORAGE_KEYS } from "../shared/constants.js";
import { areAppDataEquivalent, loadAppData, sanitizeAppData } from "../shared/storage.js";
import { dashboardSectionForUrl } from "../shared/dashboard-context.js";
import { isKauvaraHaggleUrl, isKauvaraMagicShopUrl } from "../shared/validation.js";
import { NeopianAssistantApp } from "./app.js";
import { startDailyCompletionTracking } from "./daily-completion.js";
import { claimInitialization, releaseInitialization } from "./lifecycle.js";
import { continueMainShopPurchase } from "./main-shop-purchase-flow.js";

export function startDashboard({
  page = window,
  extension = chrome,
  load = loadAppData,
  createApp = (data) => new NeopianAssistantApp(data),
  resumePurchase = continueMainShopPurchase,
} = {}) {
  if (!claimInitialization(page)) return;
  let app = null;
  let section = dashboardSectionForUrl(page.location?.href);
  let manuallyClosed = false;
  let generation = 0;
  let listening = false;
  let activation = 0;
  let stopDailyTracking = null;

  const unmount = () => {
    if (!app) return;
    manuallyClosed = app.closedForPage;
    section = app.activeTab;
    app.cleanup();
    app.root?.remove();
    app = null;
  };

  const apply = (data) => {
    // Claim updates refresh visible cooldowns without replacing the current tool or its controls.
    if (
      app &&
      areAppDataEquivalent({ ...data, state: app.data.state, history: app.data.history }, app.data)
    ) {
      app.data.state = data.state;
      app.data.history = data.history;
      app.refreshVisibleStatus?.();
      return;
    }
    unmount();
    if (!data.settings.enabled) return;
    app = createApp(data);
    app.activeTab = section;
    app.closedForPage = manuallyClosed;
    if (!manuallyClosed) app.mount();
  };

  const handleStorageChange = (changes, areaName) => {
    if (areaName !== "local" || !changes[STORAGE_KEYS.data]) return;
    ++generation; // A newer event must win over a pending initial or restoration read.
    try {
      apply(sanitizeAppData(changes[STORAGE_KEYS.data].newValue));
    } catch {
      console.warn("Neopian Assistant could not apply updated settings.");
    }
  };

  const handleRuntimeMessage = (message, sender, sendResponse) => {
    if (sender.id !== extension.runtime.id || message?.type !== "ui.focusDashboard") return false;
    if (!app) {
      sendResponse({ ok: false });
      return false;
    }
    try {
      if (!app.root?.isConnected) {
        manuallyClosed = false;
        app.closedForPage = false;
        app.mount();
      }
      const requestedSection = dashboardSectionForUrl(page.location?.href);
      if (message.section === requestedSection && app.activeTab !== requestedSection) {
        app.switchTab(requestedSection);
      }
      if (app.data.settings.panel.minimized) {
        void app.toggleMinimized().catch(() => {
          app?.announce("The expanded state could not be saved.", "error");
        });
      }
      app.root.focus({ preventScroll: true });
      if (!page.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        app.root.animate?.(
          [
            { boxShadow: "0 18px 52px rgb(15 23 42 / 22%)" },
            { boxShadow: "0 0 0 4px rgb(37 99 235 / 32%), 0 18px 52px rgb(15 23 42 / 22%)" },
            { boxShadow: "0 18px 52px rgb(15 23 42 / 22%)" },
          ],
          { duration: 500 },
        );
      }
      sendResponse({ ok: true });
    } catch {
      sendResponse({ ok: false });
    }
    return false;
  };

  async function activate({ initial = false } = {}) {
    if (listening) return;
    listening = true;
    extension.storage.onChanged.addListener(handleStorageChange);
    extension.runtime.onMessage.addListener(handleRuntimeMessage);
    stopDailyTracking = startDailyCompletionTracking({
      page,
      send: (message) => extension.runtime.sendMessage(message),
      onTracked: (name) => app?.announce(`${name} claim tracked automatically.`, "success"),
    });
    const currentActivation = ++activation;
    const version = ++generation;
    try {
      const data = await load();
      if (!listening || currentActivation !== activation) return;
      if (version === generation) apply(data);
      const url = page.location?.href;
      if (
        initial &&
        app?.data.settings.enabled &&
        (isKauvaraMagicShopUrl(url) || isKauvaraHaggleUrl(url))
      ) {
        void resumePurchase().catch(() => {
          console.warn("Neopian Assistant could not resume the pending MS Autobuy purchase.");
        });
      }
    } catch {
      if (listening && currentActivation === activation && version === generation) {
        console.warn("Neopian Assistant could not initialize on this page.");
      }
    }
  }

  const handlePageShow = (event) => {
    if (event.persisted) void activate();
  };
  const handlePageHide = (event) => {
    ++generation;
    listening = false;
    extension.storage.onChanged.removeListener(handleStorageChange);
    extension.runtime.onMessage.removeListener(handleRuntimeMessage);
    stopDailyTracking?.();
    stopDailyTracking = null;
    unmount();
    if (!event.persisted) {
      page.removeEventListener("pagehide", handlePageHide);
      page.removeEventListener("pageshow", handlePageShow);
      releaseInitialization(page);
    }
  };
  page.addEventListener("pagehide", handlePageHide);
  page.addEventListener("pageshow", handlePageShow);
  void activate({ initial: true });
}

if (typeof window !== "undefined" && typeof chrome !== "undefined") startDashboard();
