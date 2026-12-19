const fs = require("fs");
const path = require("path");
const {
  getAddress,
  parseUnits,
  keccak256,
  AbiCoder,
  concat
} = require("ethers");

const coder = AbiCoder.defaultAbiCoder();

function makeLeaf(index, account, amount) {
  const encoded = coder.encode(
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
  for (const sibling of proof) hash = hashPair(hash, sibling);
  return hash.toLowerCase() === root.toLowerCase();
}

function buildTree(leaves) {
  const levels = [leaves];

  while (levels[levels.length - 1].length > 1) {
    const current = levels[levels.length - 1];
    const next = [];

    for (let i = 0; i < current.length; i += 2) {
      next.push(
        i + 1 < current.length
          ? hashPair(current[i], current[i + 1])
          : current[i]
      );
    }
    levels.push(next);
  }

  return {
    root: levels[levels.length - 1][0],
    proof(index) {
      const result = [];
      let position = index;

      for (let level = 0; level < levels.length - 1; level++) {
        const sibling = position ^ 1;
        if (sibling < levels[level].length) {
          result.push(levels[level][sibling]);
        }
        position = Math.floor(position / 2);
      }
      return result;
    }
  };
}

function main() {
  const inputPath = process.argv[2];
  const outputPath = process.argv[3];

  if (!inputPath || !outputPath) {
    throw new Error(
      "Usage: node scripts/generate-merkle.js <allocation-file> [output-file]"
    );
  }

  const resolvedInput = path.resolve(inputPath);
  const resolvedOutput = path.resolve(outputPath);

  const allowedPairs = [
    [
      path.resolve("data/test-allocations.json"),
      path.resolve("data/test-merkle-output.json")
    ],
    [
      path.resolve("data/production/allocations.json"),
      path.resolve("data/production/merkle-output.json")
    ]
  ];

  if (!allowedPairs.some(([input, output]) =>
    resolvedInput === input && resolvedOutput === output
  )) {
    throw new Error(
      "Input/output path rejected. Use the exact test or production file pair."
    );
  }

  const tokenValue = process.env.PXS_TOKEN_ADDRESS;
  const network = process.env.PXS_NETWORK;
  const chainIdValue = process.env.PXS_CHAIN_ID;

  if (!tokenValue || !network || !chainIdValue) {
    throw new Error(
      "Set PXS_TOKEN_ADDRESS, PXS_NETWORK, and PXS_CHAIN_ID explicitly."
    );
  }

  const token = getAddress(tokenValue);
  const chainId = Number(chainIdValue);

  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new Error("PXS_CHAIN_ID must be a positive safe integer.");
  }

  const expectedChainIds = {
    "Ethereum": 1,
    "Ethereum Sepolia": 11155111,
    "BNB Smart Chain": 56,
    "BNB Smart Chain Testnet": 97
  };

  const normalizedNetwork = network.trim();

  if (!expectedChainIds[normalizedNetwork]) {
    throw new Error("Unsupported EVM network name.");
  }

  if (expectedChainIds[normalizedNetwork] !== chainId) {
    throw new Error("Network name and chain ID do not match.");
  }

  const maxAllocationValue = process.env.PXS_MAX_ALLOCATION;

  if (
    !maxAllocationValue ||
    !/^[1-9]\d*(\.\d{1,18})?$/.test(maxAllocationValue)
  ) {
    throw new Error(
      "Set PXS_MAX_ALLOCATION to the maximum permitted PXS allocation."
    );
  }

  const maxAllocation = parseUnits(maxAllocationValue, 18);

  const raw = JSON.parse(fs.readFileSync(resolvedInput, "utf8"));

  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("Allocation file must contain a non-empty JSON array.");
  }

  const seen = new Set();

  const allocations = raw.map((item, index) => {
    if (!item || typeof item.account !== "string") {
      throw new Error(`Invalid account at row ${index + 1}`);
    }

    if (
      typeof item.amount !== "string" ||
      !/^(0|[1-9]\d*)(\.\d{1,18})?$/.test(item.amount) ||
      /^0+(\.0+)?$/.test(item.amount)
    ) {
      throw new Error(`Invalid PXS amount at row ${index + 1}`);
    }

    const account = getAddress(item.account);
    const normalized = account.toLowerCase();

    if (seen.has(normalized)) {
      throw new Error(`Duplicate wallet: ${account}`);
    }
    seen.add(normalized);

    return {
      index,
      account,
      amount: parseUnits(item.amount, 18)
    };
  });

  const leaves = allocations.map(item =>
    makeLeaf(item.index, item.account, item.amount)
  );

  const tree = buildTree(leaves);

  const entries = allocations.map((item, index) => {
    const proof = tree.proof(index);

    if (!verifyProof(leaves[index], proof, tree.root)) {
      throw new Error(`Proof verification failed for ${item.account}`);
    }

    return {
      index: item.index,
      account: item.account,
      amount: item.amount.toString(),
      proof
    };
  });

  const total = allocations.reduce(
    (sum, item) => sum + item.amount,
    0n
  );

  if (total > maxAllocation) {
    throw new Error(
      `Total allocation exceeds configured maximum of ${maxAllocationValue} PXS.`
    );
  }

  const output = {
    token,
    network: network.trim(),
    chainId,
    decimals: 18,
    merkleRoot: tree.root,
    recipientCount: entries.length,
    totalAllocation: total.toString(),
    entries
  };

  fs.mkdirSync(path.dirname(resolvedOutput), { recursive: true });
  fs.writeFileSync(resolvedOutput, JSON.stringify(output, null, 2));

  console.log("MERKLE GENERATION SUCCESSFUL");
  console.log("Network:", output.network);
  console.log("Chain ID:", output.chainId);
  console.log("Token:", output.token);
  console.log("Recipients:", entries.length);
  console.log("Total allocation:", total.toString(), "base units");
  console.log("Merkle root:", tree.root);
  console.log("Output:", resolvedOutput);
  console.log("All proofs independently checked by generator.");
}

try {
  main();
} catch (error) {
  console.error("MERKLE GENERATION FAILED:", error.message);
  process.exitCode = 1;
}
