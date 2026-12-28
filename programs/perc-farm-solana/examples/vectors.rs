//! Batch comparison with the Lean model. Each stdin row has six unsigned decimal integers.
use std::io::{self, BufRead};
fn main() {
    for line in io::stdin().lock().lines() {
        let values: Vec<u64> = line
            .expect("input")
            .split_whitespace()
            .map(|s| s.parse().expect("u64"))
            .collect();
        let [budget, stake, total, start, duration, slot] = values[..] else {
            panic!("expected budget stake total start duration slot")
        };
        let result = perc_farm_solana::reward(budget, stake, total, start, duration, slot)
            .expect("valid stake");
        println!("{result}");
    }
}
