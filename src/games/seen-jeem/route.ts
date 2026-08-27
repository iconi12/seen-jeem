/**
 * The public URL namespace for سين جيم.
 *
 * Separate from the game's internal id, which stays `seen-jeem`: the folder,
 * the registry key, the `game` column in Postgres and the localStorage key
 * for a saved game all keep that name. Renaming those would orphan every
 * game already saved in a browser, and buys nothing a visitor can see.
 *
 * A constant rather than a literal in twenty navigate() calls, because this
 * has now been renamed once and the next rename should be one line.
 */
export const ROUTE = '/qa';

/** The namespace this used to live at. Old links are redirected, not broken. */
export const LEGACY_ROUTE = '/seen-jeem';
