"use strict";

/*
 * Enquiry form: validation, storage, email, admin tracking,
 * spam trap and rate limit.
 */

const assert = require("assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const express = require("express");
const nodemailer = require("nodemailer");

const registerEnquiryApi = require("../enquiry-api");
const { validateEnquiry } = registerEnquiryApi;

const workDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "iim-enquiry-"));
const ADMIN_PASSWORD = "enquiry-admin-password";

const valid = {
  name: "Ada Obi",
  email: "ada@example.com",
  phone: "+234 803 123 4567",
  preferredContact: "whatsapp",
  message: "How do I renew my CDPO certification this year?",
  consent: true,
};

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function post(base, body, headers = {}) {
  return fetch(`${base}/api/enquiry`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function testValidation() {
  assert.doesNotThrow(() => validateEnquiry(valid));

  const rejects = (changes, pattern) =>
    assert.throws(() => validateEnquiry({ ...valid, ...changes }), pattern);

  rejects({ name: " " }, /name/);
  rejects({ email: "not-an-email" }, /valid email/);
  rejects({ phone: "12" }, /valid phone/);
  rejects({ phone: "call me maybe" }, /valid phone/);
  rejects({ email: "", phone: "" }, /email address or a phone/);
  rejects({ preferredContact: "pigeon" }, /how you'd like/);
  rejects({ preferredContact: "email", email: "" }, /email address/);
  rejects({ preferredContact: "phone", phone: "" }, /phone number/);
  rejects({ message: "hi" }, /more detail/);
  rejects({ consent: false }, /confirm/);
  rejects({ consent: "true" }, /confirm/);

  const cleaned = validateEnquiry({ ...valid, name: "Ada\r\nBcc: evil@example.com" });
  assert(!/[\r\n]/.test(cleaned.name), "line breaks removed from single-line fields");
}

async function testWithMailer() {
  const sent = [];
  const transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
  const mailer = {
    async sendMail(message) {
      const info = await transport.sendMail(message);
      sent.push({ message, raw: info.message.toString() });
      return info;
    },
  };

  const enquiryPath = path.join(workDirectory, "with-mailer", "enquiries.jsonl");
  const app = express();
  app.use(express.json());
  const requireAdmin = (request, response, next) =>
    request.get("x-admin-password") === ADMIN_PASSWORD
      ? next()
      : response.status(401).json({ error: "no" });

  process.env.SMTP_USER = "assistant@myiim.network";
  registerEnquiryApi(app, {
    enquiryPath,
    requireAdmin,
    mailer,
    getDefaultRecipient: () => "info@iim-africa.org",
  });

  const server = await listen(app);
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    /* Header-injection attempt in the name is neutralised. */
    const response = await post(base, { ...valid, name: "Ada\r\nBcc: evil@example.com" });
    const result = await response.json();
    assert.equal(response.status, 201, JSON.stringify(result));
    assert.match(result.reference, /^IIM-[A-Z2-9]{6}$/);
    assert.equal(result.emailed, true);

    /* The department email is sent before the reply; the copy and acknowledgement follow. */
    assert(sent.length >= 1);
    const { message, raw } = sent[0];
    assert.equal(message.to, "info@iim-africa.org");
    assert.equal(message.from, "assistant@myiim.network");
    assert.equal(message.replyTo, "ada@example.com", "IIM can reply straight to the visitor");
    assert(message.subject.includes(result.reference));
    assert(message.text.includes(valid.message));
    assert(message.text.includes("Preferred reply: WhatsApp"));
    assert(!/^bcc:/im.test(raw), "no injected Bcc header");

    const stored = fs.readFileSync(enquiryPath, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(stored.length, 1);
    assert.equal(stored[0].emailStatus, "sent");
    assert.equal(stored[0].status, "new");

    /* Admin list and status changes. */
    assert.equal((await fetch(`${base}/api/admin/enquiries`)).status, 401);

    const admin = (url, options = {}) =>
      fetch(`${base}${url}`, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Password": ADMIN_PASSWORD,
        },
      });

    const listed = await (await admin("/api/admin/enquiries")).json();
    assert.equal(listed.emailConfigured, true);
    assert.equal(listed.summary.new, 1);

    const id = listed.entries[0].id;
    assert.equal(
      (await admin(`/api/admin/enquiries/${id}`, { method: "PATCH", body: JSON.stringify({ status: "done" }) })).status,
      400
    );
    assert.equal(
      (await admin("/api/admin/enquiries/missing", { method: "PATCH", body: JSON.stringify({ status: "closed" }) })).status,
      404
    );
    assert.equal(
      (await admin(`/api/admin/enquiries/${id}`, { method: "PATCH", body: JSON.stringify({ status: "in_progress" }) })).status,
      200
    );

    const after = await (await admin("/api/admin/enquiries")).json();
    assert.deepEqual(after.summary, { total: 1, new: 0, inProgress: 1, closed: 0 });
  } finally {
    await close(server);
    delete process.env.SMTP_USER;
  }
}

async function testFailingMailerStillSaves() {
  const enquiryPath = path.join(workDirectory, "failing", "enquiries.jsonl");
  const app = express();
  app.use(express.json());
  registerEnquiryApi(app, {
    enquiryPath,
    requireAdmin: (request, response, next) => next(),
    mailer: {
      async sendMail() {
        throw new Error("SMTP connection refused");
      },
    },
  });

  const server = await listen(app);
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const response = await post(base, valid);
    const result = await response.json();
    assert.equal(response.status, 201, "visitor's enquiry is still accepted");
    assert.equal(result.emailed, false);

    const stored = JSON.parse(fs.readFileSync(enquiryPath, "utf8").trim());
    assert.equal(stored.emailStatus, "failed", "staff can see the email failed");
  } finally {
    await close(server);
  }
}

