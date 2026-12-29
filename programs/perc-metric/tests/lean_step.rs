//! Differential test: `step` as the Rust source computes it, against the Lean definition.
//!
//! Reads the `step` lines of `programs/perc-oracle/vectors/oracle.txt` (printed by the Lean model) and requires
//! this crate's `step` to return the same number, or to panic exactly where the model says the subtraction
//! underflows. This is the source built for the host with overflow checks on, not the deployed bytes; the runner's
//! `lean_model` test covers those.
use perc_metric::step;

#[test]
fn step_agrees_with_the_lean_model() {
    let path = std::env::var("PERC_ORACLE_VECTORS").unwrap_or_else(|_| "../perc-oracle/vectors/oracle.txt".into());
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path} missing ({e})"));
    std::panic::set_hook(Box::new(|_| {}));
    let (mut lines, mut panics) = (0u32, 0u32);
    for (n, line) in text.lines().enumerate() {
        let f: Vec<&str> = line.split(' ').collect();
        if f[0] != "step" {
            continue;
        }
        lines += 1;
        let num = |i: usize| f[i].parse::<u64>().unwrap_or_else(|_| panic!("line {}: {line}", n + 1));
        let (last, target, max_move) = (num(1), num(2), num(3));
        let got = std::panic::catch_unwind(|| step(last, target, max_move));
        match (got, f[4]) {
            (Err(_), "panic") => panics += 1,
            (Ok(v), want) if want != "panic" => assert_eq!(v.to_string(), want, "line {}: {line}", n + 1),
            (got, want) => panic!("line {}: {line}: Rust gave {got:?}, the model {want}", n + 1),
        }
    }
    let _ = std::panic::take_hook();
    assert!(lines > 10_000 && panics > 100, "too few lines ran: {lines}, {panics} panics");
    println!("step: {lines} lines, {panics} of them panics; all agree with the Lean model");
}
