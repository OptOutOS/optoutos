// Consumer UX controller (Spec 016b):
// Guided Onboarding Plan, Zero-PII Progress Digest, Check-In Calendar (.ics),
// Privacy Shield interactive checklist, and Encrypted Vault Backup & Restore
// with mandatory non-destructive dry-run preview.
//
// Security invariant: ZERO innerHTML / outerHTML / insertAdjacentHTML.
// Every dynamic value is written through textContent or validated attributes,
// and every external Privacy Shield link is strictly verified as https://.

const SHIELD_CATEGORY_LABELS = {
  credit_freeze: "Credit & Banking Security Freezes",
  search_deindexing: "Search-Engine De-Indexing & Maps Blurring",
  biometric_optout: "Biometric & Face-Search Opt-Outs",
  government_portals: "Government Privacy Portals",
  prescreened_offers: "Prescreened Credit & Insurance Offers",
  telemarketing_mail: "Telemarketing & Direct Mail",
  ad_networks: "Behavioral Ad Networks",
  specialty_bureaus: "Specialty Consumer Reporting Bureaus",
  special_protections: "Special-Circumstance Protections (Clinicians, Survivors, Minors)",
};

const SHIELD_CATEGORY_ORDER = [
  "credit_freeze",
  "search_deindexing",
  "biometric_optout",
  "government_portals",
  "prescreened_offers",
  "telemarketing_mail",
  "ad_networks",
  "specialty_bureaus",
  "special_protections",
];

function safeHttpsUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function triggerBlobDownload(blob, filename) {
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(href), 2000);
}

function createTextEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function pluralize(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function initConsumerUx(deps) {
  const {
    api,
    showToast,
    setActiveView,
    openSettingsModal,
    onVaultRestored,
    getPeople,
  } = deps;

  const navBadgeShield = document.getElementById("nav-badge-shield");

  // Overview widgets
  const onboardingPanel = document.getElementById("onboarding-plan-panel");
  const onboardingProgressLabel = document.getElementById("onboarding-progress-label");
  const onboardingProgressBar = document.getElementById("onboarding-progress-bar");
  const onboardingStatesBadge = document.getElementById("onboarding-states-badge");
  const onboardingNextBtn = document.getElementById("onboarding-next-step-btn");
  const onboardingStepsList = document.getElementById("onboarding-steps-list");

  const digestMetrics = document.getElementById("digest-summary-metrics");
  const digestAlerts = document.getElementById("digest-alert-brokers");
  const downloadDigestMdBtn = document.getElementById("download-digest-md-btn");
  const downloadIcsBtn = document.getElementById("download-checkin-ics-btn");
  const shieldDownloadIcsBtn = document.getElementById("shield-download-ics-btn");

  // Privacy Shield view
  const shieldProgressSummary = document.getElementById("privacy-shield-progress-summary");
  const shieldProgressBar = document.getElementById("privacy-shield-progress-bar");
  const shieldCategoriesEl = document.getElementById("privacy-shield-categories");

  // Encrypted Vault Backup & Restore
  const backupExportPassInput = document.getElementById("backup-export-passphrase");
  const backupExportBtn = document.getElementById("backup-export-btn");
  const backupExportStatus = document.getElementById("backup-export-status");

  const backupRestoreFileInput = document.getElementById("backup-restore-file");
  const backupRestorePassInput = document.getElementById("backup-restore-passphrase");
  const backupPreviewBtn = document.getElementById("backup-preview-btn");
  const backupConfirmBtn = document.getElementById("backup-confirm-btn");
  const backupRestorePreview = document.getElementById("backup-restore-preview");
  const backupRestoreStatus = document.getElementById("backup-restore-status");

  let latestDigest = null;
  let latestOnboardingPlan = null;
  let verifiedRestorePayload = null;

  function setStatusMessage(el, text, variant) {
    if (!el) return;
    el.textContent = text || "";
    el.hidden = !text;
    el.className = `callout callout-${variant || "info"} consumer-inline-status`;
  }

  function invalidateRestorePreview() {
    verifiedRestorePayload = null;
    if (backupConfirmBtn) backupConfirmBtn.disabled = true;
    if (backupRestorePreview) {
      backupRestorePreview.replaceChildren();
      backupRestorePreview.hidden = true;
    }
  }

  function handleOnboardingStepAction(stepId) {
    switch (stepId) {
      case "add_household_profile":
        setActiveView("household");
        break;
      case "california_drop":
      case "complete_privacy_shield":
        setActiveView("privacy-shield");
        if (stepId === "california_drop") {
          setTimeout(() => {
            const target = document.querySelector('[data-shield-module="california-drop"]');
            if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
          }, 120);
        }
        break;
      case "configure_email_transport":
      case "schedule_rechecks":
        if (typeof openSettingsModal === "function") openSettingsModal();
        break;
      case "run_initial_scan":
        setActiveView("brokers");
        break;
      case "export_encrypted_backup":
        setActiveView("privacy-shield");
        setTimeout(() => {
          const panel = document.getElementById("vault-backup-panel");
          if (panel) panel.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 120);
        break;
      default:
        setActiveView("overview");
    }
  }

  function renderOnboardingPlan(plan) {
    latestOnboardingPlan = plan;
    if (!onboardingPanel || !plan) return;

    const pct = Math.max(0, Math.min(100, Number(plan.completionPct) || 0));
    if (onboardingProgressLabel) {
      onboardingProgressLabel.textContent =
        plan.estimatedMinutesRemaining > 0
          ? `${plan.completedSteps} / ${plan.totalSteps} complete (${pct}%) · ~${plan.estimatedMinutesRemaining} min remaining`
          : `${plan.completedSteps} / ${plan.totalSteps} complete (100%) · Household protected`;
    }
    if (onboardingProgressBar) {
      onboardingProgressBar.style.width = `${pct}%`;
    }
    if (onboardingStatesBadge) {
      const states = Array.isArray(plan.detectedStates) ? plan.detectedStates : [];
      if (states.length > 0) {
        onboardingStatesBadge.textContent = plan.hasCaliforniaResident
          ? `States: ${states.join(", ")} · CA DROP eligible`
          : `States: ${states.join(", ")}`;
        onboardingStatesBadge.hidden = false;
      } else {
        onboardingStatesBadge.hidden = true;
      }
    }

    if (onboardingNextBtn) {
      if (plan.nextRecommendedStep) {
        onboardingNextBtn.textContent = `Next: ${plan.nextRecommendedStep.title}`;
        onboardingNextBtn.dataset.stepId = plan.nextRecommendedStep.id;
        onboardingNextBtn.disabled = false;
      } else {
        onboardingNextBtn.textContent = "All setup steps complete";
        onboardingNextBtn.dataset.stepId = "";
        onboardingNextBtn.disabled = true;
      }
    }

    if (!onboardingStepsList) return;
    const nodes = [];
    const steps = Array.isArray(plan.steps) ? plan.steps : [];
    for (let i = 0; i < steps.length; i += 1) {
      const step = steps[i];
      const item = createTextEl(
        "div",
        `onboarding-step-item${step.completed ? " is-complete" : ""}`,
      );
      item.dataset.onboardingStep = step.id;

      const left = createTextEl("div", "onboarding-step-main");
      const marker = createTextEl(
        "span",
        `onboarding-step-marker${step.completed ? " done" : ""}`,
        step.completed ? "✓" : String(i + 1),
      );
      const copy = createTextEl("div", "onboarding-step-copy");
      const titleRow = createTextEl("div", "onboarding-step-title-row");
      titleRow.appendChild(createTextEl("strong", "onboarding-step-title", step.title));

      const priorityClass =
        step.priority === "required"
          ? "badge-amber"
          : step.priority === "recommended"
            ? "badge-sky"
            : "badge-muted";
      titleRow.appendChild(
        createTextEl(
          "span",
          `badge ${step.completed ? "badge-emerald" : priorityClass}`,
          step.completed ? "Done" : step.priority,
        ),
      );
      if (!step.completed && step.estimatedMinutes > 0) {
        titleRow.appendChild(
          createTextEl("span", "onboarding-step-eta", `~${step.estimatedMinutes} min`),
        );
      }

      copy.appendChild(titleRow);
      copy.appendChild(createTextEl("p", "onboarding-step-desc", step.description));
      left.append(marker, copy);

      const actionBtn = createTextEl(
        "button",
        `btn btn-sm ${step.completed ? "btn-ghost" : "btn-secondary"}`,
        step.completed ? "Review" : "Open",
      );
      actionBtn.type = "button";
      actionBtn.addEventListener("click", () => handleOnboardingStepAction(step.id));

      item.append(left, actionBtn);
      nodes.push(item);
    }
    onboardingStepsList.replaceChildren(...nodes);
  }

  function renderProgressDigest(digest) {
    latestDigest = digest;
    if (!digestMetrics || !digest) return;

    const totals = digest.totals || {};
    const tiles = [
      {
        label: "Verified Gone",
        value: String(totals.verifiedGone ?? 0),
        tone: "emerald",
      },
      {
        label: "Reappeared Alerts",
        value: String(totals.reappearedAlerts ?? 0),
        tone: (totals.reappearedAlerts ?? 0) > 0 ? "danger" : "muted",
      },
      {
        label: "Cascade Covered",
        value: String(totals.cascadeCovered ?? 0),
        tone: "sky",
      },
      {
        label: "Overdue Deadlines",
        value: String(totals.overdueDeadlines ?? 0),
        tone: (totals.overdueDeadlines ?? 0) > 0 ? "amber" : "muted",
      },
      {
        label: "Coverage",
        value: `${totals.coveragePct ?? 0}%`,
        tone: "default",
      },
    ];

    const tileNodes = tiles.map((tile) => {
      const box = createTextEl("div", `digest-metric-tile tone-${tile.tone}`);
      box.appendChild(createTextEl("div", "digest-metric-value", tile.value));
      box.appendChild(createTextEl("div", "digest-metric-label", tile.label));
      return box;
    });
    digestMetrics.replaceChildren(...tileNodes);

    if (!digestAlerts) return;
    const alertNodes = [];
    const reappeared = Array.isArray(digest.reappearedBrokerIds)
      ? digest.reappearedBrokerIds
      : [];
    const stillListed = Array.isArray(digest.stillListedBrokerIds)
      ? digest.stillListedBrokerIds
      : [];

    if (reappeared.length > 0) {
      const row = createTextEl("div", "digest-alert-row");
      row.appendChild(createTextEl("span", "badge badge-rose", "Reappeared"));
      for (const brokerId of reappeared) {
        row.appendChild(createTextEl("code", "digest-broker-code", brokerId));
      }
      alertNodes.push(row);
    }

    if (stillListed.length > 0) {
      const row = createTextEl("div", "digest-alert-row");
      row.appendChild(createTextEl("span", "badge badge-amber", "Still Listed"));
      for (const brokerId of stillListed) {
        row.appendChild(createTextEl("code", "digest-broker-code", brokerId));
      }
      alertNodes.push(row);
    }

    if (alertNodes.length === 0) {
      alertNodes.push(
        createTextEl(
          "p",
          "digest-clean-note",
          "No reappearance or still-listed verification alerts. Export the zero-PII Markdown digest or add recurring check-ins to your calendar.",
        ),
      );
    }
    digestAlerts.replaceChildren(...alertNodes);
  }

  function renderPrivacyShield(summary) {
    if (!summary) return;
    const completedCount = Number(summary.completedCount) || 0;
    const totalModules = Number(summary.totalModules) || 0;
    const pct = Number(summary.completionPct) || 0;

    if (navBadgeShield) {
      navBadgeShield.textContent = `${completedCount}/${totalModules}`;
    }
    if (shieldProgressSummary) {
      shieldProgressSummary.textContent = `${completedCount} / ${totalModules} completed (${pct}%)`;
    }
    if (shieldProgressBar) {
      shieldProgressBar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    }

    if (!shieldCategoriesEl) return;
    const modules = Array.isArray(summary.modules) ? summary.modules : [];
    const grouped = new Map();
    for (const mod of modules) {
      const list = grouped.get(mod.category) || [];
      list.push(mod);
      grouped.set(mod.category, list);
    }

    const sections = [];
    for (const category of SHIELD_CATEGORY_ORDER) {
      const items = grouped.get(category);
      if (!items || items.length === 0) continue;

      const section = createTextEl("div", "shield-category-block");
      const heading = createTextEl(
        "h3",
        "shield-category-heading",
        SHIELD_CATEGORY_LABELS[category] || category,
      );
      section.appendChild(heading);

      const grid = createTextEl("div", "shield-cards-grid");
      for (const mod of items) {
        const card = createTextEl(
          "article",
          `shield-module-card${mod.completed ? " is-complete" : ""}`,
        );
        card.dataset.shieldModule = mod.id;

        const top = createTextEl("div", "shield-module-top");
        const label = createTextEl("label", "shield-check-label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "shield-checkbox";
        checkbox.checked = Boolean(mod.completed);
        checkbox.dataset.shieldToggle = mod.id;
        checkbox.addEventListener("change", async () => {
          const desired = checkbox.checked;
          checkbox.disabled = true;
          try {
            const res = await api(
              `/api/privacy-shield/${encodeURIComponent(mod.id)}`,
              {
                method: "PUT",
                body: JSON.stringify({ completed: desired }),
              },
            );
            if (res && res.summary) {
              renderPrivacyShield(res.summary);
            }
            void refreshOnboardingOnly();
            showToast(
              desired
                ? `Marked "${mod.title}" complete.`
                : `Marked "${mod.title}" incomplete.`,
              "success",
            );
          } catch (err) {
            checkbox.checked = !desired;
            showToast(err.message || "Could not update Privacy Shield module.", "danger");
          } finally {
            checkbox.disabled = false;
          }
        });

        label.append(checkbox, createTextEl("span", "shield-module-title", mod.title));
        top.appendChild(label);

        const badges = createTextEl("div", "shield-module-badges");
        if (mod.cost === "nominal_fee") {
          badges.appendChild(
            createTextEl("span", "badge badge-amber", mod.costNote || "NOMINAL FEE"),
          );
        } else {
          badges.appendChild(createTextEl("span", "badge badge-emerald", "FREE"));
        }
        if (mod.estimatedMinutes) {
          badges.appendChild(
            createTextEl("span", "badge badge-muted", `~${mod.estimatedMinutes} min`),
          );
        }
        if (mod.stateScope) {
          badges.appendChild(createTextEl("span", "badge badge-sky", mod.stateScope));
        }
        top.appendChild(badges);

        card.appendChild(top);
        card.appendChild(createTextEl("p", "shield-module-summary", mod.summary));

        if (mod.cautionNote) {
          card.appendChild(createTextEl("p", "shield-caution-note", mod.cautionNote));
        }

        if (mod.id === "minor-credit-freeze-guide" && typeof getPeople === "function") {
          const protectedPeople = (getPeople() || []).filter(
            (p) => p && (p.authorizationRole === "minor_child" || p.authorizationRole === "authorized_adult"),
          );
          if (protectedPeople.length > 0) {
            const letterBox = createTextEl("div", "shield-freeze-letter-box");
            const personSelect = document.createElement("select");
            personSelect.className = "shield-freeze-select";
            personSelect.setAttribute("aria-label", "Protected consumer profile");
            for (const person of protectedPeople) {
              const opt = document.createElement("option");
              opt.value = person.id;
              opt.textContent = `${person.firstName} ${person.lastName}`.trim();
              personSelect.appendChild(opt);
            }
            const bureauSelect = document.createElement("select");
            bureauSelect.className = "shield-freeze-select";
            bureauSelect.setAttribute("aria-label", "Credit bureau");
            for (const [bId, bLabel] of [
              ["equifax", "Equifax"],
              ["experian", "Experian"],
              ["transunion", "TransUnion"],
              ["innovis", "Innovis"],
            ]) {
              const opt = document.createElement("option");
              opt.value = bId;
              opt.textContent = bLabel;
              bureauSelect.appendChild(opt);
            }
            const downloadLetterBtn = document.createElement("button");
            downloadLetterBtn.type = "button";
            downloadLetterBtn.className = "btn btn-primary btn-sm";
            downloadLetterBtn.textContent = "Download Freeze Letter (.txt)";
            downloadLetterBtn.addEventListener("click", async () => {
              const personId = personSelect.value;
              const bureau = bureauSelect.value;
              if (!personId) return;
              downloadLetterBtn.disabled = true;
              try {
                const url = `/api/people/${encodeURIComponent(personId)}/minor-freeze-letter?bureau=${encodeURIComponent(bureau)}&format=txt`;
                const res = await fetch(url, { credentials: "same-origin" });
                if (!res.ok) {
                  let errMsg = `Freeze letter download failed (${res.status})`;
                  try {
                    const errJson = await res.json();
                    if (errJson && errJson.error) errMsg = errJson.error;
                  } catch {
                    // ignore non-json error
                  }
                  throw new Error(errMsg);
                }
                const text = await res.text();
                triggerBlobDownload(
                  new Blob([text], { type: "text/plain;charset=utf-8" }),
                  `protected-consumer-freeze-${bureau}.txt`,
                );
                showToast(`Downloaded ${bureau} protected-consumer freeze letter.`, "success");
              } catch (err) {
                showToast(err.message || "Could not download freeze letter.", "danger");
              } finally {
                downloadLetterBtn.disabled = false;
              }
            });
            letterBox.append(personSelect, bureauSelect, downloadLetterBtn);
            card.appendChild(letterBox);
          }
        }

        const footer = createTextEl("div", "shield-module-footer");
        const verifiedUrl = safeHttpsUrl(mod.officialUrl);
        if (verifiedUrl) {
          const link = document.createElement("a");
          link.href = verifiedUrl;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.className = "btn btn-secondary btn-sm";
          link.textContent = "Open Official Portal ↗";
          footer.appendChild(link);
        }

        if (mod.completed && mod.completedAt) {
          const completedDate = new Date(mod.completedAt).toLocaleDateString();
          footer.appendChild(
            createTextEl("span", "shield-completed-meta", `Completed ${completedDate}`),
          );
        }
        card.appendChild(footer);
        grid.appendChild(card);
      }

      section.appendChild(grid);
      sections.push(section);
    }

    shieldCategoriesEl.replaceChildren(...sections);
  }

  async function refreshOnboardingOnly() {
    try {
      const plan = await api("/api/onboarding/plan");
      renderOnboardingPlan(plan);
    } catch {
      // Non-fatal if vault locked mid-refresh.
    }
  }

  async function loadPrivacyShield() {
    try {
      const summary = await api("/api/privacy-shield");
      renderPrivacyShield(summary);
    } catch (err) {
      showToast(err.message || "Could not load Privacy Shield modules.", "danger");
    }
  }

  async function refreshOverviewWidgets() {
    const [planResult, digestResult, shieldResult] = await Promise.allSettled([
      api("/api/onboarding/plan"),
      api("/api/digest"),
      api("/api/privacy-shield"),
    ]);
    if (planResult.status === "fulfilled") {
      renderOnboardingPlan(planResult.value);
    }
    if (digestResult.status === "fulfilled") {
      renderProgressDigest(digestResult.value);
    }
    if (shieldResult.status === "fulfilled") {
      renderPrivacyShield(shieldResult.value);
    }
  }

  async function downloadCalendarIcs() {
    try {
      const res = await fetch("/api/calendar/checkins.ics?intervalDays=90", {
        credentials: "same-origin",
      });
      if (!res.ok) {
        let msg = `Calendar export failed (${res.status})`;
        try {
          const errJson = await res.json();
          if (errJson && errJson.error) msg = errJson.error;
        } catch {
          // ignore non-json error body
        }
        throw new Error(msg);
      }
      const icsText = await res.text();
      triggerBlobDownload(
        new Blob([icsText], { type: "text/calendar;charset=utf-8" }),
        "abrogare-checkins.ics",
      );
      showToast("Downloaded zero-PII check-in calendar (.ics).", "success");
    } catch (err) {
      showToast(err.message || "Could not download .ics calendar.", "danger");
    }
  }

  async function readSelectedBackupJson() {
    const file = backupRestoreFileInput && backupRestoreFileInput.files && backupRestoreFileInput.files[0];
    if (!file) {
      throw new Error("Choose an encrypted Abrogare backup (.json) file first.");
    }
    const raw = await file.text();
    try {
      return JSON.parse(raw);
    } catch {
      throw new Error("Backup file is not valid JSON.");
    }
  }

  // Event wiring
  if (onboardingNextBtn) {
    onboardingNextBtn.addEventListener("click", () => {
      const stepId =
        onboardingNextBtn.dataset.stepId ||
        (latestOnboardingPlan &&
          latestOnboardingPlan.nextRecommendedStep &&
          latestOnboardingPlan.nextRecommendedStep.id);
      if (stepId) handleOnboardingStepAction(stepId);
    });
  }

  if (downloadDigestMdBtn) {
    downloadDigestMdBtn.addEventListener("click", () => {
      if (!latestDigest || typeof latestDigest.markdown !== "string") {
        showToast("Progress digest is still loading.", "warn");
        return;
      }
      triggerBlobDownload(
        new Blob([latestDigest.markdown], { type: "text/markdown;charset=utf-8" }),
        "abrogare-progress-digest.md",
      );
      showToast("Downloaded zero-PII progress digest.", "success");
    });
  }

  if (downloadIcsBtn) {
    downloadIcsBtn.addEventListener("click", () => void downloadCalendarIcs());
  }
  if (shieldDownloadIcsBtn) {
    shieldDownloadIcsBtn.addEventListener("click", () => void downloadCalendarIcs());
  }

  if (backupExportBtn && backupExportPassInput) {
    backupExportBtn.addEventListener("click", async () => {
      const passphrase = backupExportPassInput.value;
      if (!passphrase || passphrase.length < 12) {
        setStatusMessage(
          backupExportStatus,
          "Backup passphrase must be at least 12 characters.",
          "danger",
        );
        return;
      }
      backupExportBtn.disabled = true;
      setStatusMessage(backupExportStatus, "Encrypting portable vault backup…", "info");
      try {
        const res = await fetch("/api/backup/export", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ passphrase }),
        });
        if (!res.ok) {
          let errMsg = `Backup export failed (${res.status})`;
          try {
            const payload = await res.json();
            if (payload && payload.error) errMsg = payload.error;
          } catch {
            // ignore non-json error body
          }
          throw new Error(errMsg);
        }
        const encryptedJson = await res.text();
        const dateStamp = new Date().toISOString().slice(0, 10);
        triggerBlobDownload(
          new Blob([encryptedJson], { type: "application/json;charset=utf-8" }),
          `abrogare-vault-backup-${dateStamp}.json`,
        );
        backupExportPassInput.value = "";
        setStatusMessage(
          backupExportStatus,
          "Encrypted vault backup downloaded. Store the file and passphrase separately.",
          "success",
        );
        showToast("Encrypted vault backup downloaded.", "success");
        void refreshOnboardingOnly();
      } catch (err) {
        setStatusMessage(
          backupExportStatus,
          err.message || "Could not export encrypted backup.",
          "danger",
        );
      } finally {
        backupExportBtn.disabled = false;
      }
    });
  }

  if (backupRestoreFileInput) {
    backupRestoreFileInput.addEventListener("change", () => {
      invalidateRestorePreview();
      setStatusMessage(backupRestoreStatus, "", "info");
    });
  }
  if (backupRestorePassInput) {
    backupRestorePassInput.addEventListener("input", () => {
      invalidateRestorePreview();
    });
  }

  if (backupPreviewBtn) {
    backupPreviewBtn.addEventListener("click", async () => {
      invalidateRestorePreview();
      const passphrase = backupRestorePassInput ? backupRestorePassInput.value : "";
      if (!passphrase) {
        setStatusMessage(
          backupRestoreStatus,
          "Enter the backup passphrase to decrypt and preview.",
          "danger",
        );
        return;
      }

      backupPreviewBtn.disabled = true;
      setStatusMessage(backupRestoreStatus, "Verifying backup integrity & passphrase…", "info");
      try {
        const backup = await readSelectedBackupJson();
        const result = await api("/api/backup/restore", {
          method: "POST",
          body: JSON.stringify({ backup, passphrase, dryRun: true }),
        });

        const summary = result && result.summary ? result.summary : {};
        const peopleCount = Number(summary.peopleCount ?? 0);
        const relationshipsCount = Number(summary.relationshipsCount ?? 0);
        const customBrokersCount = Number(summary.customBrokersCount ?? 0);
        const excludedBrokersCount = Number(summary.excludedBrokersCount ?? 0);
        const createdAt = result && result.exportedAt
          ? new Date(result.exportedAt).toLocaleString()
          : "unknown time";

        if (backupRestorePreview) {
          const previewBox = createTextEl("div", "backup-preview-summary");
          previewBox.appendChild(
            createTextEl(
              "div",
              "backup-preview-title",
              "Dry-run verification passed — active vault untouched",
            ),
          );
          previewBox.appendChild(
            createTextEl(
              "div",
              "backup-preview-meta",
              `${pluralize(peopleCount, "person", "people")} · ${pluralize(relationshipsCount, "relationship", "relationships")} · ${pluralize(customBrokersCount, "custom broker", "custom brokers")} · ${pluralize(excludedBrokersCount, "exclusion", "exclusions")} · exported ${createdAt}`,
            ),
          );
          backupRestorePreview.replaceChildren(previewBox);
          backupRestorePreview.hidden = false;
        }

        verifiedRestorePayload = { backup, passphrase };
        if (backupConfirmBtn) backupConfirmBtn.disabled = false;
        setStatusMessage(
          backupRestoreStatus,
          "Backup decrypted cleanly. Click 'Restore Vault from Backup' to replace the active vault.",
          "success",
        );
      } catch (err) {
        invalidateRestorePreview();
        setStatusMessage(
          backupRestoreStatus,
          err.message || "Failed to decrypt or validate backup file.",
          "danger",
        );
      } finally {
        backupPreviewBtn.disabled = false;
      }
    });
  }

  if (backupConfirmBtn) {
    backupConfirmBtn.addEventListener("click", async () => {
      if (!verifiedRestorePayload) {
        setStatusMessage(
          backupRestoreStatus,
          "Run a safe dry-run preview before restoring.",
          "warn",
        );
        return;
      }
      backupConfirmBtn.disabled = true;
      setStatusMessage(backupRestoreStatus, "Restoring encrypted vault…", "info");
      try {
        await api("/api/backup/restore", {
          method: "POST",
          body: JSON.stringify({
            backup: verifiedRestorePayload.backup,
            passphrase: verifiedRestorePayload.passphrase,
            dryRun: false,
          }),
        });
        verifiedRestorePayload = null;
        if (backupRestorePassInput) backupRestorePassInput.value = "";
        if (backupRestoreFileInput) backupRestoreFileInput.value = "";
        invalidateRestorePreview();
        setStatusMessage(
          backupRestoreStatus,
          "Vault restored cleanly from encrypted backup.",
          "success",
        );
        showToast("Vault restored cleanly from backup.", "success");
        if (typeof onVaultRestored === "function") {
          await onVaultRestored();
        }
      } catch (err) {
        invalidateRestorePreview();
        setStatusMessage(
          backupRestoreStatus,
          err.message || "Vault restore failed.",
          "danger",
        );
      }
    });
  }

  // ---- Zero-Knowledge BYO E2EE Sync Controls (Spec 017) ----
  const syncBackendSelect = document.getElementById("sync-backend-select");
  const syncFolderFields = document.getElementById("sync-folder-fields");
  const syncWebdavFields = document.getElementById("sync-webdav-fields");
  const syncS3Fields = document.getElementById("sync-s3-fields");
  const syncFolderPathInput = document.getElementById("sync-folder-path");
  const syncWebdavUrlInput = document.getElementById("sync-webdav-url");
  const syncWebdavUserInput = document.getElementById("sync-webdav-user");
  const syncWebdavPassInput = document.getElementById("sync-webdav-pass");
  const syncS3EndpointInput = document.getElementById("sync-s3-endpoint");
  const syncS3BucketInput = document.getElementById("sync-s3-bucket");
  const syncS3RegionInput = document.getElementById("sync-s3-region");
  const syncS3KeyIdInput = document.getElementById("sync-s3-key-id");
  const syncS3SecretInput = document.getElementById("sync-s3-secret");
  const syncPassInput = document.getElementById("sync-passphrase-input");
  const syncSaveBtn = document.getElementById("sync-save-btn");
  const syncTestBtn = document.getElementById("sync-test-btn");
  const syncPushBtn = document.getElementById("sync-push-btn");
  const syncPullBtn = document.getElementById("sync-pull-btn");
  const syncStatusEl = document.getElementById("sync-status");
  const syncRevBadge = document.getElementById("sync-rev-badge");

  function updateSyncFieldVisibility() {
    const val = syncBackendSelect ? syncBackendSelect.value : "none";
    if (syncFolderFields) syncFolderFields.hidden = val !== "folder";
    if (syncWebdavFields) syncWebdavFields.hidden = val !== "webdav";
    if (syncS3Fields) syncS3Fields.hidden = val !== "s3";
  }

  async function loadSyncSettings() {
    if (!syncBackendSelect) return;
    try {
      const data = await api("/api/settings");
      const s = data?.effective?.sync;
      if (!s) return;
      syncBackendSelect.value = s.backend || "none";
      if (syncFolderPathInput) syncFolderPathInput.value = s.folderPath || "";
      if (syncWebdavUrlInput) syncWebdavUrlInput.value = s.webdavUrl || "";
      if (syncWebdavUserInput) syncWebdavUserInput.value = s.webdavUsername || "";
      if (syncWebdavPassInput) {
        syncWebdavPassInput.value = "";
        syncWebdavPassInput.placeholder = s.hasWebdavPassword
          ? "Saved in vault — leave blank to keep"
          : "Enter WebDAV app password";
      }
      if (syncS3EndpointInput) syncS3EndpointInput.value = s.s3Endpoint || "";
      if (syncS3BucketInput) syncS3BucketInput.value = s.s3Bucket || "";
      if (syncS3RegionInput) syncS3RegionInput.value = s.s3Region || "us-east-1";
      if (syncS3KeyIdInput) syncS3KeyIdInput.value = s.s3AccessKeyId || "";
      if (syncS3SecretInput) {
        syncS3SecretInput.value = "";
        syncS3SecretInput.placeholder = s.hasS3SecretAccessKey
          ? "Saved in vault — leave blank to keep"
          : "Enter S3 secret access key";
      }
      if (syncRevBadge) {
        syncRevBadge.textContent = `Rev ${s.lastSyncedRevision || 0}`;
      }
      updateSyncFieldVisibility();
    } catch {
      // Ignore if vault is locked
    }
  }

  if (syncBackendSelect) {
    syncBackendSelect.addEventListener("change", updateSyncFieldVisibility);
  }

  if (syncSaveBtn) {
    syncSaveBtn.addEventListener("click", async () => {
      const backend = syncBackendSelect ? syncBackendSelect.value : "none";
      const syncPatch = { backend };
      if (backend === "folder") {
        syncPatch.folderPath = syncFolderPathInput ? syncFolderPathInput.value.trim() : "";
      } else if (backend === "webdav") {
        syncPatch.webdavUrl = syncWebdavUrlInput ? syncWebdavUrlInput.value.trim() : "";
        syncPatch.webdavUsername = syncWebdavUserInput ? syncWebdavUserInput.value.trim() : "";
        if (syncWebdavPassInput && syncWebdavPassInput.value) {
          syncPatch.webdavPassword = syncWebdavPassInput.value;
        }
      } else if (backend === "s3") {
        syncPatch.s3Endpoint = syncS3EndpointInput ? syncS3EndpointInput.value.trim() : "";
        syncPatch.s3Bucket = syncS3BucketInput ? syncS3BucketInput.value.trim() : "";
        syncPatch.s3Region = syncS3RegionInput ? syncS3RegionInput.value.trim() : "us-east-1";
        syncPatch.s3AccessKeyId = syncS3KeyIdInput ? syncS3KeyIdInput.value.trim() : "";
        if (syncS3SecretInput && syncS3SecretInput.value) {
          syncPatch.s3SecretAccessKey = syncS3SecretInput.value;
        }
      }
      setStatusMessage(syncStatusEl, "Saving encrypted sync backend settings…", "info");
      try {
        await api("/api/settings", {
          method: "PUT",
          body: JSON.stringify({ sync: syncPatch }),
        });
        await loadSyncSettings();
        setStatusMessage(syncStatusEl, "Sync backend saved inside your encrypted vault.", "success");
      } catch (err) {
        setStatusMessage(syncStatusEl, err.message || "Failed to save sync settings.", "danger");
      }
    });
  }

  if (syncTestBtn) {
    syncTestBtn.addEventListener("click", async () => {
      setStatusMessage(syncStatusEl, "Testing BYO sync backend…", "info");
      try {
        const res = await api("/api/sync/test", { method: "POST", body: JSON.stringify({}) });
        setStatusMessage(syncStatusEl, res.detail || "Backend reachable.", res.ok ? "success" : "warn");
      } catch (err) {
        setStatusMessage(syncStatusEl, err.message || "Backend test failed.", "danger");
      }
    });
  }

  if (syncPushBtn) {
    syncPushBtn.addEventListener("click", async () => {
      const syncPassphrase = syncPassInput && syncPassInput.value ? syncPassInput.value : undefined;
      setStatusMessage(syncStatusEl, "Encrypting & pushing zero-knowledge snapshot…", "info");
      try {
        const res = await api("/api/sync/push", {
          method: "POST",
          body: JSON.stringify({ syncPassphrase }),
        });
        if (syncRevBadge) syncRevBadge.textContent = `Rev ${res.revision}`;
        setStatusMessage(
          syncStatusEl,
          `Encrypted snapshot pushed cleanly (Revision ${res.revision}).`,
          "success",
        );
      } catch (err) {
        setStatusMessage(
          syncStatusEl,
          err.message || "Sync push failed (if a newer remote revision exists, click Pull & Merge first).",
          "danger",
        );
      }
    });
  }

  if (syncPullBtn) {
    syncPullBtn.addEventListener("click", async () => {
      const syncPassphrase = syncPassInput && syncPassInput.value ? syncPassInput.value : undefined;
      setStatusMessage(syncStatusEl, "Pulling & decrypting remote snapshot…", "info");
      try {
        const res = await api("/api/sync/pull", {
          method: "POST",
          body: JSON.stringify({ syncPassphrase }),
        });
        if (syncRevBadge) syncRevBadge.textContent = `Rev ${res.remoteRevision || 0}`;
        setStatusMessage(
          syncStatusEl,
          res.status === "empty"
            ? "No remote encrypted snapshot found yet."
            : `Pulled & merged remote Revision ${res.remoteRevision} (${res.peopleCount} household profiles).`,
          "success",
        );
        if (res.status !== "empty" && typeof onVaultRestored === "function") {
          await onVaultRestored();
        }
      } catch (err) {
        setStatusMessage(syncStatusEl, err.message || "Sync pull failed.", "danger");
      }
    });
  }

  function reset() {
    latestDigest = null;
    latestOnboardingPlan = null;
    invalidateRestorePreview();
    if (backupExportPassInput) backupExportPassInput.value = "";
    if (backupRestorePassInput) backupRestorePassInput.value = "";
    if (backupRestoreFileInput) backupRestoreFileInput.value = "";
    if (syncPassInput) syncPassInput.value = "";
    if (syncWebdavPassInput) syncWebdavPassInput.value = "";
    if (syncS3SecretInput) syncS3SecretInput.value = "";
    setStatusMessage(backupExportStatus, "", "info");
    setStatusMessage(backupRestoreStatus, "", "info");
    setStatusMessage(syncStatusEl, "", "info");
    if (syncRevBadge) syncRevBadge.textContent = "Rev 0";
    if (navBadgeShield) navBadgeShield.textContent = "0/22";
    if (onboardingStepsList) onboardingStepsList.replaceChildren();
    if (digestMetrics) digestMetrics.replaceChildren();
    if (digestAlerts) digestAlerts.replaceChildren();
    if (shieldCategoriesEl) shieldCategoriesEl.replaceChildren();
  }

  return {
    refreshOverviewWidgets,
    loadPrivacyShield,
    loadSyncSettings,
    reset,
  };
}