async function closedPortUrl() {
  const probe = http.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${probe.address().port}`;
  await new Promise((resolve) => probe.close(resolve));
  return url;
}

async function testMainServer() {
  process.env.OLLAMA_BASE_URL = await closedPortUrl();
  process.env.KNOWLEDGE_DATA_PATH = path.join(workDirectory, "server", "knowledge-base.json");
  process.env.ADMIN_PASSWORD = ADMIN_PASSWORD;
  process.env.TRUST_PROXY = "1";
  process.env.ENQUIRY_LIMIT_PER_10_MINUTES = "3";
  for (const name of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS"]) {
    process.env[name] = "";
  }

  const { startServer } = require("../server");
  const server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const enquiryPath = path.join(workDirectory, "server", "enquiries.jsonl");
  const visitor = { "X-Forwarded-For": "203.0.113.50" };

  try {
    /* Bots filling the hidden field get a normal-looking reply but nothing is saved. */
    const trapped = await post(base, { ...valid, website: "http://spam.example" }, visitor);
    assert.equal(trapped.status, 201);
    assert(!fs.existsSync(enquiryPath), "spam not stored");

    const invalid = await post(base, { ...valid, consent: false }, visitor);
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).error, /confirm/);

    const accepted = await post(base, valid, visitor);
    const result = await accepted.json();
    assert.equal(accepted.status, 201);
    assert.equal(result.emailed, false, "no SMTP configured");

    const stored = JSON.parse(fs.readFileSync(enquiryPath, "utf8").trim());
    assert.equal(stored.emailStatus, "not_configured");
    assert.equal(stored.reference, result.reference);

    const listed = await (await fetch(`${base}/api/admin/enquiries`, {
      headers: { "X-Admin-Password": ADMIN_PASSWORD, ...visitor },
    })).json();
    assert.equal(listed.emailConfigured, false);
    assert.equal(listed.summary.total, 1);

    /* Limit of 3 per 10 minutes per visitor; the trap and invalid attempts count too. */
    assert.equal((await post(base, valid, visitor)).status, 429);
    assert.equal(
      (await post(base, valid, { "X-Forwarded-For": "203.0.113.51" })).status,
      201,
      "other visitors unaffected"
    );
  } finally {
    await close(server);
  }
}

/* ---------- Departmental routing, copies, acknowledgements ---------- */

const { validateSettings, defaultSettings, resolveRouting } = require("../enquiry-settings");

function recordingMailer(failFor = () => false) {
  const transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
  const sent = [];
  const failed = [];

  return {
    sent,
    failed,
    async sendMail(message) {
      if (failFor(message)) {
        failed.push(message);
        throw new Error("550 mailbox unavailable");
      }

      const info = await transport.sendMail(message);
      sent.push({ ...message, raw: info.message.toString() });
      return info;
    },
  };
}

async function waitFor(check, what) {
  for (let i = 0; i < 100; i += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

async function startApp(name, mailer, extra = {}) {
  const directory = path.join(workDirectory, name);
  const enquiryPath = path.join(directory, "enquiries.jsonl");
  const app = express();
  app.use(express.json());
  const requireAdmin = (request, response, next) =>
    request.get("x-admin-password") === ADMIN_PASSWORD
      ? next()
      : response.status(401).json({ error: "no" });

  const api = registerEnquiryApi(app, {
    enquiryPath,
    requireAdmin,
    mailer,
    timers: false,
    getDefaultRecipient: () => "info@iim-africa.org",
    ...extra,
  });

  const server = await listen(app);
  const base = `http://127.0.0.1:${server.address().port}`;
  const admin = (url, options = {}) =>
    fetch(`${base}${url}`, {
      ...options,
      headers: { "Content-Type": "application/json", "X-Admin-Password": ADMIN_PASSWORD },
    });
  const stored = () =>
    fs.existsSync(enquiryPath)
      ? fs.readFileSync(enquiryPath, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse)
      : [];

  return { server, base, admin, stored, api, enquiryPath, directory };
}

