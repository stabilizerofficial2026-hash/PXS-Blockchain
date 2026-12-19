// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract PXSMerkleDistributor is ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable token;
    bytes32 public immutable merkleRoot;
    uint256 public immutable allocationCap;
    address public immutable treasury;
    uint256 public immutable claimDeadline;

    uint256 public totalClaimed;
    mapping(uint256 => uint256) private claimedBitMap;

    event Claimed(
        uint256 indexed index,
        address indexed account,
        uint256 amount
    );

    event UnclaimedRecovered(
        address indexed treasury,
        uint256 amount
    );

    error InvalidAddress();
    error InvalidTokenContract();
    error InvalidRoot();
    error InvalidAllocation();
    error InvalidTreasury();
    error InvalidDeadline();
    error InvalidAccount();
    error AlreadyClaimed();
    error InvalidProof();
    error AllocationExceeded();
    error ClaimPeriodEnded();
    error ClaimPeriodActive();
    error NothingToRecover();

    constructor(
        address tokenAddress,
        bytes32 root,
        uint256 maxAllocation,
        address treasuryAddress,
        uint256 deadline
    ) {
        if (tokenAddress == address(0)) revert InvalidAddress();
        if (tokenAddress.code.length == 0) {
            revert InvalidTokenContract();
        }
        if (root == bytes32(0)) revert InvalidRoot();
        if (maxAllocation == 0) revert InvalidAllocation();
        if (
            treasuryAddress == address(0) ||
            treasuryAddress == address(this)
        ) {
            revert InvalidTreasury();
        }
        if (deadline <= block.timestamp) revert InvalidDeadline();

        token = IERC20(tokenAddress);
        merkleRoot = root;
        allocationCap = maxAllocation;
        treasury = treasuryAddress;
        claimDeadline = deadline;
    }

    function isClaimed(uint256 index) public view returns (bool) {
        uint256 wordIndex = index / 256;
        uint256 bitIndex = index % 256;
        uint256 mask = uint256(1) << bitIndex;

        return (claimedBitMap[wordIndex] & mask) == mask;
    }

    function claim(
        uint256 index,
        address account,
        uint256 amount,
        bytes32[] calldata merkleProof
    ) external nonReentrant {
        if (block.timestamp > claimDeadline) {
            revert ClaimPeriodEnded();
        }

        if (account == address(0) || account != msg.sender) {
            revert InvalidAccount();
        }

        if (isClaimed(index)) revert AlreadyClaimed();

        bytes32 node = keccak256(
            bytes.concat(
                keccak256(abi.encode(index, account, amount))
            )
        );

        if (!MerkleProof.verify(merkleProof, merkleRoot, node)) {
            revert InvalidProof();
        }

        if (amount == 0 || totalClaimed + amount > allocationCap) {
            revert AllocationExceeded();
        }

        uint256 wordIndex = index / 256;
        uint256 bitIndex = index % 256;

        claimedBitMap[wordIndex] |= uint256(1) << bitIndex;
        totalClaimed += amount;

        token.safeTransfer(account, amount);

        emit Claimed(index, account, amount);
    }

    // Anyone may trigger recovery after expiry.
    // Funds can only be sent to the immutable treasury.
    function recoverUnclaimed() external nonReentrant {
        if (block.timestamp <= claimDeadline) {
            revert ClaimPeriodActive();
        }

        uint256 amount = token.balanceOf(address(this));
        if (amount == 0) revert NothingToRecover();

        token.safeTransfer(treasury, amount);

        emit UnclaimedRecovered(treasury, amount);
    }
}
