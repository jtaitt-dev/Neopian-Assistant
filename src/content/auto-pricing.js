import { BRAND, MESSAGE_TYPES, SHOP_LIMITS } from "../shared/constants.js";
import {
  configureTool,
  createToolHeading,
  enhanceReviewDialog,
  moveToolNotes,
  showThemedDialog,
  toolSetupButton,
} from "../shared/appearance.js";
import { element, icon, labeledControl, setStatus } from "../shared/dom.js";
import { calculateSuggestedPrice, isOwnShopStockUrl } from "../shared/validation.js";
import { createTextFingerprint } from "../shared/pricing-operations.js";
import { fetchWizardHtml } from "./wizard-client.js";
import { loadHydratedShopStockHtml, submitShopUpdate } from "./shop-client.js";
import {
  extractAccountContext,
  extractShopRows,
  parseWizardResponse,
  verifyAppliedPrices,
  verifyFreshShopState,
} from "./shop-parser.js";

function formatPrice(value) {
  return Number.isSafeInteger(value) ? `${value.toLocaleString()} NP` : "—";
}

export function priceReviewFlag(current, suggested) {
  if (!Number.isSafeInteger(suggested) || suggested === current) return "";
  if (current === 0) return "Would list item";
  const reduction = (current - suggested) / current;
  return reduction >= 0.5 ? `${Math.floor(reduction * 100)}% reduction` : "";
}

function createNumberInput(value, minimum, maximum) {
  return element("input", {
    type: "number",
    value,
    min: minimum,
    max: maximum,
    step: 1,
    inputMode: "numeric",
  });
}

export class AutoPricingController {
  constructor({ data, save, announce }) {
    this.data = data;
    this.save = save;
    this.announce = announce;
    this.container = null;
    this.results = [];
    this.stockRows = [];
    this.running = false;
    this.cancelled = false;
    this.runId = null;
    this.status = null;
    this.progress = null;
    this.resultList = null;
    this.reviewButton = null;
    this.lookupController = null;
    this.dialog = null;
    this.configOpen = undefined;
  }

  get settings() {
    return this.data.settings.autoPricing;
  }

  configurationSummary() {
    const rule =
      this.settings.rule === "match"
        ? "Match lowest"
        : this.settings.rule === "undercut"
          ? "Undercut"
          : "Above lowest";
    return `${rule} · ${this.settings.amount.toLocaleString()} NP · ${this.settings.requestIntervalMs / 1000}s lookups`;
  }

  async saveSettings() {
    await this.save();
    this.announce("Auto Pricing settings saved.", "success");
    const summary = this.container?.querySelector(".na-configure__summary");
    if (summary) summary.textContent = this.configurationSummary();
  }

