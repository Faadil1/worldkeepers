//! Localnet-only CPI feasibility probe (NOT a production design).
//! data = [bump, inner instruction bytes...]
//! accounts = [target_program, inner accounts...]; any inner account equal to the
//! PDA ["wk-mark-authority"] is passed as a signer through invoke_signed.
//! A real Worldkeepers program must decide WHAT to push (committed world-state rule) before
//! signing; this probe only answers whether Percolator accepts a PDA signer via CPI.
use solana_program::{
    account_info::AccountInfo, entrypoint, entrypoint::ProgramResult, instruction::{AccountMeta, Instruction},
    program::invoke_signed, program_error::ProgramError, pubkey::Pubkey,
};

pub const SEED: &[u8] = b"wk-mark-authority";

entrypoint!(process);

fn process(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let (&bump, inner) = data.split_first().ok_or(ProgramError::InvalidInstructionData)?;
    let pda = Pubkey::create_program_address(&[SEED, &[bump]], program_id)?;
    let (target, rest) = accounts.split_first().ok_or(ProgramError::NotEnoughAccountKeys)?;
    let metas: Vec<AccountMeta> = rest
        .iter()
        .map(|a| AccountMeta { pubkey: *a.key, is_signer: a.is_signer || *a.key == pda, is_writable: a.is_writable })
        .collect();
    let ix = Instruction { program_id: *target.key, accounts: metas, data: inner.to_vec() };
    invoke_signed(&ix, accounts, &[&[SEED, &[bump]]])
}
