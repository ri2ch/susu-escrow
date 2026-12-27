#![no_std]

mod errors;
mod events;
mod types;

pub use errors::Error;
pub use events::{
    CancelledEvent, CreatedEvent, FundedEvent, RefundedEvent, ReleasedEvent, SubmittedEvent,
};
pub use types::{DataKey, Invoice, Milestone, MilestoneStatus, Status};

use soroban_sdk::{contract, contractimpl, token::TokenClient, Address, Env, Vec};

const MAX_MILESTONES: u32 = 10;
// Extend TTL by ~30 days (at ~5s ledger close) whenever remaining TTL is below ~7 days.
const LEDGER_THRESHOLD: u32 = 120_960;
const LEDGER_BUMP: u32 = 518_400;

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(LEDGER_THRESHOLD, LEDGER_BUMP);
}

fn bump_persistent(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, LEDGER_THRESHOLD, LEDGER_BUMP);
}

fn read_invoice(env: &Env, id: u64) -> Result<Invoice, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Invoice(id))
        .ok_or(Error::InvoiceNotFound)
}

fn write_invoice(env: &Env, invoice: &Invoice) {
    let key = DataKey::Invoice(invoice.id);
    env.storage().persistent().set(&key, invoice);
    bump_persistent(env, &key);
}

fn append_user_invoice(env: &Env, user: &Address, invoice_id: u64) {
    let key = DataKey::UserInvoices(user.clone());
    let mut ids: Vec<u64> = env
        .storage()
        .persistent()
        .get(&key)
        .unwrap_or_else(|| Vec::new(env));
    ids.push_back(invoice_id);
    env.storage().persistent().set(&key, &ids);
    bump_persistent(env, &key);
}

fn get_token_obligations(env: &Env, token: &Address) -> i128 {
    env.storage()
        .instance()
        .get(&DataKey::Obligations(token.clone()))
        .unwrap_or(0)
}

fn add_obligations(env: &Env, token: &Address, delta: i128) {
    let token_key = DataKey::Obligations(token.clone());
    let cur_token: i128 = env.storage().instance().get(&token_key).unwrap_or(0);
    env.storage()
        .instance()
        .set(&token_key, &(cur_token + delta));

    let cur_total: i128 = env
        .storage()
        .instance()
        .get(&DataKey::TotalObligations)
        .unwrap_or(0);
    env.storage()
        .instance()
        .set(&DataKey::TotalObligations, &(cur_total + delta));
    bump_instance(env);
}

fn sub_obligations(env: &Env, token: &Address, delta: i128) {
    let token_key = DataKey::Obligations(token.clone());
    let cur_token: i128 = env.storage().instance().get(&token_key).unwrap_or(0);
    env.storage()
        .instance()
        .set(&token_key, &(cur_token - delta));

    let cur_total: i128 = env
        .storage()
        .instance()
        .get(&DataKey::TotalObligations)
        .unwrap_or(0);
    env.storage()
        .instance()
        .set(&DataKey::TotalObligations, &(cur_total - delta));
    bump_instance(env);
}

#[contract]
pub struct SusuEscrow;

#[contractimpl]
impl SusuEscrow {
    /// Creates a new milestone escrow invoice.
    /// Returns the sequential invoice ID (starting at 1), which also serves as
    /// the 64-bit muxed ID for deriving this invoice's Protocol 30 W... deposit address.
    pub fn create_invoice(
        env: Env,
        freelancer: Address,
        client: Address,
        token: Address,
        milestones: Vec<i128>,
        delivery_deadline: u64,
        review_window: u64,
    ) -> Result<u64, Error> {
        freelancer.require_auth();

        if freelancer == client {
            return Err(Error::SameParty);
        }

        let count = milestones.len();
        if count == 0 || count > MAX_MILESTONES {
            return Err(Error::InvalidMilestones);
        }

        let now = env.ledger().timestamp();
        if delivery_deadline <= now {
            return Err(Error::InvalidDeadline);
        }

        if review_window == 0 {
            return Err(Error::InvalidReviewWindow);
        }

        let mut total: i128 = 0;
        let mut built_milestones: Vec<Milestone> = Vec::new(&env);
        for amount in milestones.iter() {
            if amount <= 0 {
                return Err(Error::InvalidMilestones);
            }
            total = total.checked_add(amount).ok_or(Error::InvalidMilestones)?;
            built_milestones.push_back(Milestone {
                amount,
                status: MilestoneStatus::Pending,
                submitted_at: 0,
            });
        }

        let next_id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextId)
            .unwrap_or(0u64)
            + 1;
        env.storage().instance().set(&DataKey::NextId, &next_id);
        bump_instance(&env);

        let invoice = Invoice {
            id: next_id,
            freelancer: freelancer.clone(),
            client: client.clone(),
            token,
            milestones: built_milestones,
            total,
            released: 0,
            status: Status::Created,
            delivery_deadline,
            review_window,
            created_at: now,
        };

