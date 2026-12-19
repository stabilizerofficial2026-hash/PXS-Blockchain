require("dotenv").config();

const fs = require("fs");
const path = require("path");
const {
  JsonRpcProvider,
  Wallet,
  ContractFactory,
  Contract,
  parseUnits,
  formatUnits,
  getAddress,
  AbiCoder,
  keccak256,
  concat
} = require("ethers");

const networks = require("../config/networks");

const NETWORK_NAME = "ethereumSepolia";
const TOKEN_ADDRESS = getAddress(process.env.PXS_TOKEN_ADDRESS || "");
const TREASURY = getAddress("0x826eA6F23ab396A9Edd8bD5Ab7a8981F779a516B");
const CLAIM_PERIOD_DAYS = 90;
const CLAIM_PERIOD_SECONDS = CLAIM_PERIOD_DAYS * 24 * 60 * 60;

const merkleCoder = AbiCoder.defaultAbiCoder();

function makeLeaf(index, account, amount) {
  const encoded = merkleCoder.encode(
    ["uint256", "address", "uint256"],
    [index, account, amount]
  );
  return keccak256(keccak256(encoded));
}

function hashPair(a, b) {
  const left = BigInt(a) < BigInt(b) ? a : b;
  const right = BigInt(a) < BigInt(b) ? b : a;
  return keccak256(concat([left, right]));
}

function verifyProof(leaf, proof, root) {
  let hash = leaf;
  for (const sibling of proof) {
    hash = hashPair(hash, sibling);
  }
  return hash.toLowerCase() === root.toLowerCase();
}


const INPUT = path.join(
  __dirname,
  "../data/production/merkle-output.json"
);

const ARTIFACT = path.join(
  __dirname,
  "../artifacts/contracts_PXSMerkleDistributor_sol_PXSMerkleDistributor"
);

