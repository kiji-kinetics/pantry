# Workflow canvas design profile

Read this page before you change the look or the controls of the recipe canvas. It adds to
the [style guide](style-guide.md). `recipe-workflow-graph.css` and
`recipe-workflow-graph.tsx` in `areas/kitchen/ui/features/production-run/` give the sizes,
the colours and the states. [KIT-03](specs/areas/kitchen/03-recipe-workflows.md) gives the
behaviour. This page holds only the rules and the choices that the code does not show.

## Rules

1. The canvas gets the room. The controls float above it in small quiet groups.
2. Steps stay compact, because a recipe must read on one screen. The owner asked for
   compact cards.
3. Every action stays in view with a label. Shop staff use this page, so do not hide an
   action in a menu or a fold.
4. The hue says what kind of work a step is. The theme accent marks only the selection, the
   running step and the changes of the agent.
5. Colour never carries a meaning alone. Each kind has an icon, and each state that a run
   sets has a word.
6. A task changes the mode of the page and opens no new page. The graph stays in place, and
   one side panel leads the task.
7. A wire never crosses a card, and it does not animate. The running step shows the activity.
8. The agent works on the same surface, but no agent turn starts from the canvas. The
   composer puts the words in the chat, and the person sends them.
9. Say "step", not "node", in the interface.

## Port colours

The style guide allows no local palette. The port colours are the one exception: the owner
asked on 3 November 2026 for one hue for each kind of step. The hues do not follow the
theme. Before you change a hue or add a theme, measure the contrast in light and dark. The
targets are 4.5:1 for text and 3:1 for graphics. Only the `slate-coral` theme was measured.

## Rejected patterns

- **A result, a toolbar, a run button or a model picker on each card.** The side panel holds
  the fields, and a recipe runs as one draft.
- **Steps to click through in the side panel.** One flat panel shows every action.
- **A tool rail on the left.** The Portal has a rail there.
- **Comment pins, sharing and a minimap.** Show no control until the feature exists.