        write_invoice(&env, &invoice);
        append_user_invoice(&env, &freelancer, next_id);
        append_user_invoice(&env, &client, next_id);

        CreatedEvent {
            id: next_id,
            freelancer,
            client,
            total,
        }
        .publish(&env);

        Ok(next_id)
    }

    /// Direct funding path: pulls total invoice funds from client into the contract.
    pub fn fund(env: Env, id: u64) -> Result<(), Error> {
        let mut invoice = read_invoice(&env, id)?;
        if invoice.status != Status::Created {
            return Err(Error::InvalidStatus);
        }
        invoice.client.require_auth();

        let total = invoice.total;
        let client = invoice.client.clone();
        let token = invoice.token.clone();

        // Checks-effects-interactions: update storage before external token transfer.
        invoice.status = Status::Funded;
        write_invoice(&env, &invoice);
        add_obligations(&env, &token, total);

        let token_client = TokenClient::new(&env, &token);
        let contract_addr = env.current_contract_address();
        token_client.transfer(&client, &contract_addr, &total);

        FundedEvent {
            id,
            amount: total,
            muxed: false,
        }
        .publish(&env);

        Ok(())
    }

    /// Muxed deposit confirmation path: after the client sends funds via SAC transfer
    /// to this invoice's Protocol 30 W... muxed contract address, verifies that the
    /// contract's token balance covers existing obligations plus this invoice's total,
    /// then locks the obligation and marks the invoice Funded.
    pub fn mark_funded(env: Env, id: u64) -> Result<(), Error> {
        let mut invoice = read_invoice(&env, id)?;
        if invoice.status != Status::Created {
            return Err(Error::InvalidStatus);
        }
        invoice.client.require_auth();

        let token_client = TokenClient::new(&env, &invoice.token);
        let contract_balance = token_client.balance(&env.current_contract_address());
        let current_obligations = get_token_obligations(&env, &invoice.token);
        let required = current_obligations
            .checked_add(invoice.total)
            .ok_or(Error::InsufficientContractBalance)?;

        if contract_balance < required {
            return Err(Error::InsufficientContractBalance);
        }

        let total = invoice.total;
        let token = invoice.token.clone();

        invoice.status = Status::Funded;
        write_invoice(&env, &invoice);
        add_obligations(&env, &token, total);

        FundedEvent {
            id,
            amount: total,
            muxed: true,
        }
        .publish(&env);

        Ok(())
    }

    /// Freelancer marks the next sequential Pending milestone as Submitted.
    pub fn submit_milestone(env: Env, id: u64, index: u32) -> Result<(), Error> {
        let mut invoice = read_invoice(&env, id)?;
        if invoice.status != Status::Funded {
            return Err(Error::InvalidStatus);
        }
        invoice.freelancer.require_auth();

        if index >= invoice.milestones.len() {
            return Err(Error::InvalidMilestoneIndex);
        }

        // Enforce sequential delivery: all earlier milestones must be Released.
        for i in 0..index {
            let prev = invoice.milestones.get(i).ok_or(Error::InvalidMilestoneIndex)?;
            if prev.status != MilestoneStatus::Released {
                return Err(Error::MilestoneNotNext);
            }
        }

        let mut milestone = invoice
            .milestones
            .get(index)
            .ok_or(Error::InvalidMilestoneIndex)?;
        if milestone.status != MilestoneStatus::Pending {
            return Err(Error::InvalidMilestoneStatus);
        }

        milestone.status = MilestoneStatus::Submitted;
        milestone.submitted_at = env.ledger().timestamp();
        invoice.milestones.set(index, milestone);
        write_invoice(&env, &invoice);
        bump_instance(&env);

        SubmittedEvent { id, index }.publish(&env);
        Ok(())
    }

    /// Client approves a Submitted milestone, releasing its payout to the freelancer.
    pub fn approve_milestone(env: Env, id: u64, index: u32) -> Result<(), Error> {
        let mut invoice = read_invoice(&env, id)?;
        if invoice.status != Status::Funded {
            return Err(Error::InvalidStatus);
        }
        invoice.client.require_auth();

        let mut milestone = invoice
            .milestones
            .get(index)
            .ok_or(Error::InvalidMilestoneIndex)?;
        if milestone.status != MilestoneStatus::Submitted {
            return Err(Error::InvalidMilestoneStatus);
        }

        let amount = milestone.amount;
        let freelancer = invoice.freelancer.clone();
        let token = invoice.token.clone();

        // Checks-effects-interactions: update storage before token transfer.
        milestone.status = MilestoneStatus::Released;
        invoice.milestones.set(index, milestone);
        invoice.released += amount;
        if invoice.released == invoice.total {
            invoice.status = Status::Completed;
        }
        write_invoice(&env, &invoice);
        sub_obligations(&env, &token, amount);

        let token_client = TokenClient::new(&env, &token);
        token_client.transfer(&env.current_contract_address(), &freelancer, &amount);

        ReleasedEvent {
            id,
            index,
            amount,
            auto: false,
        }
        .publish(&env);

        Ok(())
    }

    /// Freelancer auto-claims a Submitted milestone once the review window has elapsed.
    pub fn claim_after_review(env: Env, id: u64, index: u32) -> Result<(), Error> {
        let mut invoice = read_invoice(&env, id)?;
        if invoice.status != Status::Funded {
            return Err(Error::InvalidStatus);
        }
        invoice.freelancer.require_auth();

        let mut milestone = invoice
            .milestones
            .get(index)
            .ok_or(Error::InvalidMilestoneIndex)?;
        if milestone.status != MilestoneStatus::Submitted {
            return Err(Error::InvalidMilestoneStatus);
        }

        let now = env.ledger().timestamp();
        let unlock_at = milestone.submitted_at.saturating_add(invoice.review_window);
        if now < unlock_at {
            return Err(Error::ReviewWindowNotElapsed);
        }

        let amount = milestone.amount;
        let freelancer = invoice.freelancer.clone();
        let token = invoice.token.clone();

        // Checks-effects-interactions: update storage before token transfer.
        milestone.status = MilestoneStatus::Released;
        invoice.milestones.set(index, milestone);
        invoice.released += amount;
        if invoice.released == invoice.total {
            invoice.status = Status::Completed;
        }
        write_invoice(&env, &invoice);
        sub_obligations(&env, &token, amount);

        let token_client = TokenClient::new(&env, &token);
        token_client.transfer(&env.current_contract_address(), &freelancer, &amount);

        ReleasedEvent {
            id,
            index,
            amount,
            auto: true,
        }
        .publish(&env);

        Ok(())
    }

    /// Client refunds all unreleased funds if the delivery deadline has passed
    /// and the next unreleased milestone has NOT been submitted.
    pub fn refund_unreleased(env: Env, id: u64) -> Result<i128, Error> {
        let mut invoice = read_invoice(&env, id)?;
        if invoice.status != Status::Funded {
            return Err(Error::InvalidStatus);
        }
        invoice.client.require_auth();

        let now = env.ledger().timestamp();
        if now <= invoice.delivery_deadline {
            return Err(Error::DeadlineNotPassed);
        }

        // Find the next unreleased milestone. If it is Submitted, it is protected.
        let mut found_pending = false;
        for m in invoice.milestones.iter() {
            match m.status {
                MilestoneStatus::Released => continue,
                MilestoneStatus::Submitted => return Err(Error::SubmittedMilestoneProtected),
                MilestoneStatus::Pending => {
                    found_pending = true;
                    break;
                }
            }
        }

        let refund_amount = invoice.total - invoice.released;
        if !found_pending || refund_amount <= 0 {
            return Err(Error::NothingToRefund);
        }

        let client = invoice.client.clone();
        let token = invoice.token.clone();

        // Checks-effects-interactions: update storage before token transfer.
        invoice.status = Status::Refunded;
        write_invoice(&env, &invoice);
        sub_obligations(&env, &token, refund_amount);

        let token_client = TokenClient::new(&env, &token);
        token_client.transfer(&env.current_contract_address(), &client, &refund_amount);

        RefundedEvent {
            id,
            amount: refund_amount,
        }
        .publish(&env);

        Ok(refund_amount)
    }

    /// Freelancer cancels an unfunded (Created) invoice.
    pub fn cancel(env: Env, id: u64) -> Result<(), Error> {
        let mut invoice = read_invoice(&env, id)?;
        if invoice.status != Status::Created {
            return Err(Error::InvalidStatus);
        }
        invoice.freelancer.require_auth();

        invoice.status = Status::Cancelled;
        write_invoice(&env, &invoice);
        bump_instance(&env);

        CancelledEvent { id }.publish(&env);
        Ok(())
    }

    /// View: fetch an invoice by ID.
    pub fn get_invoice(env: Env, id: u64) -> Result<Invoice, Error> {
        read_invoice(&env, id)
    }

    /// View: total unreleased obligations across all funded invoices.
    pub fn obligations(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::TotalObligations)
            .unwrap_or(0)
    }

    /// View: unreleased obligations for a specific token SAC address.
    pub fn obligations_for(env: Env, token: Address) -> i128 {
        get_token_obligations(&env, &token)
    }

    /// View: total number of invoices created.
    pub fn get_invoice_count(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::NextId)
            .unwrap_or(0u64)
    }

    /// View: list invoice IDs where `user` is either the freelancer or the client.
    pub fn list_invoices(env: Env, user: Address) -> Vec<u64> {
        env.storage()
            .persistent()
            .get(&DataKey::UserInvoices(user))
            .unwrap_or_else(|| Vec::new(&env))
    }
}

#[cfg(test)]
mod test;
