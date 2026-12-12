# The real-model read of receipt photos (Plan 110, phase 5)

The journey `workers/platform/tests/e2e/books-receipt-read-real.test.ts` sends the
answers of a real model through the product path: Add a receipt, the one-time read,
the fill of the row and the rule of D4. These scripts make its input. Each shop and
each T-number is made up; no personal or customer data goes to a provider.

Run from the root of the repository. `OUT` is git-ignored.

```bash
OUT=output/plan-110/receipt-read-real
python3 -I scripts/plan-110/receipt-read-real/make-receipts.py $OUT/receipts 2026-12-12
node --experimental-strip-types scripts/plan-110/receipt-read-real/product-prompt.mjs "$PWD" $OUT/prompt.json
python3 -I scripts/plan-110/receipt-read-real/read-with-model.py $OUT/receipts $OUT/prompt.json haiku $OUT/answers
node scripts/plan-110/receipt-read-real/bundle.mjs $OUT/receipts $OUT/answers haiku $OUT/bundle.json
pnpm --filter @kiji-kinetics/platform test:e2e tests/e2e/books-receipt-read-real.test.ts
```

- `make-receipts.py` draws 22 receipts with a truth file. The second argument is the
  day of the run: the dates of the receipts count back from it, so run the journey on
  the same day.
- `product-prompt.mjs` takes the instructions and the prompt of the read from the
  source, so the model sees what the product sends.
- `read-with-model.py` asks the model of the `claude` CLI to read each photo once. This
  is a real model, but not the shop's model route, and not the transient harness of
  the product. The journey `books-receipt-read-real` then replays each answer as the
  model of the read.
- The journey writes `output/plan-110/books-receipt-read-real.json`: each receipt, its
  wrong fields, and whether it posted or waits with its reason.