function testSettingsRules() {
  const good = defaultSettings();
  assert.doesNotThrow(() => validateSettings(good));
  assert.equal(good.routingEnabled, false, "routing starts switched off until IIM confirms the list");
  assert.equal(good.centralCopy.email, "iimafrica2014@gmail.com");
  assert(good.departments.find((d) => d.email === "dpo@iim-africa.org").confidential, "DPO is confidential");

  const bad = (change, pattern) => {
    const copy = JSON.parse(JSON.stringify(good));
    change(copy);
    assert.throws(() => validateSettings(copy), pattern);
  };

  bad((s) => { s.generalEmail = "nope"; }, /general enquiries email/);
  bad((s) => { s.departments[1].email = "membership at iim"; }, /valid email address for "Membership"/);
  bad((s) => { s.departments.push({ ...s.departments[1] }); }, /Two departments/);
  bad((s) => { s.departments.forEach((d) => { d.active = false; }); }, /At least one department/);
  bad((s) => { s.departments = []; }, /at least one department/);
  bad((s) => { s.retentionDays = 5; }, /between 30 and 3650/);
  bad((s) => { s.centralCopy = { enabled: true, email: "" }; }, /central copy/);

  /* Routing decisions. */
  const on = { ...good, routingEnabled: true };
  assert.equal(resolveRouting(good, "training").recipient, "info@iim-africa.org", "routing off: general address");
  assert.equal(resolveRouting(on, "training").recipient, "training@iim-africa.org");
  assert.equal(resolveRouting(on, "training").copyTo, "iimafrica2014@gmail.com");
  assert.equal(resolveRouting(on, "data-protection").copyTo, "", "DPO never copied");
  assert.equal(resolveRouting(on, "training", true).copyTo, "", "visitor-marked confidential never copied");
  assert.equal(resolveRouting(on, "no-such-team").recipient, "info@iim-africa.org", "unknown department falls back to general");
}

