type SpringName = "quick" | "smooth" | "glide";

type ThemeSpring = Readonly<{
  duration: number;
  easing: string;
}>;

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

function cssTimeMs(value: string): number {
  const time = value.trim();
  const amount = Number.parseFloat(time);
  if (!Number.isFinite(amount)) return 0;
  return time.endsWith("ms") ? amount : time.endsWith("s") ? amount * 1000 : 0;
}
