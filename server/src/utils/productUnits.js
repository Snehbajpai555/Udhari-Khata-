export const PRODUCT_UNITS = ["piece", "pack", "box", "dozen", "g", "kg", "ml", "L", "cm", "m"];

const unitDefinitions = {
  piece: { family: "count", factor: 1 },
  dozen: { family: "count", factor: 12 },
  pack: { family: "pack", factor: 1 },
  box: { family: "box", factor: 1 },
  g: { family: "mass", factor: 1 },
  kg: { family: "mass", factor: 1000 },
  ml: { family: "volume", factor: 1 },
  L: { family: "volume", factor: 1000 },
  cm: { family: "length", factor: 1 },
  m: { family: "length", factor: 100 },
};

export function isValidUnitQuantity(quantity, unit) {
  if (!Number.isFinite(quantity) || quantity < 0 || !unitDefinitions[unit]) return false;
  const { family, factor } = unitDefinitions[unit];
  if (family === "pack" || family === "box") return Number.isInteger(quantity);
  if (family === "count") return Math.abs(quantity * factor - Math.round(quantity * factor)) < 1e-6;
  return Math.abs(quantity * 1000000000 - Math.round(quantity * 1000000000)) < 1e-5;
}

export function convertUnitQuantity(quantity, fromUnit, toUnit) {
  const from = unitDefinitions[fromUnit];
  const to = unitDefinitions[toUnit];
  if (!from || !to || from.family !== to.family) {
    throw new TypeError(`Cannot convert ${fromUnit} to ${toUnit}.`);
  }
  const converted = quantity * from.factor / to.factor;
  if (from.family === "count") return Number(converted.toPrecision(12));
  return Number(converted.toFixed(9));
}