async function testRoutingAndAcknowledgement() {
  const mailer = recordingMailer();
  process.env.SMTP_USER = "chatbot@iim-africa.org";
  const app = await startApp("routing", mailer);

  try {
    /* Public options list names only, never addresses. */
    const optionsText = await (await fetch(`${app.base}/api/enquiry/options`)).text();
    assert(optionsText.includes("Training and courses"));
    assert(!optionsText.includes("@"), "department emails are not exposed publicly");

    /* Switch routing on through the admin settings. */
    assert.equal((await fetch(`${app.base}/api/admin/enquiry-settings`)).status, 401);
    const { settings } = await (await app.admin("/api/admin/enquiry-settings")).json();
    settings.routingEnabled = true;
    const saved = await app.admin("/api/admin/enquiry-settings", { method: "PUT", body: JSON.stringify(settings) });
    assert.equal(saved.status, 200);
    assert(fs.existsSync(path.join(app.directory, "enquiry-settings.json")), "settings stored in the data folder");

    const invalid = { ...settings, generalEmail: "bad" };
    assert.equal((await app.admin("/api/admin/enquiry-settings", { method: "PUT", body: JSON.stringify(invalid) })).status, 400);

    /* A training enquiry: department + central copy + acknowledgement. */
    const response = await post(app.base, { ...valid, department: "training", message: "When does the next records management course start?" });
    const result = await response.json();
    assert.equal(response.status, 201, JSON.stringify(result));
    assert.equal(result.emailed, true);
    assert.equal(result.department, "Training and courses");
    await waitFor(() => mailer.sent.length === 3, "three emails");

    const byTo = (to) => mailer.sent.find((m) => m.to === to);
    const toDepartment = byTo("training@iim-africa.org");
    const copy = byTo("iimafrica2014@gmail.com");
    const ack = byTo("ada@example.com");

    assert(toDepartment && copy && ack, "department, copy and acknowledgement all sent");
    assert.equal(toDepartment.replyTo, "ada@example.com");
    assert(toDepartment.subject.includes(result.reference));
    assert(copy.subject.startsWith("[Copy]"));
    assert.equal(copy.replyTo, "training@iim-africa.org", "replies to the copy go to the department, not the visitor");
    assert(ack.text.includes(result.reference), "acknowledgement carries the reference");
    assert(!ack.text.includes("records management course"), "acknowledgement does not echo the message");
    assert.equal(ack.replyTo, "training@iim-africa.org");

    await waitFor(() => {
      const entry = app.stored()[0];
      return entry && entry.deliveries.copy.status === "sent" && entry.deliveries.acknowledgement.status === "sent";
    }, "deliveries recorded");

    /* DPO enquiry: never copied centrally. */
    mailer.sent.length = 0;
    await post(app.base, { ...valid, department: "data-protection", message: "Please tell me what personal data IIM holds about me." });
    await waitFor(() => mailer.sent.length === 2, "DPO emails");
    assert(mailer.sent.some((m) => m.to === "dpo@iim-africa.org" && m.subject.startsWith("[Confidential]")));
    assert(!mailer.sent.some((m) => m.to === "iimafrica2014@gmail.com"), "no central copy for DPO");

    /* Visitor-marked confidential: no central copy either. */
    mailer.sent.length = 0;
    await post(app.base, { ...valid, department: "membership", confidential: true, message: "A private matter about my membership fees." });
    await waitFor(() => mailer.sent.length === 2, "confidential emails");
    assert(!mailer.sent.some((m) => m.to === "iimafrica2014@gmail.com"));

    /* Report and CSV. */
    const listed = await (await app.admin("/api/admin/enquiries")).json();
    assert.equal(listed.summary.total, 3);
    assert.equal(listed.report.confidential, 2);
    assert.equal(listed.report.byDepartment["Training and courses"], 1);
    assert.equal(listed.routingEnabled, true);

    const csv = await (await app.admin("/api/admin/enquiries.csv")).text();
    assert(csv.startsWith("reference,received,status,department"));
    assert(csv.includes("records management course"), "ordinary messages exported");
    assert(!csv.includes("personal data IIM holds"), "confidential messages kept out of the export");

    /* Erasure. */
    const dpoEntry = listed.entries.find((entry) => entry.department === "data-protection");
    assert.equal((await app.admin(`/api/admin/enquiries/${dpoEntry.id}`, { method: "DELETE" })).status, 200);
    assert.equal(app.stored().length, 2);
    assert.equal((await app.admin(`/api/admin/enquiries/${dpoEntry.id}`, { method: "DELETE" })).status, 404);

    /* Test email from the dashboard. */
    assert.equal((await app.admin("/api/admin/enquiry-settings/test-email", { method: "POST", body: JSON.stringify({ to: "x" }) })).status, 400);
    assert.equal((await app.admin("/api/admin/enquiry-settings/test-email", { method: "POST", body: JSON.stringify({ to: "staff@iim-africa.org" }) })).status, 200);
  } finally {
    await close(app.server);
    delete process.env.SMTP_USER;
  }
}

