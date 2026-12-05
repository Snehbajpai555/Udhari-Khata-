export const PRODUCT_UNIT_OPTIONS = [
  { value: 'piece', label: 'Piece / unit (electronics)' },
  { value: 'pack', label: 'Pack' },
  { value: 'box', label: 'Box' },
  { value: 'dozen', label: 'Dozen' },
  { value: 'g', label: 'Gram (g)' },
  { value: 'kg', label: 'Kilogram (kg)' },
  { value: 'ml', label: 'Millilitre (ml)' },
  { value: 'L', label: 'Litre (L)' },
  { value: 'cm', label: 'Centimetre (cm)' },
  { value: 'm', label: 'Metre (m)' },
]

const unitDefinitions = {
  piece: { family: 'count', factor: 1 },
  dozen: { family: 'count', factor: 12 },
  pack: { family: 'pack', factor: 1 },
  box: { family: 'box', factor: 1 },
  g: { family: 'mass', factor: 1 },
  kg: { family: 'mass', factor: 1000 },
  ml: { family: 'volume', factor: 1 },
  L: { family: 'volume', factor: 1000 },
  cm: { family: 'length', factor: 1 },
  m: { family: 'length', factor: 100 },
}

export const unitLabel = (unit) => PRODUCT_UNIT_OPTIONS.find((option) => option.value === unit)?.value || 'piece'

export const compatibleUnits = (unit) => {
  const family = unitDefinitions[unit]?.family
  return PRODUCT_UNIT_OPTIONS
    .filter((option) => unitDefinitions[option.value].family === family)
    .map((option) => option.value)
}

export const convertUnitQuantity = (quantity, fromUnit, toUnit) => {
  const from = unitDefinitions[fromUnit]
  const to = unitDefinitions[toUnit]
  if (!from || !to || from.family !== to.family) return Number.NaN
  const converted = quantity * from.factor / to.factor
  return Number(from.family === 'count' ? converted.toPrecision(12) : converted.toFixed(9))
}

export const isValidUnitQuantity = (quantity, unit) => {
  const definition = unitDefinitions[unit]
  if (!Number.isFinite(quantity) || quantity < 0 || !definition) return false
  if (definition.family === 'pack' || definition.family === 'box') return Number.isInteger(quantity)
  if (definition.family === 'count') return Math.abs(quantity * definition.factor - Math.round(quantity * definition.factor)) < 1e-6
  return Math.abs(quantity * 1000000000 - Math.round(quantity * 1000000000)) < 1e-5
}
