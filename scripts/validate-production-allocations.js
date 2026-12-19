const fs = require("fs");
const path = require("path");
const { getAddress } = require("ethers");

const base = path.join(__dirname, "..");
const dir = path.join(base, "data", "production");

const readJson = (name) =>
  JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));

const EXPECTED_CATEGORIES = new Map([
  ["Community rewards", "120"],
  ["Early supporters", "75"],
  ["Ecosystem contributors", "60"],
  ["Partnerships and adoption", "30"],
  ["Community reserve", "15"]
]);

const NETWORKS = {
  ethereumSepolia: 11155111
};

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      if (field.length !== 0) {
        throw new Error("Malformed CSV: quote inside an unquoted field.");
      }
      quoted = true;
    } else if (c === ",") {
      row.push(field.trim());
      field = "";
    } else if (c === "\n") {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") {
      field += c;
    }
  }

  if (quoted) throw new Error("CSV contains an unclosed quote.");

  if (field.length || row.length) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows;
}

function units(value) {
  if (!/^\d+(\.\d{1,18})?$/.test(value)) {
    throw new Error(`Invalid PXS amount: ${value}`);
  }

  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 10n ** 18n +
    BigInt((fraction + "0".repeat(18)).slice(0, 18));
}

function display(value) {
  const whole = value / 10n ** 18n;
  const fraction = (value % 10n ** 18n)
    .toString()
    .padStart(18, "0")
    .replace(/0+$/, "");

  return fraction ? `${whole}.${fraction}` : whole.toString();
}

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