  render(container) {
    this.container = container;
    container.replaceChildren();

    const enabled = element("input", { type: "checkbox", checked: this.settings.enabled });
    enabled.addEventListener("change", async () => {
      this.settings.enabled = enabled.checked;
      await this.saveSettings();
      this.render(container);
    });

    const dryRun = element("input", { type: "checkbox", checked: this.settings.dryRun });
    dryRun.addEventListener("change", async () => {
      this.settings.dryRun = dryRun.checked;
      await this.saveSettings();
    });

    const rule = element("select", { value: this.settings.rule }, [
      element("option", { value: "undercut", text: "Undercut lowest" }),
      element("option", { value: "match", text: "Match lowest" }),
      element("option", { value: "overcut", text: "Price above lowest" }),
    ]);
    rule.value = this.settings.rule;
    rule.addEventListener("change", async () => {
      this.settings.rule = rule.value;
      await this.saveSettings();
      this.recalculateResults();
    });

    const amount = createNumberInput(this.settings.amount, 0, SHOP_LIMITS.maxPrice);
    const floor = createNumberInput(this.settings.floor, 1, SHOP_LIMITS.maxPrice);
    const maxItems = createNumberInput(this.settings.maxItems, 1, SHOP_LIMITS.maxItemsPerRun);
    const requestInterval = createNumberInput(
      Math.round(this.settings.requestIntervalMs / 1000),
      Math.ceil(SHOP_LIMITS.minLookupIntervalMs / 1000),
      Math.floor(SHOP_LIMITS.maxLookupIntervalMs / 1000),
    );

    const readNumbers = () => {
      this.settings.amount = Math.min(
        SHOP_LIMITS.maxPrice,
        Math.max(0, Number.parseInt(amount.value, 10) || 0),
      );
      this.settings.floor = Math.min(
        SHOP_LIMITS.maxPrice,
        Math.max(1, Number.parseInt(floor.value, 10) || 1),
      );
      this.settings.maxItems = Math.min(
        SHOP_LIMITS.maxItemsPerRun,
        Math.max(1, Number.parseInt(maxItems.value, 10) || 1),
      );
      this.settings.requestIntervalMs = Math.min(
        SHOP_LIMITS.maxLookupIntervalMs,
        Math.max(
          SHOP_LIMITS.minLookupIntervalMs,
          (Number.parseInt(requestInterval.value, 10) || 6) * 1000,
        ),
      );
      amount.value = this.settings.amount;
      floor.value = this.settings.floor;
      maxItems.value = this.settings.maxItems;
      requestInterval.value = Math.round(this.settings.requestIntervalMs / 1000);
    };
    const saveNumbers = async () => {
      if (this.running) return;
      readNumbers();
      try {
        await this.saveSettings();
        this.recalculateResults();
      } catch {
        this.announce("Auto Pricing settings could not be saved.", "error");
      }
    };
    for (const control of [amount, floor, maxItems, requestInterval]) {
      control.addEventListener("change", saveNumbers);
    }
    this.scanSettingsControls = [enabled, dryRun, rule, amount, floor, maxItems, requestInterval];

    const settingsPanel = element("section", { className: "na-pricing-settings" }, [
      element("div", { className: "na-setting-row" }, [
        element("div", {}, [
          element("strong", { text: "Enable Auto Pricing" }),
          element("span", {
            text: "Off by default. Runs only after you start it on your own shop stock page.",
          }),
        ]),
        element("label", { className: "na-switch", ariaLabel: "Enable Auto Pricing" }, [
          enabled,
          element("span", { className: "na-switch__track" }),
        ]),
      ]),
      element("div", { className: "na-setting-row" }, [
        element("div", {}, [
          element("strong", { text: "Dry run" }),
          element("span", { text: "Scans and reviews prices without applying changes." }),
        ]),
        element("label", { className: "na-switch", ariaLabel: "Use dry-run mode" }, [
          dryRun,
          element("span", { className: "na-switch__track" }),
        ]),
      ]),
      element("div", { className: "na-field-grid" }, [
        labeledControl("Pricing rule", rule),
        labeledControl("Adjustment (NP)", amount),
        labeledControl("Price floor (NP)", floor),
        labeledControl("Maximum changed items", maxItems, `1–${SHOP_LIMITS.maxItemsPerRun}`),
        labeledControl(
          "Seconds between lookups",
          requestInterval,
          `${SHOP_LIMITS.minLookupIntervalMs / 1000}–${SHOP_LIMITS.maxLookupIntervalMs / 1000}`,
        ),
      ]),
    ]);

    const policy = element("div", { className: "na-notice na-notice--warning" }, [
      icon("info"),
      element("p", {
        text: "Project-specific approval is recorded by the repository owner. Keep request rates conservative, review every change, and use this feature only within that approval.",
      }),
    ]);

    const onShopPage = isOwnShopStockUrl(window.location.href);
    const destination = element(
      "a",
      {
        className: "na-button na-button--primary",
        href: "https://www.neopets.com/market.phtml?type=your",
      },
      ["Open shop stock", icon("external")],
    );

    const startButton = element(
      "button",
      {
        className: "na-button na-button--primary",
        type: "button",
        disabled: !this.settings.enabled || !onShopPage,
        onClick: () => this.startScan(readNumbers),
      },
      [icon("search"), "Scan prices"],
    );
    const cancelButton = element(
      "button",
      {
        className: "na-button na-button--secondary",
        type: "button",
        hidden: true,
        onClick: () => this.cancelScan(),
      },
      [icon("close"), "Cancel"],
    );
    this.progress = element("progress", {
      className: "na-progress",
      value: 0,
      max: 1,
      hidden: true,
    });
    this.status = element("div", {
      className: "na-status",
      role: "status",
      ariaLive: "polite",
      text: onShopPage && !this.settings.enabled ? "Auto Pricing is disabled." : "",
    });
    this.resultList = element("div", { className: "na-pricing-results" });
    this.reviewButton = element(
      "button",
      {
        className: "na-button na-button--primary",
        type: "button",
        hidden: true,
        onClick: () => this.reviewChanges(),
      },
      [icon("check"), "Review price changes"],
    );

    this.startButton = startButton;
    this.cancelButton = cancelButton;
    const configuration = configureTool(settingsPanel, {
      summary: this.configurationSummary(),
      open: this.configOpen ?? false,
      onToggle: (open) => {
        this.configOpen = open;
      },
    });
    const actions = element("div", { className: "na-action-row" }, [
      !onShopPage
        ? destination
        : this.settings.enabled
          ? startButton
          : toolSetupButton(configuration, enabled, "Set up Auto Pricing"),
      cancelButton,
    ]);
    this.reviewCount = element("span", { ariaLive: "polite" });
    this.reviewFooter = element("div", { className: "na-pricing-decision", hidden: true }, [
      this.reviewCount,
      this.reviewButton,
    ]);
    this.recoveryLink = element("a", {
      className: "na-button na-button--secondary",
      href: "https://www.neopets.com/market.phtml?type=your",
      hidden: true,
      text: "Check shop stock",
    });
    container.append(
      createToolHeading("Auto Pricing", "Your shop stock", dryRun),
      actions,
      configuration,
      policy,
      this.progress,
      this.status,
      this.recoveryLink,
      this.resultList,
      this.reviewFooter,
    );
    moveToolNotes(container, configuration);
  }

