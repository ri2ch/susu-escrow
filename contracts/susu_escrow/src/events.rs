use soroban_sdk::{contractevent, Address};

#[contractevent(topics = ["created"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CreatedEvent {
    #[topic]
    pub id: u64,
    pub freelancer: Address,
    pub client: Address,
    pub total: i128,
}

#[contractevent(topics = ["funded"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FundedEvent {
    #[topic]
    pub id: u64,
    pub amount: i128,
    pub muxed: bool,
}

#[contractevent(topics = ["submitted"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SubmittedEvent {
    #[topic]
    pub id: u64,
    pub index: u32,
}

#[contractevent(topics = ["released"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReleasedEvent {
    #[topic]
    pub id: u64,
    pub index: u32,
    pub amount: i128,
    pub auto: bool,
}

#[contractevent(topics = ["refunded"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RefundedEvent {
    #[topic]
    pub id: u64,
    pub amount: i128,
}

#[contractevent(topics = ["cancelled"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CancelledEvent {
    #[topic]
    pub id: u64,
}
