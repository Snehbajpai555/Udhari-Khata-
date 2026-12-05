import assert from "node:assert/strict";
import { test } from "node:test";
import { convertUnitQuantity, isValidUnitQuantity } from "../src/utils/productUnits.js";

test("converts compatible measurements to the selected stock unit", () => {
  assert.equal(convertUnitQuantity(500, "g", "kg"), 0.5);
  assert.equal(convertUnitQuantity(750, "ml", "L"), 0.75);
  assert.equal(convertUnitQuantity(125, "cm", "m"), 1.25);
  assert.equal(convertUnitQuantity(12, "piece", "dozen"), 1);
  const pieceInDozens = convertUnitQuantity(1, "piece", "dozen");
  assert.equal(isValidUnitQuantity(pieceInDozens * 12, "dozen"), true);
});

test("rejects incompatible conversions and fractional discrete units", () => {
  assert.throws(() => convertUnitQuantity(1, "kg", "L"), TypeError);
  assert.equal(isValidUnitQuantity(1.5, "piece"), false);
  assert.equal(isValidUnitQuantity(0.5, "pack"), false);
  assert.equal(isValidUnitQuantity(0.5, "dozen"), true);
  assert.equal(isValidUnitQuantity(0.25, "kg"), true);
});