  async send(message) {
    const response = await chrome.runtime.sendMessage(message);
    if (!response?.ok)
      throw new Error(response?.error || "The extension did not return a valid response.");
    return response;
  }

  async startScan(readNumbers) {
    if (this.running || !this.settings.enabled) return;
    if (!isOwnShopStockUrl(window.location.href)) {
      setStatus(this.status, "Auto Pricing can only run on your own shop stock page.", "error");
      return;
    }
    const accountContext = extractAccountContext(document);
    if (!accountContext) {
      setStatus(
        this.status,
        "The current Neopets account could not be identified. No requests were made.",
        "error",
      );
      return;
    }
    this.stockRows = extractShopRows(document);
    if (this.stockRows.length === 0) {
      setStatus(this.status, "No valid shop stock rows were found on this page.", "error");
      return;
    }

    readNumbers();
    this.running = true;
    this.cancelled = false;
    this.runId = crypto.randomUUID();
    this.results = [];
    this.resultList.replaceChildren();
    this.reviewButton.hidden = true;
    this.reviewFooter.hidden = true;
    this.recoveryLink.hidden = true;
    this.startButton.disabled = true;
    this.cancelButton.hidden = false;
    this.progress.hidden = true;
    for (const control of this.scanSettingsControls) control.disabled = true;

    setStatus(this.status, "Saving settings before the scan…", "running");
    try {
      await this.save();
    } catch {
      this.finishScan();
      setStatus(this.status, "Settings could not be saved. No lookups were started.", "error");
      return;
    }

    const candidates = this.stockRows.slice(0, this.settings.maxItems);
    this.progress.hidden = this.cancelled;
    this.progress.max = candidates.length;
    this.progress.value = 0;
    for (let index = 0; index < candidates.length; index += 1) {
      if (this.cancelled) break;
      const row = candidates[index];
      setStatus(
        this.status,
        `Checking ${index + 1} of ${candidates.length}: ${row.name}`,
        "running",
      );
      try {
        await this.send({
          type: MESSAGE_TYPES.lookupPrice,
          runId: this.runId,
          item: { id: row.id, name: row.name },
        });
        if (this.cancelled) break;
        this.lookupController = new AbortController();
        let responseText;
        try {
          responseText = await fetchWizardHtml(row.name, { controller: this.lookupController });
        } finally {
          this.lookupController = null;
        }
        if (this.cancelled) break;
        const parsed = parseWizardResponse(responseText);
        const lowestPrice = parsed.prices[0] ?? null;
        const proposedPrice = calculateSuggestedPrice(lowestPrice, this.settings);
        this.results.push({
          ...row,
          lowestPrice,
          proposedPrice,
          include: parsed.error === null && !priceReviewFlag(row.currentPrice, proposedPrice),
          error: parsed.error,
        });
      } catch (error) {
        if (this.cancelled) break;
        this.results.push({
          ...row,
          lowestPrice: null,
          proposedPrice: row.currentPrice,
          include: false,
          error: error.message,
        });
      }
      this.progress.value = index + 1;
      this.renderResults();
    }

    this.finishScan();
    this.renderResults();
    if (this.cancelled) {
      setStatus(this.status, "Price scan cancelled. No prices were applied.", "warning");
      return;
    }
    const validChanges = this.results.filter(
      (row) => !row.error && row.proposedPrice !== null && row.proposedPrice !== row.currentPrice,
    );
    if (validChanges.length === 0) {
      setStatus(
        this.status,
        "Scan finished, but no valid price changes are ready to review.",
        "warning",
      );
      return;
    }
    setStatus(
      this.status,
      `Scan finished. ${validChanges.length} validated change${validChanges.length === 1 ? " is" : "s are"} ready for review.`,
      "success",
    );
  }

