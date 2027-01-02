# Limit orders beside a pool

Tests of a limit order book on the Percolator engine. They run the engine's own `LimitBook` program, compiled from
[percolator-lean](https://github.com/aeyakovenko/percolator-lean) at commit
[`180dce3e`](https://github.com/aeyakovenko/percolator-lean/commit/180dce3ece8ade85313d5607bf4f3f2172688afe), together
with its Core and its pool program, in [LiteSVM](https://github.com/LiteSVM/litesvm), a Solana machine in memory. Nothing
is sent to Solana and no key is needed.

A book holds up to eight orders and belongs to one trader. It is the same kind of thing as a pool: a program that answers
for a trading account. So one trade, signed by the taker alone, can go to a book or to the pool, and one transaction can
go to several of them.

## What is shown

| Test | What happens |
| --- | --- |
| `limit_orders_are_filled_in_part_and_in_full` | Ann offers to buy at 99.50 and to sell at 100.50. Bob buys 4 of her 10, then asks for 100 and gets the 6 that are left, then sells all of it into her buy order. Each trade is at Ann's price, the money of both is checked to the last millionth of a dollar, and only opening costs the market's fee. A limit of Bob's below her price is refused |
| `only_its_owner_cancels_an_order` | Ann cancels her order, and then nobody can fill it. Bob can neither cancel it nor write another over it |
| `a_stop_and_a_take_profit_end_each_other` | Ann is long and leaves two linked orders: sell at 95, sell at 105. Before the price is there nobody can fill them. At 95 the stop is filled and at 105 the take-profit, each in a run of its own, and the other order is gone with it |
| `two_books_and_the_pool_in_one_transaction` | Bob buys from Ann's book, from Eve's book and the rest from the pool, in one transaction. If the last part is refused, he gets none of it and both books are as before |
| `a_robot_fills_a_stop_and_closes_into_the_pool` | Ann's stop is due. A robot buys from it and sells to the pool in one transaction: Ann is out, the robot holds nothing, and it keeps the difference between the two prices |
| `a_larger_second_market_beside_the_first` | An order of 200,000 dollars is refused in a market with room for 100,000, and goes through in a second market on the same programs with a hundred times the room |

After every accepted transaction the tests count the money: the vault holds exactly what the trading accounts and the
markets say, and there are as many longs as shorts. After every refused one they compare the accounts that it named with
what they were before.

## What is not shown

- **These are tests, not a mathematical proof.** They run a few stories and not every case. The engine's repository has Lean
  proofs about its book; they are its author's work and are not repeated or checked here.
- **PERC's site has no order book yet.** This is the groundwork for one.
- The market's terms are made up, round numbers: 10% and 6% margin, a fee of 0.1%, a first price of 100 dollars. They are not
  those of any PERC market.
- The test sets the prices itself, and it writes the price record that the pool reads. No price program runs here.
- The book can do more than is tried here: orders that expire, follow the price or are split over time have no test in this
  folder.

## How to run it

Needs git, [elan](https://github.com/leanprover/elan) for Lean and [Rust](https://rustup.rs).

```sh
cd programs/limit-book-tests
./build.sh
cargo test --release --locked -- --nocapture --test-threads=1
```

`build.sh` fetches the engine at that commit, compiles the three programs and compares them with [`SHA256SUMS`](SHA256SUMS)
and with the engine's own `programs.json`. Most of the time goes into Lean: 38 minutes on a busy desktop with three threads
(`LEAN_NUM_THREADS=3`) and 4 GB of memory, and about 3 GB of disk space. The tests then take less than a second, and they refuse
a program with another fingerprint.

| Program | Bytes | SHA-256 |
| --- | ---: | --- |
| `limit_book.so` | 24,968 | `169928e1bc6330b2166f104421a9f380ce6639c2aa04064fa17ad5f546be8431` |
| `percolator.so` (Core) | 260,296 | `162f869f5a92e4390f02430f44f82d62a53ebd0dd1cb68b3efef909b45636591` |
| `propamm.so` (the pool) | 19,584 | `14b7c4ad7c496d0c9cfcadc3e1867f7834c814d29ee15f79153c246630a3ffe3` |

A trade with one book is a transaction of 516 bytes and uses less than 10,000 compute units. With two books and the pool in
one transaction it is 775 bytes and about 28,500. Solana takes up to 1,232 bytes and 1,400,000 units.

## Credit and license

The engine, its book and its pool are the work of Anatoly Yakovenko and the contributors of percolator-lean, under
Apache-2.0. `build.sh` fetches them, with their license, from their own repository. The setup of LiteSVM in `machine()`, with
its list of Solana features, is taken from the engine's own test runner (`svm-runner/src/lib.rs`). PERC wrote the tests and is
independent of the engine's author, who has not reviewed or endorsed them. They are under this repository's
[Apache-2.0 license](../../LICENSE).
