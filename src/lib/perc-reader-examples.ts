/**
 * Transactions anybody can look up on Solana, one of each version, from the reader's own tests (`tests/transactions.json` in
 * SolanaPerc/tx-reader-lean). None of them has to do with PERC.
 */
export const PERC_READER_EXAMPLES = [
  { name: "Tokens sent", note: "Understood", version: "legacy", signature: "4ecMLzXKqJw7bcCEfZjEQJwPdWQCMtm6Akt8RskJYm3pZqDdhVLjZMFxPvXzt3L4uz4eFksxTRSYNciqD6NohoJv",
    base64: "ArZ75zjqGiCbRA46ymhKe1ggr9aqjrt87wfmkTdVYEpanwI2otSmmqOEO6guzRMWXaGcbG5DBFq2qv6NQZ23sQf1OP7LfbVE+dLgdOQIA9m/PEyj8BXQE4Uk8loCvnuEhqITnclkoF8MDa/moUs/q4AFBYuE3X8HBGKjH8kkXEQEAgAECN/24GakgjCadUwy7P9XRe/EOx5YwtQOJVFapE2BnVh2lxfyZquM75iS427AyQu8v4TR1k0J3lYnwAdiwqk/RCAOfiiOlX1eoxKf49ih04ZirWGlDfw6CMLvU8VDcSMKk2IILrZfWxMXKxeYWntYbKA4unM9+MukKTaQjQoxd3MUAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADBkZv5SEXMv/srbpyw5vnvIzlu8X3EmssQ5s6QAAAAAbd9uHudY/eGEJdvORszdq2GvxNg7kNJ/69+SjYoYv8pdthqvFWnacSNMwAHBIwEumDEWeE757ZWOtSXxn6iJagZtpKXzQz7ypMhm1xSuwt7vDFgvHKvs+HrhFnnox0TQMFAAUCo4kAAAQCAAEMAgAAAIDw+gIAAAAABgQDBwIBCgxG7QAAAAAAAAY=" },
  { name: "SOL sent", note: "Understood", version: "version 1", signature: "26x2fPFYGDpQd5azs5xqxdhsQp84vg6rQSuz1Edqwer7TF2mJ5LJfDfZvEKXGmSCAyDUsq75yAkY7NEhFmLb4tVK",
    base64: "gQEAAgwAAACasOsVyKebJn/1YB11M9YPmdaQhDLRO9S1wF8XBuGz1wEElIsPCfUvu8gd4bsKIwcC5No+1Sm3+JKWFeU9WY/OCoixTg3lXp+6hjluv9VIz/jJIBHqx7dbqpstnGqG9aFxQQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAYljYvy2ogv+WINbi0KbmT0LVX8cz14hv9hQXJrp/LoWWAAAAACAAAAICDAAAAQIAAAAwdQAAAAAAADcloT9xIlOmFyAX5kUPDv5Wkq2aEMy/sR4nExOi59H+E5eiwfoS52r3t5AOp+31y+8N9etXK9fz1SWjZS13Pg4=" },
  { name: "Tokens sent, with an unknown part", note: "Warning", version: "version 0", signature: "3Nm3QcEwJrRqtMGadvrciYDDFbex2kLPCbqHKRhaRqUg4kZRk9RkWUtQ8WcHvmywEsVoPaGwQo8sVjZq8RsTMKJj",
    base64: "AnbMZWhfJ5HGyhJO/Iit+x4KuPsDA2b6oOgzblZP66z5nSLJ4OXZdsX64uO7ETo4JWtCX1lDGMnb2YfYwHK/AAzKi5PSJ0K0f62vfeJ74otBxgpijqiuiIZxvBL0kQlg2PQEUyVzxN08MdJPQ/iz4jMZpMH7ZRd08mDgRtzc8kIGgAIBAwcLV3ng8W3523foSqGXSDJ0wzoexTbz0MOVxd/Gh0mAstP3CzZ9/YatcGfGclHPJdUd/fQ5UVc+4NUTnmo+NSfPgBTtZqjyFO0FlFWZ0gEr7Kn2eJcJZVJTy5Mr9B+DhteWIaCQ4suOiUL3SQWTLA7VyGq10WOVUoHBqrrfH4GBzAMGRm/lIRcy/+ytunLDm+e8jOW7xfcSayxDmzpAAAAABUpTWpkpIQZNJOhxYNo4fHw1td28kruB5B+oQEEFRI0G3fbh12Whk9nL4UbO63msHLSF7V9bN5E6jPWFfv8AqVp0vFp0zVTs+cfXBDcvtS9SalIBo8P7r7ZeqXknYLBMAwQACQNzAQAAAAAAAAYDAgMBCQOAlpgAAAAAAAUACm9wbHpjdXhlcjEA" },
] as const;