try {
  const plan = readJson("allocation-plan.json");
  const policy = readJson("eligibility-policy.json");
  const csvPath = path.join(dir, "recipient-intake.csv");
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));

  requireCondition(
    plan.status === "PROPOSED - NOT APPROVED FOR FUNDING",
    "Unexpected allocation plan status."
  );

  requireCondition(
    policy.status === "DRAFT - NOT APPROVED FOR DISTRIBUTION",
    "Unexpected eligibility policy status."
  );

  requireCondition(
    plan.network === "ethereumSepolia" &&
    policy.network === plan.network,
    "Network configuration mismatch."
  );

  requireCondition(
    NETWORKS[plan.network] === plan.chainId,
    "Plan chain ID does not match the configured network."
  );

  requireCondition(
    plan.tokenSymbol === "PXS",
    "Unexpected token symbol."
  );

  requireCondition(
    plan.decimals === 18,
    "PXS decimals must be exactly 18."
  );

  requireCondition(
    Number.isInteger(plan.claimPeriodDays) &&
    plan.claimPeriodDays === 90 &&
    policy.claimPeriodDays === plan.claimPeriodDays,
    "Claim period must be 90 days and match the policy."
  );

  requireCondition(
    String(plan.totalCap) === "300" &&
    String(policy.totalCap) === String(plan.totalCap),
    "Total allocation cap must be 300 PXS and match the policy."
  );

  const treasury = getAddress(plan.treasury);
  requireCondition(
    treasury === "0x826eA6F23ab396A9Edd8bD5Ab7a8981F779a516B",
    "Treasury does not match the configured recovery treasury."
  );

  requireCondition(
    Array.isArray(plan.categories) &&
    plan.categories.length === EXPECTED_CATEGORIES.size,
    "Plan must contain exactly the five configured categories."
  );

  const budgets = new Map();
  let budgetTotal = 0n;

  for (const category of plan.categories) {
    requireCondition(
      category &&
      typeof category.name === "string" &&
      EXPECTED_CATEGORIES.has(category.name),
      "Unknown or invalid category in allocation plan."
    );

    requireCondition(
      !budgets.has(category.name),
      `Duplicate category: ${category.name}`
    );

    const expectedBudget = EXPECTED_CATEGORIES.get(category.name);

    requireCondition(
      String(category.budget) === expectedBudget,
      `Unexpected budget for category: ${category.name}`
    );

    const budget = units(String(category.budget));
    budgets.set(category.name, budget);
    budgetTotal += budget;
  }

  requireCondition(
    budgetTotal === units(String(plan.totalCap)),
    "Category budgets must add up exactly to the 300 PXS cap."
  );

  requireCondition(
    Array.isArray(policy.rules) && policy.rules.length >= 8,
    "Eligibility policy rules are incomplete."
  );

  const expectedHeader = [
    "wallet_address",
    "category",
    "amount_pxs",
    "eligibility_reason",
    "verified"
  ];

  requireCondition(
    rows.length > 0 &&
    JSON.stringify(rows[0]) === JSON.stringify(expectedHeader),
    "Recipient CSV header does not match the required format."
  );

  const used = new Map();
  const seen = new Set();
  const allocations = [];
  const audit = [];
  let total = 0n;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];

    if (row.length === 1 && row[0] === "") continue;

    requireCondition(
      row.length === 5,
      `CSV row ${i + 1}: expected exactly five columns.`
    );

    const [walletRaw, category, amount, reason, verified] = row;

    if (
      !walletRaw &&
      !amount &&
      !reason &&
      verified.toLowerCase() === "no"
    ) continue;

    if (row.every((value) => value === "")) continue;

    requireCondition(
      walletRaw && category && amount && reason && verified,
      `CSV row ${i + 1}: incomplete recipient information.`
    );

    requireCondition(
      verified.toLowerCase() === "yes",
      `CSV row ${i + 1}: recipient is not verified.`
    );

    requireCondition(
      reason.length >= 20 &&
      !/^(test|testing|example|placeholder|n\/a|na|none|tbd|to be determined)[.! ]*$/i.test(reason),
      `CSV row ${i + 1}: eligibility reason is too short or is a placeholder.`
    );

    requireCondition(
      budgets.has(category),
      `CSV row ${i + 1}: unknown category "${category}".`
    );

    requireCondition(
      category !== "Community reserve",
      "Community reserve must remain unallocated."
    );

    const account = getAddress(walletRaw);
    const key = account.toLowerCase();

    requireCondition(
      !seen.has(key),
      `Duplicate recipient wallet: ${account}`
    );

    seen.add(key);

    const amountUnits = units(amount);

    requireCondition(
      amountUnits > 0n,
      `CSV row ${i + 1}: amount must be positive.`
    );

    const categoryTotal = (used.get(category) || 0n) + amountUnits;

    requireCondition(
      categoryTotal <= budgets.get(category),
      `Category budget exceeded: ${category}`
    );

    used.set(category, categoryTotal);
    total += amountUnits;

    allocations.push({
      account,
      amount: display(amountUnits)
    });

    audit.push({
      csvRow: i + 1,
      account,
      category,
      amount: display(amountUnits),
      eligibilityReason: reason,
      verified: true
    });
  }

  requireCondition(
    allocations.length > 0,
    "No verified recipients found. Production allocations were not changed."
  );

  requireCondition(
    total <= units(String(plan.totalCap)),
    "Total recipient allocations exceed the approved cap."
  );


  const outputPath = path.join(dir, "allocations.json");
  const auditPath = path.join(dir, "approved-recipient-audit.json");

  const stagingDir = fs.mkdtempSync(
    path.join(dir, ".validation-transaction-")
  );

  const outputTemp = path.join(stagingDir, "allocations.json");
  const auditTemp = path.join(stagingDir, "approved-recipient-audit.json");

  const outputBackup = path.join(stagingDir, "previous-allocations.json");
  const auditBackup = path.join(stagingDir, "previous-audit.json");

  const targets = [
    {
      target: outputPath,
      staged: outputTemp,
      backup: outputBackup
    },
    {
      target: auditPath,
      staged: auditTemp,
      backup: auditBackup
    }
  ];

  const existed = targets.map(item => fs.existsSync(item.target));
  const installed = [false, false];
  let preserveStaging = false;

  try {
    fs.writeFileSync(
      outputTemp,
      JSON.stringify(allocations, null, 2) + "\n",
      { flag: "wx", mode: 0o600 }
    );

    fs.writeFileSync(
      auditTemp,
      JSON.stringify({
        network: plan.network,
        chainId: plan.chainId,
        tokenSymbol: plan.tokenSymbol,
        decimals: plan.decimals,
        treasury,
        claimPeriodDays: plan.claimPeriodDays,
        totalCap: String(plan.totalCap),
        recipientCount: audit.length,
        totalAllocated: display(total),
        recipients: audit,
        status: "VALIDATED - NOT APPROVED FOR FUNDING"
      }, null, 2) + "\n",
      { flag: "wx", mode: 0o600 }
    );

    for (let i = 0; i < targets.length; i++) {
      if (existed[i]) {
        fs.copyFileSync(
          targets[i].target,
          targets[i].backup,
          fs.constants.COPYFILE_EXCL
        );
      }
    }

    for (let i = 0; i < targets.length; i++) {
      fs.renameSync(targets[i].staged, targets[i].target);
      installed[i] = true;
    }

  } catch (writeError) {
    const rollbackErrors = [];

    for (let i = targets.length - 1; i >= 0; i--) {
      try {
        if (installed[i]) {
          if (existed[i]) {
            fs.copyFileSync(
              targets[i].backup,
              targets[i].target + ".rollback"
            );
            fs.renameSync(
              targets[i].target + ".rollback",
              targets[i].target
            );
          } else if (fs.existsSync(targets[i].target)) {
            fs.unlinkSync(targets[i].target);
          }
        }
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError.message);
      }
    }

    if (rollbackErrors.length) {
      preserveStaging = true;
      throw new Error(
        "File update failed and rollback needs manual inspection. " +
        "Recovery backups preserved at: " + stagingDir +
        ". Rollback errors: " + rollbackErrors.join("; ") +
        ". Original error: " + writeError.message
      );
    }

    throw writeError;

  } finally {
    if (!preserveStaging) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    }
  }

  console.log("PRODUCTION ALLOCATION VALIDATION PASSED");
  console.log("Verified recipients:", allocations.length);
  console.log("Total allocated:", display(total), "PXS");
  console.log(
    "Remaining cap:",
    display(units(String(plan.totalCap)) - total),
    "PXS"
  );
  console.log("Recipient audit file written.");
  console.log("Status: VALIDATED - NOT APPROVED FOR FUNDING");
  console.log("No deployment or token transfer performed.");

} catch (error) {
  console.error("VALIDATION BLOCKED:", error.message);
  process.exitCode = 1;
}
