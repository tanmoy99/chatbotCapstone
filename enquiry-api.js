"use strict";

/*
 * Visitor enquiries ("send IIM a message" form).
 *
 * Every enquiry is saved first, so none is lost, then:
 *   1. emailed to the chosen department (or the general address
 *      while departmental routing is switched off),
 *   2. copied to IIM's central monitoring address, unless it is
 *      confidential (a confidential department such as the DPO,
 *      or the visitor ticked "confidential"),
 *   3. acknowledged to the visitor with its reference number.
 * Failed emails are retried; when retries run out, the failure is
 * shown in the admin dashboard and an alert is emailed.
 *
 * Departments, the central copy, acknowledgements and how long
 * enquiries are kept are managed in the admin dashboard (see
 * enquiry-settings.js), not in code.
 *
 * Email settings (.env):
 *   SMTP_HOST, SMTP_PORT (465 or 587), SMTP_USER, SMTP_PASS
 *   ENQUIRY_FROM  sender (defaults to SMTP_USER)
 *   ENQUIRY_DAILY_LIMIT  most enquiries accepted per 24 hours (default 300)
 *   ENQUIRY_ACK_DAILY_LIMIT  most acknowledgements per 24 hours (default 300)
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const {
  EMAIL_PATTERN,
  createSettingsStore,
  resolveRouting,
  publicOptions,
} = require("./enquiry-settings");

const STATUSES = new Set(["new", "in_progress", "closed"]);
const PREFERRED_CONTACT = new Set(["email", "whatsapp", "phone"]);
const DELIVERY_KINDS = ["department", "copy", "acknowledgement"];

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_RETRY_DELAYS_MS = [60 * 1000, 5 * 60 * 1000, 30 * 60 * 1000];
const MINIMUM_FILL_MS = 3000;
const MAX_LINKS = 2;
const ACKS_PER_ADDRESS_PER_DAY = 3;

function cleanLine(value, maximumLength) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, maximumLength);
}

function cleanText(value, maximumLength) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/\r\n?/g, "\n")
    .trim()
    .slice(0, maximumLength);
}

function countLinks(text) {
  return (String(text).match(/https?:\/\/|www\./gi) || []).length;
}

function createReference() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(6);
  let code = "";

  for (const byte of bytes) {
    code += alphabet[byte % alphabet.length];
  }

  return `IIM-${code}`;
}

/*
 * Returns the cleaned enquiry or throws an Error with a
 * visitor-facing message.
 */
function validateEnquiry(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Please fill in the enquiry form.");
  }

  const name = cleanLine(input.name, 100);
  const email = cleanLine(input.email, 254);
  const phone = cleanLine(input.phone, 30);
  const message = cleanText(input.message, 2000);
  const preferredContact = cleanLine(input.preferredContact, 20).toLowerCase();

  if (name.length < 2 || countLinks(name) > 0) {
    throw new Error("Please enter your name.");
  }

  if (email && !EMAIL_PATTERN.test(email)) {
    throw new Error("Please enter a valid email address.");
  }

  const phoneDigits = phone.replace(/\D/g, "");

  if (phone && (!/^[+\d\s().-]+$/.test(phone) || phoneDigits.length < 7 || phoneDigits.length > 15)) {
    throw new Error("Please enter a valid phone number, including the country code.");
  }

  if (!email && !phone) {
    throw new Error("Please give an email address or a phone number so IIM can reply.");
  }

  if (!PREFERRED_CONTACT.has(preferredContact)) {
    throw new Error("Please choose how you'd like IIM to reply.");
  }

  if (preferredContact === "email" && !email) {
    throw new Error("Please enter your email address, or choose WhatsApp or a phone call.");
  }

  if (preferredContact !== "email" && !phone) {
    throw new Error("Please enter your phone number, or choose email.");
  }

  if (message.length < 10) {
    throw new Error("Please describe your enquiry in a little more detail.");
  }

  if (countLinks(message) > MAX_LINKS) {
    throw new Error(`Please remove some web links from your message (at most ${MAX_LINKS}).`);
  }

  if (input.consent !== true) {
    throw new Error("Please confirm that IIM may use these details to reply to you.");
  }

  return {
    name,
    email,
    phone,
    preferredContact,
    message,
    department: cleanLine(input.department, 40).toLowerCase(),
    confidential: input.confidential === true,
    embedded: input.embedded === true,
  };
}

