const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { verifyMessage, getAddress, parseUnits } = require("ethers");

const FILES = [
  "allocation-plan.json",
  "eligibility-policy.json",
  "allocations.json",
  "approved-recipient-audit.json",
  "merkle-output.json"
];

function sha256(file) {
  return crypto.createHash("sha256")
    .update(fs.readFileSync(file))
    .digest("hex");
}

function payload(manifest) {
  const copy = { ...manifest };
  delete copy.signature;
  return JSON.stringify(copy);
}


function assertRecipientParity(audit, merkle) {
  if (
    !audit ||
    !merkle ||
    !Array.isArray(audit.recipients) ||
    !Array.isArray(merkle.entries) ||
    audit.recipients.length === 0 ||
    audit.recipients.length !== merkle.entries.length ||
    audit.recipientCount !== audit.recipients.length ||
    merkle.recipientCount !== merkle.entries.length
  ) {
    throw new Error("Recipient audit and Merkle entry counts do not match.");
  }

  const audited = new Map();

  for (const recipient of audit.recipients) {
    if (
      !recipient ||
      recipient.verified !== true ||
      typeof recipient.account !== "string" ||
      typeof recipient.amount !== "string"
    ) {
      throw new Error("Invalid or unverified recipient in audit.");
    }

    const account = getAddress(recipient.account).toLowerCase();

    if (audited.has(account)) {
      throw new Error("Duplicate recipient in audit: " + account);
    }

    audited.set(account, parseUnits(recipient.amount, 18));
  }

  for (const entry of merkle.entries) {
    if (
      !entry ||
      typeof entry.account !== "string" ||
      typeof entry.amount !== "string"
    ) {
      throw new Error("Invalid recipient in Merkle output.");
    }

    const account = getAddress(entry.account).toLowerCase();
    const approvedAmount = audited.get(account);

    if (
      approvedAmount === undefined ||
      approvedAmount !== BigInt(entry.amount)
    ) {
      throw new Error(
        "Merkle recipient or amount differs from approved audit: " + account
      );
    }

    audited.delete(account);
  }

  if (audited.size !== 0) {
    throw new Error("Approved audit contains recipients missing from Merkle output.");
  }

  if (
    parseUnits(String(audit.totalAllocated), 18) !==
    BigInt(merkle.totalAllocation)
  ) {
    throw new Error("Audit and Merkle allocation totals do not match.");
  }

  return true;
}

function verifyProductionApproval(productionDir, expectedApprover) {
  const file = path.join(productionDir, "distribution-approval.json");

  if (!fs.existsSync(file)) {
    throw new Error("Distribution approval manifest is missing.");
  }

  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));

  if (manifest.status !== "APPROVED FOR DISTRIBUTION") {
    throw new Error("Distribution has not been approved.");
  }

  if (!manifest.signature || !manifest.approver || !manifest.approvedAt) {
    throw new Error("Approval signature or metadata is missing.");
  }

  if (!Number.isFinite(Date.parse(manifest.approvedAt))) {
    throw new Error("Approval timestamp is invalid.");
  }

  if (!manifest.hashes || typeof manifest.hashes !== "object") {
    throw new Error("Approval file hashes are missing.");
  }

  for (const name of FILES) {
    const target = path.join(productionDir, name);

    if (!fs.existsSync(target)) {
      throw new Error("Required production file missing: " + name);
    }

    const actual = sha256(target);

    if (manifest.hashes[name] !== actual) {
      throw new Error("Approved file changed: " + name);
    }
  }

  const configuredApprover = getAddress(expectedApprover);
  const recovered = getAddress(
    verifyMessage(payload(manifest), manifest.signature)
  );

  if (
    recovered !== configuredApprover ||
    getAddress(manifest.approver) !== configuredApprover
  ) {
    throw new Error("Distribution approval signer is not authorized.");
  }

  return manifest;
}

module.exports = { FILES, sha256, payload, assertRecipientParity, verifyProductionApproval };
