import { applyAppearance } from "../shared/appearance.js";
import { BRAND } from "../shared/constants.js";
import { element, icon, setStatus } from "../shared/dom.js";
import { loadAppData, updateSettings } from "../shared/storage.js";
import { dashboardSectionForUrl } from "../shared/dashboard-context.js";
import { isAllowedNeopetsPageUrl } from "../shared/validation.js";

function describePage(section, settings) {
  if (!section) return ["Current page", "Open Neopets to get started", "Open Neopets"];
  if (!settings.enabled) return ["Neopets", "Assistant is paused", "Enable assistant"];
  return {
    dailies: ["Neopets", "Your Dailies", "Open Dailies"],
    mainShop: ["Kauvara’s Magic Shop", "Your watchlist", "Open watchlist"],
    pricing: ["Your shop stock", "Auto Pricing", "Open Auto Pricing"],
    buying: ["Shop Wizard", "Your watchlist", "Open watchlist"],
  }[section];
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

async function render() {
  const app = document.getElementById("app");
  try {
    const [data, tab] = await Promise.all([loadAppData(), getActiveTab()]);
    applyAppearance(document.documentElement, data.settings);
    const section = isAllowedNeopetsPageUrl(tab?.url) ? dashboardSectionForUrl(tab.url) : null;
    const enabled = element("input", { type: "checkbox", checked: data.settings.enabled });
    const status = element("div", {
      className: "ui-status",
      role: "status",
      ariaLive: "polite",
    });

    const saveEnabled = async (nextEnabled) => {
      if (enabled.disabled) return;
      enabled.disabled = true;
      primary.disabled = true;
      try {
        const saved = await updateSettings({ enabled: nextEnabled });
        data.settings = saved.settings;
        updateContext();
        setStatus(
          status,
          enabled.checked ? "Neopian Assistant enabled." : "Neopian Assistant disabled.",
          "success",
        );
      } catch {
        updateContext();
        setStatus(status, "The enabled setting could not be saved.", "error");
      } finally {
        enabled.disabled = false;
        primary.disabled = false;
      }
    };
    enabled.addEventListener("change", () => saveEnabled(enabled.checked));

    const primary = element("button", {
      type: "button",
      className: "ui-button ui-button--primary ui-button--wide",
    });
    primary.addEventListener("click", async () => {
      if (section && !data.settings.enabled) {
        await saveEnabled(true);
        return;
      }
      primary.disabled = true;
      try {
        if (section && Number.isInteger(tab.id)) {
          const response = await chrome.tabs.sendMessage(tab.id, {
            type: "ui.focusDashboard",
            section,
          });
          if (!response?.ok) throw new Error("Dashboard unavailable");
          window.close();
        } else {
          await chrome.tabs.create({ url: "https://www.neopets.com/" });
          window.close();
        }
      } catch {
        setStatus(status, "Reload the Neopets page to activate the dashboard.", "error");
        primary.disabled = false;
      }
    });

    const settingsButton = element(
      "button",
      {
        type: "button",
        className: "ui-button ui-button--secondary",
        onClick: () => chrome.runtime.openOptionsPage(),
      },
      [icon("gear"), "Settings"],
    );
    const pageCopy = element("p", { className: "popup-context" });
    const taskHeading = element("h2");
    const switchLabel = element("span", { className: "popup-power-label" });
    function updateContext() {
      const [context, heading, action] = describePage(section, data.settings);
      pageCopy.textContent = context;
      taskHeading.textContent = heading;
      primary.textContent = action;
      enabled.checked = data.settings.enabled;
      switchLabel.textContent = data.settings.enabled ? "Assistant on" : "Assistant off";
    }
    updateContext();

    app.replaceChildren(
      element("header", { className: "ui-brand" }, [
        element("img", { src: "../icons/icon32.png", width: 26, height: 26, alt: "" }),
        element("h1", { text: BRAND.name }),
      ]),
      element("section", { className: "popup-task" }, [pageCopy, taskHeading, primary, status]),
      element("div", { className: "popup-utilities" }, [
        settingsButton,
        element("label", { className: "ui-switch", ariaLabel: "Enable Neopian Assistant" }, [
          switchLabel,
          enabled,
          element("span", { className: "ui-switch__track" }),
        ]),
      ]),
      element("footer", { className: "popup-footer", text: BRAND.disclaimer }),
    );
    app.setAttribute("aria-busy", "false");
  } catch {
    app.replaceChildren(
      element("section", { className: "popup-failure", role: "alert" }, [
        icon("info"),
        element("h1", { text: "Neopian Assistant could not start" }),
        element("p", { text: "Reload the extension and try again. No settings were changed." }),
      ]),
    );
    app.setAttribute("aria-busy", "false");
  }
}

void render();
