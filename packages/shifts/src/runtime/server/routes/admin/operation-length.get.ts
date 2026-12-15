export default defineEventHandler(async (event) => {
  const { rule } = await shiftsLengthRuleTarget(event)
  return rule
})
