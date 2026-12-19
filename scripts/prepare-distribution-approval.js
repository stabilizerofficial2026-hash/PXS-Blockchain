require("dotenv").config();

const fs = require("fs");
const path = require("path");
const { FILES, sha256, assertRecipientParity } = require("./lib/production-approval");
const { parseUnits, getAddress } = require("ethers");

const dir = path.join(__dirname, "../data/production");
const read = name => JSON.parse(
  fs.readFileSync(path.join(dir, name), "utf8")
);

for (const name of FILES) {
  if (!fs.existsSync(path.join(dir, name))) {
    throw new Error("Missing required file: " + name);
  }
}

const plan = read("allocation-plan.json");
const policy = read("eligibility-policy.json");
const audit = read("approved-recipient-audit.json");
const merkle = read("merkle-output.json");

if (plan.status !== "PROPOSED - NOT APPROVED FOR FUNDING") {
  throw new Error("Allocation plan must remain in proposed status.");
}

if (policy.status !== "DRAFT - NOT APPROVED FOR DISTRIBUTION") {
  throw new Error("Eligibility policy must remain in draft status.");
}

if (audit.status !== "VALIDATED - NOT APPROVED FOR FUNDING") {
  throw new Error("Recipient audit has not passed validation.");
}

if (
  !Array.isArray(audit.recipients) ||
  audit.recipients.length === 0 ||
  !Array.isArray(merkle.entries) ||
  merkle.entries.length === 0
) {
  throw new Error("Production recipients and Merkle entries are required.");
}

if (
  audit.recipientCount !== merkle.entries.length ||
  audit.recipientCount !== audit.recipients.length ||
  merkle.recipientCount !== merkle.entries.length ||
  parseUnits(String(audit.totalAllocated), 18) !== BigInt(merkle.totalAllocation)
) {
  throw new Error("Audit and Merkle output do not match.");
}

if (
  plan.network !== "ethereumSepolia" ||
  policy.network !== plan.network ||
  audit.network !== "ethereumSepolia" ||
  plan.chainId !== 11155111 ||
  audit.chainId !== 11155111 ||
  merkle.network !== "Ethereum Sepolia" ||
  merkle.chainId !== 11155111 ||
  merkle.decimals !== 18 ||
  plan.tokenSymbol !== "PXS" ||
  audit.tokenSymbol !== "PXS" ||
  plan.decimals !== 18 ||
  audit.decimals !== 18 ||
  getAddress(merkle.token) !== getAddress(process.env.PXS_TOKEN_ADDRESS || "") ||
  getAddress(plan.treasury) !== getAddress("0x826eA6F23ab396A9Edd8bD5Ab7a8981F779a516B") ||
  String(plan.claimPeriodDays) !== "90" ||
  String(policy.claimPeriodDays) !== "90" ||
  String(audit.claimPeriodDays) !== "90"
) {
  throw new Error("Production approval metadata does not match the required configuration.");
}

if (
  parseUnits(String(plan.totalCap), 18) !== parseUnits(String(policy.totalCap), 18) ||
  parseUnits(String(audit.totalCap), 18) !== parseUnits(String(plan.totalCap), 18) ||
  BigInt(merkle.totalAllocation) > parseUnits(String(plan.totalCap), 18)
) {
  throw new Error("Production allocation cap or total is inconsistent.");
}

assertRecipientParity(audit, merkle);

const hashes = {};
for (const name of FILES) hashes[name] = sha256(path.join(dir, name));

const manifest = {
  version: 1,
  status: "PENDING HUMAN APPROVAL",
  network: plan.network,
  chainId: plan.chainId,
  tokenSymbol: plan.tokenSymbol,
  tokenAddress: merkle.token,
  decimals: plan.decimals,
  treasury: plan.treasury,
  claimPeriodDays: plan.claimPeriodDays,
  totalCap: String(plan.totalCap),
  recipientCount: audit.recipientCount,
  totalAllocated: String(audit.totalAllocated),
  merkleRoot: merkle.merkleRoot,
  hashes
};

const output = path.join(dir, "distribution-approval.json");
fs.writeFileSync(output, JSON.stringify(manifest, null, 2) + "\n", { flag: "w", mode: 0o600 });

console.log("Pending approval manifest created:", output);
console.log("Recipients:", manifest.recipientCount);
console.log("Allocation:", manifest.totalAllocated, "PXS");
console.log("No approval signature has been created.");
