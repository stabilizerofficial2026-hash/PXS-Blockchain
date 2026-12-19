# PXS Airdrop — Recipient Intake Guide

## 1. Purpose

Collect genuine, eligible PXS recipients before production allocation.
No recipient may be invented or marked verified without supporting evidence.

## 2. Approved allocation budgets

| Category | Maximum |
|---|---:|
| Community rewards | 120 PXS |
| Early supporters | 75 PXS |
| Ecosystem contributors | 60 PXS |
| Partnerships and adoption | 30 PXS |
| Community reserve | 15 PXS |
| TOTAL | 300 PXS |

The community reserve remains unallocated unless separately approved.

## 3. Required CSV fields

wallet_address,category,amount_pxs,eligibility_reason,verified

- wallet_address: Recipient public wallet address.
- category: Exact category accepted by the production validator.
- amount_pxs: Proposed allocation in PXS.
- eligibility_reason: Specific, factual explanation of eligibility.
- verified: Set to yes only after verification.

## 4. Verification requirements

Before marking a recipient verified:

1. Confirm the wallet address is valid.
2. Confirm the recipient meets the eligibility policy.
3. Record the factual reason for eligibility.
4. Check the proposed amount against the category budget.
5. Check that the wallet is not duplicated.
6. Record who performed the verification and when.
7. Retain appropriate supporting evidence securely.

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
