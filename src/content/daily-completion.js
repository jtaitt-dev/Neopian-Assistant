import { MESSAGE_TYPES } from "../shared/constants.js";
import { DAILY_COMPLETION_TIMEOUT_MS, dailyCompletionRule } from "../shared/daily-completion.js";

export function startDailyCompletionTracking({ page, send, onTracked }) {
  const rule = dailyCompletionRule(page.location?.href);
  const document = page.document;
  const region = rule && document?.querySelector(rule.region);
  if (!region) return null;

  let observer;
  let timeout;
  let stopped = false;
  const stopWatching = () => {
    observer?.disconnect();
    observer = null;
    page.clearTimeout(timeout);
  };
  const hasResult = () => rule.result.test((region.innerText ?? "").replace(/\s+/g, " ").trim());
  const report = async () => {
    stopWatching();
    try {
      const response = await send({ type: MESSAGE_TYPES.recordDailyCompletion });
      if (!stopped && response?.ok && response.itemName) onTracked(response.itemName);
    } catch {
      // The manual claim control remains available if storage or the worker is unavailable.
    }
  };

  const handleClick = (event) => {
    if (!event.isTrusted || observer) return;
    const control = event.target?.closest?.(rule.control);
    if (!control || !region.contains(control) || control.disabled || hasResult()) return;
    const label =
      control.value ||
      control.getAttribute("aria-label") ||
      control.getAttribute("alt") ||
      control.textContent;
    if (rule.label && !rule.label.test(label.trim())) return;

    let attempt;
    try {
      attempt = send({ type: MESSAGE_TYPES.beginDailyCompletion });
    } catch {
      return;
    }
    observer = new page.MutationObserver(() => {
      if (!hasResult()) return;
      stopWatching();
      void attempt
        .then((response) => {
          if (!stopped && response?.ok) return report();
        })
        .catch(() => undefined);
    });
    observer.observe(region, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
    timeout = page.setTimeout(stopWatching, DAILY_COMPLETION_TIMEOUT_MS);
    void attempt
      .then((response) => {
        if (!response?.ok) stopWatching();
      })
      .catch(() => stopWatching());
  };
  document.addEventListener("click", handleClick, true);

  // A new document can be the response to a first-party form submission.
  const navigationType = page.performance.getEntriesByType("navigation")[0]?.type;
  if (navigationType === "navigate" && hasResult()) void report();

  return () => {
    stopped = true;
    stopWatching();
    document.removeEventListener("click", handleClick, true);
  };
}
