import test from 'node:test';
import assert from 'node:assert/strict';
import { computeLine, splitTax, effectiveStatus, GST_RATES } from '../src/lib/gst';

test('same-state GST split always reconciles to rounded tax', () => {
  for (const rate of GST_RATES) {
    for (const taxable of [0.03, 0.05, 10.01, 100.05, 999.99]) {
      const parts = splitTax(taxable, rate, false);
      const expected = Math.round((taxable * rate / 100 + Number.EPSILON) * 100) / 100;
      assert.equal(Math.round((parts.cgst + parts.sgst + Number.EPSILON) * 100) / 100, expected);
      assert.equal(parts.igst, 0);
    }
  }
});

test('inter-state GST is posted entirely as IGST', () => {
  assert.deepEqual(splitTax(100, 18, true), { cgst: 0, sgst: 0, igst: 18 });
});

test('computeLine returns consistent taxable value and tax parts', () => {
  const line = computeLine({ qty: 2, unit_price: 100, discount_pct: 10, gst_rate: 18 }, false);
  assert.equal(line.taxable, 180);
  assert.equal(line.cgst + line.sgst + line.igst, line.tax);
  assert.equal(line.tax, 32.4);
});

test('computeLine rejects unsupported rates and invalid discounts', () => {
  assert.throws(() => computeLine({ qty: 1, unit_price: 100, gst_rate: 17 }, false));
  assert.throws(() => computeLine({ qty: 1, unit_price: 100, discount_pct: 101, gst_rate: 18 }, false));
});

test('invoice effective status reflects partial and full payment', () => {
  assert.equal(effectiveStatus({ status: 'SENT', total: 100, amount_paid: 40 }), 'PARTIAL');
  assert.equal(effectiveStatus({ status: 'SENT', total: 100, amount_paid: 100 }), 'PAID');
  assert.equal(effectiveStatus({ status: 'CANCELLED', total: 100, amount_paid: 0 }), 'CANCELLED');
});
