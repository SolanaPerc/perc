# The transaction reader

`/reader` on the site shows in plain lines what a Solana transaction does, before or after it is signed. Somebody pastes the
bytes, a signature or an explorer link.

The reading is not done by this repository. It is done by Lean 4 code with proofs, in a repository of its own:
[SolanaPerc/tx-reader-lean](https://github.com/SolanaPerc/tx-reader-lean). The page loads that code compiled to WebAssembly and
runs it in the visitor's browser. The build it asks for comes from commit
[`8fc091f`](https://github.com/SolanaPerc/tx-reader-lean/tree/8fc091f3235a284750c6642acd5cbca65769ef24), folder `web/dist`:

```text
743b254d2456eaf3e40f73dcebfaca344fbf260eeb129cb6fa670e47589af3eb  reader.mjs
8eff205b8c4adca9e527c146f4b8d5901c6071bafedb17e14fa5a85f89162400  reader.wasm
```

If it does not load, the page says so. There is no second reader to fall back on.

## What is in this repository

| File | What it does |
| --- | --- |
| [`src/lib/perc-reader.ts`](../src/lib/perc-reader.ts) | Tells a signature, a link and an address from bytes; takes the first signature out of fetched bytes; accepts the reader's answer only in the agreed form; cuts finished lines into words and addresses for the eye |
| [`src/lib/perc-reader-load.ts`](../src/lib/perc-reader-load.ts) | Loads the WebAssembly reader. A reader that stopped is thrown away and loaded again |
| [`src/lib/perc-reader-net.ts`](../src/lib/perc-reader-net.ts) | Looks up a signature, and checks the bytes that come back |
| [`src/lib/perc-reader-examples.ts`](../src/lib/perc-reader-examples.ts) | Three mainnet transactions, one of each version, from the reader's own tests |

- **What is pasted as bytes stays in the browser.** Only a signature is sent, to the site's own relay, to fetch the transaction.
- **A wallet's exported secret key looks like a signature.** `percIsSecretKey` tells the two apart in the browser; the page asks it
  before it looks anything up.
- **Fetched bytes are not believed.** They are shown only if they carry the signature that was asked for and that signature is
  valid (ed25519) for those bytes. So neither the relay nor the chain service behind it can show another transaction under it.
- **The page calls a transaction understood only if the reader says so twice,** in its flag and in its first line, and no line
  says otherwise.

## Check it

```sh
bun install --frozen-lockfile
bunx vitest run src/test/perc-reader.test.ts
```

The fixture is taken from the reader's own test transactions. The test also compares the build named above with the one the
loader asks for.

## What is proved and what is not

The theorems are about the Lean code: what is read is exactly what gets signed, and every instruction has its line. Their exact
statements, and what they leave out, are in the
[reader's README](https://github.com/SolanaPerc/tx-reader-lean#what-is-proved).

Not proved: the compilation to WebAssembly, the browser, this page and the TypeScript above. Those are tested. The reader says
what a transaction asks for; it does not say whether that is a good idea. Nobody outside PERC has audited it.
