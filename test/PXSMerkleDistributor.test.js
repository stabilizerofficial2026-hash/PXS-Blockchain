const assert = require("node:assert/strict");
const fs = require("fs");
const ganache = require("ganache");

const {
  BrowserProvider,
  ContractFactory,
  getCreateAddress,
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

function buildTree(leaves) {
  const levels = [leaves];

  while (levels[levels.length - 1].length > 1) {
    const current = levels[levels.length - 1];
    const next = [];

    for (let i = 0; i < current.length; i += 2) {
      if (i + 1 < current.length) {
        next.push(hashPair(current[i], current[i + 1]));
      } else {
        next.push(current[i]);
      }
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

async function expectRevert(action, label) {
  let rejected = false;

  try {
    await action();
  } catch {
    rejected = true;
  }

  assert.equal(rejected, true, label);
  console.log("PASS:", label);
}

async function main() {
  const tokenAbi = JSON.parse(
    fs.readFileSync(
      "artifacts/contracts_PXS_sol_PXS.abi",
      "utf8"
    )
  );

  const tokenBin =
    "0x" +
    fs.readFileSync(
      "artifacts/contracts_PXS_sol_PXS.bin",
      "utf8"
    ).trim();

  const distributorAbi = JSON.parse(
    fs.readFileSync(
      "artifacts/contracts_PXSMerkleDistributor_sol_PXSMerkleDistributor.abi",
      "utf8"
    )
  );

  const distributorBin =
    "0x" +
    fs.readFileSync(
      "artifacts/contracts_PXSMerkleDistributor_sol_PXSMerkleDistributor.bin",
      "utf8"
    ).trim();

  const server = ganache.provider({
    logging: { quiet: true },
    chain: { hardfork: "merge" },
    wallet: { totalAccounts: 5 }
  });

  try {
    const provider = new BrowserProvider(server);

    const deployer = await provider.getSigner(0);
    const alice = await provider.getSigner(1);
    const bob = await provider.getSigner(2);
    const charlie = await provider.getSigner(3);

    const aliceAddress = await alice.getAddress();
    const bobAddress = await bob.getAddress();
    const charlieAddress = await charlie.getAddress();
    const treasuryAddress = await deployer.getAddress();
    const testDeadline = 4102444800n;

    const initialSupply = parseUnits("1000000000", 18);

    const tokenFactory = new ContractFactory(
      tokenAbi,
      tokenBin,
      deployer
    );

    const token = await tokenFactory.deploy(initialSupply);
    await token.waitForDeployment();

    console.log("PASS: Test PXS token deployed");

    const allocations = [
      {
        index: 0,
        account: aliceAddress,
        amount: parseUnits("100", 18)
      },
      {
        index: 1,
        account: bobAddress,
        amount: parseUnits("200", 18)
      },
      {
        index: 2,
        account: charlieAddress,
        amount: parseUnits("1001", 18)
      }
    ];

    const leaves = allocations.map(item =>
      makeLeaf(item.index, item.account, item.amount)
    );

    const tree = buildTree(leaves);
    const cap = parseUnits("1000", 18);

    const distributorFactory = new ContractFactory(
      distributorAbi,
      distributorBin,
      deployer
    );

    // Reject an address that is not a deployed token contract.
    await expectRevert(
      async () => {
        const invalidDistributor = await distributorFactory.deploy(
          aliceAddress,
          tree.root,
          cap,
          treasuryAddress,
          testDeadline
        );
        await invalidDistributor.waitForDeployment();
      },
      "Non-contract token address rejected"
    );

    // Constructor validation tests.
    const zeroAddress = "0x0000000000000000000000000000000000000000";
    const zeroRoot = "0x" + "00".repeat(32);

    await expectRevert(async () => {
      const instance = await distributorFactory.deploy(
        zeroAddress, tree.root, cap, treasuryAddress, testDeadline
      );
      await instance.waitForDeployment();
    }, "Zero token address rejected");

    await expectRevert(async () => {
      const instance = await distributorFactory.deploy(
        await token.getAddress(), zeroRoot, cap, treasuryAddress, testDeadline
      );
      await instance.waitForDeployment();
    }, "Zero Merkle root rejected");

    await expectRevert(async () => {
      const instance = await distributorFactory.deploy(
        await token.getAddress(), tree.root, 0n, treasuryAddress, testDeadline
      );
      await instance.waitForDeployment();
    }, "Zero allocation rejected");

    await expectRevert(async () => {
      const instance = await distributorFactory.deploy(
        await token.getAddress(), tree.root, cap, zeroAddress, testDeadline
      );
      await instance.waitForDeployment();
    }, "Zero treasury rejected");

    await expectRevert(async () => {
      const instance = await distributorFactory.deploy(
        await token.getAddress(), tree.root, cap, treasuryAddress, 1n
      );
      await instance.waitForDeployment();
    }, "Expired deadline rejected");

    // Reject the distributor's own address as treasury.
    const predictedDistributorAddress = getCreateAddress({
      from: treasuryAddress,
      nonce: await deployer.getNonce("pending")
    });

    await expectRevert(async () => {
      const instance = await distributorFactory.deploy(
        await token.getAddress(),
        tree.root,
        cap,
        predictedDistributorAddress,
        testDeadline
      );
      await instance.waitForDeployment();
    }, "Self-address treasury rejected");

    const distributor = await distributorFactory.deploy(
      await token.getAddress(),
      tree.root,
      cap,
      treasuryAddress,
      testDeadline
    );

    await distributor.waitForDeployment();

    console.log("PASS: Distributor deployed");

    await (
      await token.transfer(
        await distributor.getAddress(),
        cap
      )
    ).wait();

    assert.equal(
      await token.balanceOf(await distributor.getAddress()),
      cap
    );

    console.log("PASS: Distributor funded");

    // Unauthorized caller cannot claim for Alice.
    await expectRevert(
      async () => {
        await (
          await distributor.connect(bob).claim(
            0,
            aliceAddress,
            allocations[0].amount,
            tree.proof(0)
          )
        ).wait();
      },
      "Unauthorized recipient claim rejected"
    );

    // 1. Valid Alice claim
    await (
      await distributor.connect(alice).claim(
        0,
        aliceAddress,
        allocations[0].amount,
        tree.proof(0)
      )
    ).wait();

    assert.equal(
      await token.balanceOf(aliceAddress),
      allocations[0].amount
    );

    assert.equal(await distributor.isClaimed(0), true);
    console.log("PASS: Valid claim");

    // 2. Duplicate claim
    await expectRevert(
      async () => {
        await (
          await distributor.connect(alice).claim(
            0,
            aliceAddress,
            allocations[0].amount,
            tree.proof(0)
          )
        ).wait();
      },
      "Duplicate claim rejected"
    );

    // 3. Invalid proof
    await expectRevert(
      async () => {
        await (
          await distributor.connect(bob).claim(
            1,
            bobAddress,
            allocations[1].amount,
            []
          )
        ).wait();
      },
      "Invalid proof rejected"
    );

    // 4. Valid Bob claim
    await (
      await distributor.connect(bob).claim(
        1,
        bobAddress,
        allocations[1].amount,
        tree.proof(1)
      )
    ).wait();

    assert.equal(
      await token.balanceOf(bobAddress),
      allocations[1].amount
    );

    console.log("PASS: Second valid claim");

    // Insufficient funding is distinct from the allocation-cap check.
    const underfundedAllocation = {
      index: 0,
      account: charlieAddress,
      amount: parseUnits("10", 18)
    };
    const underfundedLeaf = makeLeaf(
      underfundedAllocation.index,
      underfundedAllocation.account,
      underfundedAllocation.amount
    );
    const underfundedTree = buildTree([underfundedLeaf]);

    const underfundedDistributor = await distributorFactory.deploy(
      await token.getAddress(),
      underfundedTree.root,
      underfundedAllocation.amount,
      treasuryAddress,
      testDeadline
    );
    await underfundedDistributor.waitForDeployment();

    await expectRevert(
      async () => {
        await (
          await underfundedDistributor.connect(charlie).claim(
            0,
            charlieAddress,
            underfundedAllocation.amount,
            underfundedTree.proof(0)
          )
        ).wait();
      },
      "Insufficient distributor funding rejected"
    );

    assert.equal(await underfundedDistributor.isClaimed(0), false);
    assert.equal(await underfundedDistributor.totalClaimed(), 0n);

    // 5. Allocation cap enforcement
    await expectRevert(
      async () => {
        await (
          await distributor.connect(charlie).claim(
            2,
            charlieAddress,
            allocations[2].amount,
            tree.proof(2)
          )
        ).wait();
      },
      "Allocation cap enforced"
    );

    assert.equal(await distributor.isClaimed(2), false);

    // 6. Total claimed
    assert.equal(
      await distributor.totalClaimed(),
      parseUnits("300", 18)
    );

    console.log("PASS: Total claimed accounting");

    // 7. Token supply unchanged
    assert.equal(
      await token.totalSupply(),
      initialSupply
    );

    console.log("PASS: PXS total supply unchanged");

    // 8. Remaining distributor balance
    assert.equal(
      await token.balanceOf(await distributor.getAddress()),
      parseUnits("700", 18)
    );

    console.log("PASS: Remaining distributor balance");

    // 9. Verify the exact generated Merkle JSON against Solidity
    const generated = JSON.parse(
      fs.readFileSync("data/test-merkle-output.json", "utf8")
    );

    assert.equal(generated.recipientCount, 2);
    assert.equal(generated.entries.length, 2);

    const generatedCap = BigInt(generated.totalAllocation);

    const generatedDistributor = await distributorFactory.deploy(
      await token.getAddress(),
      generated.merkleRoot,
      generatedCap,
      treasuryAddress,
      testDeadline
    );

    await generatedDistributor.waitForDeployment();

    await (
      await token.transfer(
        await generatedDistributor.getAddress(),
        generatedCap
      )
    ).wait();

    assert.equal(
      await generatedDistributor.merkleRoot(),
      generated.merkleRoot
    );

    console.log("PASS: Generated Merkle root deployed");

    // eth_call simulates each claim from its actual wallet address.
    // It does not broadcast a transaction or change claim state.
    for (const entry of generated.entries) {
      const claimData = generatedDistributor.interface.encodeFunctionData(
        "claim",
        [
          entry.index,
          entry.account,
          BigInt(entry.amount),
          entry.proof
        ]
      );

      await provider.call({
        to: await generatedDistributor.getAddress(),
        from: entry.account,
        data: claimData
      });

      assert.equal(
        await generatedDistributor.isClaimed(entry.index),
        false
      );

      console.log(
        "PASS: Solidity verified generated proof for",
        entry.account
      );
    }

    console.log("PASS: Generated claims simulated without state changes");

    // Recovery policy tests using a short test-only deadline.
    const latestBlock = await provider.getBlock("latest");
    const recoveryDeadline = BigInt(latestBlock.timestamp + 60);

    const recoveryAllocation = allocations[0];
    const recoveryLeaf = makeLeaf(
      recoveryAllocation.index,
      recoveryAllocation.account,
      recoveryAllocation.amount
    );
    const recoveryTree = buildTree([recoveryLeaf]);

    const recoveryDistributor = await distributorFactory.deploy(
      await token.getAddress(),
      recoveryTree.root,
      recoveryAllocation.amount,
      treasuryAddress,
      recoveryDeadline
    );
    await recoveryDistributor.waitForDeployment();

    await (
      await token.transfer(
        await recoveryDistributor.getAddress(),
        recoveryAllocation.amount
      )
    ).wait();

    await expectRevert(
      async () => {
        await (
          await recoveryDistributor.connect(bob).recoverUnclaimed()
        ).wait();
      },
      "Recovery rejected before deadline"
    );

    await server.request({
      method: "evm_increaseTime",
      params: [61]
    });
    await server.request({
      method: "evm_mine",
      params: []
    });

    await expectRevert(
      async () => {
        await (
          await recoveryDistributor.connect(alice).claim(
            recoveryAllocation.index,
            recoveryAllocation.account,
            recoveryAllocation.amount,
            recoveryTree.proof(0)
          )
        ).wait();
      },
      "Claim rejected after deadline"
    );

    const treasuryBefore = await token.balanceOf(treasuryAddress);

    await (
      await recoveryDistributor.connect(bob).recoverUnclaimed({
        gasLimit: 200000
      })
    ).wait();

    const treasuryAfter = await token.balanceOf(treasuryAddress);

    assert.equal(
      treasuryAfter - treasuryBefore,
      recoveryAllocation.amount
    );
    assert.equal(
      await token.balanceOf(await recoveryDistributor.getAddress()),
      0n
    );

    console.log("PASS: Unclaimed tokens sent to fixed treasury");

    await expectRevert(
      async () => {
        await (
          await recoveryDistributor.connect(charlie).recoverUnclaimed()
        ).wait();
      },
      "Repeated recovery rejected when empty"
    );

    // Exact deadline boundary tests.
    const getLatestTimestamp = async () => {
      const block = await server.request({
        method: "eth_getBlockByNumber",
        params: ["latest", false]
      });
      return BigInt(block.timestamp);
    };

    const mineAtTimestamp = async (timestamp) => {
      const milliseconds = Number(timestamp * 1000n);
      await server.request({
        method: "evm_setTime",
        params: [milliseconds]
      });
      await server.request({
        method: "evm_mine",
        params: []
      });

      const actual = await getLatestTimestamp();
      assert.equal(actual, timestamp, "Ganache timestamp mismatch");
    };

    const boundaryDeadline = (await getLatestTimestamp()) + 30n;

    const boundaryDistributor = await distributorFactory.deploy(
      await token.getAddress(),
      recoveryTree.root,
      recoveryAllocation.amount,
      treasuryAddress,
      boundaryDeadline
    );
    await boundaryDistributor.waitForDeployment();

    await (
      await token.transfer(
        await boundaryDistributor.getAddress(),
        recoveryAllocation.amount
      )
    ).wait();

    await mineAtTimestamp(boundaryDeadline);

    await boundaryDistributor.connect(alice).claim.staticCall(
      recoveryAllocation.index,
      recoveryAllocation.account,
      recoveryAllocation.amount,
      recoveryTree.proof(0)
    );
    console.log("PASS: Exact deadline claim accepted");

    await expectRevert(
      async () => {
        await boundaryDistributor.connect(bob).recoverUnclaimed.staticCall();
      },
      "Recovery rejected at exact deadline"
    );

    await mineAtTimestamp(boundaryDeadline + 1n);

    await expectRevert(
      async () => {
        await boundaryDistributor.connect(alice).claim.staticCall(
          recoveryAllocation.index,
          recoveryAllocation.account,
          recoveryAllocation.amount,
          recoveryTree.proof(0)
        );
      },
      "Claim rejected one second after deadline"
    );

    await boundaryDistributor.connect(bob).recoverUnclaimed.staticCall();
    console.log("PASS: Recovery accepted after deadline");

    console.log("\nALL MERKLE DISTRIBUTOR TESTS PASSED");

  } finally {
    await server.disconnect();
  }
}

main().catch(error => {
  console.error("MERKLE TEST FAILED:", error);
  process.exitCode = 1;
});