async function main() {
  console.log("========================================");
  console.log("PXS MERKLE DISTRIBUTOR PREFLIGHT");
  console.log("DRY-RUN ONLY — NO TRANSACTIONS");
  console.log("========================================");

  if (!process.env.DEPLOYER_PRIVATE_KEY) {
    throw new Error("Missing DEPLOYER_PRIVATE_KEY in local .env.");
  }

  if (!process.env.SEPOLIA_RPC_URL) {
    throw new Error("Missing SEPOLIA_RPC_URL in local .env.");
  }

  if (process.env.PXS_CHAIN_ID !== "11155111") {
    throw new Error("PXS_CHAIN_ID must be 11155111 for Sepolia.");
  }

  if (!fs.existsSync(INPUT)) {
    throw new Error(
      "Production Merkle output is missing. Prepare real allocations first."
    );
  }

  if (!fs.existsSync(ARTIFACT + ".abi") ||
      !fs.existsSync(ARTIFACT + ".bin")) {
    throw new Error("Distributor artifacts missing. Run npm run compile.");
  }

  const budgetValue = process.env.PXS_MAX_DEPLOY_COST_NATIVE;

  if (
    !budgetValue ||
    !/^(?:0|[1-9]\d*)(?:\.\d{1,18})?$/.test(budgetValue) ||
    /^0(?:\.0+)?$/.test(budgetValue)
  ) {
    throw new Error("Invalid PXS_MAX_DEPLOY_COST_NATIVE.");
  }

  const maxBudget = parseUnits(budgetValue, 18);

  const maxAllocationValue = process.env.PXS_MAX_ALLOCATION;

  if (
    !maxAllocationValue ||
    !/^(?:0|[1-9]\d*)(?:\.\d{1,18})?$/.test(maxAllocationValue) ||
    /^0(?:\.0+)?$/.test(maxAllocationValue)
  ) {
    throw new Error("Set a valid positive PXS_MAX_ALLOCATION in .env.");
  }

  const allocationCap = parseUnits(maxAllocationValue, 18);

  const data = JSON.parse(fs.readFileSync(INPUT, "utf8"));

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Invalid production Merkle output.");
  }

  if (data.network !== "Ethereum Sepolia") {
    throw new Error("Merkle output network must be Ethereum Sepolia.");
  }

  if (data.chainId !== 11155111) {
    throw new Error("Merkle output chain ID must be 11155111.");
  }

  if (data.decimals !== 18) {
    throw new Error("Merkle output decimals must be exactly 18.");
  }

  if (getAddress(data.token || "") !== TOKEN_ADDRESS) {
    throw new Error("Merkle output token does not match PXS_TOKEN_ADDRESS.");
  }

  if (
    typeof data.merkleRoot !== "string" ||
    !/^0x[0-9a-fA-F]{64}$/.test(data.merkleRoot) ||
    /^0x0{64}$/i.test(data.merkleRoot)
  ) {
    throw new Error("Invalid or zero Merkle root.");
  }

  if (!Array.isArray(data.entries) || data.entries.length === 0) {
    throw new Error("No production recipient entries found.");
  }

  if (data.recipientCount !== data.entries.length) {
    throw new Error("Recipient count does not match entries.");
  }

  if (
    typeof data.totalAllocation !== "string" ||
    !/^\d+$/.test(data.totalAllocation)
  ) {
    throw new Error("Invalid total allocation in Merkle output.");
  }

  const declaredTotal = BigInt(data.totalAllocation);
  const seenAccounts = new Set();
  const seenIndices = new Set();
  let calculatedTotal = 0n;

  for (const entry of data.entries) {
    if (!entry || !Number.isSafeInteger(entry.index) ||
        entry.index < 0 || entry.index >= data.entries.length) {
      throw new Error("Invalid or out-of-range recipient index.");
    }

    if (seenIndices.has(entry.index)) {
      throw new Error("Duplicate recipient index: " + entry.index);
    }
    seenIndices.add(entry.index);

    if (typeof entry.account !== "string") {
      throw new Error("Invalid recipient account.");
    }

    const account = getAddress(entry.account);
    const normalizedAccount = account.toLowerCase();

    if (seenAccounts.has(normalizedAccount)) {
      throw new Error("Duplicate recipient wallet: " + account);
    }
    seenAccounts.add(normalizedAccount);

    if (
      typeof entry.amount !== "string" ||
      !/^\d+$/.test(entry.amount) ||
      BigInt(entry.amount) <= 0n
    ) {
      throw new Error("Invalid or zero allocation for " + account);
    }

    if (!Array.isArray(entry.proof)) {
      throw new Error("Missing Merkle proof for " + account);
    }

    for (const sibling of entry.proof) {
      if (
        typeof sibling !== "string" ||
        !/^0x[0-9a-fA-F]{64}$/.test(sibling)
      ) {
        throw new Error("Invalid proof node for " + account);
      }
    }

    const amount = BigInt(entry.amount);
    const leaf = makeLeaf(entry.index, account, amount);

    if (!verifyProof(leaf, entry.proof, data.merkleRoot)) {
      throw new Error("Merkle proof verification failed for " + account);
    }

    calculatedTotal += amount;
  }

  for (let i = 0; i < data.entries.length; i++) {
    if (!seenIndices.has(i)) {
      throw new Error("Missing recipient index: " + i);
    }
  }

  if (calculatedTotal !== declaredTotal) {
    throw new Error("Entry amounts do not equal declared totalAllocation.");
  }

  const totalAllocation = calculatedTotal;

  if (totalAllocation <= 0n || totalAllocation > allocationCap) {
    throw new Error("Production allocation exceeds the configured cap.");
  }


  // WALLET-SIGNED PRODUCTION APPROVAL GATE

  const productionDir = path.join(__dirname, "../data/production");
  const { verifyProductionApproval } = require("./lib/production-approval");

  if (!process.env.PXS_APPROVER_ADDRESS) {
    throw new Error("Authorized PXS approval wallet is not configured.");
  }

  const approval = verifyProductionApproval(
    productionDir,
    process.env.PXS_APPROVER_ADDRESS
  );

  const plan = JSON.parse(fs.readFileSync(
    path.join(productionDir, "allocation-plan.json"), "utf8"
  ));
  const policy = JSON.parse(fs.readFileSync(
    path.join(productionDir, "eligibility-policy.json"), "utf8"
  ));
  const audit = JSON.parse(fs.readFileSync(
    path.join(productionDir, "approved-recipient-audit.json"), "utf8"
  ));

  if (
    plan.status !== "PROPOSED - NOT APPROVED FOR FUNDING" ||
    policy.status !== "DRAFT - NOT APPROVED FOR DISTRIBUTION" ||
    audit.status !== "VALIDATED - NOT APPROVED FOR FUNDING"
  ) {
    throw new Error("Production draft and validation statuses are inconsistent.");
  }

  if (
    approval.network !== "ethereumSepolia" ||
    approval.chainId !== 11155111 ||
    approval.tokenSymbol !== "PXS" ||
    getAddress(approval.tokenAddress) !== getAddress(data.token) ||
    approval.decimals !== 18 ||
    getAddress(approval.treasury) !== getAddress("0x826eA6F23ab396A9Edd8bD5Ab7a8981F779a516B") ||
    approval.claimPeriodDays !== CLAIM_PERIOD_DAYS ||
    approval.recipientCount !== audit.recipientCount ||
    approval.recipientCount !== data.entries.length ||
    approval.merkleRoot !== data.merkleRoot ||
    parseUnits(String(approval.totalCap), 18) !== parseUnits(String(plan.totalCap), 18) ||
    parseUnits(String(approval.totalAllocated), 18) !== totalAllocation
  ) {
    throw new Error("Signed approval manifest does not match deployment data.");
  }

  if (
    plan.network !== "ethereumSepolia" ||
    policy.network !== plan.network ||
    audit.network !== "ethereumSepolia" ||
    plan.chainId !== 11155111 ||
    audit.chainId !== 11155111
  ) {
    throw new Error("Approved production network configuration mismatch.");
  }

  if (
    plan.tokenSymbol !== "PXS" ||
    audit.tokenSymbol !== "PXS" ||
    plan.decimals !== 18 ||
    audit.decimals !== 18 ||
    plan.claimPeriodDays !== CLAIM_PERIOD_DAYS ||
    policy.claimPeriodDays !== CLAIM_PERIOD_DAYS ||
    audit.claimPeriodDays !== CLAIM_PERIOD_DAYS
  ) {
    throw new Error("Approved token or claim-period configuration mismatch.");
  }

  const approvedTreasury = getAddress(
    "0x826eA6F23ab396A9Edd8bD5Ab7a8981F779a516B"
  );

  if (
    getAddress(plan.treasury) !== approvedTreasury ||
    getAddress(audit.treasury) !== approvedTreasury ||
    TREASURY !== approvedTreasury
  ) {
    throw new Error("Approved treasury configuration mismatch.");
  }

  const approvedCap = parseUnits(String(plan.totalCap), 18);

  if (
    approvedCap !== allocationCap ||
    approvedCap !== BigInt(String(policy.totalCap)) * 10n ** 18n
  ) {
    throw new Error("Configured allocation cap does not match approved plan.");
  }

  if (
    !Array.isArray(audit.recipients) ||
    audit.recipientCount !== data.entries.length ||
    audit.recipients.length !== data.entries.length
  ) {
    throw new Error("Recipient audit count does not match Merkle output.");
  }

  const auditedRecipients = new Map();

  for (const recipient of audit.recipients) {
    if (
      !recipient ||
      recipient.verified !== true ||
      typeof recipient.account !== "string" ||
      typeof recipient.amount !== "string"
    ) {
      throw new Error("Invalid or unverified recipient in approved audit.");
    }

    const account = getAddress(recipient.account).toLowerCase();

    if (auditedRecipients.has(account)) {
      throw new Error("Duplicate recipient in approved audit: " + account);
    }

    auditedRecipients.set(account, parseUnits(recipient.amount, 18));
  }

  for (const entry of data.entries) {
    const account = getAddress(entry.account).toLowerCase();
    const approvedAmount = auditedRecipients.get(account);

    if (
      approvedAmount === undefined ||
      approvedAmount !== BigInt(entry.amount)
    ) {
      throw new Error(
        "Merkle recipient or amount differs from approved audit: " + account
      );
    }

    auditedRecipients.delete(account);
  }

  if (auditedRecipients.size !== 0) {
    throw new Error("Approved audit contains recipients missing from Merkle output.");
  }

  if (
    parseUnits(String(audit.totalAllocated), 18) !== totalAllocation ||
    parseUnits(String(audit.totalCap), 18) !== approvedCap ||
    totalAllocation > approvedCap
  ) {
    throw new Error("Approved audit totals do not match Merkle allocation.");
  }

  console.log("Wallet-signed production approval: VERIFIED");
  console.log("Authorized approver:", approval.approver);
  console.log("Approved recipients:", audit.recipientCount);
  console.log("Approved allocation:", formatUnits(totalAllocation, 18), "PXS");
  console.log("Approval gate does not authorize a transaction.");

  const abi = JSON.parse(fs.readFileSync(ARTIFACT + ".abi", "utf8"));
  const bytecode = "0x" + fs.readFileSync(ARTIFACT + ".bin", "utf8").trim();

  if (bytecode === "0x") {
    throw new Error("Distributor bytecode is empty.");
  }

  const network = networks[NETWORK_NAME];
  const provider = new JsonRpcProvider(network.rpcUrl);

  const wallet = new Wallet(
    process.env.DEPLOYER_PRIVATE_KEY,
    provider
  );

  const actualNetwork = await provider.getNetwork();

  if (Number(actualNetwork.chainId) !== 11155111) {
    throw new Error("RPC chain ID is not Ethereum Sepolia.");
  }

  const latestBlock = await provider.getBlock("latest");

  if (!latestBlock || !latestBlock.timestamp) {
    throw new Error("Could not retrieve latest block timestamp.");
  }

  const deadline = BigInt(latestBlock.timestamp + CLAIM_PERIOD_SECONDS);

  const tokenCode = await provider.getCode(TOKEN_ADDRESS);

  if (tokenCode === "0x") {
    throw new Error("PXS token address has no contract code.");
  }

  const token = new Contract(
    TOKEN_ADDRESS,
    [
      "function decimals() view returns (uint8)",
      "function balanceOf(address) view returns (uint256)"
    ],
    provider
  );

  const decimals = await token.decimals();

  if (Number(decimals) !== 18) {
    throw new Error("PXS token decimals are not 18.");
  }

  const deployerPxsBalance = await token.balanceOf(wallet.address);

  console.log(
    "Deployer PXS balance:",
    formatUnits(deployerPxsBalance, 18),
    "PXS"
  );

  console.log(
    "PXS required for distributor funding:",
    formatUnits(totalAllocation, 18),
    "PXS"
  );

  if (deployerPxsBalance < totalAllocation) {
    throw new Error(
      "Deployer PXS balance is insufficient to fund the full distributor allocation."
    );
  }

  console.log("PXS funding-balance check: PASSED");

  const factory = new ContractFactory(abi, bytecode, wallet);

  const deploymentTx = await factory.getDeployTransaction(
    TOKEN_ADDRESS,
    data.merkleRoot,
    allocationCap,
    TREASURY,
    deadline
  );

  const estimatedGas = await provider.estimateGas({
    ...deploymentTx,
    from: wallet.address
  });

  const gasLimit = (estimatedGas * 120n + 99n) / 100n;

  const latestFeeBlock = latestBlock;
  let maxFeePerGas;
  let feeOverrides;

  const feeData = await provider.getFeeData();

  if (latestFeeBlock.baseFeePerGas != null) {
    const history = await provider.send("eth_feeHistory", [
      "0x5",
      "latest",
      [90]
    ]);

    if (!history || !Array.isArray(history.reward) ||
        history.reward.length === 0) {
      throw new Error("Invalid RPC fee-history response.");
    }

    const rewards = history.reward.map((row) => {
      if (!Array.isArray(row) || row.length < 1) {
        throw new Error("Invalid fee-history reward row.");
      }
      return BigInt(row[0]);
    });

    const priorityFee = rewards.reduce(
      (highest, value) => value > highest ? value : highest,
      0n
    );

    if (priorityFee <= 0n) {
      throw new Error("No usable priority fee found.");
    }

    maxFeePerGas =
      (2n * latestFeeBlock.baseFeePerGas) + priorityFee;

    feeOverrides = {
      maxFeePerGas,
      maxPriorityFeePerGas: priorityFee
    };
  } else {
    if (feeData.gasPrice == null || feeData.gasPrice <= 0n) {
      throw new Error("No usable gas price returned by RPC.");
    }

    maxFeePerGas = feeData.gasPrice;
    feeOverrides = { gasPrice: feeData.gasPrice };
  }

  const maximumCost = gasLimit * maxFeePerGas;
  const balance = await provider.getBalance(wallet.address);

  console.log("Network:", network.name);
  console.log("Chain ID:", Number(actualNetwork.chainId));
  console.log("PXS token:", TOKEN_ADDRESS);
  console.log("Treasury:", TREASURY);
  console.log("Wallet:", wallet.address);
  console.log("Merkle root:", data.merkleRoot);
  console.log("Recipients:", data.recipientCount);
  console.log("Allocation cap:", maxAllocationValue, "PXS");
  console.log("Allocated total:", formatUnits(totalAllocation, 18), "PXS");
  console.log("Claim period:", CLAIM_PERIOD_DAYS, "days");
  console.log("Claim deadline (Unix):", deadline.toString());
  console.log("Estimated gas:", estimatedGas.toString());
  console.log("Gas limit with margin:", gasLimit.toString());
  console.log("Maximum fee (gwei):", formatUnits(maxFeePerGas, 9));
  console.log("Maximum deployment cost:", formatUnits(maximumCost, 18), "ETH");
  console.log("Configured cost ceiling:", budgetValue, "ETH");
  console.log("Wallet balance:", formatUnits(balance, 18), "ETH");

  if (maximumCost > maxBudget) {
    throw new Error("Estimated cost exceeds the configured cost ceiling.");
  }

  if (balance < maximumCost) {
    throw new Error("Insufficient Sepolia ETH for estimated deployment cost.");
  }

  console.log("----------------------------------------");
  console.log("PREFLIGHT PASSED");
  console.log("No transaction was submitted.");
  console.log("This script is intentionally dry-run only.");
  console.log("----------------------------------------");
}

main().catch((error) => {
  console.error("PREFLIGHT FAILED:", error.message);
  process.exitCode = 1;
});