async function testRoutingOffSendsToGeneral() {
  const mailer = recordingMailer();
  const app = await startApp("routing-off", mailer);

  try {
    const result = await (await post(app.base, { ...valid, department: "training" })).json();
    await waitFor(() => mailer.sent.length === 3, "emails");
    assert(mailer.sent.some((m) => m.to === "info@iim-africa.org"), "routing off: general address");
    assert(!mailer.sent.some((m) => m.to === "training@iim-africa.org"));
    assert.equal(app.stored()[0].departmentName, "Training and courses", "topic still recorded for reports");
    assert.match(result.reference, /^IIM-[A-Z2-9]{6}$/);
  } finally {
    await close(app.server);
  }
}

async function testRetriesAlertsAndResend() {
  let departmentDown = true;
  const mailer = recordingMailer((message) => departmentDown && message.to === "info@iim-africa.org");
  const app = await startApp("retries", mailer, { retryDelaysMs: [1, 1] });

  try {
    const response = await post(app.base, valid);
    const result = await response.json();
    assert.equal(response.status, 201, "visitor still gets a reference");
    assert.equal(result.emailed, false);

    let entry = app.stored()[0];
    assert.equal(entry.deliveries.department.status, "failed");
    assert.equal(entry.deliveries.department.attempts, 1);
    assert(entry.deliveries.department.nextAttemptAt, "retry scheduled");

    /* Two retries, then give up and alert IIM. */
    for (let i = 0; i < 2; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await app.api.retryDue();
    }

    entry = app.stored()[0];
    assert.equal(entry.deliveries.department.attempts, 3);
    assert.equal(entry.deliveries.department.nextAttemptAt, null, "no more retries");
    assert(entry.deliveries.department.lastError.includes("550"));

    await waitFor(() => mailer.sent.some((m) => /delivery failed/.test(m.subject)), "failure alert");
    const alert = mailer.sent.find((m) => /delivery failed/.test(m.subject));
    assert.equal(alert.to, "iimafrica2014@gmail.com", "alert goes to the central address");
    assert(!alert.text.includes(valid.message) && !alert.text.includes(valid.email), "alert has no visitor details");
    assert(app.stored()[0].alertSent);

    const listed = await (await app.admin("/api/admin/enquiries")).json();
    assert.equal(listed.report.emailProblems, 1, "dashboard counts the failure");

    /* Fixed: staff press Resend. */
    departmentDown = false;
    const resent = await (await app.admin(`/api/admin/enquiries/${entry.id}/resend`, { method: "POST" })).json();
    assert.equal(resent.enquiry.deliveries.department.status, "sent");
    assert.equal(resent.enquiry.emailStatus, "sent");
    assert.equal((await (await app.admin("/api/admin/enquiries")).json()).report.emailProblems, 0);
  } finally {
    await close(app.server);
  }
}

