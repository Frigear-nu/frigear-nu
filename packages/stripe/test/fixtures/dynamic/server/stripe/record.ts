export type RecordedCall = { type: string, id: string, account: string, userId: number | null }

const calls: RecordedCall[] = []

export const record = (call: RecordedCall) => calls.push(call)
export const getCalls = () => calls