  finishScan() {
    this.running = false;
    this.runId = null;
    this.startButton.disabled = !this.settings.enabled;
    this.cancelButton.hidden = true;
    this.cancelButton.disabled = false;
    for (const control of this.scanSettingsControls) control.disabled = false;
  }

  async cancelScan() {
    if (!this.running || this.cancelled) return;
    this.cancelled = true;
    this.lookupController?.abort("cancelled");
    this.cancelButton.disabled = true;
    try {
      await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.cancelPriceRun, runId: this.runId });
    } catch {
      // Local cancellation still prevents any further lookup in this scan.
    }
  }

  recalculateResults() {
    for (const result of this.results) {
      const previousPrice = result.proposedPrice;
      result.proposedPrice = calculateSuggestedPrice(result.lowestPrice, this.settings);
      if (
        result.proposedPrice === null ||
        (previousPrice !== result.proposedPrice &&
          priceReviewFlag(result.currentPrice, result.proposedPrice))
      )
        result.include = false;
    }
    this.renderResults();
  }

  getChangedResults() {
    return this.results.filter(
      (result) =>
        result.include &&
        Number.isSafeInteger(result.proposedPrice) &&
        result.proposedPrice !== result.currentPrice,
    );
  }

  updateReviewSelection() {
    const selectedCount = this.getChangedResults().length;
    if (this.reviewButton) {
      this.reviewButton.hidden = this.running || this.cancelled || selectedCount === 0;
      this.reviewButton.lastChild.textContent = `Review ${selectedCount} price change${selectedCount === 1 ? "" : "s"}`;
    }
    if (this.reviewFooter) this.reviewFooter.hidden = this.running || this.cancelled;
    if (this.reviewCount) this.reviewCount.textContent = `${selectedCount} selected`;
  }

  renderResults() {
    this.resultList.replaceChildren();
    if (this.results.length === 0) return;
    this.updateReviewSelection();
    const heading = element("div", { className: "na-results-heading" }, [
      element("h3", { text: `Scan results (${this.results.length})` }),
    ]);
    const table = element("table", { className: "na-price-table" });
    const headRow = element("tr", {}, [
      element("th", { scope: "col", ariaLabel: "Include" }),
      element("th", { scope: "col", text: "Item" }),
      element("th", { scope: "col", text: "Current" }),
      element("th", { scope: "col", text: "Suggested" }),
    ]);
    table.append(element("thead", {}, headRow));
    const body = element("tbody");
    this.results.forEach((result, index) => {
      const checkbox = element("input", {
        type: "checkbox",
        checked: result.include,
        disabled: this.running || this.cancelled || result.proposedPrice === null,
        ariaLabel: `Include ${result.name}`,
      });
      checkbox.addEventListener("change", () => {
        this.results[index].include = checkbox.checked;
        this.updateReviewSelection();
      });
      const flag = priceReviewFlag(result.currentPrice, result.proposedPrice);
      const itemCell = element("td", {}, [
        element("strong", { text: result.name }),
        flag ? element("small", { className: "na-price-flag", text: flag }) : null,
        result.error ? element("small", { className: "na-error-text", text: result.error }) : null,
      ]);
      body.append(
        element("tr", { className: result.error ? "na-row-error" : "" }, [
          element("td", {}, checkbox),
          itemCell,
          element("td", {
            text: result.currentPrice === 0 ? "Unlisted" : formatPrice(result.currentPrice),
          }),
          element("td", {}, [
            formatPrice(result.proposedPrice),
            Number.isSafeInteger(result.lowestPrice)
              ? element("small", {
                  className: "na-price-reference",
                  text: `Lowest ${formatPrice(result.lowestPrice)}`,
                })
              : null,
          ]),
        ]),
      );
    });
    table.append(body);
    this.resultList.append(heading, element("div", { className: "na-table-scroll" }, table));
  }

  buildPlan() {
    return {
      accountContext: extractAccountContext(document),
      rows: this.results
        .filter(
          (result) =>
            result.include === true &&
            Number.isSafeInteger(result.proposedPrice) &&
            result.proposedPrice !== result.currentPrice,
        )
        .map((result) => ({ ...result, include: true })),
    };
  }

  async reviewChanges() {
    if (this.running || this.cancelled || !this.settings.enabled) return;
    const plan = this.buildPlan();
    const changedRows = plan.rows.filter((row) => row.include);
    if (!plan.accountContext || changedRows.length === 0) {
      setStatus(this.status, "The account or selected changes are no longer valid.", "error");
      return;
    }
    const operationId = crypto.randomUUID();
    this.openReviewDialog({ plan, changedRows, operationId });
  }

  openReviewDialog({ plan, changedRows, operationId }) {
    if (this.dialog) return;
    const dryRun = this.settings.dryRun;
    const dialog = element("dialog", { className: "na-dialog" });
    this.dialog = dialog;
    const confirmation = element("input", { type: "checkbox" });
    const applyButton = element(
      "button",
      {
        type: "button",
        className: "na-button na-button--primary",
        disabled: true,
      },
      dryRun ? "Finish dry run" : "Apply and verify prices",
    );
    confirmation.addEventListener("change", () => {
      applyButton.disabled = !confirmation.checked;
    });
    const minimum = Math.min(...changedRows.map((row) => row.proposedPrice));
    const maximum = Math.max(...changedRows.map((row) => row.proposedPrice));
    const list = element(
      "ul",
      { className: "na-review-list" },
      changedRows.map((row) =>
        element("li", {}, [
          element("span", { text: row.name }),
          element("strong", {
            text: `${formatPrice(row.currentPrice)} → ${formatPrice(row.proposedPrice)}`,
          }),
        ]),
      ),
    );
    let submitting = false;
    const close = ({ force = false } = {}) => {
      if (submitting && !force) return;
      dialog.close();
    };
    const closeButton = element(
      "button",
      { type: "button", className: "na-icon-button", ariaLabel: "Close", onClick: close },
      icon("close"),
    );
    const cancelButton = element(
      "button",
      { type: "button", className: "na-button na-button--secondary", onClick: close },
      "Cancel",
    );
    const setSubmitting = (value) => {
      submitting = value;
      confirmation.disabled = value;
      closeButton.disabled = value;
      cancelButton.disabled = value;
      applyButton.disabled = value || !confirmation.checked;
    };
    dialog.addEventListener("cancel", (event) => {
      if (submitting) event.preventDefault();
    });
    applyButton.addEventListener("click", async () => {
      applyButton.disabled = true;
      if (dryRun) {
        setStatus(
          this.status,
          `Dry run complete for ${changedRows.length} price change${changedRows.length === 1 ? "" : "s"}. No prices were submitted.`,
          "success",
        );
        close({ force: true });
        return;
      }
      setSubmitting(true);
      let executionStarted = false;
      let outcomeRecorded = false;
      let executionToken = null;
      try {
        setStatus(this.status, "Rechecking fresh shop stock before submission…", "running");
        const freshShopHtml = await loadHydratedShopStockHtml();
        const freshState = verifyFreshShopState(freshShopHtml, plan);
        if (!freshState.fresh) {
          const category = freshState.mismatchCodes?.length
            ? ` Mismatch: ${freshState.mismatchCodes.join(", ")}.`
            : "";
          throw new Error(
            `Shop stock changed after the scan.${category} Reload the stock page and start a new price scan.`,
          );
        }
        const executionPlan = freshState.plan;
        const responseFingerprint = await createTextFingerprint(freshShopHtml);
        const review = await this.send({
          type: MESSAGE_TYPES.preparePriceApply,
          operationId,
          plan: executionPlan,
          responseFingerprint,
          freshStateVerified: true,
        });
        const confirmed = await this.send({
          type: MESSAGE_TYPES.confirmPriceApply,
          operationId,
          reviewId: review.reviewId,
          plan: executionPlan,
          responseFingerprint,
          freshStateVerified: true,
        });
        executionToken = confirmed.token;
        const execution = await this.send({
          type: MESSAGE_TYPES.applyPrices,
          operationId,
          token: executionToken,
          plan: executionPlan,
        });
        executionStarted = true;
        setStatus(
          this.status,
          "Applying the confirmed prices. No automatic retry will occur…",
          "running",
        );
        await submitShopUpdate(execution.updatePayload);
        const verificationHtml = await loadHydratedShopStockHtml();
        const verification = verifyAppliedPrices(verificationHtml, executionPlan.rows);
        await this.send({
          type: MESSAGE_TYPES.recordVerification,
          operationId,
          token: executionToken,
          verified: verification.verified,
        });
        outcomeRecorded = true;
        if (!verification.verified) {
          if (this.recoveryLink) this.recoveryLink.hidden = false;
          setStatus(
            this.status,
            `Price submission returned, but verification failed for ${verification.mismatches.length} item${verification.mismatches.length === 1 ? "" : "s"}. Reload your shop stock before retrying manually.`,
            "error",
          );
        } else {
          setStatus(
            this.status,
            `Verified ${changedRows.length} shop price change${changedRows.length === 1 ? "" : "s"}.`,
            "success",
          );
          this.announce("Shop prices were applied and verified.", "success");
        }
        close({ force: true });
      } catch (error) {
        const uncertain = executionStarted && !outcomeRecorded && executionToken;
        if (uncertain) {
          if (this.recoveryLink) this.recoveryLink.hidden = false;
          await this.send({
            type: MESSAGE_TYPES.recordVerification,
            operationId,
            token: executionToken,
            verified: false,
          }).catch(() => undefined);
          setStatus(
            this.status,
            "The price request may have reached Neopets, but its final state could not be verified. Reload shop stock and inspect every price before any manual retry.",
            "error",
          );
        } else {
          setStatus(this.status, `${error.message} No automatic retry was attempted.`, "error");
        }
        if (uncertain) close({ force: true });
        else setSubmitting(false);
      }
    });

    dialog.append(
      element("form", { method: "dialog", className: "na-dialog__card" }, [
        element("div", { className: "na-dialog__header" }, [
          element("div", {}, [
            element("h2", {
              text: dryRun ? "Review dry run" : "Confirm price changes",
            }),
            element("p", { text: `Account: ${plan.accountContext}` }),
          ]),
          closeButton,
        ]),
        element("dl", { className: "na-operation-summary" }, [
          element("div", {}, [
            element("dt", { text: "Operation ID" }),
            element("dd", { text: operationId }),
          ]),
          element("div", {}, [
            element("dt", { text: "Items" }),
            element("dd", { text: changedRows.length }),
          ]),
          element("div", {}, [
            element("dt", { text: "New price range" }),
            element("dd", { text: `${formatPrice(minimum)} – ${formatPrice(maximum)}` }),
          ]),
        ]),
        list,
        element("label", { className: "na-confirm-row" }, [
          confirmation,
          element("span", {
            text: dryRun
              ? "I reviewed these suggestions and understand that no prices will change."
              : "I reviewed every selected item and authorize this one price update.",
          }),
        ]),
        element("p", {
          className: "na-dialog__note",
          text: dryRun
            ? "Dry run mode will not submit a shop update."
            : "The extension will submit once, fetch your shop stock again, and report success only after exact verification.",
        }),
        element("div", { className: "na-dialog__actions" }, [cancelButton, applyButton]),
      ]),
    );
    document.body.append(dialog);
    dialog.addEventListener(
      "close",
      () => {
        if (this.dialog === dialog) this.dialog = null;
        dialog.remove();
      },
      { once: true },
    );
    enhanceReviewDialog(dialog);
    showThemedDialog(dialog, this.data.settings);
    confirmation.focus();
  }

  cleanup() {
    if (this.running) void this.cancelScan().catch(() => undefined);
    this.dialog?.close();
  }
}

export function createPricingDisclaimer() {
  return element("p", { className: "na-disclaimer", text: BRAND.disclaimer });
}
