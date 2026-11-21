import { convexTest, type TestConvex } from "convex-test";
import type { LineId, LyricVersionId, ProjectId } from "../src/domain/ids";
import {
  commit,
  createHistory,
  fromText,
  headVersion,
  type IdGen,
  type LyricCommand,
  type LyricHistory,
} from "../src/domain/lyrics";
import { api } from "./_generated/api";
import schema from "./schema";

// pnpm's symlinked node_modules hides convex/ from convex-test's default glob, so pass modules explicitly.
export const modules = import.meta.glob("./**/*.*s");

export type Backend = TestConvex<typeof schema>;
export const newBackend = (): Backend => convexTest(schema, modules);

/** The workspace's view of a project: its id and the lyric history it has committed. */
export interface ClientProject {
  projectId: ProjectId;
  history: LyricHistory;
}

let idCounter = 0;
/** Unique across every project in the run, as the client's random ids are. */
export const clientIds: IdGen = {
  lineId: () => `line-${++idCounter}` as LineId,
  versionId: () => `version-${++idCounter}` as LyricVersionId,
};

export async function createProject(t: Backend, text: string): Promise<ClientProject> {
  const history = createHistory(fromText(text, clientIds.lineId), 0, clientIds.versionId());
  const projectId = await t.mutation(api.projects.create, {
    title: "Song",
    initialVersion: headVersion(history),
  });
  return { projectId, history };
}

/** Applies `command` to the local history, then commits the new head as the workspace does. */
export async function commitCommand(
  t: Backend,
  project: ClientProject,
  command: LyricCommand,
  now: number,
): Promise<ClientProject> {
  const applied = commit(project.history, command, now, clientIds);
  if (!applied.ok) throw new Error(`command rejected: ${applied.error.kind}`);
  const history = applied.value;
  const replacedHead = history.versions[project.history.headId] === undefined;
  const committed = await t.mutation(api.lyrics.commit, {
    projectId: project.projectId,
    expectedHeadId: project.history.headId,
    version: headVersion(history),
    ...(replacedHead ? { replacesHeadId: project.history.headId } : {}),
  });
  if (!committed.ok) throw new Error(`commit rejected: ${committed.error.kind}`);
  return { ...project, history };
}
