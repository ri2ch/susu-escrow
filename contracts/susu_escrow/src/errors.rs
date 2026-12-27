use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidMilestones = 1,
    InvalidDeadline = 2,
    InvalidReviewWindow = 3,
    SameParty = 4,
    InvoiceNotFound = 5,
    InvalidStatus = 6,
    InvalidMilestoneIndex = 7,
    MilestoneNotNext = 8,
    InvalidMilestoneStatus = 9,
    ReviewWindowNotElapsed = 10,
    DeadlineNotPassed = 11,
    SubmittedMilestoneProtected = 12,
    InsufficientContractBalance = 13,
    NothingToRefund = 14,
}
