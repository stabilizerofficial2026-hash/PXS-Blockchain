const fs = require("fs");
const path = require("path");
const solc = require("solc");

const contractPath = path.join(__dirname, "../contracts/PXS.sol");
const source = fs.readFileSync(contractPath, "utf8");

const input = {
  language: "Solidity",
  sources: {
    "contracts/PXS.sol": {
      content: source
    }
  },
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
    const fullPath = path.join(
      process.cwd(),
      "node_modules",
      importPath
    );

    return {
      contents: fs.readFileSync(fullPath, "utf8")
    };
  } catch (error) {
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

  if (output.errors.some(e => e.severity === "error")) {
    process.exit(1);
  }
}

const contract = output.contracts?.["contracts/PXS.sol"]?.PXS;

if (!contract) {
  console.error("PXS contract not found.");
  process.exit(1);
}

fs.mkdirSync("artifacts", { recursive: true });

fs.writeFileSync(
  "artifacts/contracts_PXS_sol_PXS.abi",
  JSON.stringify(contract.abi, null, 2)
);

fs.writeFileSync(
  "artifacts/contracts_PXS_sol_PXS.bin",
  contract.evm.bytecode.object
);

console.log("================================");
console.log("PXS COMPILATION SUCCESSFUL");
console.log("Solidity:", solc.version());
console.log("EVM Target: Paris");
console.log("ABI and BIN generated.");
console.log("================================");
