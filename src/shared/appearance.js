import { element } from "./dom.js";

export function applyAppearance(node, settings) {
  node.dataset.theme = settings.theme;
  node.dataset.density = settings.density;
}

export function showThemedDialog(dialog, settings) {
  const previousFocus = document.activeElement;
  applyAppearance(dialog, settings);
  const heading = dialog.querySelector("h2");
  if (heading) {
    heading.id ||= `na-dialog-${crypto.randomUUID()}`;
    dialog.setAttribute("aria-labelledby", heading.id);
  }
  dialog.addEventListener(
    "close",
    () => {
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      else document.getElementById("neopian-assistant-root")?.focus({ preventScroll: true });
    },
    { once: true },
  );
  dialog.showModal();
}

export function createToolHeading(title, context, dryRun) {
  const badge = element("span", { className: "na-mode-badge" });
  const update = () => {
    badge.textContent = dryRun.checked ? "Dry run" : "Live mode";
    badge.dataset.live = String(!dryRun.checked);
  };
  dryRun.addEventListener("change", update);
  update();
  return element("div", { className: "na-section-heading" }, [
    element("h2", { text: title }),
    element("div", { className: "na-tool-context" }, [element("span", { text: context }), badge]),
  ]);
}

export function configureTool(panel, { label = "Settings", summary, open, onToggle }) {
  const disclosure = element("details", { className: "na-configure", open });
  disclosure.append(
    element("summary", {}, [
      element("strong", { text: label }),
      element("span", { className: "na-configure__summary", text: summary }),
    ]),
    panel,
  );
  disclosure.addEventListener("toggle", () => onToggle(disclosure.open));
  return element("div", { className: "na-tool-configuration" }, disclosure);
}

export function toolSetupButton(configuration, control, label) {
  return element("button", {
    type: "button",
    className: "na-button na-button--secondary",
    text: label,
    onClick: () => {
      configuration.querySelector("details").open = true;
      control.focus();
    },
  });
}

export function moveToolNotes(container, configuration) {
  const notes = [...container.querySelectorAll(":scope > .na-notice")].filter(
    (node) =>
      node.classList.contains("na-notice--warning") || /Monitoring is/.test(node.textContent),
  );
  if (!notes.length) return;
  const disclosure = element("details", { className: "na-operation-details" }, [
    element("summary", { text: "How this tool works" }),
    ...notes,
  ]);
  configuration.querySelector("details").append(disclosure);
}

export function enhanceReviewDialog(dialog) {
  const summary = dialog.querySelector(".na-operation-summary");
  if (!summary) return;
  const technical = [...summary.children].filter((row) =>
    /operation|review|object|fingerprint|listing id/i.test(
      row.querySelector("dt")?.textContent ?? "",
    ),
  );
  if (technical.length) {
    const details = element("details", { className: "na-operation-details" }, [
      element("summary", { text: "Operation details" }),
      element("dl", { className: "na-operation-summary" }, technical),
    ]);
    summary.after(details);
  }
}
