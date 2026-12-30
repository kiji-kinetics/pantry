import { caseContextRead } from "./case-context";
import { chatRead, chatsRead } from "./chats";
import { projectRead, projectsRead } from "./projects";

export const PORTAL_READS = [
  chatsRead,
  chatRead,
  projectsRead,
  projectRead,
  caseContextRead,
] as const;
