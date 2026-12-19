require("dotenv").config();

const fs = require("fs");
const path = require("path");
const readline = require("readline/promises");
const {
  JsonRpcProvider,
  Wallet,
  Contract,
  parseUnits,
  formatUnits,
  formatEther,
  getAddress
} = require("ethers");

const CONTRACT = "0x8C9c154579Ebec42f8974719383f639096BEE8b9";
const DEPLOYER = "0x826eA6F23ab396A9Edd8bD5Ab7a8981F779a516B";
const RECIPIENT = "0x814A37e258BF1a0d259e907059254afC31cab897";

const RECORD = path.join(
  process.cwd(),
  "deployments",
  "pxs-transfer-1-sepolia.json"
);

const ABI = [
  "function transfer(address,uint256) returns (bool)",
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function name() view returns (string)"
];

async function main() {
  if (!process.env.SEPOLIA_RPC_URL ||
      !process.env.DEPLOYER_PRIVATE_KEY) {
    throw new Error("Missing .env configuration.");
  }

  if (fs.existsSync(RECORD)) {
    throw new Error(
      "Transfer record already exists. Refusing duplicate transfer."
    );
  }

  const provider = new JsonRpcProvider(
    process.env.SEPOLIA_RPC_URL
  );

  const wallet = new Wallet(
    process.env.DEPLOYER_PRIVATE_KEY,
    provider
  );

  const recipient = getAddress(RECIPIENT);

  const network = await provider.getNetwork();

  if (network.chainId !== 11155111n) {
    throw new Error("Wrong network. Sepolia required.");
  }

  if (wallet.address.toLowerCase() !== DEPLOYER.toLowerCase()) {
    throw new Error("Deployer wallet mismatch.");
  }

  const code = await provider.getCode(CONTRACT);

  if (code === "0x") {
    throw new Error("PXS contract not found.");
  }

  const token = new Contract(CONTRACT, ABI, wallet);

  const [name, symbol, decimals, senderBefore,
         recipientBefore, ethBalance] = await Promise.all([
    token.name(),
    token.symbol(),
    token.decimals(),
    token.balanceOf(wallet.address),
    token.balanceOf(recipient),
    provider.getBalance(wallet.address)
  ]);

  if (name !== "Pax Silica" || symbol !== "PXS") {
    throw new Error("Unexpected token identity.");
  }

  const amount = parseUnits("1", decimals);

  if (senderBefore < amount) {
    throw new Error("Insufficient PXS balance.");
  }

  if (recipientBefore !== 0n) {
    throw new Error(
      "Recipient balance changed from the expected zero. Review manually."
    );
  }

  console.log("\n===== FINAL TRANSACTION =====");
  console.log("Network: Ethereum Sepolia");
  console.log("Contract:", CONTRACT);
  console.log("From:", wallet.address);
  console.log("To:", recipient);
  console.log("Amount: 1 PXS");
  console.log("Sender PXS:", formatUnits(senderBefore, decimals));
  console.log("Recipient PXS:", formatUnits(recipientBefore, decimals));
  console.log("Available ETH:", formatEther(ethBalance));

  const gasEstimate = await token.transfer.estimateGas(
    recipient,
    amount
  );

  const feeData = await provider.getFeeData();

  const gasPrice = feeData.maxFeePerGas ??
                   feeData.gasPrice;

  if (!gasPrice) {
    throw new Error("Unable to estimate gas price.");
  }

  const gasLimit = gasEstimate * 120n / 100n;
  const maximumGasCost = gasLimit * gasPrice;

  console.log("\nEstimated gas limit:", gasLimit.toString());
  console.log("Maximum estimated gas ETH:", formatEther(maximumGasCost));

  if (ethBalance < maximumGasCost) {
    throw new Error("Insufficient ETH for estimated gas.");
  }

  const transferBudget = process.env.PXS_MAX_TRANSFER_COST_NATIVE;

  if (
    !transferBudget ||
    !/^(?:0|[1-9]\d*)(?:\.\d{1,18})?$/.test(transferBudget) ||
    /^0(?:\.0+)?$/.test(transferBudget)
  ) {
    throw new Error(
      "Set PXS_MAX_TRANSFER_COST_NATIVE to a positive maximum gas budget."
    );
  }

  const maximumAllowedCost = parseUnits(transferBudget, 18);

  if (maximumGasCost > maximumAllowedCost) {
    throw new Error("Estimated transfer gas exceeds configured budget.");
  }

  if (process.env.PXS_TRANSFER_DRY_RUN !== "false") {
    console.log("DRY RUN: No transfer transaction submitted.");
    return;
  }

  if (process.env.PXS_TRANSFER_CONFIRM !== "true") {
    throw new Error(
      "Transfer blocked. Explicitly set PXS_TRANSFER_CONFIRM=true to enable the confirmation prompt."
    );
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  const answer = await rl.question(
    "\nType SEND 1 PXS to broadcast this transaction: "
  );

  rl.close();

  if (answer.trim() !== "SEND 1 PXS") {
    console.log("Cancelled. No transaction sent.");
    return;
  }

  console.log("\nReserving transfer record before broadcast...");

  fs.mkdirSync(path.dirname(RECORD), { recursive: true });

  const transferRecord = {
    status: "prepared - broadcast not yet confirmed",
    network: "ethereumSepolia",
    chainId: 11155111,
    contract: CONTRACT,
    from: wallet.address,
    to: recipient,
    amount: "1",
    preparedAt: new Date().toISOString()
  };

  fs.writeFileSync(
    RECORD,
    JSON.stringify(transferRecord, null, 2),
    { flag: "wx", mode: 0o600 }
  );

  console.log("\nBroadcasting PXS transfer...");

  const tx = await token.transfer(recipient, amount, {
    gasLimit
  });

  transferRecord.status = "broadcast";
  transferRecord.transactionHash = tx.hash;
  transferRecord.submittedAt = new Date().toISOString();

  const temporaryRecord = RECORD + ".tmp";

  fs.writeFileSync(
    temporaryRecord,
    JSON.stringify(transferRecord, null, 2),
    { flag: "wx", mode: 0o600 }
  );

  fs.renameSync(temporaryRecord, RECORD);

  console.log("Transaction hash:", tx.hash);

  console.log("\nWaiting for blockchain confirmation...");

  const receipt = await tx.wait(1);

  if (!receipt || receipt.status !== 1) {
    throw new Error("Transaction failed or reverted.");
  }

  transferRecord.status = "confirmed";
  transferRecord.blockNumber = receipt.blockNumber;
  transferRecord.gasUsed = receipt.gasUsed.toString();
  transferRecord.confirmedAt = new Date().toISOString();

  const confirmedRecordTemp = RECORD + ".confirmed.tmp";

  fs.writeFileSync(
    confirmedRecordTemp,
    JSON.stringify(transferRecord, null, 2),
    { flag: "wx", mode: 0o600 }
  );

  fs.renameSync(confirmedRecordTemp, RECORD);

  const [senderAfter, recipientAfter] = await Promise.all([
    token.balanceOf(wallet.address),
    token.balanceOf(recipient)
  ]);

  console.log("\n===== TRANSFER CONFIRMED =====");
  console.log("Transaction:", tx.hash);
  console.log("Block:", receipt.blockNumber);
  console.log("Gas used:", receipt.gasUsed.toString());
  console.log("Sender PXS:", formatUnits(senderAfter, decimals));
  console.log("Recipient PXS:", formatUnits(recipientAfter, decimals));

  if (recipientAfter !== recipientBefore + amount) {
    throw new Error("Unexpected recipient balance. Investigate transaction.");
  }

  console.log("\nSUCCESS: Exactly 1 PXS received.");
  console.log("Transfer record:", RECORD);
}

main().catch(error => {
  console.error("\nTRANSFER ERROR:", error.shortMessage || error.message);
  process.exitCode = 1;
});
