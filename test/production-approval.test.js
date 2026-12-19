const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Wallet, parseUnits } = require("ethers");

const {
  FILES,
  sha256,
  payload,
  assertRecipientParity,
  verifyProductionApproval
} = require("../scripts/lib/production-approval");

function makeAuditAndMerkle() {
  const wallets = [Wallet.createRandom(), Wallet.createRandom()];
  const recipients = wallets.map((wallet, i) => ({
    account: wallet.address,
    amount: i === 0 ? "100" : "200",
    verified: true
  }));

  return {
    audit: {
      recipientCount: 2,
      totalAllocated: "300",
      recipients
    },
    merkle: {
      recipientCount: 2,
      totalAllocation: parseUnits("300", 18).toString(),
      entries: recipients.map(r => ({
        account: r.account,
        amount: parseUnits(r.amount, 18).toString()
      }))
    }
  };
}

function makeApprovalDirectory() {
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), "pxs-approval-test-")
  );

  for (const name of FILES) {
    fs.writeFileSync(path.join(dir, name), `test-${name}\n`);
  }

  return dir;
}

async function createSignedManifest(dir, wallet) {
  const hashes = {};
  for (const name of FILES) {
    hashes[name] = sha256(path.join(dir, name));
  }

  const manifest = {
    version: 1,
    status: "APPROVED FOR DISTRIBUTION",
    approver: wallet.address,
    approvedAt: new Date().toISOString(),
    hashes
  };

  manifest.signature = await wallet.signMessage(payload(manifest));

  fs.writeFileSync(
    path.join(dir, "distribution-approval.json"),
    JSON.stringify(manifest, null, 2)
  );

  return manifest;
}

test("valid signed approval is accepted", async () => {
  const dir = makeApprovalDirectory();
  const wallet = Wallet.createRandom();

  try {
    await createSignedManifest(dir, wallet);
    const result = verifyProductionApproval(dir, wallet.address);
    assert.equal(result.status, "APPROVED FOR DISTRIBUTION");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("modified production file is rejected", async () => {
  const dir = makeApprovalDirectory();
  const wallet = Wallet.createRandom();

  try {
    await createSignedManifest(dir, wallet);
    fs.appendFileSync(path.join(dir, FILES[0]), "changed");

    assert.throws(
      () => verifyProductionApproval(dir, wallet.address),
      /Approved file changed/
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("unauthorized signer is rejected", async () => {
  const dir = makeApprovalDirectory();
  const wallet = Wallet.createRandom();

  try {
    await createSignedManifest(dir, wallet);

    assert.throws(
      () => verifyProductionApproval(dir, Wallet.createRandom().address),
      /not authorized/
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("missing approval manifest is rejected", () => {
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), "pxs-approval-test-")
  );

  try {
    assert.throws(
      () => verifyProductionApproval(dir, Wallet.createRandom().address),
      /manifest is missing/
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("valid recipient audit and Merkle output match", () => {
  const { audit, merkle } = makeAuditAndMerkle();
  assert.equal(assertRecipientParity(audit, merkle), true);
});

test("duplicate audit recipient is rejected", () => {
  const { audit, merkle } = makeAuditAndMerkle();
  audit.recipients[1].account = audit.recipients[0].account;

  assert.throws(
    () => assertRecipientParity(audit, merkle),
    /Duplicate recipient/
  );
});

test("unverified audit recipient is rejected", () => {
  const { audit, merkle } = makeAuditAndMerkle();
  audit.recipients[0].verified = false;

  assert.throws(
    () => assertRecipientParity(audit, merkle),
    /unverified recipient/
  );
});

test("changed recipient address is rejected", () => {
  const { audit, merkle } = makeAuditAndMerkle();
  merkle.entries[0].account = Wallet.createRandom().address;

  assert.throws(
    () => assertRecipientParity(audit, merkle),
    /differs from approved audit/
  );
});

test("changed recipient amount is rejected", () => {
  const { audit, merkle } = makeAuditAndMerkle();
  merkle.entries[0].amount = parseUnits("101", 18).toString();

  assert.throws(
    () => assertRecipientParity(audit, merkle),
    /differs from approved audit/
  );
});

test("incorrect allocation total is rejected", () => {
  const { audit, merkle } = makeAuditAndMerkle();
  audit.totalAllocated = "301";

  assert.throws(
    () => assertRecipientParity(audit, merkle),
    /totals do not match/
  );
});

test("missing Merkle recipient is rejected", () => {
  const { audit, merkle } = makeAuditAndMerkle();
  merkle.entries.pop();
  merkle.recipientCount = 1;

  assert.throws(
    () => assertRecipientParity(audit, merkle),
    /counts do not match/
  );
});
