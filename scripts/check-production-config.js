require("dotenv").config();

const {
  Wallet,
  JsonRpcProvider,
  Contract,
  isAddress,
  formatEther
} = require("ethers");

const TX =
  "0xb5ef9b270d8b580ea39abad3643c07dcdc95e31fa9162f13ddc2c96ba58caf11";

async function main() {
  const required = [
    "DEPLOYER_PRIVATE_KEY",
    "PXS_APPROVER_PRIVATE_KEY",
    "PXS_APPROVER_ADDRESS",
    "SEPOLIA_RPC_URL",
    "PXS_TOKEN_ADDRESS",
    "PXS_CHAIN_ID"
  ];

  for (const key of required) {
    if (!process.env[key]) throw new Error("Missing: " + key);
  }

  if (process.env.PXS_CHAIN_ID !== "11155111") {
    throw new Error("Incorrect chain ID.");
  }

  if (!isAddress(process.env.PXS_TOKEN_ADDRESS) ||
      !isAddress(process.env.PXS_APPROVER_ADDRESS)) {
    throw new Error("Invalid public address.");
  }

  const deployer = new Wallet(process.env.DEPLOYER_PRIVATE_KEY);
  const approver = new Wallet(process.env.PXS_APPROVER_PRIVATE_KEY);

  if (approver.address.toLowerCase() !==
      process.env.PXS_APPROVER_ADDRESS.toLowerCase()) {
    throw new Error("Approval wallet mismatch.");
  }

  if (deployer.address.toLowerCase() === approver.address.toLowerCase()) {
    throw new Error("Wallets must be separate.");
  }

  const provider = new JsonRpcProvider(process.env.SEPOLIA_RPC_URL);
  const network = await provider.getNetwork();

  if (network.chainId !== 11155111n) {
    throw new Error("RPC is not Sepolia.");
  }

  const [tx, receipt, code] = await Promise.all([
    provider.getTransaction(TX),
    provider.getTransactionReceipt(TX),
    provider.getCode(process.env.PXS_TOKEN_ADDRESS)
  ]);

  if (!tx || !receipt || receipt.status !== 1) {
    throw new Error("Original deployment transaction not confirmed.");
  }

  if (tx.from.toLowerCase() !== deployer.address.toLowerCase()) {
    throw new Error("Deployment wallet does not match original deployer.");
  }

  if (!receipt.contractAddress ||
      receipt.contractAddress.toLowerCase() !==
      process.env.PXS_TOKEN_ADDRESS.toLowerCase()) {
    throw new Error("PXS address does not match deployment receipt.");
  }

  if (code === "0x") throw new Error("PXS contract code not found.");

  const token = new Contract(
    process.env.PXS_TOKEN_ADDRESS,
    [
      "function decimals() view returns (uint8)",
      "function symbol() view returns (string)"
    ],
    provider
  );

  const [symbol, decimals, balance, block] = await Promise.all([
    token.symbol(),
    token.decimals(),
    provider.getBalance(deployer.address),
    provider.getBlockNumber()
  ]);

  console.log("\n=== PXS PRODUCTION PREFLIGHT ===");
  console.log("Deployment wallet:", deployer.address);
  console.log("Original deployer match: PASS");
  console.log("Approval wallet:", approver.address);
  console.log("Separate wallets: PASS");
  console.log("Approval key match: PASS");
  console.log("Network: Ethereum Sepolia");
  console.log("Chain ID:", network.chainId.toString());
  console.log("Latest block:", block);
  console.log("PXS contract:", process.env.PXS_TOKEN_ADDRESS);
  console.log("Deployment receipt match: PASS");
  console.log("Token symbol:", symbol);
  console.log("Token decimals:", decimals.toString());
  console.log("Deployment wallet ETH:", formatEther(balance));
  console.log("\nPREFLIGHT: PASSED");
  console.log("No transaction was sent.");
}

main().catch(error => {
  console.error("\nPREFLIGHT FAILED:", error.message);
  process.exitCode = 1;
});
