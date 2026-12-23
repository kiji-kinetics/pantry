import { caseContextRead } from "./case-context";
import { chatRead, chatsRead } from "./chats";
import { projectRead, projectsRead } from "./projects";

/** The reads of the Portal's chats and projects (FND-12). */
export const PORTAL_READS = [
  chatsRead,
  chatRead,
  projectsRead,
  projectRead,
  caseContextRead,
] as const;
