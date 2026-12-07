// The fields `server/plugins/volunteer-profile.ts` copies into the user DTOs of `@frigear-nu/users` (`users:dto`). Here
// rather than in `shared/volunteer-profile.ts`: the shared context does not resolve the package.
export {}

declare module '@frigear-nu/users' {
  interface UserDtoExtensions {
    /** The person's id in the volunteer system, or `null`. Staff DTOs and the caller's own profile. */
    peopleNumber?: string | null
    /** No photos with them as the main subject. Staff DTOs, the caller's own profile and refs. */
    photoOptOut?: boolean
    /** No tagging of them in posts and photos online. Staff DTOs, the caller's own profile and refs. */
    tagOptOut?: boolean
  }
}
