#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{
        Address as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke,
        MuxedAddress as TestMuxedAddress,
    },
    token::{StellarAssetClient, TokenClient},
    vec, Address, Env, IntoVal, MuxedAddress,
};

struct Fixture<'a> {
    env: Env,
    contract_id: Address,
    client: SusuEscrowClient<'a>,
    token_id: Address,
    token: TokenClient<'a>,
    freelancer: Address,
    buyer: Address,
}

fn setup<'a>() -> Fixture<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_700_000_000;
    });

    let contract_id = env.register(SusuEscrow, ());
    let client = SusuEscrowClient::new(&env, &contract_id);

    let token_admin_addr = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(token_admin_addr);
    let token_id = sac.address();
    let token = TokenClient::new(&env, &token_id);
    let token_admin = StellarAssetClient::new(&env, &token_id);

    let freelancer = Address::generate(&env);
    let buyer = Address::generate(&env);
    token_admin.mint(&buyer, &10_000);

    Fixture {
        env,
        contract_id,
        client,
        token_id,
        token,
        freelancer,
        buyer,
    }
}

#[test]
fn test_1_full_happy_path_create_fund_submit_approve_completed() {
    let f = setup();
    let now = f.env.ledger().timestamp();

    let id = f.client.create_invoice(
        &f.freelancer,
        &f.buyer,
        &f.token_id,
        &vec![&f.env, 300, 700],
        &(now + 3_600),
        &300,
    );
    assert_eq!(id, 1);

    let inv = f.client.get_invoice(&id);
    assert_eq!(inv.status, Status::Created);
    assert_eq!(inv.total, 1_000);
    assert_eq!(inv.released, 0);
    assert_eq!(f.client.obligations(), 0);

    f.client.fund(&id);
    assert_eq!(f.token.balance(&f.buyer), 9_000);
    assert_eq!(f.token.balance(&f.contract_id), 1_000);
    assert_eq!(f.client.obligations(), 1_000);
    assert_eq!(f.client.get_invoice(&id).status, Status::Funded);

    // Milestone 0
    f.client.submit_milestone(&id, &0);
    assert_eq!(
        f.client.get_invoice(&id).milestones.get(0).unwrap().status,
        MilestoneStatus::Submitted
    );
    f.client.approve_milestone(&id, &0);
    assert_eq!(f.token.balance(&f.freelancer), 300);
    assert_eq!(f.token.balance(&f.contract_id), 700);
    assert_eq!(f.client.obligations(), 700);
    assert_eq!(f.client.get_invoice(&id).status, Status::Funded);

    // Milestone 1 -> Completed
    f.client.submit_milestone(&id, &1);
    f.client.approve_milestone(&id, &1);
    assert_eq!(f.token.balance(&f.freelancer), 1_000);
    assert_eq!(f.token.balance(&f.contract_id), 0);
    assert_eq!(f.client.obligations(), 0);

    let done = f.client.get_invoice(&id);
    assert_eq!(done.status, Status::Completed);
    assert_eq!(done.released, 1_000);
}

