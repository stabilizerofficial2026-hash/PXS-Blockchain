require("dotenv").config();

const fs = require("fs");
const path = require("path");

const {
  JsonRpcProvider,
  Wallet,
  ContractFactory,
  parseUnits,
  formatUnits
} = require("ethers");

const networks = require("../config/networks");

async function main() {
  const networkName = process.argv[2];

  if (!networkName || !networks[networkName]) {
    throw new Error(
      "Usage: npm run deploy -- <ethereumSepolia|bscTestnet|ethereum|bsc>"
    );
  }

  if (!["ethereumSepolia", "bscTestnet", "ethereum", "bsc"].includes(networkName)) {
    throw new Error("Unsupported EVM network.");
  }

  const network = networks[networkName];
  const isMainnet = ["ethereum", "bsc"].includes(networkName);

  if (
    isMainnet &&
    process.env.ALLOW_MAINNET_DEPLOYMENT !== "true"
  ) {
    throw new Error("Mainnet deployment blocked. Explicit authorization required.");
  }

  if (!network.rpcUrl) {
    throw new Error("Missing RPC URL for " + network.name);
  }

  if (!process.env.DEPLOYER_PRIVATE_KEY) {
    throw new Error("Missing DEPLOYER_PRIVATE_KEY in .env");
  }

  const budgetValue = process.env.PXS_MAX_DEPLOY_COST_NATIVE;

  if (
    !budgetValue ||
    !/^(?:0|[1-9]\d*)(?:\.\d{1,18})?$/.test(budgetValue) ||
    /^0(?:\.0+)?$/.test(budgetValue)
  ) {
    throw new Error(
      "Set PXS_MAX_DEPLOY_COST_NATIVE to a positive maximum native-coin budget."
    );
  }

  const maxBudget = parseUnits(budgetValue, 18);

  const artifactPath = path.join(
    __dirname,
    "../artifacts/contracts_PXS_sol_PXS"
  );

  const abi = JSON.parse(
    fs.readFileSync(artifactPath + ".abi", "utf8")
  );

  const bytecode =
    "0x" + fs.readFileSync(artifactPath + ".bin", "utf8").trim();

  if (bytecode === "0x") {
    throw new Error("Contract bytecode is empty. Compile first.");
  }

  const initialSupply =
    process.env.PXS_INITIAL_SUPPLY || "1000000000";

  if (!/^[1-9]\d*$/.test(initialSupply)) {
    throw new Error("Invalid PXS_INITIAL_SUPPLY.");
  }

  const supply = parseUnits(initialSupply, 18);
  const recordPath = path.join(
    __dirname,
    "../deployments",
    networkName + ".json"
  );

  // Validate existing history before any transaction can be sent.
  let history = [];

  if (fs.existsSync(recordPath)) {
    history = JSON.parse(fs.readFileSync(recordPath, "utf8"));

    if (!Array.isArray(history)) {
      throw new Error("Existing deployment history is invalid.");
    }
  }

  const provider = new JsonRpcProvider(network.rpcUrl);

  try {
    const wallet = new Wallet(
      process.env.DEPLOYER_PRIVATE_KEY,
      provider
    );

    console.log("================================");
    console.log("PXS DEPLOYMENT PREFLIGHT");
    console.log("================================");
    console.log("Network:", network.name);
    console.log("Expected Chain ID:", network.chainId);

    const actualNetwork = await provider.getNetwork();
    const actualChainId = Number(actualNetwork.chainId);

    if (actualChainId !== network.chainId) {
      throw new Error(
        `Chain ID mismatch. Expected ${network.chainId}, received ${actualChainId}`
      );
    }

    const factory = new ContractFactory(abi, bytecode, wallet);
    const deploymentTx = await factory.getDeployTransaction(supply);

    const estimatedGas = await provider.estimateGas({
      ...deploymentTx,
      from: wallet.address
    });

    const gasLimit = (estimatedGas * 120n + 99n) / 100n;
    const feeData = await provider.getFeeData();
    let maxFeePerGas;
    let feeOverrides;

    const latestBlock = await provider.getBlock("latest");
    if (!latestBlock) {
      throw new Error("Unable to retrieve latest block for fee validation.");
    }

    if (latestBlock.baseFeePerGas != null) {
      // Use recent 90th-percentile rewards instead of trusting a potentially
      // unrealistically low eth_maxPriorityFeePerGas estimate.
      const history = await provider.send("eth_feeHistory", [
        "0x5",
        "latest",
        [90]
      ]);

      if (
        !history ||
        !Array.isArray(history.reward) ||
        history.reward.length === 0
      ) {
        throw new Error("RPC returned invalid fee-history data.");
      }

      const rewards = history.reward.map((row) => {
        if (!Array.isArray(row) || row.length < 1) {
          throw new Error("RPC returned an invalid fee-history reward row.");
        }
        return BigInt(row[0]);
      });

      const priorityFeePerGas = rewards.reduce(
        (highest, reward) => reward > highest ? reward : highest,
        0n
      );

      if (priorityFeePerGas <= 0n) {
        throw new Error("Fee history did not provide a usable priority fee.");
      }

      const baseFee = latestBlock.baseFeePerGas;
      maxFeePerGas = (2n * baseFee) + priorityFeePerGas;

      if (maxFeePerGas < baseFee + priorityFeePerGas) {
        throw new Error("Calculated maximum fee does not cover base fee plus priority fee.");
      }

      feeOverrides = {
        maxFeePerGas,
        maxPriorityFeePerGas: priorityFeePerGas
      };

      console.log("Fee source: recent 90th-percentile fee history");
      console.log(
        "Base fee (gwei):",
        formatUnits(baseFee, 9)
      );
      console.log(
        "Selected priority fee (gwei):",
        formatUnits(priorityFeePerGas, 9)
      );
    } else {
      if (feeData.gasPrice == null || feeData.gasPrice <= 0n) {
        throw new Error("RPC did not provide usable legacy gas-price data.");
      }

      maxFeePerGas = feeData.gasPrice;
      feeOverrides = { gasPrice: feeData.gasPrice };
      console.log("Fee source: legacy gas price");
    }

    console.log("Max fee per gas (wei):", maxFeePerGas.toString());
    console.log("Max fee per gas (gwei):", formatUnits(maxFeePerGas, 9));

    const maximumCost = gasLimit * maxFeePerGas;
    const balance = await provider.getBalance(wallet.address);

    console.log("Wallet:", wallet.address);
    console.log("Wallet balance:", formatUnits(balance, 18));
    console.log("Initial supply:", initialSupply, "PXS");
    console.log("Estimated gas:", estimatedGas.toString());
    console.log("Gas limit with 20% margin:", gasLimit.toString());
    console.log("Maximum estimated cost:", formatUnits(maximumCost, 18));
    console.log("Configured cost ceiling:", budgetValue);

    if (maximumCost > maxBudget) {
      throw new Error("Estimated deployment cost exceeds configured budget.");
    }

    if (balance < maximumCost) {
      throw new Error("Insufficient native balance for maximum estimated cost.");
    }

    console.log("Preflight checks passed.");

    if (process.env.PXS_DEPLOY_DRY_RUN !== "false") {
      console.log("DRY RUN: No deployment transaction submitted.");
      return;
    }

    const expectedConfirmation = `DEPLOY PXS ${networkName}`;
    if (process.env.PXS_DEPLOY_CONFIRM !== expectedConfirmation) {
      throw new Error(
        `Deployment blocked. Explicitly configure PXS_DEPLOY_CONFIRM=${expectedConfirmation}`
      );
    }

    if (history.some(
      item => Number(item.chainId) === actualChainId
    )) {
      throw new Error(
        "Deployment history already exists for this chain. Refusing duplicate deployment."
      );
    }

    console.log("Submitting deployment transaction...");

    const contract = await factory.deploy(supply, {
      gasLimit,
      ...feeOverrides
    });

    const tx = contract.deploymentTransaction();

    if (!tx) {
      throw new Error("Deployment transaction was not created.");
    }

    console.log("Transaction:", tx.hash);

    const receipt = await tx.wait();

    if (!receipt || receipt.status !== 1) {
      throw new Error("Deployment transaction failed on-chain.");
    }

    await contract.waitForDeployment();

    const contractAddress = await contract.getAddress();
    const deployedCode = await provider.getCode(contractAddress);

    if (deployedCode === "0x") {
      throw new Error("Deployment verification failed: no contract code.");
    }

    const deployedSupply = await contract.totalSupply();

    if (deployedSupply !== supply) {
      throw new Error("Initial supply verification failed.");
    }

    const deployment = {
      network: networkName,
      networkName: network.name,
      chainId: actualChainId,
      contractName: "Pax Silica",
      symbol: "PXS",
      contractAddress,
      deployer: wallet.address,
      transactionHash: tx.hash,
      initialSupply: formatUnits(deployedSupply, 18),
      decimals: 18,
      deployedAt: new Date().toISOString(),
      verifiedOnChain: true
    };

    fs.mkdirSync(path.dirname(recordPath), { recursive: true });
    history.push(deployment);

    fs.writeFileSync(
      recordPath,
      JSON.stringify(history, null, 2)
    );

    console.log("================================");
    console.log("PXS DEPLOYMENT SUCCESSFUL");
    console.log("================================");
    console.log("Contract:", contractAddress);
    console.log("Transaction:", tx.hash);
    console.log("Total supply:", deployment.initialSupply);
    console.log("On-chain code: Verified");
    console.log("Deployment record:", recordPath);
  } finally {
    await provider.destroy();
  }
}

main().catch(error => {
  console.error("DEPLOYMENT FAILED:");
  console.error(error.message);
  process.exitCode = 1;
});
