const fs = require("fs");
const path = require("path");
const posix = path.posix;
const solc = require("solc");
const { AbiCoder, parseUnits } = require("ethers");

const root = process.cwd();
const sources = {};

function loadSource(sourceKey) {
  if (sources[sourceKey]) return;

  const diskPath = sourceKey === "contracts/PXS.sol"
    ? path.join(root, sourceKey)
    : path.join(root, "node_modules", sourceKey);

  if (!fs.existsSync(diskPath)) {
    throw new Error("Missing source: " + sourceKey);
  }

  const content = fs.readFileSync(diskPath, "utf8");
  sources[sourceKey] = { content };

  const imports = content.matchAll(
    /import\s+(?:[^'"]*from\s+)?["']([^"']+)["'];/g
  );

  for (const match of imports) {
    const importPath = match[1];

    const resolved = importPath.startsWith(".")
      ? posix.normalize(
          posix.join(posix.dirname(sourceKey), importPath)
        )
      : importPath;

    loadSource(resolved);
  }
}

loadSource("contracts/PXS.sol");

const input = {
  language: "Solidity",
  sources,
  settings: {
    evmVersion: "paris",
    optimizer: {
      enabled: true,
      runs: 200
    },
    outputSelection: {
      "*": {
        "*": [
          "abi",
          "metadata",
          "evm.bytecode",
          "evm.deployedBytecode"
        ]
      }
    }
  }
};

const output = JSON.parse(
  solc.compile(JSON.stringify(input))
);

if (output.errors?.some(e => e.severity === "error")) {
  throw new Error(
    output.errors.map(e => e.formattedMessage).join("\n")
  );
}

const compiled = output.contracts["contracts/PXS.sol"].PXS;

const artifact = fs.readFileSync(
  "artifacts/contracts_PXS_sol_PXS.bin",
  "utf8"
).trim();

if (compiled.evm.bytecode.object !== artifact) {
  throw new Error("Bytecode mismatch! Stop verification.");
}

fs.writeFileSync(
  "verification-input.json",
  JSON.stringify(input, null, 2)
);

const constructorArguments = AbiCoder.defaultAbiCoder()
  .encode(
    ["uint256"],
    [parseUnits("1000000000", 18)]
  ).slice(2);

fs.writeFileSync(
  "verification-constructor-args.txt",
  constructorArguments
);

console.log("================================");
console.log("PXS VERIFICATION PACKAGE READY");
console.log("Solidity:", solc.version());
console.log("Source files:", Object.keys(sources).length);
console.log("Optimizer: Enabled");
console.log("Optimizer runs: 200");
console.log("EVM: Paris");
console.log("Bytecode: MATCHED");
console.log("Constructor arguments saved.");
console.log("================================");
