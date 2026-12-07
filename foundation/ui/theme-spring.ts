/**
 * A spring of the Portal theme (`--pantry-spring-*` in frontend-theme.css),
 * for motion that a script plays with `element.animate`.
 *
 * Read the duration through this module, never with a bare `parseFloat`:
 * the source writes `340ms`, but the production CSS build writes `.34s`, so
 * a number without its unit is a thousand times too short there. Reduced
 * motion sets the durations to zero. The component preview slows every
 * motion by `--agent-motion-factor`.
 */

type SpringName = "quick" | "smooth" | "glide";

type ThemeSpring = Readonly<{
  /** Milliseconds; zero with reduced motion. */
  duration: number;
  easing: string;
}>;

/** The source values, for a page without the theme. */
const SOURCE_MS: Readonly<Record<SpringName, number>> = {
  quick: 210,
  smooth: 340,
  glide: 390,
};

export function themeSpring(element: Element, name: SpringName): ThemeSpring {
  const style = getComputedStyle(element);
  const value = style.getPropertyValue(`--pantry-spring-${name}-duration`);
  const duration = value.trim() === "" ? SOURCE_MS[name] : cssTimeMs(value);
  const factor = Number.parseFloat(
    style.getPropertyValue("--agent-motion-factor"),
  );
  const easing = style.getPropertyValue(`--pantry-spring-${name}-ease`).trim();
  return {
    duration: duration * (factor > 0 ? factor : 1),
    easing: easing === "" ? "ease-out" : easing,
  };
}

/** A CSS time, such as `340ms` or `.34s`, in milliseconds. */
function cssTimeMs(value: string): number {
  const time = value.trim();
  const amount = Number.parseFloat(time);
  if (!Number.isFinite(amount)) return 0;
  return time.endsWith("ms") ? amount : time.endsWith("s") ? amount * 1000 : 0;
}