const CONTACT_LABELS = {
  email: "Email",
  whatsapp: "WhatsApp",
  phone: "Phone call",
};

const REPLY_PHRASES = {
  email: "by email",
  whatsapp: "on WhatsApp",
  phone: "by phone",
};

function enquiryLines(enquiry) {
  return [
    `Reference: ${enquiry.reference}`,
    `Received: ${new Date(enquiry.at).toUTCString()}`,
    `Department: ${enquiry.departmentName || "General enquiries"}`,
    enquiry.confidential ? "Confidential: yes (not copied to the central address)" : null,
    "",
    `Name: ${enquiry.name}`,
    `Email: ${enquiry.email || "not given"}`,
    `Phone / WhatsApp: ${enquiry.phone || "not given"}`,
    `Preferred reply: ${CONTACT_LABELS[enquiry.preferredContact]}`,
    "",
    "Message:",
    enquiry.message,
  ].filter((line) => line !== null);
}

/* The email to the department (or general address). */
function buildEmail(enquiry, recipient, sender) {
  const lines = [
    "A visitor sent this enquiry through the IIM website assistant.",
    "",
    ...enquiryLines(enquiry),
    "",
    "---",
    enquiry.email
      ? "Replying to this email goes to the visitor."
      : "The visitor gave no email address. Reply by phone or WhatsApp.",
    "Track this enquiry in the chatbot admin dashboard (Enquiries).",
  ];

  return {
    from: sender,
    to: recipient,
    replyTo: enquiry.email || undefined,
    subject:
      `${enquiry.confidential ? "[Confidential] " : ""}` +
      `Website enquiry ${enquiry.reference} (${enquiry.departmentName || "General"}) from ${enquiry.name}`,
    text: lines.join("\n"),
  };
}

/* Monitoring copy for IIM's central address. Never confidential. */
function buildCopyEmail(enquiry, copyTo, sender) {
  const lines = [
    `Monitoring copy. This enquiry was sent to ${enquiry.recipient}, who will reply to the visitor.`,
    "",
    ...enquiryLines(enquiry),
  ];

  return {
    from: sender,
    to: copyTo,
    replyTo: enquiry.recipient,
    subject: `[Copy] Website enquiry ${enquiry.reference} (${enquiry.departmentName || "General"})`,
    text: lines.join("\n"),
  };
}

/*
 * Acknowledgement to the visitor. It deliberately does not repeat
 * their message, so the form cannot be used to send someone else
 * arbitrary text from IIM's address.
 */
function buildAcknowledgement(enquiry, sender, retentionDays) {
  const months = Math.max(1, Math.round(retentionDays / 30));
  const lines = [
    `Dear ${enquiry.name},`,
    "",
    "Thank you for contacting the Institute of Information Management (IIM). We have received your enquiry.",
    "",
    `Reference: ${enquiry.reference}`,
    `Sent to: ${enquiry.departmentName || "General enquiries"}`,
    `Received: ${new Date(enquiry.at).toUTCString()}`,
    "",
    `The team will reply ${REPLY_PHRASES[enquiry.preferredContact]}. Please quote your reference if you contact IIM about this enquiry.`,
    "",
    "For your security, this email does not repeat your message. If you did not send an enquiry to IIM, you can ignore this email.",
    "",
    `Privacy: IIM uses the details you gave only to respond to this enquiry, and keeps them for up to ${months} months. To ask about your data, contact dpo@iim-africa.org.`,
    "",
    "Institute of Information Management",
    "Sent by the IIM AI Assistant",
  ];

  return {
    from: sender,
    to: enquiry.email,
    replyTo: enquiry.recipient,
    subject: `We received your enquiry (${enquiry.reference})`,
    text: lines.join("\n"),
  };
}