#[test]
#[should_panic(expected = "Error(Auth, InvalidAction)")]
fn test_2a_non_freelancer_cannot_submit() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let contract_id = env.register(SusuEscrow, ());
    let client = SusuEscrowClient::new(&env, &contract_id);

    let token_admin_addr = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(token_admin_addr.clone());
    let token_id = sac.address();
    let token_admin = StellarAssetClient::new(&env, &token_id);

    let freelancer = Address::generate(&env);
    let buyer = Address::generate(&env);

    env.mock_all_auths();
    token_admin.mint(&buyer, &5_000);
    let id = client.create_invoice(
        &freelancer,
        &buyer,
        &token_id,
        &vec![&env, 500],
        &1_700_003_600,
        &300,
    );
    client.fund(&id);

    // Replace mock_all_auths with only buyer authorizing submit_milestone -> must fail auth!
    env.mock_auths(&[MockAuth {
        address: &buyer,
        invoke: &MockAuthInvoke {
            contract: &contract_id,
            fn_name: "submit_milestone",
            args: (&id, &0u32).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    client.submit_milestone(&id, &0);
}

#[test]
#[should_panic(expected = "Error(Auth, InvalidAction)")]
fn test_2b_non_client_cannot_approve() {
    let env = Env::default();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let contract_id = env.register(SusuEscrow, ());
    let client = SusuEscrowClient::new(&env, &contract_id);

    let token_admin_addr = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(token_admin_addr);
    let token_id = sac.address();
    let token_admin = StellarAssetClient::new(&env, &token_id);

    let freelancer = Address::generate(&env);
    let buyer = Address::generate(&env);

    env.mock_all_auths();
    token_admin.mint(&buyer, &5_000);
    let id = client.create_invoice(
        &freelancer,
        &buyer,
        &token_id,
        &vec![&env, 500],
        &1_700_003_600,
        &300,
    );
    client.fund(&id);
    client.submit_milestone(&id, &0);

    // Only freelancer authorizes approve_milestone -> must fail auth!
    env.mock_auths(&[MockAuth {
        address: &freelancer,
        invoke: &MockAuthInvoke {
            contract: &contract_id,
            fn_name: "approve_milestone",
            args: (&id, &0u32).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    client.approve_milestone(&id, &0);
}

#[test]
fn test_3_approve_before_submit_fails() {
    let f = setup();
    let now = f.env.ledger().timestamp();

    let id = f.client.create_invoice(
        &f.freelancer,
        &f.buyer,
        &f.token_id,
        &vec![&f.env, 500],
        &(now + 3_600),
        &300,
    );
    f.client.fund(&id);

    let res = f.client.try_approve_milestone(&id, &0);
    assert_eq!(res, Err(Ok(Error::InvalidMilestoneStatus)));
}

#[test]
fn test_4_auto_claim_before_and_after_review_window() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let review_window = 600;

    let id = f.client.create_invoice(
        &f.freelancer,
        &f.buyer,
        &f.token_id,
        &vec![&f.env, 400],
        &(now + 3_600),
        &review_window,
    );
    f.client.fund(&id);
    f.client.submit_milestone(&id, &0);

    // Advance 599s -> still inside review window -> must fail
    f.env.ledger().with_mut(|li| li.timestamp = now + 599);
    assert_eq!(
        f.client.try_claim_after_review(&id, &0),
        Err(Ok(Error::ReviewWindowNotElapsed))
    );

    // Advance to exact unlock timestamp -> succeeds
    f.env
        .ledger()
        .with_mut(|li| li.timestamp = now + review_window);
    f.client.claim_after_review(&id, &0);

    assert_eq!(f.token.balance(&f.freelancer), 400);
    assert_eq!(f.client.obligations(), 0);
    assert_eq!(f.client.get_invoice(&id).status, Status::Completed);
}

#[test]
fn test_5_refund_before_deadline_fails_and_after_deadline_refunds_unreleased() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let deadline = now + 1_000;

    let id = f.client.create_invoice(
        &f.freelancer,
        &f.buyer,
        &f.token_id,
        &vec![&f.env, 250, 750],
        &deadline,
        &300,
    );
    f.client.fund(&id);

    // Complete milestone 0 (250 released, 750 unreleased)
    f.client.submit_milestone(&id, &0);
    f.client.approve_milestone(&id, &0);
    assert_eq!(f.token.balance(&f.freelancer), 250);

    // Before deadline -> fails
    assert_eq!(
        f.client.try_refund_unreleased(&id),
        Err(Ok(Error::DeadlineNotPassed))
    );

    // Exactly at deadline -> still fails (must be strictly after deadline)
    f.env.ledger().with_mut(|li| li.timestamp = deadline);
    assert_eq!(
        f.client.try_refund_unreleased(&id),
        Err(Ok(Error::DeadlineNotPassed))
    );

    // After deadline with milestone 1 Pending -> refunds total - released (750)
    f.env.ledger().with_mut(|li| li.timestamp = deadline + 1);
    let refunded = f.client.refund_unreleased(&id);
    assert_eq!(refunded, 750);
    assert_eq!(f.token.balance(&f.buyer), 9_750);
    assert_eq!(f.token.balance(&f.contract_id), 0);
    assert_eq!(f.client.obligations(), 0);
    assert_eq!(f.client.get_invoice(&id).status, Status::Refunded);

    // Double refund must fail
    assert_eq!(
        f.client.try_refund_unreleased(&id),
        Err(Ok(Error::InvalidStatus))
    );
}

#[test]
fn test_5b_submitted_milestone_is_protected_from_refund() {
    let f = setup();
    let now = f.env.ledger().timestamp();
    let deadline = now + 1_000;

    let id = f.client.create_invoice(
        &f.freelancer,
        &f.buyer,
        &f.token_id,
        &vec![&f.env, 500],
        &deadline,
        &300,
    );
    f.client.fund(&id);
    f.client.submit_milestone(&id, &0);

    // Even after delivery deadline, a Submitted milestone cannot be refunded
    f.env.ledger().with_mut(|li| li.timestamp = deadline + 10);
    assert_eq!(
        f.client.try_refund_unreleased(&id),
        Err(Ok(Error::SubmittedMilestoneProtected))
    );
}

#[test]
fn test_6_invalid_milestones_and_params_rejected() {
    let f = setup();
    let now = f.env.ledger().timestamp();

    // Empty milestones
    assert_eq!(
        f.client.try_create_invoice(
            &f.freelancer,
            &f.buyer,
            &f.token_id,
            &vec![&f.env],
            &(now + 100),
            &60,
        ),
        Err(Ok(Error::InvalidMilestones))
    );

    // Zero amount milestone
    assert_eq!(
        f.client.try_create_invoice(
            &f.freelancer,
            &f.buyer,
            &f.token_id,
            &vec![&f.env, 100, 0],
            &(now + 100),
            &60,
        ),
        Err(Ok(Error::InvalidMilestones))
    );

    // Negative amount milestone
    assert_eq!(
        f.client.try_create_invoice(
            &f.freelancer,
            &f.buyer,
            &f.token_id,
            &vec![&f.env, -50],
            &(now + 100),
            &60,
        ),
        Err(Ok(Error::InvalidMilestones))
    );

    // More than 10 milestones (11)
    assert_eq!(
        f.client.try_create_invoice(
            &f.freelancer,
            &f.buyer,
            &f.token_id,
            &vec![&f.env, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
            &(now + 100),
            &60,
        ),
        Err(Ok(Error::InvalidMilestones))
    );

    // Same freelancer and client
    assert_eq!(
        f.client.try_create_invoice(
            &f.freelancer,
            &f.freelancer,
            &f.token_id,
            &vec![&f.env, 100],
            &(now + 100),
            &60,
        ),
        Err(Ok(Error::SameParty))
    );

    // Past deadline
    assert_eq!(
        f.client.try_create_invoice(
            &f.freelancer,
            &f.buyer,
            &f.token_id,
            &vec![&f.env, 100],
            &now,
            &60,
        ),
        Err(Ok(Error::InvalidDeadline))
    );

    // Zero review window
    assert_eq!(
        f.client.try_create_invoice(
            &f.freelancer,
            &f.buyer,
            &f.token_id,
            &vec![&f.env, 100],
            &(now + 100),
            &0,
        ),
        Err(Ok(Error::InvalidReviewWindow))
    );
}

#[test]
fn test_7_double_release_same_milestone_fails() {
    let f = setup();
    let now = f.env.ledger().timestamp();

    let id = f.client.create_invoice(
        &f.freelancer,
        &f.buyer,
        &f.token_id,
        &vec![&f.env, 300, 300],
        &(now + 3_600),
        &100,
    );
    f.client.fund(&id);
    f.client.submit_milestone(&id, &0);
    f.client.approve_milestone(&id, &0);

    // Cannot approve milestone 0 again
    assert_eq!(
        f.client.try_approve_milestone(&id, &0),
        Err(Ok(Error::InvalidMilestoneStatus))
    );

    // Cannot auto-claim milestone 0 again even after review window
    f.env.ledger().with_mut(|li| li.timestamp = now + 200);
    assert_eq!(
        f.client.try_claim_after_review(&id, &0),
        Err(Ok(Error::InvalidMilestoneStatus))
    );
}

#[test]
fn test_8_mark_funded_fails_when_balance_short() {
    let f = setup();
    let now = f.env.ledger().timestamp();

    let id = f.client.create_invoice(
        &f.freelancer,
        &f.buyer,
        &f.token_id,
        &vec![&f.env, 1_000],
        &(now + 3_600),
        &300,
    );

    // No tokens transferred yet -> fails
    assert_eq!(
        f.client.try_mark_funded(&id),
        Err(Ok(Error::InsufficientContractBalance))
    );

    // Partial transfer (999 < 1000) -> still fails
    f.token.transfer(&f.buyer, &f.contract_id, &999);
    assert_eq!(
        f.client.try_mark_funded(&id),
        Err(Ok(Error::InsufficientContractBalance))
    );

    // Top up remaining 1 -> succeeds
    f.token.transfer(&f.buyer, &f.contract_id, &1);
    f.client.mark_funded(&id);
    assert_eq!(f.client.get_invoice(&id).status, Status::Funded);
    assert_eq!(f.client.obligations(), 1_000);
}

#[test]
fn test_9_muxed_sac_transfer_credits_contract_and_emits_to_muxed_id() {
    let f = setup();
    let now = f.env.ledger().timestamp();

    let id = f.client.create_invoice(
        &f.freelancer,
        &f.buyer,
        &f.token_id,
        &vec![&f.env, 1_200],
        &(now + 3_600),
        &300,
    );
    assert_eq!(id, 1);

    // Derive Protocol 30 W... muxed contract address for (contract_id, invoice_id)
    let muxed_deposit: MuxedAddress = <MuxedAddress as TestMuxedAddress>::new(f.contract_id.clone(), id);
    assert_eq!(muxed_deposit.address(), f.contract_id);
    assert_eq!(muxed_deposit.id(), Some(id));

    // Plain SAC transfer to the muxed contract address
    f.token.transfer(&f.buyer, &muxed_deposit, &1_200);

    // Capture events immediately after transfer (before calling balance())
    use soroban_sdk::xdr::{ContractEventBody, ScVal};
    let events = f.env.events().all();
    assert_eq!(f.token.balance(&f.contract_id), 1_200);
    let mut matched_muxed_event = false;
    for ev in events.events() {
        let ContractEventBody::V0(v0) = &ev.body;
        let is_transfer = v0.topics.first().map_or(false, |t| {
            matches!(t, ScVal::Symbol(s) if s.to_utf8_string_lossy() == "transfer")
        });
        if is_transfer {
            if let ScVal::Map(Some(map)) = &v0.data {
                for entry in map.iter() {
                    if matches!(&entry.key, ScVal::Symbol(s) if s.to_utf8_string_lossy() == "to_muxed_id") {
                        if entry.val == ScVal::U64(id) {
                            matched_muxed_event = true;
                        }
                    }
                }
            }
        }
    }
    assert!(
        matched_muxed_event,
        "Expected SAC transfer event to carry to_muxed_id == invoice id"
    );

    // Confirm invoice funded via mark_funded
    f.client.mark_funded(&id);
    assert_eq!(f.client.get_invoice(&id).status, Status::Funded);
    assert_eq!(f.client.obligations(), 1_200);
}

#[test]
fn test_10_sequential_milestone_order_and_cancel_and_listing() {
    let f = setup();
    let now = f.env.ledger().timestamp();

    let id1 = f.client.create_invoice(
        &f.freelancer,
        &f.buyer,
        &f.token_id,
        &vec![&f.env, 200, 300],
        &(now + 3_600),
        &300,
    );
    let id2 = f.client.create_invoice(
        &f.freelancer,
        &f.buyer,
        &f.token_id,
        &vec![&f.env, 500],
        &(now + 3_600),
        &300,
    );

    // Check list_invoices and count
    assert_eq!(f.client.get_invoice_count(), 2);
    assert_eq!(f.client.list_invoices(&f.freelancer), vec![&f.env, id1, id2]);
    assert_eq!(f.client.list_invoices(&f.buyer), vec![&f.env, id1, id2]);

    // Cancel id2 while Created
    f.client.cancel(&id2);
    assert_eq!(f.client.get_invoice(&id2).status, Status::Cancelled);
    assert_eq!(f.client.try_fund(&id2), Err(Ok(Error::InvalidStatus)));

    // Fund id1; cannot submit milestone 1 before milestone 0 is Released
    f.client.fund(&id1);
    assert_eq!(
        f.client.try_submit_milestone(&id1, &1),
        Err(Ok(Error::MilestoneNotNext))
    );
    // Cannot cancel once Funded
    assert_eq!(f.client.try_cancel(&id1), Err(Ok(Error::InvalidStatus)));
}
