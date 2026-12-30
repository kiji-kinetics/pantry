import React from "react";

type Container = {
  readonly container: HTMLElement | null;
  readonly setContainer: (container: HTMLElement | null) => void;
};

const ContainerContext = React.createContext<Container | null>(null);

export function DialogContainer(
  props: Readonly<{ children: React.ReactNode }>,
): React.ReactNode {
  const [container, setContainer] = React.useState<HTMLElement | null>(null);
  const context = React.useMemo(
    () => ({ container, setContainer }),
    [container],
  );
  return (
    <ContainerContext.Provider value={context}>
      {props.children}
    </ContainerContext.Provider>
  );
}

export function useDialogContainer(): HTMLElement | undefined {
  return React.useContext(ContainerContext)?.container ?? undefined;
}

export function useDialogTrigger<Element extends HTMLElement>(
  ref: React.Ref<Element> | undefined,
): React.RefCallback<Element> {
  const setContainer = React.useContext(ContainerContext)?.setContainer;
  return React.useCallback(
    (node: Element | null) => {
      setContainer?.(node?.closest("dialog") ?? null);
      if (typeof ref === "function") return ref(node);
      if (ref) ref.current = node;
      return undefined;
    },
    [ref, setContainer],
  );
}
