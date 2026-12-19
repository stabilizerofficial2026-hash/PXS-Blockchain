require("dotenv").config();

const {
  JsonRpcProvider,
  Wallet,
  Contract,
  formatEther,
  formatUnits,
  parseUnits,
  getAddress
} = require("ethers");

const CONTRACT = "0x8C9c154579Ebec42f8974719383f639096BEE8b9";
const EXPECTED_DEPLOYER = "0x826eA6F23ab396A9Edd8bD5Ab7a8981F779a516B";
const RECIPIENT = "0x814A37e258BF1a0d259e907059254afC31cab897";
const CHAIN_ID = 11155111;

const ABI = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)"
];

async function main() {
  console.log("\n===== PXS TRANSFER PRE-CHECK =====\n");

  if (!process.env.SEPOLIA_RPC_URL ||
      !process.env.DEPLOYER_PRIVATE_KEY) {
    throw new Error("Missing required .env configuration.");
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

  if (Number(network.chainId) !== CHAIN_ID) {
    throw new Error("Wrong network. Expected Sepolia.");
  }

  if (wallet.address.toLowerCase() !==
      EXPECTED_DEPLOYER.toLowerCase()) {
    throw new Error("Deployer wallet mismatch.");
  }

  const code = await provider.getCode(CONTRACT);

  if (code === "0x") {
    throw new Error("No contract deployed at this address.");
  }

  const token = new Contract(CONTRACT, ABI, provider);

  const [name, symbol, decimals, supply, balance,
         recipientBalance, ethBalance] = await Promise.all([
    token.name(),
    token.symbol(),
    token.decimals(),
    token.totalSupply(),
    token.balanceOf(wallet.address),
    token.balanceOf(recipient),
    provider.getBalance(wallet.address)
  ]);

  const amount = parseUnits("1", decimals);

  console.log("Network:", network.name);
  console.log("Chain ID:", network.chainId.toString());
  console.log("Contract:", CONTRACT);
  console.log("Token:", name, "(" + symbol + ")");
  console.log("Decimals:", decimals.toString());

  console.log("\n===== WALLET CHECK =====");
  console.log("Deployer:", wallet.address);
  console.log("Recipient:", recipient);

  console.log("\n===== TOKEN BALANCES =====");
  console.log("Total supply:", formatUnits(supply, decimals));
  console.log("Deployer PXS:", formatUnits(balance, decimals));
  console.log("Recipient PXS:", formatUnits(recipientBalance, decimals));
  console.log("Deployer ETH:", formatEther(ethBalance));

  console.log("\n===== TRANSFER READINESS =====");

  console.log("Requested amount: 1 PXS");
  console.log("Sufficient PXS:", balance >= amount);
  console.log("Sufficient ETH for gas:", ethBalance > 0n);

  if (balance < amount) {
    console.log("STATUS: INSUFFICIENT PXS BALANCE");
  } else if (ethBalance === 0n) {
    console.log("STATUS: NEED SEPOLIA ETH FOR GAS");
  } else {
    console.log("STATUS: PRE-CHECK PASSED");
  }

  console.log("\nNO TRANSACTION SENT.");
  console.log("NO TOKENS TRANSFERRED.");
}

main().catch(error => {
  console.error("\nPRE-CHECK FAILED:", error.message);
  process.exitCode = 1;
});
