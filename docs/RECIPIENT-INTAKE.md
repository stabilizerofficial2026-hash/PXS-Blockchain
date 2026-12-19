# PXS Airdrop — Recipient Intake Guide

## 1. Purpose

Collect genuine, eligible PXS recipients before production allocation.
No recipient may be invented or marked verified without supporting evidence.

## 2. Proposed allocation budgets — NOT APPROVED FOR FUNDING

| Category | Proposed maximum |
|---|---:|
| Community rewards | 120 PXS |
| Early supporters | 75 PXS |
| Ecosystem contributors | 60 PXS |
| Partnerships and adoption | 30 PXS |
| Community reserve | 15 PXS |
| TOTAL PROPOSED CAP | 300 PXS |

The community reserve remains unallocated unless separately approved.

## 3. Required CSV fields

wallet_address,category,amount_pxs,eligibility_reason,verified

- wallet_address: Recipient public wallet address.
- category: Exact category accepted by the production validator.
- amount_pxs: Proposed allocation in PXS.
- eligibility_reason: Specific, factual explanation supported by evidence; at least 20 characters and not a placeholder such as test, example, N/A, or TBD.
- verified: Set to yes only after eligibility review and separate wallet-control verification.

## 4. Verification requirements

Before marking a recipient verified:

1. Validate the public wallet address format. A valid address alone does not prove wallet ownership.
2. Confirm the recipient meets the eligibility policy using supporting evidence.
3. Complete wallet ownership verification using the approved procedure.
4. Record a factual eligibility reason of at least 20 characters, not a placeholder.
5. Check the proposed amount against the category budget.
6. Check that the wallet is not duplicated.
7. Record the reviewer, verification method, result, and date.
8. Retain appropriate supporting evidence securely.

The production validator checks address format, duplicates, reason length, placeholder reasons, verified status, and allocation limits. It does not independently prove wallet ownership or eligibility.

Never collect private keys, seed phrases, passwords, or recovery phrases.

## 5. Allocation controls

- Never exceed 300 PXS in total.
- Never exceed an individual category budget.
- Do not allocate the community reserve without separate approval.
- Do not use test wallets as production recipients.
- Do not create artificial recipients.
- Unverified recipients must not enter production allocations.

## 6. Approval and deployment

Recipient intake is not distribution authorization.

The allocation plan and eligibility policy must be reviewed and approved.
The production files must pass validation.
The Merkle output must be generated and independently checked.
The separate approval wallet must sign the final manifest only after explicit authorization.

Deployment, funding, and distribution each require separate authorization.

## 7. Current status

PROPOSED — RECIPIENT COLLECTION NOT STARTED.

No production recipients are currently approved.
No production Merkle root is authorized.
No distributor deployment or token funding is authorized.
