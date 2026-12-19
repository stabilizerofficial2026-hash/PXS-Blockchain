const fs = require("fs");
const path = require("path");
const solc = require("solc");

const sourceFiles = [
  "contracts/PXS.sol",
  "contracts/PXSMerkleDistributor.sol"
];

const sources = {};

for (const file of sourceFiles) {
  sources[file] = {
    content: fs.readFileSync(file, "utf8")
  };
}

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
        "*": ["abi", "evm.bytecode"]
      }
    }
  }
};

function findImports(importPath) {
  try {
    return {
      contents: fs.readFileSync(
        path.join(process.cwd(), "node_modules", importPath),
        "utf8"
      )
    };
  } catch {
    return { error: "Import not found: " + importPath };
  }
}

const output = JSON.parse(
  solc.compile(JSON.stringify(input), { import: findImports })
);

if (output.errors) {
  for (const error of output.errors) {
    console.log(error.formattedMessage);
  }

  if (output.errors.some(error => error.severity === "error")) {
    process.exit(1);
  }
}

const contracts = [
  ["contracts/PXS.sol", "PXS", "contracts_PXS_sol_PXS"],
  [
    "contracts/PXSMerkleDistributor.sol",
    "PXSMerkleDistributor",
    "contracts_PXSMerkleDistributor_sol_PXSMerkleDistributor"
  ]
];

fs.mkdirSync("artifacts", { recursive: true });

for (const [source, name, prefix] of contracts) {
  const contract = output.contracts?.[source]?.[name];

  if (!contract || !contract.evm.bytecode.object) {
    throw new Error("Missing compilation output: " + name);
  }

  fs.writeFileSync(
    `artifacts/${prefix}.abi`,
    JSON.stringify(contract.abi, null, 2)
  );

  fs.writeFileSync(
    `artifacts/${prefix}.bin`,
    contract.evm.bytecode.object
  );

  console.log("COMPILED:", name);
}

console.log("COMPILATION SUCCESSFUL");
console.log("Solidity:", solc.version());
console.log("EVM Target: Paris");
