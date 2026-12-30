export type ShownMemoryRevision = Readonly<{
  memoryId: string;
  revision: number;
}>;

export {
  readNoTurnMemory,
  turnMemoryReaderWithoutSubjects,
} from "@kiji-kinetics/agent/context/assembly/index";
