// Only reload while loading a sign-in module, never while the user is
// signing, editing a draft, or submitting a transaction.
export async function loadBeforeUnlock<T>(
  name: "wallet" | "email",
  load: () => Promise<T>,
): Promise<T> {
  const key = "mintshade.retry." + name;
  let failed = false;
  const onFailure = () => {
    failed = true;
  };
  window.addEventListener("vite:preloadError", onFailure);
  try {
    const result = await load();
    try {
      sessionStorage.removeItem(key);
    } catch {
      /* Storage can be disabled. */
    }
    return result;
  } catch {
    if (failed && navigator.onLine) {
      try {
        if (!sessionStorage.getItem(key)) {
          // Only a flag survives reload. Keep checkout fragments in the browser.
          sessionStorage.setItem(key, "1");
          window.location.reload();
        }
      } catch {
        /* If the guard cannot persist, require a manual retry. */
      }
    }
    throw Error(
      "Mintshade could not load. Check your connection and reload this page.",
    );
  } finally {
    window.removeEventListener("vite:preloadError", onFailure);
  }
}