async function testSpamAndDuplicates() {
  const mailer = recordingMailer();
  const app = await startApp("spam", mailer, { dailyLimit: 3 });

  try {
    /* Filled in faster than a person could: looks accepted, nothing saved. */
    const fast = await post(app.base, { ...valid, elapsedMs: 400 });
    assert.equal(fast.status, 201);
    assert.equal(app.stored().length, 0);

    const links = await post(app.base, { ...valid, message: "Buy now http://a.example http://b.example http://c.example" });
    assert.equal(links.status, 400);
    assert.match((await links.json()).error, /links/);

    const urlName = await post(app.base, { ...valid, name: "http://spam.example" });
    assert.equal(urlName.status, 400);

    /* Same person, same message: one enquiry, same reference. */
    const first = await (await post(app.base, { ...valid, elapsedMs: 9000 })).json();
    const again = await (await post(app.base, valid)).json();
    assert.equal(again.reference, first.reference);
    assert.equal(again.duplicate, true);
    assert.equal(app.stored().length, 1);

    /* Acknowledgements to one address are capped. */
    for (let i = 0; i < 3; i += 1) {
      await post(app.base, { ...valid, message: `Another separate question number ${i} please` });
    }

    const entries = app.stored();
    assert.equal(entries.length, 3, "daily limit of 3 reached");
    const blocked = await post(app.base, { ...valid, email: "other@example.com", message: "One more different enquiry here" });
    assert.equal(blocked.status, 429, "flood protection across all visitors");
  } finally {
    await close(app.server);
  }
}

async function testAcknowledgementCap() {
  const mailer = recordingMailer();
  const app = await startApp("ack-cap", mailer);

  try {
    for (let i = 0; i < 4; i += 1) {
      await post(app.base, { ...valid, message: `Separate question number ${i} about membership` });
    }

    const statuses = app.stored().map((entry) => entry.deliveries.acknowledgement.status);
    assert.equal(statuses.filter((status) => status === "skipped").length, 1, "at most 3 acknowledgements per address per day");
  } finally {
    await close(app.server);
  }
}

async function testRetention() {
  const app = await startApp("retention", null);

  try {
    const old = {
      id: "old", reference: "IIM-OLD111", at: new Date(Date.now() - 400 * 24 * 3600 * 1000).toISOString(),
      name: "Old", email: "old@example.com", message: "old enquiry", status: "closed",
    };
    const recent = { ...old, id: "recent", reference: "IIM-NEW111", at: new Date().toISOString() };
    fs.mkdirSync(path.dirname(app.enquiryPath), { recursive: true });
    fs.writeFileSync(app.enquiryPath, `${JSON.stringify(old)}\n${JSON.stringify(recent)}\n`);

    assert.equal(app.api.purgeExpired(), 1, "enquiries older than 365 days are deleted");
    assert.deepEqual(app.stored().map((entry) => entry.id), ["recent"]);
  } finally {
    await close(app.server);
  }
}

function testFeedbackRetention() {
  const registerFeedbackApi = require("../feedback-api");
  const feedbackPath = path.join(workDirectory, "feedback", "feedback.jsonl");
  fs.mkdirSync(path.dirname(feedbackPath), { recursive: true });

  const old = { at: new Date(Date.now() - 400 * 24 * 3600 * 1000).toISOString(), rating: "up", question: "old" };
  const recent = { ...old, at: new Date().toISOString(), question: "recent" };
  fs.writeFileSync(feedbackPath, `${JSON.stringify(old)}\n${JSON.stringify(recent)}\n`);

  const { purgeExpired } = registerFeedbackApi(express(), {
    feedbackPath,
    requireAdmin: (request, response, next) => next(),
    getRetentionDays: () => 365,
    timers: false,
  });

  assert.equal(purgeExpired(), 1, "ratings older than the retention period are deleted");
  const left = fs.readFileSync(feedbackPath, "utf8").trim().split("\n").map(JSON.parse);
  assert.deepEqual(left.map((entry) => entry.question), ["recent"]);
}

async function main() {
  try {
    testFeedbackRetention();
    testValidation();
    testSettingsRules();
    await testWithMailer();
    await testFailingMailerStillSaves();
    await testRoutingAndAcknowledgement();
    await testRoutingOffSendsToGeneral();
    await testRetriesAlertsAndResend();
    await testSpamAndDuplicates();
    await testAcknowledgementCap();
    await testRetention();
    await testMainServer();
    console.log("Enquiry tests passed.");
  } finally {
    fs.rmSync(workDirectory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
