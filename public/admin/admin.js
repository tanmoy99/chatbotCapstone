"use strict";

(function initialiseAdminPanel() {
  const elements = {
    loginScreen:
      document.getElementById("login-screen"),

    loginForm:
      document.getElementById("login-form"),

    password:
      document.getElementById("admin-password"),

    loginMessage:
      document.getElementById("login-message"),

    adminPanel:
      document.getElementById("admin-panel"),

    logout:
      document.getElementById("logout-button"),

    recordCount:
      document.getElementById("record-count"),

    search:
      document.getElementById("search-input"),

    recordList:
      document.getElementById("record-list"),

    newRecord:
      document.getElementById("new-record-button"),

    editorTitle:
      document.getElementById("editor-title"),

    saveStatus:
      document.getElementById("save-status"),

    form:
      document.getElementById("knowledge-form"),

    emptyEditor:
      document.getElementById("empty-editor"),

    id:
      document.getElementById("record-id"),

    title:
      document.getElementById("record-title"),

    category:
      document.getElementById("record-category"),

    scope:
      document.getElementById("record-scope"),

    status:
      document.getElementById("record-status"),

    reviewed:
      document.getElementById("record-reviewed"),

    keywords:
      document.getElementById("record-keywords"),

    text:
      document.getElementById("record-text"),

    source:
      document.getElementById("record-source"),

    active:
      document.getElementById("record-active"),

    reset:
      document.getElementById("reset-button"),

    save:
      document.getElementById("save-button"),

    notification:
      document.getElementById("notification"),

    workspace:
      document.querySelector(".workspace"),

    viewKnowledge:
      document.getElementById("view-knowledge"),

    viewFeedback:
      document.getElementById("view-feedback"),

    feedbackWorkspace:
      document.getElementById("feedback-workspace"),

    feedbackSummary:
      document.getElementById("feedback-summary"),

    feedbackFilter:
      document.getElementById("feedback-filter"),

    feedbackRefresh:
      document.getElementById("feedback-refresh"),

    feedbackDownload:
      document.getElementById("feedback-download"),

    feedbackList:
      document.getElementById("feedback-list"),

    viewEnquiries:
      document.getElementById("view-enquiries"),

    enquiriesWorkspace:
      document.getElementById("enquiries-workspace"),

    enquiriesSummary:
      document.getElementById("enquiries-summary"),

    enquiriesFilter:
      document.getElementById("enquiries-filter"),

    enquiriesRefresh:
      document.getElementById("enquiries-refresh"),

    enquiriesEmailNote:
      document.getElementById("enquiries-email-note"),

    enquiriesList:
      document.getElementById("enquiries-list"),

    enquiriesDownload:
      document.getElementById("enquiries-download"),

    enquiriesDepartment:
      document.getElementById("enquiries-department"),

    enquiriesFrom:
      document.getElementById("enquiries-from"),

    enquiriesTo:
      document.getElementById("enquiries-to"),

    enquiriesSearch:
      document.getElementById("enquiries-search"),

    enquiriesReport:
      document.getElementById("enquiries-report"),

    enquiriesProblems:
      document.getElementById("enquiries-problems"),

    viewDepartments:
      document.getElementById("view-departments"),

    departmentsWorkspace:
      document.getElementById("departments-workspace"),

    departmentsEmailStatus:
      document.getElementById("departments-email-status"),

    departmentsForm:
      document.getElementById("departments-form"),

    departmentsRows:
      document.getElementById("departments-rows"),

    departmentsAdd:
      document.getElementById("departments-add"),

    departmentsSave:
      document.getElementById("departments-save"),

    settingsRouting:
      document.getElementById("settings-routing"),

    settingsGeneral:
      document.getElementById("settings-general"),

    settingsCopyEnabled:
      document.getElementById("settings-copy-enabled"),

    settingsCopyEmail:
      document.getElementById("settings-copy-email"),

    settingsAck:
      document.getElementById("settings-ack"),

    settingsAlert:
      document.getElementById("settings-alert"),

    settingsRetention:
      document.getElementById("settings-retention"),

    testEmailForm:
      document.getElementById("test-email-form"),

    testEmailTo:
      document.getElementById("test-email-to"),
  };

  const state = {
    password: "",
    documents: [],
    selectedId: null,
    isNew: false,
    feedback: [],
    enquiries: [],
    emailConfigured: false,
    settings: null,
  };

  function today() {
    return new Date()
      .toISOString()
      .slice(0, 10);
  }

  async function apiRequest(
    url,
    options = {}
  ) {
    const response = await fetch(url, {
      ...options,

      headers: {
        "Content-Type":
          "application/json",

        "x-admin-password":
          state.password,

        ...(options.headers || {}),
      },
    });

    let data = {};

    try {
      data = await response.json();
    } catch {
      data = {};
    }

    if (!response.ok) {
      throw new Error(
        data.error ||
          `Request failed with status ${response.status}.`
      );
    }

    return data;
  }

  function showNotification(
    message,
    isError = false
  ) {
    elements.notification.textContent =
      message;

    elements.notification.classList.toggle(
      "error",
      isError
    );

    elements.notification.classList.remove(
      "hidden"
    );

    window.setTimeout(() => {
      elements.notification.classList.add(
        "hidden"
      );
    }, 5000);
  }

  function showLogin() {
    state.password = "";
    state.documents = [];
    state.selectedId = null;
    state.feedback = [];
    state.enquiries = [];
    elements.feedbackList.replaceChildren();
    elements.enquiriesList.replaceChildren();
    setActiveView("knowledge");

    elements.password.value = "";

    elements.adminPanel.classList.add(
      "hidden"
    );

    elements.loginScreen.classList.remove(
      "hidden"
    );
  }

  function showAdmin() {
    elements.loginScreen.classList.add(
      "hidden"
    );

    elements.adminPanel.classList.remove(
      "hidden"
    );
  }

  function hideEditor() {
    elements.form.classList.add(
      "hidden"
    );

    elements.emptyEditor.classList.remove(
      "hidden"
    );

    elements.editorTitle.textContent =
      "Select a record";

    elements.saveStatus.textContent = "";
  }

  function displayRecord(document) {
    state.selectedId = document.id;
    state.isNew = false;

    elements.editorTitle.textContent =
      document.title;

    elements.id.value =
      document.id;

    elements.id.readOnly = true;

    elements.title.value =
      document.title || "";

    elements.category.value =
      document.category || "about";

    elements.scope.value =
      document.scope || "";

    elements.status.value =
      document.status || "verify";

    elements.reviewed.value =
      document.lastReviewed || today();

    elements.keywords.value =
      Array.isArray(document.keywords)
        ? document.keywords.join(", ")
        : "";

    elements.text.value =
      document.text || "";

    elements.source.value =
      document.source || "";

    elements.active.checked =
      document.active !== false;

    elements.emptyEditor.classList.add(
      "hidden"
    );

    elements.form.classList.remove(
      "hidden"
    );

    elements.saveStatus.textContent = "";

    renderRecords();
  }

  function createNewRecord() {
    state.selectedId = null;
    state.isNew = true;

    elements.form.reset();

    elements.id.readOnly = false;
    elements.id.value = "";

    elements.category.value = "about";
    elements.status.value = "verify";
    elements.reviewed.value = today();
    elements.active.checked = true;

    elements.editorTitle.textContent =
      "Create knowledge record";

    elements.saveStatus.textContent = "";

    elements.emptyEditor.classList.add(
      "hidden"
    );

    elements.form.classList.remove(
      "hidden"
    );

    elements.id.focus();

    renderRecords();
  }

  function getFilteredDocuments() {
    const query =
      elements.search.value
        .toLowerCase()
        .trim();

    if (!query) {
      return state.documents;
    }

    return state.documents.filter(
      (document) => {
        const searchable = [
          document.id,
          document.title,
          document.category,
          document.scope,
          ...(document.keywords || []),
        ]
          .join(" ")
          .toLowerCase();

        return searchable.includes(
          query
        );
      }
    );
  }

  function renderRecords() {
    const filtered =
      getFilteredDocuments();

    elements.recordList.replaceChildren();

    const activeCount =
      state.documents.filter(
        (document) =>
          document.active !== false
      ).length;

    elements.recordCount.textContent =
      `${state.documents.length} records · ${activeCount} active`;

    filtered.forEach(
      (document) => {
        const button =
          documentCreateButton(
            document
          );

        elements.recordList.appendChild(
          button
        );
      }
    );

    if (!filtered.length) {
      const empty =
        document.createElement("p");

      empty.textContent =
        "No matching records found.";

      empty.className =
        "message";

      elements.recordList.appendChild(
        empty
      );
    }
  }

  function documentCreateButton(
    knowledgeDocument
  ) {
    const button =
      document.createElement("button");

    button.type = "button";
    button.className =
      "record-item";

    if (
      state.selectedId ===
      knowledgeDocument.id
    ) {
      button.classList.add(
        "selected"
      );
    }

    const title =
      document.createElement("span");

    title.className =
      "record-item-title";

    title.textContent =
      knowledgeDocument.title;

    const meta =
      document.createElement("span");

    meta.className =
      "record-item-meta";

    const category =
      document.createElement("span");

    category.textContent =
      knowledgeDocument.category;

    const status =
      document.createElement("span");

    status.textContent =
      knowledgeDocument.active === false
        ? "Inactive"
        : knowledgeDocument.status;

    if (
      knowledgeDocument.active === false
    ) {
      status.classList.add(
        "inactive-label"
      );
    }

    meta.append(
      category,
      status
    );

    button.append(
      title,
      meta
    );

    button.addEventListener(
      "click",
      () =>
        displayRecord(
          knowledgeDocument
        )
    );

    return button;
  }

  async function loadDocuments() {
    const data =
      await apiRequest(
        "/api/admin/documents"
      );

    state.documents =
      Array.isArray(data.documents)
        ? data.documents.sort(
            (first, second) =>
              first.title.localeCompare(
                second.title
              )
          )
        : [];

    renderRecords();
    hideEditor();
  }

  /* ---------- Feedback view ---------- */

  function setActiveView(name) {
    const views = {
      knowledge: [elements.workspace, elements.viewKnowledge],
      enquiries: [elements.enquiriesWorkspace, elements.viewEnquiries],
      departments: [elements.departmentsWorkspace, elements.viewDepartments],
      feedback: [elements.feedbackWorkspace, elements.viewFeedback],
    };

    Object.entries(views).forEach(([viewName, [panel, button]]) => {
      const active = viewName === name;
      panel.classList.toggle("hidden", !active);
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function showView(name) {
    setActiveView(name);

    const loader = {
      feedback: loadFeedback,
      enquiries: loadEnquiries,
      departments: loadDepartments,
    }[name];

    if (loader) {
      loader().catch((error) =>
        showNotification(error.message, true)
      );
    }
  }

  /* ---------- Enquiries view ---------- */

  const ENQUIRY_STATUS_LABELS = {
    new: "New",
    in_progress: "In progress",
    closed: "Closed",
  };

  const REPLY_LABELS = {
    email: "Email",
    whatsapp: "WhatsApp",
    phone: "Phone call",
  };

  const DELIVERY_LABELS = {
    sent: "sent",
    failed: "failed",
    pending: "sending",
    not_configured: "not sent (email not set up)",
    skipped: "skipped (daily limit)",
  };

  const DELIVERY_NAMES = {
    department: "Department email",
    copy: "Central copy",
    acknowledgement: "Confirmation to visitor",
  };

  const EMAIL_STATUS_LABELS = {
    sent: "emailed to IIM",
    failed: "email failed",
    pending: "email not confirmed",
    not_configured: "not emailed (SMTP not set up)",
  };

  function contactLink(href, text) {
    const link = document.createElement("a");
    link.href = href;
    link.textContent = text;
    link.rel = "noopener noreferrer";
    return link;
  }

  function smallButton(text, className = "secondary-button") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `${className} small-button`;
    button.textContent = text;
    return button;
  }

  /* An email to IIM that failed and will not be retried by itself. */
  function enquiryHasProblem(entry) {
    if (!entry.deliveries) {
      return entry.emailStatus === "failed";
    }

    return ["department", "copy"].some((kind) => {
      const delivery = entry.deliveries[kind];
      return delivery && delivery.status === "failed" && !delivery.nextAttemptAt;
    });
  }

  function enquiryMatchesFilters(entry) {
    const status = elements.enquiriesFilter.value;

    if (status === "open" && entry.status === "closed") return false;
    if (!["all", "open"].includes(status) && entry.status !== status) return false;

    const department = elements.enquiriesDepartment.value;

    if (department !== "all" && (entry.department || "general") !== department) return false;

    const day = String(entry.at || "").slice(0, 10);

    if (elements.enquiriesFrom.value && day < elements.enquiriesFrom.value) return false;
    if (elements.enquiriesTo.value && day > elements.enquiriesTo.value) return false;

    const search = elements.enquiriesSearch.value.trim().toLowerCase();

    if (search) {
      const haystack = [entry.reference, entry.name, entry.email, entry.phone]
        .join(" ")
        .toLowerCase();

      if (!haystack.includes(search)) return false;
    }

    return true;
  }

  function renderDeliveries(entry) {
    const list = document.createElement("ul");
    list.className = "enquiry-deliveries";

    Object.entries(DELIVERY_NAMES).forEach(([kind, label]) => {
      const delivery = entry.deliveries && entry.deliveries[kind];

      if (!delivery) {
        return;
      }

      const item = document.createElement("li");
      item.className = `delivery-${delivery.status}`;

      let text = `${label} to ${delivery.to}: ${DELIVERY_LABELS[delivery.status] || delivery.status}`;

      if (delivery.status === "failed") {
        text += delivery.nextAttemptAt
          ? ` (will retry; attempt ${delivery.attempts})`
          : ` after ${delivery.attempts} attempts: ${delivery.lastError || "unknown error"}`;
      }

      item.textContent = text;
      list.appendChild(item);
    });

    return list;
  }

  async function resendEnquiry(entry, button) {
    button.disabled = true;

    try {
      const data = await apiRequest(
        `/api/admin/enquiries/${encodeURIComponent(entry.id)}/resend`,
        { method: "POST", body: "{}" }
      );
      Object.assign(entry, data.enquiry);
      showNotification(
        enquiryHasProblem(entry)
          ? `${entry.reference}: sending failed again. Check the error shown.`
          : `${entry.reference} resent.`,
        enquiryHasProblem(entry)
      );
      updateEnquirySummary();
      renderEnquiries();
    } catch (error) {
      button.disabled = false;
      showNotification(error.message, true);
    }
  }

  async function deleteEnquiry(entry, button) {
    const confirmed = window.confirm(
      `Delete enquiry ${entry.reference} from ${entry.name} permanently?\n\n` +
        "Use this for spam, or when the visitor asks for their data to be deleted. It cannot be undone."
    );

    if (!confirmed) {
      return;
    }

    button.disabled = true;

    try {
      await apiRequest(`/api/admin/enquiries/${encodeURIComponent(entry.id)}`, {
        method: "DELETE",
      });
      state.enquiries = state.enquiries.filter((item) => item.id !== entry.id);
      showNotification(`${entry.reference} deleted.`);
      updateEnquirySummary();
      renderEnquiries();
    } catch (error) {
      button.disabled = false;
      showNotification(error.message, true);
    }
  }

  function renderEnquiries() {
    const entries = state.enquiries.filter(enquiryMatchesFilters);

    elements.enquiriesList.replaceChildren();

    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "feedback-empty";
      empty.textContent = state.enquiries.length
        ? "No enquiries match these filters."
        : "No enquiries yet.";
      elements.enquiriesList.appendChild(empty);
      return;
    }

    entries.forEach((entry) => {
      const item = document.createElement("article");
      item.className = `feedback-item enquiry-item status-${entry.status}`;

      if (enquiryHasProblem(entry)) {
        item.classList.add("has-problem");
      }

      const meta = document.createElement("div");
      meta.className = "feedback-meta";

      const badge = document.createElement("span");
      badge.className = "feedback-badge";
      badge.textContent = ENQUIRY_STATUS_LABELS[entry.status] || entry.status;
      meta.appendChild(badge);

      if (entry.confidential) {
        const secret = document.createElement("span");
        secret.className = "feedback-badge confidential-badge";
        secret.textContent = "Confidential";
        meta.appendChild(secret);
      }

      const details = document.createElement("span");
      details.textContent = [
        entry.reference,
        formatWhen(entry.at),
        entry.departmentName || "General enquiries",
        entry.deliveries ? "" : EMAIL_STATUS_LABELS[entry.emailStatus] || "",
        entry.embedded ? "embedded widget" : "",
      ]
        .filter(Boolean)
        .join(" · ");
      meta.appendChild(details);

      const who = document.createElement("div");
      who.className = "enquiry-contact";

      const name = document.createElement("strong");
      name.textContent = entry.name;
      who.appendChild(name);

      if (entry.email) {
        who.appendChild(
          contactLink(
            `mailto:${encodeURIComponent(entry.email)}?subject=${encodeURIComponent(`Re: your IIM enquiry ${entry.reference}`)}`,
            entry.email
          )
        );
      }

      if (entry.phone) {
        const digits = entry.phone.replace(/\D/g, "");
        who.appendChild(contactLink(`tel:+${digits}`, entry.phone));
        const whatsapp = contactLink(`https://wa.me/${digits}`, "WhatsApp");
        whatsapp.target = "_blank";
        who.appendChild(whatsapp);
      }

      const prefers = document.createElement("span");
      prefers.className = "enquiry-prefers";
      prefers.textContent = `Prefers: ${REPLY_LABELS[entry.preferredContact] || entry.preferredContact}`;
      who.appendChild(prefers);

      item.appendChild(meta);
      item.appendChild(who);

      /* Confidential messages stay hidden until someone chooses to read them. */
      if (entry.confidential) {
        const reveal = smallButton("Show confidential message");
        reveal.addEventListener("click", () => {
          reveal.replaceWith(textBlock("feedback-question", "Enquiry", entry.message));
        });
        item.appendChild(reveal);
      } else {
        item.appendChild(textBlock("feedback-question", "Enquiry", entry.message));
      }

      if (entry.deliveries) {
        item.appendChild(renderDeliveries(entry));
      }

      const controls = document.createElement("div");
      controls.className = "enquiry-controls";

      const statusLabel = document.createElement("label");
      statusLabel.className = "feedback-filter enquiry-status-control";
      const statusText = document.createElement("span");
      statusText.textContent = "Status";
      const statusSelect = document.createElement("select");

      Object.entries(ENQUIRY_STATUS_LABELS).forEach(([value, label]) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        option.selected = value === entry.status;
        statusSelect.appendChild(option);
      });

      statusSelect.addEventListener("change", async () => {
        statusSelect.disabled = true;

        try {
          await apiRequest(
            `/api/admin/enquiries/${encodeURIComponent(entry.id)}`,
            {
              method: "PATCH",
              body: JSON.stringify({ status: statusSelect.value }),
            }
          );
          entry.status = statusSelect.value;
          showNotification(`${entry.reference} marked ${ENQUIRY_STATUS_LABELS[entry.status].toLowerCase()}.`);
          updateEnquirySummary();
          renderEnquiries();
        } catch (error) {
          statusSelect.value = entry.status;
          statusSelect.disabled = false;
          showNotification(error.message, true);
        }
      });

      statusLabel.appendChild(statusText);
      statusLabel.appendChild(statusSelect);
      controls.appendChild(statusLabel);

      const canResend =
        state.emailConfigured &&
        entry.deliveries &&
        Object.values(entry.deliveries).some((delivery) =>
          ["failed", "not_configured"].includes(delivery.status)
        );

      if (canResend) {
        const resend = smallButton("Resend emails");
        resend.addEventListener("click", () => resendEnquiry(entry, resend));
        controls.appendChild(resend);
      }

      const remove = smallButton("Delete", "danger-link");
      remove.addEventListener("click", () => deleteEnquiry(entry, remove));
      controls.appendChild(remove);

      item.appendChild(controls);
      elements.enquiriesList.appendChild(item);
    });
  }

  function updateEnquirySummary() {
    const count = (status) =>
      state.enquiries.filter((entry) => entry.status === status).length;
    const total = state.enquiries.length;

    elements.enquiriesSummary.textContent = total
      ? `${total} enquiries · ${count("new")} new · ${count("in_progress")} in progress · ${count("closed")} closed`
      : "No enquiries yet.";

    const problems = state.enquiries.filter(enquiryHasProblem).length;

    elements.enquiriesProblems.classList.toggle("hidden", !problems);
    elements.enquiriesProblems.textContent = problems
      ? `${problems} ${problems === 1 ? "enquiry has" : "enquiries have"} an email that could not be delivered. ` +
        "They are highlighted below: read them here, fix the address in Departments if needed, then press Resend emails."
      : "";
  }

  function renderReport(report) {
    elements.enquiriesReport.replaceChildren();

    if (!report || !state.enquiries.length) {
      return;
    }

    const tiles = [
      ["Last 7 days", report.last7Days],
      ["Last 30 days", report.last30Days],
      ["Confidential", report.confidential],
      ["Email problems", report.emailProblems],
    ];

    tiles.forEach(([label, value]) => {
      const tile = document.createElement("div");
      tile.className = "report-tile";

      const number = document.createElement("strong");
      number.textContent = String(value);

      const caption = document.createElement("span");
      caption.textContent = label;

      tile.appendChild(number);
      tile.appendChild(caption);
      elements.enquiriesReport.appendChild(tile);
    });

    const byDepartment = document.createElement("div");
    byDepartment.className = "report-departments";

    const heading = document.createElement("span");
    heading.className = "feedback-label";
    heading.textContent = "By department (all time)";
    byDepartment.appendChild(heading);

    const list = document.createElement("p");
    list.textContent = Object.entries(report.byDepartment || {})
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => `${name}: ${count}`)
      .join(" · ");
    byDepartment.appendChild(list);

    elements.enquiriesReport.appendChild(byDepartment);
  }

  function fillDepartmentFilter(departments) {
    const current = elements.enquiriesDepartment.value;
    elements.enquiriesDepartment.replaceChildren();

    const all = document.createElement("option");
    all.value = "all";
    all.textContent = "All departments";
    elements.enquiriesDepartment.appendChild(all);

    (departments || []).forEach((department) => {
      const option = document.createElement("option");
      option.value = department.id;
      option.textContent = department.name;
      elements.enquiriesDepartment.appendChild(option);
    });

    elements.enquiriesDepartment.value =
      [...elements.enquiriesDepartment.options].some((option) => option.value === current)
        ? current
        : "all";
  }

  async function loadEnquiries() {
    elements.enquiriesSummary.textContent = "Loading enquiries…";

    const data = await apiRequest("/api/admin/enquiries");

    state.enquiries = Array.isArray(data.entries) ? data.entries : [];
    state.emailConfigured = Boolean(data.emailConfigured);

    const routing = data.routingEnabled
      ? "Enquiries go to the department the visitor chooses."
      : "Department routing is off: every enquiry goes to the general address (change this under Departments).";

    elements.enquiriesEmailNote.textContent = data.emailConfigured
      ? `${routing} Reply using the visitor's preferred contact, then update the status. Enquiries are deleted automatically after ${data.retentionDays} days.`
      : "Email sending is not set up (SMTP settings missing), so enquiries only appear here. Check this page regularly.";

    fillDepartmentFilter(data.departments);
    renderReport(data.report);
    updateEnquirySummary();
    renderEnquiries();
  }

  async function downloadEnquiriesCsv() {
    const response = await fetch("/api/admin/enquiries.csv", {
      headers: { "x-admin-password": state.password },
    });

    if (!response.ok) {
      throw new Error(`Download failed with status ${response.status}.`);
    }

    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = `iim-chatbot-enquiries-${today()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  /* ---------- Departments and email settings ---------- */

  function departmentRow(department = {}) {
    const row = document.createElement("div");
    row.className = "departments-row";
    row.setAttribute("role", "row");
    row.dataset.id = department.id || "";

    const name = document.createElement("input");
    name.type = "text";
    name.maxLength = 80;
    name.value = department.name || "";
    name.className = "department-name";
    name.setAttribute("aria-label", "Department name");

    const email = document.createElement("input");
    email.type = "email";
    email.maxLength = 254;
    email.value = department.email || "";
    email.className = "department-email";
    email.setAttribute("aria-label", "Department email address");

    const active = document.createElement("input");
    active.type = "checkbox";
    active.checked = department.active !== false;
    active.className = "department-active";
    active.setAttribute("aria-label", "Department switched on");

    const confidential = document.createElement("input");
    confidential.type = "checkbox";
    confidential.checked = department.confidential === true;
    confidential.className = "department-confidential";
    confidential.setAttribute("aria-label", "Department is confidential");

    const remove = smallButton("Remove", "danger-link");
    remove.addEventListener("click", () => row.remove());

    [name, email, active, confidential, remove].forEach((control) => {
      const cell = document.createElement("span");
      cell.setAttribute("role", "cell");
      cell.appendChild(control);
      row.appendChild(cell);
    });

    return row;
  }

  function fillSettingsForm(settings) {
    elements.settingsRouting.checked = settings.routingEnabled;
    elements.settingsGeneral.value = settings.generalEmail;
    elements.settingsCopyEnabled.checked = settings.centralCopy.enabled;
    elements.settingsCopyEmail.value = settings.centralCopy.email;
    elements.settingsAck.checked = settings.acknowledgementEnabled;
    elements.settingsAlert.value = settings.alertEmail || "";
    elements.settingsRetention.value = String(settings.retentionDays);

    elements.departmentsRows.replaceChildren(
      ...settings.departments.map((department) => departmentRow(department))
    );
  }

  function readSettingsForm() {
    return {
      routingEnabled: elements.settingsRouting.checked,
      generalEmail: elements.settingsGeneral.value,
      centralCopy: {
        enabled: elements.settingsCopyEnabled.checked,
        email: elements.settingsCopyEmail.value,
      },
      acknowledgementEnabled: elements.settingsAck.checked,
      alertEmail: elements.settingsAlert.value,
      retentionDays: Number(elements.settingsRetention.value),
      departments: [...elements.departmentsRows.querySelectorAll(".departments-row")].map((row) => ({
        id: row.dataset.id,
        name: row.querySelector(".department-name").value,
        email: row.querySelector(".department-email").value,
        active: row.querySelector(".department-active").checked,
        confidential: row.querySelector(".department-confidential").checked,
      })),
    };
  }

  async function loadDepartments() {
    elements.departmentsEmailStatus.textContent = "Loading settings…";

    const data = await apiRequest("/api/admin/enquiry-settings");

    state.settings = data.settings;
    state.emailConfigured = Boolean(data.emailConfigured);

    elements.departmentsEmailStatus.textContent = data.emailConfigured
      ? `Email is set up: enquiries are sent from ${data.sender}.`
      : "Email is not set up on the server yet, so enquiries are saved and shown under Enquiries but not emailed.";

    fillSettingsForm(data.settings);
  }

  async function saveDepartments() {
    elements.departmentsSave.disabled = true;

    try {
      const data = await apiRequest("/api/admin/enquiry-settings", {
        method: "PUT",
        body: JSON.stringify(readSettingsForm()),
      });

      state.settings = data.settings;
      fillSettingsForm(data.settings);
      showNotification("Settings saved. New enquiries use them straight away.");
    } finally {
      elements.departmentsSave.disabled = false;
    }
  }

  async function sendTestEmail() {
    const data = await apiRequest("/api/admin/enquiry-settings/test-email", {
      method: "POST",
      body: JSON.stringify({ to: elements.testEmailTo.value }),
    });

    if (data.sent) {
      showNotification(`Test email sent to ${elements.testEmailTo.value}. Check that inbox (and its spam folder).`);
    }
  }

  function formatWhen(isoText) {
    const date = new Date(isoText);

    return Number.isNaN(date.getTime())
      ? ""
      : date.toLocaleString([], {
          dateStyle: "medium",
          timeStyle: "short",
        });
  }

  function textBlock(className, label, value) {
    const wrapper = document.createElement("div");
    wrapper.className = className;

    const heading = document.createElement("span");
    heading.className = "feedback-label";
    heading.textContent = label;

    const body = document.createElement("p");
    body.textContent = value || "—";

    wrapper.appendChild(heading);
    wrapper.appendChild(body);

    return wrapper;
  }

  function renderFeedback() {
    const filter = elements.feedbackFilter.value;
    const entries = state.feedback.filter(
      (entry) => filter === "all" || entry.rating === filter
    );

    elements.feedbackList.replaceChildren();

    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "feedback-empty";
      empty.textContent =
        filter === "down"
          ? "No answers have been rated not helpful."
          : "No ratings yet.";
      elements.feedbackList.appendChild(empty);
      return;
    }

    entries.forEach((entry) => {
      const item = document.createElement("article");
      item.className = `feedback-item ${entry.rating === "up" ? "good" : "bad"}`;

      const meta = document.createElement("div");
      meta.className = "feedback-meta";

      const badge = document.createElement("span");
      badge.className = "feedback-badge";
      badge.textContent = entry.rating === "up" ? "Helpful" : "Not helpful";

      const details = document.createElement("span");
      details.textContent = [
        formatWhen(entry.at),
        entry.fallbackReason
          ? `fallback: ${entry.fallbackReason}`
          : entry.provider,
        entry.embedded ? "embedded widget" : "",
      ]
        .filter(Boolean)
        .join(" · ");

      meta.appendChild(badge);
      meta.appendChild(details);
      item.appendChild(meta);
      item.appendChild(textBlock("feedback-question", "Question", entry.question));
      item.appendChild(textBlock("feedback-answer", "Answer", entry.answer));

      if (Array.isArray(entry.sources) && entry.sources.length) {
        item.appendChild(
          textBlock("feedback-sources", "Sources", entry.sources.join(", "))
        );
      }

      elements.feedbackList.appendChild(item);
    });
  }

  async function loadFeedback() {
    elements.feedbackSummary.textContent = "Loading feedback…";

    const data = await apiRequest("/api/admin/feedback");
    const summary = data.summary || { total: 0, up: 0, down: 0 };

    state.feedback = Array.isArray(data.entries) ? data.entries : [];

    const helpfulShare = summary.total
      ? Math.round((summary.up / summary.total) * 100)
      : 0;

    elements.feedbackSummary.textContent = summary.total
      ? `${summary.total} rated answers · ${summary.up} helpful · ${summary.down} not helpful (${helpfulShare}% helpful)`
      : "No answers have been rated yet.";

    renderFeedback();
  }

  async function downloadFeedbackCsv() {
    const response = await fetch("/api/admin/feedback.csv", {
      headers: { "x-admin-password": state.password },
    });

    if (!response.ok) {
      throw new Error(`Download failed with status ${response.status}.`);
    }

    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = `iim-chatbot-feedback-${today()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  elements.viewKnowledge.addEventListener("click", () => showView("knowledge"));
  elements.viewFeedback.addEventListener("click", () => showView("feedback"));
  elements.viewEnquiries.addEventListener("click", () => showView("enquiries"));
  elements.viewDepartments.addEventListener("click", () => showView("departments"));
  elements.enquiriesFilter.addEventListener("change", renderEnquiries);
  elements.enquiriesDepartment.addEventListener("change", renderEnquiries);
  elements.enquiriesFrom.addEventListener("change", renderEnquiries);
  elements.enquiriesTo.addEventListener("change", renderEnquiries);
  elements.enquiriesSearch.addEventListener("input", renderEnquiries);

  elements.enquiriesDownload.addEventListener("click", () =>
    downloadEnquiriesCsv().catch((error) => showNotification(error.message, true))
  );

  elements.departmentsAdd.addEventListener("click", () => {
    const row = departmentRow();
    elements.departmentsRows.appendChild(row);
    row.querySelector("input").focus();
  });

  elements.departmentsForm.addEventListener("submit", (event) => {
    event.preventDefault();
    saveDepartments().catch((error) => showNotification(error.message, true));
  });

  elements.testEmailForm.addEventListener("submit", (event) => {
    event.preventDefault();
    sendTestEmail().catch((error) => showNotification(error.message, true));
  });

  elements.enquiriesRefresh.addEventListener("click", () =>
    loadEnquiries().catch((error) => showNotification(error.message, true))
  );
  elements.feedbackFilter.addEventListener("change", renderFeedback);

  elements.feedbackRefresh.addEventListener("click", () =>
    loadFeedback().catch((error) => showNotification(error.message, true))
  );

  elements.feedbackDownload.addEventListener("click", () =>
    downloadFeedbackCsv().catch((error) => showNotification(error.message, true))
  );

  elements.loginForm.addEventListener(
    "submit",
    async (event) => {
      event.preventDefault();

      elements.loginMessage.textContent =
        "";

      state.password =
        elements.password.value;

      try {
        await apiRequest(
          "/api/admin/login",
          {
            method: "POST",
            body: "{}",
          }
        );

        showAdmin();
        await loadDocuments();
      } catch (error) {
        state.password = "";

        elements.loginMessage.textContent =
          error.message;
      }
    }
  );

  elements.form.addEventListener(
    "submit",
    async (event) => {
      event.preventDefault();

      const id =
        elements.id.value
          .trim()
          .toLowerCase()
          .replace(/\s+/g, "_");

      if (!id) {
        showNotification(
          "Record ID is required.",
          true
        );

        return;
      }

      const payload = {
        id,
        title:
          elements.title.value,

        category:
          elements.category.value,

        scope:
          elements.scope.value,

        status:
          elements.status.value,

        lastReviewed:
          elements.reviewed.value,

        keywords:
          elements.keywords.value
            .split(",")
            .map(
              (keyword) =>
                keyword.trim()
            )
            .filter(Boolean),

        text:
          elements.text.value,

        source:
          elements.source.value,

        active:
          elements.active.checked,
      };

      elements.save.disabled = true;
      elements.saveStatus.textContent =
        "Saving…";

      try {
        const result =
          await apiRequest(
            `/api/admin/documents/${encodeURIComponent(id)}`,
            {
              method: "PUT",

              body:
                JSON.stringify(
                  payload
                ),
            }
          );

        const existingIndex =
          state.documents.findIndex(
            (item) =>
              item.id ===
              result.document.id
          );

        if (existingIndex >= 0) {
          state.documents[
            existingIndex
          ] = result.document;
        } else {
          state.documents.push(
            result.document
          );
        }

        state.documents.sort(
          (first, second) =>
            first.title.localeCompare(
              second.title
            )
        );

        state.selectedId =
          result.document.id;

        state.isNew = false;

        elements.id.readOnly = true;
        elements.editorTitle.textContent =
          result.document.title;

        elements.saveStatus.textContent =
          "Saved";

        renderRecords();

        showNotification(
          result.message ||
            "Knowledge saved and backup created."
        );
      } catch (error) {
        elements.saveStatus.textContent =
          "Save failed";

        showNotification(
          error.message,
          true
        );
      } finally {
        elements.save.disabled = false;
      }
    }
  );

  elements.newRecord.addEventListener(
    "click",
    createNewRecord
  );

  elements.search.addEventListener(
    "input",
    renderRecords
  );

  elements.reset.addEventListener(
    "click",
    () => {
      if (state.isNew) {
        createNewRecord();
        return;
      }

      const document =
        state.documents.find(
          (item) =>
            item.id ===
            state.selectedId
        );

      if (document) {
        displayRecord(document);
      }
    }
  );

  elements.logout.addEventListener(
    "click",
    showLogin
  );

  hideEditor();
})();