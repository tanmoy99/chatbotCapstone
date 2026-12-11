"use strict";

/*
 * Enquiry settings that IIM staff change in the admin dashboard,
 * without touching code: departments and their email addresses,
 * whether routing is switched on, the central monitoring copy,
 * visitor acknowledgements and how long enquiries are kept.
 *
 * Stored as JSON beside the knowledge base (for example
 * /var/lib/iim-chatbot/enquiry-settings.json), so it survives
 * code updates and is included in the daily backup.
 */

const fs = require("fs");
const path = require("path");

const EMAIL_PATTERN = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[A-Za-z]{2,}$/;
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MAX_DEPARTMENTS = 30;

/*
 * Starting point, taken from the contacts in IIM's approved
 * knowledge base. Routing stays off until IIM's Secretariat has
 * confirmed the list; until then everything goes to the general
 * address, as before.
 */
function defaultSettings() {
  return {
    routingEnabled: false,
    generalEmail: "info@iim-africa.org",
    centralCopy: {
      enabled: true,
      email: "iimafrica2014@gmail.com",
    },
    acknowledgementEnabled: true,
    alertEmail: "",
    retentionDays: 365,
    departments: [
      {
        id: "general",
        name: "General enquiries",
        email: "info@iim-africa.org",
        active: true,
        confidential: false,
      },
      {
        id: "membership",
        name: "Membership",
        email: "membership@iim-africa.org",
        active: true,
        confidential: false,
      },
      {
        id: "certification",
        name: "Certification and examinations",
        email: "certification@iim-africa.org",
        active: true,
        confidential: false,
      },
      {
        id: "training",
        name: "Training and courses",
        email: "training@iim-africa.org",
        active: true,
        confidential: false,
      },
      {
        id: "registrar",
        name: "Registrar",
        email: "registrar@iim-africa.org",
        active: true,
        confidential: false,
      },
      {
        id: "data-protection",
        name: "Data protection (DPO)",
        email: "dpo@iim-africa.org",
        active: true,
        confidential: true,
      },
    ],
  };
}

function cleanLine(value, maximumLength) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, maximumLength);
}

function cleanEmail(value) {
  return cleanLine(value, 254).toLowerCase();
}

function slug(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/*
 * Checks settings sent from the dashboard. Returns clean settings
 * or throws an Error whose message is shown to the admin.
 */
function validateSettings(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Settings are missing.");
  }

  const generalEmail = cleanEmail(input.generalEmail);

  if (!EMAIL_PATTERN.test(generalEmail)) {
    throw new Error("Enter a valid general enquiries email address.");
  }

  const centralInput = input.centralCopy || {};
  const centralCopy = {
    enabled: centralInput.enabled === true,
    email: cleanEmail(centralInput.email),
  };

  if (centralCopy.email && !EMAIL_PATTERN.test(centralCopy.email)) {
    throw new Error("Enter a valid email address for the central copy.");
  }

  if (centralCopy.enabled && !centralCopy.email) {
    throw new Error("Enter the central copy address, or switch the central copy off.");
  }

  const alertEmail = cleanEmail(input.alertEmail);

  if (alertEmail && !EMAIL_PATTERN.test(alertEmail)) {
    throw new Error("Enter a valid email address for delivery-failure alerts.");
  }

  const retentionDays = Number(input.retentionDays);

  if (!Number.isInteger(retentionDays) || retentionDays < 30 || retentionDays > 3650) {
    throw new Error("Keep enquiries for between 30 and 3650 days.");
  }

  if (!Array.isArray(input.departments) || !input.departments.length) {
    throw new Error("Add at least one department.");
  }

  if (input.departments.length > MAX_DEPARTMENTS) {
    throw new Error(`Use at most ${MAX_DEPARTMENTS} departments.`);
  }

  const seen = new Set();
  const departments = input.departments.map((item, index) => {
    const row = item || {};
    const name = cleanLine(row.name, 80);
    const email = cleanEmail(row.email);
    const id = cleanLine(row.id, 40).toLowerCase() || slug(name);
    const label = name || `Department ${index + 1}`;

    if (name.length < 2) {
      throw new Error(`Department ${index + 1} needs a name.`);
    }

    if (!EMAIL_PATTERN.test(email)) {
      throw new Error(`Enter a valid email address for "${label}".`);
    }

    if (!ID_PATTERN.test(id)) {
      throw new Error(`"${label}" needs a name made of letters or numbers.`);
    }

    if (seen.has(id)) {
      throw new Error(`Two departments are called "${label}". Give each a different name.`);
    }

    seen.add(id);

    return {
      id,
      name,
      email,
      active: row.active !== false,
      confidential: row.confidential === true,
    };
  });

  if (!departments.some((department) => department.active)) {
    throw new Error("At least one department must be switched on.");
  }

  return {
    routingEnabled: input.routingEnabled === true,
    generalEmail,
    centralCopy,
    acknowledgementEnabled: input.acknowledgementEnabled !== false,
    alertEmail,
    retentionDays,
    departments,
  };
}

function createSettingsStore(settingsPath, options = {}) {
  let cached = null;

  function seed() {
    const settings = defaultSettings();

    if (options.defaultGeneralEmail && EMAIL_PATTERN.test(options.defaultGeneralEmail)) {
      settings.generalEmail = options.defaultGeneralEmail;
    }

    return settings;
  }

  function load() {
    if (cached) {
      return cached;
    }

    if (!fs.existsSync(settingsPath)) {
      cached = seed();
      return cached;
    }

    try {
      cached = validateSettings(JSON.parse(fs.readFileSync(settingsPath, "utf8")));
    } catch (error) {
      console.error(
        `Enquiry settings in ${settingsPath} could not be read (${error.message}); using defaults.`
      );
      cached = seed();
    }

    return cached;
  }

  function save(input) {
    const settings = validateSettings(input);

    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });

    if (fs.existsSync(settingsPath)) {
      fs.copyFileSync(settingsPath, `${settingsPath}.previous`);
    }

    const temporaryPath = `${settingsPath}.tmp`;
    fs.writeFileSync(temporaryPath, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
    fs.renameSync(temporaryPath, settingsPath);
    cached = settings;

    return settings;
  }

  return { load, save };
}

/*
 * Who receives an enquiry, and whether it is confidential.
 * Confidential enquiries (a confidential department such as the
 * DPO, or the visitor ticked "confidential") never go to the
 * central copy.
 */
function resolveRouting(settings, departmentId, visitorMarkedConfidential) {
  const active = settings.departments.filter((department) => department.active);
  const department =
    active.find((item) => item.id === departmentId) ||
    active.find((item) => item.email === settings.generalEmail) ||
    active[0];

  const recipient = settings.routingEnabled ? department.email : settings.generalEmail;
  const confidential = department.confidential || visitorMarkedConfidential === true;

  const copyTo =
    settings.centralCopy.enabled &&
    settings.centralCopy.email &&
    !confidential &&
    settings.centralCopy.email !== recipient
      ? settings.centralCopy.email
      : "";

  return {
    departmentId: department.id,
    departmentName: department.name,
    recipient,
    copyTo,
    confidential,
  };
}

/* What the public form may know: names only, no addresses. */
function publicOptions(settings) {
  return {
    retentionMonths: Math.max(1, Math.round(settings.retentionDays / 30)),
    departments: settings.departments
      .filter((department) => department.active)
      .map(({ id, name, confidential }) => ({ id, name, confidential })),
  };
}

module.exports = {
  EMAIL_PATTERN,
  defaultSettings,
  validateSettings,
  createSettingsStore,
  resolveRouting,
  publicOptions,
};
