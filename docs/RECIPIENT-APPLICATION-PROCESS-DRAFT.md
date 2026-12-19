# PXS Community Distribution
# Recipient Application and Verification Procedure — Draft

Status: DRAFT — NOT OPEN FOR APPLICATIONS

## 1. Purpose and status

This procedure describes how applications may be collected and reviewed for the proposed PXS community distribution.

It does not open applications, approve applicants, authorize allocations, or authorize token distribution.

The configured network is Ethereum Sepolia (chain ID 11155111), a test network.

## 2. Applicant information

Collect only information needed to assess eligibility:

1. Applicant reference or application ID.
2. Public wallet address.
3. Requested category.
4. Description of the contribution.
5. Supporting evidence or public links.
6. Approximate contribution date.
7. Contact method for application updates.

Never request private keys, seed phrases, recovery phrases, wallet passwords, or payment.

Do not require applicants to buy or hold PXS.

## 3. Category-specific evidence

### Community rewards

Accept evidence of genuine participation, constructive support, meaningful feedback, or officially announced activities. Group membership, spam, and referral counts alone are insufficient.

### Early supporters

Accept evidence of genuine support during a qualifying period announced before applications open.

The qualifying dates remain unset until formally approved and published.

### Ecosystem contributors

Accept evidence of useful contributions such as accepted code, reproducible bug reports, testing, documentation, or educational resources.

### Partnerships and adoption

Require evidence of collaboration and confirmation by an authorized PXS project representative.

## 4. Wallet ownership verification

Wallet ownership must be checked separately from address-format validation before an applicant is marked verified. Passing the production validator's address check does not prove wallet control.

For a self-custody wallet, use an off-chain message signature with a unique, single-use application nonce.

The exact message must identify the PXS application purpose, submitted wallet address, application reference, unique nonce, and expiration. It must clearly state that it is only proof of wallet control, not a transaction, token transfer, token approval, or contract interaction.

A reviewer should:

1. Compare the signed message wallet address with the submitted recipient address.
2. Confirm the correct application reference and unique nonce.
3. Verify the signature against the exact message.
4. Mark the nonce as used.
5. Record the verification result, reviewer, and date.

Never ask applicants to disclose wallet secrets, send funds, or approve token allowances.

Contract wallets and custodial wallets may not support the same signature process. They require a separately approved verification method before applications open; an unsupported signature must not automatically be treated as an eligibility failure.

## 5. Reviewer workflow

For each application:

1. Assign an application ID.
2. Check required information.
3. Validate the wallet address and check duplicates.
4. Review evidence against the published criteria.
5. Verify wallet control using the approved method.
6. Check reviewer conflicts of interest.
7. Record the decision and factual reason.
8. Ensure the production CSV eligibility reason is at least 20 characters and is not a placeholder.
9. Propose an allocation amount for separate approval.
10. Inform the applicant of the appeal process and applicable deadline.

Recommended review statuses:

- RECEIVED
- NEEDS INFORMATION
- UNDER REVIEW
- ELIGIBLE — AMOUNT NOT APPROVED
- NOT ELIGIBLE
- APPEAL REQUESTED
- FINAL REVIEW COMPLETE

Eligibility does not guarantee an allocation.

## 6. Allocation and audit controls

- Use the exact category names accepted by the production validator.
- Do not exceed category budgets or the 300 PXS total cap.
- Keep the 15 PXS community reserve unallocated unless separately approved.
- Do not promise individual allocations before approval.
- Maintain a restricted audit record linking approved CSV rows to application IDs, evidence references, verification results, reviewers, and approval dates.
- Keep private applicant information out of public Git commits.
- Have a second authorized reviewer check the final recipient list and category totals before Merkle generation.

The validator requires verified=yes, a valid wallet address, no duplicate wallet, a positive amount, a recognized category, a non-placeholder eligibility reason of at least 20 characters, and amounts within configured category and total limits. These automated checks do not replace evidence review or wallet ownership verification.

The production CSV must retain these exact fields:

wallet_address,category,amount_pxs,eligibility_reason,verified

Keep application IDs and evidence references in a separate access-controlled register.

## 7. Privacy, security, and appeals

Before applications open, publish:

- What information is collected and why.
- Who can access applications and evidence.
- How long records are retained.
- How applicants can request corrections or deletion.
- The official contact channel for questions and appeals.
- The appeal submission deadline.

Collect only necessary information. Do not publish private applicant details without permission.

## 8. Conditions before applications may open

The project must:

- Approve and publish the eligibility criteria and allocation plan.
- Set and publish early-supporter qualifying dates.
- Approve application opening and closing dates.
- Establish the official application channel and reviewers.
- Publish the privacy notice and appeal process.
- Approve wallet ownership verification methods.
- Clarify that eligibility does not guarantee an allocation.

## 9. Outstanding decisions before opening

The following decisions remain pending and must be formally recorded before applications open:

1. Approve the final eligibility criteria and allocation plan.
2. Set and publish the early-supporter qualifying period.
3. Approve self-custody wallet signature verification, including nonce expiration and replay prevention.
4. Approve an alternative verification procedure for contract and custodial wallets.
5. Assign authorized application reviewers and define conflict-of-interest handling.
6. Approve the privacy notice, evidence access restrictions, retention period, and deletion procedure.
7. Establish the official application and appeal channels, including appeal deadlines.
8. Approve and publish application opening and closing dates.
9. Confirm the review, decision-recording, and independent final allocation-check procedures.

No item above is approved merely by being listed here. Record each decision, decision-maker, date, evidence, and conditions in the governance approval record.

## 10. Current status

DRAFT — NOT OPEN FOR APPLICATIONS.

No applicants or recipients are created by this document. No production allocation, approval signature, distributor deployment, or token funding is authorized.