/* Alert to IIM staff. Contains no visitor details. */
function buildAlert(enquiry, kind, delivery, alertTo, sender) {
  const what = {
    department: `the enquiry email to ${delivery.to}`,
    copy: `the central copy to ${delivery.to}`,
  }[kind];

  const lines = [
    `The IIM AI Assistant could not send ${what} after ${delivery.attempts} attempts.`,
    "",
    `Reference: ${enquiry.reference}`,
    `Department: ${enquiry.departmentName || "General enquiries"}`,
    `Last error: ${delivery.lastError || "unknown"}`,
    "",
    "The enquiry is saved. Open the chatbot admin dashboard, go to Enquiries, read it there and press Resend once the problem is fixed.",
  ];

  return {
    from: sender,
    to: alertTo,
    subject: `Chatbot email delivery failed for enquiry ${enquiry.reference}`,
    text: lines.join("\n"),
  };
}

function createSmtpMailer() {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    return null;
  }

  const nodemailer = require("nodemailer");
  const port = Number(process.env.SMTP_PORT || 465);

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

function csvCell(value) {
  const text = String(value === undefined || value === null ? "" : value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;

  return `"${safe.replace(/"/g, '""')}"`;
}

/* Short, safe description of an email error for logs and the dashboard. */
function describeError(error) {
  return cleanLine((error && (error.response || error.message)) || "unknown error", 200);
}

module.exports = function registerEnquiryApi(app, options) {
  const enquiryPath = options.enquiryPath;
  const requireAdmin = options.requireAdmin;
  const rateLimit =
    options.rateLimit || ((request, response, next) => next());
  const mailer =
    options.mailer !== undefined ? options.mailer : createSmtpMailer();
  const retryDelays = options.retryDelaysMs || DEFAULT_RETRY_DELAYS_MS;
  const maxAttempts = retryDelays.length + 1;
  const minimumFillMs =
    options.minimumFillMs !== undefined ? options.minimumFillMs : MINIMUM_FILL_MS;
  const dailyLimit = Number(
    options.dailyLimit || process.env.ENQUIRY_DAILY_LIMIT || 300
  );
  const ackDailyLimit = Number(
    options.ackDailyLimit || process.env.ENQUIRY_ACK_DAILY_LIMIT || 300
  );

  const settingsStore = createSettingsStore(
    options.settingsPath ||
      path.join(path.dirname(enquiryPath), "enquiry-settings.json"),
    {
      defaultGeneralEmail:
        process.env.ENQUIRY_TO ||
        (options.getDefaultRecipient && options.getDefaultRecipient()),
    }
  );

  function sender() {
    return process.env.ENQUIRY_FROM || process.env.SMTP_USER;
  }

  function readAll() {
    if (!fs.existsSync(enquiryPath)) {
      return [];
    }

    return fs
      .readFileSync(enquiryPath, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }

  /* Synchronous writes keep concurrent requests from interleaving. */
  function writeAll(entries) {
    fs.mkdirSync(path.dirname(enquiryPath), { recursive: true });

    const temporaryPath = `${enquiryPath}.tmp`;
    fs.writeFileSync(
      temporaryPath,
      entries.map((entry) => JSON.stringify(entry)).join("\n") + (entries.length ? "\n" : ""),
      "utf8"
    );
    fs.renameSync(temporaryPath, enquiryPath);
  }

  function updateEntry(id, change) {
    const entries = readAll();
    const entry = entries.find((item) => item.id === id);

    if (!entry) {
      return null;
    }

    if (typeof change === "function") {
      change(entry);
    } else {
      Object.assign(entry, change);
    }

    writeAll(entries);

    return entry;
  }

  /* ---------- Email delivery, retries and alerts ---------- */

  const inFlight = new Set();

  function buildMessage(entry, kind) {
    const delivery = entry.deliveries[kind];

    if (kind === "department") {
      return buildEmail(entry, delivery.to, sender());
    }

    if (kind === "copy") {
      return buildCopyEmail(entry, delivery.to, sender());
    }

    return buildAcknowledgement(entry, sender(), settingsStore.load().retentionDays);
  }

  async function sendAlert(entry, kind) {
    const settings = settingsStore.load();
    const alertTo =
      settings.alertEmail || settings.centralCopy.email || settings.generalEmail;
    const delivery = entry.deliveries[kind];

    try {
      await mailer.sendMail(buildAlert(entry, kind, delivery, alertTo, sender()));
      updateEntry(entry.id, (stored) => {
        stored.alertSent = true;
      });
    } catch (error) {
      console.error(
        `Enquiry ${entry.reference}: delivery-failure alert to IIM also failed: ${describeError(error)}`
      );
    }
  }

  /*
   * One attempt at one email. Records the outcome on the stored
   * enquiry and schedules the next retry if one is left.
   */
  async function attempt(id, kind) {
    const key = `${id}:${kind}`;

    if (!mailer || inFlight.has(key)) {
      return null;
    }

    const entry = readAll().find((item) => item.id === id);
    const delivery = entry && entry.deliveries && entry.deliveries[kind];

    if (!delivery || !["pending", "failed"].includes(delivery.status)) {
      return delivery || null;
    }

    inFlight.add(key);

    try {
      await mailer.sendMail(buildMessage(entry, kind));

      return updateEntry(id, (stored) => {
        const record = stored.deliveries[kind];
        record.status = "sent";
        record.attempts += 1;
        record.sentAt = new Date().toISOString();
        record.lastError = "";
        record.nextAttemptAt = null;

        if (kind === "department") {
          stored.emailStatus = "sent";
        }
      });
    } catch (error) {
      const message = describeError(error);
      console.error(`Enquiry ${entry.reference}: ${kind} email failed: ${message}`);

      const updated = updateEntry(id, (stored) => {
        const record = stored.deliveries[kind];
        record.status = "failed";
        record.attempts += 1;
        record.lastError = message;
        record.lastAttemptAt = new Date().toISOString();

        const delay = retryDelays[record.attempts - 1];
        record.nextAttemptAt =
          record.attempts < maxAttempts && delay !== undefined
            ? new Date(Date.now() + delay).toISOString()
            : null;

        if (kind === "department") {
          stored.emailStatus = "failed";
        }
      });

      const record = updated && updated.deliveries[kind];

      /* Out of retries: tell IIM (not for a visitor's own bad address). */
      if (record && !record.nextAttemptAt && kind !== "acknowledgement" && !updated.alertSent) {
        await sendAlert(updated, kind);
      }

      return updated;
    } finally {
      inFlight.delete(key);
    }
  }

  function deliverRest(id) {
    Promise.all(
      ["copy", "acknowledgement"].map((kind) => attempt(id, kind))
    ).catch((error) => console.error("Enquiry delivery error:", error));
  }

  async function retryDue() {
    if (!mailer) {
      return;
    }

    const now = Date.now();

    for (const entry of readAll()) {
      for (const kind of DELIVERY_KINDS) {
        const delivery = entry.deliveries && entry.deliveries[kind];

        if (
          delivery &&
          delivery.status === "failed" &&
          delivery.nextAttemptAt &&
          Date.parse(delivery.nextAttemptAt) <= now
        ) {
          await attempt(entry.id, kind);
        }
      }
    }
  }

  /* ---------- Retention ---------- */

  function purgeExpired() {
    const { retentionDays } = settingsStore.load();
    const cutoff = Date.now() - retentionDays * DAY_MS;
    const entries = readAll();
    const kept = entries.filter((entry) => Date.parse(entry.at) >= cutoff);

    if (kept.length !== entries.length) {
      writeAll(kept);
      console.log(
        `Deleted ${entries.length - kept.length} enquiries older than ${retentionDays} days.`
      );
    }

    return entries.length - kept.length;
  }

  if (options.timers !== false) {
    const retryTimer = setInterval(() => {
      retryDue().catch((error) => console.error("Enquiry retry error:", error));
    }, options.retrySweepMs || 60 * 1000);
    retryTimer.unref();

    const purgeTimer = setInterval(() => {
      try {
        purgeExpired();
      } catch (error) {
        console.error("Enquiry clean-up error:", error);
      }
    }, DAY_MS);
    purgeTimer.unref();

    try {
      purgeExpired();
    } catch (error) {
      console.error("Enquiry clean-up error:", error);
    }
  }

  /* ---------- Public form ---------- */

  app.get("/api/enquiry/options", (request, response) => {
    response.set("Cache-Control", "no-store").json(publicOptions(settingsStore.load()));
  });

  function fakeSuccess(response) {
    return response.status(201).json({
      received: true,
      reference: createReference(),
    });
  }

  app.post("/api/enquiry", rateLimit, async (request, response) => {
    const body = request.body || {};

    /* Hidden field that people never fill in; bots often do. */
    if (typeof body.website === "string" && body.website.trim()) {
      return fakeSuccess(response);
    }

    /* Sent by our form: nobody completes it in under a few seconds. */
    if (typeof body.elapsedMs === "number" && body.elapsedMs < minimumFillMs) {
      return fakeSuccess(response);
    }

    let input;

    try {
      input = validateEnquiry(body);
    } catch (error) {
      return response.status(400).json({ error: error.message });
    }

    const settings = settingsStore.load();
    const entries = readAll();
    const now = Date.now();
    const lastDay = entries.filter((entry) => now - Date.parse(entry.at) < DAY_MS);

    /* The same person sending the same message again (double click, resend). */
    const duplicate = lastDay.find(
      (entry) =>
        entry.message === input.message &&
        ((input.email && entry.email === input.email) ||
          (input.phone && entry.phone === input.phone))
    );

    if (duplicate) {
      return response.status(201).json({
        received: true,
        reference: duplicate.reference,
        duplicate: true,
        emailed: duplicate.emailStatus === "sent",
      });
    }

    /* Flood protection across all visitors. */
    if (dailyLimit > 0 && lastDay.length >= dailyLimit) {
      console.error("Enquiry daily limit reached; new enquiries are being refused.");

      return response.status(429).json({
        error: `IIM is receiving an unusually high number of enquiries. Please email ${settings.generalEmail} directly.`,
      });
    }

    const routing = resolveRouting(settings, input.department, input.confidential);
    const emptyDelivery = (to) => ({
      to,
      status: mailer ? "pending" : "not_configured",
      attempts: 0,
      lastError: "",
      nextAttemptAt: null,
    });

    const deliveries = {
      department: emptyDelivery(routing.recipient),
    };

    if (routing.copyTo) {
      deliveries.copy = emptyDelivery(routing.copyTo);
    }

    if (input.email && settings.acknowledgementEnabled) {
      const address = input.email.toLowerCase();
      const acksToAddress = lastDay.filter(
        (entry) =>
          entry.email &&
          entry.email.toLowerCase() === address &&
          entry.deliveries &&
          entry.deliveries.acknowledgement &&
          entry.deliveries.acknowledgement.status !== "skipped"
      ).length;
      const acksToday = lastDay.filter(
        (entry) =>
          entry.deliveries &&
          entry.deliveries.acknowledgement &&
          entry.deliveries.acknowledgement.status !== "skipped"
      ).length;

      deliveries.acknowledgement =
        acksToAddress < ACKS_PER_ADDRESS_PER_DAY && (ackDailyLimit <= 0 || acksToday < ackDailyLimit)
          ? emptyDelivery(input.email)
          : { to: input.email, status: "skipped", attempts: 0, lastError: "daily limit" };
    }

    const enquiry = {
      id: crypto.randomUUID(),
      reference: createReference(),
      at: new Date(now).toISOString(),
      name: input.name,
      email: input.email,
      phone: input.phone,
      preferredContact: input.preferredContact,
      message: input.message,
      embedded: input.embedded,
      department: routing.departmentId,
      departmentName: routing.departmentName,
      recipient: routing.recipient,
      confidential: routing.confidential,
      status: "new",
      emailStatus: deliveries.department.status,
      deliveries,
      alertSent: false,
    };

    try {
      fs.mkdirSync(path.dirname(enquiryPath), { recursive: true });
      fs.appendFileSync(enquiryPath, `${JSON.stringify(enquiry)}\n`, "utf8");
    } catch (error) {
      console.error("Enquiry could not be saved:", error);

      return response.status(500).json({
        error: `Your enquiry could not be sent. Please email ${settings.generalEmail} directly.`,
      });
    }

    let emailed = false;

    if (mailer) {
      const updated = await attempt(enquiry.id, "department");
      emailed = Boolean(updated && updated.emailStatus === "sent");
      deliverRest(enquiry.id);
    }

    response.status(201).json({
      received: true,
      reference: enquiry.reference,
      department: routing.departmentName,
      acknowledgement: Boolean(deliveries.acknowledgement && deliveries.acknowledgement.status !== "skipped"),
      emailed,
    });
  });

  /* ---------- Admin: enquiries ---------- */

  /* An email to IIM that failed and will not be retried. */
  function hasProblem(entry) {
    if (!entry.deliveries) {
      return entry.emailStatus === "failed";
    }

    return ["department", "copy"].some((kind) => {
      const delivery = entry.deliveries[kind];
      return delivery && delivery.status === "failed" && !delivery.nextAttemptAt;
    });
  }

  function buildReport(entries) {
    const now = Date.now();
    const count = (test) => entries.filter(test).length;
    const byDepartment = {};

    for (const entry of entries) {
      const name = entry.departmentName || "General enquiries";
      byDepartment[name] = (byDepartment[name] || 0) + 1;
    }

    return {
      last7Days: count((entry) => now - Date.parse(entry.at) < 7 * DAY_MS),
      last30Days: count((entry) => now - Date.parse(entry.at) < 30 * DAY_MS),
      confidential: count((entry) => entry.confidential),
      emailProblems: count(hasProblem),
      byDepartment,
    };
  }

  app.get("/api/admin/enquiries", requireAdmin, (request, response) => {
    const entries = readAll();
    const settings = settingsStore.load();
    const count = (status) =>
      entries.filter((entry) => entry.status === status).length;

    response.set("Cache-Control", "no-store").json({
      summary: {
        total: entries.length,
        new: count("new"),
        inProgress: count("in_progress"),
        closed: count("closed"),
      },
      report: buildReport(entries),
      emailConfigured: Boolean(mailer),
      routingEnabled: settings.routingEnabled,
      retentionDays: settings.retentionDays,
      departments: settings.departments.map(({ id, name }) => ({ id, name })),
      entries: entries.slice().reverse(),
    });
  });

  app.get("/api/admin/enquiries.csv", requireAdmin, (request, response) => {
    const columns = [
      ["reference", (entry) => entry.reference],
      ["received", (entry) => entry.at],
      ["status", (entry) => entry.status],
      ["department", (entry) => entry.departmentName || "General enquiries"],
      ["sent_to", (entry) => entry.recipient || ""],
      ["confidential", (entry) => (entry.confidential ? "yes" : "no")],
      ["name", (entry) => entry.name],
      ["email", (entry) => entry.email],
      ["phone", (entry) => entry.phone],
      ["preferred_reply", (entry) => entry.preferredContact],
      ["department_email", (entry) => entry.emailStatus],
      ["central_copy", (entry) => (entry.deliveries && entry.deliveries.copy ? entry.deliveries.copy.status : "none")],
      ["acknowledgement", (entry) => (entry.deliveries && entry.deliveries.acknowledgement ? entry.deliveries.acknowledgement.status : "none")],
      ["message", (entry) => (entry.confidential ? "[confidential: read it in the dashboard]" : entry.message)],
    ];

    const rows = readAll().map((entry) =>
      columns.map(([, read]) => csvCell(read(entry))).join(",")
    );

    response
      .set("Cache-Control", "no-store")
      .type("text/csv")
      .attachment("iim-chatbot-enquiries.csv")
      .send(`${columns.map(([name]) => name).join(",")}\n${rows.join("\n")}\n`);
  });

  app.patch("/api/admin/enquiries/:id", requireAdmin, (request, response) => {
    const status = (request.body || {}).status;

    if (!STATUSES.has(status)) {
      return response.status(400).json({
        error: "Status must be new, in_progress or closed.",
      });
    }

    const entry = updateEntry(request.params.id, { status });

    if (!entry) {
      return response.status(404).json({ error: "Enquiry not found." });
    }

    response.json({ enquiry: entry });
  });

  /* Erasure on request, or removing spam. */
  app.delete("/api/admin/enquiries/:id", requireAdmin, (request, response) => {
    const entries = readAll();
    const kept = entries.filter((entry) => entry.id !== request.params.id);

    if (kept.length === entries.length) {
      return response.status(404).json({ error: "Enquiry not found." });
    }

    writeAll(kept);
    response.json({ deleted: true });
  });

  app.post("/api/admin/enquiries/:id/resend", requireAdmin, async (request, response) => {
    if (!mailer) {
      return response.status(400).json({
        error: "Email sending is not set up yet, so nothing can be resent.",
      });
    }

    const entry = updateEntry(request.params.id, (stored) => {
      for (const kind of DELIVERY_KINDS) {
        const delivery = stored.deliveries && stored.deliveries[kind];

        if (delivery && ["failed", "not_configured"].includes(delivery.status)) {
          delivery.status = "pending";
          delivery.attempts = 0;
          delivery.nextAttemptAt = null;
        }
      }

      stored.alertSent = false;
    });

    if (!entry) {
      return response.status(404).json({ error: "Enquiry not found." });
    }

    if (!entry.deliveries) {
      return response.status(400).json({ error: "This enquiry was saved before resending was available." });
    }

    for (const kind of DELIVERY_KINDS) {
      await attempt(entry.id, kind);
    }

    response.json({ enquiry: readAll().find((item) => item.id === entry.id) });
  });

  /* ---------- Admin: settings ---------- */

  app.get("/api/admin/enquiry-settings", requireAdmin, (request, response) => {
    response.set("Cache-Control", "no-store").json({
      settings: settingsStore.load(),
      emailConfigured: Boolean(mailer),
      sender: sender() || "",
    });
  });

  app.put("/api/admin/enquiry-settings", requireAdmin, (request, response) => {
    try {
      const settings = settingsStore.save(request.body || {});
      response.json({ settings });
    } catch (error) {
      if (error.code) {
        console.error("Enquiry settings could not be saved:", error);
        return response.status(500).json({ error: "Settings could not be saved." });
      }

      response.status(400).json({ error: error.message });
    }
  });

  app.post("/api/admin/enquiry-settings/test-email", requireAdmin, async (request, response) => {
    const to = cleanLine((request.body || {}).to, 254);

    if (!EMAIL_PATTERN.test(to)) {
      return response.status(400).json({ error: "Enter a valid email address to send the test to." });
    }

    if (!mailer) {
      return response.status(400).json({
        error: "Email sending is not set up yet (SMTP settings missing on the server).",
      });
    }

    try {
      await mailer.sendMail({
        from: sender(),
        to,
        subject: "Test email from the IIM AI Assistant",
        text:
          "This is a test from the IIM AI Assistant admin dashboard. " +
          "If you can read it, enquiry emails can be delivered to this address.",
      });
      response.json({ sent: true });
    } catch (error) {
      response.status(502).json({ error: `The email could not be sent: ${describeError(error)}` });
    }
  });

  return { retryDue, purgeExpired, settingsStore };
};

module.exports.validateEnquiry = validateEnquiry;
module.exports.buildEmail = buildEmail;
module.exports.buildAcknowledgement = buildAcknowledgement;
