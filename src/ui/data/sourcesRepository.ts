import type { ConvexClient } from "convex/browser";
import { api } from "../../../convex/_generated/api";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import type { LyricVersionId, ProjectId } from "../../domain/ids";
import type { SourceRef } from "../../domain/sources";
import type { SourceAction } from "../../domain/sourcesMaterial";

export type SourcesJob = Doc<"sourcesWork">;
export interface SourcesRepository {
  subscribe(
    projectId: ProjectId,
    listener: (jobs: SourcesJob[]) => void,
    onError: (error: Error) => void,
  ): () => void;
  submit(input: {
    projectId: ProjectId;
    base?: LyricVersionId;
    selection: SourceRef[];
    mode: SourceAction;
  }): Promise<Id<"sourcesWork">>;
  retry(id: Id<"sourcesWork">): Promise<unknown>;
  accept(id: Id<"sourcesWork">, index: number): Promise<unknown>;
}
export function sourcesRepository(client: ConvexClient): SourcesRepository {
  return {
    subscribe: (projectId, listener, onError) =>
      client.onUpdate(api.sourcesWork.list, { projectId }, listener, onError),
    submit: (input) => client.mutation(api.sourcesWork.submit, input),
    retry: (id) => client.mutation(api.sourcesWork.retry, { id }),
    accept: (id, index) => client.mutation(api.sourcesWork.acceptObservation, { id, index }),
  };
}
