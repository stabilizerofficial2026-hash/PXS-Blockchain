const assert = require("node:assert/strict");
const fs = require("fs");
const ganache = require("ganache");

const {
  BrowserProvider,
  ContractFactory,
  parseUnits
} = require("ethers");

async function main() {
  const abi = JSON.parse(
    fs.readFileSync("artifacts/contracts_PXS_sol_PXS.abi", "utf8")
  );

  const bytecode = "0x" +
    fs.readFileSync("artifacts/contracts_PXS_sol_PXS.bin", "utf8").trim();

  const server = ganache.provider({
    logging: { quiet: true },
    chain: { hardfork: "merge" },
    wallet: { totalAccounts: 3 }
  });

  try {
    const provider = new BrowserProvider(server);
    const deployer = await provider.getSigner(0);
    const receiver = await provider.getSigner(1);

    const deployerAddress = await deployer.getAddress();
    const receiverAddress = await receiver.getAddress();

    const initialSupply = parseUnits("1000000000", 18);
    const factory = new ContractFactory(abi, bytecode, deployer);

    const token = await factory.deploy(initialSupply);
    await token.waitForDeployment();

    // 1
    assert.equal(await token.name(), "Pax Silica");
    console.log("PASS 1: Token name");

    // 2
    assert.equal(await token.symbol(), "PXS");
    console.log("PASS 2: Token symbol");

    // 3
    assert.equal(await token.decimals(), 18n);
    console.log("PASS 3: Decimal precision");

    // 4
    assert.equal(await token.totalSupply(), initialSupply);
    console.log("PASS 4: Initial supply");

    // 5
    assert.equal(
      await token.balanceOf(deployerAddress),
      initialSupply
    );
    console.log("PASS 5: Deployer balance");

    // 6
    const transferAmount = parseUnits("1000", 18);

    const transferTx = await token.transfer(
      receiverAddress,
      transferAmount
    );

    const receipt = await transferTx.wait();

    assert.equal(
      await token.balanceOf(receiverAddress),
      transferAmount
    );
    console.log("PASS 6: Token transfer");

    // 7
    let rejected = false;

    try {
      await (
        await token.connect(receiver).transfer(
          deployerAddress,
          parseUnits("2000", 18)
        )
      ).wait();
    } catch {
      rejected = true;
    }

    assert.equal(rejected, true);
    console.log("PASS 7: Insufficient balance rejection");

    // 8
    assert.equal(await token.totalSupply(), initialSupply);
    console.log("PASS 8: Total supply remains unchanged");

    // 9
    const transferEvent = receipt.logs
      .map(log => {
        try {
          return token.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find(event => event && event.name === "Transfer");

    assert.ok(transferEvent);
    assert.equal(transferEvent.args.from, deployerAddress);
    assert.equal(transferEvent.args.to, receiverAddress);
    assert.equal(transferEvent.args.value, transferAmount);
    console.log("PASS 9: Transfer event accuracy");

    // 10
    const zeroTx = await token.transfer(receiverAddress, 0n);
    await zeroTx.wait();

    console.log("PASS 10: Zero-value transfer");

    // 11
    assert.equal(
      await token.balanceOf(receiverAddress),
      transferAmount
    );

    assert.equal(
      await token.balanceOf(deployerAddress),
      initialSupply - transferAmount
    );

    console.log("PASS 11: Zero transfer preserves balances");

    // 12
    const hasMintFunction = abi.some(
      item => item.type === "function" && item.name === "mint"
    );

    assert.equal(hasMintFunction, false);
    console.log("PASS 12: No external mint function");

    console.log("\nALL 12 PXS CONTRACT CHECKS PASSED");

  } finally {
    await server.disconnect();
  }
}

main().catch(error => {
  console.error("TEST FAILED:", error);
  process.exitCode = 1;
});
