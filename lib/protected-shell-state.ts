/**
 * Whether the signed-in app (menu, organization and permissions resolved) is on
 * screen. A notification tapped before that point has to survive sign-in and
 * organization selection; one tapped afterwards can simply navigate.
 */
let protectedShellReady = false;

export function setProtectedShellReady(ready: boolean) {
  protectedShellReady = ready;
}

export function isProtectedShellReady() {
  return protectedShellReady;
}
