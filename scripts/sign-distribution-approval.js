require("dotenv").config();

const fs = require("fs");
const path = require("path");
const {
  Wallet,
  getAddress,
  parseUnits,
  verifyMessage
} = require("ethers");

const {
  FILES,
  sha256,
  assertRecipientParity,
  payload,
  verifyProductionApproval
} = require("./lib/production-approval");

async function main() {
  if (!process.argv.includes("--confirm")) {
    throw new Error(
      'Human confirmation required. Review the manifest, then run with --confirm.'
    );
  }

  const dir = path.join(__dirname, "../data/production");
  const file = path.join(dir, "distribution-approval.json");

  if (!process.env.PXS_APPROVER_PRIVATE_KEY ||
      !process.env.PXS_APPROVER_ADDRESS) {
    throw new Error("Approval wallet configuration is missing.");
  }

  const wallet = new Wallet(process.env.PXS_APPROVER_PRIVATE_KEY);
  const configured = getAddress(process.env.PXS_APPROVER_ADDRESS);

  if (wallet.address !== configured) {
    throw new Error("Private key does not match configured approval address.");
  }

  const read = name =>
    JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));

  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  const plan = read("allocation-plan.json");
  const policy = read("eligibility-policy.json");
  const audit = read("approved-recipient-audit.json");
  const merkle = read("merkle-output.json");

  if (manifest.status !== "PENDING HUMAN APPROVAL") {
    throw new Error("Manifest is not pending approval.");
  }

  if (
    plan.status !== "PROPOSED - NOT APPROVED FOR FUNDING" ||
    policy.status !== "DRAFT - NOT APPROVED FOR DISTRIBUTION" ||
    audit.status !== "VALIDATED - NOT APPROVED FOR FUNDING"
  ) {
    throw new Error("Production draft or validation status is inconsistent.");
  }

  for (const name of FILES) {
    const actual = sha256(path.join(dir, name));
    if (!manifest.hashes || manifest.hashes[name] !== actual) {
      throw new Error("File changed since approval manifest preparation: " + name);
    }
  }

  const expectedToken = getAddress(process.env.PXS_TOKEN_ADDRESS || "");
  const expectedTreasury = getAddress(
    "0x826eA6F23ab396A9Edd8bD5Ab7a8981F779a516B"
  );

  if (
    manifest.network !== "ethereumSepolia" ||
    manifest.chainId !== 11155111 ||
    manifest.tokenSymbol !== "PXS" ||
    getAddress(manifest.tokenAddress) !== expectedToken ||
    getAddress(merkle.token) !== expectedToken ||
    manifest.decimals !== 18 ||
    getAddress(manifest.treasury) !== expectedTreasury ||
    getAddress(plan.treasury) !== expectedTreasury ||
    manifest.claimPeriodDays !== 90 ||
    manifest.claimPeriodDays !== plan.claimPeriodDays ||
    manifest.claimPeriodDays !== policy.claimPeriodDays ||
    manifest.claimPeriodDays !== audit.claimPeriodDays ||
    manifest.recipientCount !== audit.recipientCount ||
    manifest.recipientCount !== merkle.entries.length ||
    manifest.recipientCount !== audit.recipients.length ||
    manifest.merkleRoot !== merkle.merkleRoot ||
    parseUnits(String(manifest.totalCap), 18) !== parseUnits(String(plan.totalCap), 18) ||
    parseUnits(String(plan.totalCap), 18) !== parseUnits(String(policy.totalCap), 18) ||
    parseUnits(String(manifest.totalAllocated), 18) !== parseUnits(String(audit.totalAllocated), 18) ||
    parseUnits(String(audit.totalAllocated), 18) !== BigInt(merkle.totalAllocation) ||
    BigInt(merkle.totalAllocation) > parseUnits(String(plan.totalCap), 18)
  ) {
    throw new Error("Approval manifest metadata does not match production files.");
  }

  assertRecipientParity(audit, merkle);

  manifest.status = "APPROVED FOR DISTRIBUTION";
  manifest.approver = wallet.address;
  manifest.approvedAt = new Date().toISOString();
  manifest.signature = await wallet.signMessage(payload(manifest));

  const recoveredSigner = getAddress(
    verifyMessage(payload(manifest), manifest.signature)
  );

  if (recoveredSigner !== configured || manifest.approver !== wallet.address) {
    throw new Error("Generated approval signature failed signer verification.");
  }

  const temporaryFile = file + ".tmp";

  try {
    fs.writeFileSync(
      temporaryFile,
      JSON.stringify(manifest, null, 2) + "\n",
      { mode: 0o600, flag: "wx" }
    );

    fs.renameSync(temporaryFile, file);
  } catch (error) {
    if (fs.existsSync(temporaryFile)) {
      fs.unlinkSync(temporaryFile);
    }
    throw error;
  }

  verifyProductionApproval(dir, configured);

  console.log("Distribution approval signature created and verified.");
  console.log("Approver:", wallet.address);
  console.log("Recipients:", manifest.recipientCount);
  console.log("Allocation:", manifest.totalAllocated, "PXS");
  console.log("This signature does not deploy or fund the distributor.");
}

main().catch(error => {
  console.error("Approval signing failed:", error.message);
  process.exitCode = 1;
});
